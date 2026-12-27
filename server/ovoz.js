// Google Gemini turkcha ovozi. Har bir soʻz/gap bir marta yaratiladi va KV da saqlanadi, keyin hamma oʻquvchiga tayyor holda beriladi.
// KV: tts:voice = tanlangan ovoz (egasi /admin da tanlaydi; tanlanmaguncha oʻquvchilarda ishlamaydi)
//     tts:a:<ovoz>:<hash> = WAV,  tts:ptr:<ovoz> = navbatdagi matn raqami,  tts:stop = Google chegarasi tugagan
export const VOICES = { Kore: 'Ayol ovozi 1', Aoede: 'Ayol ovozi 2', Charon: 'Erkak ovozi 1', Puck: 'Erkak ovozi 2' };
export const SAMPLES = ['Merhaba! Haydi Türkçe öğrenelim.', 'İpi iyice ger.', 'kırk', 'teşekkürler'];
const STYLE = 'native Turkish speaker from Istanbul, standard Turkish pronunciation, natural, warm and clear, unhurried';
const NEW_PER_DAY = 150;   // oʻquvchilar soʻragan yangi ovozlar (KV bepul tarifida kuniga 1000 ta yozuv)
const PER_CRON = 4;        // har 15 daqiqada oldindan tayyorlanadigan ovozlar

const wav = (b, cache = 'private, max-age=31536000, immutable') => new Response(b, { headers: { 'content-type': 'audio/wav', 'cache-control': cache } });
const off = s => new Response(null, { status: s, headers: { 'cache-control': 'no-store' } });
const day = () => new Date().toISOString().slice(0, 10);

let memo = { at: 0, v: null };
export async function voiceOf(env) {
  if (!env.GEMINI_KEY) return null;
  if (Date.now() - memo.at > 60e3) memo = { at: Date.now(), v: await env.ACCESS.get('tts:voice') };
  return VOICES[memo.v] ? memo.v : null;
}
export async function setVoice(env, v) {
  if (VOICES[v]) await env.ACCESS.put('tts:voice', v); else await env.ACCESS.delete('tts:voice');
  memo = { at: 0, v: null };
}

async function keyOf(voice, text) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return `tts:a:${voice}:` + [...new Uint8Array(h)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');
}

// Google'dan ovoz oladi. Qaytaradi: { audio } yoki { status }
async function make(env, voice, text) {
  const say = /[.!?…]$/.test(text) ? text : text + '.';
  let r;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${env.TTS_MODEL || 'gemini-3.8-flash-tts'}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: say, speech_metadata: { style: STYLE } }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice } } }
      }),
      signal: AbortSignal.timeout(20000)
    });
  } catch { return { status: 504 }; }
  if (!r.ok) return { status: r.status };
  const d = await r.json().catch(() => null);
  const b64 = d?.candidates?.[0]?.content?.parts?.find(x => x.inlineData)?.inlineData?.data;
  if (!b64) return { status: 502 };
  const audio = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  // faqat toʻliq WAV va oqilona uzunlik (24 kHz, 16 bit = 48 KB/soniya): model adashib uzun gapirsa, saqlanmaydi
  const riff = String.fromCharCode(...audio.slice(0, 4)) === 'RIFF';
  if (!riff || audio.length > 48000 * (4 + text.length * 0.25)) return { status: 502 };
  return { audio };
}

// Oʻquvchi: /api/ovoz?v=<ovoz>&t=<matn>
export async function ovoz(env, url) {
  const voice = await voiceOf(env);
  const text = String(url.searchParams.get('t') || '').trim();
  if (!voice || !text || text.length > 200) return off(404);
  const key = await keyOf(voice, text);
  const hit = await env.ACCESS.get(key, 'arrayBuffer');
  if (hit) return wav(hit);
  if (await env.ACCESS.get('tts:stop')) return off(503);
  const cnt = 'tts:new:' + day(), n = +(await env.ACCESS.get(cnt) || 0);
  if (n >= NEW_PER_DAY) return off(503);
  const m = await make(env, voice, text);
  if (!m.audio) { if (m.status === 429) await stop(env); return off(503); }
  // saqlab boʻlmasa ham (KV chegarasi) ovoz beriladi
  try { await env.ACCESS.put(key, m.audio); await env.ACCESS.put(cnt, String(n + 1), { expirationTtl: 2 * 86400 }); } catch { /* ertaga */ }
  return wav(m.audio);
}
const stop = env => env.ACCESS.put('tts:stop', '1', { expirationTtl: 3600 }).catch(() => {});

