import type express from 'express';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import crypto from 'crypto';

export const DESKTOP_PACKAGE_VERSION = '7.0.0';
export const DESKTOP_PACKAGE_FOLDER = `ChessAngel-3D-v${DESKTOP_PACKAGE_VERSION}`;
export const DESKTOP_PACKAGE_FILENAME = `${DESKTOP_PACKAGE_FOLDER}-Windows-Linux.zip`;

interface CachedFileCrcRecord {
  size: number;
  mtimeMs: number;
  crc32: number;
  compressedPayload?: Buffer;
}

interface ZipVirtualEntry {
  kind: 'memory' | 'disk';
  zipPath: string;
  nameBuf: Buffer;
  unixMode: number;
  method: 0 | 8;
  mtime: Date;
  uncompressedSize: number;
  compressedSize: number;
  crc32: number;
  memoryPayload?: Buffer;
  diskAbsPath?: string;
}

interface DownloadTicketRecord {
  expiresAt: number;
  usesRemaining: number;
}

const crcCache = new Map<string, CachedFileCrcRecord>();
const downloadTickets = new Map<string, DownloadTicketRecord>();
const MAX_ACTIVE_TICKETS = 64;
const TICKET_TTL_MS = 3 * 60 * 1000;
const MAX_CONCURRENT_ZIP_STREAMS = 3;
let activeZipStreams = 0;
let inFlightDistBuild: Promise<boolean> | null = null;

const COMPRESSIBLE_EXT_RE =
  /\.(?:html|htm|js|mjs|cjs|css|json|webmanifest|svg|xml|txt|md|sh|bat|ps1|py|desktop)$/i;

const BLOCKED_ASSET_FILENAME_RE =
  /(?:\.old$|\.map$|\.tmp(?:$|\.)|\.opt\.|^_headers$|^_redirects$|^\.)/i;

function toDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.min(2107, Math.max(1980, date.getUTCFullYear()));
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);
  const dosTime = ((hours & 0x1f) << 11) | ((minutes & 0x3f) << 5) | (seconds & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

function computeFileCrcAndCompression(
  absPath: string,
  stat: fs.Stats,
  shouldDeflate: boolean,
): CachedFileCrcRecord {
  const cached = crcCache.get(absPath);
  if (
    cached &&
    cached.size === stat.size &&
    cached.mtimeMs === stat.mtimeMs &&
    (!shouldDeflate || cached.compressedPayload !== undefined)
  ) {
    return cached;
  }

  if (shouldDeflate && stat.size <= 8 * 1024 * 1024) {
    const raw = fs.readFileSync(absPath);
    const crc = zlib.crc32(raw) >>> 0;
    const deflated = zlib.deflateRawSync(raw, { level: 6 });
    const rec: CachedFileCrcRecord = {
      size: stat.size,
      mtimeMs: stat.mtimeMs,
      crc32: crc,
      compressedPayload: deflated,
    };
    if (crcCache.size > 1500) {
      crcCache.clear();
    }
    crcCache.set(absPath, rec);
    return rec;
  }

  const fd = fs.openSync(absPath, 'r');
  const chunk = Buffer.allocUnsafe(64 * 1024);
  let crc = 0;
  try {
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      const slice = bytesRead === chunk.length ? chunk : chunk.subarray(0, bytesRead);
      crc = zlib.crc32(slice, crc);
    }
  } finally {
    fs.closeSync(fd);
  }

  const rec: CachedFileCrcRecord = {
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    crc32: crc >>> 0,
  };
  if (crcCache.size > 1500) {
    crcCache.clear();
  }
  crcCache.set(absPath, rec);
  return rec;
}

function createMemoryZipEntry(
  relPathInsideRoot: string,
  content: string,
  executable = false,
  useCrlf = false,
): ZipVirtualEntry {
  const normalizedText = useCrlf
    ? content.replace(/\r?\n/g, '\r\n')
    : content.replace(/\r\n/g, '\n');
  const rawBuf = Buffer.from(normalizedText, 'utf8');
  const crc = zlib.crc32(rawBuf) >>> 0;
  const deflated = zlib.deflateRawSync(rawBuf, { level: 6 });
  const useDeflate = deflated.length < rawBuf.length;
  const zipPath = `${DESKTOP_PACKAGE_FOLDER}/${relPathInsideRoot.replace(/^\/+/, '')}`;
  return {
    kind: 'memory',
    zipPath,
    nameBuf: Buffer.from(zipPath, 'utf8'),
    unixMode: executable ? 0o100755 : 0o100644,
    method: useDeflate ? 8 : 0,
    mtime: new Date(),
    uncompressedSize: rawBuf.length,
    compressedSize: useDeflate ? deflated.length : rawBuf.length,
    crc32: crc,
    memoryPayload: useDeflate ? deflated : rawBuf,
  };
}

