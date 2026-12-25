/* «Карман»: замок и шифрование. Без библиотек, без сети — только WebCrypto и WebAuthn самого браузера.
   В localStorage лежит только зашифрованное (AES-GCM 256, новый iv на каждую запись).
   Ключ данных закрыт двумя обёртками: запасной код (PBKDF2-SHA256, 600 000 повторов) и Face ID (WebAuthn + расширение PRF → HKDF).
   Открытым текстом хранится лишь служебное: соль, число повторов, обёрнутые ключи, счётчик ошибок кода. Ни кода, ни ключа данных там нет. */
(function(){
'use strict';
const NS='karman:v2:',META=NS+'meta',ITER=600000;
const enc=new TextEncoder(),dec=new TextDecoder();
const b64=u=>{u=new Uint8Array(u);let s='';for(let i=0;i<u.length;i++)s+=String.fromCharCode(u[i]);return btoa(s)};
const unb64=s=>{const r=atob(s),u=new Uint8Array(r.length);for(let i=0;i<r.length;i++)u[i]=r.charCodeAt(i);return u};
const rnd=n=>crypto.getRandomValues(new Uint8Array(n));
const same=(a,b)=>{a=new Uint8Array(a);b=new Uint8Array(b);if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0};

let dataKey=null;                 // ключ данных живёт в памяти только пока открыто
const seq={},written={};          // по каждому имени: побеждает последняя версия

function getMeta(){try{return JSON.parse(localStorage.getItem(META)||'null')}catch(e){return null}}
function setMeta(m){localStorage.setItem(META,JSON.stringify(m))}

/* ключ из запасного кода */
async function codeKey(code,salt,iter){
  const base=await crypto.subtle.importKey('raw',enc.encode(String(code).normalize('NFKC')),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:iter,hash:'SHA-256'},base,{name:'AES-GCM',length:256},false,['wrapKey','unwrapKey','encrypt','decrypt']);
}
async function wrap(dk,wk){const iv=rnd(12);const ct=await crypto.subtle.wrapKey('raw',dk,wk,{name:'AES-GCM',iv});return{iv:b64(iv),ct:b64(ct)}}
function unwrap(w,wk){return crypto.subtle.unwrapKey('raw',unb64(w.ct),wk,{name:'AES-GCM',iv:unb64(w.iv)},{name:'AES-GCM',length:256},true,['encrypt','decrypt'])}

/* ключ из секрета Face ID (PRF) */
async function faceKey(secret){
  const base=await crypto.subtle.importKey('raw',secret,'HKDF',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(0),info:enc.encode('karman-face-v1')},base,{name:'AES-GCM',length:256},false,['wrapKey','unwrapKey']);
}

/* ---------- состояние и пауза после ошибок ---------- */
const hasMeta=()=>!!getMeta();
const isOpen=()=>!!dataKey;
const hasFace=()=>{const m=getMeta();return !!(m&&m.face)};
function pauseLeft(){const m=getMeta();return m&&m.until&&m.until>Date.now()?Math.ceil((m.until-Date.now())/1000):0}
function delaySec(fails){return Math.min(3600,30*Math.pow(2,fails-5))}      // 5 ошибок → 30 с, дальше вдвое дольше, не больше часа

/* первая настройка: создаёт ключ данных и закрывает его кодом */
async function setup(code){
  if(String(code).length<8)throw new Error('короткий код');
  if(getMeta())throw new Error('замок уже настроен');
  const salt=rnd(16),wk=await codeKey(code,salt,ITER);
  const dk=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  const w=await wrap(dk,wk);
  const back=await unwrap(w,wk);                                    // проверка: обёртка читается обратно
  const t=rnd(16),iv=rnd(12);
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},back,t);
  if(!same(await crypto.subtle.decrypt({name:'AES-GCM',iv},dk,ct),t))throw new Error('проверка шифрования не прошла');
  setMeta({v:2,kdf:{salt:b64(salt),iter:ITER},code:w,face:null,fails:0,until:0});
  dataKey=dk;
}
/* открыть кодом. {ok:true} | {ok:false,fails,pause} */
async function unlockCode(code){
  const m=getMeta();if(!m)return{ok:false,reason:'no-lock'};
  const left=pauseLeft();if(left)return{ok:false,pause:left,fails:m.fails||0};
  try{
    const wk=await codeKey(code,unb64(m.kdf.salt),m.kdf.iter);
    dataKey=await unwrap(m.code,wk);
    if(m.fails||m.until){m.fails=0;m.until=0;setMeta(m)}
    return{ok:true};
  }catch(e){
    const fails=(m.fails||0)+1;m.fails=fails;m.until=fails>=5?Date.now()+delaySec(fails)*1000:0;setMeta(m);
    return{ok:false,fails,pause:fails>=5?delaySec(fails):0};
  }
}
function lock(){abortChange();dataKey=null;for(const k in seq)delete seq[k];for(const k in written)delete written[k]}

