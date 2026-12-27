import { INSTALL_CSS, INSTALL_JS } from './ornatish.js';
import { ovoz, sample, prepare, setVoice, voiceOf, adminBox } from './ovoz.js';
// Türkçe 4000 — kirish nazorati va AI proksi (QORALAMA).
// Oqim: odam saytni ochadi → ismini yozib ruxsat soʻraydi → egasi /admin da tasdiqlaydi
// → shu qurilma (cookie) ilovani ochadi. Havolani boshqaga bersa ham, u yana ruxsat soʻrashi kerak.

const COOKIE = 'tk';
const enc = new TextEncoder();

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const html = (b, s = 200, gate = true) => new Response(page(b, gate), { status: s, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
const ahtml = (b, s = 200) => html(b, s, false); // admin sahifalarida oʻrnatish taklifi yoʻq
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);

function cookie(req, name) {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
}
function setCookie(name, val, days) {
  return `${name}=${encodeURIComponent(val)}; Path=/; Max-Age=${days * 86400}; HttpOnly; Secure; SameSite=Lax`;
}
// Lax: boshqa saytdagi havoladan (Telegram, chat) ochilganda ham cookie yuboriladi; begona saytdan POST yuborilmaydi.
function withCookie(res, c) {
  const r = new Response(res.body, res); r.headers.append('set-cookie', c); return r;
}
function token() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return [...b].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function same(a, b) { // vaqt boʻyicha teng solishtirish (parol uchun)
  const [x, y] = await Promise.all([a, b].map(v => crypto.subtle.digest('SHA-256', enc.encode(String(v || '')))));
  const p = new Uint8Array(x), q = new Uint8Array(y); let d = 0;
  for (let i = 0; i < p.length; i++) d |= p[i] ^ q[i];
  return d === 0;
}

// KV yozuvi: dev:<token> = { name, note, status: 'pending'|'ok'|'no', at }
async function getDev(env, t) { return t ? env.ACCESS.get('dev:' + t, 'json') : null; }
async function putDev(env, t, d) { await env.ACCESS.put('dev:' + t, JSON.stringify(d)); }

export default {
  async scheduled(ev, env, ctx) { ctx.waitUntil(prepare(env)); },
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;

    if (p.startsWith('/admin')) return admin(req, env, url);
    // Oʻrnatish uchun kerakli fayllar ruxsatsiz ham beriladi (dars fayllari emas)
    if (p === '/manifest.webmanifest' || p.startsWith('/icons/')) return env.ASSETS.fetch(req);

    const t = cookie(req, COOKIE);
    const dev = await getDev(env, t);

    if (p === '/ruxsat' && req.method === 'POST') {
      const f = await req.formData();
      const name = String(f.get('name') || '').trim().slice(0, 60);
      const note = String(f.get('note') || '').trim().slice(0, 200);
      if (!name) return html(askForm('Ismingizni yozing.'), 400);
      const nt = dev ? t : token();
      await putDev(env, nt, { name, note, status: 'pending', at: Date.now() });
      return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': setCookie(COOKIE, nt, 365) } });
    }

    // Kutish sahifasi shu yerdan holatni soʻraydi (sahifa oʻzi yangilanadi)
    if (p === '/holat') return dev ? withCookie(json({ status: dev.status }), setCookie(COOKIE, t, 365)) : json({ status: 'none' });

    if (!dev || dev.status !== 'ok') {
      if (p.startsWith('/api/')) return json({ error: 'ruxsat yoʻq' }, 403);
      // Sahifa boʻlmagan soʻrovlar (soʻz fayllari va h.k.) — 401, ilova keshiga notoʻgʻri narsa tushmasin
      const nav = req.headers.get('sec-fetch-mode') === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
      if (!nav) return json({ error: 'ruxsat yoʻq' }, 401);
      if (!dev) return html(askForm(t ? 'Bu qurilma roʻyxatda topilmadi. Qaytadan ruxsat soʻrang. (kod: T1)' : ''));
      if (dev.status === 'pending') return withCookie(html(waitPage(dev.name)), setCookie(COOKIE, t, 365));
      return html('<h1>Ruxsat berilmadi</h1><p>Ilova egasi bilan bogʻlaning.</p>', 403);
    }

    if (p === '/api/ping') return json({ ok: true, ai: !!env.GEMINI_KEY, tts: await voiceOf(env) });
    if (p === '/api/ovoz') return ovoz(env, url);
    if (p === '/api/ai' && req.method === 'POST') return ai(req, env, t, dev);

    const res = await env.ASSETS.fetch(req); // ruxsati bor qurilma — ilova fayllari
    // Sahifa ochilganda cookie yangilanadi (eski Strict cookie Lax ga oʻtadi, muddati uzayadi)
    return (res.headers.get('content-type') || '').includes('text/html') ? withCookie(res, setCookie(COOKIE, t, 365)) : res;
  }
};