function buildStandaloneNodeServerMjs(): string {
  return `#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, 'app');
const SHOULD_OPEN = process.argv.includes('--open');
const PREFERRED_PORT = Number(process.env.CHESSANGEL_PORT || 3377);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function serveFileWithRanges(req, res, absFile) {
  let stat;
  try {
    stat = fs.statSync(absFile);
    if (!stat.isFile()) return false;
  } catch {
    return false;
  }

  const ext = path.extname(absFile).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const total = stat.size;
  const rangeHeader = req.headers.range;

  if (rangeHeader && typeof rangeHeader === 'string') {
    const m = /^bytes=(\\d*)-(\\d*)$/i.exec(rangeHeader.trim());
    if (m) {
      let start = m[1] ? parseInt(m[1], 10) : 0;
      let end = m[2] ? parseInt(m[2], 10) : total - 1;
      if (!m[1] && m[2]) {
        const suffix = parseInt(m[2], 10);
        start = Math.max(0, total - suffix);
        end = total - 1;
      }
      end = Math.min(total - 1, end);
      if (start >= 0 && start <= end && total > 0) {
        res.writeHead(206, {
          'Content-Type': mime,
          'Content-Range': \`bytes \${start}-\${end}/\${total}\`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(end - start + 1),
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff',
        });
        if (req.method === 'HEAD') {
          res.end();
          return true;
        }
        const stream = fs.createReadStream(absFile, { start, end });
        req.on('close', () => stream.destroy());
        stream.pipe(res);
        return true;
      }
    }
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Accept-Ranges': 'bytes',
    'Content-Length': String(total),
    'Cache-Control': ext === '.html' || ext === '.json' ? 'no-cache' : 'public, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
  if (req.method === 'HEAD') {
    res.end();
    return true;
  }
  const stream = fs.createReadStream(absFile);
  req.on('close', () => stream.destroy());
  stream.pipe(res);
  return true;
}

const server = http.createServer((req, res) => {
  const rawUrl = String(req.url || '/');
  const qIdx = rawUrl.indexOf('?');
  let urlPath = '/';
  try {
    urlPath = decodeURIComponent(qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl).replace(/\\\\/g, '/');
  } catch {
    sendJson(res, 400, { error: 'Malformed URL.' });
    return;
  }

  if (urlPath === '/api/trial/status') {
    sendJson(res, 200, {
      unlocked: true,
      role: 'trial',
      gateEnabled: false,
      standaloneDesktop: true,
      expiresAt: null,
      label: 'Desktop Edition (Windows / Linux)',
      codeMask: null,
    });
    return;
  }

  if (urlPath === '/api/desktop/shutdown' && req.method === 'POST') {
    const requestedWith = String(req.headers['x-requested-with'] || '');
    const origin = String(req.headers.origin || '');
    const validOrigin = !origin || /^https?:\\/\\/(?:127\\.0\\.0\\.1|localhost)(?::\\d+)?$/i.test(origin);
    if (requestedWith !== 'ChessAngelDesktop' || !validOrigin) {
      sendJson(res, 403, { error: 'Forbidden shutdown request.' });
      return;
    }
    sendJson(res, 200, { ok: true, shuttingDown: true });
    console.log('\\nExit requested from ChessAngel 3D. Stopping local server...');
    setTimeout(() => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 600).unref();
    }, 180);
    return;
  }

  if (urlPath === '/api/trial/gesture' || urlPath === '/api/trial/logout') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (urlPath === '/api/download/desktop-package/ticket') {
    sendJson(res, 200, {
      ok: false,
      alreadyStandalone: true,
      error: 'You are already running the standalone Windows / Linux Desktop Edition.',
    });
    return;
  }

  if (urlPath === '/api/angel-videos') {
    const mapFile = path.join(APP_ROOT, 'assets', 'aistudio', 'angel_video_map.json');
    if (serveFileWithRanges(req, res, mapFile)) return;
    sendJson(res, 200, { clips: {}, groupFallbacks: {}, escapeClips: [] });
    return;
  }

  if (urlPath.startsWith('/api/')) {
    sendJson(res, 404, { error: 'Offline desktop mode: endpoint unavailable.' });
    return;
  }

  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\\/+/, '');
  const candidate = path.resolve(APP_ROOT, rel);
  if (candidate !== APP_ROOT && !candidate.startsWith(APP_ROOT + path.sep)) {
    sendJson(res, 403, { error: 'Access denied.' });
    return;
  }

  if (serveFileWithRanges(req, res, candidate)) {
    return;
  }

  if (!/\\.[a-z0-9]{2,6}$/i.test(urlPath)) {
    const indexHtml = path.join(APP_ROOT, 'index.html');
    if (serveFileWithRanges(req, res, indexHtml)) return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not found');
});

function openDesktopWindow(url) {
  if (process.platform === 'win32') {
    const winCandidates = [
      ['cmd', ['/c', 'start', '', 'msedge', \`--app=\${url}\`]],
      ['cmd', ['/c', 'start', '', url]],
    ];
    const tryWin = (idx) => {
      if (idx >= winCandidates.length) return;
      const [bin, args] = winCandidates[idx];
      const child = spawn(bin, args, { stdio: 'ignore', detached: true });
      child.on('error', () => tryWin(idx + 1));
      child.unref();
    };
    tryWin(0);
    return;
  }

  if (process.platform === 'linux') {
    const linuxAppBins = [
      'google-chrome',
      'chromium',
      'chromium-browser',
      'brave-browser',
      'microsoft-edge',
    ];
    for (const bin of linuxAppBins) {
      for (const dir of String(process.env.PATH || '').split(':')) {
        if (!dir) continue;
        const full = path.join(dir, bin);
        try {
          fs.accessSync(full, fs.constants.X_OK);
          const child = spawn(full, [\`--app=\${url}\`], { stdio: 'ignore', detached: true });
          child.unref();
          return;
        } catch {
          // continue searching
        }
      }
    }
    const xdg = spawn('xdg-open', [url], { stdio: 'ignore', detached: true });
    xdg.on('error', () => {});
    xdg.unref();
    return;
  }

  if (process.platform === 'darwin') {
    const child = spawn('open', [url], { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  }
}

function listenWithFallback(portToTry, attemptsLeft) {
  server.once('error', (err) => {
    if (err && err.code === 'EADDRINUSE' && attemptsLeft > 0) {
      listenWithFallback(portToTry + 1, attemptsLeft - 1);
    } else if (attemptsLeft > 0) {
      listenWithFallback(0, 0);
    } else {
      console.error('Could not bind local server:', err);
      process.exit(1);
    }
  });
  server.listen(portToTry, '127.0.0.1', () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : portToTry;
    const url = \`http://127.0.0.1:\${actualPort}\`;
    console.log('');
    console.log('==========================================================');
    console.log(\`  ChessAngel 3D v${DESKTOP_PACKAGE_VERSION} — Standalone Desktop Edition\`);
    console.log(\`  Local URL: \${url}\`);
    console.log('  Click "Exit" inside ChessAngel 3D (or press Ctrl+C here) to stop.');
    console.log('==========================================================');
    console.log('');
    if (SHOULD_OPEN) {
      openDesktopWindow(url);
    }
  });
}

listenWithFallback(PREFERRED_PORT, 20);
`;
}