/* ---------- Face ID ---------- */
const faceSupported=()=>!!(window.PublicKeyCredential&&navigator.credentials&&window.isSecureContext);
const rpId=()=>location.hostname;
const cancelled=e=>!!e&&(e.name==='NotAllowedError'||e.name==='AbortError');
async function createCred(prfSalt){
  const c=await navigator.credentials.create({publicKey:{
    rp:{id:rpId(),name:'Карман'},user:{id:rnd(16),name:'Карман',displayName:'Карман'},challenge:rnd(32),
    pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],
    authenticatorSelection:{authenticatorAttachment:'platform',userVerification:'required',residentKey:'preferred'},
    timeout:60000,attestation:'none',extensions:{prf:{eval:{first:prfSalt}}}}});
  const ext=(c.getClientExtensionResults&&c.getClientExtensionResults())||{};
  const p=ext.prf||{};
  return{id:new Uint8Array(c.rawId),enabled:!!p.enabled,first:p.results&&p.results.first?new Uint8Array(p.results.first):null};
}
async function getSecret(credId,prfSalt){
  const c=await navigator.credentials.get({publicKey:{challenge:rnd(32),rpId:rpId(),
    allowCredentials:credId?[{id:credId,type:'public-key'}]:[],userVerification:'required',timeout:60000,extensions:{prf:{eval:{first:prfSalt}}}}});
  const ext=(c.getClientExtensionResults&&c.getClientExtensionResults())||{};
  const r=ext.prf&&ext.prf.results&&ext.prf.results.first;
  return r?new Uint8Array(r):null;
}
/* включить Face ID (ключ данных должен быть открыт). {ok:true} | {ok:false,reason:'unsupported'|'cancel'|'no-prf'|'mismatch'|'error'} */
async function enableFace(){
  if(!dataKey)return{ok:false,reason:'locked'};
  if(!faceSupported())return{ok:false,reason:'unsupported'};
  const prfSalt=rnd(32);
  let cred,s1,s2;
  try{
    cred=await createCred(prfSalt);
    s1=await getSecret(cred.id,prfSalt);                                   // секрет при входе
    if(!s1)return{ok:false,reason:'no-prf'};
    if(cred.first&&!same(cred.first,s1))return{ok:false,reason:'mismatch'};  // при создании и при входе — один и тот же
    if(!cred.first){s2=await getSecret(cred.id,prfSalt);if(!s2||!same(s1,s2))return{ok:false,reason:s2?'mismatch':'no-prf'}}
  }catch(e){return{ok:false,reason:cancelled(e)?'cancel':'error',detail:String(e&&e.name||e)}}
  try{
    const fk=await faceKey(s1),w=await wrap(dataKey,fk);
    const back=await unwrap(w,fk);                                         // проверка: обёртка читается обратно
    const t=rnd(16),iv=rnd(12),ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},dataKey,t);
    if(!same(await crypto.subtle.decrypt({name:'AES-GCM',iv},back,ct),t))return{ok:false,reason:'error'};
    const m=getMeta();m.face={cred:b64(cred.id),prfSalt:b64(prfSalt),wrap:w};setMeta(m);
    return{ok:true};
  }catch(e){return{ok:false,reason:'error',detail:String(e&&e.name||e)}}
}
function disableFace(){const m=getMeta();if(m){m.face=null;setMeta(m)}}
/* открыть по Face ID. {ok:true} | {ok:false,reason:'cancel'|'no-prf'|'error'|'no-face'} */
async function unlockFace(){
  const m=getMeta();if(!m||!m.face)return{ok:false,reason:'no-face'};
  if(!faceSupported())return{ok:false,reason:'unsupported'};
  try{
    const s=await getSecret(unb64(m.face.cred),unb64(m.face.prfSalt));
    if(!s)return{ok:false,reason:'no-prf'};
    dataKey=await unwrap(m.face.wrap,await faceKey(s));
    return{ok:true};
  }catch(e){return{ok:false,reason:cancelled(e)?'cancel':'error',detail:String(e&&e.name||e)}}
}

/* ---------- смена запасного кода ----------
   Ключ данных не меняется и данные не перешифровываются: меняется только его обёртка под кодом (новая соль, новая обёртка).
   Формат хранилища и копий тот же (v:2). Порядок: 1) свежее подтверждение (лицо или нынешний код), 2) новая обёртка, проверенная
   обратным раскрытием новым кодом, 3) ОДНА запись служебных данных в самом конце. Любой сбой до записи — прежние служебные данные не тронуты.
   Подтверждение: Face ID включён → запрос лица (раскрытый ключ сверяется с ключом данных); выключен → нужен нынешний код (ошибки идут
   в общий счётчик и паузу). Коды нигде не сохраняются. {ok:true} | {ok:false,reason,...} */
