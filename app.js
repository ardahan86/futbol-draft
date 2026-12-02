import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import { getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail, onAuthStateChanged, signOut, deleteUser, setPersistence, browserLocalPersistence, reload } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, updateDoc, collection, query, where, onSnapshot, getDocs, runTransaction, serverTimestamp, arrayUnion } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';
import { firebaseConfig, ADMIN_UID, GITHUB_SYNC_WORKER_URL } from './firebase-config.js';

const app=initializeApp(firebaseConfig),auth=getAuth(app),db=getFirestore(app);
// Cloudflare Worker handles username/email login without Firebase Cloud Functions.
const AUTH_WORKER_URL='https://futbol-draft-auth.ardahanorhan.workers.dev';
// E-posta doğrulama bağlantıları her zaman yetkili ana domaine döner.
const EMAIL_ACTION_URL='https://futboldraft.com.tr';
// Keep the account signed in on this browser until the user explicitly logs out.
const authPersistenceReady=setPersistence(auth,browserLocalPersistence);
const $=id=>document.getElementById(id);
const CLUBS=["Galatasaray","Fenerbahçe","Beşiktaş","Trabzonspor","Barcelona","Real Madrid","Inter","PSG","Bayern Münih","Manchester City","Arsenal","Liverpool","Atlético Madrid","Juventus","Manchester United","Karma Takım","Chelsea","Napoli"];
const WHEEL_SLICES=["Galatasaray","PAS","Arsenal","Atlético Madrid","KORUMA","Beşiktaş","Real Madrid","Inter","FUTBOLCU KAYBET","PSG","Fenerbahçe","Manchester City","Bayern Münih","RAKİBE SALDIR","Juventus","KORUMA","Liverpool","Barcelona","Manchester United","Trabzonspor","TAKAS","Karma Takım","Chelsea","Napoli"];
const CLUB_COLORS = {
  "Galatasaray": "#A90432",
  "Fenerbahçe": "#FFED00",
  "Beşiktaş": "#ffffff",
  "Trabzonspor": "#6B1839",
  "Barcelona": "#004D98",
  "Real Madrid": "#ffffff",
  "Inter": "#00529F",
  "PSG": "#004170",
  "Bayern Münih": "#DC052D",
  "Manchester City": "#6CABDD",
  "Arsenal": "#EF0107",
  "Liverpool": "#99011b",
  "Atlético Madrid": "#CB3524",
  "Juventus": "#ffffff",
  "Manchester United": "#DA291C",
  "Chelsea": "#034694", "Napoli": "#1B75BB", "Karma Takım": "#02fcfc"
};

const SPECIAL_COLORS = {
  "PAS": "#6B7280",
  "RAKİBE SALDIR": "#b9ae1c",
  "KORUMA": "#28e028",
  "TAKAS": "#F59E0B",
  "FUTBOLCU KAYBET": "#f50909e1"
};

function getWheelSliceColor(slice) {
  if (SPECIAL_COLORS[slice]) return SPECIAL_COLORS[slice];
  return CLUB_COLORS[slice] || "#64748B";
}
const CLUB_TEXT_COLORS = {
  "Galatasaray": "#FDB912",       // Sarı
  "Fenerbahçe": "#002D72",        // Lacivert
  "Beşiktaş": "#000000",          // Beyaz
  "Trabzonspor": "#75AADB",       // Açık mavi
  "Barcelona": "#A50044",         // Bordo
  "Real Madrid": "#015eb6",       // Mavi
  "Inter": "#000000",             // Siyah
  "PSG": "#E30613",               // Kırmızı
  "Bayern Münih": "#FFFFFF",      // Beyaz
  "Manchester City": "#1C2C5B",   // Lacivert
  "Arsenal": "#FFFFFF",           // Beyaz
  "Liverpool": "#ffffff",         // Turkuaz
  "Atlético Madrid": "#FFFFFF",   // Beyaz
  "Juventus": "#000000",          // Beyaz
  "Manchester United": "#FBE122",  // Sarı
  "Chelsea": "#FFFFFF", "Napoli": "#FFFFFF", "Karma Takım": "#000000"
};

const SPECIAL_TEXT_COLORS = {
  "PAS": "#FFFFFF",
  "RAKİBE SALDIR": "#8a0000",
  "KORUMA": "#000000",
  "TAKAS": "#000000",
  "FUTBOLCU KAYBET": "#000000"
};

function getWheelTextColor(slice) {
  if (SPECIAL_TEXT_COLORS[slice]) {
    return SPECIAL_TEXT_COLORS[slice];
  }
  return CLUB_TEXT_COLORS[slice] || "#FFFFFF";
}
const RESUME_ROOM_KEY='carkFutbolResumeRoomId';
const ROOM_PANE_KEY_PREFIX='futbolDraftActivePane:';
function readStored(key){try{return localStorage.getItem(key)||null}catch{return null}}
function writeStored(key,value){try{if(value)localStorage.setItem(key,String(value));else localStorage.removeItem(key)}catch{}}
let selectedAttackPlayerId=null;
let authFlowInProgress=false;
let actionLockTimer=null,draftTimeoutTimer=null,draftCountdownTimer=null,postDraftTimeoutTimer=null,postDraftCountdownTimer=null;
let user=null,profile=null,players=[],rooms=[],roomsUnsub=null,roomUnsub=null,room=null,roomId=null,roomRef=null,toastTimer=null,selectedCountry=null,pendingSpinCountry=null,lastWheelCountry=null,lastWheelSpinAt=0,lastPickAnnouncementId=null,lastSpinAnnouncementId=null,lastAttackAnnouncementId=null,pendingSpinAnnouncementId=null,pickAnnouncementTimer=null,spinCooldownTimer=null,spinCooldownUntil=0,scheduledTurnKey=null,roomSnapshotInitialized=false,resumeInProgress=false,roomInspectionMode=false;
const isAdmin=()=>!!user&&user.uid===ADMIN_UID;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Unified admin design/content manager. Firestore stores draft/published config;
// a separately deployed Cloudflare Worker mirrors published config to GitHub safely.
const CMS_TEXT_SCHEMA=[
 {key:'heroHeadlineTop',label:'Ana sayfa büyük başlık · 1. satır',fallback:'SAHAYA ÇIK.'},
 {key:'heroHeadlineMiddle',label:'Ana sayfa büyük başlık · 2. satır',fallback:'TAKIMINI KUR.'},
 {key:'heroHeadlineBottom',label:'Ana sayfa büyük başlık · 3. satır',fallback:'EFSANENİ YAZ.'},
 {key:'statPlayersValue',label:'Futbolcu istatistik sayısı',fallback:'300'},
 {key:'statPlayersLabel',label:'Futbolcu istatistik etiketi',fallback:'FUTBOLCU'},
 {key:'statClubsValue',label:'Kulüp istatistik sayısı',fallback:'15'},
 {key:'statClubsLabel',label:'Kulüp istatistik etiketi',fallback:'DEV KULÜP'},
 {key:'statSquadValue',label:'İlk 11 istatistik sayısı',fallback:'11'},
 {key:'statSquadLabel',label:'İlk 11 istatistik etiketi',fallback:'İLK 11'},
 {key:'loginButton',label:'Giriş butonu',fallback:'GİRİŞ YAP'},
 {key:'registerButton',label:'Hesap oluştur butonu',fallback:'HESAP OLUŞTUR'},
 {key:'newRoomButton',label:'Oda oluştur butonu',fallback:'+ Oda oluştur'},
 {key:'createRoomTitle',label:'Oda oluşturma başlığı',fallback:'Yeni oda oluştur'},
 {key:'joinRoomButton',label:'Odaya katıl butonu',fallback:'Odaya katıl'},
 {key:'heroLead',label:'Ana sayfa açıklaması',fallback:'Çarkı çevir, futbol yıldızlarını kadrona kat, rakiplerinle mücadele et. Futbolun kaderini sen belirle.'},
 {key:'loginTitle',label:'Giriş başlığı',fallback:'Arenaya Dön'},
 {key:'loginLead',label:'Giriş açıklaması',fallback:'E-posta adresin veya kullanıcı adınla giriş yap.'},
 {key:'registerTitle',label:'Kayıt başlığı',fallback:'Menajer Hesabını Oluştur'},
 {key:'dashboardEyebrow',label:'Menajer merkezi üst etiketi',fallback:'MENAJER MERKEZİ'},
 {key:'dashboardLead',label:'Menajer merkezi açıklaması',fallback:'Odaya katıl, çarkı çevir ve kadronu oluştur.'},
 {key:'joinRoomTitle',label:'Odaya katıl başlığı',fallback:'Oda koduyla katıl'},
 {key:'draftTab',label:'Draft sekmesi',fallback:'🎡 DRAFT MERKEZİ'},
 {key:'leagueTab',label:'Lig sekmesi',fallback:'🏆 LİG'},
 {key:'rulesTab',label:'Kurallar sekmesi',fallback:'📘 KURALLAR'},
 {key:'footerText',label:'Alt bilgi metni',fallback:'FUTBOL DRAFT · 360 FUTBOLCU · 18 KULÜP · 11 KİŞİLİK KADRO · DRAFT ARENA'}
];
const CMS_COLOR_SCHEMA=[
 {key:'--bg',label:'Ana arka plan',fallback:'#080d18'}, {key:'--panel',label:'Panel arka planı',fallback:'#111a2b'},
 {key:'--panel2',label:'İkincil panel',fallback:'#18253a'}, {key:'--line',label:'Kenarlıklar',fallback:'#28384e'},
 {key:'--text',label:'Ana metin',fallback:'#f5f7fb'}, {key:'--muted',label:'İkincil metin',fallback:'#9aa9bc'},
 {key:'--lime',label:'Ana vurgu rengi',fallback:'#b7f34b'}, {key:'--blue',label:'İkincil vurgu',fallback:'#52a7ff'},
 {key:'--danger',label:'Uyarı rengi',fallback:'#ff8178'}
];
const CMS_FONT_OPTIONS=['system-ui','Arial','Roboto','Inter','Trebuchet MS','Georgia','Verdana'];
const CMS_TYPO_SCHEMA=[
 {key:'bodyFont',label:'Genel yazı tipi',type:'font',fallback:'system-ui'},
 {key:'headingFont',label:'Başlık yazı tipi',type:'font',fallback:'system-ui'},
 {key:'baseSize',label:'Genel metin boyutu (px)',type:'number',min:12,max:20,fallback:16},
 {key:'headingSize',label:'Başlık boyutu (px)',type:'number',min:22,max:48,fallback:32},
 {key:'buttonSize',label:'Buton yazı boyutu (px)',type:'number',min:11,max:20,fallback:14},
 {key:'menuSize',label:'Menü yazı boyutu (px)',type:'number',min:11,max:20,fallback:13}
];
const CMS_WHEEL_DEFAULTS=Object.fromEntries(WHEEL_SLICES.map((slice,index)=>[String(index),{
 fill:SPECIAL_COLORS[slice]||CLUB_COLORS[slice]||'#64748B',
 text:SPECIAL_TEXT_COLORS[slice]||CLUB_TEXT_COLORS[slice]||'#FFFFFF',
 fontSize:slice.length>10?9:11,fontFamily:'system-ui',fontWeight:'700',border:'#FFFFFF',borderWidth:1.5
}]));
let cmsDraftConfig={text:{},colors:{},typography:{},wheel:{}},activeCmsConfig={},cmsAutosaveTimer=null,cmsOriginalText={},cmsSelectedWheelIndex=0;
function cmsTextElement(key){return document.querySelector(`[data-cms-key="${key}"]`)}
function wheelStyleFor(index,config=activeCmsConfig){return {...(CMS_WHEEL_DEFAULTS[String(index)]||{}),...(config?.wheel?.[String(index)]||{})}}
function applyCmsConfig(config={}){
 activeCmsConfig=config||{};
 const text=activeCmsConfig.text||{},colors=activeCmsConfig.colors||{},typo=activeCmsConfig.typography||{};
 for(const item of CMS_TEXT_SCHEMA){const el=cmsTextElement(item.key);if(el&&typeof text[item.key]==='string')el.textContent=text[item.key]}
 for(const item of CMS_COLOR_SCHEMA){const value=colors[item.key];if(typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value))document.documentElement.style.setProperty(item.key,value)}
 const rootStyle=document.documentElement.style;
 rootStyle.setProperty('--cms-body-font',JSON.stringify(CMS_FONT_OPTIONS.includes(typo.bodyFont)?typo.bodyFont:'system-ui'));
 rootStyle.setProperty('--cms-heading-font',JSON.stringify(CMS_FONT_OPTIONS.includes(typo.headingFont)?typo.headingFont:'system-ui'));
 rootStyle.setProperty('--cms-base-size',`${Math.max(12,Math.min(20,Number(typo.baseSize)||16))}px`);
 rootStyle.setProperty('--cms-heading-size',`${Math.max(22,Math.min(48,Number(typo.headingSize)||32))}px`);
 rootStyle.setProperty('--cms-button-size',`${Math.max(11,Math.min(20,Number(typo.buttonSize)||14))}px`);
 rootStyle.setProperty('--cms-menu-size',`${Math.max(11,Math.min(20,Number(typo.menuSize)||13))}px`);
 drawWheel();drawWheel('cmsWheelPreview');
}
function readCmsForm(){
 const text={},colors={},typography={};
 for(const item of CMS_TEXT_SCHEMA){const input=document.getElementById(`cms-text-${item.key}`);if(input)text[item.key]=input.value}
 for(const item of CMS_COLOR_SCHEMA){const input=document.getElementById(`cms-color-${item.key.replace(/[^a-z0-9]/gi,'')}`);if(input)colors[item.key]=input.value}
 for(const item of CMS_TYPO_SCHEMA){const input=document.getElementById(`cms-typo-${item.key}`);if(input)typography[item.key]=item.type==='number'?Number(input.value):input.value}
 return {text,colors,typography,wheel:structuredClone(cmsDraftConfig.wheel||{})};
}
function buildCmsEditor(config={}){
 const text=config.text||{},colors=config.colors||{},typography=config.typography||{};
 const textHost=$('cmsTextFields'),colorHost=$('cmsColorFields'),typoHost=$('cmsTypographyFields');if(!textHost||!colorHost||!typoHost)return;
 textHost.innerHTML=CMS_TEXT_SCHEMA.map(item=>`<label class="cms-field">${esc(item.label)}<input id="cms-text-${item.key}" type="text" maxlength="220" value="${esc(text[item.key]??cmsOriginalText[item.key]??item.fallback)}"></label>`).join('');
 colorHost.innerHTML=CMS_COLOR_SCHEMA.map(item=>`<label class="cms-color-field"><span>${esc(item.label)}</span><input id="cms-color-${item.key.replace(/[^a-z0-9]/gi,'')}" type="color" value="${/^#[0-9a-f]{6}$/i.test(colors[item.key]||'')?colors[item.key]:item.fallback}"></label>`).join('');
 typoHost.innerHTML=CMS_TYPO_SCHEMA.map(item=>`<label class="cms-field">${esc(item.label)}${item.type==='font'?`<select id="cms-typo-${item.key}">${CMS_FONT_OPTIONS.map(font=>`<option value="${esc(font)}" ${(typography[item.key]||item.fallback)===font?'selected':''}>${esc(font)}</option>`).join('')}</select>`:`<input id="cms-typo-${item.key}" type="number" min="${item.min}" max="${item.max}" value="${Number(typography[item.key]??item.fallback)}">`}</label>`).join('');
 const changed=()=>{cmsDraftConfig=readCmsForm();applyCmsConfig(cmsDraftConfig);scheduleCmsDraftSave()};
 textHost.querySelectorAll('input').forEach(input=>input.addEventListener('input',changed));
 colorHost.querySelectorAll('input').forEach(input=>input.addEventListener('input',changed));
 typoHost.querySelectorAll('input,select').forEach(input=>input.addEventListener('input',changed));
 typoHost.querySelectorAll('select').forEach(input=>input.addEventListener('change',changed));
 buildCmsWheelEditor(config.wheel||{});
}
function buildCmsWheelEditor(wheelConfig={}){
 const select=$('cmsWheelSliceSelect');if(!select)return;
 cmsDraftConfig.wheel={...Object.fromEntries(Object.entries(CMS_WHEEL_DEFAULTS).map(([k,v])=>[k,{...v}])),...(wheelConfig||{})};
 select.innerHTML=WHEEL_SLICES.map((slice,index)=>`<option value="${index}">${String(index+1).padStart(2,'0')} · ${esc(slice)}</option>`).join('');
 select.value=String(cmsSelectedWheelIndex);
 select.onchange=()=>{saveCmsWheelSelection();cmsSelectedWheelIndex=Number(select.value);renderCmsWheelSelection()};
 ['fill','text','border','fontSize','borderWidth'].forEach(prop=>{$(`cms-wheel-${prop}`).oninput=()=>{saveCmsWheelSelection();applyCmsConfig(readCmsForm());scheduleCmsDraftSave()}});
 ['fontFamily','fontWeight'].forEach(prop=>{$(`cms-wheel-${prop}`).onchange=()=>{saveCmsWheelSelection();applyCmsConfig(readCmsForm());scheduleCmsDraftSave()}});
 renderCmsWheelSelection();drawWheel('cmsWheelPreview');
}
function saveCmsWheelSelection(){
 const key=String(cmsSelectedWheelIndex),current={...wheelStyleFor(cmsSelectedWheelIndex,{wheel:cmsDraftConfig.wheel})};
 for(const prop of ['fill','text','border','fontFamily','fontWeight']){const el=$(`cms-wheel-${prop}`);if(el)current[prop]=el.value}
 for(const prop of ['fontSize','borderWidth']){const el=$(`cms-wheel-${prop}`);if(el)current[prop]=Number(el.value)}
 cmsDraftConfig.wheel={...(cmsDraftConfig.wheel||{}),[key]:current};
}
function renderCmsWheelSelection(){
 const style=wheelStyleFor(cmsSelectedWheelIndex,{wheel:cmsDraftConfig.wheel});
 for(const prop of ['fill','text','border','fontFamily','fontWeight','fontSize','borderWidth']){const el=$(`cms-wheel-${prop}`);if(el)el.value=style[prop]}
 drawWheel('cmsWheelPreview');
}
function scheduleCmsDraftSave(){
 if(!isAdmin())return;clearTimeout(cmsAutosaveTimer);
 const status=$('cmsSaveStatus');if(status)status.textContent='Değişiklik var · Taslak otomatik kaydediliyor…';
 cmsAutosaveTimer=setTimeout(()=>saveCmsDraft(true).catch(error=>{console.error('CMS otomatik taslak kaydı başarısız:',error);const el=$('cmsSaveStatus');if(el)el.textContent='Otomatik kayıt başarısız: '+error.message}),900);
}
async function saveCmsDraft(silent=false){
 if(!isAdmin())throw new Error('Taslak kaydetme yetkin yok.');
 saveCmsWheelSelection();const config=readCmsForm();
 await setDoc(doc(db,'siteConfig','draft'),{config,updatedAt:serverTimestamp(),updatedBy:user.uid},{merge:true});
 cmsDraftConfig=config;const status=$('cmsSaveStatus');if(status)status.textContent='Taslak Firebase’e kaydedildi. Canlı site henüz değiştirilmedi.';
 if(!silent)msg('Taslak Firebase’e kaydedildi.');
}
async function syncCmsToGithub(config){
 if(!GITHUB_SYNC_WORKER_URL)throw new Error('GitHub eşitleme adresi henüz ayarlanmamış. Cloudflare Worker kurulumunu tamamlayıp firebase-config.js dosyasına Worker adresini eklemelisin.');
 const token=await auth.currentUser.getIdToken();
 const response=await fetch(GITHUB_SYNC_WORKER_URL,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},body:JSON.stringify({config})});
 const result=await response.json().catch(()=>({}));
 if(!response.ok||!result.ok)throw new Error(result.error||`GitHub eşitlemesi başarısız (${response.status}).`);
 return result;
}
async function publishCmsConfig(){
 if(!isAdmin())throw new Error('Yayınlama yetkin yok.');
 if(!confirm('Bu tasarım ve içerik değişikliklerini Firebase’e ve yapılandırılmışsa GitHub’a göndermek istiyor musun?'))return;
 saveCmsWheelSelection();const config=readCmsForm();
 await setDoc(doc(db,'siteConfig','published'),{config,publishedAt:serverTimestamp(),publishedBy:user.uid},{merge:true});
 await setDoc(doc(db,'siteConfig','draft'),{config,updatedAt:serverTimestamp(),updatedBy:user.uid},{merge:true});
 cmsDraftConfig=config;applyCmsConfig(config);
 const status=$('cmsSaveStatus');
 if(status)status.textContent='Firebase yayını başarılı. GitHub eşitlemesi başlatılıyor…';
 try{
  const result=await syncCmsToGithub(config);
  if(status)status.textContent=`Firebase + GitHub eşitlemesi başarılı. Commit: ${result.commit||'oluşturuldu'}. GitHub Pages dağıtımı başlatıldı.`;
  msg('Değişiklikler Firebase ve GitHub’a gönderildi.');
 }catch(error){
  if(status)status.textContent=`Firebase’e yayınlandı; GitHub eşitlemesi tamamlanamadı: ${error.message} Yönetici panelinden GitHub eşitlemesini yeniden deneyebilirsin.`;
  msg('Firebase yayını başarılı ancak GitHub eşitlemesi başarısız: '+error.message,true);
 }
}
async function retryCmsGithubSync(){
 if(!isAdmin())throw new Error('Bu işlem yalnızca yöneticiye açık.');
 const status=$('cmsSaveStatus');if(status)status.textContent='Son yayınlanmış ayarlar GitHub’a eşitleniyor…';
 const published=await getDoc(doc(db,'siteConfig','published'));
 if(!published.exists())throw new Error('GitHub’a gönderilecek yayınlanmış ayar bulunamadı. Önce Firebase + GitHub’a Yayınla işlemini yap.');
 const result=await syncCmsToGithub(published.data().config||{});
 if(status)status.textContent=`GitHub eşitlemesi başarılı. Commit: ${result.commit||'oluşturuldu'}.`;
 msg('Yayınlanmış ayarlar GitHub’a gönderildi.');
}
function withCmsTimeout(promise,ms,label){
 let timer;
 return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label+' zaman aşımına uğradı.')),ms)})]).finally(()=>clearTimeout(timer));
}
async function loadPublishedCmsConfig(){
 // Metinlerin tek kaynağı index.html'dir.
 // Firebase siteConfig ve site-config.json artık HTML metinlerini ezemez.
 return false;
}
function revealCmsSite(){
 document.documentElement.classList.remove('cms-loading');
 $('cmsBootScreen')?.remove();
}
async function loadAdminCmsDraft(){
 if(!isAdmin())return;
 for(const item of CMS_TEXT_SCHEMA){const el=cmsTextElement(item.key);if(el)cmsOriginalText[item.key]=el.textContent}
 let config={text:{},colors:{},typography:{},wheel:{}};
 try{const snap=await getDoc(doc(db,'siteConfig','draft'));if(snap.exists())config=snap.data().config||config;else{const pub=await getDoc(doc(db,'siteConfig','published'));if(pub.exists())config=pub.data().config||config}}
 catch(error){console.error('Admin taslağı okunamadı:',error);msg('Yönetici taslağı okunamadı: '+error.message,true)}
 cmsDraftConfig=config;buildCmsEditor(config);applyCmsConfig(config);
}
function bindAdminCms(){
 $('adminPanelToggle')?.addEventListener('click',()=>{$('adminPanel').classList.toggle('hidden');$('adminPanel').scrollIntoView({behavior:'smooth',block:'start'})});
 $('adminPanelClose')?.addEventListener('click',()=>$('adminPanel').classList.add('hidden'));
 const frame=$('playerAdminFrame');
 window.addEventListener('message',async event=>{
  if(!frame||event.source!==frame.contentWindow||event.origin!==window.location.origin)return;
  const payload=event.data;
  if(!payload||payload.type!=='futboldraft:publishPlayers')return;
  const reply=(data)=>frame.contentWindow.postMessage({type:'futboldraft:playersPublishResult',...data},window.location.origin);
  try{
   if(!isAdmin()||!auth.currentUser)throw new Error('Bu işlem yalnızca yönetici hesabına açıktır.');
   if(!payload.players||typeof payload.players!=='object'||!Array.isArray(payload.players.players))throw new Error('Oyuncu JSON yapısı geçersiz.');
   if(!GITHUB_SYNC_WORKER_URL)throw new Error('GitHub eşitleme adresi ayarlanmamış.');
   const token=await auth.currentUser.getIdToken();
   const response=await fetch(GITHUB_SYNC_WORKER_URL,{method:'POST',headers:{'Content-Type':'application/json','Authorization':`Bearer ${token}`},body:JSON.stringify({type:'players',players:payload.players})});
   const result=await response.json().catch(()=>({}));
   if(!response.ok||!result.ok)throw new Error(result.error||`GitHub yayınlama başarısız (${response.status}).`);
   reply({ok:true,message:`Oyuncu verileri GitHub'a kaydedildi. Commit: ${result.commit||'oluşturuldu'}. GitHub Pages dağıtımı başlatıldı.`});
   msg('Oyuncu verileri GitHub’a yayınlandı.');
  }catch(error){reply({ok:false,message:error.message||'Oyuncu verileri yayınlanamadı.'});msg(error.message||'Oyuncu verileri yayınlanamadı.',true)}
 });
}
function renderCmsTestPreview(screen){
 const samples={
  draft:['Draft Merkezi','Sıradaki oyuncu çarkı çeviriyor.','ÇEVİR'],
  pick:['Oyuncu Seçimi','Kulüp futbolcuları arasından uygun mevkiye bir oyuncu seç.','Futbolcuyu Al'],
  tactic:['Taktik Seçimi','Taktik, pas tercihi ve pres tarzını belirle.','Seçimi Onayla'],
  lost:['Futbolcu Kaybet','Kadronuzdan rastgele bir futbolcu çıkarıldı.','Tamam'],
  league:['Lig Merkezi','Puan tablosu, fikstür ve maç sonuçları.','Maçları Gör'],
  match:['Maç Detayı','Gol dakikaları ve gol atan futbolcular.','Kapat']
 };
 const sample=samples[screen];if(!sample)return;const host=$('cmsTestPreview');
 host.innerHTML=`<div class="preview-modal"><div class="eyebrow">TEST ÖNİZLEMESİ</div><h3>${esc(sample[0])}</h3><p>${esc(sample[1])}</p><button type="button" class="btn primary" disabled>${esc(sample[2])}</button></div><p class="hint">Bu örnek ekran yalnızca görsel test içindir; gerçek oyun odasına veya Firebase oyun verilerine yazma yapmaz.</p>`;
}