function buildStandalonePythonServerPy(): string {
  return `#!/usr/bin/env python3
import http.server
import json
import mimetypes
import os
import re
import shutil
import socketserver
import subprocess
import sys
import threading
import time
import urllib.parse
import webbrowser

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
APP_ROOT = os.path.realpath(os.path.join(BASE_DIR, "app"))
SHOULD_OPEN = "--open" in sys.argv
PREFERRED_PORT = int(os.environ.get("CHESSANGEL_PORT", "3377"))

EXTRA_MIMES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".wasm": "application/wasm",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".ogg": "audio/ogg",
    ".m4a": "audio/mp4",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
}


class ThreadingServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


class ChessAngelHandler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        return

    def send_json(self, status, payload):
        raw = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(raw)

    def serve_file(self, abs_path):
        if not os.path.isfile(abs_path):
            return False
        ext = os.path.splitext(abs_path)[1].lower()
        mime = EXTRA_MIMES.get(ext) or mimetypes.guess_type(abs_path)[0] or "application/octet-stream"
        total = os.path.getsize(abs_path)
        range_hdr = self.headers.get("Range")
        if range_hdr:
            m = re.match(r"^bytes=(\\d*)-(\\d*)$", range_hdr.strip(), re.IGNORECASE)
            if m:
                start_s, end_s = m.group(1), m.group(2)
                if not start_s and end_s:
                    suffix = int(end_s)
                    start = max(0, total - suffix)
                    end = total - 1
                else:
                    start = int(start_s) if start_s else 0
                    end = min(total - 1, int(end_s)) if end_s else total - 1
                if 0 <= start <= end and total > 0:
                    length = end - start + 1
                    self.send_response(206)
                    self.send_header("Content-Type", mime)
                    self.send_header("Content-Range", f"bytes {start}-{end}/{total}")
                    self.send_header("Accept-Ranges", "bytes")
                    self.send_header("Content-Length", str(length))
                    self.send_header("Cache-Control", "no-cache")
                    self.send_header("X-Content-Type-Options", "nosniff")
                    self.end_headers()
                    if self.command != "HEAD":
                        with open(abs_path, "rb") as f:
                            f.seek(start)
                            remaining = length
                            while remaining > 0:
                                chunk = f.read(min(65536, remaining))
                                if not chunk:
                                    break
                                try:
                                    self.wfile.write(chunk)
                                except (BrokenPipeError, ConnectionResetError):
                                    break
                                remaining -= len(chunk)
                    return True

        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(total))
        self.send_header("Cache-Control", "no-cache" if ext in (".html", ".json") else "public, max-age=3600")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if self.command != "HEAD":
            with open(abs_path, "rb") as f:
                while True:
                    chunk = f.read(65536)
                    if not chunk:
                        break
                    try:
                        self.wfile.write(chunk)
                    except (BrokenPipeError, ConnectionResetError):
                        break
        return True

    def handle_request(self):
        parsed = urllib.parse.urlsplit(self.path)
        url_path = urllib.parse.unquote(parsed.path).replace("\\\\", "/")

        if url_path == "/api/trial/status":
            self.send_json(200, {
                "unlocked": True,
                "role": "trial",
                "gateEnabled": False,
                "standaloneDesktop": True,
                "expiresAt": None,
                "label": "Desktop Edition (Windows / Linux)",
                "codeMask": None,
            })
            return

        if url_path == "/api/desktop/shutdown" and self.command == "POST":
            req_with = self.headers.get("X-Requested-With", "")
            origin = self.headers.get("Origin", "")
            valid_origin = (not origin) or bool(re.match(r"^https?://(?:127\\.0\\.0\\.1|localhost)(?::\\d+)?$", origin, re.IGNORECASE))
            if req_with != "ChessAngelDesktop" or not valid_origin:
                self.send_json(403, {"error": "Forbidden shutdown request."})
                return
            self.send_json(200, {"ok": True, "shuttingDown": True})
            print("\\nExit requested from ChessAngel 3D. Stopping local server...")
            srv = self.server
            def _stop_later():
                time.sleep(0.18)
                try:
                    srv.shutdown()
                    srv.server_close()
                except Exception:
                    pass
                os._exit(0)
            threading.Thread(target=_stop_later, daemon=True).start()
            return

        if url_path in ("/api/trial/gesture", "/api/trial/logout"):
            self.send_json(200, {"ok": True})
            return

        if url_path == "/api/download/desktop-package/ticket":
            self.send_json(200, {
                "ok": False,
                "alreadyStandalone": True,
                "error": "You are already running the standalone Windows / Linux Desktop Edition.",
            })
            return

        if url_path == "/api/angel-videos":
            map_path = os.path.join(APP_ROOT, "assets", "aistudio", "angel_video_map.json")
            if self.serve_file(map_path):
                return
            self.send_json(200, {"clips": {}, "groupFallbacks": {}, "escapeClips": []})
            return

        if url_path.startswith("/api/"):
            self.send_json(404, {"error": "Offline desktop mode: endpoint unavailable."})
            return

        rel = "index.html" if url_path == "/" else url_path.lstrip("/")
        candidate = os.path.realpath(os.path.join(APP_ROOT, rel))
        if candidate != APP_ROOT and not candidate.startswith(APP_ROOT + os.sep):
            self.send_json(403, {"error": "Access denied."})
            return

        if self.serve_file(candidate):
            return

        if not re.search(r"\\.[a-z0-9]{2,6}$", url_path, re.IGNORECASE):
            if self.serve_file(os.path.join(APP_ROOT, "index.html")):
                return

        self.send_json(404, {"error": "Not found"})

    def do_GET(self):
        self.handle_request()

    def do_HEAD(self):
        self.handle_request()

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        if 0 < length <= 65536:
            _ = self.rfile.read(length)
        self.handle_request()


def open_desktop_window(url):
    if sys.platform.startswith("linux"):
        for candidate in ("google-chrome", "chromium", "chromium-browser", "brave-browser", "microsoft-edge"):
            exe = shutil.which(candidate)
            if exe:
                try:
                    subprocess.Popen([exe, f"--app={url}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    return
                except Exception:
                    pass
    elif sys.platform == "win32":
        for candidate in ("msedge", "chrome"):
            exe = shutil.which(candidate)
            if exe:
                try:
                    subprocess.Popen([exe, f"--app={url}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                    return
                except Exception:
                    pass
    webbrowser.open(url)


def main():
    httpd = None
    for offset in range(25):
        port = PREFERRED_PORT + offset
        try:
            httpd = ThreadingServer(("127.0.0.1", port), ChessAngelHandler)
            break
        except OSError:
            continue
    if httpd is None:
        httpd = ThreadingServer(("127.0.0.1", 0), ChessAngelHandler)

    actual_port = httpd.server_address[1]
    url = f"http://127.0.0.1:{actual_port}"
    print("")
    print("==========================================================")
    print("  ChessAngel 3D v${DESKTOP_PACKAGE_VERSION} — Standalone Desktop Edition")
    print(f"  Local URL: {url}")
    print('  Click "Exit" inside ChessAngel 3D (or press Ctrl+C here) to stop.')
    print("==========================================================")
    print("")
    if SHOULD_OPEN:
        open_desktop_window(url)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\\nClosing ChessAngel 3D...")
        httpd.server_close()


if __name__ == "__main__":
    main()
`;
}

