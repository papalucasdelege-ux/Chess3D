import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(() => {
  const appVersion = '7.0.0';
  const appBuildId = `7.0.0-${Date.now().toString(36)}`;

  return {
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: [
          'favicon.ico',
          'favicon-16x16.png',
          'favicon-32x32.png',
          'favicon.png',
          'apple-touch-icon.png',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
        ],
        manifest: {
          id: '/',
          name: 'ChessAngel 3D',
          short_name: 'ChessAngel',
          description:
            'Play free 3D educational chess against ChessAngel (800–2400 Elo) with live 3D thinking trees, voiced coaching, and PGN analysis. Non-profit app by Jan Rom.',
          theme_color: '#000000',
          background_color: '#000000',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          categories: ['education', 'games', 'board'],
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          cacheId: 'chessangel-v7-0-0',
          // Precache app shell, 3D chess engine, and UI bundle (icons included via includeAssets above)
          globPatterns: ['**/*.{js,css,html,ico,woff,woff2}'],
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          cleanupOutdatedCaches: true,
          clientsClaim: true,
          skipWaiting: true,
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [
            /^\/api\//,
            /^\/ws$/,
            /^\/assets\//,
            /^\/voices\//,
            /^\/manifest\.webmanifest$/,
            /^\/robots\.txt$/,
            /^\/sitemap\.xml$/,
          ],
          runtimeCaching: [
            {
              // Never cache authenticated or live API routes
              urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
            },
            {
              // Serve all Studio MP4 videos, MP3/WAV sounds, images, and static metadata directly from
              // the persistent device cache ('chessangel-studio-device-cache-v11') with full RFC 7233
              // HTTP 206 Partial Content Range slicing (while letting ?dlpreload=1 bulk preloader
              // streams go direct over network without hitting SW execution timeouts).
              urlPattern: ({ url }) =>
                !url.searchParams.has('dlpreload') &&
                ((url.pathname.startsWith('/assets/') &&
                  /\.(mp4|webm|mp3|wav|ogg|m4a|png|jpg|jpeg|webp|svg|ico|gif)$/i.test(
                    url.pathname,
                  )) ||
                  (url.pathname.startsWith('/voices/') &&
                    /\.(mp3|wav|ogg|m4a)$/i.test(url.pathname)) ||
                  url.pathname === '/seduction.mp3' ||
                  url.pathname === '/manifest.webmanifest' ||
                  url.pathname === '/robots.txt' ||
                  url.pathname === '/sitemap.xml' ||
                  /^\/chess_angel_.*\.(mp4|webm|gif|jpg|jpeg|png|webp)$/i.test(url.pathname) ||
                  /^\/(pwa-|apple-touch-icon|favicon).*\.(png|ico|svg)$/i.test(url.pathname)),
              handler: async ({ url, request }) => {
                try {
                  const swScope = self as unknown as {
                    __angelDeviceCache?: Promise<Cache>;
                    __angelRangeBlobLru?: Map<string, { blob: Blob; contentType: string }>;
                  };
                  if (!swScope.__angelDeviceCache) {
                    swScope.__angelDeviceCache = caches.open('chessangel-studio-device-cache-v18');
                  }
                  if (!swScope.__angelRangeBlobLru) {
                    swScope.__angelRangeBlobLru = new Map();
                  }
                  const rangeLru = swScope.__angelRangeBlobLru;
                  const cleanHref = new URL(url.pathname, url.origin).href;
                  const rangeHeader = request.headers.get('range');

                  if (rangeHeader) {
                    let entry = rangeLru.get(cleanHref);
                    if (entry) {
                      rangeLru.delete(cleanHref);
                      rangeLru.set(cleanHref, entry);
                    } else {
                      const cache = await swScope.__angelDeviceCache;
                      const cached = await cache.match(cleanHref);
                      if (cached && cached.ok) {
                        const blob = await cached.blob();
                        const contentType =
                          cached.headers.get('Content-Type') ||
                          (url.pathname.endsWith('.mp4') ? 'video/mp4' : 'audio/mpeg');
                        entry = { blob, contentType };
                        rangeLru.set(cleanHref, entry);
                        while (rangeLru.size > 8) {
                          const oldest = rangeLru.keys().next().value;
                          if (!oldest) break;
                          rangeLru.delete(oldest);
                        }
                      }
                    }

                    if (entry && entry.blob.size > 0) {
                      const total = entry.blob.size;
                      const m = /bytes=(\d*)-(\d*)/i.exec(rangeHeader);
                      if (m) {
                        let start: number;
                        let end: number;
                        if (!m[1] && m[2]) {
                          const suffixLen = parseInt(m[2], 10);
                          start = Math.max(0, total - suffixLen);
                          end = total - 1;
                        } else {
                          start = m[1] ? Math.min(total - 1, parseInt(m[1], 10)) : 0;
                          end = m[2] ? Math.min(total - 1, parseInt(m[2], 10)) : total - 1;
                        }
                        if (start <= end && start >= 0) {
                          const slice = entry.blob.slice(
                            start,
                            end + 1,
                            entry.blob.type || undefined,
                          );
                          return new Response(slice, {
                            status: 206,
                            statusText: 'Partial Content',
                            headers: {
                              'Content-Type': entry.contentType,
                              'Content-Range': `bytes ${start}-${end}/${total}`,
                              'Accept-Ranges': 'bytes',
                              'Content-Length': String(end - start + 1),
                            },
                          });
                        }
                      }
                    }
                  }

                  const cache = await swScope.__angelDeviceCache;
                  const cached = await cache.match(cleanHref);
                  if (cached && cached.ok) {
                    return cached.clone();
                  }
                } catch {
                  // Fall back to direct network fetch
                }
                return fetch(request);
              },
            },
            {
              // Keep video & media registries fresh online while remaining playable offline
              urlPattern: ({ url }) =>
                !url.searchParams.has('dlpreload') &&
                (url.pathname === '/assets/aistudio/angel_video_map.json' ||
                  url.pathname === '/assets/aistudio/studio_media_manifest.json'),
              handler: 'NetworkFirst',
              options: {
                cacheName: 'chessangel-registry-v7-0-0',
                networkTimeoutSeconds: 3,
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
      // Ensures 100% of Chess Angel .mp4 videos (both angel_*.mp4 and builtin_*.mp4) in
      // public/assets/aistudio/ are registered in angel_video_map.json before bundling and copied cleanly into dist/.
      {
        name: 'sync-all-angel-media-on-build',
        apply: 'build' as const,
        buildStart(): void {
          try {
            const aistudioDir = path.resolve(__dirname, 'public/assets/aistudio');
            const voicesFemaleDir = path.resolve(__dirname, 'public/voices/female');
            const mapPath = path.join(aistudioDir, 'angel_video_map.json');
            if (!fs.existsSync(aistudioDir)) return;

            const rawMap: Record<string, unknown> = fs.existsSync(mapPath)
              ? (JSON.parse(fs.readFileSync(mapPath, 'utf8')) as Record<string, unknown>)
              : {};

            const idleVariants = ((rawMap.idleVariants as Record<string, string>) || {});
            const groups = ((rawMap.groups as Record<string, string>) || {});
            const cases = ((rawMap.cases as Record<string, string>) || {});
            const escapes = ((rawMap.escapes as Record<string, string>) || {});
            const videoSizes = ((rawMap.videoSizes as Record<string, number>) || {});
            let changed = false;

            // Prune any stale map references to deleted files FIRST so builtin_*.mp4 fallbacks can fill them
            for (const dict of [idleVariants, groups, cases, escapes]) {
              for (const [k, v] of Object.entries(dict)) {
                if (typeof v !== 'string') continue;
                const clean = v.split('?')[0];
                const fname = path.basename(clean);
                if (!fs.existsSync(path.join(aistudioDir, fname))) {
                  delete dict[k];
                  changed = true;
                } else if (v !== clean) {
                  dict[k] = clean;
                  changed = true;
                }
              }
            }
            for (const topKey of ['defaultSpeaking', 'mouseIdle', 'mouseIdleWake', 'dogRunVideo', 'danceStarsVideo'] as const) {
              const val = rawMap[topKey];
              if (typeof val === 'string') {
                const clean = val.split('?')[0];
                const fname = path.basename(clean);
                if (!fs.existsSync(path.join(aistudioDir, fname))) {
                  delete rawMap[topKey];
                  changed = true;
                } else if (val !== clean) {
                  rawMap[topKey] = clean;
                  changed = true;
                }
              }
            }

            const entries = fs
              .readdirSync(aistudioDir, { withFileTypes: true })
              .filter(
                (e) =>
                  e.isFile() &&
                  /\.(mp4|webm|mov|m4v)$/i.test(e.name) &&
                  !e.name.endsWith('.old') &&
                  !e.name.includes('.opt.') &&
                  !e.name.includes('.tmp'),
              )
              // Prefer custom angel_*.mp4 ahead of builtin_*.mp4 when both exist
              .sort((a, b) => {
                const aAngel = a.name.startsWith('angel_') ? 0 : 1;
                const bAngel = b.name.startsWith('angel_') ? 0 : 1;
                return aAngel - bAngel || a.name.localeCompare(b.name);
              });

            for (const entry of entries) {
              const full = path.join(aistudioDir, entry.name);
              const stat = fs.statSync(full);
              const cleanPath = `/assets/aistudio/${entry.name}`;
              if (videoSizes[cleanPath] !== stat.size) {
                videoSizes[cleanPath] = stat.size;
                changed = true;
              }

              const mAngel = /^angel_(idle|mouse_idle|special|default|group|case|escape)_([a-z0-9_]+)\.mp4$/i.exec(
                entry.name,
              );
              if (mAngel) {
                const kind = mAngel[1].toLowerCase();
                const key = mAngel[2].toLowerCase();
                if (kind === 'idle') {
                  const normKey = key === 'idle_listening' ? 'idle_1' : key;
                  if (!idleVariants[normKey]) {
                    idleVariants[normKey] = cleanPath;
                    changed = true;
                  }
                } else if (kind === 'mouse_idle') {
                  if (key === 'wake' && !rawMap.mouseIdleWake) {
                    rawMap.mouseIdleWake = cleanPath;
                    changed = true;
                  } else if (key !== 'wake' && !rawMap.mouseIdle) {
                    rawMap.mouseIdle = cleanPath;
                    changed = true;
                  }
                } else if (kind === 'special') {
                  if (key === 'dog_run' && !rawMap.dogRunVideo) {
                    rawMap.dogRunVideo = cleanPath;
                    changed = true;
                  } else if (key === 'dance_stars' && !rawMap.danceStarsVideo) {
                    rawMap.danceStarsVideo = cleanPath;
                    changed = true;
                  }
                } else if (kind === 'default' && !rawMap.defaultSpeaking) {
                  rawMap.defaultSpeaking = cleanPath;
                  changed = true;
                } else if (kind === 'group' && !groups[key]) {
                  groups[key] = cleanPath;
                  changed = true;
                } else if (kind === 'case' && !cases[key]) {
                  cases[key] = cleanPath;
                  changed = true;
                } else if (kind === 'escape' && !escapes[key]) {
                  escapes[key] = cleanPath;
                  changed = true;
                }
                continue;
              }

              const mBuiltin = /^builtin_([a-z0-9_]+)\.mp4$/i.exec(entry.name);
              if (mBuiltin) {
                const bKey = mBuiltin[1].toLowerCase();
                if (bKey === 'default_speaking') {
                  if (!rawMap.defaultSpeaking) {
                    rawMap.defaultSpeaking = cleanPath;
                    changed = true;
                  }
                } else if (bKey === 'mouse_idle_sleep') {
                  if (!rawMap.mouseIdle) {
                    rawMap.mouseIdle = cleanPath;
                    changed = true;
                  }
                } else if (bKey === 'mouse_wake_up') {
                  if (!rawMap.mouseIdleWake) {
                    rawMap.mouseIdleWake = cleanPath;
                    changed = true;
                  }
                } else if (bKey === 'dog_run') {
                  if (!rawMap.dogRunVideo) {
                    rawMap.dogRunVideo = cleanPath;
                    changed = true;
                  }
                } else if (bKey === 'dance_stars') {
                  if (!rawMap.danceStarsVideo) {
                    rawMap.danceStarsVideo = cleanPath;
                    changed = true;
                  }
                } else if (bKey.startsWith('idle_')) {
                  if (!idleVariants[bKey]) {
                    idleVariants[bKey] = cleanPath;
                    changed = true;
                  }
                } else if (bKey.startsWith('escape_')) {
                  const escKey = bKey.slice('escape_'.length);
                  if (!escapes[escKey]) {
                    escapes[escKey] = cleanPath;
                    changed = true;
                  }
                } else if (!cases[bKey]) {
                  cases[bKey] = cleanPath;
                  changed = true;
                }
              }
            }

            // Prune dead seductionAudioVariants whose .mp3 does not exist on disk
            const sedVariants = (rawMap.seductionAudioVariants as Record<string, string>) || {};
            for (const [k, v] of Object.entries(sedVariants)) {
              if (typeof v !== 'string') continue;
              const fname = path.basename(v.split('?')[0]);
              if (!fs.existsSync(path.join(voicesFemaleDir, fname))) {
                delete sedVariants[k];
                changed = true;
              }
            }
            rawMap.seductionAudioVariants = sedVariants;

            // Ensure Udo's original barking MP3 is always present and wired in angel_video_map.json
            const udoBarkPath = path.join(aistudioDir, 'udo_bark.mp3');
            const udoOriginalBackup = path.resolve(__dirname, 'public/voices/udo_original_bark.mp3');
            if (!fs.existsSync(udoBarkPath) && fs.existsSync(udoOriginalBackup)) {
              fs.copyFileSync(udoOriginalBackup, udoBarkPath);
            }
            if (fs.existsSync(udoBarkPath) && rawMap.udoBarkAudioUrl !== '/assets/aistudio/udo_bark.mp3') {
              rawMap.udoBarkAudioUrl = '/assets/aistudio/udo_bark.mp3';
              changed = true;
            }

            // Discover bundled soundtrack MP3 files (> 200KB, excluding short voice clips and superseded Angle_45923f8a.mp3)
            const excludedMp3 = new Set([
              'seduction.mp3',
              'seduction_6.mp3',
              'thank_jan.mp3',
              'angle_45923f8a.mp3',
              'udo_bark.mp3',
            ]);
            const rawMp3Candidates = fs
              .readdirSync(aistudioDir, { withFileTypes: true })
              .filter((e) => {
                if (!e.isFile() || !/\.mp3$/i.test(e.name)) return false;
                if (excludedMp3.has(e.name.toLowerCase()) || e.name.includes('.tmp')) return false;
                try {
                  return fs.statSync(path.join(aistudioDir, e.name)).size >= 200 * 1024;
                } catch {
                  return false;
                }
              });
            const isQueenTrack = (n: string) =>
              n.toLowerCase().includes('a_beautiful_queen_and_her_infinite_re');
            const isRapTrack = (n: string) => {
              const l = n.toLowerCase();
              return l.includes('chess_angle_rap') || l.includes('chess_angel_rap');
            };
            const isMeditationalTrack = (n: string) => {
              const l = n.toLowerCase();
              return l === 'meditational.mp3' || l.startsWith('meditational_');
            };
            const isDarkAngelTrack = (n: string) => {
              const l = n.toLowerCase();
              return l === 'dark_angel.mp3' || l.startsWith('dark_angel_') || l.includes('dark_angel');
            };
            const isAngelsAlgorythmTrack = (n: string) => {
              const l = n.toLowerCase();
              return (
                l === 'angels_algorythm.mp3' ||
                l.startsWith('angels_algorythm_') ||
                l.includes('angels_algorythm') ||
                l.includes('angels_algorithm')
              );
            };
            const isGregorianEnthropyTrack = (n: string) => {
              const l = n.toLowerCase();
              return (
                l === 'gregorian_enthropy.mp3' ||
                l.startsWith('gregorian_enthropy_') ||
                l === 'gregorian_entropy.mp3' ||
                l.startsWith('gregorian_entropy_')
              );
            };
            const isLaDameAuDamierTrack = (n: string) => {
              const l = n.toLowerCase();
              return (
                l === 'dame_au_damier.mp3' ||
                l.startsWith('dame_au_damier_') ||
                l === 'la_dame_au_damier.mp3' ||
                l.startsWith('la_dame_au_damier_')
              );
            };
            const isZehntausendPfadeTrack = (n: string) => {
              const l = n.toLowerCase();
              return (
                l === '10000_pfade.mp3' ||
                l.startsWith('10000_pfade_') ||
                l.includes('10000_pfade') ||
                l.includes('10000 pfade') ||
                l.includes('zehntausend_pfade') ||
                l.includes('pfade')
              );
            };
            const isLegacyAngleFile = (n: string) => {
              const l = n.toLowerCase();
              return l === 'angle_45923f8a.mp3' || /^angle_[0-9a-f]{8}\.mp3$/.test(l);
            };
            const dedicatedAngelTrack = rawMp3Candidates
              .filter(
                (e) =>
                  !isQueenTrack(e.name) &&
                  !isRapTrack(e.name) &&
                  !isMeditationalTrack(e.name) &&
                  !isDarkAngelTrack(e.name) &&
                  !isAngelsAlgorythmTrack(e.name) &&
                  !isGregorianEnthropyTrack(e.name) &&
                  !isLaDameAuDamierTrack(e.name) &&
                  !isZehntausendPfadeTrack(e.name) &&
                  !isLegacyAngleFile(e.name),
              )
              .sort((a, b) => {
                const la = a.name.toLowerCase();
                const lb = b.name.toLowerCase();
                if (la === 'chess_angle_2f568dfd.mp3') return -1;
                if (lb === 'chess_angle_2f568dfd.mp3') return 1;
                if (la === 'chess_angel_theme.mp3') return -1;
                if (lb === 'chess_angel_theme.mp3') return 1;
                return (
                  fs.statSync(path.join(aistudioDir, b.name)).mtimeMs -
                  fs.statSync(path.join(aistudioDir, a.name)).mtimeMs
                );
              })[0];
            const mp3Entries = rawMp3Candidates
              .filter((e) => {
                if (dedicatedAngelTrack && isLegacyAngleFile(e.name)) return false;
                return true;
              })
              .sort((a, b) => {
                const rank = (name: string) => {
                  if (isQueenTrack(name)) return 0;
                  if (isRapTrack(name)) return 1;
                  if (dedicatedAngelTrack && name === dedicatedAngelTrack.name) return 2;
                  if (isLegacyAngleFile(name)) return 2;
                  if (isMeditationalTrack(name)) return 3;
                  if (isDarkAngelTrack(name)) return 4;
                  if (isAngelsAlgorythmTrack(name)) return 5;
                  if (isGregorianEnthropyTrack(name)) return 6;
                  if (isLaDameAuDamierTrack(name)) return 7;
                  if (isZehntausendPfadeTrack(name)) return 8;
                  return 9;
                };
                return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name);
              });
            const discoveredMusicTracks: Array<{ id: string; title: string; url: string }> = [];
            const seenMusicIds = new Set<string>();
            for (const mp3 of mp3Entries) {
              const isChosenAngel =
                (dedicatedAngelTrack && mp3.name === dedicatedAngelTrack.name) ||
                (!dedicatedAngelTrack && isLegacyAngleFile(mp3.name));
              if (!isChosenAngel && mp3.name.toLowerCase() === 'chess_angel_theme.mp3') {
                continue;
              }
              const title = isQueenTrack(mp3.name)
                ? "Queen's Infinite Reign"
                : isRapTrack(mp3.name)
                  ? 'Chess Angel Rap'
                  : isChosenAngel
                    ? 'Chess Angel'
                    : isMeditationalTrack(mp3.name)
                      ? 'Meditational'
                      : isDarkAngelTrack(mp3.name)
                        ? 'Dark Angel'
                        : isAngelsAlgorythmTrack(mp3.name)
                          ? 'Angels Algorythm'
                          : isGregorianEnthropyTrack(mp3.name)
                            ? 'Gregorian Enthropy'
                            : isLaDameAuDamierTrack(mp3.name)
                              ? 'La Dame au Damier'
                              : isZehntausendPfadeTrack(mp3.name)
                                ? '10000 Pfade'
                                : mp3.name
                                    .replace(/\.mp3$/i, '')
                                    .replace(/_[0-9a-f]{8}$/i, '')
                                    .replace(/[_-]+/g, ' ')
                                    .replace(/\s+/g, ' ')
                                    .trim()
                                    .replace(/\b\w/g, (c) => c.toUpperCase())
                                    .slice(0, 48) || 'Chess Angel Track';
              const id = isQueenTrack(mp3.name)
                ? 'queen_infinite_reign'
                : isRapTrack(mp3.name)
                  ? 'chess_angel_rap'
                  : isChosenAngel
                    ? 'chess_angel_theme'
                    : isMeditationalTrack(mp3.name)
                      ? 'meditational'
                      : isDarkAngelTrack(mp3.name)
                        ? 'dark_angel'
                        : isAngelsAlgorythmTrack(mp3.name)
                          ? 'angels_algorythm'
                          : isGregorianEnthropyTrack(mp3.name)
                            ? 'gregorian_enthropy'
                            : isLaDameAuDamierTrack(mp3.name)
                              ? 'la_dame_au_damier'
                              : isZehntausendPfadeTrack(mp3.name)
                                ? '10000_pfade'
                                : mp3.name
                                    .replace(/\.mp3$/i, '')
                                    .toLowerCase()
                                    .replace(/[^a-z0-9]+/g, '_')
                                    .replace(/^_+|_+$/g, '') || 'chess_angel_track';
              if (seenMusicIds.has(id)) continue;
              seenMusicIds.add(id);
              discoveredMusicTracks.push({
                id,
                title,
                url: `/assets/aistudio/${mp3.name}`,
              });
            }
            if (
              !seenMusicIds.has('10000_pfade') &&
              fs.existsSync(path.join(aistudioDir, '10000_Pfade_22d5a2a1.mp3'))
            ) {
              discoveredMusicTracks.push({
                id: '10000_pfade',
                title: '10000 Pfade',
                url: '/assets/aistudio/10000_Pfade_22d5a2a1.mp3',
              });
            }
            if (
              discoveredMusicTracks.length > 0 &&
              JSON.stringify(rawMap.musicTracks || []) !== JSON.stringify(discoveredMusicTracks)
            ) {
              rawMap.musicTracks = discoveredMusicTracks;
              changed = true;
            }

            // Prune any stale videoDurations entries whose .mp4 is no longer on disk
            const videoDurations = (rawMap.videoDurations as Record<string, number>) || {};
            for (const k of Object.keys(videoDurations)) {
              const fname = path.basename(k.split('?')[0]);
              if (!fs.existsSync(path.join(aistudioDir, fname))) {
                delete videoDurations[k];
                changed = true;
              }
            }

            const wavingHelloPath = path.join(aistudioDir, 'waving_hello_abc4f35b.mp4');
            if (fs.existsSync(wavingHelloPath) && !cases.intro_2) {
              cases.intro_2 = '/assets/aistudio/waving_hello_abc4f35b.mp4';
              changed = true;
            }

            if (changed) {
              rawMap.idleVariants = idleVariants;
              rawMap.groups = groups;
              rawMap.cases = cases;
              rawMap.escapes = escapes;
              rawMap.videoDurations = videoDurations;
              rawMap.videoSizes = videoSizes;
              fs.writeFileSync(mapPath, JSON.stringify(rawMap, null, 2), 'utf8');
            }

            // Keep studio_media_manifest.json synchronized with EVERY video, sound, image, and other file in public/
            const publicRootDir = path.resolve(__dirname, 'public');
            const highPriorityPaths = new Set([
              '/manifest.webmanifest',
              '/robots.txt',
              '/sitemap.xml',
              '/assets/aistudio/angel_video_map.json',
              '/pwa-192x192.png',
              '/favicon.png',
              '/assets/aistudio/udo_8d64da14.png',
              '/assets/aistudio/manifest_background.jpg',
              '/assets/aistudio/chess3D-angel_414f5812.png',
              '/assets/aistudio/just_shaking_head_no_words_591ed115.mp4',
              '/assets/aistudio/angel_default_speaking_default.mp4',
              '/assets/aistudio/angel_case_intro.mp4',
              '/assets/aistudio/waving_hello_abc4f35b.mp4',
              '/assets/aistudio/angel_case_undo_done.mp4',
              '/assets/aistudio/angel_case_undo_done_2.mp4',
              '/assets/aistudio/angel_case_undo_done_3.mp4',
              '/assets/aistudio/angel_case_undo_done_4.mp4',
              '/assets/aistudio/angel_case_angel_muted.mp4',
              '/assets/aistudio/angel_case_ask_promotion_2.mp4',
              '/assets/aistudio/angel_case_checkmate_lose.mp4',
              '/assets/aistudio/angel_case_checkmate_lose_2.mp4',
              '/assets/aistudio/angel_case_checkmate_lose_constructed.mp4',
              '/assets/aistudio/angel_case_warn_fork_2step.mp4',
              '/assets/aistudio/angel_case_warn_fork_2step_2.mp4',
              '/assets/aistudio/angel_escape_point_you.mp4',
              '/assets/aistudio/angel_escape_point_me.mp4',
              '/assets/aistudio/angel_escape_push_button.mp4',
              '/assets/aistudio/udo_bark.mp3',
              '/voices/female/intro_v1.mp3',
              '/voices/female/intro_v2.mp3',
              '/voices/female/intro_v3.mp3',
              '/voices/female/new_match_v1.mp3',
              '/voices/female/thank_jan.mp3',
              '/voices/female/angel_muted_v1.mp3',
              '/voices/female/angel_muted_v2.mp3',
              '/voices/female/angel_muted_v3.mp3',
            ]);
            const manifestItems: Array<{
              url: string;
              kind: 'video' | 'audio' | 'image' | 'other';
              category: string;
              label: string;
              bytes: number;
              priority: number;
            }> = [];
            const seenManifestUrls = new Set<string>();
            const pushManifestItem = (
              url: string,
              kind: 'video' | 'audio' | 'image' | 'other',
              category: string,
              bytes: number,
              priority: number,
            ) => {
              if (seenManifestUrls.has(url)) return;
              seenManifestUrls.add(url);
              manifestItems.push({
                url,
                kind,
                category,
                label: path.basename(url),
                bytes,
                priority,
              });
            };

            const hasDedicatedAngelMp3 = fs.existsSync(
              path.join(aistudioDir, 'Chess_Angle_2f568dfd.mp3'),
            );

            const scanPublicDir = (dirAbs: string, urlPrefix: string) => {
              if (!fs.existsSync(dirAbs)) return;
              const entries = fs
                .readdirSync(dirAbs, { withFileTypes: true })
                .sort((a, b) => a.name.localeCompare(b.name));
              for (const entry of entries) {
                const fullPath = path.join(dirAbs, entry.name);
                const publicUrl = `${urlPrefix}/${entry.name}`;
                if (entry.isDirectory()) {
                  scanPublicDir(fullPath, publicUrl);
                  continue;
                }
                if (!entry.isFile()) continue;
                const lower = entry.name.toLowerCase();
                if (
                  lower.endsWith('.old') ||
                  lower.includes('.tmp') ||
                  lower.includes('.opt.') ||
                  lower === 'studio_media_manifest.json' ||
                  lower === '_headers' ||
                  lower === '_redirects'
                ) {
                  continue;
                }
                if (hasDedicatedAngelMp3 && publicUrl.toLowerCase() === '/assets/aistudio/angle_45923f8a.mp3') {
                  // Still include all physical MP3 files on disk in the totalized device manifest without exception
                }

                const sz = fs.statSync(fullPath).size;
                if (/\.(mp4|webm)$/i.test(lower)) {
                  const pr = highPriorityPaths.has(publicUrl)
                    ? 0
                    : lower.includes('_idle_')
                      ? 1
                      : 2;
                  pushManifestItem(publicUrl, 'video', 'studio-video', sz, pr);
                } else if (/\.(mp3|wav|ogg|m4a)$/i.test(lower)) {
                  const isVoice = publicUrl.startsWith('/voices/female/');
                  const isMusic =
                    !isVoice &&
                    sz >= 200 * 1024 &&
                    lower !== 'udo_bark.mp3' &&
                    lower !== 'udo_original_bark.mp3';
                  const pr = highPriorityPaths.has(publicUrl)
                    ? 0
                    : isVoice
                      ? lower.endsWith('_v1.mp3')
                        ? 1
                        : 2
                      : isMusic
                        ? 3
                        : 1;
                  const cat = isVoice
                    ? 'studio-voice'
                    : isMusic
                      ? 'studio-music'
                      : 'studio-audio';
                  pushManifestItem(publicUrl, 'audio', cat, sz, pr);
                } else if (/\.(jpg|jpeg|png|webp|svg|ico|gif)$/i.test(lower)) {
                  const pr = highPriorityPaths.has(publicUrl) ? 0 : 1;
                  pushManifestItem(publicUrl, 'image', 'studio-image', sz, pr);
                } else if (/\.(json|webmanifest|xml|txt)$/i.test(lower)) {
                  const pr = highPriorityPaths.has(publicUrl) ? 0 : 1;
                  pushManifestItem(publicUrl, 'other', 'studio-other', sz, pr);
                }
              }
            };

            scanPublicDir(publicRootDir, '');

            manifestItems.sort((a, b) => a.priority - b.priority || a.url.localeCompare(b.url));
            const manifestPath = path.join(aistudioDir, 'studio_media_manifest.json');
            const videoCount = manifestItems.filter((i) => i.kind === 'video').length;
            const audioCount = manifestItems.filter((i) => i.kind === 'audio').length;
            const imageCount = manifestItems.filter((i) => i.kind === 'image').length;
            const otherCount = manifestItems.filter((i) => i.kind === 'other').length;
            const nextManifestJson = JSON.stringify(
              {
                videoCount,
                audioCount,
                imageCount,
                otherCount,
                mp4Count: videoCount,
                mp3Count: audioCount,
                totalCount: manifestItems.length,
                totalBytes: manifestItems.reduce((s, i) => s + i.bytes, 0),
                items: manifestItems,
              },
              null,
              2,
            );
            const prevManifestJson = fs.existsSync(manifestPath)
              ? fs.readFileSync(manifestPath, 'utf8')
              : '';
            if (prevManifestJson !== nextManifestJson) {
              fs.writeFileSync(manifestPath, nextManifestJson, 'utf8');
            }
          } catch {
            // Continue build cleanly if source directory is read-only
          }
        },
        closeBundle(error?: Error): void {
          if (error) return;
          const distDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(distDir)) return;
          for (const sub of ['assets', 'voices']) {
            const srcSub = path.resolve(__dirname, 'public', sub);
            const dstSub = path.resolve(distDir, sub);
            if (fs.existsSync(srcSub)) {
              fs.cpSync(srcSub, dstSub, {
                recursive: true,
                force: true,
                filter: (srcPath) => !srcPath.endsWith('.old'),
              });
            }
          }
          for (const rootFile of [
            'seduction.mp3',
            'chess_angel_midgame_tree_animation.mp4',
            'chess_angel_midgame_tree_animation.gif',
            'chess_angel_thinking_tree_top_view.jpg',
            '_headers',
            '_redirects',
            'robots.txt',
            'sitemap.xml',
            'favicon.ico',
            'favicon-16x16.png',
            'favicon-32x32.png',
            'favicon.png',
            'apple-touch-icon.png',
            'pwa-192x192.png',
            'pwa-512x512.png',
            'pwa-maskable-512x512.png',
          ]) {
            const srcFile = path.resolve(__dirname, 'public', rootFile);
            if (fs.existsSync(srcFile)) {
              fs.copyFileSync(srcFile, path.resolve(distDir, rootFile));
            }
          }
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build' as const,
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'chess.js',
        'three',
      ],
    },
    esbuild: {
      legalComments: 'none' as const,
    },
    build: {
      sourcemap: false,
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      // When watching is enabled, ignore Studio media & session writes so uploading/baking never reloads the preview.
      watch:
        process.env.DISABLE_HMR === 'true'
          ? null
          : {
              ignored: [
                '**/public/assets/aistudio/**',
                '**/public/voices/**',
                '**/dist/**',
                '**/.studio-sessions.json',
                '**/.trial-access-store.json',
              ],
            },
      fs: {
        strict: true,
        allow: [path.resolve(__dirname, '.')],
        deny: [
          '.env',
          '.env.*',
          '*.{crt,pem}',
          '**/.git/**',
          '**/.aistudio/**',
          '.studio-*',
          '.trial-*',
          'server.ts',
          '**/server/**',
          'vite.config.ts',
          'netlify.toml',
        ],
      },
    },
  };
});