let chg=null;
function abortChange(){if(chg)chg.aborted=true}
async function sameKey(a,b){const t=rnd(16),iv=rnd(12);const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv},a,t);return same(await crypto.subtle.decrypt({name:'AES-GCM',iv},b,ct),t)}
async function changeCode(newCode,proof){
  const k=dataKey;if(!k)return{ok:false,reason:'locked'};
  if(chg)return{ok:false,reason:'busy'};
  if(typeof newCode!=='string'||newCode.length<8)return{ok:false,reason:'short'};
  const tok=chg={aborted:false};
  try{
    const raw0=localStorage.getItem(META);
    let m=getMeta();if(!m||!m.kdf||!m.code)return{ok:false,reason:'error'};
    if(m.face){                                                              // 1а. подтверждение лицом
      if(!proof||proof.face!==true)return{ok:false,reason:'need-face'};
      if(!faceSupported())return{ok:false,reason:'unsupported'};
      let dk2;
      try{
        const s=await getSecret(unb64(m.face.cred),unb64(m.face.prfSalt));
        if(!s)return{ok:false,reason:'no-prf'};
        dk2=await unwrap(m.face.wrap,await faceKey(s));
      }catch(e){return{ok:false,reason:cancelled(e)?'cancel':'face',detail:String(e&&e.name||e)}}
      if(!await sameKey(k,dk2))return{ok:false,reason:'face'};
    }else{                                                                   // 1б. подтверждение нынешним кодом
      if(!proof||typeof proof.code!=='string'||!proof.code)return{ok:false,reason:'need-code'};
      const left=pauseLeft();if(left)return{ok:false,reason:'pause',pause:left,fails:m.fails||0};
      let dk2;
      try{dk2=await unwrap(m.code,await codeKey(proof.code,unb64(m.kdf.salt),m.kdf.iter))}
      catch(e){
        m=getMeta()||m;const fails=(m.fails||0)+1;m.fails=fails;m.until=fails>=5?Date.now()+delaySec(fails)*1000:0;
        try{setMeta(m)}catch(e2){}
        return{ok:false,reason:'code',fails,pause:fails>=5?delaySec(fails):0};
      }
      if(!await sameKey(k,dk2))return{ok:false,reason:'code'};
    }
    if(tok.aborted||dataKey!==k)return{ok:false,reason:'aborted'};
    const salt=rnd(16),w=await wrap(k,await codeKey(newCode,salt,ITER));      // 2. новая обёртка
    const back=await unwrap(w,await codeKey(newCode,unb64(b64(salt)),ITER)); // раскрыть её новым кодом так же, как при входе
    if(!await sameKey(k,back))return{ok:false,reason:'error'};
    if(tok.aborted||dataKey!==k)return{ok:false,reason:'aborted'};            // 3. одна запись в самом конце (без await между проверкой и записью)
    const cur=localStorage.getItem(META);if(cur!==raw0)return{ok:false,reason:'changed'};
    const nm=JSON.parse(cur);nm.kdf={salt:b64(salt),iter:ITER};nm.code=w;nm.fails=0;nm.until=0;     // face и остальное не трогаем
    try{localStorage.setItem(META,JSON.stringify(nm))}
    catch(e){try{if(localStorage.getItem(META)!==raw0)localStorage.setItem(META,raw0)}catch(e2){}return{ok:false,reason:'storage'}}
    return{ok:true};
  }catch(e){return{ok:false,reason:'error',detail:String(e&&e.name||e)}}
  finally{if(chg===tok)chg=null}
}

/* ---------- зашифрованные записи в localStorage ---------- */
/* put: шифрует сразу, пишет только если за это время не записана более новая версия — последняя всегда побеждает */
async function put(name,text){
  const k=dataKey;if(!k)throw new Error('заперто');
  const my=(seq[name]=(seq[name]||0)+1),iv=rnd(12);
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(name)},k,enc.encode(text));
  if(my<(written[name]||0))return false;
  written[name]=my;
  localStorage.setItem(NS+name,JSON.stringify({v:2,iv:b64(iv),ct:b64(ct)}));
  return true;
}
async function get(name){
  const k=dataKey;if(!k)throw new Error('заперто');
  const raw=localStorage.getItem(NS+name);if(raw==null)return null;
  const o=JSON.parse(raw);
  return dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(o.iv),additionalData:enc.encode(name)},k,unb64(o.ct)));
}
const rawBlob=name=>localStorage.getItem(NS+name);
const has=name=>localStorage.getItem(NS+name)!=null;
const remove=name=>localStorage.removeItem(NS+name);
function keys(prefix){const r=[];for(let i=0;i<localStorage.length;i++){const n=localStorage.key(i);if(n&&n.indexOf(NS+prefix)===0)r.push(n.slice(NS.length))}return r.sort()}
function putRawBlob(name,raw){localStorage.setItem(NS+name,raw)}       // для копии зашифрованного блока как есть