async function ai(req, env, t, dev) {
  if (!env.GEMINI_KEY) return json({ error: 'AI hali ulanmagan.' }, 503);
  const key = `cnt:${t}:${today()}`;
  const n = +(await env.ACCESS.get(key) || 0);
  const limit = +(env.DAILY_LIMIT || 30);
  if (n >= limit) return json({ error: `Bugungi chegara tugadi (${limit} ta). Ertaga yana urinib koʻring.` }, 429);
  let body; try { body = await req.json(); } catch { return json({ error: 'notoʻgʻri soʻrov' }, 400); }
  const prompt = String(body.prompt || '').slice(0, 8000);
  if (!prompt) return json({ error: 'boʻsh soʻrov' }, 400);
  await env.ACCESS.put(key, String(n + 1), { expirationTtl: 2 * 86400 });
  await env.ACCESS.put(`use:${today()}`, String(+(await env.ACCESS.get(`use:${today()}`) || 0) + 1), { expirationTtl: 40 * 86400 });

  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${env.GEMINI_MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 1500, temperature: 0.4, responseMimeType: 'application/json' } })
  });
  if (!r.ok) return json({ error: r.status === 429 ? 'AI limiti vaqtincha tugadi.' : 'AI javob bermadi.' }, 502);
  const d = await r.json();
  const text = (d.candidates?.[0]?.content?.parts || []).map(x => x.text || '').join('');
  return json({ text, left: limit - n - 1 });
}

async function admin(req, env, url) {
  if (!env.ADMIN_PASSWORD || String(env.ADMIN_PASSWORD).length < 8) return ahtml('<h1>Boshqaruv yopiq</h1><p>Cloudflare sozlamalarida ADMIN_PASSWORD (kamida 8 belgi) maxfiy qiymatini kiriting.</p>', 503);
  const ok = await same(cookie(req, 'adm'), await adminToken(env));
  if (req.method === 'POST' && url.pathname === '/admin/kirish') {
    const f = await req.formData();
    if (!(await same(f.get('pw'), env.ADMIN_PASSWORD))) return ahtml(loginForm('Parol notoʻgʻri.'), 403);
    return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': setCookie('adm', await adminToken(env), 30) } });
  }
  if (!ok) return ahtml(loginForm());
  if (url.pathname === '/admin/ovoz') return sample(env, url);
  if (req.method === 'POST' && url.pathname === '/admin/ovoz-tanlash') {
    const o = req.headers.get('origin'); if (o && o !== url.origin) return ahtml('<h1>Ruxsat yoʻq</h1>', 403);
    const v = String((await req.formData()).get('v') || '');
    await setVoice(env, v);
    return new Response(null, { status: 303, headers: { location: '/admin?m=' + encodeURIComponent(v ? 'Ovoz tanlandi ✓' : 'Google ovozi oʻchirildi') } });
  }
  if (req.method === 'POST' && url.pathname === '/admin/holat') {
    const o = req.headers.get('origin'); if (o && o !== url.origin) return ahtml('<h1>Ruxsat yoʻq</h1>', 403);
    const f = await req.formData();
    const t = String(f.get('t') || ''), s = String(f.get('s') || '');
    const d = await getDev(env, t);
    if (d && ['ok', 'no'].includes(s)) await putDev(env, t, { ...d, status: s });
    if (d && s === 'del') await env.ACCESS.delete('dev:' + t);
    const msg = !d ? '' : { ok: `${d.name}: ruxsat berildi ✓`, no: `${d.name}: ruxsat yopildi`, del: `${d.name}: roʻyxatdan olindi` }[s] || '';
    return new Response(null, { status: 303, headers: { location: '/admin' + (msg ? '?m=' + encodeURIComponent(msg) : '') } });
  }
  const list = await env.ACCESS.list({ prefix: 'dev:' });
  const rows = [];
  for (const k of list.keys) {
    const t = k.name.slice(4), d = await getDev(env, t); if (!d) continue;
    const used = +(await env.ACCESS.get(`cnt:${t}:${today()}`) || 0);
    const btn = (s, l, c = '') => `<form method="post" action="/admin/holat"><input type="hidden" name="t" value="${t}"><button name="s" value="${s}" class="${c}">${l}</button></form>`;
    const st = { pending: '<span class="st w">⏳ kutmoqda</span>', ok: '<span class="st y">✓ ruxsat bor</span>', no: '<span class="st n">✕ yopiq</span>' }[d.status] || esc(d.status);
    const acts = d.status === 'ok' ? btn('no', 'Ruxsatni bekor qilish', 'g') + btn('del', 'Roʻyxatdan olish', 'g')
      : d.status === 'no' ? btn('ok', 'Ruxsat berish') + btn('del', 'Roʻyxatdan olish', 'g')
      : btn('ok', 'Ruxsat berish') + btn('no', 'Rad etish', 'g') + btn('del', 'Roʻyxatdan olish', 'g');
    rows.push({ o: { pending: 0, ok: 1, no: 2 }[d.status] ?? 3, at: d.at || 0, h: `<tr><td>${esc(d.name)}<br><small>${esc(d.note || '')}</small></td><td>${st}</td><td>${used}</td><td class="b">${acts}</td></tr>` });
  }
  rows.sort((a, b) => a.o - b.o || b.at - a.at);
  const usage = +(await env.ACCESS.get(`use:${today()}`) || 0);
  const m = url.searchParams.get('m');
  return ahtml(`<h1>Ruxsatlar</h1>${m ? `<p class="ok">${esc(m)}</p>` : ''}<p>Bugun jami AI tekshiruvlari: <b>${usage}</b></p><table><tr><th>Kim</th><th>Holat</th><th>Bugun</th><th></th></tr>${rows.map(r => r.h).join('') || '<tr><td colspan=4>Hali soʻrov yoʻq</td></tr>'}</table>${await adminBox(env)}`);
}
async function adminToken(env) { // paroldan hosil qilingan, parolni oʻzgartirsangiz eski kirishlar bekor boʻladi
  const h = await crypto.subtle.digest('SHA-256', enc.encode('adm:' + (env.ADMIN_PASSWORD || '')));
  return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('');
}