function buildWindowsPowerShellServerPs1(): string {
  return `$ErrorActionPreference = 'Stop'
$BaseDir = Split-Path -Parent $PSScriptRoot
$AppRoot = [System.IO.Path]::GetFullPath((Join-Path $BaseDir 'app'))

$MimeMap = @{
  '.html' = 'text/html; charset=utf-8'
  '.js' = 'text/javascript; charset=utf-8'
  '.mjs' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json; charset=utf-8'
  '.wasm' = 'application/wasm'
  '.svg' = 'image/svg+xml'
  '.png' = 'image/png'
  '.jpg' = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.webp' = 'image/webp'
  '.gif' = 'image/gif'
  '.ico' = 'image/x-icon'
  '.mp4' = 'video/mp4'
  '.webm' = 'video/webm'
  '.mp3' = 'audio/mpeg'
  '.wav' = 'audio/wav'
  '.ogg' = 'audio/ogg'
  '.m4a' = 'audio/mp4'
  '.woff' = 'font/woff'
  '.woff2' = 'font/woff2'
  '.txt' = 'text/plain; charset=utf-8'
  '.xml' = 'application/xml; charset=utf-8'
}

$Listener = $null
$Port = 3377
for ($i = 0; $i -lt 25; $i++) {
  $TryPort = 3377 + $i
  try {
    $Candidate = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $TryPort)
    $Candidate.Start()
    $Listener = $Candidate
    $Port = $TryPort
    break
  } catch {
    continue
  }
}
if (-not $Listener) {
  $Listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, 0)
  $Listener.Start()
  $Port = ([System.Net.IPEndPoint]$Listener.LocalEndpoint).Port
}

$Url = "http://127.0.0.1:$Port"
Write-Host ""
Write-Host "==========================================================" -ForegroundColor Yellow
Write-Host "  ChessAngel 3D v${DESKTOP_PACKAGE_VERSION} - Standalone Windows Edition" -ForegroundColor Cyan
Write-Host "  Local URL: $Url" -ForegroundColor Green
Write-Host "  Click 'Exit' inside ChessAngel 3D (or close this window) to stop."
Write-Host "==========================================================" -ForegroundColor Yellow
Write-Host ""

try {
  Start-Process "msedge.exe" "--app=$Url" -ErrorAction Stop | Out-Null
} catch {
  Start-Process $Url | Out-Null
}

function Send-HttpBytes($Stream, [int]$Code, [string]$StatusText, [hashtable]$Headers, [byte[]]$Body, [bool]$HeadOnly) {
  $Sb = New-Object System.Text.StringBuilder
  [void]$Sb.Append("HTTP/1.1 $Code $StatusText\`r\`n")
  foreach ($Key in $Headers.Keys) {
    [void]$Sb.Append("$($Key): $($Headers[$Key])\`r\`n")
  }
  [void]$Sb.Append("Connection: close\`r\`n\`r\`n")
  $HeaderBytes = [System.Text.Encoding]::ASCII.GetBytes($Sb.ToString())
  $Stream.Write($HeaderBytes, 0, $HeaderBytes.Length)
  if (-not $HeadOnly -and $Body -and $Body.Length -gt 0) {
    $Stream.Write($Body, 0, $Body.Length)
  }
}

try {
  while ($true) {
    $Client = $Listener.AcceptTcpClient()
    try {
      $Stream = $Client.GetStream()
      $Stream.ReadTimeout = 5000
      $Stream.WriteTimeout = 30000
      $Reader = New-Object System.IO.StreamReader($Stream, [System.Text.Encoding]::ASCII, $false, 4096, $true)
      $RequestLine = $Reader.ReadLine()
      if ([string]::IsNullOrEmpty($RequestLine)) {
        $Client.Close()
        continue
      }
      $Parts = $RequestLine.Split(' ')
      $Method = $Parts[0].ToUpperInvariant()
      $RawTarget = if ($Parts.Length -ge 2) { $Parts[1] } else { '/' }
      $RangeHeader = $null
      $RequestedWithHeader = $null
      $OriginHeader = $null
      while ($true) {
        $Line = $Reader.ReadLine()
        if ([string]::IsNullOrEmpty($Line)) { break }
        if ($Line.StartsWith('Range:', [System.StringComparison]::OrdinalIgnoreCase)) {
          $RangeHeader = $Line.Substring(6).Trim()
        } elseif ($Line.StartsWith('X-Requested-With:', [System.StringComparison]::OrdinalIgnoreCase)) {
          $RequestedWithHeader = $Line.Substring(17).Trim()
        } elseif ($Line.StartsWith('Origin:', [System.StringComparison]::OrdinalIgnoreCase)) {
          $OriginHeader = $Line.Substring(7).Trim()
        }
      }

      $QIdx = $RawTarget.IndexOf('?')
      $RawPath = if ($QIdx -ge 0) { $RawTarget.Substring(0, $QIdx) } else { $RawTarget }
      $UrlPath = [System.Uri]::UnescapeDataString($RawPath).Replace([char]92, '/')
      $HeadOnly = ($Method -eq 'HEAD')

      if ($UrlPath -eq '/api/trial/status') {
        $Json = '{"unlocked":true,"role":"trial","gateEnabled":false,"standaloneDesktop":true,"expiresAt":null,"label":"Desktop Edition (Windows)","codeMask":null}'
        $Bytes = [System.Text.Encoding]::UTF8.GetBytes($Json)
        Send-HttpBytes $Stream 200 'OK' @{ 'Content-Type'='application/json; charset=utf-8'; 'Content-Length'=$Bytes.Length; 'Cache-Control'='no-store' } $Bytes $HeadOnly
        $Client.Close()
        continue
      }
      if ($UrlPath -eq '/api/desktop/shutdown' -and $Method -eq 'POST') {
        $ValidOrigin = [string]::IsNullOrEmpty($OriginHeader) -or ($OriginHeader -match '^https?://(127\\.0\\.0\\.1|localhost)(:\\d+)?$')
        if ($RequestedWithHeader -ne 'ChessAngelDesktop' -or -not $ValidOrigin) {
          $Bytes = [System.Text.Encoding]::UTF8.GetBytes('{"error":"Forbidden shutdown request."}')
          Send-HttpBytes $Stream 403 'Forbidden' @{ 'Content-Type'='application/json; charset=utf-8'; 'Content-Length'=$Bytes.Length; 'Cache-Control'='no-store' } $Bytes $HeadOnly
          $Client.Close()
          continue
        }
        $Bytes = [System.Text.Encoding]::UTF8.GetBytes('{"ok":true,"shuttingDown":true}')
        Send-HttpBytes $Stream 200 'OK' @{ 'Content-Type'='application/json; charset=utf-8'; 'Content-Length'=$Bytes.Length; 'Cache-Control'='no-store' } $Bytes $HeadOnly
        $Client.Close()
        Write-Host ""
        Write-Host "Exit requested from ChessAngel 3D. Stopping local server..." -ForegroundColor Yellow
        Start-Sleep -Milliseconds 180
        break
      }
      if ($UrlPath -eq '/api/trial/gesture' -or $UrlPath -eq '/api/trial/logout') {
        $Bytes = [System.Text.Encoding]::UTF8.GetBytes('{"ok":true}')
        Send-HttpBytes $Stream 200 'OK' @{ 'Content-Type'='application/json; charset=utf-8'; 'Content-Length'=$Bytes.Length; 'Cache-Control'='no-store' } $Bytes $HeadOnly
        $Client.Close()
        continue
      }
      if ($UrlPath -eq '/api/download/desktop-package/ticket') {
        $Bytes = [System.Text.Encoding]::UTF8.GetBytes('{"ok":false,"alreadyStandalone":true,"error":"You are already running the standalone Windows Desktop Edition."}')
        Send-HttpBytes $Stream 200 'OK' @{ 'Content-Type'='application/json; charset=utf-8'; 'Content-Length'=$Bytes.Length; 'Cache-Control'='no-store' } $Bytes $HeadOnly
        $Client.Close()
        continue
      }

      $TargetFile = $null
      if ($UrlPath -eq '/api/angel-videos') {
        $TargetFile = Join-Path $AppRoot 'assets\\aistudio\\angel_video_map.json'
      } else {
        $Rel = if ($UrlPath -eq '/') { 'index.html' } else { $UrlPath.TrimStart('/') }
        $Candidate = [System.IO.Path]::GetFullPath((Join-Path $AppRoot $Rel))
        if ($Candidate -ne $AppRoot -and -not $Candidate.StartsWith($AppRoot + [System.IO.Path]::DirectorySeparatorChar)) {
          $Bytes = [System.Text.Encoding]::UTF8.GetBytes('{"error":"Access denied."}')
          Send-HttpBytes $Stream 403 'Forbidden' @{ 'Content-Type'='application/json'; 'Content-Length'=$Bytes.Length } $Bytes $HeadOnly
          $Client.Close()
          continue
        }
        if ([System.IO.File]::Exists($Candidate)) {
          $TargetFile = $Candidate
        } elseif ($UrlPath -notmatch '\\.[a-zA-Z0-9]{2,6}$') {
          $TargetFile = Join-Path $AppRoot 'index.html'
        }
      }

      if (-not $TargetFile -or -not [System.IO.File]::Exists($TargetFile)) {
        $Bytes = [System.Text.Encoding]::UTF8.GetBytes('Not Found')
        Send-HttpBytes $Stream 404 'Not Found' @{ 'Content-Type'='text/plain'; 'Content-Length'=$Bytes.Length } $Bytes $HeadOnly
        $Client.Close()
        continue
      }

      $Ext = [System.IO.Path]::GetExtension($TargetFile).ToLowerInvariant()
      $Mime = if ($MimeMap.ContainsKey($Ext)) { $MimeMap[$Ext] } else { 'application/octet-stream' }
      $FileInfo = New-Object System.IO.FileInfo($TargetFile)
      $Total = $FileInfo.Length

      $Start = 0L
      $End = $Total - 1
      $IsPartial = $false
      if ($RangeHeader -and $RangeHeader -match '^bytes=(\\d*)-(\\d*)$' -and $Total -gt 0) {
        $IsPartial = $true
        if ([string]::IsNullOrEmpty($Matches[1]) -and -not [string]::IsNullOrEmpty($Matches[2])) {
          $Suffix = [int64]$Matches[2]
          $Start = [Math]::Max(0L, $Total - $Suffix)
          $End = $Total - 1
        } else {
          $Start = if ([string]::IsNullOrEmpty($Matches[1])) { 0L } else { [int64]$Matches[1] }
          $End = if ([string]::IsNullOrEmpty($Matches[2])) { $Total - 1 } else { [Math]::Min($Total - 1, [int64]$Matches[2]) }
        }
      }

      $Length = [Math]::Max(0L, $End - $Start + 1)
      $StatusCode = if ($IsPartial) { 206 } else { 200 }
      $StatusText = if ($IsPartial) { 'Partial Content' } else { 'OK' }
      $RespHeaders = @{
        'Content-Type' = $Mime
        'Accept-Ranges' = 'bytes'
        'Content-Length' = $Length
        'X-Content-Type-Options' = 'nosniff'
      }
      if ($IsPartial) {
        $RespHeaders['Content-Range'] = "bytes $Start-$End/$Total"
      }

      Send-HttpBytes $Stream $StatusCode $StatusText $RespHeaders $null $true
      if (-not $HeadOnly -and $Length -gt 0) {
        $Fs = [System.IO.File]::OpenRead($TargetFile)
        try {
          [void]$Fs.Seek($Start, [System.IO.SeekOrigin]::Begin)
          $Buf = New-Object byte[] 65536
          $Rem = $Length
          while ($Rem -gt 0) {
            $ToRead = [int][Math]::Min(65536L, $Rem)
            $Read = $Fs.Read($Buf, 0, $ToRead)
            if ($Read -le 0) { break }
            $Stream.Write($Buf, 0, $Read)
            $Rem -= $Read
          }
        } finally {
          $Fs.Close()
        }
      }
    } catch {
      # client closed socket
    } finally {
      $Client.Close()
    }
  }
} finally {
  $Listener.Stop()
}
`;
}

