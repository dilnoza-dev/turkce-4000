// Türkçe 4000 — kirish nazorati va AI proksi (QORALAMA).
// Oqim: odam saytni ochadi → ismini yozib ruxsat soʻraydi → egasi /admin da tasdiqlaydi
// → shu qurilma (cookie) ilovani ochadi. Havolani boshqaga bersa ham, u yana ruxsat soʻrashi kerak.

const COOKIE = 'tk';
const enc = new TextEncoder();

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const html = (b, s = 200) => new Response(page(b), { status: s, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toISOString().slice(0, 10);

function cookie(req, name) {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|; )' + name + '=([^;]+)'));
  return m ? decodeURIComponent(m[1]) : null;
}
function setCookie(name, val, days) {
  return `${name}=${encodeURIComponent(val)}; Path=/; Max-Age=${days * 86400}; HttpOnly; Secure; SameSite=Strict`;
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
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;

    if (p.startsWith('/admin')) return admin(req, env, url);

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

    if (!dev || dev.status !== 'ok') {
      if (p.startsWith('/api/')) return json({ error: 'ruxsat yoʻq' }, 403);
      if (!dev) return html(askForm());
      if (dev.status === 'pending') return html(`<h1>Soʻrovingiz yuborildi</h1><p>${esc(dev.name)}, ilova egasi tasdiqlashi bilan shu sahifani yangilang.</p>`);
      return html('<h1>Ruxsat berilmadi</h1><p>Ilova egasi bilan bogʻlaning.</p>', 403);
    }

    if (p === '/api/ping') return json({ ok: true, ai: !!env.GEMINI_KEY });
    if (p === '/api/ai' && req.method === 'POST') return ai(req, env, t, dev);

    return env.ASSETS.fetch(req); // ruxsati bor qurilma — ilova fayllari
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
  if (!env.ADMIN_PASSWORD || String(env.ADMIN_PASSWORD).length < 8) return html('<h1>Boshqaruv yopiq</h1><p>Cloudflare sozlamalarida ADMIN_PASSWORD (kamida 8 belgi) maxfiy qiymatini kiriting.</p>', 503);
  const ok = await same(cookie(req, 'adm'), await adminToken(env));
  if (req.method === 'POST' && url.pathname === '/admin/kirish') {
    const f = await req.formData();
    if (!(await same(f.get('pw'), env.ADMIN_PASSWORD))) return html(loginForm('Parol notoʻgʻri.'), 403);
    return new Response(null, { status: 303, headers: { location: '/admin', 'set-cookie': setCookie('adm', await adminToken(env), 30) } });
  }
  if (!ok) return html(loginForm());
  if (req.method === 'POST' && url.pathname === '/admin/holat') {
    const f = await req.formData();
    const t = String(f.get('t') || ''), s = String(f.get('s') || '');
    const d = await getDev(env, t);
    if (d && ['ok', 'no'].includes(s)) await putDev(env, t, { ...d, status: s });
    if (d && s === 'del') await env.ACCESS.delete('dev:' + t);
    return new Response(null, { status: 303, headers: { location: '/admin' } });
  }
  const list = await env.ACCESS.list({ prefix: 'dev:' });
  const rows = [];
  for (const k of list.keys) {
    const t = k.name.slice(4), d = await getDev(env, t); if (!d) continue;
    const used = +(await env.ACCESS.get(`cnt:${t}:${today()}`) || 0);
    const btn = (s, l) => `<form method="post" action="/admin/holat"><input type="hidden" name="t" value="${t}"><button name="s" value="${s}">${l}</button></form>`;
    rows.push(`<tr><td>${esc(d.name)}<br><small>${esc(d.note || '')}</small></td><td>${{ pending: 'kutmoqda', ok: 'ruxsat bor', no: 'rad etilgan' }[d.status]}</td><td>${used}</td><td class="b">${btn('ok', 'Ruxsat')}${btn('no', 'Rad / oʻchirish')}${btn('del', 'Roʻyxatdan olish')}</td></tr>`);
  }
  const usage = +(await env.ACCESS.get(`use:${today()}`) || 0);
  return html(`<h1>Ruxsatlar</h1><p>Bugun jami AI tekshiruvlari: <b>${usage}</b></p><table><tr><th>Kim</th><th>Holat</th><th>Bugun</th><th></th></tr>${rows.join('') || '<tr><td colspan=4>Hali soʻrov yoʻq</td></tr>'}</table>`);
}
async function adminToken(env) { // paroldan hosil qilingan, parolni oʻzgartirsangiz eski kirishlar bekor boʻladi
  const h = await crypto.subtle.digest('SHA-256', enc.encode('adm:' + (env.ADMIN_PASSWORD || '')));
  return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('');
}

const askForm = (err = '') => `<h1>Türkçe 4000</h1><p>Ilovadan foydalanish uchun ruxsat soʻrang.</p>${err ? `<p class="e">${err}</p>` : ''}
<form method="post" action="/ruxsat"><input name="name" placeholder="Ismingiz" maxlength="60" required><input name="note" placeholder="Kimdan eshitdingiz? (ixtiyoriy)" maxlength="200"><button>Ruxsat soʻrash</button></form>`;
const loginForm = (err = '') => `<h1>Boshqaruv</h1>${err ? `<p class="e">${err}</p>` : ''}<form method="post" action="/admin/kirish"><input type="password" name="pw" placeholder="Parol" required><button>Kirish</button></form>`;
const page = b => `<!DOCTYPE html><html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Türkçe 4000</title>
<style>body{font:16px system-ui,sans-serif;background:#FBF6EF;color:#1C1F24;max-width:640px;margin:0 auto;padding:24px}h1{color:#6D1A2A}input,button{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid #EADCCD;margin:4px 0;width:100%;box-sizing:border-box}button{background:#7E1F30;color:#fff;border:0}table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #EADCCD;text-align:left;vertical-align:top}td.b form{display:inline}td.b button{width:auto;padding:6px 10px;margin:2px}.e{color:#BE123C}</style></head><body>${b}</body></html>`;