// Egasi: /admin/ovoz?v=<ovoz>&i=<namuna raqami>
export async function sample(env, url) {
  const v = url.searchParams.get('v'), t = SAMPLES[+url.searchParams.get('i') || 0];
  if (!env.GEMINI_KEY || !VOICES[v] || !t) return off(404);
  const key = await keyOf(v, t);
  const hit = await env.ACCESS.get(key, 'arrayBuffer');
  if (hit) return wav(hit, 'no-store');
  const m = await make(env, v, t);
  if (!m.audio) return off(m.status === 429 ? 429 : [400, 401, 403].includes(m.status) ? 403 : 502);
  await env.ACCESS.put(key, m.audio).catch(() => {});
  return wav(m.audio, 'no-store');
}

// Kurs matnlari dars tartibida: avval 1-dars soʻzlari va gaplari, keyin 2-dars...
async function courseTexts(env) {
  const load = f => env.ASSETS.fetch(new Request('https://ilova/' + f)).then(r => r.json());
  const [W, S] = await Promise.all([load('words.json'), load('sentences.json')]);
  const by = new Map(), add = (l, t) => { if (!by.has(l)) by.set(l, []); by.get(l).push(t); };
  W.forEach((w, i) => add(Math.floor(i / 20) + 1, w[0]));
  S.forEach(s => add(s[2] || 1, s[0]));
  return [...by.keys()].sort((a, b) => a - b).flatMap(l => by.get(l));
}
// Cron: navbatdagi bir nechta ovozni oldindan tayyorlab qoʻyadi
export async function prepare(env) {
  memo.at = 0;
  const voice = await voiceOf(env);
  if (!voice || await env.ACCESS.get('tts:stop')) return;
  const pk = 'tts:ptr:' + voice, list = await courseTexts(env);
  const from = +(await env.ACCESS.get(pk) || 0);
  let i = from, made = 0, looked = 0;
  while (i < list.length && made < PER_CRON && looked++ < 20) {
    const key = await keyOf(voice, list[i]);
    if (await env.ACCESS.get(key, 'arrayBuffer')) { i++; continue; }
    const m = await make(env, voice, list[i]);
    if (m.status === 429) { await stop(env); break; }
    if (m.status && m.status !== 502) break;         // kalit yoki aloqa xatosi: keyingi safar shu joydan
    if (m.audio) await env.ACCESS.put(key, m.audio);  // 502 = yaroqsiz ovoz: tashlab ketiladi, soʻralganda qayta yaratiladi
    i++; made++;
  }
  if (i !== from) await env.ACCESS.put(pk, String(i));
}

export async function adminBox(env) {
  if (!env.GEMINI_KEY) return '<h2>Ovoz</h2><p>Google kaliti hali qoʻyilmagan.</p>';
  memo.at = 0;
  const cur = await voiceOf(env);
  const rows = Object.entries(VOICES).map(([v, n]) => `<p><b>${n}</b>${cur === v ? ' <span class="st y">✓ tanlangan</span>' : ''}<br>
${SAMPLES.map((_, i) => `<button type="button" class="g vb" data-u="/admin/ovoz?v=${v}&i=${i}">▶ ${i + 1}</button>`).join(' ')}
<form method="post" action="/admin/ovoz-tanlash"><button name="v" value="${v}">Shu ovozni tanlash</button></form></p>`).join('');
  return `<h2>Ovoz namunalari</h2><p>▶ ni bosib eshiting, yoqqanini tanlang. Tanlagan ovozingiz ilovada hammaga chiqadi.</p><p id="vm" class="mut"></p>${rows}
${cur ? '<form method="post" action="/admin/ovoz-tanlash"><button name="v" value="" class="g">Google ovozini oʻchirish</button></form>' : ''}
<style>.vb{width:auto!important;padding:8px 14px!important}</style>
<script>(()=>{const m=document.getElementById('vm');let a;document.querySelectorAll('.vb').forEach(b=>b.onclick=async()=>{m.textContent='Ovoz tayyorlanmoqda…';if(a)a.pause();a=new Audio();
try{const r=await fetch(b.dataset.u);if(!r.ok){m.textContent=r.status===429?'Googlening bepul chegarasi hozircha tugadi. Keyinroq urinib koʻring.':r.status===403?'Google kalitni qabul qilmadi. Kalitni tekshiring.':'Google javob bermadi. Qayta bosing.';return}
a.src=URL.createObjectURL(await r.blob());await a.play();m.textContent=''}catch(e){m.textContent='Ovoz ochilmadi. Qayta bosing.'}})})()</script>`;
}