/* ---------- копия-файл: те же обёртки, что у хранилища (запасной код), данные закрыты ключом данных ----------
   Файл самодостаточен: в нём соль, число повторов и обёртка ключа под кодом + зашифрованное состояние.
   Восстановить можно только зная запасной код (на любом устройстве). Face ID в файл не попадает. */
async function sealCopy(text){
  const k=dataKey,m=getMeta();if(!k||!m)throw new Error('заперто');
  const iv=rnd(12);
  const ct=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('copy')},k,enc.encode(text));
  return{app:'karman',v:2,kdf:m.kdf,code:m.code,iv:b64(iv),ct:b64(ct)};
}
/* {ok:true,text} | {ok:false,reason:'format'|'code'} */
async function openCopy(o,code){
  if(!o||o.app!=='karman'||o.v!==2||!o.kdf||typeof o.kdf.salt!=='string'||!Number.isInteger(o.kdf.iter)||o.kdf.iter<1000||o.kdf.iter>5000000||!o.code||typeof o.code.iv!=='string'||typeof o.code.ct!=='string'||typeof o.iv!=='string'||typeof o.ct!=='string')return{ok:false,reason:'format'};
  try{
    const wk=await codeKey(code,unb64(o.kdf.salt),o.kdf.iter),dk=await unwrap(o.code,wk);
    return{ok:true,text:dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(o.iv),additionalData:enc.encode('copy')},dk,unb64(o.ct)))};
  }catch(e){return{ok:false,reason:'code'}}
}
/* служебные данные замка для файла «испорченных» копий: только соль и обёртка под кодом, без Face ID и счётчиков */
function metaForFile(){const m=getMeta();return m?{kdf:m.kdf,code:m.code}:null}

/* ---------- проверка телефона (без личных данных) ---------- */
async function diag(){
  const r={};
  r.host=location.hostname;
  r.secure=!!window.isSecureContext;
  r.standalone=!!(navigator.standalone||(window.matchMedia&&matchMedia('(display-mode: standalone)').matches));
  r.webauthn=!!(window.PublicKeyCredential&&navigator.credentials);
  try{r.platform=r.webauthn&&PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable():false}catch(e){r.platform=false}
  r.subtle=!!(window.crypto&&crypto.subtle);
  try{
    const k=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const t=rnd(32),iv=rnd(12);
    r.aes=same(await crypto.subtle.decrypt({name:'AES-GCM',iv},k,await crypto.subtle.encrypt({name:'AES-GCM',iv},k,t)),t);
  }catch(e){r.aes=false}
  try{const t0=performance.now();await codeKey('проверка-кода',rnd(16),ITER);r.pbkdf2ms=Math.round(performance.now()-t0);r.pbkdf2=true}catch(e){r.pbkdf2=false;r.pbkdf2ms=0}
  try{const k=NS+'probe',v=b64(rnd(24));localStorage.setItem(k,v);r.storage=localStorage.getItem(k)===v;localStorage.removeItem(k)}catch(e){r.storage=false}
  return r;
}
/* проба Face ID на временном ключе (в хранилище ничего не остаётся). Вызывается кнопкой — покажет запрос Face ID */
async function faceTest(){
  const r={created:false,prfCreate:false,prfLogin:false,stable:false,reason:''};
  if(!faceSupported()){r.reason='unsupported';return r}
  const prfSalt=rnd(32);
  try{
    const c=await createCred(prfSalt);r.created=true;r.prfCreate=!!(c.first||c.enabled);
    const s1=await getSecret(c.id,prfSalt);r.prfLogin=!!s1;
    if(s1){const s2=c.first?c.first:await getSecret(c.id,prfSalt);r.stable=!!(s2&&same(s1,s2))}
  }catch(e){r.reason=cancelled(e)?'cancel':'error';r.detail=String(e&&e.name||e)}
  return r;
}

window.Vault={hasMeta,isOpen,hasFace,pauseLeft,setup,unlockCode,unlockFace,lock,enableFace,disableFace,changeCode,abortChange,faceSupported,
  put,get,has,remove,keys,rawBlob,putRawBlob,sealCopy,openCopy,metaForFile,diag,faceTest,ITER};
})();
