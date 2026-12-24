const CACHE_PREFIX = 'knowledge-ipad:' + new URL('./', self.location.href).pathname + ':';
const CACHE = CACHE_PREFIX + '55676c2239172b8e';
const ASSETS = ["./", "ai-generate.js", "ai-items.json", "app.js", "data.js", "english-data.js", "index.html", "library.js", "local-store.js", "manifest.webmanifest", "node.css", "node.html", "node.js", "pwa.js", "sources.html", "sources.js", "study-pwa.js", "study.css", "study.html", "study.js", "styles.css", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable.png", "icons/icon.svg", "vendor/auto-render.min.js", "vendor/KaTeX-LICENSE.txt", "vendor/katex.min.css", "vendor/katex.min.js", "vendor/pdf.mjs", "vendor/pdf.worker.mjs", "vendor/PDFjs-LICENSE.txt", "vendor/PDFjs-version.txt", "vendor/fonts/KaTeX_AMS-Regular.woff2", "vendor/fonts/KaTeX_Caligraphic-Bold.woff2", "vendor/fonts/KaTeX_Caligraphic-Regular.woff2", "vendor/fonts/KaTeX_Fraktur-Bold.woff2", "vendor/fonts/KaTeX_Fraktur-Regular.woff2", "vendor/fonts/KaTeX_Main-Bold.woff2", "vendor/fonts/KaTeX_Main-BoldItalic.woff2", "vendor/fonts/KaTeX_Main-Italic.woff2", "vendor/fonts/KaTeX_Main-Regular.woff2", "vendor/fonts/KaTeX_Math-BoldItalic.woff2", "vendor/fonts/KaTeX_Math-Italic.woff2", "vendor/fonts/KaTeX_SansSerif-Bold.woff2", "vendor/fonts/KaTeX_SansSerif-Italic.woff2", "vendor/fonts/KaTeX_SansSerif-Regular.woff2", "vendor/fonts/KaTeX_Script-Regular.woff2", "vendor/fonts/KaTeX_Size1-Regular.woff2", "vendor/fonts/KaTeX_Size2-Regular.woff2", "vendor/fonts/KaTeX_Size3-Regular.woff2", "vendor/fonts/KaTeX_Size4-Regular.woff2", "vendor/fonts/KaTeX_Typewriter-Regular.woff2"];
const BASE = new URL('./', self.location.href);
async function tell(message) {
  const clients = await self.clients.matchAll({type:'window',includeUncontrolled:true});
  clients.filter(client => client.url.startsWith(BASE.href)).forEach(client => client.postMessage(message));
}
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    let next = 0, done = 0, failed = false;
    async function download(path) {
      const url = new URL(path, BASE).href;
      if(await cache.match(url)) return;
      for(let attempt=0;attempt<3;attempt++) {
        const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 25000);
        try {
          const response = await fetch(new Request(url,{cache:'reload',signal:controller.signal}));
          if(!response.ok) throw new Error('HTTP '+response.status);
          await cache.put(url,response);
          return;
        } catch(error) {
          if(attempt===2) throw new Error('Offline resource unavailable: '+path);
        } finally { clearTimeout(timer); }
      }
    }
    async function worker() {
      while(!failed && next<ASSETS.length) {
        const path = ASSETS[next++];
        try { await download(path); } catch(error) { failed=true;throw error; }done++;
        await tell({type:'KSM_CACHE_PROGRESS',done,total:ASSETS.length});
      }
    }
    const results = await Promise.allSettled(Array.from({length:4},worker));
    const error = results.find(result => result.status==='rejected');
    if(error) { await tell({type:'KSM_CACHE_FAILED'}); throw error.reason; }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
    await tell({type:'KSM_CACHE_READY',total:ASSETS.length});
  })());
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if(req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if(req.mode === 'navigate') {
      const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 3000);
      try {
        if(self.navigator.onLine === false) throw new Error('offline');
        const fresh = await fetch(req, {signal:controller.signal});
        if(fresh.ok) await cache.put(req, fresh.clone());
        return fresh;
      } catch (_) {
        return (await cache.match(req, {ignoreSearch:true})) || (await cache.match(new URL('index.html', BASE).href)) || Response.error();
      } finally { clearTimeout(timer); }
    }
    const cached = await cache.match(req, {ignoreSearch:true});
    if(cached) return cached;
    return fetch(req);
  })());
});