function buildWindowsLauncherBat(): string {
  return `@echo off
setlocal
title ChessAngel 3D v${DESKTOP_PACKAGE_VERSION} - Standalone Desktop Launcher
cd /d "%~dp0"

echo ==========================================================
echo   Starting ChessAngel 3D v${DESKTOP_PACKAGE_VERSION} (Windows Desktop Edition)
echo ==========================================================

where node >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  node "%~dp0standalone-server.mjs" --open
  goto :eof
)

where python >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  python "%~dp0standalone-server.py" --open
  goto :eof
)

where py >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  py -3 "%~dp0standalone-server.py" --open
  goto :eof
)

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\\windows-server.ps1"
`;
}

function buildWindowsShortcutBat(): string {
  return `@echo off
setlocal
cd /d "%~dp0"
echo Creating "ChessAngel 3D" shortcut on your Windows Desktop...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ws = New-Object -ComObject WScript.Shell; $desk = [Environment]::GetFolderPath('Desktop'); $lnk = $ws.CreateShortcut((Join-Path $desk 'ChessAngel 3D.lnk')); $lnk.TargetPath = (Join-Path '%~dp0' 'Start-ChessAngel-Windows.bat'); $lnk.WorkingDirectory = '%~dp0'; $ico = Join-Path '%~dp0' 'app\\favicon.ico'; if (Test-Path $ico) { $lnk.IconLocation = $ico }; $lnk.Description = 'ChessAngel 3D v${DESKTOP_PACKAGE_VERSION} by Jan Rom'; $lnk.Save()"
echo Done! You can now launch ChessAngel 3D anytime from your Desktop.
pause
`;
}

function buildLinuxLauncherSh(): string {
  return `#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if command -v node >/dev/null 2>&1; then
  exec node "$SCRIPT_DIR/standalone-server.mjs" --open
fi

if command -v python3 >/dev/null 2>&1; then
  exec python3 "$SCRIPT_DIR/standalone-server.py" --open
fi

if command -v python >/dev/null 2>&1; then
  exec python "$SCRIPT_DIR/standalone-server.py" --open
fi

echo "Error: Please install python3 or nodejs (e.g. sudo apt install python3) to run ChessAngel 3D." >&2
exit 1
`;
}

