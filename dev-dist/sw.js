/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-6dff5488'], (function (workbox) { 'use strict';

	workbox.setCacheNameDetails({
	  prefix: "chessangel-v7-0-0"
	});
	self.skipWaiting();
	workbox.clientsClaim();
	/**
	 * The precacheAndRoute() method efficiently caches and responds to
	 * requests for URLs in the manifest.
	 * See https://goo.gl/S9QRab
	 */
	workbox.precacheAndRoute([{
	  "url": "/index.html",
	  "revision": "0.g1sops0lkuo"
	}], {});
	workbox.cleanupOutdatedCaches();
	workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
	  allowlist: [/^\/$/],
	  denylist: [/^\/api\//, /^\/ws$/, /^\/assets\//, /^\/voices\//, /^\/manifest\.webmanifest$/, /^\/robots\.txt$/, /^\/sitemap\.xml$/]
	}));
	workbox.registerRoute(({
	  url
	}) => url.pathname.startsWith("/api/"), new workbox.NetworkOnly(), 'GET');
	workbox.registerRoute(({
	  url
	}) => !url.searchParams.has("dlpreload") && (url.pathname.startsWith("/assets/") && /\.(mp4|webm|mp3|wav|ogg|m4a|png|jpg|jpeg|webp|svg|ico|gif)$/i.test(url.pathname) || url.pathname.startsWith("/voices/") && /\.(mp3|wav|ogg|m4a)$/i.test(url.pathname) || url.pathname === "/seduction.mp3" || url.pathname === "/manifest.webmanifest" || url.pathname === "/robots.txt" || url.pathname === "/sitemap.xml" || /^\/chess_angel_.*\.(mp4|webm|gif|jpg|jpeg|png|webp)$/i.test(url.pathname) || /^\/(pwa-|apple-touch-icon|favicon).*\.(png|ico|svg)$/i.test(url.pathname)), async ({
	  url,
	  request
	}) => {
	  try {
	    const swScope = self;
	    if (!swScope.__angelDeviceCache) swScope.__angelDeviceCache = caches.open("chessangel-studio-device-cache-v18");
	    if (!swScope.__angelRangeBlobLru) swScope.__angelRangeBlobLru = /* @__PURE__ */new Map();
	    const rangeLru = swScope.__angelRangeBlobLru;
	    const cleanHref = new URL(url.pathname, url.origin).href;
	    const rangeHeader = request.headers.get("range");
	    if (rangeHeader) {
	      let entry = rangeLru.get(cleanHref);
	      if (entry) {
	        rangeLru.delete(cleanHref);
	        rangeLru.set(cleanHref, entry);
	      } else {
	        const cached = await (await swScope.__angelDeviceCache).match(cleanHref);
	        if (cached && cached.ok) {
	          entry = {
	            blob: await cached.blob(),
	            contentType: cached.headers.get("Content-Type") || (url.pathname.endsWith(".mp4") ? "video/mp4" : "audio/mpeg")
	          };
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
	          let start;
	          let end;
	          if (!m[1] && m[2]) {
	            const suffixLen = parseInt(m[2], 10);
	            start = Math.max(0, total - suffixLen);
	            end = total - 1;
	          } else {
	            start = m[1] ? Math.min(total - 1, parseInt(m[1], 10)) : 0;
	            end = m[2] ? Math.min(total - 1, parseInt(m[2], 10)) : total - 1;
	          }
	          if (start <= end && start >= 0) {
	            const slice = entry.blob.slice(start, end + 1, entry.blob.type || void 0);
	            return new Response(slice, {
	              status: 206,
	              statusText: "Partial Content",
	              headers: {
	                "Content-Type": entry.contentType,
	                "Content-Range": `bytes ${start}-${end}/${total}`,
	                "Accept-Ranges": "bytes",
	                "Content-Length": String(end - start + 1)
	              }
	            });
	          }
	        }
	      }
	    }
	    const cached = await (await swScope.__angelDeviceCache).match(cleanHref);
	    if (cached && cached.ok) return cached.clone();
	  } catch (_unused) {}
	  return fetch(request);
	}, 'GET');
	workbox.registerRoute(({
	  url
	}) => !url.searchParams.has("dlpreload") && (url.pathname === "/assets/aistudio/angel_video_map.json" || url.pathname === "/assets/aistudio/studio_media_manifest.json"), new workbox.NetworkFirst({
	  "cacheName": "chessangel-registry-v7-0-0",
	  "networkTimeoutSeconds": 3,
	  plugins: [new workbox.CacheableResponsePlugin({
	    statuses: [200]
	  })]
	}), 'GET');

}));