function msg(text,error=false){const t=$('toast');if(!t)return;clearTimeout(toastTimer);if(!error){t.className='toast';return}t.textContent=text;t.className='toast show error';toastTimer=setTimeout(()=>t.className='toast',4500)}
const CLUB_CRESTS={
 'Galatasaray':'./assets/crests/Galatasaray.png',
 'Fenerbahçe':'./assets/crests/Fenerbahçe.png',
 'Beşiktaş':'./assets/crests/Beşiktaş.png',
 'Trabzonspor':'./assets/crests/Trabzonspor.png',
 'Barcelona':'./assets/crests/Barcelona.png',
 'Real Madrid':'./assets/crests/Real Madrid.png',
 'Inter':'./assets/crests/İnter.png',
 'PSG':'./assets/crests/PSG.png',
 'Bayern Münih':'./assets/crests/Bayern Münih.png',
 'Manchester City':'./assets/crests/Manchester City.png',
 'Arsenal':'./assets/crests/Arsenal.png',
 'Liverpool':'./assets/crests/Liverpool.png',
 'Atlético Madrid':'./assets/crests/Atletico Madrid.png',
 'Juventus':'./assets/crests/Juventus.png',
 'Manchester United':'./assets/crests/Manchester United.png',
 'Chelsea':'./assets/crests/Chelsea.png',
 'Napoli':'./assets/crests/Napoli.png',
 'Karma Takım':'./assets/crests/Karma Takım.png',
};
const SPECIAL_SPIN_RESULTS={PAS:{label:'PAS',src:'./assets/crests/PAS.png'},'RAKİBE SALDIR':{label:'RAKİBE SALDIR',src:'./assets/crests/RAKİBE SALDIR.png'},KORUMA:{label:'KORUMA',src:'./assets/crests/KORUMA.png'},TAKAS:{label:'TAKAS',src:'./assets/crests/TAKAS.png'},'FUTBOLCU KAYBET':{label:'FUTBOLCU KAYBET'}};
const WHEEL_LOGO_PATHS={...CLUB_CRESTS,
 PAS:'./assets/crests/PAS.png',
 KORUMA:'./assets/crests/KORUMA.png',
 TAKAS:'./assets/crests/TAKAS.png',
 'FUTBOLCU KAYBET':'./assets/crests/FUTBOLCU KAYBET.png',
 'RAKİBE SALDIR':'./assets/crests/RAKİBE SALDIR.png'
};
const WHEEL_LOGO_CACHE=new Map();
function getWheelLogo(slice){
 const src=WHEEL_LOGO_PATHS[slice];if(!src)return null;
 let img=WHEEL_LOGO_CACHE.get(slice);
 if(img)return img;
 img=new Image();WHEEL_LOGO_CACHE.set(slice,img);
 img.onload=()=>{drawWheel();drawWheel('cmsWheelPreview')};
 img.onerror=()=>WHEEL_LOGO_CACHE.set(slice,null);
 img.src=src;return img;
}

