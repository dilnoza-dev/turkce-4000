// Oʻrnatish yordamchisi: ruxsat sahifalarida ham, ilovaning oʻzida ham ishlatiladi
// (manba/ilova.js uni index.html ga qoʻshadi). Brauzer oʻrnatish oynasini faqat tugma bosilganda ochishga
// ruxsat beradi, shuning uchun havola ochilishi bilan katta «Ilovani oʻrnatish» tugmasi chiqadi.
export const INSTALL_CSS = `.ins{background:#fff;border:1px solid #EADCCD;border-radius:14px;padding:14px 16px;margin:14px 0;color:#1C1F24;font:15px/1.45 system-ui,sans-serif;box-shadow:0 4px 18px rgba(109,26,42,.10)}
.ins b{color:#6D1A2A}.ins p{margin:6px 0}.ins button,.ins a.ib{display:block;width:100%;box-sizing:border-box;text-align:center;font:600 16px system-ui,sans-serif;padding:12px;border:0;border-radius:12px;background:#7E1F30;color:#fff;text-decoration:none;margin:8px 0 2px;cursor:pointer}
.ins.fix{position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;margin:0;max-width:520px;margin-inline:auto}.ins .x{position:absolute;top:6px;right:10px;background:none;border:0;color:#6B6F76;font-size:20px;width:auto;padding:4px;margin:0}`;
export const INSTALL_JS = /*JS*/`(function(gate){
var ua=navigator.userAgent||'',ios=/iPhone|iPad|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1),and=/Android/.test(ua);
var standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
if(standalone)return;
if(!gate){try{if(+localStorage.getItem('ins-off')>Date.now())return}catch(e){}}
var inapp=/FBAN|FBAV|Instagram|Line\\/|MicroMessenger|; wv\\)|Telegram/.test(ua)||!!window.TelegramWebviewProxy||!!window.TelegramWebview;
var box=document.createElement('div');box.className='ins'+(gate?'':' fix');box.hidden=true;
function show(h){box.innerHTML=(gate?'':'<button class="x" aria-label="Yopish">×</button>')+h;box.hidden=false;var x=box.querySelector('.x');
if(x)x.onclick=function(){box.hidden=true;try{localStorage.setItem('ins-off',Date.now()+7*864e5)}catch(e){}}}
function place(){var t=document.getElementById('insBox');if(t)t.appendChild(box);else document.body.appendChild(box)}
if(document.body)place();else document.addEventListener('DOMContentLoaded',place);
var iosNote=gate?'<p>Muhim: iPhone\\'da ruxsatni <b>oʻrnatilgan ilovaning ichidan</b> soʻrang (Safari\\'dagi ruxsat ilovaga oʻtmaydi).</p>':'';
if(inapp){
 if(and){var u=location.host+location.pathname+location.search;show('<p><b>Ilovani oʻrnatish uchun saytni Chrome\\'da oching.</b> Bu ilova ichidagi brauzer ilovani oʻrnata olmaydi.</p><a class="ib" href="intent://'+u+'#Intent;scheme=https;package=com.android.chrome;end">Chrome\\'da ochish</a>')}
 else show('<p><b>Ilovani oʻrnatish uchun saytni Safari\\'da oching.</b> Menyudan (⋯ yoki ↗) «Safari\\'da ochish» ni tanlang.</p>'+iosNote);
 return}
if(ios){// iPhone'da saytga oʻrnatish oynasini ochish imkoni yoʻq (Apple ruxsat bermaydi): tugma qadamlarni ochadi
 show('<p><b>📲 Türkçe 4000 ni telefonga ilova qilib oʻrnating.</b></p><button class="go">Ilovani oʻrnatish</button><div class="ist" hidden><p>1. Pastdagi <b>Ulashish</b> tugmasini bosing <span style="font-size:20px">⎙</span> (kvadrat ichidan ↑ chiqqan belgi).<br>2. Roʻyxatni pastga suring va <b>«Add to Home Screen»</b> («На экран Домой») ni bosing.<br>3. Yuqorida oʻngdagi <b>«Add»</b> («Добавить») ni bosing.</p><p>Shundan keyin ilova bosh ekranda Türkçe belgisi bilan turadi.</p>'+iosNote+'</div>');
 box.querySelector('.go').onclick=function(){var st=box.querySelector(".ist");st.hidden=!st.hidden;this.textContent=st.hidden?'Ilovani oʻrnatish':'Qadamlarni yopish'};return}
var deferred=null;
window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();deferred=e;
 show('<p><b>📲 Türkçe 4000 ni telefonga ilova qilib oʻrnating.</b> Bosh ekrandan bir bosishda ochiladi.</p><button class="go">Ilovani oʻrnatish</button>');
 box.querySelector('.go').onclick=function(){if(!deferred)return;deferred.prompt();deferred.userChoice.then(function(c){if(c&&c.outcome==='accepted')box.hidden=true}).catch(function(){});deferred=null}});
window.addEventListener('appinstalled',function(){box.hidden=true});
if(and)setTimeout(function(){if(!deferred&&box.hidden)show('<p><b>📲 Ilovani oʻrnatish:</b> brauzer menyusini (⋮) oching va <b>«Ilovani oʻrnatish»</b> yoki <b>«Bosh ekranga qoʻshish»</b> ni tanlang.</p>')},3500);
})`;