function buildLinuxDesktopInstallerSh(): string {
  return `#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
chmod +x "$SCRIPT_DIR/start-chessangel-linux.sh" "$SCRIPT_DIR/standalone-server.py" "$SCRIPT_DIR/standalone-server.mjs" 2>/dev/null || true

APPS_DIR="\${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$APPS_DIR"
DESKTOP_FILE="$APPS_DIR/chessangel-3d.desktop"

cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=ChessAngel 3D v${DESKTOP_PACKAGE_VERSION}
Comment=Free 3D Educational Chess against ChessAngel (800-2400 Elo) by Jan Rom
Exec="$SCRIPT_DIR/start-chessangel-linux.sh"
Path=$SCRIPT_DIR
Icon=$SCRIPT_DIR/app/pwa-512x512.png
Terminal=false
Categories=Game;BoardGame;Education;
StartupNotify=true
EOF

chmod +x "$DESKTOP_FILE"
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$APPS_DIR" >/dev/null 2>&1 || true
fi

echo "Installed ChessAngel 3D v${DESKTOP_PACKAGE_VERSION} into your Linux Applications menu:"
echo "  $DESKTOP_FILE"
`;
}

function buildReadmeTxt(): string {
  return `======================================================================
  ChessAngel 3D v${DESKTOP_PACKAGE_VERSION} — Standalone Windows & Linux Package
  Non-profit 3D Educational Chess Application by Jan Rom (jrom.eu/)
======================================================================

Everything required to play ChessAngel 3D 100% offline — the 3D WebGL
board, Web Worker chess engine (800–2400 Elo), live 3D thinking trees,
tactical puzzles, HD Chess Angel portrait videos, voiced coaching, and
ambient music — is bundled inside this folder.

----------------------------------------------------------------------
  WINDOWS 10 / WINDOWS 11 QUICK START (No installation required)
----------------------------------------------------------------------
1. Right-click the downloaded .zip file and choose "Extract All...".
2. Open the extracted "${DESKTOP_PACKAGE_FOLDER}" folder.
3. Double-click:
     Start-ChessAngel-Windows.bat
   (Optional) Double-click "Create-Windows-Desktop-Shortcut.bat" once
   to place a "ChessAngel 3D" icon directly on your Windows Desktop.

----------------------------------------------------------------------
  LINUX QUICK START (Ubuntu, Debian, Fedora, Mint, Pop!_OS, Arch)
----------------------------------------------------------------------
1. Extract the .zip archive:
     unzip ${DESKTOP_PACKAGE_FILENAME}
     cd ${DESKTOP_PACKAGE_FOLDER}
2. Start ChessAngel 3D:
     ./start-chessangel-linux.sh
3. (Optional) Add ChessAngel 3D to your Linux Applications launcher:
     ./install-linux-desktop-entry.sh

----------------------------------------------------------------------
  USEFUL SHORTCUTS WHILE PLAYING
----------------------------------------------------------------------
- Press "F" (or click Full Screen) to toggle full-screen 3D mode.
- Saved games & PGN exports stay stored locally on your machine.
- To stop ChessAngel 3D cleanly (both the window and local server),
  click the "Exit" button in the bottom-left corner or inside the menu
  dock. You can also close the launcher terminal or press Ctrl+C.
`;
}