function crestFallback(result){const initials=({'Galatasaray':'GS','Arsenal':'ARS','Beşiktaş':'BJK','Atlético Madrid':'ATM','Real Madrid':'RMA','Juventus':'JUV','PSG':'PSG','Fenerbahçe':'FB','Manchester City':'MCI','Bayern Münih':'FCB','Inter':'INT','Trabzonspor':'TS','Liverpool':'LIV','Barcelona':'BAR','Manchester United':'MUN','Chelsea':'CHE','Napoli':'NAP','Karma Takım':'KAR'})[result]||'FC';return `<div class="spin-crest-fallback" aria-label="${esc(result)} arması"><span>${esc(initials)}</span></div>`}
function presentAnnouncement(html,duration){const box=$('pickAnnouncement');if(!box)return;box.innerHTML=html;box.style.animationDuration=`${duration/1000}s`;box.classList.remove('hidden','pick-announcement-show');void box.offsetWidth;box.classList.add('pick-announcement-show');clearTimeout(pickAnnouncementTimer);pickAnnouncementTimer=setTimeout(()=>{box.classList.remove('pick-announcement-show');box.classList.add('hidden')},duration)}
function showSpinAnnouncement(announcement){if(!announcement?.id||announcement.id===lastSpinAnnouncementId)return;lastSpinAnnouncementId=announcement.id;const result=String(announcement.result||'');if(result==='FUTBOLCU KAYBET'){if(announcement.lostPlayer?.name)presentAnnouncement(`<div class="pick-announcement-player">${esc(announcement.lostPlayer.name)}</div><img class="pick-announcement-lost-logo" src="./assets/crests/FUTBOLCU KAYBET.png" alt="Futbolcu Kaybet" onerror="this.style.display='none'">`,4000);return;}const special=SPECIAL_SPIN_RESULTS[result];const crestSrc=special?.src||CLUB_CRESTS[result];let middle='';if(crestSrc){middle=`<img class="${special?'spin-special-crest':'spin-club-crest'}" src="${crestSrc}" alt="${esc(special?.label||result)} logosu" onerror="this.outerHTML=window.__spinCrestFallback('${result.replace(/'/g, '&#39;')}')">`}else{middle=`<div class="spin-special-icon">🎡</div>`}presentAnnouncement(`<div class="pick-announcement-main"><div class="pick-announcement-user">${esc(announcement.managerName||'Menajer')}</div><div class="pick-announcement-crest">${middle}</div><div class="pick-announcement-result">${esc(special?.label||result)}</div></div>`,4000)}
function queueSpinAnnouncement(announcement){if(!announcement?.id||announcement.id===lastSpinAnnouncementId||announcement.id===pendingSpinAnnouncementId)return;pendingSpinAnnouncementId=announcement.id;const elapsed=Math.max(0,Date.now()-Number(announcement.at||Date.now()));const delay=Math.max(0,3300-elapsed);setTimeout(()=>{if(pendingSpinAnnouncementId!==announcement.id)return;pendingSpinAnnouncementId=null;if(room?.lastSpinAnnouncement?.id===announcement.id)showSpinAnnouncement(announcement)},delay)}
function showPickAnnouncement(announcement){if(!announcement?.id||announcement.id===lastPickAnnouncementId)return;lastPickAnnouncementId=announcement.id;presentAnnouncement(`<div class="pick-announcement-main pick-player-announcement"><div class="pick-announcement-user">${esc(announcement.managerName||'Menajer')}</div><div class="pick-announcement-club">${esc(announcement.club||'Kulüp')}</div><div class="pick-announcement-player">${esc(announcement.playerName||'Futbolcu')}</div></div>`,3000)}
function showAttackAnnouncement(announcement){if(!announcement?.id||announcement.id===lastAttackAnnouncementId)return;lastAttackAnnouncementId=announcement.id;presentAnnouncement(`<div class="pick-announcement-main pick-player-announcement"><div class="pick-announcement-user">${esc(announcement.managerName||'Menajer')} <span style="color:#f87171">RAKİBE SALDIRDI</span></div><div class="pick-announcement-club">${esc(announcement.targetManagerName||'Rakip oyuncu')} futbolcusunu kaybetti</div><div class="pick-announcement-player">${esc(announcement.playerName||'Futbolcu')}</div></div>`,3500)}
window.__spinCrestFallback=(result)=>crestFallback(result);
function authMsg(text,error=false){$('authMsg').textContent=text;$('authMsg').style.color=error?'#ffaaa3':'#8bd7a8'}
const normalizeNickname=value=>String(value||'').trim().toLowerCase();
function authErrorMessage(err){const code=err?.code||'';const message=err?.message||'';if(message.includes('EMAIL_NOT_VERIFIED')||code==='auth/email-not-verified'||code==='functions/failed-precondition')return 'E-posta adresin henüz doğrulanmamış. E-posta kutundaki doğrulama bağlantısını aç; ardından giriş yap.';if(code.includes('email-already-in-use'))return 'Bu e-posta adresiyle zaten hesap var. Giriş yapmayı dene.';if(code.includes('invalid-email'))return 'Geçerli bir e-posta adresi gir.';if(code.includes('weak-password'))return 'Şifre en az 6 karakter olmalı.';if(code.includes('user-not-found')||code.includes('wrong-password')||code.includes('invalid-credential')||code.includes('functions/unauthenticated')||message.includes('INVALID_CREDENTIALS'))return 'Kullanıcı adı/e-posta veya şifre hatalı.';if(message.includes('USERNAME_NOT_FOUND'))return 'Bu kullanıcı adıyla kayıtlı hesap bulunamadı.';if(message.includes('AUTH_SERVICE_UNAVAILABLE')||message.includes('SERVER_NOT_CONFIGURED'))return 'Giriş servisine şu anda ulaşılamıyor. Biraz sonra tekrar dene.';if(message.includes('USERNAME_TAKEN'))return 'Bu kullanıcı adı alınmış. Başka bir ad seç.';return (code?code+': ':'')+(message.replace(/^Firebase:\s*/,'')||'İşlem tamamlanamadı. Lütfen tekrar dene.')}
function userName(uid){return uid===ADMIN_UID?'Arda':(room?.members?.[uid]?.name||'Menajer')}
function countryPlayers(club){return players.filter(p=>p.club===club)}
function normalizePlayer(p){return {...p,country:p.club,rating:Number(p.overall||0),technique:Math.round((Number(p.attack||0)+Number(p.defense||0))/2)}}
function canAdminRoomAction(){return isAdmin()&&!roomInspectionMode}
function rightsFor(kind,uid=user?.uid){return Number(room?.[kind]?.[uid]||0)}
function pickedIds(){return new Set((room?.picks||[]).map(p=>p.id))}
function myPicks(){return (room?.picks||[]).filter(p=>p.uid===user?.uid)}
function orderedTurns(){return room?.memberOrder||[]}
function isActionLocked(data=room){return Number(data?.actionLock?.until||0)>Date.now()}
function isMyTurn(){if(roomInspectionMode)return false;if(room?.status!=='drafting'||!room.memberOrder?.length||room.memberOrder[room.turnIndex%room.memberOrder.length]!==user?.uid||room.pendingPick||room.pendingAttack||isActionLocked())return false;if(Date.now()<spinCooldownUntil)return false;const picks=room.picks||[];return starterCount(picks,user.uid)<11}
function currentTurnUid(){return room?.memberOrder?.[room.turnIndex%Math.max(1,room.memberOrder?.length||1)]}
function rosterFor(uid){return (room?.picks||[]).filter(p=>p.uid===uid)}
function formationSlots(){return ['GK','RB','CB','CB','LB','CM','CM','CAM','RW','LW','ST']}
function positionGroup(p){const x=String(p?.position||'').toLocaleLowerCase('tr-TR');if(x.includes('kaleci'))return 'GK';if(x.includes('bek'))return 'FB';if(x.includes('stoper'))return 'CB';if(x.includes('ofansif orta'))return 'CAM';if(x.includes('kanat'))return 'W';if(x.includes('santrfor'))return 'ST';if(x.includes('orta saha'))return 'CM';return 'CM'}
function slotGroup(slot){if(slot==='GK')return 'GK';if(['RB','LB'].includes(slot))return 'FB';if(slot==='CB')return 'CB';if(slot==='CAM')return 'CAM';if(['RW','LW'].includes(slot))return 'W';if(slot==='ST')return 'ST';return 'CM'}
const STARTER_POSITIONS=['Kaleci','Sağ bek','Stoper','Stoper','Sol bek','Merkez orta saha','Merkez orta saha','Ofansif orta saha','Sağ kanat','Sol kanat','Santrfor'];
function exactPos(p){return String(p?.position||'').trim().toLocaleLowerCase('tr-TR')}
function starterCount(picks,uid){return picks.filter(p=>p.uid===uid&&p.starterIndex!==null&&p.starterIndex!==undefined&&Number(p.starterIndex)>=0&&Number(p.starterIndex)<11).length}
function draftStage(){return 'starter'}
function validPickCandidates(club,picks,uid,members){const mine=picks.filter(p=>p.uid===uid);if(starterCount(picks,uid)>=11)return [];const used=new Set(picks.map(p=>p.id));const filled=new Set(mine.map(p=>Number(p.starterIndex)).filter(i=>Number.isInteger(i)&&i>=0&&i<11));return players.filter(p=>p.club===club&&!used.has(p.id)&&STARTER_POSITIONS.some((pos,i)=>!filled.has(i)&&exactPos(p)===pos.toLocaleLowerCase('tr-TR')))}
function nextTurnIndex(members,picks,currentIndex){if(!members.length)return 0;for(let step=1;step<=members.length;step++){const idx=(currentIndex+step)%members.length,uid=members[idx];if(starterCount(picks,uid)<11)return idx;}return (currentIndex+1)%members.length}
function stageMessage(){return 'İlk 11 seçim aşaması'}
function posCode(p){const x=(p.position||'').toLocaleLowerCase('tr-TR');if(x.includes('kaleci'))return 'GK';if(x.includes('bek'))return 'FB';if(x.includes('stoper'))return 'CB';if(x.includes('orta'))return 'CM';if(x.includes('hücum')||x.includes('forvet')||x.includes('santr'))return 'ST';return 'CM'}
function avg(arr,key){return arr.length?arr.reduce((s,p)=>s+Number(p[key]||0),0)/arr.length:65}
function teamProfile(team){
 const squad=(team.squad||[]).filter(p=>p.starter!==false),byPosition=pos=>squad.filter(p=>p.position===pos),avg=(arr,key)=>arr.length?arr.reduce((s,p)=>s+Number(p[key]||0),0)/arr.length:65;
 const keeper=byPosition('Kaleci')[0]||squad.find(p=>String(p.position||'').toLocaleLowerCase('tr-TR').includes('kaleci'));
 const cbs=byPosition('Stoper'),fullbacks=[...byPosition('Sağ bek'),...byPosition('Sol bek')],cms=byPosition('Merkez orta saha'),cam=byPosition('Ofansif orta saha'),wingers=[...byPosition('Sağ kanat'),...byPosition('Sol kanat')],strikers=byPosition('Santrfor');
 const tactic=team.tactic||'balanced',attack=avg(squad,'attack'),defense=avg(squad,'defense'),overall=avg(squad,'overall'),forwardAttack=avg([...cam,...wingers,...strikers],'attack');
 const defensiveCore=avg(cbs,'defense')*.34+avg(fullbacks,'defense')*.18+avg(cms,'defense')*.18+Number(keeper?.defense||65)*.30;
 // Topa sahip olma tüm ilk 11'in GENEL GÜÇ toplamına; pas becerisi ise
 // merkez orta saha + ofansif orta saha + kanatların GENEL GÜÇ ortalamasına dayanır.
 const overallPowerTotal=squad.reduce((sum,p)=>sum+Number(p.overall||0),0);
 const passPlayers=[...cms,...cam,...wingers];
 const passSkill=passPlayers.length?avg(passPlayers,'overall'):overall;
 return {id:team.id,name:team.name,squad,tactic,attack,defense,overall,forwardAttack,defensiveCore,keeperDef:Number(keeper?.defense||65),passSkill,overallPowerTotal,power:overall};
}
function clamp(n,min,max){return Math.max(min,Math.min(max,n))}
function randInt(min,max){return Math.floor(Math.random()*(max-min+1))+min}
function choose(arr){return arr.length?arr[randInt(0,arr.length-1)]:null}
function simulateMatch(home,away){
 const h=scoreTeam(home),a=scoreTeam(away);
 let homeGoals=0,awayGoals=0;
 const events=[],ruleAudit=[];
 const addGoal=(team,profile,reason)=>{
  const scorers=profile.squad.filter(p=>String(p.position||'').trim()!=='Kaleci');
  const scorer=choose(scorers);
  events.push({minute:randInt(1,90),type:'goal',team:team.id,playerId:scorer?.id||null,playerName:scorer?.name||'Bilinmeyen oyuncu',reason,text:`${scorer?.name||'Bilinmeyen oyuncu'}`});
  if(team.id===h.id)homeGoals++;else awayGoals++;
 };
 const addAudit=(rule,homeValue,awayValue,threshold,homeEffects,awayEffects,winner)=>ruleAudit.push({rule,homeValue,awayValue,threshold,homeEffects,awayEffects,winner});
 const teamLabel=team=>team.name||team.id;
 let winner=null;
 // 1. Omurga: GK + en yüksek Overall değerli CB + en yüksek Overall değerli CM + CAM + ST.
 if(h.spineTotal-a.spineTotal>=10){addGoal(home,h,'1. Omurga üstünlüğü (10+ Overall)');winner=teamLabel(home)}
 else if(a.spineTotal-h.spineTotal>=10){addGoal(away,a,'1. Omurga üstünlüğü (10+ Overall)');winner=teamLabel(away)}
 addAudit('1. Omurga üstünlüğü',h.spineTotal,a.spineTotal,10,'Taktik, pas ve pres bonusu uygulanmaz','Taktik, pas ve pres bonusu uygulanmaz',winner);
 // 2. İlk 11 Overall toplamı; ev sahibine koşulsuz +25 Overall.
 const hOverall=h.overallTotal+25,aOverall=a.overallTotal;
 winner=null;
 if(hOverall>aOverall){addGoal(home,h,'2. Takım Overall üstünlüğü (üstünlük)');winner=teamLabel(home)}
 else if(aOverall>hOverall){addGoal(away,a,'2. Takım Overall üstünlüğü (üstünlük)');winner=teamLabel(away)}
 addAudit('2. Takım Overall üstünlüğü',hOverall,aOverall,0,'+25 ev sahibi Overall bonusu','Ek etki yok',winner);
 // 3. Savunma: Savunma +20 DEF, Uzun Top +15 DEF; rakibin Önde Pres'i -10 DEF.
 const hDefEffects=[home.tactic==='defensive'?'+20 Savunma':'',home.passFocus==='longBall'?'+15 Uzun Top':'',away.pressType==='highPress'?'−10 rakibin Önde Pres’i':''].filter(Boolean);
 const aDefEffects=[away.tactic==='defensive'?'+20 Savunma':'',away.passFocus==='longBall'?'+15 Uzun Top':'',home.pressType==='highPress'?'−10 rakibin Önde Pres’i':''].filter(Boolean);
 const hDef=h.defenseTotal+Number(home.tactic==='defensive'?20:0)+Number(home.passFocus==='longBall'?15:0)-Number(away.pressType==='highPress'?10:0);
 const aDef=a.defenseTotal+Number(away.tactic==='defensive'?20:0)+Number(away.passFocus==='longBall'?15:0)-Number(home.pressType==='highPress'?10:0);
 winner=null;
 if(hDef-aDef>=15){addGoal(home,h,'3. Savunma üstünlüğü (15+ DEF; bonuslar uygulandı)');winner=teamLabel(home)}
 else if(aDef-hDef>=15){addGoal(away,a,'3. Savunma üstünlüğü (15+ DEF; bonuslar uygulandı)');winner=teamLabel(away)}
 addAudit('3. Savunma üstünlüğü',hDef,aDef,15,hDefEffects.join(', ')||'Ek etki yok',aDefEffects.join(', ')||'Ek etki yok',winner);
 // 4. Orta saha: Dengeli +20 Overall, Kısa Pas +15 Overall; rakibin Orta Alanda Karşıla presi -10.
 const hMidEffects=[home.tactic==='balanced'?'+20 Dengeli':'',home.passFocus==='shortPass'?'+15 Kısa Pas':'',away.pressType==='midBlock'?'−10 rakibin Orta Alanda Karşıla presi':''].filter(Boolean);
 const aMidEffects=[away.tactic==='balanced'?'+20 Dengeli':'',away.passFocus==='shortPass'?'+15 Kısa Pas':'',home.pressType==='midBlock'?'−10 rakibin Orta Alanda Karşıla presi':''].filter(Boolean);
 const hMid=h.midfieldTotal+Number(home.tactic==='balanced'?20:0)+Number(home.passFocus==='shortPass'?15:0)-Number(away.pressType==='midBlock'?10:0);
 const aMid=a.midfieldTotal+Number(away.tactic==='balanced'?20:0)+Number(away.passFocus==='shortPass'?15:0)-Number(home.pressType==='midBlock'?10:0);
 winner=null;
 if(hMid-aMid>=10){addGoal(home,h,'4. Orta saha üstünlüğü (10+ Overall; bonuslar uygulandı)');winner=teamLabel(home)}
 else if(aMid-hMid>=10){addGoal(away,a,'4. Orta saha üstünlüğü (10+ Overall; bonuslar uygulandı)');winner=teamLabel(away)}
 addAudit('4. Orta saha üstünlüğü',hMid,aMid,10,hMidEffects.join(', ')||'Ek etki yok',aMidEffects.join(', ')||'Ek etki yok',winner);
 // 5. Hücum üçlüsü: Hücum +20 ATT, Kanat Oyunu +15 ATT; rakibin Geride Karşıla presi -10 ATT.
 const hAtkEffects=[home.tactic==='attacking'?'+20 Hücum':'',home.passFocus==='wingPlay'?'+15 Kanat Oyunu':'',away.pressType==='deepBlock'?'−10 rakibin Geride Karşıla presi':''].filter(Boolean);
 const aAtkEffects=[away.tactic==='attacking'?'+20 Hücum':'',away.passFocus==='wingPlay'?'+15 Kanat Oyunu':'',home.pressType==='deepBlock'?'−10 rakibin Geride Karşıla presi':''].filter(Boolean);
 const hAtk=h.attackTrioTotal+Number(home.tactic==='attacking'?20:0)+Number(home.passFocus==='wingPlay'?15:0)-Number(away.pressType==='deepBlock'?10:0);
 const aAtk=a.attackTrioTotal+Number(away.tactic==='attacking'?20:0)+Number(away.passFocus==='wingPlay'?15:0)-Number(home.pressType==='deepBlock'?10:0);
 winner=null;
 if(hAtk-aAtk>=15){addGoal(home,h,'5. Hücum üçlüsü üstünlüğü (15+ ATT; bonuslar uygulandı)');winner=teamLabel(home)}
 else if(aAtk-hAtk>=15){addGoal(away,a,'5. Hücum üçlüsü üstünlüğü (15+ ATT; bonuslar uygulandı)');winner=teamLabel(away)}
 addAudit('5. Hücum üçlüsü üstünlüğü',hAtk,aAtk,15,hAtkEffects.join(', ')||'Ek etki yok',aAtkEffects.join(', ')||'Ek etki yok',winner);
 // 6. İlk 11 toplam ATT; ev sahibine koşulsuz +15 ATT.
 const adjustedHomeAttack=h.totalAttack+15,rule6HomeEffects='+15 ev sahibi ATT bonusu',rule6AwayEffects='Ek etki yok';
 winner=null;
 if(adjustedHomeAttack>a.totalAttack){addGoal(home,h,'6. Toplam hücum gücü (ev sahibi +15 ATT)');winner=teamLabel(home)}
 else if(a.totalAttack>adjustedHomeAttack){addGoal(away,a,'6. Toplam hücum gücü (ev sahibi +15 ATT)');winner=teamLabel(away)}
 addAudit('6. Toplam hücum gücü',adjustedHomeAttack,a.totalAttack,0,rule6HomeEffects,rule6AwayEffects,winner);
 return {homeGoals,awayGoals,events,ruleAudit,tacticsApplied:{home:{tactic:home.tactic,passFocus:home.passFocus,pressType:home.pressType},away:{tactic:away.tactic,passFocus:away.passFocus,pressType:away.pressType}}};
}
function scoreTeam(team){
 const squad=(team.squad||[]).filter(p=>p.starter!==false);
 const by=position=>squad.filter(p=>String(p.position||'').trim()===position);
 const sum=(arr,key)=>arr.reduce((total,p)=>total+Number(p[key]||0),0);
 const keeper=by('Kaleci')[0];
 const cbs=by('Stoper'),cms=by('Merkez orta saha');
 const cam=by('Ofansif orta saha')[0],rb=by('Sağ bek')[0],lb=by('Sol bek')[0];
 const rw=by('Sağ kanat')[0],lw=by('Sol kanat')[0],st=by('Santrfor')[0];
 const bestCb=cbs.slice().sort((a,b)=>Number(b.overall||0)-Number(a.overall||0))[0];
 const bestCm=cms.slice().sort((a,b)=>Number(b.overall||0)-Number(a.overall||0))[0];
 const overallTotal=sum(squad,'overall');
 const spinePlayers=[keeper,bestCb,bestCm,cam,st].filter(Boolean);
 const spineTotal=sum(spinePlayers,'overall');
 const defenseTotal=sum([keeper,...cbs.slice(0,2),rb,lb].filter(Boolean),'defense');
 const midfieldTotal=sum([...cms.slice(0,2),cam].filter(Boolean),'overall');
 const attackTrioTotal=sum([st,rw,lw].filter(Boolean),'attack');
 const totalAttack=sum(squad,'attack');
 return {id:team.id,name:team.name,squad,overallTotal,spineTotal,spinePlayers,defenseTotal,midfieldTotal,attackTrioTotal,totalAttack};
}
function awardByDifference(home,homeScore,away,awayScore,key,threshold,reason,addGoal){
 const difference=homeScore[key]-awayScore[key];
 if(difference>=threshold)addGoal(home,homeScore,reason);
 else if(difference<=-threshold)addGoal(away,awayScore,reason);
}
function buildFixtures(teamIds){let a=[...teamIds];if(a.length%2)a.push(null);let n=a.length,rot=[...a],rounds=[];for(let r=0;r<n-1;r++){let m=[];for(let i=0;i<n/2;i++){let x=rot[i],y=rot[n-1-i];if(x&&y){let home=(r+i)%2===0?x:y;m.push({homeUid:home,awayUid:home===x?y:x,round:r+1,leg:1})}}rounds.push(m);rot=[rot[0],rot[n-1],...rot.slice(1,n-1)]}const first=rounds.flat();const second=rounds.map((ms,i)=>ms.map(m=>({homeUid:m.awayUid,awayUid:m.homeUid,round:rounds.length+i+1,leg:2}))).flat();return [...first,...second].map((m,i)=>({...m,id:'match-'+(i+1),played:false}))}
function calculateStandingsSnapshot(memberOrder,league,members={}){const rows=(memberOrder||[]).map(id=>({id,name:members?.[id]?.name||'Menajer',played:0,w:0,d:0,l:0,gf:0,ga:0,pts:0}));for(const m of league?.fixtures||[]){const r=league?.results?.[m.id];if(!r)continue;const h=rows.find(t=>t.id===m.homeUid),a=rows.find(t=>t.id===m.awayUid);if(!h||!a)continue;h.played++;a.played++;h.gf+=Number(r.homeGoals||0);h.ga+=Number(r.awayGoals||0);a.gf+=Number(r.awayGoals||0);a.ga+=Number(r.homeGoals||0);if(r.homeGoals>r.awayGoals){h.w++;h.pts+=3;a.l++}else if(r.homeGoals<r.awayGoals){a.w++;a.pts+=3;h.l++}else{h.d++;a.d++;h.pts++;a.pts++;}}return rows.sort((a,b)=>b.pts-a.pts||(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf)}
function standings(){const teams=(room?.memberOrder||[]).map(id=>({id,name:userName(id),squad:rosterFor(id),formation:'4-2-3-1',tactic:room?.tactics?.[id]?.tactic||'balanced',played:0,w:0,d:0,l:0,gf:0,ga:0,pts:0}));for(const m of room?.league?.fixtures||[]){const r=room?.league?.results?.[m.id];if(!r)continue;const h=teams.find(t=>t.id===m.homeUid),a=teams.find(t=>t.id===m.awayUid);if(!h||!a)continue;h.played++;a.played++;h.gf+=r.homeGoals;h.ga+=r.awayGoals;a.gf+=r.awayGoals;a.ga+=r.homeGoals;if(r.homeGoals>r.awayGoals){h.w++;h.pts+=3;a.l++}else if(r.homeGoals<r.awayGoals){a.w++;a.pts+=3;h.l++}else{h.d++;a.d++;h.pts++;a.pts++}}return teams.sort((a,b)=>b.pts-a.pts||(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf)}
function drawWheel(canvasId='wheelCanvas'){
 const c=$(canvasId);if(!c)return;const ctx=c.getContext('2d'),cx=c.width/2,cy=c.height/2,r=Math.min(cx,cy)-18,n=WHEEL_SLICES.length;
 ctx.clearRect(0,0,c.width,c.height);
 const validHex=(hex)=>/^#[0-9a-f]{6}$/i.test(String(hex||''));
 const shade=(hex,amount)=>{const raw=String(validHex(hex)?hex:'#64748B').slice(1);const num=parseInt(raw,16),clamp=v=>Math.max(0,Math.min(255,v));return '#'+[num>>16,(num>>8)&255,num&255].map(v=>clamp(v+amount).toString(16).padStart(2,'0')).join('')};
 const vivid=(hex)=>{
  if(!validHex(hex))return '#64748B';
  let rr=parseInt(hex.slice(1,3),16)/255,gg=parseInt(hex.slice(3,5),16)/255,bb=parseInt(hex.slice(5,7),16)/255;
  const max=Math.max(rr,gg,bb),min=Math.min(rr,gg,bb),delta=max-min;
  let h=0,s=0,l=(max+min)/2;
  if(delta){s=delta/(1-Math.abs(2*l-1));if(max===rr)h=((gg-bb)/delta)%6;else if(max===gg)h=(bb-rr)/delta+2;else h=(rr-gg)/delta+4;h*=60;if(h<0)h+=360;}
  s=Math.min(1,Math.max(s,.78));l=Math.min(.62,Math.max(.34,l));
  const chroma=(1-Math.abs(2*l-1))*s,x=chroma*(1-Math.abs((h/60)%2-1)),m=l-chroma/2;
  let rgb=h<60?[chroma,x,0]:h<120?[x,chroma,0]:h<180?[0,chroma,x]:h<240?[0,x,chroma]:h<300?[x,0,chroma]:[chroma,0,x];
  return '#'+rgb.map(v=>Math.round((v+m)*255).toString(16).padStart(2,'0')).join('');
 };
 const specialBright={PAS:'#AEB8C5',KORUMA:'#00D66B',TAKAS:'#FF941A','FUTBOLCU KAYBET':'#F5223E'};
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 for(let i=0;i<n;i++){
  const a=2*Math.PI/n,start=-Math.PI/2+i*a,end=start+a,mid=start+a/2,slice=WHEEL_SLICES[i],style=wheelStyleFor(i);
  const baseFill=Object.prototype.hasOwnProperty.call(specialBright,slice)
  ? specialBright[slice]
  : style.fill;
  ctx.save();ctx.beginPath();ctx.moveTo(cx,cy);ctx.arc(cx,cy,r,start,end);ctx.closePath();
  const grad=ctx.createLinearGradient(cx+Math.cos(mid)*r*.12,cy+Math.sin(mid)*r*.12,cx+Math.cos(mid)*r,cy+Math.sin(mid)*r);
  grad.addColorStop(0,shade(baseFill,34));grad.addColorStop(.46,baseFill);grad.addColorStop(1,shade(baseFill,-34));
  ctx.fillStyle=grad;ctx.fill();
  ctx.strokeStyle='rgba(0, 0, 0, 0.96)';ctx.lineWidth=Number.isFinite(Number(style.borderWidth))?Math.max(1.6,Number(style.borderWidth)):1.8;
  ctx.shadowColor='rgba(0,0,0,.42)';ctx.shadowBlur=5;ctx.stroke();ctx.restore();

  // Thin luminous separators keep adjacent wedges visually distinct.
  ctx.save();ctx.beginPath();ctx.arc(cx,cy,r-3,start+.012,end-.012);ctx.strokeStyle='rgba(0, 0, 0, 0.28)';ctx.lineWidth=1.25;ctx.stroke();
  ctx.beginPath();ctx.moveTo(cx+Math.cos(mid)*r*.30,cy+Math.sin(mid)*r*.30);ctx.lineTo(cx+Math.cos(mid)*r*.96,cy+Math.sin(mid)*r*.96);
  ctx.strokeStyle='rgba(0, 0, 0, 0.1)';ctx.lineWidth=1;ctx.stroke();ctx.restore();

  // Put the crest at the wide, outer end of each wedge.
  const crest=getWheelLogo(slice);
  const logoSize=Math.max(30,Math.min(60,r*.160)),logoRadius=r*.825;
  const lx=cx+Math.cos(mid)*logoRadius,ly=cy+Math.sin(mid)*logoRadius;
  if(crest&&crest.complete&&crest.naturalWidth>0){
   ctx.save();
   // Logo bottom points radially outward toward the wide edge of its wedge.
   ctx.translate(lx,ly);ctx.rotate(mid-Math.PI/2);
   ctx.drawImage(crest,-logoSize/2,-logoSize/2,logoSize,logoSize);
   ctx.restore();
  }

  // Keep the name in its own inner band. Fit long names to the available radial width.
  const textRadius=r*.535;
  const tangentialSpace=Math.max(8,2*textRadius*Math.sin(a/2)-7);
  const radialTextSpace=r*.34;
  const configuredSize=Math.max(12,Number(style.fontSize)||24);
  const fontSize=Math.max(12,Math.min(configuredSize,tangentialSpace*.48));
  ctx.save();ctx.translate(cx,cy);ctx.rotate(mid);
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillStyle=style.text||'#FFFFFF';
  ctx.font=`${style.fontWeight||'800'} ${fontSize}px "Times New Roman"`;
  ctx.shadowColor='transparent'; ctx.shadowBlur=0; ctx.lineWidth=0; ctx.strokeStyle='transparent';
  ctx.fillText(slice,textRadius,0,radialTextSpace);
  ctx.restore();
 }
 // Brushed-metal outer rim with a neon-green edge; this is purely decorative.
 ctx.save();const rim=ctx.createLinearGradient(cx-r-18,cy-r-18,cx+r+18,cy+r+18);rim.addColorStop(0,'#f5fbff');rim.addColorStop(.16,'#526477');rim.addColorStop(.34,'#e8f1f8');rim.addColorStop(.52,'#697b8e');rim.addColorStop(.72,'#f7fbff');rim.addColorStop(1,'#405166');
 ctx.beginPath();ctx.arc(cx,cy,r+7,0,Math.PI*2);ctx.strokeStyle='rgba(44,255,142,.62)';ctx.lineWidth=15;ctx.shadowColor='#27f58a';ctx.shadowBlur=20;ctx.stroke();
 ctx.beginPath();ctx.arc(cx,cy,r+7,0,Math.PI*2);ctx.strokeStyle=rim;ctx.lineWidth=8;ctx.shadowBlur=0;ctx.stroke();
 ctx.beginPath();ctx.arc(cx,cy,r+12,0,Math.PI*2);ctx.strokeStyle='rgba(255,255,255,.82)';ctx.lineWidth=1.5;ctx.stroke();
 ctx.beginPath();ctx.arc(cx,cy,Math.min(43,r*.22),0,Math.PI*2);ctx.fillStyle='#071624';ctx.fill();ctx.strokeStyle='#3cf58d';ctx.lineWidth=3;ctx.shadowColor='#24e987';ctx.shadowBlur=12;ctx.stroke();ctx.restore();
}
function drawWheelSpin(slice){const c=$('wheelCanvas');const idx=WHEEL_SLICES.indexOf(slice);if(idx<0)return;const a=2*Math.PI/WHEEL_SLICES.length;const center=-Math.PI/2+(idx+.5)*a;const bottomPointer=Math.PI/2;const angle=bottomPointer-center;c.style.transition='transform 3.2s cubic-bezier(.12,.78,.12,1)';c.style.transform=`rotate(${360*5+angle*180/Math.PI}deg)`;setTimeout(()=>{c.style.transition='none';c.style.transform=`rotate(${angle*180/Math.PI}deg)`},3300)}
function renderRooms(){
 const list=$('roomList');if(!list)return;
 if(!isAdmin()){list.innerHTML='<p class="muted">Odaya yalnızca geçerli oda koduyla katılabilirsin.</p>';return}
 const openRooms=(rooms||[]).filter(r=>r.status!=='cancelled');
 if(!openRooms.length){list.innerHTML='<div class="empty-state">Şu anda açık oyun odası bulunmuyor.</div>';return}
 list.innerHTML=`<div class="admin-room-list"><div class="admin-room-list-head"><b>Yönetici · Açık oyun odaları</b><span>${openRooms.length} oda</span></div>${openRooms.map(r=>{
  const fixtures=r.league?.fixtures||[],results=r.league?.results||{},played=fixtures.filter(m=>results[m.id]).length;
  const complete=fixtures.length>0&&played===fixtures.length;
  const status=({waiting:'Oyuncu bekliyor',drafting:'Draft devam ediyor',finished:complete?'Lig tamamlandı':'Lig aşaması'})[r.status]||r.status;
  return `<div class="admin-room-item"><div class="admin-room-info"><b>${esc(r.name||'İsimsiz oda')}</b><span>Kod: ${esc(r.code||r.id)} · ${(r.memberOrder||[]).length}/${Number(r.capacity||0)} oyuncu</span><small>${esc(status)}${fixtures.length?` · ${played}/${fixtures.length} maç`:''}</small></div><div class="admin-room-actions"><button type="button" class="btn ghost admin-open-room" data-room-id="${esc(r.id)}">İncele</button><button type="button" class="btn danger admin-close-room" data-room-id="${esc(r.id)}">Odayı kapat</button></div></div>`;
 }).join('')}</div>`;
 list.querySelectorAll('.admin-open-room').forEach(btn=>btn.onclick=()=>enterRoom(btn.dataset.roomId,false,true));
 list.querySelectorAll('.admin-close-room').forEach(btn=>btn.onclick=()=>closeListedRoom(btn.dataset.roomId));
}
function isLeagueSimulationComplete(data){
 const fixtures=data?.league?.fixtures||[],results=data?.league?.results||{};
 return fixtures.length>0&&fixtures.every(match=>!!results[match.id]);
}
async function closeListedRoom(id){
 const target=(rooms||[]).find(r=>r.id===id);
 if(!isAdmin()||!target){msg('Bu odayı kapatma yetkin yok veya oda bulunamadı.',true);return}
 if(!confirm(`"${target.name||'Oyun odası'}" odasını kapatmak istiyor musun?`))return;
 try{await updateDoc(doc(db,'rooms',id),{status:'cancelled',closedAt:Date.now(),updatedAt:serverTimestamp()});if(roomId===id)closeRoomUI();msg('Oyun odası kapatıldı.')}
 catch(e){msg('Oda kapatılamadı: '+e.message,true)}
}
function renderAttackModal(){
 let modal=document.getElementById('attackModal');
 const pending=room?.pendingAttack;
 if(!pending||pending.uid!==user?.uid||roomInspectionMode){if(modal)modal.classList.add('hidden');selectedAttackPlayerId=null;return;}
 if(!modal){
  modal=document.createElement('div');modal.id='attackModal';
  modal.style.cssText='position:fixed;inset:0;z-index:10050;background:rgba(2,6,23,.88);display:flex;align-items:center;justify-content:center;padding:14px;overflow:auto;';
  document.body.appendChild(modal);
 }
 const locked=isActionLocked();
 const rivals=(room.memberOrder||[]).filter(uid=>uid!==user.uid);
 const sections=rivals.map(uid=>{const squad=rosterFor(uid);return `<section style="border:1px solid #475569;border-radius:12px;padding:12px;margin:10px 0;background:#0f172a"><h3 style="margin:0 0 8px;color:#fff">${esc(userName(uid))} <small style="color:#94a3b8;font-weight:400">(${squad.length} futbolcu)</small></h3>${squad.length?squad.map(p=>`<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:5px 0;padding:9px 10px;border-radius:8px;border:1px solid ${String(selectedAttackPlayerId)===String(p.id)?'#ef4444':'#475569'};background:${String(selectedAttackPlayerId)===String(p.id)?'#7f1d1d':'#1e293b'};color:white"><span style="min-width:0"><b>${esc(p.name)}</b><small style="display:block;color:#cbd5e1">${esc(p.position||'')} · ${esc(p.club||p.country||'')}</small></span><button type="button" data-attack-player="${esc(String(p.id))}" ${locked?'disabled':''} style="flex:0 0 auto;padding:8px 16px;border:0;border-radius:7px;background:${String(selectedAttackPlayerId)===String(p.id)?'#991b1b':'#dc2626'};color:#fff;font-weight:800;cursor:pointer">${String(selectedAttackPlayerId)===String(p.id)?'SEÇİLDİ':'SEÇ'}</button></div>`).join(''):'<p style="color:#94a3b8">Henüz kadrosunda futbolcu yok.</p>'}</section>`}).join('');
 const anyTarget=rivals.some(uid=>rosterFor(uid).length);
 modal.classList.remove('hidden');modal.innerHTML=`<div style="width:min(760px,100%);max-height:92vh;overflow:auto;background:#111827;border:1px solid #475569;border-radius:18px;padding:20px;color:#fff;box-shadow:0 20px 70px #0009"><div style="display:flex;align-items:center;justify-content:space-between;gap:12px"><div><div style="font-size:12px;letter-spacing:2px;color:#f87171;font-weight:800">ÖZEL ÇARK HAKKI</div><h2 style="margin:5px 0">RAKİBE SALDIR</h2></div><div style="font-size:28px">⚔️</div></div><p style="color:#cbd5e1">Bir rakibinin mevcut kadrosundan çıkarmak istediğin futbolcuyu seç. Futbolcu kendi orijinal takımının havuzuna geri dönecek.</p>${sections||'<p>Rakip bulunamadı.</p>'}${!anyTarget?'<p style="color:#fbbf24">Rakip kadrolarında henüz çıkarılabilecek futbolcu yok.</p><button type="button" id="attackSkipBtn" style="padding:10px 14px;border:0;border-radius:9px;background:#475569;color:#fff">SALDIRI HAKKINI GEÇ</button>':''}<div style="display:flex;gap:10px;justify-content:flex-end;margin-top:14px"><button type="button" id="attackConfirmBtn" ${locked||!selectedAttackPlayerId||!anyTarget?'disabled':''} style="padding:12px 18px;border:0;border-radius:9px;background:#dc2626;color:#fff;font-weight:800;opacity:${locked||!selectedAttackPlayerId||!anyTarget?'.45':'1'}">FUTBOLCUYU KADRODAN ÇIKAR</button></div>${locked?'<p style="color:#fbbf24;margin-bottom:0">Çark sonucu penceresi kapanınca seçim yapabilirsin.</p>':''}</div>`;
 modal.querySelectorAll('[data-attack-player]').forEach(btn=>{btn.onclick=()=>{if(isActionLocked())return;selectedAttackPlayerId=btn.dataset.attackPlayer;renderAttackModal()}});
 const confirm=modal.querySelector('#attackConfirmBtn');if(confirm)confirm.onclick=()=>{const chosen=selectedAttackPlayerId;if(chosen!==null&&chosen!==undefined)resolveAttack(chosen)};
 const skip=modal.querySelector('#attackSkipBtn');if(skip)skip.onclick=()=>passAttack(false);
}
async function passAttack(automatic=false){
 if(!roomRef||!user?.uid)return;
 try{await runTransaction(db,async tx=>{const snap=await tx.get(roomRef);if(!snap.exists())return;const d=snap.data(),pending=d.pendingAttack;if(!pending||pending.uid!==user.uid||isActionLocked(d))throw new Error('Saldırı hakkı şu anda kullanılamıyor.');if(automatic&&Date.now()-Number(pending.startedAt||pending.at||0)<20000)throw new Error('Saldırı süresi henüz dolmadı.');const at=Date.now();tx.update(roomRef,{pendingAttack:null,turnIndex:nextTurnIndex(d.memberOrder||[],d.picks||[],d.turnIndex),turnStartedAt:at,updatedAt:serverTimestamp()})});selectedAttackPlayerId=null;const modal=document.getElementById('attackModal');if(modal)modal.classList.add('hidden');}catch(e){if(!automatic)msg(e.message||'Tur geçilemedi.',true)}
}
async function resolveAttack(playerId){
 if(!roomRef||!user?.uid||!playerId)return;
 try{
  await runTransaction(db,async tx=>{
   const snap=await tx.get(roomRef);if(!snap.exists())throw new Error('Oda bulunamadı.');const d=snap.data(),pending=d.pendingAttack;
   if(d.status!=='drafting'||!pending||pending.uid!==user.uid)throw new Error('Saldırı hakkı artık geçerli değil.');
   if(isActionLocked(d))throw new Error('Çark sonucu penceresi kapanana kadar beklemelisin.');
   if(d.memberOrder?.[d.turnIndex%d.memberOrder.length]!==user.uid)throw new Error('Saldırı sırası değişti.');
   const picks=[...(d.picks||[])],target=picks.find(p=>String(p.id)===String(playerId));
   if(!target||target.uid===user.uid)throw new Error('Seçtiğin futbolcu artık rakip kadrosunda değil.');
   const remaining=picks.filter(p=>String(p.id)!==String(playerId));const at=Date.now();const announcementId=`attack_${at}_${user.uid}`;
   tx.update(roomRef,{picks:remaining,pendingAttack:null,turnIndex:nextTurnIndex(d.memberOrder||[],remaining,d.turnIndex),turnStartedAt:at,lastAttackAnnouncement:{id:announcementId,uid:user.uid,managerName:d.members?.[user.uid]?.name||'Menajer',targetUid:target.uid,targetManagerName:d.members?.[target.uid]?.name||'Rakip oyuncu',playerName:target.name,club:target.club||target.country||'',at},actionLock:{id:announcementId,kind:'attack-announcement',startedAt:at,until:at+3500},updatedAt:serverTimestamp()});
  });
  selectedAttackPlayerId=null;const modal=document.getElementById('attackModal');if(modal)modal.classList.add('hidden');msg('Futbolcu rakip kadrosundan çıkarıldı ve orijinal takımının havuzuna geri döndü.');
 }catch(e){msg(e.message||'Saldırı uygulanamadı.',true)}
}
function renderRoom(){
 if(!room)return;
 scheduleTurnTimeout();schedulePostDraftTimeout();renderAttackModal();$('roomView').classList.remove('hidden');$('spinResult').classList.toggle('hidden',room.status==='finished');
 if(room.lastSpin?.at&&room.lastSpin.at!==lastWheelSpinAt){drawWheelSpin(room.lastSpin.slice);lastWheelSpinAt=room.lastSpin.at;spinCooldownUntil=Date.now()+3400;const spinAt=room.lastSpin.at;clearTimeout(spinCooldownTimer);spinCooldownTimer=setTimeout(()=>{if(room?.lastSpin?.at===spinAt){spinCooldownUntil=0;renderRoom()}},3450)}
 const locked=isActionLocked();clearTimeout(actionLockTimer);actionLockTimer=null;
 if(locked){actionLockTimer=setTimeout(()=>{if(room){renderRoom()}},Math.max(30,Number(room.actionLock.until)-Date.now()+40))}
 $('roomTitle').textContent=room.name||'Çark Futbol Odası';$('roomCode').textContent=room.code||roomId;const memberCount=$('roomMemberCount');if(memberCount){const count=(room.memberOrder||[]).length,capacity=Number(room.capacity||count);memberCount.textContent=`${count}/${capacity} oyuncu odada`;}
 const closeBtn=$('closeRoomBtn');if(closeBtn){const canCloseOwn=room.ownerUid===user?.uid;const canAdminClose=isAdmin();closeBtn.classList.toggle('hidden',!(canCloseOwn||canAdminClose));closeBtn.textContent=canCloseOwn?'Odamı kapat':'Odayı kapat';closeBtn.onclick=closeRoom;}
 $('roomStatus').textContent=({waiting:'Oyuncuların katılması bekleniyor',drafting:locked?'Hamle penceresi açık · Bekleniyor':'Draft devam ediyor',finished:'Kadrolar tamamlandı · Lig aşaması',cancelled:'Oda iptal edildi'})[room.status]||room.status;
 const members=room.memberOrder||[],readyMap=room.readyPlayers||{},allReady=members.length>=2&&members.every(uid=>!!readyMap[uid]);
 const seriesCount=Number(room.seriesCount||({'series3':3,'series5':5,'series7':7}[room.roomType]||0)),isSeries=seriesCount>0,seriesRound=Number(room.seriesRound||1),seriesHistory=room.seriesHistory||[];
 const nextSeriesAllowed=isSeries&&room.status==='finished'&&seriesRound<seriesCount&&isLeagueSimulationComplete(room);
 const canStartState=room.status==='waiting'||nextSeriesAllowed;
 const readyBtn=$('readyBtn');
 if(readyBtn){readyBtn.classList.toggle('hidden',!canStartState||roomInspectionMode);readyBtn.textContent=readyMap[user.uid]?'HAZIR ✓':'HAZIRIM';readyBtn.classList.toggle('primary',!!readyMap[user.uid]);readyBtn.classList.toggle('secondary',!readyMap[user.uid]);readyBtn.disabled=!canStartState;}
 $('startDraftBtn').classList.toggle('hidden',!(canAdminRoomAction()||room.ownerUid===user.uid)||!canStartState||!allReady);
 $('startDraftBtn').textContent=nextSeriesAllowed?` ${seriesRound+1}. Draftı başlat`:'Draftı başlat';
 if(isSeries){$('roomStatus').textContent+=` · ${seriesCount} Serilik Oda · ${seriesRound}/${seriesCount}. Seri · Hazır: ${members.filter(uid=>readyMap[uid]).length}/${members.length}`;}else if(canStartState){$('roomStatus').textContent+=` · Hazır: ${members.filter(uid=>readyMap[uid]).length}/${members.length}`;}
 const readyStatus=$('readyStatus');if(readyStatus){readyStatus.textContent=canStartState?`Hazırlık durumu: ${members.map(uid=>`${userName(uid)} ${readyMap[uid]?'✓ Hazır':'· Bekleniyor'}`).join(' | ')}`:'';}
 const spinReady=room.status==='drafting'&&isMyTurn()&&!locked&&Date.now()>=spinCooldownUntil&&!room.pendingPick&&!room.pendingAttack;
 const adminWheelControl=$('adminWheelControl'),adminWheelSlice=$('adminWheelSlice');
 if(isAdmin()&&adminWheelSlice){
  const expectedOptionCount=WHEEL_SLICES.length+1;
  if(adminWheelSlice.options.length!==expectedOptionCount){
   const previousValue=adminWheelSlice.value;
   adminWheelSlice.innerHTML='<option value="">Rastgele çevir</option>'+WHEEL_SLICES.map(slice=>`<option value="${esc(slice)}">${esc(slice)}</option>`).join('');
   if(previousValue&&WHEEL_SLICES.includes(previousValue))adminWheelSlice.value=previousValue;
  }
 }
 if(!isAdmin()&&adminWheelSlice)adminWheelSlice.innerHTML='';
 if(adminWheelControl){adminWheelControl.classList.toggle('hidden',!(isAdmin()&&spinReady&&!roomInspectionMode));}
 const activeActionUid=locked
  ? (room.actionLock?.kind==='pick'?(room.lastPickAnnouncement?.uid||currentTurnUid()):(room.lastSpin?.uid||currentTurnUid()))
  : (spinReady?currentTurnUid():(room.pendingPick?.uid||currentTurnUid()));
 $('turnHeading').textContent=room.status==='drafting'?`${userName(activeActionUid)}-Draft Aşaması`:'Draft başlamadı';
 $('turnPill').textContent='';
 $('spinBtn').disabled=!spinReady;$('spinBtn').textContent='ÇEVİR';$('pickPanel').classList.add('hidden');
 if(!roomInspectionMode&&room.pendingPick&&room.pendingPick.uid===user.uid&&room.pendingPick.club){selectedCountry=room.pendingPick.club;if(!locked)renderPlayerOptions(selectedCountry);else $('spinResult').textContent='Çark sonucu penceresi kapanınca futbolcunu seçebilirsin.'}
 else if(room.pendingPick){$('spinResult').textContent=`${userName(room.pendingPick.uid)} çark sonucunu uyguluyor: ${room.pendingPick.slice}.`}
 else if(locked){$('spinResult').textContent='Sonuç penceresi kapanana kadar yeni hamle yapılamaz.'}
 else if(room.status==='drafting'&&isMyTurn())$('spinResult').textContent=`Sıra sende! ${stageMessage(room.picks||[],room.memberOrder||[])}. Çarkı çevir.`;
 else if(room.status==='drafting'&&starterCount(room.picks||[],user.uid)>=11)$('spinResult').textContent='İlk 11’in tamamlandı. Diğer oyuncuların da ilk 11’lerini tamamlamasını bekle.';
 else if(room.status==='waiting')$('spinResult').textContent='Oda sahibi draftı başlattığında çark aktif olacak.';else $('spinResult').textContent='';
 const phase=room.postDraftPhase||'protection',protectionDone=room.protectionDone||{},swapConfirmed=room.swapConfirmed||{},myProtectionDone=!!protectionDone[user.uid],mySwapConfirmed=!!swapConfirmed[user.uid];
 const rightsRows=(room.memberOrder||[]).map(uid=>`<div class="rights-player-row"><b>${esc(userName(uid))}</b><span><i class="rights-player-protection">♜ ${Math.max(0,Math.min(3,Number(room.protectionRights?.[uid]||0)))}</i><i class="rights-player-swap">⇄ ${Math.max(0,Math.min(3,Number(room.swapRights?.[uid]||0)))}</i></span></div>`).join('');
  $('specialActions').innerHTML=`<div class="special-rights"><div class="rights-card protection-card"><span class="rights-icon" aria-hidden="true">♜</span><span class="rights-label">KORUMA</span><strong>${rightsFor('protectionRights')}<small>/3</small></strong></div><div class="rights-card swap-card"><span class="rights-icon" aria-hidden="true">⇄</span><span class="rights-label">TAKAS</span><strong>${rightsFor('swapRights')}<small>/3</small></strong></div><div class="rights-player-list">${rightsRows||'<div class="rights-player-row">Oyuncu bulunamadı</div>'}</div></div>`;
 $('turnOrder').innerHTML=(room.memberOrder||[]).map((id,i)=>`<div class="turn-item ${id===currentTurnUid()&&room.status==='drafting'?'current':''}"><span class="turn-num">${i+1}</span><span><b>${esc(userName(id))}</b><small>${starterCount(room.picks||[],id)}/11 ilk 11</small></span><span class="turn-mark">${id===user.uid?'SEN':id===currentTurnUid()&&room.status==='drafting'?'SIRA':''}</span></div>`).join('');
 $('draftTeams').innerHTML=(room.memberOrder||[]).map(id=>{const sq=rosterFor(id);return `<div class="team-mini"><div><b>${esc(userName(id))}</b><small>${starterCount(room.picks||[],id)}/11 ilk 11</small></div><div class="progress"><i style="width:${starterCount(room.picks||[],id)/11*100}%"></i></div></div>`}).join('');
 renderSquad();renderLeague();renderPersistentSwapReport();syncPostDraftModal();
}
function renderPlayerOptions(country){const panel=$('pickPanel');if(panel)panel.classList.remove('hidden');const avail=validPickCandidates(country,room?.picks||[],user?.uid,room?.memberOrder||[]).map(normalizePlayer);$('playerSelect').innerHTML=avail.map(p=>`<option value="${p.id}">${esc(p.name)} · ${esc(p.position)}</option>`).join('');$('pickBtn').disabled=!avail.length;$('pickBtn').textContent='Oyuncuyu seç';$('pickBtn').classList.remove('hidden');$('playerPreview').innerHTML=avail.length?playerCard(avail[0]):'<p>Bu takımda boş mevkiye uygun futbolcu yok. Bu el PAS sayılacak.</p>';if(!avail.length){setTimeout(()=>advanceEmptyCountry(country),350)}$('playerSelect').onchange=()=>{$('playerPreview').innerHTML=playerCard(players.find(p=>p.id===$('playerSelect').value))}}
function playerCard(p){p=normalizePlayer(p||{});return `<div class="player-card"><div class="player-top"><div><b>${esc(p.name)}</b><small>${esc(p.club||p.country)} · ${esc(p.position)}</small></div></div></div>`}
async function advanceEmptyCountry(club){if(!room||!roomRef)return;try{await runTransaction(db,async tx=>{const s=await tx.get(roomRef);if(!s.exists())return;const d=s.data(),pending=d.pendingPick;if(d.status!=='drafting'||!pending||pending.club!==club||d.memberOrder?.[d.turnIndex%d.memberOrder.length]!==pending.uid)return;const candidates=validPickCandidates(club,d.picks||[],pending.uid,d.memberOrder||[]);if(candidates.length)return;const at=Date.now(),next=nextTurnIndex(d.memberOrder||[],d.picks||[],d.turnIndex);tx.update(roomRef,{pendingPick:null,turnIndex:next,turnStartedAt:at,lastSpin:{...(d.lastSpin||{}),slice:club,at},updatedAt:serverTimestamp()})});}catch(e){console.error('Boş kulüp sonucu ilerletilemedi:',e)}}
function scheduleTurnTimeout(){
 clearTimeout(draftTimeoutTimer);clearInterval(draftCountdownTimer);
 if(roomInspectionMode||!room||room.status!=='drafting'||!room.memberOrder?.length)return;
 if(room.pendingAttack){
  const pending=room.pendingAttack,started=Number(pending.startedAt||pending.at||Date.now());
  scheduledTurnKey=`attack:${room.id||roomId}:${pending.uid}:${started}`;
  const tick=()=>{const left=Math.max(0,20000-(Date.now()-started));$('turnPill').textContent=String(Math.ceil(left/1000));};
  tick();draftCountdownTimer=setInterval(tick,250);
  if(pending.uid===user?.uid)draftTimeoutTimer=setTimeout(()=>passAttack(true),Math.max(0,20000-(Date.now()-started))+80);
  return;
 }
 if(room.pendingPick){
  const pending=room.pendingPick,started=Number(pending.startedAt||pending.at||Date.now());
  scheduledTurnKey=`pick:${room.id||roomId}:${pending.uid}:${pending.club}:${started}`;
  const tick=()=>{const left=Math.max(0,30000-(Date.now()-started));$('turnPill').textContent=String(Math.ceil(left/1000));};
  tick();draftCountdownTimer=setInterval(tick,250);
  draftTimeoutTimer=setTimeout(()=>autoPickPending(pending.uid,pending.club,started).catch(e=>console.warn('Otomatik oyuncu seçimi:',e)),Math.max(0,30000-(Date.now()-started))+40);
  return;
 }
 const uid=currentTurnUid();if(!uid||starterCount(room.picks||[],uid)>=11)return;
 const turnKey=`spin:${room.id||roomId}:${room.turnIndex}:${uid}`;scheduledTurnKey=turnKey;
 if(!room.turnStartedAt){
  const started=Date.now();room.turnStartedAt=started;
  runTransaction(db,async tx=>{const snap=await tx.get(roomRef);if(!snap.exists())return;const d=snap.data();if(d.status==='drafting'&&d.turnIndex===room.turnIndex&&d.memberOrder[d.turnIndex%d.memberOrder.length]===uid&&!d.turnStartedAt)tx.update(roomRef,{turnStartedAt:started,updatedAt:serverTimestamp()})}).catch(e=>console.warn('Tur başlangıcı kaydedilemedi:',e));
 }
 const tick=()=>{const left=Math.max(0,25000-(Date.now()-Number(room.turnStartedAt||Date.now())));$('turnPill').textContent=String(Math.ceil(left/1000));};
 tick();draftCountdownTimer=setInterval(tick,250);
 draftTimeoutTimer=setTimeout(()=>spinFor(uid,true).catch(e=>console.warn('Otomatik çark:',e)),Math.max(0,25000-(Date.now()-Number(room.turnStartedAt||Date.now())))+40);
}
function schedulePostDraftTimeout(){
 clearTimeout(postDraftTimeoutTimer);clearInterval(postDraftCountdownTimer);
 if(roomInspectionMode||!room||room.status!=='finished')return;
 const phase=room.postDraftPhase;if(!['protection','swaps','tactics'].includes(phase))return;
 const started=Number(room.postDraftPhaseStartedAt||room.finishedAt||Date.now());
 const tick=()=>{const left=Math.max(0,60000-(Date.now()-started)),seconds=Math.ceil(left/1000),el=$('postDraftCountdown');if(el)el.textContent=String(seconds);if($('turnPill'))$('turnPill').textContent=String(seconds);};
 tick();postDraftCountdownTimer=setInterval(tick,250);
 postDraftTimeoutTimer=setTimeout(()=>expirePostDraftPhase(phase,started).catch(e=>console.warn('Aşama zaman aşımı:',e)),Math.max(0,60000-(Date.now()-started))+80);
}
async function expirePostDraftPhase(expectedPhase,startedAt){
 if(!roomRef)return;let shouldResolve=false;
 await runTransaction(db,async tx=>{
  const snap=await tx.get(roomRef);if(!snap.exists())return;const d=snap.data();
  if(d.status!=='finished'||d.postDraftPhase!==expectedPhase||Number(d.postDraftPhaseStartedAt||0)!==Number(startedAt)||Date.now()-startedAt<60000)return;
  const ids=d.memberOrder||[];
  if(expectedPhase==='protection'){
   const done={...(d.protectionDone||{})},rights={...(d.protectionRights||{})};
   ids.forEach(uid=>{if(!done[uid]){done[uid]=true;rights[uid]=0;}});
   tx.update(roomRef,{protectionDone:done,protectionRights:rights,postDraftPhase:'swaps',postDraftPhaseStartedAt:Date.now(),updatedAt:serverTimestamp()});
  }else if(expectedPhase==='swaps'){
   const confirmed={...(d.swapConfirmed||{})},rights={...(d.swapRights||{})};
   ids.forEach(uid=>{if(!confirmed[uid]){confirmed[uid]=true;rights[uid]=0;}});
   shouldResolve=true;
   tx.update(roomRef,{swapConfirmed:confirmed,swapRights:rights,postDraftPhaseStartedAt:Date.now(),updatedAt:serverTimestamp()});
  }else if(expectedPhase==='tactics'){
   const confirmed={...(d.tacticsConfirmed||{})},tactics={...(d.tactics||{})};
   const tacticChoices=['defensive','balanced','attacking'],passChoices=['longBall','shortPass','wingPlay'],pressChoices=['highPress','midBlock','deepBlock'];
   ids.forEach(uid=>{if(!confirmed[uid]){tactics[uid]={tactic:choose(tacticChoices),passFocus:choose(passChoices),pressType:choose(pressChoices)};confirmed[uid]=true;}});
   tx.update(roomRef,{tactics,tacticsConfirmed:confirmed,postDraftPhase:'complete',updatedAt:serverTimestamp()});
  }
 });
 clearInterval(postDraftCountdownTimer);
 if(shouldResolve)await resolveSwaps();
}
async function spin(){if(!user?.uid){msg('Önce giriş yapmalısın.',true);return;}if(!isMyTurn())return;const forcedSlice=isAdmin()?($('adminWheelSlice')?.value||null):null;if(forcedSlice&& !WHEEL_SLICES.includes(forcedSlice)){msg('Geçersiz çark dilimi.',true);return;}await spinFor(user.uid,false,forcedSlice);if($('adminWheelSlice'))$('adminWheelSlice').value=''}
async function spinFor(requestedUid,automatic=false,forcedSlice=null){

 if(!room||!roomRef)return;
 try{
  await runTransaction(db,async tx=>{
   const snap=await tx.get(roomRef);if(!snap.exists())throw new Error('Oda bulunamadı.');const d=snap.data();
   if(d.status!=='drafting'||!d.memberOrder?.length)throw new Error('Draft aktif değil.');
   const uid=d.memberOrder[d.turnIndex%d.memberOrder.length];
   if(uid!==requestedUid)throw new Error('Sıra değişti; güncel sırayı bekle.');
   if(!automatic&&uid!==user?.uid)throw new Error('Şu anda sıra sende değil.');
   if(d.pendingPick)throw new Error('Önce seçimini tamamla.');
   if(isActionLocked(d))throw new Error('Sonuç penceresi kapanana kadar beklemelisin.');
   if(starterCount(d.picks||[],uid)>=11)throw new Error('Bu oyuncunun ilk 11’i tamamlandı.');
   if(automatic&&Date.now()-Number(d.turnStartedAt||0)<25000)throw new Error('Otomatik çevirme süresi henüz dolmadı.');
   if(d.lastSpin?.at&&Date.now()-Number(d.lastSpin.at)<3400)throw new Error('Çarkın durmasını bekle.');
   if(forcedSlice&&(!isAdmin()||automatic||!WHEEL_SLICES.includes(forcedSlice)))throw new Error('Özel çark seçimi yalnızca admin tarafından manuel kullanılabilir.');
   const slice=forcedSlice||WHEEL_SLICES[Math.floor(Math.random()*WHEEL_SLICES.length)],at=Date.now();
   const managerName=d.members?.[uid]?.name||'Menajer';
   const spinAnnouncement={id:`spin_${at}_${uid}`,uid,managerName,result:slice,at,automatic:!!automatic};
   const picks=[...(d.picks||[])];
   const updates={lastSpin:{uid,slice,at,automatic:!!automatic},lastSpinAnnouncement:spinAnnouncement,actionLock:{id:spinAnnouncement.id,kind:'spin',startedAt:at,until:at+6300},turnStartedAt:at,updatedAt:serverTimestamp()};
   if(slice==='RAKİBE SALDIR'&&!((d.memberOrder||[]).some(id=>starterCount(picks,id)>=11))){
    updates.pendingAttack={uid,at,startedAt:at};
    tx.update(roomRef,updates);
    return;
   }else if(slice==='FUTBOLCU KAYBET'){
    const owned=picks.filter(p=>p.uid===uid);
    const lost=owned.length?owned[Math.floor(Math.random()*owned.length)]:null;
    if(lost){
     updates.picks=picks.filter(p=>p.id!==lost.id);
     spinAnnouncement.lostPlayer={name:lost.name,club:lost.club||lost.country||'Orijinal takımına geri döndü'};
    }else spinAnnouncement.lostPlayer=null;
    updates.lastSpinAnnouncement=spinAnnouncement;
   }else if(CLUBS.includes(slice)){
    const candidates=validPickCandidates(slice,picks,uid,d.memberOrder||[]);
    if(candidates.length){
     // Oyuncu listesi açılır; futbolcu seçilene kadar sıra ve kadro değişmez.
     updates.pendingPick={uid,club:slice,slice,at,startedAt:at,automatic:!!automatic};
     tx.update(roomRef,updates);
     return;
    }
    // Bu kulüpte uygun mevki yoksa bu tur PAS sayılır.
   }else if((slice==='KORUMA'||slice==='TAKAS')&&!((d.memberOrder||[]).some(id=>starterCount(picks,id)>=11))){
    const field=slice==='KORUMA'?'protectionRights':'swapRights';
    const earnedField=slice==='KORUMA'?'protectionRightsEarned':'swapRightsEarned';
    const rights={...(d[field]||{})},earned={...(d[earnedField]||{})},current=Number(earned[uid]??0);
    if(current<3){rights[uid]=Number(rights[uid]||0)+1;earned[uid]=current+1;updates[field]=rights;updates[earnedField]=earned;}
   }
   // PAS, özel sonuç veya uygun oyuncusu olmayan kulüp: sonraki oyuncuya geç.
   updates.pendingPick=null;
   updates.turnIndex=nextTurnIndex(d.memberOrder||[],updates.picks||picks,d.turnIndex);updates.turnStartedAt=Date.now();
   tx.update(roomRef,updates);
  });
 }catch(e){if(!/sıra değişti|önce seçimini tamamla|sonuç penceresi kapanana kadar|şu anda sıra sende değil|çarkın durmasını bekle/i.test(e.message||''))msg(e.message||'Çark çevrilemedi.',true);}
}
async function pickPlayer(){
 if(!room||!roomRef||!user)return;
 const club=room.pendingPick?.club;
 if(!club||room.pendingPick.uid!==user.uid||currentTurnUid()!==user.uid)return;
 if(isActionLocked())return;
 const playerId=$('playerSelect')?.value;
 if(!playerId){msg('Lütfen bir futbolcu seç.',true);return;}
 try{
  await runTransaction(db,async tx=>{
   const snap=await tx.get(roomRef);if(!snap.exists())throw new Error('Oda bulunamadı.');
   const d=snap.data(),pending=d.pendingPick;
   if(d.status!=='drafting'||!pending||pending.uid!==user.uid||pending.club!==club)throw new Error('Seçim sırası değişti; tekrar kontrol et.');
   if(isActionLocked(d))throw new Error('Çark sonucu penceresi kapanana kadar beklemelisin.');
   if(d.memberOrder?.[d.turnIndex%d.memberOrder.length]!==user.uid)throw new Error('Şu anda sıra sende değil.');
   const candidates=validPickCandidates(club,d.picks||[],user.uid,d.memberOrder||[]);
   const raw=candidates.find(p=>String(p.id)===String(playerId));
   if(!raw)throw new Error('Bu futbolcu artık seçilebilir değil. Listeyi yenile.');
   const picks=[...(d.picks||[])];
   const filled=new Set(picks.filter(x=>x.uid===user.uid).map(x=>Number(x.starterIndex)).filter(i=>Number.isInteger(i)&&i>=0&&i<11));
   const starterIndex=STARTER_POSITIONS.findIndex((pos,i)=>!filled.has(i)&&exactPos(raw)===pos.toLocaleLowerCase('tr-TR'));
   if(starterIndex<0)throw new Error('Bu futbolcu için uygun boş mevki bulunamadı.');
   const at=Date.now(),managerName=d.members?.[user.uid]?.name||'Menajer';
   const player={...normalizePlayer(raw),uid:user.uid,starter:true,starterIndex,selectedAt:at,autoSelected:false};
   picks.push(player);
   const done=(d.memberOrder||[]).every(id=>starterCount(picks,id)>=11);
   const pickAnnouncement={id:`${at}_${user.uid}_${player.id}`,uid:user.uid,managerName,club:player.club,playerName:player.name,position:player.position,at,automatic:false};
   const updates={picks,pendingPick:null,turnIndex:nextTurnIndex(d.memberOrder||[],picks,d.turnIndex),turnStartedAt:at,lastPickAnnouncement:pickAnnouncement,actionLock:{id:pickAnnouncement.id,kind:'pick',startedAt:at,until:at+3000},updatedAt:serverTimestamp()};
   if(done){updates.status='finished';updates.finishedAt=at;updates.postDraftPhase='protection';updates.postDraftPhaseStartedAt=at;updates.protectionDone={};updates.swapRequests=[];updates.swapConfirmed={};updates.swapResolved=false;}
   tx.update(roomRef,updates);
  });
 }catch(e){if(!/seçim sırası değişti|sonuç penceresi kapanana kadar|şu anda sıra sende değil/i.test(e.message||''))msg(e.message||'Oyuncu seçilemedi.',true);}
}
async function autoPickPending(uid,club,startedAt){
 if(!roomRef)return;
 try{
  await runTransaction(db,async tx=>{
   const snap=await tx.get(roomRef);if(!snap.exists())return;const d=snap.data(),pending=d.pendingPick;
   if(d.status!=='drafting'||!pending||pending.uid!==uid||pending.club!==club||Number(pending.startedAt||pending.at)!==Number(startedAt)||Date.now()-startedAt<30000)return;
   const currentPicks=[...(d.picks||[])];
   if(starterCount(currentPicks,uid)>=11){
    const done=(d.memberOrder||[]).every(id=>starterCount(currentPicks,id)>=11),at=Date.now();
    const updates={pendingPick:null,turnIndex:nextTurnIndex(d.memberOrder||[],currentPicks,d.turnIndex),turnStartedAt:at,updatedAt:serverTimestamp()};
    if(done){updates.status='finished';updates.finishedAt=at;updates.postDraftPhase='protection';updates.postDraftPhaseStartedAt=at;updates.protectionDone={};updates.swapRequests=[];updates.swapConfirmed={};updates.swapResolved=false;}
    tx.update(roomRef,updates);return;
   }
   const candidates=validPickCandidates(club,currentPicks,uid,d.memberOrder||[]);
   if(!candidates.length){tx.update(roomRef,{pendingPick:null,turnIndex:nextTurnIndex(d.memberOrder||[],d.picks||[],d.turnIndex),turnStartedAt:Date.now(),updatedAt:serverTimestamp()});return;}
   const picks=currentPicks,filled=new Set(picks.filter(x=>x.uid===uid).map(x=>Number(x.starterIndex)).filter(i=>Number.isInteger(i)&&i>=0&&i<11));
   const candidateOptions=candidates.filter(raw=>STARTER_POSITIONS.some((pos,i)=>!filled.has(i)&&exactPos(raw)===pos.toLocaleLowerCase('tr-TR')));
   const raw=choose(candidateOptions);if(!raw){tx.update(roomRef,{pendingPick:null,turnIndex:nextTurnIndex(d.memberOrder||[],picks,d.turnIndex),turnStartedAt:Date.now(),updatedAt:serverTimestamp()});return;}
   const starterIndex=STARTER_POSITIONS.findIndex((pos,i)=>!filled.has(i)&&exactPos(raw)===pos.toLocaleLowerCase('tr-TR'));
   const at=Date.now(),player={...normalizePlayer(raw),uid,starter:true,starterIndex,selectedAt:at,autoSelected:true};
   picks.push(player);
   const done=(d.memberOrder||[]).every(id=>starterCount(picks,id)>=11);
   const managerName=d.members?.[uid]?.name||'Menajer';
   const announcement={id:`auto_${at}_${uid}_${player.id}`,uid,managerName,club:player.club,playerName:player.name,position:player.position,at,automatic:true};
   const updates={picks,pendingPick:null,turnIndex:nextTurnIndex(d.memberOrder||[],picks,d.turnIndex),turnStartedAt:at,lastPickAnnouncement:announcement,actionLock:{id:announcement.id,kind:'pick',startedAt:at,until:at+1200},updatedAt:serverTimestamp()};
   if(done){updates.status='finished';updates.finishedAt=at;updates.postDraftPhase='protection';updates.postDraftPhaseStartedAt=at;updates.protectionDone={};updates.swapRequests=[];updates.swapConfirmed={};updates.swapResolved=false;}
   tx.update(roomRef,updates);
  });
 }catch(e){console.warn('Otomatik oyuncu seçimi tamamlanamadı:',e);}
}
function closePostDraftModal(){const modal=$('postDraftModal');if(modal)modal.remove();postDraftModalStage=null;}
function makePostDraftModal(stage,title,subtitle){
 let modal=$('postDraftModal');
 if(modal&&modal.dataset.stage===stage)return modal;
 if(modal)modal.remove();
 modal=document.createElement('div');modal.id='postDraftModal';modal.dataset.stage=stage;postDraftModalStage=stage;
 modal.style.cssText='position:fixed;inset:0;z-index:10000;background:rgba(2,6,23,.82);display:flex;align-items:center;justify-content:center;padding:16px;';
 modal.innerHTML=`<section style="width:min(760px,100%);max-height:92vh;overflow:auto;background:#101827;color:#f8fafc;border:1px solid #475569;border-radius:18px;padding:20px;box-shadow:0 24px 80px #0009"><div style="display:flex;justify-content:space-between;gap:12px;align-items:center"><h2 style="margin:0 0 8px">${esc(title)}</h2><strong id="postDraftCountdown" style="color:#fbbf24;white-space:nowrap">Kalan süre: 60 sn</strong></div>${subtitle?`<p style="color:#cbd5e1;margin:0 0 16px">${esc(subtitle)}</p>`:''}<div class="post-draft-modal-content"></div></section>`;
 document.body.append(modal);return modal;
}
function syncPostDraftModal(){
 if(!room||room.status!=='finished'||!user)return;
 // Zorunlu işlem pencereleri yalnızca Draft sekmesinde gösterilir.
 // Diğer sekmeler erişilebilir kalır; fikstür kilidi postDraftPhase ile korunur.
 const activePane=document.querySelector('.nav-tab.active')?.dataset.pane||'draftPane';
 if(activePane!=='draftPane'){
  if($('postDraftModal'))closePostDraftModal();
  return;
 }
 const phase=room.postDraftPhase||'protection';
 if(phase==='tactics'&&!room.tacticsConfirmed?.[user.uid]){if(!$('postDraftModal')||$('postDraftModal').dataset.stage!=='tactics')chooseTactics();}
 else if(phase==='protection'&&!room.protectionDone?.[user.uid]){if(!$('postDraftModal')||$('postDraftModal').dataset.stage!=='protection')protectPlayer();}
 else if(phase==='swaps'&&!room.swapConfirmed?.[user.uid]){if(!$('postDraftModal')||$('postDraftModal').dataset.stage!=='swaps')swapPlayer();}
 else if(phase==='complete'&&$('postDraftModal'))closePostDraftModal();
 else if($('postDraftModal'))closePostDraftModal();
}
async function protectPlayer(){
 if(!room||room.status!=='finished'||(room.postDraftPhase||'protection')!=='protection'||room.protectionDone?.[user.uid])return;
 try{
  const mine=myPicks().slice().sort((a,b)=>Number(a.starterIndex)-Number(b.starterIndex));
  const requestedRoomId=roomId,requestedUid=user.uid;
  const protectionRound=Number(room.seriesRound||1);
   const secretId=Number(room.seriesCount||({'series3':3,'series5':5,'series7':7}[room.roomType]||0))>0?`${requestedRoomId}_${requestedUid}_${protectionRound}`:`${requestedRoomId}_${requestedUid}`;
   const secretRef=doc(db,'roomSecrets',secretId),snap=await getDoc(secretRef);
  // Firestore yanıtı beklenirken kullanıcı başka sekmeye geçmiş olabilir.
  // Eski async istek, modalı sonradan yeniden ekranın üzerine koymamalı.
  if(!room||roomId!==requestedRoomId||user?.uid!==requestedUid||room.status!=='finished'||(room.postDraftPhase||'protection')!=='protection'||room.protectionDone?.[requestedUid]||document.querySelector('.nav-tab.active')?.dataset.pane!=='draftPane')return;
  const prior=[...new Set(snap.exists()?snap.data().protectedIds||[]:[])].filter(id=>mine.some(p=>p.id===id));
  const available=Math.max(0,Math.min(3,rightsFor('protectionRights'))-prior.length);
  const modal=makePostDraftModal('protection','Korunacak futbolcularını seç','');
  const content=modal.querySelector('.post-draft-modal-content');
  let selected=new Set(prior);
  content.innerHTML=`<p style="color:#cbd5e1;font-weight:800;margin:0 0 14px">Koruma Hakkı: ${rightsFor('protectionRights')}</p><div style="display:grid;gap:8px">${mine.map((p,i)=>{const locked=prior.includes(p.id);return `<button type="button" data-protect-id="${esc(p.id)}" style="display:flex;gap:12px;align-items:center;text-align:left;padding:12px;border-radius:12px;border:1px solid ${locked?'#22c55e':'#475569'};background:${locked?'#14532d':'#1e293b'};color:#fff"><span style="font-weight:800;color:#93c5fd">${String(i+1).padStart(2,'0')}</span><span style="flex:1"><b>${esc(p.name)}</b><small style="display:block;color:#cbd5e1">${esc(p.position)} · ${esc(p.club||'')}</small></span><span class="protect-mark">${locked?'✓ KORUNDU':''}</span></button>`}).join('')}</div><p id="protectCount" style="color:#cbd5e1;margin:12px 0">Seçilen: ${prior.length}/${Math.min(3,rightsFor('protectionRights'))}</p><button type="button" id="confirmProtectionModal" class="btn primary" style="width:100%;padding:14px;font-weight:800">Onayla</button>`;
  const refresh=()=>{content.querySelectorAll('[data-protect-id]').forEach(b=>{const id=b.dataset.protectId,on=selected.has(id),locked=prior.includes(id);b.style.borderColor=on?'#22c55e':'#475569';b.style.background=on?'#14532d':'#1e293b';b.querySelector('.protect-mark').textContent=on?'✓ KORUNDU':'';b.disabled=locked});const count=selected.size-prior.length;content.querySelector('#protectCount').textContent=`Seçilen yeni futbolcu: ${count}/${available}`};
  content.querySelectorAll('[data-protect-id]').forEach(b=>b.onclick=()=>{const id=b.dataset.protectId;if(selected.has(id)){if(!prior.includes(id))selected.delete(id)}else if(selected.size-prior.length<available)selected.add(id);else{msg(`En fazla ${available} yeni futbolcu seçebilirsin.`,true);return}refresh()});
  content.querySelector('#confirmProtectionModal').onclick=()=>finishProtectionSelection([...selected].filter(id=>!prior.includes(id)));
  refresh();
 }catch(e){msg('Koruma penceresi açılamadı: '+e.message,true)}
}
async function finishProtectionSelection(selectedOverride=null){
 try{
  const modal=$('postDraftModal');const selected=selectedOverride||[];
  const protectionRound=Number(room.seriesRound||1);
   const secretId=Number(room.seriesCount||({'series3':3,'series5':5,'series7':7}[room.roomType]||0))>0?`${roomId}_${user.uid}_${protectionRound}`:`${roomId}_${user.uid}`;
   const secretRef=doc(db,'roomSecrets',secretId),latest=await getDoc(secretRef);
  const mine=myPicks(),myIds=new Set(mine.map(p=>p.id));const prior=[...new Set(latest.exists()?latest.data().protectedIds||[]:[])].filter(id=>myIds.has(id));
  const chosen=[...new Set(selected)].filter(id=>myIds.has(id)&&!prior.includes(id));
  const available=Math.max(0,Math.min(3,rightsFor('protectionRights'))-prior.length);
  if(chosen.length>available)throw new Error('Koruma hakkından fazla futbolcu seçildi.');
  if(chosen.length||prior.length)await setDoc(secretRef,{roomId,uid:user.uid,...(Number(room.seriesCount||({'series3':3,'series5':5,'series7':7}[room.roomType]||0))>0?{seriesRound:protectionRound}:{}),protectedIds:[...prior,...chosen],updatedAt:Date.now()},{merge:true});
  let all=false;
  await runTransaction(db,async tx=>{const snap=await tx.get(roomRef);if(!snap.exists())throw new Error('Oda bulunamadı.');const d=snap.data();if(d.status!=='finished'||(d.postDraftPhase||'protection')!=='protection')throw new Error('Koruma aşaması açık değil.');if(d.protectionDone?.[user.uid])throw new Error('Koruma seçimini zaten tamamladın.');const done={...(d.protectionDone||{}),[user.uid]:true},rights={...(d.protectionRights||{})};if(prior.length+chosen.length===0)rights[user.uid]=0;all=(d.memberOrder||[]).every(id=>done[id]);tx.update(roomRef,{protectionDone:done,protectionRights:rights,postDraftPhase:all?'swaps':'protection',postDraftPhaseStartedAt:all?Date.now():Number(d.postDraftPhaseStartedAt||Date.now()),updatedAt:serverTimestamp()})});
  closePostDraftModal();msg(`Koruma onaylandı. ${prior.length+chosen.length} futbolcu korumalı.`+(all?' Takas aşaması açılıyor.':' Diğer oyuncular bekleniyor.'));
 }catch(e){
  console.error('Koruma onayı kaydedilemedi:',e);
  const detail = e?.code === 'permission-denied'
    ? 'Firebase izin vermedi. Firestore kurallarını güncellediğinden emin ol.'
    : (e.message||'Bilinmeyen kayıt hatası.');
  msg('Koruma onayı kaydedilemedi: '+detail,true);
 }
}
async function swapPlayer(){
 if(!room||room.status!=='finished'||room.postDraftPhase!=='swaps'||room.swapConfirmed?.[user.uid])return;
 const modal=makePostDraftModal('swaps','Takaslarını seç','');
 const content=modal.querySelector('.post-draft-modal-content');
 const mine=myPicks().slice().sort((a,b)=>Number(a.starterIndex)-Number(b.starterIndex));
 const available=Math.max(0,Math.min(3,rightsFor('swapRights')));
 let requests=[];
 const allPicks=room.picks||[];
 const roster=(uid)=>allPicks.filter(p=>p.uid===uid).sort((a,b)=>Number(a.starterIndex)-Number(b.starterIndex));
 const render=()=>{
  const selectedTargets=new Set(requests.map(r=>r.targetId)),selectedOwn=new Set(requests.map(r=>r.ownId));
  const opponentSections=(room.memberOrder||[]).filter(uid=>uid!==user.uid).map(uid=>{const team=roster(uid);return `<section style="border:1px solid #334155;border-radius:12px;padding:12px;margin-bottom:12px"><h3 style="margin:0 0 8px">${esc(userName(uid))}</h3><div style="display:grid;gap:8px">${team.map(p=>{const used=selectedTargets.has(p.id),flexible=['Stoper','Merkez orta saha'].includes(p.position),eligibleOwn=mine.filter(x=>x.position===p.position&&(flexible||Number(x.starterIndex)===Number(p.starterIndex))&&!selectedOwn.has(x.id));return `<div style="padding:9px;border:1px solid ${used?'#22c55e':'#475569'};border-radius:9px;background:${used?'#14532d':'#1e293b'};opacity:${used||!eligibleOwn.length||requests.length>=available?'.55':'1'}"><b>${esc(p.name)}</b><small style="display:block;color:#cbd5e1">Rakip · ${String(Number(p.starterIndex)+1).padStart(2,'0')} · ${esc(p.position)} · ${esc(p.club||'')}</small><div style="display:flex;gap:7px;margin-top:7px"><select data-own-for="${esc(p.id)}" ${used||!eligibleOwn.length||requests.length>=available?'disabled':''} style="flex:1;min-width:0;padding:8px;border-radius:7px"><option value="">Kendi ${esc(p.position)} oyuncunu seç</option>${eligibleOwn.map(x=>`<option value="${esc(x.id)}">${esc(x.name)} · ${String(Number(x.starterIndex)+1).padStart(2,'0')}</option>`).join('')}</select><button type="button" data-target-id="${esc(p.id)}" ${used||!eligibleOwn.length||requests.length>=available?'disabled':''}>${used?'SEÇİLDİ':'Takas et'}</button></div></div>`}).join('')}</div></section>`}).join('');
  const summary=requests.length?`<div style="border:1px solid #334155;border-radius:12px;padding:12px;margin:12px 0"><h3 style="margin:0 0 8px">Oluşturulan takaslar (${requests.length}/${available})</h3>${requests.map((r,i)=>`<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid #334155"><span>${i+1}. ${esc(r.targetName)} (${String(Number(r.starterIndex)+1).padStart(2,'0')} ${esc(r.position)}) ⇄ <b>${esc(r.ownName)}</b></span><button type="button" data-remove-swap="${i}" class="btn secondary" style="padding:5px 9px">Kaldır</button></div>`).join('')}</div>`:'';
  content.innerHTML=`<p style="color:#cbd5e1;font-weight:800;margin:0 0 14px">Takas Hakkı: ${available}</p>${opponentSections||'<p>Rakip kadro bulunamadı.</p>'}${summary}<button type="button" id="confirmSwapModal" class="btn primary" style="width:100%;padding:14px;font-weight:800">Onayla</button>`;
  content.querySelectorAll('[data-target-id]').forEach(b=>b.onclick=()=>{const target=allPicks.find(p=>p.id===b.dataset.targetId),ownId=content.querySelector(`[data-own-for="${b.dataset.targetId}"]`)?.value,own=mine.find(p=>p.id===ownId);if(!target||!own||requests.length>=available)return;requests.push({id:`${user.uid}_${Date.now()}_${Math.random().toString(36).slice(2,7)}`,fromUid:user.uid,ownId:own.id,ownName:own.name,targetId:target.id,targetName:target.name,targetUid:target.uid,position:target.position,starterIndex:Number(target.starterIndex),createdAt:Date.now()});render()});
  content.querySelectorAll('[data-remove-swap]').forEach(b=>b.onclick=()=>{requests.splice(Number(b.dataset.removeSwap),1);render()});
  content.querySelector('#confirmSwapModal').onclick=()=>confirmMySwaps(requests);
 };
 render();
}
async function confirmMySwaps(requestsOverride=[]){
 try{
  let all=false;
  await runTransaction(db,async tx=>{const snap=await tx.get(roomRef),d=snap.data();if(d.status!=='finished'||d.postDraftPhase!=='swaps')throw new Error('Takas aşaması açık değil.');if(d.swapConfirmed?.[user.uid])throw new Error('Takaslarını zaten onayladın.');const rights=Math.max(0,Math.min(3,Number(d.swapRights?.[user.uid]||0)));if(requestsOverride.length>rights)throw new Error('Takas hakkından fazla seçim yaptın.');const picks=d.picks||[];const accepted=requestsOverride.map(r=>{const own=picks.find(p=>p.id===r.ownId),target=picks.find(p=>p.id===r.targetId);if(!own||!target||own.uid!==user.uid||target.uid===user.uid||own.position!==target.position||(!['Stoper','Merkez orta saha'].includes(own.position)&&Number(own.starterIndex)!==Number(target.starterIndex)))throw new Error('Takas eşleşmesi geçersiz. Aynı kutu numarası ve mevki seçilmelidir.');return {...r,fromUid:user.uid,ownName:own.name,targetName:target.name,targetUid:target.uid,position:target.position}});const rightsMap={...(d.swapRights||{})};if(accepted.length===0)rightsMap[user.uid]=0;const existing=(d.swapRequests||[]).filter(r=>r.fromUid!==user.uid);const confirmed={...(d.swapConfirmed||{}),[user.uid]:true};all=(d.memberOrder||[]).every(id=>confirmed[id]);tx.update(roomRef,{swapRequests:[...existing,...accepted],swapConfirmed:confirmed,swapRights:rightsMap,updatedAt:serverTimestamp()})});
  closePostDraftModal();msg(all?'Herkes takaslarını onayladı. Sonuçlar hesaplanıyor.':'Takasların onaylandı; diğer oyuncular bekleniyor.');if(all)await resolveSwaps();
 }catch(e){msg(e.message||'Takaslar onaylanamadı.',true)}
}
async function resolveSwaps(){
 const q=query(collection(db,'roomSecrets'),where('roomId','==',roomId)),allSecrets=await getDocs(q);
 // 7 serilik odalarda yalnızca o anki draftın koruma kayıtları takasları etkiler.
 // Önceki draftların roomSecrets belgeleri odada kalabilir; bunlar bu draftta kullanılmamalıdır.
 const isSeriesRoom=Number(room?.seriesCount||({'series3':3,'series5':5,'series7':7}[room?.roomType]||0))>0;
 const currentProtectionRound=Number(room?.seriesRound||1);
 const activeSecrets=allSecrets.docs.filter(d=>!isSeriesRoom||Number(d.data().seriesRound||0)===currentProtectionRound);
 const protectedIds=new Set(activeSecrets.flatMap(d=>d.data().protectedIds||[]));
 const protectedByUid={};for(const d of activeSecrets){const uid=d.data().uid||d.id.slice(String(roomId).length+1);protectedByUid[uid]=d.data().protectedIds||[]}
 await runTransaction(db,async tx=>{
  const snap=await tx.get(roomRef),d=snap.data();if(d.postDraftPhase!=='swaps'||d.swapResolved)return;if(!(d.memberOrder||[]).every(id=>d.swapConfirmed?.[id]))throw new Error('Tüm oyuncular henüz onaylamadı.');
  const requests=d.swapRequests||[],uses={};for(const r of requests){uses[r.ownId]=(uses[r.ownId]||0)+1;uses[r.targetId]=(uses[r.targetId]||0)+1}
  const picks=[...(d.picks||[])],rights={...(d.swapRights||{})};for(const uid of d.memberOrder){const n=requests.filter(r=>r.fromUid===uid).length;rights[uid]=Math.max(0,Number(rights[uid]||0)-n)}
  const conflicted=new Set(Object.entries(uses).filter(([,n])=>n>1).map(([id])=>id));const byId=new Map(picks.map(p=>[p.id,p]));
  const outcomes=requests.map(r=>{let reason='';if(conflicted.has(r.ownId)||conflicted.has(r.targetId))reason='Oyuncu birden fazla takas talebinde kullanıldı';else if(protectedIds.has(r.targetId))reason='Rakip futbolcu korumalı';else if(!byId.has(r.ownId)||!byId.has(r.targetId))reason='Futbolcu bulunamadı';else if(byId.get(r.ownId).uid!==r.fromUid||byId.get(r.targetId).uid!==r.targetUid)reason='Takım sahipliği değişti';else if(byId.get(r.ownId).position!==byId.get(r.targetId).position||(!['Stoper','Merkez orta saha'].includes(byId.get(r.ownId).position)&&Number(byId.get(r.ownId).starterIndex)!==Number(byId.get(r.targetId).starterIndex)))reason='Kutu numaraları veya mevkiler eşleşmiyor';return {...r,ownName:byId.get(r.ownId)?.name||r.ownName||'Bilinmeyen',targetName:byId.get(r.targetId)?.name||r.targetName||'Bilinmeyen',fromName:d.members?.[r.fromUid]?.name||'Menajer',targetOwnerName:d.members?.[r.targetUid]?.name||'Menajer',status:reason?'failed':'success',reason}});
  const usedPlayers=new Set(),actual=[];for(const r of outcomes){if(r.status!=='success')continue;if(usedPlayers.has(r.ownId)||usedPlayers.has(r.targetId)){r.status='failed';r.reason='Başka bir takasla çakıştı';continue}usedPlayers.add(r.ownId);usedPlayers.add(r.targetId);actual.push(r)}
  for(const r of actual){const a=picks.findIndex(p=>p.id===r.ownId),b=picks.findIndex(p=>p.id===r.targetId);const oldA=picks[a],oldB=picks[b];picks[a]={...oldA,uid:oldB.uid,starterIndex:oldB.starterIndex,starter:oldB.starter};picks[b]={...oldB,uid:oldA.uid,starterIndex:oldA.starterIndex,starter:oldA.starter}}
  const protectedSummary=[];for(const uid of d.memberOrder||[]){const ids=protectedByUid[uid]||[];protectedSummary.push({uid,name:d.members?.[uid]?.name||'Menajer',players:ids.map(id=>byId.get(id)?.name).filter(Boolean)})}
  tx.update(roomRef,{picks,swapRights:rights,postDraftPhase:'tactics',postDraftPhaseStartedAt:Date.now(),tacticsConfirmed:{},tactics:{...(d.tactics||{})},swapResolved:true,swapResults:{requested:requests.length,completed:actual.length,cancelled:outcomes.filter(r=>r.status!=='success').length,completedIds:actual.map(r=>r.id),outcomes,protectedSummary,completedAt:Date.now()},updatedAt:serverTimestamp()});
 });
}
function renderPersistentSwapReport(){
 const host=$('persistentSwapReport');if(!host)return;
 const result=room?.swapResults;
 if(!result){host.innerHTML='<div class="empty-state">Koruma ve takas raporu henüz oluşturulmadı. Draft tamamlanıp takas aşaması sonuçlandığında rapor burada kalıcı olarak görünecek.</div>';return;}
 const protectedHtml=(result.protectedSummary||[]).map(x=>`<div class="fixture"><b>${esc(x.name||'Menajer')}</b><p class="muted" style="margin:6px 0 0">${x.players?.length?x.players.map(esc).join(', '):'Korunan futbolcu yok'}</p></div>`).join('');
 const outcomes=(result.outcomes||[]).map((r,i)=>`<div class="fixture" style="padding:10px;border-radius:10px;margin:7px 0;background:${r.status==='success'?'#14532d':'#7f1d1d'};border:1px solid ${r.status==='success'?'#22c55e':'#ef4444'};color:#fff"><div class="fixture-meta" style="color:#fff">${r.status==='success'?'✓ BAŞARILI':'✕ BAŞARISIZ'} · TAKAS ${i+1}</div><div><b>${esc(r.targetName||'Bilinmeyen')}</b> (${esc(r.position||'')}) ⇄ <b>${esc(r.ownName||'Bilinmeyen')}</b></div><p style="color:#e2e8f0;margin:6px 0 0">${esc(r.fromName||'Menajer')} ↔ ${esc(r.targetOwnerName||'Menajer')}${r.reason?' · '+esc(r.reason):''}</p></div>`).join('');
 host.innerHTML=`<div class="stats-grid"><div class="stat" style="background:#4b5563;border-color:#9ca3af"><small>TALEP</small><b>${Number(result.requested||0)}</b></div><div class="stat" style="background:#14532d;border-color:#22c55e"><small>BAŞARILI</small><b>${Number(result.completed||0)}</b></div><div class="stat" style="background:#7f1d1d;border-color:#ef4444"><small>BAŞARISIZ</small><b>${Number(result.cancelled||0)}</b></div></div><h3>Korunan futbolcular</h3><div class="fixtures">${protectedHtml||'<div class="empty-state">Koruma kaydı bulunamadı.</div>'}</div><h3 style="margin-top:20px">Takas sonuçları</h3><div class="fixtures">${outcomes||'<div class="empty-state">Herhangi bir takas talebi oluşturulmadı.</div>'}</div>`;
}
async function chooseTactics(){
 if(!room||room.status!=='finished'||room.postDraftPhase!=='tactics'||room.tacticsConfirmed?.[user.uid])return;
 const current=room.tactics?.[user.uid]||{};
 const modal=makePostDraftModal('tactics','Taktik, pas odağı ve pres türü','');
 const content=modal.querySelector('.post-draft-modal-content');
 content.innerHTML=`<label style="display:block;margin:12px 0 6px;font-weight:700">Taktik</label><select id="teamTactic" class="input" style="width:100%;padding:12px;border-radius:8px;background:#1e293b;color:#fff"><option value="defensive">Savunma</option><option value="balanced">Dengeli</option><option value="attacking">Hücum</option></select><label style="display:block;margin:16px 0 6px;font-weight:700">Pas odağı</label><select id="teamPassFocus" style="width:100%;padding:12px;border-radius:8px;background:#1e293b;color:#fff"><option value="shortPass">Kısa pas</option><option value="wingPlay">Kanat oyunu</option><option value="longBall">Uzun Top</option></select><label style="display:block;margin:16px 0 6px;font-weight:700">Pres türü</label><select id="teamPressType" style="width:100%;padding:12px;border-radius:8px;background:#1e293b;color:#fff"><option value="highPress">Önde Pres</option><option value="midBlock">Orta Alanda Karşıla</option><option value="deepBlock">Geride Karşıla</option></select><button id="confirmTactics" class="btn primary" style="width:100%">Seçimlerimi onayla</button><p id="tacticsWaiting" style="color:#cbd5e1;text-align:center;margin-top:10px"></p>`
 content.querySelector('#teamTactic').value=current.tactic||'balanced';content.querySelector('#teamPassFocus').value=current.passFocus||'shortPass';content.querySelector('#teamPressType').value=current.pressType||'midBlock';
 content.querySelector('#confirmTactics').onclick=async()=>{const tactic=content.querySelector('#teamTactic').value,passFocus=content.querySelector('#teamPassFocus').value,pressType=content.querySelector('#teamPressType').value;const btn=content.querySelector('#confirmTactics');btn.disabled=true;btn.textContent='Kaydediliyor…';try{let all=false;await runTransaction(db,async tx=>{const snap=await tx.get(roomRef),d=snap.data();if(d.postDraftPhase!=='tactics')throw new Error('Taktik seçimi aşaması açık değil.');if(d.tacticsConfirmed?.[user.uid])throw new Error('Seçimlerini zaten onayladın.');const tactics={...(d.tactics||{}),[user.uid]:{tactic,passFocus,pressType}},confirmed={...(d.tacticsConfirmed||{}),[user.uid]:true};all=(d.memberOrder||[]).every(id=>confirmed[id]);tx.update(roomRef,{tactics,tacticsConfirmed:confirmed,postDraftPhase:all?'complete':'tactics',postDraftPhaseStartedAt:all?Number(d.postDraftPhaseStartedAt||Date.now()):Number(d.postDraftPhaseStartedAt||Date.now()),updatedAt:serverTimestamp()})});closePostDraftModal();msg(all?'Tüm takımlar taktiklerini onayladı. Lig aşamasına geçebilirsiniz.':'Taktiklerin kaydedildi. Diğer oyuncuların onayı bekleniyor.');}catch(e){btn.disabled=false;btn.textContent='Seçimlerimi onayla';msg(e.message||'Taktikler kaydedilemedi.',true)}};
}
function showSwapReport(currentRoom){
 const result=currentRoom?.swapResults;if(!result)return;const reportId=`${currentRoom.id||roomId}_${result.completedAt||'done'}`;if(lastSwapReportShown===reportId)return;lastSwapReportShown=reportId;closePostDraftModal();
 const modal=makePostDraftModal('results','Koruma ve takas sonuçları','Bu özet 10 saniye içinde kapanacak.');const content=modal.querySelector('.post-draft-modal-content');
 const protectedHtml=(result.protectedSummary||[]).map(x=>`<div style="padding:8px 0;border-bottom:1px solid #334155"><b>${esc(x.name)}</b><small style="display:block;color:#cbd5e1">${x.players.length?x.players.map(esc).join(', '):'Korunan futbolcu yok'}</small></div>`).join('');
 const outcomes=(result.outcomes||[]).map((r,i)=>`<div style="padding:10px;border-radius:10px;margin:7px 0;background:${r.status==='success'?'#14532d':'#7f1d1d'}"><b>${r.status==='success'?'✓ Başarılı':'✕ Başarısız'} · ${i+1}</b><div>${esc(r.targetName||'Bilinmeyen')} (${esc(r.position||'')}) ⇄ ${esc(r.ownName||'Bilinmeyen')}</div><small>${esc(r.fromName||'Menajer')} ↔ ${esc(r.targetOwnerName||'Menajer')}${r.reason?' · '+esc(r.reason):''}</small></div>`).join('');
 content.innerHTML=`<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:14px"><div style="padding:10px;background:#4b5563;border-radius:10px"><small>Talep</small><h3>${Number(result.requested||0)}</h3></div><div style="padding:10px;background:#14532d;border-radius:10px"><small>Başarılı</small><h3>${Number(result.completed||0)}</h3></div><div style="padding:10px;background:#7f1d1d;border-radius:10px"><small>Başarısız</small><h3>${Number(result.cancelled||0)}</h3></div></div><h3>Korunan futbolcular</h3>${protectedHtml||'<p>Koruma kaydı bulunamadı.</p>'}<h3 style="margin-top:16px">Takas sonuçları</h3>${outcomes||'<p>Herhangi bir takas talebi oluşturulmadı.</p>'}<p id="reportCountdown" style="color:#cbd5e1;text-align:center;margin-top:14px">10 saniye içinde kapanacak…</p><button id="closeSwapReport" class="btn primary" style="width:100%">Kapat</button>`;
 let remaining=10;const counter=content.querySelector('#reportCountdown');const interval=setInterval(()=>{remaining--;if(counter)counter.textContent=remaining>0?`${remaining} saniye içinde kapanacak…`:'Kapanıyor…';if(remaining<=0){clearInterval(interval);if($('postDraftModal')===modal)closePostDraftModal()}},1000);content.querySelector('#closeSwapReport').onclick=()=>{clearInterval(interval);closePostDraftModal()};
}
async function toggleReady(){
 if(!roomRef||!room||roomInspectionMode)return;
 const eligible=room.status==='waiting'||(Number(room.seriesCount||({'series3':3,'series5':5,'series7':7}[room.roomType]||0))>0&&room.status==='finished'&&Number(room.seriesRound||1)<Number(room.seriesCount||({'series3':3,'series5':5,'series7':7}[room.roomType]||0))&&isLeagueSimulationComplete(room));
 if(!eligible){msg('Bu aşamada hazır durumu değiştirilemez.',true);return;}
 try{await runTransaction(db,async tx=>{const snap=await tx.get(roomRef);if(!snap.exists())throw new Error('Oda bulunamadı.');const d=snap.data(),members=d.memberOrder||[];const allowed=d.status==='waiting'||(Number(d.seriesCount||({'series3':3,'series5':5,'series7':7}[d.roomType]||0))>0&&d.status==='finished'&&Number(d.seriesRound||1)<Number(d.seriesCount||({'series3':3,'series5':5,'series7':7}[d.roomType]||0))&&(d.league?.fixtures||[]).length>0&&(d.league?.fixtures||[]).every(m=>!!d.league?.results?.[m.id]));if(!allowed)throw new Error('Hazırlık aşaması kapalı.');if(!members.includes(user.uid))throw new Error('Bu odanın oyuncusu değilsin.');const ready={...(d.readyPlayers||{})};if(ready[user.uid])delete ready[user.uid];else ready[user.uid]=true;tx.update(roomRef,{readyPlayers:ready,updatedAt:serverTimestamp()});});}catch(e){msg(e.message||'Hazır durumu kaydedilemedi.',true)}
}
async function startDraft(){try{await runTransaction(db,async tx=>{const s=await tx.get(roomRef),d=s.data();if(!(canAdminRoomAction()||d.ownerUid===user.uid))throw new Error('Yalnızca oda sahibi veya admin başlatabilir.');if((d.memberOrder||[]).length<2)throw new Error('En az iki oyuncu gerekli.');const members=d.memberOrder||[],ready=d.readyPlayers||{};if(!members.every(uid=>!!ready[uid]))throw new Error('Draft başlamadan önce tüm oyuncular HAZIRIM demeli.');const isNextSeries=Number(d.seriesCount||({'series3':3,'series5':5,'series7':7}[d.roomType]||0))>0&&d.status==='finished'&&Number(d.seriesRound||1)<Number(d.seriesCount||({'series3':3,'series5':5,'series7':7}[d.roomType]||0));if(d.status!=='waiting'&&!isNextSeries)throw new Error('Oyun bu aşamada başlatılamaz.');if(isNextSeries){const fs=d.league?.fixtures||[],rs=d.league?.results||{};if(!fs.length||!fs.every(m=>!!rs[m.id]))throw new Error('Önce mevcut serinin tüm maçları tamamlanmalı.');}const shuffled=[...members];for(let i=shuffled.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];}const protectionRights={},protectionRightsEarned={},swapRights={},swapRightsEarned={};for(const uid of shuffled){protectionRights[uid]=0;protectionRightsEarned[uid]=0;swapRights[uid]=0;swapRightsEarned[uid]=0;}const archive=Number(d.seriesCount||({'series3':3,'series5':5,'series7':7}[d.roomType]||0))>0&&d.status==='finished'?[...(d.seriesHistory||[]),{round:Number(d.seriesRound||1),memberOrder:[...members],members:d.members||{},picks:d.picks||[],tactics:d.tactics||{},league:d.league||{},standings:calculateStandingsSnapshot(d.memberOrder||[],d.league||{},d.members||{})}]:[...(d.seriesHistory||[])];
 const nextRound=isNextSeries?Number(d.seriesRound||1)+1:Number(d.seriesRound||1);
 tx.update(roomRef,{status:'drafting',memberOrder:shuffled,turnIndex:0,turnStartedAt:Date.now(),picks:[],pendingPick:null,draftStage:'starter',protectionRights,protectionRightsEarned,swapRights,swapRightsEarned,lastPickAnnouncement:null,readyPlayers:{},...(isNextSeries?{seriesHistory:archive,seriesRound:nextRound,league:{name:d.name||'Çark Futbol Ligi',fixtures:[],results:{}},tactics:{},postDraftPhase:'protection',protectionDone:{},swapRequests:[],swapConfirmed:{},swapResolved:false,tacticsConfirmed:{}}:{}),updatedAt:serverTimestamp()})});msg('Draft başladı! Herkes 0 koruma ve 0 takas hakkıyla başladı. Her hak türünün üst sınırı 3.')}catch(e){msg(e.message,true)}}
function renderSquad(){
 const allPicks=room?.picks||[],squad=myPicks(),formation=$('formation');
 formation.value='4-2-3-1';formation.disabled=true;
 const myCount=starterCount(allPicks,user?.uid);$('squadCount').textContent=`${myCount}/11 · %${Math.round(myCount/11*100)}`;$('startingSquad').innerHTML='';
 $('benchSquad').innerHTML='';$('benchSquad').closest('div')?.classList.add('hidden');
 const slots=formationSlots();
 for(let i=0;i<11;i++){const p=squad.find(x=>Number(x.starterIndex)===i);const div=document.createElement('div');div.className='squad-slot';div.innerHTML=`<span class="slot-num">${String(i+1).padStart(2,'0')}</span><span class="slot-pos">${slots[i]}</span><span class="slot-player">${p?`${esc(p.name)} <small>${esc(p.club)}</small>`:'Henüz seçilmedi'}</span>`;$('startingSquad').append(div)}
 const members=room?.memberOrder||[];const completed=members.filter(uid=>starterCount(allPicks,uid)>=11).length;
 const progressLabel=$('allSquadsProgress');if(progressLabel)progressLabel.textContent=`${completed}/${members.length} kadro tamamlandı`;
 const list=$('opponentSquads');if(!list)return;
 const others=members.filter(uid=>uid!==user?.uid);
 if(!others.length){list.innerHTML='<div class="empty-state">Henüz rakip oyuncu yok.</div>';return}
 list.innerHTML=others.map(uid=>{const count=starterCount(allPicks,uid),pct=Math.round(count/11*100),team=allPicks.filter(p=>p.uid===uid).sort((a,b)=>Number(a.starterIndex)-Number(b.starterIndex));const rosterRows=slots.map((pos,i)=>{const player=team.find(p=>Number(p.starterIndex)===i);return `<div class="opponent-player ${player?'filled':''}"><span class="opponent-pos">${esc(pos)}</span><span class="opponent-name">${player?esc(player.name):'Henüz seçilmedi'}</span>${player?`<small>${esc(player.club||'')}</small>`:''}</div>`}).join('');return `<section class="opponent-team-card"><div class="opponent-team-head"><div><b>${esc(userName(uid))}</b><small>${count}/11 oyuncu · %${pct} dolu</small></div><strong>${count}/11</strong></div><div class="progress opponent-progress"><i style="width:${pct}%"></i></div><div class="opponent-roster">${rosterRows}</div></section>`}).join('');
}

function statValue(value, suffix=''){
  if(value===null||value===undefined||value===''||value==='—'||!Number.isFinite(Number(value)))return '—';
  const n=Number(value);
  return `${suffix==='%'?Math.round(n):Number(n.toFixed(2))}${suffix}`;
}
function firstStat(obj, keys){
  for(const key of keys){const value=obj?.[key];if(value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value)))return Number(value)}
  return null;
}
function possessionPair(r){
  let h=firstStat(r,['homePossession','homePossessionPct','homePossessionPercent','possessionHome','homePossessionPercentage']);
  let a=firstStat(r,['awayPossession','awayPossessionPct','awayPossessionPercent','possessionAway','awayPossessionPercentage']);
  if(h===null&&a!==null)h=100-a;if(a===null&&h!==null)a=100-h;
  if(h===null&&a===null)return ['—','—'];
  if(h===null)h=100-a;if(a===null)a=100-h;
  h=Math.max(0,Math.min(100,h));a=Math.max(0,Math.min(100,a));
  const total=h+a;if(total>0&&Math.abs(total-100)>0.5){h=Math.round(h/total*100);a=100-h}else{h=Math.round(h);a=Math.round(a)}
  return [h,a];
}
function passAccuracyPair(r){
  let h=firstStat(r,['homePassAccuracy','homePassAccuracyPct','homePassAccuracyPercent','homePassCompletion','passAccuracyHome']);
  let a=firstStat(r,['awayPassAccuracy','awayPassAccuracyPct','awayPassAccuracyPercent','awayPassCompletion','passAccuracyAway']);
  if(h===null)h=firstStat(r,['homePassesCompleted','homePassesAccurate']);
  if(a===null)a=firstStat(r,['awayPassesCompleted','awayPassesAccurate']);
  if(h===null&&a===null)return ['—','—'];
  if(h===null)h=100-a;if(a===null)a=100-h;
  return [Math.max(0,Math.min(100,Math.round(h))),Math.max(0,Math.min(100,Math.round(a)))];
}
let dismissedMatchReportId=null;
let lastSwapReportShown=null;
let postDraftModalStage=null;
function renderMatchReport(live,league,target){
 const box=target||$('matchReport');if(!box)return;
 if(!live||live.status!=='finished'){box.classList.add('hidden');return}
 const r=live.stats||(live.fixtureId?(league?.results||{})[live.fixtureId]:null);
 if(!r){box.innerHTML='<div class="empty-state">Maç özeti bulunamadı.</div>';return}
 const goals=(r.events||[]).filter(e=>e.type==='goal').sort((a,b)=>a.minute-b.minute);
 box.innerHTML=goals.map(e=>`<div class="arena-event"><b>${e.minute}'</b><span>${esc(e.playerName||'Bilinmeyen oyuncu')} <small class="goal-scorer-owner">(${esc(userName(e.team)||'Takım sahibi')})</small></span></div>`).join('');
 box.classList.remove('hidden');box.classList.add('match-report-inline');
}
function renderLeague(){if(!room)return;const league=room.league||{},fixtures=league.fixtures||[],results=league.results||{};const played=fixtures.filter(m=>results[m.id]).length;$('createFixturesBtn').disabled=!(canAdminRoomAction()||room.ownerUid===user.uid)||room.status!=='finished'||room.postDraftPhase!=='complete'||fixtures.length>0;$('leagueStats').innerHTML=[['TAKIM',room.memberOrder.length],['TOPLAM MAÇ',fixtures.length||'—'],['OYNANAN',`${played}/${fixtures.length||0}`],['AŞAMA',played===fixtures.length&&fixtures.length?'Tamamlandı':played?'Devam ediyor':'Hazır değil']].map(([a,b])=>`<div class="stat"><small>${a}</small><b>${b}</b></div>`).join('');const rows=standings();$('standings').innerHTML=rows.length?`<table><thead><tr><th>#</th><th>Takım</th><th>O</th><th>G</th><th>B</th><th>M</th><th>AG</th><th>YG</th><th>AV</th><th>P</th></tr></thead><tbody>${rows.map((t,i)=>`<tr class="${i===0&&played===fixtures.length&&fixtures.length?'champion':''}"><td>${i===0&&played===fixtures.length&&fixtures.length?'🏆':i+1}</td><td>${esc(t.name)}</td><td>${t.played}</td><td>${t.w}</td><td>${t.d}</td><td>${t.l}</td><td>${t.gf}</td><td>${t.ga}</td><td>${t.gf-t.ga}</td><td><b>${t.pts}</b></td></tr>`).join('')}</tbody></table>`:'<div class="empty-state">Lig puan tablosu için kadrolar tamamlanmalı.</div>';
 const seriesBox=$('seriesStandings');if(seriesBox){const isSeries=Number(room.seriesCount||({'series3':3,'series5':5,'series7':7}[room.roomType]||0))>0,seriesCount=Number(room.seriesCount||({'series3':3,'series5':5,'series7':7}[room.roomType]||0)),history=room.seriesHistory||[];seriesBox.classList.toggle('hidden',!isSeries);if(isSeries){const totals=new Map((room.memberOrder||[]).map(uid=>[uid,{id:uid,name:userName(uid),pts:0,played:0,w:0,d:0,l:0,gf:0,ga:0}]));const allRounds=[...history,{round:Number(room.seriesRound||1),memberOrder:room.memberOrder||[],league:room.league||{},members:room.members||{}}];for(const round of allRounds){const snap=round.standings||calculateStandingsSnapshot(round.memberOrder||[],round.league||{},round.members||{});for(const row of snap){const t=totals.get(row.id);if(t){for(const k of ['pts','played','w','d','l','gf','ga'])t[k]+=Number(row[k]||0);}}}const overall=[...totals.values()].sort((a,b)=>b.pts-a.pts||(b.gf-b.ga)-(a.gf-a.ga)||b.gf-a.gf);seriesBox.innerHTML=`<div class="panel-head"><h3>${seriesCount} Serilik Genel Puan Durumu</h3><span class="pill">${history.length+(room.league?.fixtures?.length?1:0)}/${seriesCount} seri arşivlendi / oynanıyor</span></div><div class="table-scroll"><table><thead><tr><th>#</th><th>Oyuncu</th><th>O</th><th>G</th><th>B</th><th>M</th><th>AG</th><th>YG</th><th>P</th></tr></thead><tbody>${overall.map((t,i)=>`<tr><td>${i+1}</td><td>${esc(t.name)}</td><td>${t.played}</td><td>${t.w}</td><td>${t.d}</td><td>${t.l}</td><td>${t.gf}</td><td>${t.ga}</td><td><b>${t.pts}</b></td></tr>`).join('')}</tbody></table></div><p class="muted">Genel puan, tamamlanan ve devam eden serilerin lig puanlarının toplamıdır.</p>${history.map(h=>`<details style="margin-top:12px"><summary><b>${Number(h.round)}. Seri puan tablosu</b></summary><div class="table-scroll"><table><thead><tr><th>#</th><th>Oyuncu</th><th>O</th><th>G</th><th>B</th><th>M</th><th>AG</th><th>YG</th><th>P</th></tr></thead><tbody>${(h.standings||[]).map((t,i)=>`<tr><td>${i+1}</td><td>${esc(t.name)}</td><td>${t.played}</td><td>${t.w}</td><td>${t.d}</td><td>${t.l}</td><td>${t.gf}</td><td>${t.ga}</td><td><b>${t.pts}</b></td></tr>`).join('')}</tbody></table></div></details>`).join('')}`;}}
 $('fixtureProgress').textContent=fixtures.length?`${played}/${fixtures.length} maç`:'Fikstür yok';if(!fixtures.length){$('fixtures').innerHTML='<div class="empty-state">İlk 11 tamamlandıktan sonra admin fikstürü oluşturabilir.</div>';return}const names=Object.fromEntries(rows.map(t=>[t.id,t.name]));$('fixtures').innerHTML=fixtures.map(m=>{const r=results[m.id];const adminCan=(canAdminRoomAction()||room.ownerUid===user.uid)&&!r;return `<div class="fixture"><div class="fixture-meta">${m.leg===1?'1. AŞAMA':'2. AŞAMA'} · ${m.round}. hafta</div><div class="fixture-main"><span>${esc(names[m.homeUid]||userName(m.homeUid))}</span><b>${r?`${r.homeGoals} – ${r.awayGoals}`:'vs'}</b><span>${esc(names[m.awayUid]||userName(m.awayUid))}</span></div>${r?`<button class="btn small secondary" data-open-report="${m.id}" aria-expanded="false">Maç Özeti</button><div class="match-details hidden" id="match-details-${m.id}"></div>`:''}${adminCan?`<button class="btn small primary" data-sim="${m.id}">Maçı simüle et</button>`:''}</div>`}).join('');document.querySelectorAll('[data-sim]').forEach(b=>b.onclick=()=>simulateOne(b.dataset.sim));document.querySelectorAll('[data-open-report]').forEach(b=>b.onclick=()=>{const id=b.dataset.openReport,match=(room?.league?.fixtures||[]).find(x=>x.id===id),r=(room?.league?.results||{})[id],details=$(`match-details-${id}`);if(!match||!r||!details){msg('Bu maçın raporu bulunamadı.',true);return}const opening=details.classList.contains('hidden');details.classList.toggle('hidden',!opening);b.setAttribute('aria-expanded',String(opening));if(opening){const live={fixtureId:id,status:'finished',homeUid:match.homeUid,awayUid:match.awayUid,homeName:userName(match.homeUid),awayName:userName(match.awayUid),homeGoals:r.homeGoals,awayGoals:r.awayGoals,minute:90,stats:r};renderMatchReport(live,room.league,details);}});}
async function createFixtures(){if(!room)return;if(room.ownerUid!==user?.uid&&!isAdmin()){msg('Fikstürü yalnızca oda sahibi oluşturabilir.',true);return}const teams=room.memberOrder||[];if(room.status!=='finished'||room.postDraftPhase!=='complete'||teams.some(id=>starterCount(room.picks||[],id)!==11)){msg('Her oyuncunun 11 futbolcusu tamamlanmalı.',true);return}try{await runTransaction(db,async tx=>{const s=await tx.get(roomRef),d=s.data();if(d.ownerUid!==user.uid&&!canAdminRoomAction())throw new Error('Fikstürü yalnızca oda sahibi oluşturabilir.');if(d.league?.fixtures?.length)throw new Error('Fikstür zaten oluşturulmuş.');const fixtures=buildFixtures(d.memberOrder);tx.update(roomRef,{league:{name:room.league?.name||'Çark Futbol Ligi',fixtures,results:{},createdAt:Date.now()},updatedAt:serverTimestamp()})});msg('Çift devreli fikstür oluşturuldu.')}catch(e){msg(e.message,true)}}
async function simulateOne(id){try{await runTransaction(db,async tx=>{const snap=await tx.get(roomRef),d=snap.data();if(!(user.uid===ADMIN_UID||user.uid===d.ownerUid))throw new Error('Maçları yalnızca admin veya oda sahibi başlatabilir.');const league=d.league||{},m=(league.fixtures||[]).find(x=>x.id===id);if(!m)throw new Error('Maç bulunamadı.');if(league.results?.[id])throw new Error('Bu maç zaten oynandı.');const makeTeam=uid=>({id:uid,name:d.members?.[uid]?.name||'Menajer',squad:(d.picks||[]).filter(p=>p.uid===uid).map(p=>({...p,starter:p.starterIndex!==undefined&&p.starterIndex!==null})),...(d.tactics?.[uid]||{})});const home=makeTeam(m.homeUid),away=makeTeam(m.awayUid),result=simulateMatch(home,away),results={...(league.results||{}),[id]:{...result,playedAt:Date.now()}};tx.update(roomRef,{'league.results':results,'league.liveMatch':{fixtureId:id,status:'finished',homeUid:m.homeUid,awayUid:m.awayUid,homeName:home.name,awayName:away.name,homeGoals:result.homeGoals,awayGoals:result.awayGoals,minute:90,stats:result,finishedAt:Date.now()},updatedAt:serverTimestamp()})});msg('Maç tamamlandı. Skor ve gol özeti kaydedildi.')}catch(e){msg(e.message||'Maç simülasyonu sırasında hata oluştu.',true)}}
async function enterRoom(id,quiet=false,adminInspect=false){
 try{
  if(adminInspect&&!isAdmin())throw new Error('Bu işlem yalnızca admin tarafından yapılabilir.');
  const ref=doc(db,'rooms',id);
  if(adminInspect){
   const snap=await getDoc(ref);if(!snap.exists())throw new Error('Oda bulunamadı.');
  }else{
   await runTransaction(db,async tx=>{const s=await tx.get(ref);if(!s.exists())throw new Error('Oda bulunamadı.');const d=s.data();if(!d.memberOrder.includes(user.uid)){if(d.status!=='waiting')throw new Error('Bu oda başladı; yeni oyuncu katılamaz.');if(d.memberOrder.length>=d.capacity)throw new Error('Oda dolu.');tx.update(ref,{memberOrder:[...d.memberOrder,user.uid],members:{...d.members,[user.uid]:{name:profile.name||user.displayName||'Menajer',joinedAt:Date.now()}},updatedAt:serverTimestamp()})}});
  }
  if(roomUnsub){roomUnsub();roomUnsub=null}
  roomInspectionMode=!!adminInspect;
  if(!adminInspect)writeStored(RESUME_ROOM_KEY,id);
  lastWheelSpinAt=0;spinCooldownUntil=0;lastSpinAnnouncementId=null;lastPickAnnouncementId=null;lastAttackAnnouncementId=null;pendingSpinAnnouncementId=null;roomSnapshotInitialized=false;roomId=id;roomRef=ref;
  roomUnsub=onSnapshot(roomRef,s=>{
   if(s.exists()){
    const nextRoom={id:s.id,...s.data()};const isFirstSnapshot=!roomSnapshotInitialized;room=nextRoom;
    if(isFirstSnapshot){lastSpinAnnouncementId=nextRoom.lastSpinAnnouncement?.id||null;lastPickAnnouncementId=nextRoom.lastPickAnnouncement?.id||null;lastAttackAnnouncementId=nextRoom.lastAttackAnnouncement?.id||null;pendingSpinAnnouncementId=null;}
    else{const spinAnnouncement=nextRoom.lastSpinAnnouncement;if(spinAnnouncement?.id&&spinAnnouncement.id!==lastSpinAnnouncementId&&spinAnnouncement.id!==pendingSpinAnnouncementId)queueSpinAnnouncement(spinAnnouncement);const pickAnnouncement=nextRoom.lastPickAnnouncement;if(pickAnnouncement?.id&&pickAnnouncement.id!==lastPickAnnouncementId)showPickAnnouncement(pickAnnouncement);const attackAnnouncement=nextRoom.lastAttackAnnouncement;if(attackAnnouncement?.id&&attackAnnouncement.id!==lastAttackAnnouncementId)showAttackAnnouncement(attackAnnouncement);}
    roomSnapshotInitialized=true;renderRoom();
   }else{room=null;closeRoomUI()}
  },e=>msg(e.message,true));
  $('roomView').classList.remove('hidden');const savedPane=readStored(`${ROOM_PANE_KEY_PREFIX}${id}`),initialPane=document.getElementById(savedPane)?.classList.contains('pane')?savedPane:'draftPane';document.querySelectorAll('.nav-tab').forEach(b=>b.classList.toggle('active',b.dataset.pane===initialPane));document.querySelectorAll('.pane').forEach(p=>p.classList.toggle('hidden',p.id!==initialPane));
  if(adminInspect)msg('Oda admin inceleme modunda açıldı; oyuncu olarak katılmadın.');
  else if(!quiet)msg('Odaya bağlandın.');
 }catch(e){if(!quiet)msg(e.message,true);else console.warn('Odaya yeniden bağlanılamadı:',e)}
}
function closeRoomUI(){if(roomUnsub){roomUnsub();roomUnsub=null}room=null;roomId=null;roomRef=null;roomInspectionMode=false;$('roomView').classList.add('hidden')}
async function closeRoom(){if(!roomRef||!room){msg('Açık oda bulunamadı.',true);return}const ownerCanClose=room.ownerUid===user?.uid;const adminCanClose=isAdmin();if(!ownerCanClose&&!adminCanClose){msg('Bu odayı kapatma yetkin yok.',true);return}if(!confirm(ownerCanClose&&!adminCanClose?'Kendi odanı kapatmak istediğine emin misin?':'Bu oyun odasını, lig fikstürü tamamlanmamış olsa bile kapatmak istiyor musun?'))return;try{await updateDoc(roomRef,{status:'cancelled',closedAt:Date.now(),updatedAt:serverTimestamp()});closeRoomUI();msg('Oyun odası kapatıldı.')}catch(e){msg('Oda kapatılamadı: '+e.message,true)}}
async function leaveRoom(){closeRoomUI();msg('Oda görünümünden çıktın. Oda üyeliğin korunur.');}
async function createRoom(e){
 e.preventDefault();
 if(!user?.uid||!user.emailVerified){msg('Oda oluşturmak için doğrulanmış e-posta ile giriş yapmalısın.',true);return}
 const btn=$('createRoomForm').querySelector('button[type="submit"],button:not([type])');
 let stage='oturum doğrulaması';
 if(btn){btn.disabled=true;btn.textContent='Oda oluşturuluyor…'}
 try{
  // Refresh the Firebase ID token so Firestore receives the current email_verified claim.
  await user.getIdToken(true);
  const name=$('roomName').value.trim(),capacity=Number($('roomCapacity').value),roomType=$('roomType')?.value||'normal',seriesCount=({'series3':3,'series5':5,'series7':7}[roomType]||0);
  if(!name)throw new Error('Oda adı gir.');
  if(!Number.isInteger(capacity)||capacity<2||capacity>6)throw new Error('Oyuncu sayısı 2 ile 6 arasında olmalı.');
  let id='',exists=true;
  stage='oda kodu kontrolü';
  while(exists){
   id=Array.from(crypto.getRandomValues(new Uint8Array(6))).map(n=>String(n%10)).join('');
   const check=await getDocs(query(collection(db,'rooms'),where('code','==',id)));
   exists=!check.empty;
  }
  stage='oda kaydı';
  const ref=doc(collection(db,'rooms'));
  const data={name,code:id,capacity,ownerUid:user.uid,memberOrder:[user.uid],members:{[user.uid]:{name:profile.name||user.displayName||'Menajer',joinedAt:Date.now()}},status:'waiting',roomType,seriesCount,seriesRound:1,seriesHistory:[],readyPlayers:{},turnIndex:0,picks:[],pendingPick:null,actionLock:null,protectionRights:{},swapRights:{[user.uid]:0},protectionRightsEarned:{},swapRightsEarned:{[user.uid]:0},postDraftPhase:'protection',protectionDone:{},swapRequests:[],swapConfirmed:{},swapResolved:false,tactics:{},league:{name,fixtures:[],results:{}},createdAt:Date.now(),updatedAt:serverTimestamp()};
  await setDoc(ref,data);
  stage='odaya giriş';
  $('createRoomForm').reset();
  await enterRoom(ref.id);
  msg(`Oda oluşturuldu. Katılma kodu: ${id}`);
 }catch(e){
  console.error('Oda oluşturma aşaması:',stage,e);
  msg(`${stage} aşamasında hata: ${e.message||'Bilinmeyen hata'}`,true);
 }finally{
  if(btn){btn.disabled=false;btn.textContent='Oda Oluştur'}
 }
}
async function initDashboard(u){
 await authPersistenceReady;
 await reload(u);
 if(!u.emailVerified){
  user=null;profile=null;
  $('authView').classList.remove('hidden');$('appView').classList.add('hidden');
  throw new Error('E-posta adresin doğrulanmamış. Gelen kutundaki bağlantıyı onayladıktan sonra tekrar giriş yap.');
 }
 user=u;
 let p=null;
 if(u.uid!==ADMIN_UID){
  const snap=await getDoc(doc(db,'users',u.uid));
  if(!snap.exists())throw new Error('Hesap kaydın bulunamadı. Lütfen destek al.');
  p=snap.data();
 }
 profile=u.uid===ADMIN_UID?{name:'Arda',nickname:'Arda'}:p;
 $('authView').classList.add('hidden');$('appView').classList.remove('hidden');
 $('userBadge').textContent=profile.nickname||profile.name||u.email;
 $('logoutBtn').classList.remove('hidden');$('helloName').textContent=profile.nickname||profile.name||'Menajer';
 // Oda oluşturma tüm doğrulanmış kullanıcılar için açık.
 $('adminBox').classList.remove('hidden');$('newRoomBtn').classList.remove('hidden');
 $('adminPanelToggle').classList.toggle('hidden',!isAdmin());
 if(!isAdmin())$('adminPanel').classList.add('hidden');
 if(roomsUnsub)roomsUnsub();
 roomsUnsub=onSnapshot(query(collection(db,'rooms'),where('status','in',['waiting','drafting','finished'])),snap=>{rooms=snap.docs.map(d=>({id:d.id,...d.data()}));renderRooms()},e=>{console.error(e);msg('Odalar okunamadı: '+e.message,true)});
}

async function loginAccount(e){
 e.preventDefault();const identifier=$('accountLoginEmail').value.trim(),password=$('accountLoginPassword').value;
 const submit=$('loginForm').querySelector('button[type="submit"]');submit.disabled=true;submit.textContent='Giriş yapılıyor…';authFlowInProgress=true;
 try{
  await authPersistenceReady;
  const response=await fetch(`${AUTH_WORKER_URL}/login`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({identifier,password})});
  const result=await response.json().catch(()=>({}));
  if(!response.ok){const error=new Error(result.error||'AUTH_SERVICE_UNAVAILABLE');if(result.error==='EMAIL_NOT_VERIFIED')error.code='auth/email-not-verified';else if(result.error==='INVALID_CREDENTIALS')error.code='auth/invalid-credential';throw error}
  if(!result.customToken)throw new Error('AUTH_SERVICE_UNAVAILABLE');
  const {signInWithCustomToken}=await import('https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js');
  const credential=await signInWithCustomToken(auth,result.customToken);
  await initDashboard(credential.user);authMsg('Giriş başarılı. Hoş geldin '+(profile.nickname||profile.name||'Menajer')+'.');
 }catch(err){console.error('Giriş hatası:',err);authMsg(authErrorMessage(err),true);if(auth.currentUser){try{await signOut(auth)}catch{}}}
 finally{authFlowInProgress=false;submit.disabled=false;submit.textContent='GİRİŞ YAP'}
}

async function registerAccount(e){
 e.preventDefault();
 const nickname=$('registerNickname').value.trim(),nicknameLower=normalizeNickname(nickname),email=$('registerEmail').value.trim().toLowerCase(),password=$('registerPassword').value;
 if(!/^[A-Za-z0-9_]{3,16}$/.test(nickname)){authMsg('Kullanıcı adı 3–16 karakter olmalı; İngilizce harf, rakam ve alt çizgi kullanılabilir.',true);return}
 if(nicknameLower==='arda'){authMsg('Bu kullanıcı adı sistem tarafından ayrılmış.',true);return}
 if(password.length<6){authMsg('Şifre en az 6 karakter olmalı.',true);return}
 const submit=$('registerForm').querySelector('button[type="submit"]');submit.disabled=true;submit.textContent='Hesap oluşturuluyor…';authFlowInProgress=true;
 let credential=null,profileCreated=false;
 try{
  await authPersistenceReady;
  credential=await createUserWithEmailAndPassword(auth,email,password);
  const uid=credential.user.uid,usernameRef=doc(db,'usernames',nicknameLower),userRef=doc(db,'users',uid);
  await runTransaction(db,async tx=>{
   const existing=await tx.get(usernameRef);if(existing.exists())throw new Error('USERNAME_TAKEN');
   tx.set(usernameRef,{uid,nickname,nicknameLower,createdAt:serverTimestamp()});
   tx.set(userRef,{uid,email,nickname,name:nickname,nicknameLower,createdAt:serverTimestamp(),accountType:'player'});
  });
  profileCreated=true;
  await sendEmailVerification(credential.user,{url:EMAIL_ACTION_URL,handleCodeInApp:false});
  await signOut(auth);
  $('registerForm').reset();showAuthMode('login');
  authMsg('Hesabın oluşturuldu. '+email+' adresine doğrulama bağlantısı gönderdik. E-postanı doğruladıktan sonra giriş yapabilirsin.');
 }catch(err){
  console.error('Kayıt hatası:',err);authMsg(err.message==='USERNAME_TAKEN'?'Bu kullanıcı adı alınmış. Başka bir ad seç.':authErrorMessage(err),true);
  if(credential?.user&&auth.currentUser?.uid===credential.user.uid){if(!profileCreated){try{await deleteUser(credential.user)}catch{await signOut(auth)}}else{try{await signOut(auth)}catch{}}}
 }finally{authFlowInProgress=false;submit.disabled=false;submit.textContent='HESAP OLUŞTUR'}
}

async function resetPassword(){
 const value=$('accountLoginEmail').value.trim();
 if(!value||!value.includes('@')){authMsg('Şifre sıfırlama için kullanıcı adı değil, kayıtlı e-posta adresini gir.',true);$('accountLoginEmail').focus();return}
 try{await sendPasswordResetEmail(auth,value);authMsg('Şifre sıfırlama bağlantısı e-posta adresine gönderildi.')}catch(err){authMsg(authErrorMessage(err),true)}
}

async function resendVerification(){
 const email=$('resendVerifyEmail').value.trim().toLowerCase(),password=$('resendVerifyPassword').value;
 if(!email||!email.includes('@')||!password){authMsg('Doğrulama bağlantısını yeniden göndermek için e-posta ve şifreni gir.',true);return}
 const button=$('resendVerificationBtn');button.disabled=true;
 try{const cred=await signInWithEmailAndPassword(auth,email,password);await reload(cred.user);if(cred.user.emailVerified){authMsg('E-posta adresin zaten doğrulanmış. Giriş yapabilirsin.')}else{await sendEmailVerification(cred.user,{url:EMAIL_ACTION_URL,handleCodeInApp:false});authMsg('Yeni doğrulama bağlantısı gönderildi. Gelen kutunu ve spam klasörünü kontrol et.')}await signOut(auth)}
 catch(err){authMsg(authErrorMessage(err),true);if(auth.currentUser){try{await signOut(auth)}catch{}}}
 finally{button.disabled=false}
}

async function joinRoomByCode(e){
 e.preventDefault();
 const code=$('roomCodeInput').value.trim();
 if(!/^\d{6}$/.test(code)){msg('6 haneli geçerli oda kodu gir.',true);return}
 const btn=$('joinRoomForm').querySelector('button[type="submit"]');
 if(btn){btn.disabled=true;btn.textContent='Odaya bağlanılıyor…'}
 try{
  if(!user?.uid)throw new Error('Önce giriş yapmalısın.');
  await user.getIdToken(true);
  const result=await getDocs(query(collection(db,'rooms'),where('code','==',code)));
  if(result.empty)throw new Error('Bu kodla eşleşen oda bulunamadı. Oda kodunu kontrol et.');
  await enterRoom(result.docs[0].id);
 }catch(err){console.error('Odaya katılma hatası:',err);msg(err.message||'Odaya katılınamadı.',true)}
 finally{if(btn){btn.disabled=false;btn.textContent='Odaya katıl'}}
}

function showAuthMode(mode){
 const isRegister=mode==='register';
 $('loginForm').classList.toggle('hidden',isRegister);
 $('registerForm').classList.toggle('hidden',!isRegister);
 $('showLoginBtn').classList.toggle('active',!isRegister);
 $('showRegisterBtn').classList.toggle('active',isRegister);
 $('authMsg').textContent='';
}
function bindUI(){
 bindAdminCms();
 $('loginForm').onsubmit=loginAccount;
 $('registerForm').onsubmit=registerAccount;
 $('showLoginBtn').onclick=()=>showAuthMode('login');
 $('showRegisterBtn').onclick=()=>showAuthMode('register');
 $('forgotPasswordBtn').onclick=resetPassword;
 $('resendVerificationBtn').onclick=resendVerification;
 const adminFormApp=$('adminLoginFormApp');
 if(adminFormApp)adminFormApp.onsubmit=async e=>{
  e.preventDefault();
  const submit=adminFormApp.querySelector('button[type=submit],button:not([type])');
  if(submit){submit.disabled=true;submit.textContent='Giriş yapılıyor…'}
  try{
   const credential=await signInWithEmailAndPassword(auth,$('adminEmail').value.trim(),$('adminPassword').value);
   if(credential.user.uid!==ADMIN_UID){await signOut(auth);throw new Error('Bu hesap yönetici olarak yetkilendirilmemiş.')}
   await initDashboard(credential.user);msg('Admin girişi başarılı.');
  }catch(err){msg('Admin girişi başarısız: '+authErrorMessage(err),true)}
  finally{if(submit){submit.disabled=false;submit.textContent='Admin olarak giriş yap'}}
 };
 $('logoutBtn').onclick=async(e)=>{
  e?.preventDefault?.();
  const button=$('logoutBtn');
  if(button?.dataset.loggingOut==='1')return;
  if(button){button.dataset.loggingOut='1';button.disabled=true;button.textContent='Çıkış yapılıyor…'}
  try{
   await authPersistenceReady;
   // Firebase oturumunu önce kapat; UI temizliği auth state değişimini takip eder.
   await signOut(auth);
   writeStored(RESUME_ROOM_KEY,null);
   profile=null;user=null;
   if(roomsUnsub){roomsUnsub();roomsUnsub=null}
   closeRoomUI();
   $('authView').classList.remove('hidden');$('appView').classList.add('hidden');
   if(button)button.classList.add('hidden');
  }catch(err){
   console.error('Çıkış işlemi başarısız:',err);
   msg('Çıkış yapılamadı: '+(err?.message||'Firebase oturumu kapatılamadı.'),true);
  }finally{
   if(button){button.disabled=false;button.textContent='Çıkış Yap';delete button.dataset.loggingOut}
  }
 };
 $('createRoomForm').onsubmit=createRoom;
 $('joinRoomForm').onsubmit=joinRoomByCode;
 $('newRoomBtn').onclick=()=>{$('roomName').focus();$('adminBox').scrollIntoView({behavior:'smooth',block:'center'})};
 $('readyBtn').onclick=toggleReady;$('startDraftBtn').onclick=startDraft;$('spinBtn').onclick=spin;$('pickBtn').onclick=pickPlayer;
 $('leaveRoomBtn').onclick=leaveRoom;
 $('copyCodeBtn').onclick=async()=>{try{await navigator.clipboard.writeText(room.code||roomId);msg('Oda kodu kopyalandı.')}catch{msg('Oda kodu: '+(room.code||roomId))}};
 $('createFixturesBtn').onclick=createFixtures;
 document.querySelectorAll('.nav-tab').forEach(b=>b.onclick=(event)=>{
  event?.preventDefault?.();
  const target=document.getElementById(b.dataset.pane);
  if(!target)return;
  // Sekme değişirken modalı önce kaldır; ardından görünür paneli seç.
  if(b.dataset.pane!=='draftPane')closePostDraftModal();
  document.querySelectorAll('.nav-tab').forEach(x=>x.classList.toggle('active',x===b));
  document.querySelectorAll('.pane').forEach(x=>x.classList.toggle('hidden',x!==target));
  if(roomId)writeStored(`${ROOM_PANE_KEY_PREFIX}${roomId}`,b.dataset.pane);
  if(b.dataset.pane==='draftPane')syncPostDraftModal();
 });
}
let resumeAttemptAt=0;
async function resumeSavedRoom(){
 if(resumeInProgress||roomInspectionMode||!user||!roomId&&roomUnsub)return;
 const saved=roomId||readStored(RESUME_ROOM_KEY);
 if(!saved)return;
 const now=Date.now();
 if(now-resumeAttemptAt<1500)return;
 resumeAttemptAt=now;resumeInProgress=true;
 try{await enterRoom(saved,true)}finally{resumeInProgress=false}
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){if(roomId){resumeSavedRoom()}else if(user&&readStored(RESUME_ROOM_KEY)){resumeSavedRoom()}}});
window.addEventListener('pageshow',()=>{if(roomId||readStored(RESUME_ROOM_KEY))resumeSavedRoom()});
window.addEventListener('online',()=>{if(roomId||readStored(RESUME_ROOM_KEY))resumeSavedRoom()});

