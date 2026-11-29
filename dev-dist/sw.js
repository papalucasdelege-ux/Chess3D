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
define(['./workbox-b6d9670c'], (function (workbox) { 'use strict';

	workbox.setCacheNameDetails({
	  prefix: "chessangel-v4-7"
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
	  "revision": "0.41j39sk3fs"
	}], {});
	workbox.cleanupOutdatedCaches();
	workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
	  allowlist: [/^\/$/],
	  denylist: [/^\/api\//, /^\/ws$/, /^\/assets\//, /^\/voices\//]
	}));
	workbox.registerRoute(({
	  url
	}) => url.pathname.startsWith("/api/"), new workbox.NetworkOnly(), 'GET');
	workbox.registerRoute(({
	  url
	}) => url.pathname.startsWith("/assets/aistudio/") && (url.pathname.endsWith(".mp4") || url.pathname.endsWith(".mp3")) || url.pathname.startsWith("/voices/") && url.pathname.endsWith(".mp3") || url.pathname === "/seduction.mp3", async ({
	  url,
	  request
	}) => {
	  try {
	    const cache = await caches.open("chessangel-studio-device-cache-v1");
	    const cleanHref = new URL(url.pathname, url.origin).href;
	    const cached = await cache.match(cleanHref);
	    if (cached && cached.ok) {
	      const rangeHeader = request.headers.get("range");
	      if (rangeHeader) {
	        const blob = await cached.blob();
	        const total = blob.size;
	        const m = /bytes=(\d*)-(\d*)/i.exec(rangeHeader);
	        if (m && total > 0) {
	          const start = m[1] ? Math.min(total - 1, parseInt(m[1], 10)) : 0;
	          const end = m[2] ? Math.min(total - 1, parseInt(m[2], 10)) : total - 1;
	          if (start <= end && start >= 0) {
	            const slice = blob.slice(start, end + 1, blob.type || void 0);
	            return new Response(slice, {
	              status: 206,
	              statusText: "Partial Content",
	              headers: {
	                "Content-Type": cached.headers.get("Content-Type") || (url.pathname.endsWith(".mp4") ? "video/mp4" : "audio/mpeg"),
	                "Content-Range": `bytes ${start}-${end}/${total}`,
	                "Accept-Ranges": "bytes",
	                "Content-Length": String(end - start + 1)
	              }
	            });
	          }
	        }
	      }
	      return cached.clone();
	    }
	  } catch (_unused) {}
	  return fetch(request);
	}, 'GET');
	workbox.registerRoute(({
	  url
	}) => url.pathname === "/assets/aistudio/angel_video_map.json", new workbox.NetworkFirst({
	  "cacheName": "chessangel-registry-v4-7",
	  "networkTimeoutSeconds": 3,
	  plugins: [new workbox.CacheableResponsePlugin({
	    statuses: [200]
	  })]
	}), 'GET');
	workbox.registerRoute(({
	  url
	}) => url.pathname.startsWith("/assets/aistudio/") && /\.(png|jpg|jpeg|webp|svg)$/i.test(url.pathname), new workbox.CacheFirst({
	  "cacheName": "chessangel-images-v4-7",
	  plugins: [new workbox.ExpirationPlugin({
	    maxEntries: 40,
	    maxAgeSeconds: 2592000,
	    purgeOnQuotaError: true
	  }), new workbox.CacheableResponsePlugin({
	    statuses: [200]
	  })]
	}), 'GET');

}));