function collectSafeDirectoryFiles(
  rootDir: string,
  relPrefix = '',
  outMap = new Map<string, { absPath: string; stat: fs.Stats }>(),
): Map<string, { absPath: string; stat: fs.Stats }> {
  const resolvedRoot = path.resolve(rootDir);
  if (!fs.existsSync(resolvedRoot)) return outMap;

  const walk = (currentDir: string, currentRel: string): void => {
    let dirEntries: fs.Dirent[];
    try {
      dirEntries = fs
        .readdirSync(currentDir, { withFileTypes: true })
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }

    for (const entry of dirEntries) {
      if (entry.isSymbolicLink()) continue;
      if (BLOCKED_ASSET_FILENAME_RE.test(entry.name)) continue;

      const absChild = path.resolve(currentDir, entry.name);
      if (!absChild.startsWith(resolvedRoot + path.sep)) continue;

      const nextRel = currentRel ? `${currentRel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(absChild, nextRel);
      } else if (entry.isFile()) {
        try {
          const st = fs.statSync(absChild);
          if (st.size > 0) {
            outMap.set(nextRel, { absPath: absChild, stat: st });
          }
        } catch {
          // skip unreadable file
        }
      }
    }
  };

  walk(resolvedRoot, relPrefix);
  return outMap;
}

function assembleDesktopZipEntries(workspaceRoot: string): ZipVirtualEntry[] | null {
  const distDir = path.resolve(workspaceRoot, 'dist');
  const publicDir = path.resolve(workspaceRoot, 'public');
  const distIndex = path.join(distDir, 'index.html');
  if (!fs.existsSync(distIndex)) {
    return null;
  }

  // Start with all compiled production files in dist/, then overlay any live media assets from public/
  const appFiles = collectSafeDirectoryFiles(distDir);
  if (fs.existsSync(publicDir)) {
    const publicFiles = collectSafeDirectoryFiles(publicDir);
    for (const [relPath, fileInfo] of publicFiles.entries()) {
      // Never overwrite compiled dist/index.html with unbundled root files
      if (relPath.toLowerCase() === 'index.html') continue;
      const existing = appFiles.get(relPath);
      if (!existing || fileInfo.stat.mtimeMs >= existing.stat.mtimeMs) {
        appFiles.set(relPath, fileInfo);
      }
    }
  }

  const entries: ZipVirtualEntry[] = [
    createMemoryZipEntry('README-WINDOWS-LINUX.txt', buildReadmeTxt(), false, true),
    createMemoryZipEntry('Start-ChessAngel-Windows.bat', buildWindowsLauncherBat(), false, true),
    createMemoryZipEntry(
      'Create-Windows-Desktop-Shortcut.bat',
      buildWindowsShortcutBat(),
      false,
      true,
    ),
    createMemoryZipEntry('start-chessangel-linux.sh', buildLinuxLauncherSh(), true, false),
    createMemoryZipEntry(
      'install-linux-desktop-entry.sh',
      buildLinuxDesktopInstallerSh(),
      true,
      false,
    ),
    createMemoryZipEntry('standalone-server.mjs', buildStandaloneNodeServerMjs(), true, false),
    createMemoryZipEntry('standalone-server.py', buildStandalonePythonServerPy(), true, false),
    createMemoryZipEntry(
      'scripts/windows-server.ps1',
      buildWindowsPowerShellServerPs1(),
      false,
      true,
    ),
  ];

  const sortedRelPaths = Array.from(appFiles.keys()).sort((a, b) => a.localeCompare(b));
  for (const rel of sortedRelPaths) {
    const info = appFiles.get(rel)!;
    const shouldDeflate = COMPRESSIBLE_EXT_RE.test(rel) && info.stat.size <= 8 * 1024 * 1024;
    const crcInfo = computeFileCrcAndCompression(info.absPath, info.stat, shouldDeflate);
    const zipPath = `${DESKTOP_PACKAGE_FOLDER}/app/${rel}`;
    const useDeflatedPayload =
      shouldDeflate &&
      crcInfo.compressedPayload !== undefined &&
      crcInfo.compressedPayload.length < info.stat.size;

    if (useDeflatedPayload && crcInfo.compressedPayload) {
      entries.push({
        kind: 'memory',
        zipPath,
        nameBuf: Buffer.from(zipPath, 'utf8'),
        unixMode: 0o100644,
        method: 8,
        mtime: info.stat.mtime,
        uncompressedSize: info.stat.size,
        compressedSize: crcInfo.compressedPayload.length,
        crc32: crcInfo.crc32,
        memoryPayload: crcInfo.compressedPayload,
      });
    } else {
      entries.push({
        kind: 'disk',
        zipPath,
        nameBuf: Buffer.from(zipPath, 'utf8'),
        unixMode: 0o100644,
        method: 0,
        mtime: info.stat.mtime,
        uncompressedSize: info.stat.size,
        compressedSize: info.stat.size,
        crc32: crcInfo.crc32,
        diskAbsPath: info.absPath,
      });
    }
  }

  return entries;
}

function getLatestMtimeMs(dirPath: string): number {
  let latest = 0;
  const walk = (current: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        try {
          const st = fs.statSync(full);
          if (st.mtimeMs > latest) latest = st.mtimeMs;
        } catch {
          // ignore
        }
      }
    }
  };
  walk(dirPath);
  return latest;
}

export async function ensureDesktopDistReady(workspaceRoot: string): Promise<boolean> {
  const distIndex = path.resolve(workspaceRoot, 'dist', 'index.html');
  let needsBuild = !fs.existsSync(distIndex);

  if (!needsBuild) {
    try {
      const distMtime = fs.statSync(distIndex).mtimeMs;
      const srcMtime = getLatestMtimeMs(path.resolve(workspaceRoot, 'src'));
      const htmlStat = fs.existsSync(path.resolve(workspaceRoot, 'index.html'))
        ? fs.statSync(path.resolve(workspaceRoot, 'index.html')).mtimeMs
        : 0;
      if (Math.max(srcMtime, htmlStat) > distMtime + 1500) {
        needsBuild = true;
      }
    } catch {
      needsBuild = true;
    }
  }

  if (!needsBuild) return true;

  if (!inFlightDistBuild) {
    inFlightDistBuild = new Promise<boolean>((resolve) => {
      const viteCli = path.resolve(workspaceRoot, 'node_modules', 'vite', 'bin', 'vite.js');
      if (!fs.existsSync(viteCli)) {
        resolve(fs.existsSync(distIndex));
        return;
      }
      execFile(
        process.execPath,
        [viteCli, 'build'],
        {
          cwd: workspaceRoot,
          timeout: 180_000,
          maxBuffer: 16 * 1024 * 1024,
          env: { ...process.env, NODE_ENV: 'production' },
        },
        (err) => {
          crcCache.clear();
          resolve(!err && fs.existsSync(distIndex));
        },
      );
    }).finally(() => {
      inFlightDistBuild = null;
    });
  }

  return inFlightDistBuild;
}

function writeBufferChunk(res: express.Response, buf: Buffer): Promise<void> {
  if (res.destroyed || res.writableEnded) {
    return Promise.reject(new Error('Client disconnected'));
  }
  if (res.write(buf)) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const onDrain = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      reject(new Error('Client disconnected'));
    };
    const cleanup = () => {
      res.off('drain', onDrain);
      res.off('close', onClose);
      res.off('error', onClose);
    };
    res.once('drain', onDrain);
    res.once('close', onClose);
    res.once('error', onClose);
  });
}

function streamDiskFileToResponse(
  res: express.Response,
  absPath: string,
  expectedBytes: number,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (res.destroyed || res.writableEnded) {
      reject(new Error('Client disconnected'));
      return;
    }

    let written = 0;
    let settled = false;
    let waitingForDrain = false;
    let fileEnded = false;

    const rs = fs.createReadStream(absPath, { highWaterMark: 128 * 1024 });

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      res.off('drain', onDrain);
      res.off('close', onResClose);
      res.off('error', onResError);
      rs.off('data', onData);
      rs.off('end', onEnd);
      rs.off('error', onReadError);
      if (err) {
        rs.destroy();
        reject(err);
      } else {
        resolve();
      }
    };

    const onDrain = () => {
      waitingForDrain = false;
      if (fileEnded) {
        if (written !== expectedBytes) {
          finish(new Error('File size changed during archive stream'));
        } else {
          finish();
        }
      } else {
        rs.resume();
      }
    };

    const onResClose = () => {
      if (!res.writableFinished) {
        finish(new Error('Download aborted by client'));
      }
    };

    const onResError = (err: Error) => {
      finish(err);
    };

    const onReadError = (err: Error) => {
      finish(err);
    };

    const onData = (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      written += buf.length;
      if (!res.write(buf)) {
        waitingForDrain = true;
        rs.pause();
      }
    };

    const onEnd = () => {
      fileEnded = true;
      if (!waitingForDrain) {
        if (written !== expectedBytes) {
          finish(new Error('File size changed during archive stream'));
        } else {
          finish();
        }
      }
    };

    res.on('drain', onDrain);
    res.once('close', onResClose);
    res.once('error', onResError);
    rs.on('data', onData);
    rs.once('end', onEnd);
    rs.once('error', onReadError);
  });
}

export function issueDesktopDownloadTicket(): {
  ticket: string;
  downloadUrl: string;
  fileName: string;
} {
  const now = Date.now();
  for (const [k, v] of downloadTickets.entries()) {
    if (v.expiresAt <= now || v.usesRemaining <= 0) {
      downloadTickets.delete(k);
    }
  }
  while (downloadTickets.size >= MAX_ACTIVE_TICKETS) {
    const oldest = downloadTickets.keys().next().value;
    if (oldest === undefined) break;
    downloadTickets.delete(oldest);
  }

  const ticket = crypto.randomBytes(32).toString('hex');
  downloadTickets.set(ticket, {
    expiresAt: now + TICKET_TTL_MS,
    usesRemaining: 1,
  });

  return {
    ticket,
    downloadUrl: `/api/download/desktop-package?ticket=${ticket}`,
    fileName: DESKTOP_PACKAGE_FILENAME,
  };
}

export function consumeDesktopDownloadTicket(ticket: string, consumeUse = true): boolean {
  if (typeof ticket !== 'string' || !/^[0-9a-f]{64}$/i.test(ticket)) {
    return false;
  }
  const now = Date.now();
  const normalized = ticket.toLowerCase();
  const rec = downloadTickets.get(normalized);
  if (!rec) return false;
  if (rec.expiresAt <= now || rec.usesRemaining <= 0) {
    downloadTickets.delete(normalized);
    return false;
  }
  if (consumeUse) {
    rec.usesRemaining -= 1;
    if (rec.usesRemaining <= 0) {
      downloadTickets.delete(normalized);
    }
  }
  return true;
}

export async function streamDesktopPackageZip(
  req: express.Request,
  res: express.Response,
  workspaceRoot: string,
): Promise<void> {
  if (activeZipStreams >= MAX_CONCURRENT_ZIP_STREAMS) {
    res.status(503).json({
      error: 'Another desktop package download is currently streaming. Please try again in a few seconds.',
    });
    return;
  }

  const builtOk = await ensureDesktopDistReady(workspaceRoot);
  if (!builtOk) {
    res.status(503).json({
      error: 'Desktop package bundle could not be compiled. Please try again.',
    });
    return;
  }

  const entries = assembleDesktopZipEntries(workspaceRoot);
  if (!entries) {
    res.status(503).json({
      error: 'Desktop package bundle is unavailable. Please try again.',
    });
    return;
  }

  let centralDirBytes = 0;
  for (const entry of entries) {
    centralDirBytes += 46 + entry.nameBuf.length;
  }

  // Disable request/socket idle timeout for large residential downloads
  if (typeof req.setTimeout === 'function') req.setTimeout(0);
  if (typeof res.setTimeout === 'function') res.setTimeout(0);

  // CRITICAL for Google Cloud Run: omit Content-Length so Node streams with
  // Transfer-Encoding: chunked, bypassing Cloud Run's 32 MiB buffered HTTP/1.1 limit.
  res.status(200);
  if (typeof res.removeHeader === 'function') {
    res.removeHeader('Content-Length');
  }
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${DESKTOP_PACKAGE_FILENAME}"`);
  res.setHeader('Cache-Control', 'no-store, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  activeZipStreams += 1;
  try {
    const centralDirChunks: Buffer[] = [];
    let offset = 0;

    for (const entry of entries) {
      if (res.destroyed || res.writableEnded) {
        throw new Error('Client disconnected');
      }

      const { dosTime, dosDate } = toDosDateTime(entry.mtime);
      const localHdr = Buffer.allocUnsafe(30 + entry.nameBuf.length);
      localHdr.writeUInt32LE(0x04034b50, 0); // Local File Header signature
      localHdr.writeUInt16LE(20, 4); // Version needed to extract (2.0)
      localHdr.writeUInt16LE(0x0800, 6); // UTF-8 filename bit
      localHdr.writeUInt16LE(entry.method, 8);
      localHdr.writeUInt16LE(dosTime, 10);
      localHdr.writeUInt16LE(dosDate, 12);
      localHdr.writeUInt32LE(entry.crc32 >>> 0, 14);
      localHdr.writeUInt32LE(entry.compressedSize >>> 0, 18);
      localHdr.writeUInt32LE(entry.uncompressedSize >>> 0, 22);
      localHdr.writeUInt16LE(entry.nameBuf.length, 26);
      localHdr.writeUInt16LE(0, 28);
      entry.nameBuf.copy(localHdr, 30);

      await writeBufferChunk(res, localHdr);

      if (entry.kind === 'memory' && entry.memoryPayload) {
        await writeBufferChunk(res, entry.memoryPayload);
      } else if (entry.kind === 'disk' && entry.diskAbsPath) {
        await streamDiskFileToResponse(res, entry.diskAbsPath, entry.compressedSize);
      }

      const cdHdr = Buffer.allocUnsafe(46 + entry.nameBuf.length);
      cdHdr.writeUInt32LE(0x02014b50, 0); // Central Directory signature
      cdHdr.writeUInt16LE((3 << 8) | 20, 4); // UNIX creator OS (preserves chmod +x on Linux) + ZIP 2.0
      cdHdr.writeUInt16LE(20, 6);
      cdHdr.writeUInt16LE(0x0800, 8);
      cdHdr.writeUInt16LE(entry.method, 10);
      cdHdr.writeUInt16LE(dosTime, 12);
      cdHdr.writeUInt16LE(dosDate, 14);
      cdHdr.writeUInt32LE(entry.crc32 >>> 0, 16);
      cdHdr.writeUInt32LE(entry.compressedSize >>> 0, 20);
      cdHdr.writeUInt32LE(entry.uncompressedSize >>> 0, 24);
      cdHdr.writeUInt16LE(entry.nameBuf.length, 28);
      cdHdr.writeUInt16LE(0, 30);
      cdHdr.writeUInt16LE(0, 32);
      cdHdr.writeUInt16LE(0, 34);
      cdHdr.writeUInt16LE(0, 36);
      cdHdr.writeUInt32LE(((entry.unixMode & 0xffff) << 16) >>> 0, 38);
      cdHdr.writeUInt32LE(offset >>> 0, 42);
      entry.nameBuf.copy(cdHdr, 46);
      centralDirChunks.push(cdHdr);

      offset += localHdr.length + entry.compressedSize;
    }

    if (!res.destroyed && !res.writableEnded) {
      for (const cdChunk of centralDirChunks) {
        await writeBufferChunk(res, cdChunk);
      }

      const eocd = Buffer.allocUnsafe(22);
      eocd.writeUInt32LE(0x06054b50, 0); // End of Central Directory signature
      eocd.writeUInt16LE(0, 4);
      eocd.writeUInt16LE(0, 6);
      eocd.writeUInt16LE(entries.length, 8);
      eocd.writeUInt16LE(entries.length, 10);
      eocd.writeUInt32LE(centralDirBytes >>> 0, 12);
      eocd.writeUInt32LE(offset >>> 0, 16);
      eocd.writeUInt16LE(0, 20);

      await writeBufferChunk(res, eocd);
      res.end();
    }
  } catch {
    if (!res.headersSent) {
      res.status(500).json({ error: 'Desktop package download failed.' });
    } else if (!res.destroyed) {
      res.destroy();
    }
  } finally {
    activeZipStreams = Math.max(0, activeZipStreams - 1);
  }
}
