// Telefon/kompyuterga oʻrnatiladigan ilova (PWA) fayllarini yigʻadi:
//   node manba/ilova.js
// manba/sahifa.html (Claude'dagi artifact bilan bir xil sahifa) -> index.html (toʻliq HTML hujjat)
// va sw.js (internetsiz ishlash uchun kesh). sahifa.html oʻzgarganda qayta ishga tushiring.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dir = __dirname;
const root = path.join(dir, '..');
const read = f => fs.readFileSync(path.join(root, f));
const { INSTALL_CSS, INSTALL_JS } = require('../server/ornatish.js'); // ruxsat sahifalari bilan bir xil oʻrnatish yordamchisi
const sha = buf => crypto.createHash('sha1').update(buf).digest('hex');

const page = fs.readFileSync(path.join(dir, 'sahifa.html'), 'utf8');
const cut = page.indexOf('<style>');
if (cut < 0) throw new Error('sahifa.html da <style> topilmadi');
const preamble = page.slice(0, cut)
  .split('\n')
  .filter(l => l.trim() && !/charset=|name="viewport"|claude:/.test(l))
  .join('\n');
const body = page.slice(cut);

const icons = ['icon-192.png', 'icon-512.png', 'maskable-512.png', 'apple-touch-icon.png'].map(f => sha(read('icons/' + f))).join('');
const version = sha(page + sha(fs.readFileSync(__filename)) + sha(read('words.json')) + sha(read('sentences.json')) + sha(read('grammatika.json')) + sha(read('audio/index.json')) + icons).slice(0, 10);
const audioVersion = sha(read('audio/index.json')).slice(0, 10);

const html = `<!doctype html>
<html lang="uz">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="description" content="4000 ta turkcha soʻzni (A1 dan B2 gacha) oʻzbek tilida oʻrgatadigan ilova: 4 variantli test, gap tuzish, tarjima va talaffuz.">
<meta name="theme-color" content="#6D1A2A">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" type="image/png" sizes="192x192" href="icons/icon-192.png">
<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Türkçe">
${preamble}
<style>
:root { padding-top: env(safe-area-inset-top, 0px); padding-bottom: env(safe-area-inset-bottom, 0px); color-scheme: dark; }
body { margin: 0; font-size: 14px; }
img { max-width: 100%; }
[hidden] { display: none !important; }
.install-btn {
  position: fixed; left: 50%; transform: translateX(-50%); z-index: 30;
  bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  display: inline-flex; align-items: center; gap: 8px; padding: 12px 20px; border: 0; border-radius: 999px;
  background: #8B5CF6; color: #fff; font: 700 15px/1 system-ui, sans-serif; box-shadow: 0 6px 20px rgba(0,0,0,.45);
}
</style>
<style>${INSTALL_CSS}</style>
</head>
<body>
${body}
<button class="install-btn" id="updateBtn" type="button" hidden>⟳ Yangi versiya tayyor · Yangilash</button>
<script>
(() => {
  // App version ${version}
  // Oʻrnatish taklifi (Android tugmasi, iPhone yoʻriqnomasi, Telegram ichki brauzeri): server/ornatish.js
  if (!window.claude) (${INSTALL_JS})(false);
  // Yangilanishlar: ilova har ochilganda (fondan qaytganda ham) yangi versiyani tekshiradi.
  // Yangi versiya oʻrnatilsa: bosh sahifada boʻlsa darhol yangilanadi, aks holda «Yangilash» tugmasi chiqadi.
  if ('serviceWorker' in navigator) window.addEventListener('load', () => {
    const hadController = !!navigator.serviceWorker.controller;
    const upd = document.getElementById('updateBtn');
    upd.addEventListener('click', () => location.reload());
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return;
      if (!location.hash || location.hash === '#bosh') location.reload(); else upd.hidden = false;
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
      const check = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
      setInterval(check, 30 * 60 * 1000);
    }).catch(() => {});
  });
})();
</script>
</body>
</html>
`;

const sw = `// Avtomatik yaratilgan: node manba/ilova.js. Qoʻlda tahrir qilmang.
const CORE = 'turkce4000-core-${version}';
const AUDIO = 'turkce4000-audio-${audioVersion}';
const VOICE = 'turkce4000-voice-1';
// Telefon xotirasini band qilmaslik uchun faqat oxirgi eshitilgan shuncha ovoz fayli saqlanadi (bir necha MB).
const AUDIO_KEEP = 16;
const CORE_FILES = ['./', 'index.html', 'words.json', 'sentences.json', 'grammatika.json', 'audio/index.json', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CORE).then(c => c.addAll(CORE_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('turkce4000-') && k !== CORE && k !== AUDIO && k !== VOICE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
async function trimAudio(c) {
  const keys = await c.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - AUDIO_KEEP))) await c.delete(k);
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Ovoz fayllari: oxirgi AUDIO_KEEP tasi keshda turadi (ular internetsiz ham ishlaydi), qolganlari kerak boʻlganda yuklanadi
  if (url.origin === location.origin && url.pathname.includes('/audio/') && url.pathname.endsWith('.mp3')) {
    e.respondWith(caches.open(AUDIO).then(async c => {
      const hit = await c.match(req);
      if (hit) {
        // eng soʻnggi ishlatilgan deb belgilash: oʻchirib, oxiriga qayta qoʻyamiz
        e.waitUntil(hit.clone().blob().then(b => c.delete(req).then(() => c.put(req, new Response(b, { headers: hit.headers })))).catch(() => {}));
        return hit;
      }
      const res = await fetch(req);
      if (res.ok) e.waitUntil(c.put(req, res.clone()).then(() => trimAudio(c)).catch(() => {}));
      return res;
    }));
    return;
  }
  // Google ovozi: bir marta eshitilgani telefonda saqlanadi (oxirgi 150 tasi)
  if (url.origin === location.origin && url.pathname === '/api/ovoz') {
    e.respondWith(caches.open(VOICE).then(async c => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) e.waitUntil(c.put(req, res.clone()).then(async () => { const k = await c.keys(); for (const x of k.slice(0, Math.max(0, k.length - 150))) await c.delete(x); }).catch(() => {}));
      return res;
    }));
    return;
  }
  // Ilovaning oʻz fayllari: avval internetdan (yangilanishlar uchun), boʻlmasa keshdan
  if (url.origin === location.origin) {
    // no-cache: telefon eski nusxani eslab qolgan boʻlsa ham, serverdan yangisini soʻraydi
    e.respondWith(fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' })).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CORE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
    return;
  }
  // Shriftlar: keshdan, orqa fonda yangilanadi
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(CORE).then(async c => {
      const hit = await c.match(req);
      const net = fetch(req).then(res => { c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
  }
});
`;

fs.writeFileSync(path.join(root, 'index.html'), html);
fs.writeFileSync(path.join(root, 'sw.js'), sw);
console.log('index.html va sw.js tayyor (versiya ' + version + ', ovoz ' + audioVersion + ')');