async function boot(){
 drawWheel();
 try{await loadPublishedCmsConfig()}finally{revealCmsSite()}
 try{
  const res=await fetch('./players.json');const data=await res.json();players=Array.isArray(data)?data:(data.players||[]);
  if(!players.length)throw new Error('Oyuncu veritabanı boş; en az bir futbolcu kaydı bulunmalı.');
  if(players.some(p=>!p.club||!p.id||!p.name))throw new Error('Oyuncu listesinde gerekli alanlar eksik.');
 }catch(e){msg('Oyuncu listesi yüklenemedi: '+e.message,true)}
 bindUI();
 try{await authPersistenceReady}catch(e){console.warn('Oturum kalıcılığı ayarlanamadı:',e)}
 onAuthStateChanged(auth,async u=>{
  if(authFlowInProgress)return;
  if(u&&!u.isAnonymous){
   try{await initDashboard(u)}catch(e){
    console.error(e);user=null;profile=null;if(auth.currentUser&&!auth.currentUser.emailVerified){try{await signOut(auth)}catch{}}
    $('authView').classList.remove('hidden');$('appView').classList.add('hidden');
    authMsg(e.message||'Hesap bilgileri okunamadı.',true);
   }
  }else{
   user=null;profile=null;$('authView').classList.remove('hidden');$('appView').classList.add('hidden');
   $('logoutBtn').classList.add('hidden');$('adminPanelToggle')?.classList.add('hidden');$('adminPanel')?.classList.add('hidden');
   if(roomsUnsub){roomsUnsub();roomsUnsub=null}
   closeRoomUI();
  }
 });
}
boot();