const askForm = (err = '') => `<h1>Türkçe 4000</h1><p>Ilovadan foydalanish uchun ruxsat soʻrang.</p>${err ? `<p class="e">${err}</p>` : ''}
<form method="post" action="/ruxsat"><input name="name" placeholder="Ismingiz" maxlength="60" required><input name="note" placeholder="Kimdan eshitdingiz? (ixtiyoriy)" maxlength="200"><button>Ruxsat soʻrash</button></form>`;
// Kutish sahifasi: ruxsat berilganini oʻzi bilib, ilovani ochadi.
// Avval 15 soniyada, keyin sekinlashib (eng koʻpi 2 daqiqada) bir soʻraydi; 1 soatdan keyin toʻxtaydi.
const waitPage = name => `<h1>Soʻrovingiz yuborildi ✓</h1><p>${esc(name)}, ilova egasi ruxsat berishi bilan ilova shu yerda <b>oʻzi ochiladi</b>. Sahifani yopmasangiz boʻldi.</p>
<p id="w" class="mut">Ruxsat kutilmoqda…</p><button id="b" type="button">Hozir tekshirish</button>
<script>(()=>{let d=15e3,t0=Date.now(),tm;const w=document.getElementById('w');
async function chk(){clearTimeout(tm);try{const r=await fetch('/holat',{cache:'no-store'}),j=await r.json();
if(j.status==='ok'){w.textContent='Ruxsat berildi! Ilova ochilmoqda…';location.replace('/');return}
if(j.status==='no'){w.textContent='Ruxsat berilmadi. Ilova egasi bilan bogʻlaning.';return}
if(j.status==='none'){location.replace('/');return}}catch(e){}
w.textContent='Ruxsat hali berilmagan. Oxirgi tekshiruv: '+new Date().toLocaleTimeString('uz',{hour:'2-digit',minute:'2-digit'});
if(Date.now()-t0<36e5){d=Math.min(d*1.5,12e4);tm=setTimeout(chk,d)}}
document.getElementById('b').onclick=chk;
document.addEventListener('visibilitychange',()=>{if(!document.hidden)chk()});
tm=setTimeout(chk,d)})()</script>`;
const loginForm = (err = '') => `<h1>Boshqaruv</h1>${err ? `<p class="e">${err}</p>` : ''}<form method="post" action="/admin/kirish"><input type="password" name="pw" placeholder="Parol" required><button>Kirish</button></form>`;
const page = (b, gate = true) => `<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Türkçe 4000</title>
${gate ? `<link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#6D1A2A"><link rel="apple-touch-icon" href="/icons/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Türkçe"><style>${INSTALL_CSS}</style>` : ''}
<style>body{font:16px system-ui,sans-serif;background:#FBF6EF;color:#1C1F24;max-width:640px;margin:0 auto;padding:24px}h1{color:#6D1A2A}input,button{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid #EADCCD;margin:4px 0;width:100%;box-sizing:border-box}button{background:#7E1F30;color:#fff;border:0}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #EADCCD;text-align:left;vertical-align:top}td.b form{display:inline}td.b button{width:auto;padding:6px 10px;margin:2px}.e{color:#BE123C}.ok{background:#E7F3EA;color:#1F6B3A;padding:10px 12px;border-radius:10px}.mut{color:#6B6F76}.st{white-space:nowrap;font-weight:600}.st.y{color:#1F6B3A}.st.w{color:#A16207}.st.n{color:#BE123C}button.g{background:#fff;color:#7E1F30;border:1px solid #EADCCD}</style></head><body>${b}${gate ? `<div id="insBox"></div><script>${INSTALL_JS}(true)</script>` : ''}</body></html>`;
