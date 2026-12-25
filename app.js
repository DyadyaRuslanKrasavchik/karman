/* «Карман» — личный учёт трат. Без библиотек и без сети. Данные — только в localStorage этого устройства (ключ karman:v1).
   Личные суммы в код не вшиты: историю грузят из файла (Настройки → Загрузить историю). */
(function(){
'use strict';
const KEY='karman:v1', KEY_PREV='karman:v1:prev';
const MONTHS=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
const MON3=['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];
const PALETTE=['#4fd1a5','#5fa8f5','#b48cf2','#f2799b','#f0b85a','#f08a5d','#7bd35f','#4fc3d1','#d1d14f','#c97ad1','#8fa69f','#ff7a6e'];
const KINDS=['расход','доход','перевод'];

const $=(s,r)=>(r||document).querySelector(s);
const $$=(s,r)=>Array.from((r||document).querySelectorAll(s));
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=n=>String(Math.round(Math.abs(n))).replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0');
const money=n=>(n<0?'−':'')+fmt(n)+'\u00a0₸';
const pad2=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());
const today=()=>ymd(new Date());
const curMonth=()=>today().slice(0,7);
const mLabel=m=>MONTHS[+m.slice(5)-1]+' '+m.slice(0,4);
const mShift=(m,k)=>{const y=+m.slice(0,4),mo=+m.slice(5)-1+k;const d=new Date(y,mo,1);return d.getFullYear()+'-'+pad2(d.getMonth()+1)};
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const isInt=n=>Number.isInteger(n)&&n>=0&&n<=1e11;
const isDate=s=>{if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10));return ymd(d)===s};
const isMonth=s=>typeof s==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const str=(s,n)=>String(s==null?'':s).slice(0,n);

/* ---------- данные ---------- */
const DEF_CATS=[['Подарки',170000],['Еда вне дома',170000],['Кредит',100000],['Покупки',60000],['Развлечения',60000],['Здоровье',120000],['Автомобиль',40000],['Бензин',50000],['Дом. хоз-во',30000],['10%',0]];
function defaults(){
  return {v:1,
    cats:DEF_CATS.map((c,i)=>({id:'c'+(i+1),name:c[0],kind:'расход',color:PALETTE[i%PALETTE.length],limit:c[1],hidden:false}))
      .concat([{id:'i1',name:'Доход',kind:'доход',color:'#4fd1a5',limit:0,hidden:false}]),
    accounts:[{id:'a1',name:'Кошелек',start:0,hidden:false}],
    records:[],history:[],histInfo:null};
}
/* Проверка и нормализация данных (для загрузки и для файла копии). Возвращает {ok,data} или {ok:false,err}. */
function validateState(d){
  if(!d||typeof d!=='object'||Array.isArray(d))return{ok:false,err:'это не файл данных «Карман»'};
  if(!Array.isArray(d.cats)||!Array.isArray(d.accounts)||!Array.isArray(d.records)||!Array.isArray(d.history))return{ok:false,err:'нет списков категорий, счетов, записей или истории'};
  if(d.cats.length>200||d.accounts.length>50||d.records.length>200000||d.history.length>50000)return{ok:false,err:'слишком много данных'};
  const out={v:1,cats:[],accounts:[],records:[],history:[],histInfo:null};
  const ids=new Set();
  for(const c of d.cats){
    if(!c||typeof c.id!=='string'||!c.id||typeof c.name!=='string'||!c.name.trim()||!['расход','доход'].includes(c.kind)||ids.has(c.id))return{ok:false,err:'испорчена категория'};
    if(!isInt(c.limit||0))return{ok:false,err:'неверный лимит категории'};
    ids.add(c.id);
    out.cats.push({id:str(c.id,40),name:str(c.name,40),kind:c.kind,color:/^#[0-9a-fA-F]{6}$/.test(c.color)?c.color:'#8fa69f',limit:c.limit||0,hidden:!!c.hidden});
  }
  const aids=new Set();
  for(const a of d.accounts){
    if(!a||typeof a.id!=='string'||!a.id||typeof a.name!=='string'||!a.name.trim()||aids.has(a.id)||!Number.isInteger(a.start||0)||Math.abs(a.start||0)>1e11)return{ok:false,err:'испорчен счёт'};
    aids.add(a.id);out.accounts.push({id:str(a.id,40),name:str(a.name,40),start:a.start||0,hidden:!!a.hidden});
  }
  if(!out.accounts.length)return{ok:false,err:'нет ни одного счёта'};
  const rids=new Set();
  for(const r of d.records){
    if(!r||typeof r.id!=='string'||rids.has(r.id)||!KINDS.includes(r.kind)||!Number.isInteger(r.amount)||r.amount<=0||r.amount>1e11||!isDate(r.date)||!aids.has(r.acc))return{ok:false,err:'испорчена запись'};
    if(r.kind==='перевод'){if(!aids.has(r.acc2)||r.acc2===r.acc)return{ok:false,err:'испорчен перевод'}}
    else if(!ids.has(r.cat))return{ok:false,err:'запись с неизвестной категорией'};
    rids.add(r.id);
    out.records.push({id:r.id,kind:r.kind,amount:r.amount,cat:r.kind==='перевод'?'':r.cat,acc:r.acc,acc2:r.kind==='перевод'?r.acc2:'',date:r.date,note:str(r.note,200)});
  }
  const h=checkHistory(d.history);if(!h.ok)return h;
  out.history=h.rows;out.histInfo=histInfo(h.rows,d.histInfo&&d.histInfo.loaded);
  return{ok:true,data:out};
}
function checkHistory(arr){
  if(!Array.isArray(arr))return{ok:false,err:'история должна быть списком'};
  if(arr.length>50000)return{ok:false,err:'слишком много строк'};
  const rows=[];
  for(const x of arr){
    if(!x||typeof x!=='object')return{ok:false,err:'неверная строка истории'};
    /* два вида строк: файл истории (месяц, вид, категория, сумма, точно) и внутренний (m, kind, cat, sum, exact) */
    const internal=x.m!==undefined;
    const m=internal?x.m:x['месяц'],kind=internal?x.kind:x['вид'],cat=internal?x.cat:x['категория'],sum=internal?x.sum:x['сумма'];
    const exact=internal?x.exact===true:x['точно']==='да';
    const okExact=internal?typeof x.exact==='boolean':['да','до тысячи'].includes(x['точно']);
    if(!isMonth(m)||!['расход','доход'].includes(kind)||typeof cat!=='string'||!cat.trim()||cat.length>40||!isInt(sum)||!okExact)return{ok:false,err:'неверная строка истории'+(isMonth(m)?' ('+m+')':'')};
    rows.push({m,kind,cat:cat.trim(),sum,exact});
  }
  return{ok:true,rows};
}
function histInfo(rows,loaded){
  if(!rows.length)return null;
  const ms=rows.map(r=>r.m).sort();
  return{count:rows.length,from:ms[0],to:ms[ms.length-1],loaded:loaded||today()};
}
/* служебные данные вне основного состояния: дата последней копии, какие испорченные копии уже сохранены файлом */
const META=KEY+':meta';
function meta(){try{return JSON.parse(localStorage.getItem(META)||'{}')||{}}catch(e){return{}}}
function setMeta(o){try{localStorage.setItem(META,JSON.stringify(Object.assign(meta(),o)))}catch(e){}}
/* Всё содержимое (записи, история, названия) лежит в localStorage только зашифрованным — см. vault.js.
   Старые ключи karman:v1, :prev, :broken* — открытый текст прежних версий: при первом входе переносятся в шифрованное хранилище. */
/* испорченные данные при запуске: сохраняем под своим именем (в хранилище, зашифрованными); каждая новая порча — отдельная копия, прежние не затираются */
function brokenKeys(){return Vault.keys('broken')}
function nextBrokenName(){let key='broken',n=1;while(Vault.has(key)){n++;key='broken:'+n}return key}
async function keepBroken(raw){
  try{
    if(raw==null)return;
    for(const k of brokenKeys()){try{if(await Vault.get(k)===raw)return}catch(e){}}      // такая копия уже есть
    await Vault.put(nextBrokenName(),raw);
  }catch(e){throw e}
}
let S=null;                        // состояние в памяти — только пока открыто
/* прочитать состояние после входа */
async function loadState(){
  let raw=null,blobFailed=false;
  try{raw=await Vault.get('data')}catch(e){blobFailed=true}
  if(blobFailed){                                    // блок не расшифровался: оставляем его как есть копией и стартуем пустыми
    Vault.putRawBlob(nextBrokenName(),Vault.rawBlob('data'));      // не удалось сохранить копию — не открываем, чтобы не затереть (см. afterUnlock)
    S=defaults();return;
  }
  if(raw==null){S=defaults();return}
  try{const v=validateState(JSON.parse(raw));if(v.ok){S=v.data;return}}catch(e){}
  await keepBroken(raw);
  S=defaults();
}
/* перенос открытых данных прежних версий в шифрованное хранилище: записать, прочитать обратно, сверить — и только потом убрать открытую версию */
async function migrateLegacy(){
  const jobs=[];
  const d=localStorage.getItem(KEY);if(d!=null)jobs.push([KEY,Vault.has('data')?nextBrokenName():'data']);
  const p=localStorage.getItem(KEY_PREV);if(p!=null)jobs.push([KEY_PREV,Vault.has('prev')?nextBrokenName():'prev']);
  const bs=[];for(let i=0;i<localStorage.length;i++){const n=localStorage.key(i);if(n&&n.indexOf(KEY+':broken')===0)bs.push(n)}
  for(const n of bs.sort()){let name=n.slice(KEY.length+1);if(Vault.has(name))name=nextBrokenName();jobs.push([n,name])}
  let moved=0;
  for(const [plainKey,name] of jobs){
    const raw=localStorage.getItem(plainKey);if(raw==null)continue;
    await Vault.put(name,raw);
    if(await Vault.get(name)===raw){localStorage.removeItem(plainKey);moved++}
  }
  return moved;
}
let idx=null;
/* сохранение: шифруется сразу, пишется последняя версия; ожидающие записи можно дождаться через flush() */
const pendingSaves=new Set();let saveFailed=false;
function save(){
  idx=null;
  if(!S||!Vault.isOpen())return;
  const p=Vault.put('data',JSON.stringify(S)).catch(()=>{saveFailed=true;toast('Не удалось сохранить: память браузера заполнена')});
  pendingSaves.add(p);p.then(()=>pendingSaves.delete(p),()=>pendingSaves.delete(p));
}
const flush=()=>Promise.all(Array.from(pendingSaves));

/* ---------- сводные суммы (история + записи) ---------- */
function build(){
  const mm=new Map();
  const get=m=>{let o=mm.get(m);if(!o){o={exp:{},inc:{},hasExp:false,hasInc:false};mm.set(m,o)}return o};
  const add=(m,kind,name,sum,exact)=>{
    const o=get(m),t=kind==='расход'?o.exp:o.inc;
    const e=t[name]||(t[name]={s:0,a:false});e.s+=sum;if(!exact)e.a=true;
    if(kind==='расход')o.hasExp=true;else o.hasInc=true;
  };
  for(const h of S.history)add(h.m,h.kind,h.cat,h.sum,h.exact);
  const cn=id=>{const c=S.cats.find(x=>x.id===id);return c?c.name:'?'};
  for(const r of S.records){if(r.kind==='перевод')continue;add(r.date.slice(0,7),r.kind,cn(r.cat),r.amount,true)}
  return mm;
}
function index(){if(!idx)idx=build();return idx}
/* сумма за месяц: {s, a(≈), has} ; name — одна категория или null */
function mSum(m,kind,name){
  const o=index().get(m);if(!o)return{s:0,a:false,has:false};
  const t=kind==='расход'?o.exp:o.inc;
  if(name!=null){const e=t[name];return e?{s:e.s,a:e.a,has:true}:{s:0,a:false,has:kind==='расход'?o.hasExp:o.hasInc}}
  let s=0,a=false;for(const k in t){s+=t[k].s;if(t[k].a)a=true}
  return{s,a,has:kind==='расход'?o.hasExp:o.hasInc};
}
function allMonths(){return Array.from(index().keys()).sort()}
function balance(a){
  let b=a.start||0;
  for(const r of S.records){
    if(r.kind==='расход'&&r.acc===a.id)b-=r.amount;
    else if(r.kind==='доход'&&r.acc===a.id)b+=r.amount;
    else if(r.kind==='перевод'){if(r.acc===a.id)b-=r.amount;if(r.acc2===a.id)b+=r.amount}
  }
  return b;
}
const catById=id=>S.cats.find(c=>c.id===id);
const accById=id=>S.accounts.find(a=>a.id===id);
const visCats=kind=>S.cats.filter(c=>c.kind===kind&&!c.hidden);

/* ---------- мелочи интерфейса ---------- */
let toastT=null;
function toast(msg,btn,fn){
  const t=$('#toast');t.innerHTML='<span>'+esc(msg)+'</span>'+(btn?'<button data-t="1">'+esc(btn)+'</button>':'');t.hidden=false;
  if(btn)$('button',t).onclick=()=>{t.hidden=true;fn&&fn()};
  clearTimeout(toastT);toastT=setTimeout(()=>{t.hidden=true},btn?7000:3500);
}
function sheet(html,full){stopHold();Vault.abortChange();$('#toast').hidden=true;const sh=$('#sheet');sh.className='sheet'+(full?' full':'');sh.innerHTML='<div class="sc">'+html+'</div>';sh.hidden=false;document.body.classList.add('noFab')}
function closeSheet(){stopHold();Vault.abortChange();const sh=$('#sheet');sh.hidden=true;sh.innerHTML='';document.body.classList.remove('noFab');adState=null;if(askResolve){const f=askResolve;askResolve=null;f(null)}}

/* масштаб двумя пальцами и двойным касанием отключён.
   Двойное касание гасим ТОЛЬКО на пустых местах: у кнопок, полей и ссылок масштаба и так нет (touch-action:manipulation),
   а гасить там touchend нельзя — iPhone теряет click у каждого быстрого нажатия (так пропадали цифры суммы). */
['gesturestart','gesturechange','gestureend'].forEach(e=>document.addEventListener(e,ev=>ev.preventDefault(),{passive:false}));
let lastTouch=0;
document.addEventListener('touchend',ev=>{
  const n=Date.now(),t=ev.target;
  if(n-lastTouch<350&&!(t.closest&&t.closest('button,[data-act],[data-go],input,select,textarea,label,a,summary')))ev.preventDefault();
  lastTouch=n;
},{passive:false});
document.addEventListener('touchstart',()=>{},{passive:true});           // чтобы :active (отклик на нажатие) работал и на iPhone
document.addEventListener('touchmove',ev=>{if(ev.touches&&ev.touches.length>1)ev.preventDefault()},{passive:false});
document.addEventListener('wheel',ev=>{if(ev.ctrlKey)ev.preventDefault()},{passive:false});
/* цифровая клавиатура: цифра засчитывается сразу по касанию (pointerdown), следующий click от этого же касания не считается второй раз;
   click без касания (клавиатура, VoiceOver) работает как раньше; каждый палец — свой pointerId, второй палец засчитывается до отпускания первого */
function padKeyOf(ev){return ev.target&&ev.target.closest?ev.target.closest('.pad button[data-act="key"]'):null}
document.addEventListener('pointerdown',ev=>{
  const b=padKeyOf(ev);if(!b||!adState)return;
  if(ev.pointerType==='mouse'&&ev.button!==0)return;
  clearTimeout(b.__pdT);b.__pd=1;b.__pid=ev.pointerId;b.classList.add('pr');
  keyPress(b.dataset.k);
  if(b.dataset.k==='⌫')startHold(b,ev.pointerId);
},{passive:true});
/* стирание удержанием: касание стирает один знак сразу; через 450 мс знаки стираются сами по одному за 70 мс.
   Таймер один на всё приложение (startHold сначала гасит прежний). Стоп: отпускание/отмена касания, уход пальца с кнопки,
   сворачивание, замок, закрытие или перерисовка окна записи, пустая сумма. */
let holdT1=0,holdT2=0,holdPid=null,holdBtn=null;
function stopHold(){clearTimeout(holdT1);clearInterval(holdT2);holdT1=holdT2=0;holdPid=null;holdBtn=null}
function holdTick(){
  if(!adState||!holdBtn||!holdBtn.isConnected||!adState.digits){stopHold();return}
  keyPress('⌫');
  if(!adState.digits)stopHold();
}
function startHold(b,pid){
  stopHold();holdPid=pid;holdBtn=b;
  holdT1=setTimeout(()=>{holdT1=0;if(holdPid===null)return;holdTick();if(holdPid!==null)holdT2=setInterval(holdTick,70)},450);
}
document.addEventListener('pointermove',ev=>{       // палец ушёл за кнопку (касание держит захват, поэтому pointerleave не приходит)
  if(holdPid===null||ev.pointerId!==holdPid)return;
  const r=holdBtn&&holdBtn.getBoundingClientRect();
  if(!r||ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)stopHold();
},{passive:true});
document.addEventListener('pointerleave',ev=>{if(holdPid!==null&&ev.target===holdBtn)stopHold()},true);
document.addEventListener('contextmenu',ev=>{if(ev.target.closest&&ev.target.closest('.pad'))ev.preventDefault()});     // долгое нажатие: без меню и лупы
document.addEventListener('selectstart',ev=>{if(ev.target.closest&&ev.target.closest('.pad'))ev.preventDefault()});
window.addEventListener('blur',stopHold);
function padRelease(ev){
  if(holdPid!==null&&ev.pointerId===holdPid)stopHold();
  document.querySelectorAll('.pad button.pr').forEach(b=>{
    if(b.__pid!==ev.pointerId)return;
    b.classList.remove('pr');clearTimeout(b.__pdT);b.__pdT=setTimeout(()=>{b.__pd=0},600);    // click придёт сразу после отпускания; не пришёл — флаг сбрасывается
  });
}
document.addEventListener('pointerup',padRelease,{passive:true});
document.addEventListener('pointercancel',padRelease,{passive:true});
let ignoreUntil=0;       // после сохранения записи ещё 350 мс гасим клики: второе касание не должно попасть в то, что под закрывшимся окном

/* ---------- экраны ---------- */
const views={};
let view='home', month=curMonth();
const ST={mode:'month',sm:null,sy:null,cat:null};   // состояние статистики
function go(v){view=v;render()}
/* заметное сообщение над экраном: испорченные данные при запуске (напоминание «Сохраните копию» убрано по просьбе владельца) */
let bannerHidden=false;
function banners(){
  let h='';
  const saved=meta().brokenSaved||[],bk=brokenKeys(),unsaved=bk.filter(k=>!saved.includes(k));
  if(unsaved.length&&!bannerHidden)h+='<div class="banner err"><b>Данные не прочитались, копия сохранена.</b><div class="small">Приложение открылось пустым. Прежние данные лежат в памяти браузера (копий: '+unsaved.length+'). Сохраните их файлом.</div><div class="row" style="margin-top:8px"><button data-act="saveBroken">Сохранить копию файлом</button><button class="ghost" data-act="hideBanner">Скрыть</button></div></div>';
  return h;
}
const fdate=d=>d.slice(8,10)+'.'+d.slice(5,7)+'.'+d.slice(0,4);
function render(){
  if(!S)return;
  $$('#nav button').forEach(b=>b.classList.toggle('on',b.dataset.go===view));
  document.body.classList.toggle('noFab',view==='settings'&&false);
  const f=views[view];$('#view').innerHTML=banners()+(f?f():'');
  const kept=window.App&&App.afterRender?App.afterRender(view):false;     // true — экран сам вернул страницу на прежнее место (Статистика: нажатие на столбик)
  if(!kept)window.scrollTo(0,0);
}
const recSort=(a,b)=>a.date<b.date?1:a.date>b.date?-1:(a.id<b.id?1:-1);

views.home=function(){
  const exp=mSum(month,'расход'),inc=mSum(month,'доход');
  const past=month<curMonth();
  const empty=!exp.has&&!inc.has;
  const nodata='<span class="muted" style="font-size:1rem">нет данных</span>';
  const val=(x,sign)=>x.has?(x.a?'≈\u00a0':'')+money(x.s):(past?nodata:money(0));
  let diff;
  if(exp.has&&inc.has){const d=inc.s-exp.s;diff='<span class="'+(d<0?'bad':'good')+'">'+((exp.a||inc.a)?'≈\u00a0':'')+(d>0?'+':'')+money(d)+'</span>'}
  else diff='<span class="muted" style="font-size:1rem">—</span>';
  let h='<div class="mhead"><button data-act="mprev" aria-label="Предыдущий месяц">‹</button><div class="mt">'+esc(mLabel(month))+'</div><button data-act="mnext" aria-label="Следующий месяц">›</button></div>';
  h+='<div class="sum3"><div class="c big"><div class="lab">Потрачено</div><div class="val">'+val(exp)+'</div></div>'
    +'<div class="c"><div class="lab">Пришло</div><div class="val" style="font-size:1.15rem">'+val(inc)+'</div></div>'
    +'<div class="c"><div class="lab">Разница</div><div class="val" style="font-size:1.15rem">'+diff+'</div></div></div>';
  h+='<h2>Категории</h2><div class="tiles">';
  for(const c of visCats('расход')){
    const x=mSum(month,'расход',c.name);
    let bar='';
    if(c.limit>0&&x.has){const p=x.s/c.limit*100;bar='<div class="lim '+(p>100?'o':p>80?'w':'')+'"><i style="width:'+Math.min(100,p).toFixed(1)+'%"></i></div>'}
    else if(c.limit>0)bar='<div class="lim"><i style="width:0"></i></div>';
    h+='<button class="tile" data-act="cat" data-id="'+esc(c.id)+'"><div class="tn"><span class="dot" style="background:'+esc(c.color)+'"></span>'+esc(c.name)+'</div>'
      +'<div class="ts">'+(x.has?(x.a?'≈\u00a0':'')+money(x.s):(past?'<span class="muted" style="font-size:.9rem;font-weight:400">нет данных</span>':money(0)))+'</div>'
      +(c.limit>0?'<div class="tl">лимит '+fmt(c.limit)+'</div>':'<div class="tl">&nbsp;</div>')+bar+'</button>';
  }
  /* суммы в скрытых категориях и в категориях из истории, которых нет в списке, — бледными плитками, чтобы плитки сходились с «Потрачено» */
  const shown=new Set(visCats('расход').map(c=>c.name));
  const mo=index().get(month);
  if(mo)for(const name of Object.keys(mo.exp)){
    if(shown.has(name))continue;
    const x=mSum(month,'расход',name),hc=S.cats.find(c=>c.kind==='расход'&&c.name===name);
    h+='<button class="tile pale" data-act="cat" data-name="'+esc(name)+'"><div class="tn"><span class="dot" style="background:'+esc(hc?hc.color:'#8fa69f')+'"></span>'+esc(name)+'</div>'
      +'<div class="ts">'+(x.a?'≈\u00a0':'')+money(x.s)+'</div><div class="tl">'+(hc?'скрыта':'нет в списке')+'</div></button>';
  }
  h+='</div><h2>Последние записи</h2>';
  const recs=S.records.slice().sort(recSort).slice(0,12);
  if(!recs.length)h+='<div class="empty">Записей пока нет. Нажмите «+», чтобы внести трату.</div>';
  for(const r of recs)h+=recRow(r);
  return h;
};
function recRow(r){
  let name,color='#8fa69f',sign='',cls='';
  if(r.kind==='перевод'){name='Перевод: '+esc((accById(r.acc)||{name:'?'}).name)+' → '+esc((accById(r.acc2)||{name:'?'}).name)}
  else{const c=catById(r.cat)||{name:'?',color:'#8fa69f'};name=esc(c.name);color=c.color;sign=r.kind==='доход'?'+':'−';cls=r.kind==='доход'?' in':''}
  const d=r.date.slice(8,10)+'.'+r.date.slice(5,7)+'.'+r.date.slice(0,4);
  return '<button class="rec" data-act="edit" data-id="'+esc(r.id)+'"><span class="dot" style="background:'+esc(color)+'"></span><span class="mid"><div class="t1">'+name+(r.note?' · '+esc(r.note):'')+'</div><div class="t2">'+d+' · '+esc((accById(r.acc)||{name:'?'}).name)+'</div></span><span class="am'+cls+'">'+sign+money(r.amount).replace('−','')+'</span></button>';
}

/* ---------- «+»: внести / править запись ---------- */
let adState=null;
function openAdd(rec){
  const acc0=(S.accounts.find(a=>!a.hidden)||S.accounts[0]).id;
  adState=rec?{id:rec.id,kind:rec.kind,digits:String(rec.amount),cat:rec.cat,acc:rec.acc,acc2:rec.acc2,date:rec.date,note:rec.note,edit:true}
            :{kind:'расход',digits:'',cat:null,acc:acc0,acc2:'',date:today(),note:'',edit:false};
  drawAdd();
}
function drawAdd(){
  const a=adState;
  const accs=S.accounts.filter(x=>!x.hidden||x.id===a.acc||x.id===a.acc2);
  const sel=(id,cur)=>'<select id="'+id+'">'+accs.map(x=>'<option value="'+esc(x.id)+'"'+(x.id===cur?' selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select>';
  let h='<div class="sh-top"><button class="x" data-act="close" aria-label="Закрыть">✕</button><div class="seg">'
    +KINDS.map(k=>'<button data-act="kind" data-k="'+k+'" class="'+(a.kind===k?'on':'')+'">'+(k==='расход'?'Расход':k==='доход'?'Доход':'Перевод')+'</button>').join('')+'</div></div>';
  h+='<div class="amt" id="amt"></div>';
  h+='<div class="opts"><div><label>Счёт'+(a.kind==='перевод'?' (откуда)':'')+'</label>'+sel('oacc',a.acc)+'</div><div><label>Дата</label><input type="date" id="odate" value="'+esc(a.date)+'"></div>'
    +'</div>';
  h+='<div class="pad">'+['1','2','3','4','5','6','7','8','9','000','0','⌫'].map(k=>'<button data-act="key" data-k="'+k+'">'+k+'</button>').join('')+'</div>';
  h+='<div class="hint" id="hint"></div><div class="pick" id="pick"></div>';
  h+='<div class="opts" style="margin-top:10px"><div class="w2"><label>Заметка (по желанию)</label><input type="text" id="onote" maxlength="200" autocomplete="off" value="'+esc(a.note)+'" placeholder="например, такси"></div></div>';
  if(a.edit)h+='<div class="row" style="margin-top:12px"><button class="primary" data-act="save">Сохранить</button><button class="danger" data-act="del">Удалить</button></div>';
  sheet(h,true);
  $('#oacc').onchange=e=>{a.acc=e.target.value;if(a.kind==='перевод')drawPick()};
  $('#odate').onchange=e=>{if(isDate(e.target.value))a.date=e.target.value};
  $('#onote').oninput=e=>{a.note=e.target.value};
  updAmt();drawPick();
}
function updAmt(){
  const a=adState;if(!a)return;
  const n=+a.digits||0,el=$('#amt');
  el.textContent=n?fmt(n)+'\u00a0₸':'0\u00a0₸';el.classList.toggle('zero',!n);
  const st=(n>0)+'|'+a.kind+'|'+a.edit;                       // кнопки категорий и подсказку трогаем только когда это меняется, не на каждую цифру
  if(a._st!==st){a._st=st;$$('#pick button').forEach(b=>b.disabled=!n&&!a.edit);
    const hint=$('#hint');if(hint)hint.textContent=n?(a.edit?'Выберите категорию и нажмите «Сохранить»':(a.kind==='перевод'?'Куда перевести — одним касанием':'Категория — одним касанием, и запись сохранится')):'Введите сумму'}}
function drawPick(){
  const a=adState,p=$('#pick');if(!p)return;
  let h='';
  if(a.kind==='перевод'){
    const to=S.accounts.filter(x=>!x.hidden&&x.id!==a.acc);
    if(!to.length)h='<div class="hint" style="grid-column:1/-1">Для перевода нужен второй счёт (Настройки → Счета).</div>';
    for(const x of to)h+='<button data-act="pick" data-id="'+esc(x.id)+'" class="'+(a.acc2===x.id?'on':'')+'"><span>'+esc(x.name)+'</span></button>';
  }else{
    for(const c of visCats(a.kind))h+='<button data-act="pick" data-id="'+esc(c.id)+'" class="'+(a.cat===c.id?'on':'')+'"><span class="dot" style="background:'+esc(c.color)+'"></span><span>'+esc(c.name)+'</span></button>';
    const cur=a.cat&&catById(a.cat);if(cur&&cur.hidden&&cur.kind===a.kind)h+='<button data-act="pick" data-id="'+esc(cur.id)+'" class="on"><span class="dot" style="background:'+esc(cur.color)+'"></span><span>'+esc(cur.name)+'</span></button>';
  }
  p.innerHTML=h;a._st=null;updAmt();
}
function keyPress(k){
  const a=adState;if(!a)return;
  if(k==='⌫')a.digits=a.digits.slice(0,-1);
  else if(a.digits.length+k.length<=11)a.digits=(a.digits+k).replace(/^0+/,'');
  updAmt();
}
function commit(){
  const a=adState;if(!a)return false;const n=+a.digits||0;
  if(!n||n>1e11){toast('Введите сумму');return false}
  if(!isDate(a.date))a.date=today();
  if(a.kind==='перевод'){if(!a.acc2||a.acc2===a.acc){toast('Выберите счёт, куда переводим');return false}}
  else if(!a.cat||!catById(a.cat)||catById(a.cat).kind!==a.kind){toast('Выберите категорию');return false}
  const rec={id:a.id||uid(),kind:a.kind,amount:n,cat:a.kind==='перевод'?'':a.cat,acc:a.acc,acc2:a.kind==='перевод'?a.acc2:'',date:a.date,note:(a.note||'').trim().slice(0,200)};
  const i=S.records.findIndex(r=>r.id===rec.id);
  if(i>=0)S.records[i]=rec;else S.records.push(rec);
  save();ignoreUntil=Date.now()+350;
  return rec;
}
function delRecord(id){
  const i=S.records.findIndex(r=>r.id===id);if(i<0)return;
  const [r]=S.records.splice(i,1);save();closeSheet();render();
  toast('Запись удалена','Вернуть',()=>{S.records.push(r);save();render()});
}

/* ---------- копия, история, восстановление ---------- */
async function backupPrev(){try{await Vault.put('prev',JSON.stringify(S))}catch(e){}}
function download(name,text){
  const b=new Blob([text],{type:'application/json'}),u=URL.createObjectURL(b),a=document.createElement('a');
  a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),4000);
}
/* отдать файл: на iPhone — «Поделиться» (сохранить в «Файлы»), если доступно; иначе обычное скачивание.
   Возвращает 'done' или 'cancel' (человек закрыл окно «Поделиться») */
async function deliver(name,text){
  const file=new File([text],name,{type:'application/json'});
  if(navigator.canShare&&navigator.share){
    let can=false;try{can=navigator.canShare({files:[file]})}catch(e){}
    if(can){
      try{await navigator.share({files:[file],title:name});return 'done'}
      catch(e){if(e&&e.name==='AbortError')return 'cancel'}   // другая ошибка — скачиваем обычным способом
    }
  }
  download(name,text);return 'done';
}
/* окно ввода запасного кода (для восстановления из копии). Возвращает код или null */
let askResolve=null;
function askCode(title,text){
  return new Promise(res=>{
    sheet('<div class="sh-top"><button class="x" data-act="close" aria-label="Закрыть">✕</button><div style="flex:1;font-weight:700">'+esc(title)+'</div></div><p class="small muted">'+esc(text)+'</p>'
      +'<div class="field"><label>Запасной код</label><input type="text" id="askc" class="codefield" name="k0" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></div>'
      +'<div class="row"><button class="primary" id="askok">Продолжить</button></div>',false);
    const inp=$('#askc');setTimeout(()=>{try{inp.focus()}catch(e){}},50);
    const done=v=>{askResolve=null;closeSheet();res(v)};
    askResolve=done;
    $('#askok').onclick=()=>done(inp.value||null);
    inp.onkeydown=e=>{if(e.key==='Enter')done(inp.value||null)};
  });
}
/* копия-файл: состояние закрыто ключом данных, ключ — под запасным кодом (те же обёртки); открыть можно только кодом */
async function saveCopy(){
  const d=new Date(),name='karman-kopiya-'+ymd(d)+'-'+pad2(d.getHours())+pad2(d.getMinutes())+'.json';
  let sealed;try{sealed=await Vault.sealCopy(JSON.stringify(S))}catch(e){toast('Не удалось закрыть копию кодом. Копия не сохранена.');return}
  const r=await deliver(name,JSON.stringify(Object.assign({saved:d.toISOString()},sealed)));
  if(r==='cancel'){toast('Копия не сохранена: вы закрыли окно');return}
  setMeta({lastCopy:today()});
  if(view==='home'||view==='settings')render();
  toast('Копия сохранена: '+name);
}
/* сохранить файлом испорченные данные, найденные при запуске (зашифрованные блоки как есть + обёртка кода: расшифровать можно только кодом) */
async function saveBroken(){
  const ks=brokenKeys();if(!ks.length){toast('Сохранённых испорченных данных нет');return}
  const d=new Date(),name='karman-isporcheno-'+ymd(d)+'-'+pad2(d.getHours())+pad2(d.getMinutes())+'.json';
  const copies=ks.map(k=>({name:k,blob:Vault.rawBlob(k)}));
  const r=await deliver(name,JSON.stringify({app:'karman-broken',v:2,saved:d.toISOString(),vault:Vault.metaForFile(),copies}));
  if(r==='cancel'){toast('Файл не сохранён: вы закрыли окно');return}
  setMeta({brokenSaved:ks});render();toast('Файл сохранён: '+name);
}
function readFile(file,cb){
  if(!file)return;
  if(file.size>30*1024*1024){toast('Файл слишком большой');return}
  const r=new FileReader();r.onload=()=>{let j;try{j=JSON.parse(String(r.result))}catch(e){toast('Файл не читается: это не JSON. Данные целы.');return}cb(j)};
  r.onerror=()=>toast('Файл не открылся. Данные целы.');r.readAsText(file);
}
async function restoreFrom(j){
  if(!j||typeof j!=='object'||j.app!=='karman'){toast('Это не копия приложения «Карман». Данные целы.');return}
  if(j.v!==2){toast('Копия старого образца (без кода) не принимается. Данные целы.');return}
  if(!j.kdf||!j.code||typeof j.ct!=='string'){toast('Копия испорчена. Данные целы.');return}
  const code=await askCode('Восстановление из копии','Введите запасной код, которым закрыта копия.');
  if(!code)return;
  const r=await Vault.openCopy(j,code);
  if(!r.ok){toast(r.reason==='code'?'Неверный код или копия повреждена. Данные целы.':'Копия испорчена. Данные целы.');return}
  let st;try{st=JSON.parse(r.text)}catch(e){toast('Копия испорчена. Данные целы.');return}
  const v=validateState(st);
  if(!v.ok){toast('Копия испорчена: '+v.err+'. Данные целы.');return}
  if(!confirm('Заменить все текущие данные данными из копии? Перед заменой будет сделана автоматическая копия.'))return;
  await backupPrev();S=v.data;save();month=curMonth();render();toast('Восстановлено из копии','Отменить',()=>undoReplace(false));
}
async function loadHistory(j){
  const rows=Array.isArray(j)?j:(j&&j.app==='karman-history'?j.history:null);
  if(!rows){toast('Это не файл истории. Данные целы.');return}
  const h=checkHistory(rows);
  if(!h.ok){toast('Файл истории отклонён: '+h.err+'. Данные целы.');return}
  if(!confirm('Загрузить историю ('+h.rows.length+' строк)? Прежняя история будет заменена целиком, записи не изменятся.'))return;
  await backupPrev();S.history=h.rows;S.histInfo=histInfo(h.rows);save();render();toast('История загружена: '+h.rows.length+' строк','Отменить',()=>undoReplace(false));
}
/* «Вернуть прежнее состояние» — обмен: текущее состояние становится «прежним», чтобы и возврат можно было отменить */
async function undoReplace(ask){
  let raw=null,v=null;
  try{raw=await Vault.get('prev');if(raw==null){toast('Нечего возвращать');return}v=validateState(JSON.parse(raw))}catch(e){}
  if(!v||!v.ok){toast('Прежнее состояние не читается. Текущие данные целы.');return}
  if(ask&&!confirm('Сейчас записей: '+S.records.length+', после возврата будет: '+v.data.records.length+'. Текущее состояние сохранится на место прежнего — возврат можно будет отменить. Вернуть?'))return;
  const cur=JSON.stringify(S);
  S=v.data;save();
  try{await Vault.put('prev',cur)}catch(e){}
  render();toast('Состояние возвращено','Отменить',()=>undoReplace(false));
}
async function wipe(){
  if(!confirm('Стереть ВСЕ данные приложения на этом устройстве (записи, историю, настройки)? Автоматическая копия останется.'))return;
  await backupPrev();S=defaults();save();month=curMonth();render();toast('Данные стёрты','Отменить',()=>undoReplace(false));
}

/* ---------- настройки ---------- */
views.settings=function(){
  let h='<h1>Настройки</h1>';
  h+='<h2>Категории расходов</h2>'+catList('расход')+'<button class="ghost" style="width:100%" data-act="newcat" data-k="расход">+ Новая категория</button>';
  h+='<h2>Категории доходов</h2>'+catList('доход')+'<button class="ghost" style="width:100%" data-act="newcat" data-k="доход">+ Новая категория дохода</button>';
  h+='<h2>Счета</h2>';
  for(const a of S.accounts)h+='<div class="li'+(a.hidden?' hid':'')+'"><button class="nm" data-act="editacc" data-id="'+esc(a.id)+'">'+esc(a.name)+'<div class="small muted">остаток '+money(balance(a))+'</div></button></div>';
  h+='<button class="ghost" style="width:100%" data-act="newacc">+ Новый счёт</button>';
  let d='';
  d+='<h2>Безопасность</h2><div class="card"><div class="small muted" style="margin-bottom:10px">Все данные в памяти телефона зашифрованы. Вход: '+(Vault.hasFace()?'Face ID и запасной код.':'запасной код.')+' Через минуту в фоне приложение закрывается само.</div>'
    +'<div class="row" style="flex-direction:column;align-items:stretch">'
    +(Vault.faceSupported()?(Vault.hasFace()?'<button data-act="faceOff">Выключить Face ID</button>':'<button class="primary" data-act="faceOn">Включить Face ID</button>'):'<div class="small muted">Face ID здесь недоступен (нужен защищённый сайт, https).</div>')
    +'<button data-act="chcode">Сменить код</button>'
    +'<button data-act="lockNow">Заблокировать сейчас</button><button class="ghost" data-act="checkPhone">Проверка телефона</button></div></div>';
  d+='<h2>Данные</h2><div class="card">';
  const hi=S.histInfo,lc=meta().lastCopy;
  d+='<div class="small muted" style="margin-bottom:10px">'+(hi?'История: '+hi.count+' строк, '+esc(mLabel(hi.from))+' — '+esc(mLabel(hi.to))+'.':'История не загружена.')+' Записей: '+S.records.length+'.<br>'+(lc?'Последняя копия: '+esc(fdate(lc))+'.':'Копию ещё не сохраняли.')+'</div>';
  d+='<div class="row" style="flex-direction:column;align-items:stretch"><button class="primary" data-act="copy">Сохранить копию</button>'
    +'<button data-act="restore">Восстановить из копии</button>'+(brokenKeys().length?'<button class="danger" data-act="saveBroken">Сохранить испорченные данные файлом ('+brokenKeys().length+')</button>':'')+'<button data-act="hist">Загрузить историю</button>'
    +'<button class="ghost" data-act="undoRep">Вернуть состояние до последней замены</button><button class="danger" data-act="wipe">Стереть все данные</button></div>';
  d+='<input type="file" id="fRestore" accept=".json,application/json" hidden><input type="file" id="fHist" accept=".json,application/json" hidden></div>';
  d+='<p class="small muted">Данные хранятся только на этом устройстве. В интернет приложение ничего не отправляет.</p>';
  return '<h1>Настройки</h1>'+d+h.slice(18);
};
function catList(kind){
  const list=S.cats.filter(c=>c.kind===kind);let h='';
  list.forEach((c,i)=>{
    h+='<div class="li'+(c.hidden?' hid':'')+'"><span class="dot" style="background:'+esc(c.color)+'"></span><button class="nm" data-act="editcat" data-id="'+esc(c.id)+'">'+esc(c.name)+(c.limit>0?'<div class="small muted">лимит '+fmt(c.limit)+'</div>':'')+'</button>'
      +'<button class="sm" data-act="up" data-id="'+esc(c.id)+'"'+(i===0?' disabled':'')+' aria-label="Выше">↑</button><button class="sm" data-act="down" data-id="'+esc(c.id)+'"'+(i===list.length-1?' disabled':'')+' aria-label="Ниже">↓</button></div>';
  });
  return h;
}
function moveCat(id,dir){
  const c=catById(id);if(!c)return;
  const same=S.cats.filter(x=>x.kind===c.kind);const i=same.indexOf(c),j=i+dir;if(j<0||j>=same.length)return;
  const a=S.cats.indexOf(same[i]),b=S.cats.indexOf(same[j]);[S.cats[a],S.cats[b]]=[S.cats[b],S.cats[a]];save();render();
}
let edState=null;
function openCat(c,kind){
  edState=c?{id:c.id,name:c.name,color:c.color,limit:c.limit,hidden:c.hidden,kind:c.kind}:{id:null,name:'',color:PALETTE[S.cats.length%PALETTE.length],limit:0,hidden:false,kind};
  let h='<div class="sh-top"><button class="x" data-act="close">✕</button><div style="flex:1;font-weight:700">'+(c?'Категория':'Новая категория')+'</div></div>';
  h+='<div class="field"><label>Название</label><input type="text" id="cn" maxlength="40" autocomplete="off" value="'+esc(edState.name)+'"></div>';
  if(edState.kind==='расход')h+='<div class="field"><label>Лимит в месяц, ₸ (0 — без лимита)</label><input type="number" id="cl" inputmode="numeric" min="0" step="1000" value="'+edState.limit+'"></div>';
  h+='<div class="field"><label>Цвет</label><div class="palette">'+PALETTE.map(p=>'<button data-act="color" data-c="'+p+'" class="'+(p===edState.color?'on':'')+'" style="background:'+p+'" aria-label="Цвет"></button>').join('')+'</div></div>';
  if(c)h+='<div class="field"><label><input type="checkbox" id="ch" style="width:auto;min-height:0" '+(c.hidden?'checked':'')+'> Скрыть (в «+» и на главном экране не показывается, история остаётся)</label></div>';
  h+='<div class="row"><button class="primary" data-act="savecat">Сохранить</button></div>';
  sheet(h,false);
}
function saveCat(){
  const e=edState,name=($('#cn').value||'').trim().slice(0,40);
  if(!name){toast('Введите название');return}
  const limit=e.kind==='расход'?Math.round(+($('#cl').value||0)):0;
  if(!isInt(limit)){toast('Лимит — целое число тенге');return}
  if(S.cats.some(c=>c.kind===e.kind&&c.id!==e.id&&c.name===name)){toast('Такая категория уже есть');return}
  const hid=$('#ch')?$('#ch').checked:false;
  if(e.id){
    const c=catById(e.id);
    if(c.name!==name)for(const h of S.history)if(h.kind===c.kind&&h.cat===c.name)h.cat=name;
    Object.assign(c,{name,color:e.color,limit,hidden:hid});
  }else S.cats.push({id:'c'+uid(),name,kind:e.kind,color:e.color,limit,hidden:false});
  save();closeSheet();render();
}
function openAcc(a){
  edState=a?{id:a.id}:{id:null};
  let h='<div class="sh-top"><button class="x" data-act="close">✕</button><div style="flex:1;font-weight:700">'+(a?'Счёт':'Новый счёт')+'</div></div>';
  h+='<div class="field"><label>Название</label><input type="text" id="an" maxlength="40" autocomplete="off" value="'+esc(a?a.name:'')+'"></div>';
  h+='<div class="field"><label>Начальный остаток, ₸</label><input type="number" id="as" inputmode="numeric" step="1" value="'+(a?a.start:0)+'"></div>';
  if(a)h+='<div class="small muted">Остаток сейчас: '+money(balance(a))+'</div><div class="field"><label><input type="checkbox" id="ah" style="width:auto;min-height:0" '+(a.hidden?'checked':'')+'> Скрыть счёт</label></div>';
  h+='<div class="row"><button class="primary" data-act="saveacc">Сохранить</button>'+(a&&S.accounts.length>1&&!S.records.some(r=>r.acc===a.id||r.acc2===a.id)?'<button class="danger" data-act="delacc">Удалить</button>':'')+'</div>';
  sheet(h,false);
}
function saveAcc(){
  const name=($('#an').value||'').trim().slice(0,40),start=Math.round(+($('#as').value||0));
  if(!name){toast('Введите название');return}
  if(!Number.isInteger(start)||Math.abs(start)>1e11){toast('Остаток — целое число тенге');return}
  if(S.accounts.some(a=>a.id!==edState.id&&a.name===name)){toast('Такой счёт уже есть');return}
  if(edState.id){const a=accById(edState.id);a.name=name;a.start=start;a.hidden=$('#ah')?$('#ah').checked:false;if(a.hidden&&S.accounts.filter(x=>!x.hidden).length===0)a.hidden=false}
  else S.accounts.push({id:'a'+uid(),name,start,hidden:false});
  save();closeSheet();render();
}

/* ---------- события ---------- */
document.addEventListener('click',ev=>{
  if(!S)return;                                                              // заперто: данных в памяти нет, делегированные кнопки приложения не работают
  if(Date.now()<ignoreUntil&&!(ev.target.closest&&ev.target.closest('#toast')))return;     // второе касание сразу после сохранения не должно попасть в то, что под закрывшимся окном
  const g=ev.target.closest('[data-go]');if(g){view=g.dataset.go;render();return}
  const b=ev.target.closest('[data-act]');if(!b)return;
  const act=b.dataset.act,id=b.dataset.id;
  switch(act){
    case 'add':openAdd();break;
    case 'close':closeSheet();break;
    case 'mprev':month=mShift(month,-1);render();break;
    case 'mnext':month=mShift(month,1);render();break;
    case 'cat':ST.cat=b.dataset.name||(catById(id)?catById(id).name:null);ST.mode='month';ST.sm=month;ST.sy=month.slice(0,4);view='stats';render();break;
    case 'edit':{const r=S.records.find(x=>x.id===id);if(r)openAdd(r);break}
    case 'kind':{const a=adState;if(a&&a.kind!==b.dataset.k){a.kind=b.dataset.k;a.cat=null;a.acc2='';drawAdd()}break}
    case 'key':if(b.__pd){b.__pd=0;break}keyPress(b.dataset.k);break;      // цифра уже засчитана по касанию (pointerdown) — этот click лишний
    case 'pick':{
      if(!adState)break;
      const a=adState;
      if(a.kind==='перевод')a.acc2=id;else a.cat=id;
      if(a.edit){drawPick();break}
      const r=commit();
      if(r){const rid=r.id;closeSheet();if(r.date.slice(0,7)!==month&&view==='home')month=r.date.slice(0,7);render();toast('Сохранено: '+money(r.amount),'Вернуть',()=>{const i=S.records.findIndex(x=>x.id===rid);if(i>=0){S.records.splice(i,1);save();render()}})}
      break}
    case 'save':{if(!adState)break;const r=commit();if(r){closeSheet();render();toast('Сохранено')}break}
    case 'del':if(adState)delRecord(adState.id);break;
    case 'newcat':openCat(null,b.dataset.k);break;
    case 'editcat':openCat(catById(id));break;
    case 'color':edState.color=b.dataset.c;$$('.palette button').forEach(x=>x.classList.toggle('on',x.dataset.c===edState.color));break;
    case 'savecat':saveCat();break;
    case 'up':moveCat(id,-1);break;
    case 'down':moveCat(id,1);break;
    case 'newacc':openAcc(null);break;
    case 'editacc':openAcc(accById(id));break;
    case 'saveacc':saveAcc();break;
    case 'delacc':{const i=S.accounts.findIndex(a=>a.id===edState.id);if(i>=0&&S.accounts.length>1){S.accounts.splice(i,1);save();closeSheet();render()}break}
    case 'copy':saveCopy();break;
    case 'restore':$('#fRestore').value='';$('#fRestore').click();break;
    case 'hist':$('#fHist').value='';$('#fHist').click();break;
    case 'undoRep':undoReplace(true);break;
    case 'saveBroken':saveBroken();break;
    case 'faceOn':enableFaceUi().then(()=>render());break;
    case 'faceOff':Vault.disableFace();toast('Face ID выключен');render();break;
    case 'chcode':openChangeCode();break;
    case 'lockNow':lockNow();break;
    case 'checkPhone':showCheck(()=>{hideLockLayer();render()});break;
    case 'hideBanner':bannerHidden=true;render();break;
    case 'wipe':wipe();break;
    default:if(App.onAct)App.onAct(act,b,ev);
  }
});
document.addEventListener('change',ev=>{
  if(ev.target.id==='fRestore')readFile(ev.target.files[0],restoreFrom);
  else if(ev.target.id==='fHist')readFile(ev.target.files[0],loadHistory);
});
document.addEventListener('keydown',ev=>{
  if(!adState||/INPUT|SELECT|TEXTAREA/.test((ev.target||{}).tagName||''))return;
  if(/^[0-9]$/.test(ev.key))keyPress(ev.key);
  else if(ev.key==='Backspace')keyPress('⌫');
  else if(ev.key==='Escape')closeSheet();
});
$('#sheet').addEventListener('click',ev=>{if(ev.target.id==='sheet')closeSheet()});

/* ---------- замок: настройка кода, вход, Face ID, закрытие по времени, проверка телефона ---------- */
const lockEl=$('#lock'),coverEl=$('#cover');
let lockTimer=null,hiddenAt=0,pauseTimer=null;
const LOCK_AFTER=60000;                                  // замок — через 60 секунд в фоне; заставка — сразу
const fmtSec=s=>s>=60?Math.floor(s/60)+' мин'+(s%60?' '+s%60+' с':''):s+' с';
function showLockLayer(html){lockEl.innerHTML='<div class="lk">'+html+'</div>';lockEl.hidden=false;lockEl.onclick=null;lockEl.classList.remove('splashmode');clearTimeout(splashT1);clearTimeout(splashT2);loginScreen=false;splashState='';document.body.classList.add('locked')}
function hideLockLayer(){lockEl.hidden=true;lockEl.innerHTML='';lockEl.onclick=null;lockEl.classList.remove('splashmode');clearTimeout(splashT1);clearTimeout(splashT2);loginScreen=false;splashState='';document.body.classList.remove('locked');clearTimeout(pauseTimer)}
const CODEFIELD='class="codefield" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"';
function cover(on){coverEl.hidden=!on}

/* ---------- своя иконка прямо на телефоне (без выкладки картинки) ----------
   Картинка не сохраняется и никуда не уходит: читается из выбранного файла, уменьшается на устройстве до 180×180 (canvas),
   результат ставится в link apple-touch-icon этой страницы — iPhone возьмёт его при «На экран „Домой“». После перезагрузки всё как было. */
const isStandalone=()=>!!(navigator.standalone||(window.matchMedia&&matchMedia('(display-mode: standalone)').matches));
const iconBtnHtml=()=>isStandalone()?'':'<button class="ghost" id="lkicon" style="width:100%;margin-top:8px">Своя иконка</button>';
function bindIconBtn(back){const b=$('#lkicon');if(b)b.onclick=()=>showIcon(back)}
function makeIcon(img){
  const S=180,c=document.createElement('canvas');c.width=S;c.height=S;
  const x=c.getContext('2d');
  x.fillStyle='#ffffff';x.fillRect(0,0,S,S);                          // без прозрачности
  const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height,side=Math.min(w,h);
  x.imageSmoothingEnabled=true;x.imageSmoothingQuality='high';
  x.drawImage(img,(w-side)/2,(h-side)/2,side,side,0,0,S,S);            // по центру, квадратом
  return c.toDataURL('image/png');
}
function applyIcon(dataUrl){
  document.querySelectorAll('link[rel~="icon"],link[rel="apple-touch-icon"],link[rel="apple-touch-icon-precomposed"],link[rel="manifest"]').forEach(l=>l.remove());
  const l=document.createElement('link');l.rel='apple-touch-icon';l.setAttribute('sizes','180x180');l.href=dataUrl;document.head.appendChild(l);
}
function showIcon(back){
  showLockLayer('<div class="lkh">Карман</div><h1>Своя иконка</h1><p class="small muted">Картинка остаётся на этом телефоне: она никуда не отправляется и не запоминается.</p>'
    +'<label class="ghostlbl" for="icfile">Выбрать картинку</label><input type="file" id="icfile" accept="image/*" hidden>'
    +'<div id="icmsg" class="lkmsg"></div><div id="icprev" style="text-align:center"></div>'
    +'<button class="ghost" id="icback" style="width:100%;margin-top:12px">Назад</button>');
  $('#icback').onclick=()=>back&&back();
  $('#icfile').onchange=ev=>{
    const f=ev.target.files&&ev.target.files[0],m=$('#icmsg');if(!f)return;
    if(!/^image\//.test(f.type)||f.size>25*1024*1024){m.className='lkmsg bad';m.textContent='Это не картинка или файл слишком большой.';return}
    const u=URL.createObjectURL(f),img=new Image();
    img.onload=()=>{
      try{
        const d=makeIcon(img);URL.revokeObjectURL(u);applyIcon(d);
        $('#icprev').innerHTML='<img alt="Просмотр иконки" width="90" height="90" style="border-radius:20px;border:1px solid var(--line)">';$('#icprev img').src=d;
        m.className='lkmsg good';m.textContent='Теперь: Поделиться → На экран «Домой». Страницу не обновляйте.';
      }catch(e){URL.revokeObjectURL(u);m.className='lkmsg bad';m.textContent='Не получилось обработать картинку.'}
    };
    img.onerror=()=>{URL.revokeObjectURL(u);m.className='lkmsg bad';m.textContent='Картинка не открылась.'};
    img.src=u;
  };
}
function showSetup(){
  showLockLayer('<div class="lkh">Карман</div><h1>Придумайте запасной код</h1>'
    +'<div class="banner err"><b>Без Face ID и без этого кода данные не открыть никому.</b><div class="small">Ни вам, ни мне, ни разработчику. Забудете код и потеряете Face ID — данные пропадут. Запишите код в надёжное место. Код нигде не хранится.</div></div>'
    +'<div class="field"><label>Код (не меньше 8 знаков)</label><input type="text" id="c1" name="k1" '+CODEFIELD+'></div>'
    +'<div class="field"><label>Код ещё раз</label><input type="text" id="c2" name="k2" '+CODEFIELD+'></div>'
    +'<div id="lkmsg" class="lkmsg bad"></div>'
    +'<button class="primary big" id="lkgo">Создать код</button>'
    +'<button class="ghost" id="lkcheck" style="width:100%;margin-top:12px">Проверка телефона</button>'+iconBtnHtml());
  $('#lkgo').onclick=doSetup;$('#lkcheck').onclick=()=>showCheck(showSetup);bindIconBtn(showSetup);
  $('#c2').onkeydown=e=>{if(e.key==='Enter')doSetup()};
}
async function doSetup(){
  const a=$('#c1').value,b=$('#c2').value,m=$('#lkmsg');
  if(a.length<8){m.textContent='Код — не меньше 8 знаков.';return}
  if(a!==b){m.textContent='Коды не совпадают.';return}
  $('#lkgo').disabled=true;m.className='lkmsg muted';m.textContent='Создаю замок…';
  try{await Vault.setup(a)}catch(e){m.className='lkmsg bad';m.textContent='Не получилось создать замок: '+e.message;$('#lkgo').disabled=false;return}
  $('#c1').value='';$('#c2').value='';
  await afterUnlock(true);
}
async function afterUnlock(first){
  try{await migrateLegacy()}catch(e){}
  try{await loadState()}catch(e){Vault.lock();S=null;showLock('Данные не прочитались, а место в памяти закончилось. Ничего не изменено и не стёрто. Освободите место и попробуйте ещё раз.');return}
  idx=null;month=curMonth();view='home';hideLockLayer();render();
  if(first&&Vault.faceSupported()&&!Vault.hasFace())showFaceOffer();
}
function showFaceOffer(){
  showLockLayer('<div class="lkh">Карман</div><h1>Включить Face ID?</h1><p class="muted">Тогда приложение будет открываться лицом, а запасной код останется на случай, если Face ID не сработает.</p>'
    +'<div id="lkmsg" class="lkmsg"></div><button class="primary big" id="lkface">Включить Face ID</button><button class="ghost" id="lklater" style="width:100%;margin-top:12px">Позже, пока только код</button>');
  $('#lkface').onclick=async()=>{$('#lkface').disabled=true;const ok=await enableFaceUi();if(ok){hideLockLayer();render()}else $('#lkface').disabled=false};
  $('#lklater').onclick=()=>{hideLockLayer();render()};
}
const FACE_MSG={
  'no-prf':'Face ID на этом телефоне не подходит, вход по коду.',
  'mismatch':'Face ID дал неустойчивый ответ — не включаю, вход по коду.',
  'cancel':'Face ID не включён: запрос отменён.',
  'unsupported':'Face ID здесь недоступен (нужен защищённый сайт https), вход по коду.',
  'error':'Face ID не включился из-за ошибки, вход по коду.',
  'locked':'Сначала откройте приложение.'};
async function enableFaceUi(){
  const m=$('#lkmsg');if(m){m.className='lkmsg muted';m.textContent='Подтвердите Face ID…'}
  const r=await Vault.enableFace();
  if(r.ok){toast('Face ID включён');return true}
  const t=(FACE_MSG[r.reason]||FACE_MSG.error)+(r.detail?' ('+r.detail+')':'');
  if(m){m.className='lkmsg bad';m.textContent=t}else toast(t);
  return false;
}

/* ---------- смена запасного кода (Настройки → Безопасность) ----------
   Сначала проверка полей, потом подтверждение (лицо или нынешний код при выключенном Face ID), потом смена обёртки в Vault.changeCode.
   Закрытие окна, замок, другое окно — прерывают смену до записи. Коды нигде не сохраняются и не выводятся; поля очищаются. */
const CH_MSG={cancel:'Face ID отменён. Код не изменён, старый работает.',face:'Лицо не подтвердилось. Код не изменён, старый работает.',
  'no-prf':'Face ID не дал ключ. Код не изменён, старый работает.',unsupported:'Face ID здесь недоступен. Код не изменён.',
  storage:'В памяти телефона не хватило места. Код не изменён, старый работает.',aborted:'Смена прервана. Код не изменён, старый работает.',
  locked:'Приложение заперто. Код не изменён.',changed:'Данные замка изменились (другое окно?). Код не изменён, повторите.',
  busy:'Предыдущая попытка ещё идёт. Подождите и повторите.',short:'Новый код — не меньше 8 знаков.'};
function openChangeCode(){
  const face=Vault.hasFace();
  sheet('<div class="sh-top"><button class="x" data-act="close" aria-label="Закрыть">✕</button><div style="flex:1;font-weight:700">Сменить код</div></div>'
    +'<p class="small muted">Старый код перестанет открывать приложение. Запишите новый.</p>'
    +(face?'':'<div class="field"><label>Нынешний код</label><input type="text" id="chold" name="k0" '+CODEFIELD+'></div>')
    +'<div class="field"><label>Новый код (не меньше 8 знаков)</label><input type="text" id="chnew" name="k1" '+CODEFIELD+'></div>'
    +'<div class="field"><label>Новый код ещё раз</label><input type="text" id="chnew2" name="k2" '+CODEFIELD+'></div>'
    +'<div id="chmsg" class="lkmsg"></div>'
    +'<div class="row"><button class="primary" id="chgo">'+(face?'Подтвердить лицом':'Сменить код')+'</button></div>',false);
  $('#chgo').onclick=doChangeCode;
}
async function doChangeCode(){
  const o=$('#chold'),n1=$('#chnew'),n2=$('#chnew2'),m=$('#chmsg'),btn=$('#chgo');
  if(!n1||!n2||!m||!btn||btn.disabled)return;                              // двойное нажатие — один запрос
  const face=Vault.hasFace();let oldc=o?o.value:'',a=n1.value,b=n2.value;
  const bad=t=>{m.className='lkmsg bad';m.textContent=t};
  if(!face&&!oldc){bad('Введите нынешний код.');return}
  if(a.length<8){bad('Новый код — не меньше 8 знаков.');return}
  if(a!==b){bad('Новые коды не совпадают.');return}
  if(!face&&a===oldc){bad('Новый код совпадает с нынешним.');return}
  btn.disabled=true;m.className='lkmsg muted';m.textContent=face?'Подтвердите Face ID…':'Проверяю код…';
  let r;
  try{r=await Vault.changeCode(a,face?{face:true}:{code:oldc})}catch(e){r={ok:false,reason:'error'}}
  a=b=oldc='';
  if(!m.isConnected)return;                                                // окно закрыто: смена уже прервана, ничего не показываем
  if(r.ok){
    n1.value=n2.value='';if(o)o.value='';
    sheet('<div class="sh-top"><div style="flex:1;font-weight:700">Код изменён</div></div>'
      +'<p>Сохраните новую копию: прежние копии открываются только прежним кодом.</p>'
      +'<div class="row"><button class="primary" data-act="copy">Сохранить копию</button><button class="ghost" data-act="close">Готово</button></div>',false);
    if(view==='settings')render();
    return;
  }
  btn.disabled=false;
  let t;
  if(r.reason==='code'){t=r.pause?'Слишком много ошибок. Подождите '+fmtSec(r.pause)+'. Данные не стёрты.':'Нынешний код неверный. Код не изменён.'}
  else if(r.reason==='pause')t='Слишком много ошибок. Подождите '+fmtSec(r.pause)+'. Данные не стёрты.';
  else t=CH_MSG[r.reason]||'Не получилось. Код не изменён, старый работает.';
  bad(t);
}

/* ---------- вход: Face ID сам, без кнопки ----------
   Запрос Face ID идёт сам: при запуске и при каждом возврате на экран замка, когда страница видна и в фокусе — один раз на показ.
   Пока идёт запрос — спокойная заставка «Карман», меню с кодом только при отмене/отказе. Если телефон не дал запустить запрос без касания
   (мгновенный отказ) — заставка просит коснуться экрана, касание в любом месте запускает Face ID. Окно Face ID само вызывает hide/blur/visibilitychange —
   пока запрос идёт и 2,5 с после него эти события не запускают новый запрос (нет цикла). Во время паузы за неверные коды запрос не запускается. */
let loginScreen=false,faceBusy=false,faceGrace=0,faceAutoDone=false,splashState='',faceReq=0,splashT1=0,splashT2=0;   // splashState: '' (меню) | 'wait' (заставка, идёт запрос) | 'touch' (ждём касания)
const FACE_GRACE=2500,FACE_QUICK=900,FOCUS_WAIT=700,CODE_BTN_AFTER=4000;
const faceAvailable=()=>Vault.hasFace()&&Vault.faceSupported();
const canAutoFace=()=>loginScreen&&!Vault.isOpen()&&faceAvailable()&&!Vault.pauseLeft();
const pageVisible=()=>document.visibilityState==='visible';
const pageActive=()=>pageVisible()&&document.hasFocus();
const faceSettled=()=>!faceBusy&&Date.now()>=faceGrace;
function showLock(note,noAuto){
  if(faceAvailable()&&!note&&!noAuto&&!Vault.pauseLeft()){loginScreen=true;faceAutoDone=false;showSplash('wait');autoFace();return}
  showMenu(note);
}
function addCodeBtn(){
  const sp=lockEl.querySelector('.splash');
  if(!sp||$('#splcode'))return;
  const b=document.createElement('button');b.className='ghost';b.id='splcode';b.textContent='Ввести код';sp.appendChild(b);
}
function showSplash(state){
  showLockLayer('<div class="splash"><div class="splname">Карман</div>'+(state==='touch'?'<div class="small muted spltxt">Коснитесь экрана — откроется Face ID</div><button class="ghost" id="splcode">Ввести код</button>':'')+'</div>');
  loginScreen=true;splashState=state;lockEl.classList.add('splashmode');
  /* касание заставки запускает Face ID всегда, когда запрос не идёт; «Ввести код» — в меню */
  lockEl.onclick=ev=>{
    if(ev.target.id==='splcode'){showMenu();return}
    if(!faceBusy&&!Vault.isOpen())runFace('touch');
  };
  /* тупиков нет: через 0,7 с запрос идёт и без фокуса (если страница видна); через 4 с на заставке всегда есть «Ввести код», даже если запрос завис */
  if(state==='wait'){
    splashT1=setTimeout(()=>{if(splashState==='wait'&&pageVisible()&&!faceBusy&&!faceAutoDone&&canAutoFace()){faceAutoDone=true;runFace('auto')}},FOCUS_WAIT);
    splashT2=setTimeout(()=>{if(splashState==='wait'||splashState==='touch')addCodeBtn()},CODE_BTN_AFTER);
  }
}
function showMenu(note){
  const face=faceAvailable();
  showLockLayer('<div class="lkh">Карман</div><h1>Заперто</h1>'
    +(face?'<button class="primary big" id="lkface">Открыть по Face ID</button><div class="small muted" style="text-align:center;margin:10px 0">или введите запасной код</div>':'')
    +'<div class="field"><label>Запасной код</label><input type="text" id="c1" name="k1" '+CODEFIELD+'></div>'
    +'<div id="lkmsg" class="lkmsg'+(note?' bad':'')+'">'+esc(note||'')+'</div>'
    +'<button class="primary big" id="lkgo">Открыть</button>'
    +'<button class="ghost" id="lkcheck" style="width:100%;margin-top:12px">Проверка телефона</button>'+iconBtnHtml());
  loginScreen=true;splashState='';
  $('#lkgo').onclick=doUnlock;$('#lkcheck').onclick=()=>showCheck(()=>showLock(null,true));bindIconBtn(()=>showLock(null,true));
  $('#c1').onkeydown=e=>{if(e.key==='Enter')doUnlock()};
  if(face)$('#lkface').onclick=()=>runFace('button');
  tickPause();
}
async function autoFace(){
  if(faceBusy||faceAutoDone||splashState!=='wait'||!canAutoFace()||!pageActive())return;   // нет фокуса — через 0,7 с запрос пойдёт сам (таймер заставки) или по возврату/фокусу
  faceAutoDone=true;                                                                          // один раз на показ
  await runFace('auto');
}
async function runFace(kind){
  if(faceBusy||Vault.isOpen())return;
  faceBusy=true;const my=++faceReq;
  if(splashState!=='wait')showSplash('wait');
  const t0=performance.now(),activated=!!(navigator.userActivation&&navigator.userActivation.isActive);
  let r;
  try{r=await Vault.unlockFace()}catch(e){r={ok:false,reason:'error'}}
  faceBusy=false;faceGrace=Date.now()+FACE_GRACE;
  if(r.ok){if(S)return;await afterUnlock(false);return}      // успех открывает приложение; если уже открыли кодом — не трогаем
  /* поздний отказ зависшего запроса не стирает уже открытое меню/набранный код: реагируем, только если на экране всё ещё заставка этого запроса */
  if(my!==faceReq||(splashState!=='wait'&&splashState!=='touch'))return;
  const quick=performance.now()-t0<FACE_QUICK;
  if(kind==='auto'&&!activated&&quick&&(r.reason==='cancel'||r.reason==='error')){showSplash('touch');return}   // без касания телефон не дал
  const msg=r.reason==='no-prf'?'Face ID не дал ключ — войдите по коду.':r.reason==='cancel'?(kind==='auto'?'':'Face ID отменён. Можно ввести код.'):'Face ID не сработал — войдите по коду.';
  showMenu(msg);
}
/* возврат/фокус на экран замка: один запрос на показ */
function faceTrigger(){
  if(!canAutoFace()||!faceSettled()||faceAutoDone)return;
  if(splashState!=='wait')showSplash('wait');
  autoFace();
}
window.addEventListener('focus',()=>{if(!Vault.isOpen()&&faceSettled())faceTrigger()});
function tickPause(){
  clearTimeout(pauseTimer);
  const btn=$('#lkgo'),m=$('#lkmsg');if(!btn||!m)return;
  const left=Vault.pauseLeft();
  if(left>0){btn.disabled=true;m.className='lkmsg bad';m.textContent='Слишком много ошибок. Подождите '+fmtSec(left)+'. Данные не стёрты.';pauseTimer=setTimeout(tickPause,1000)}
  else if(btn.disabled&&!btn.dataset.busy){btn.disabled=false;m.textContent='';m.className='lkmsg'}
}
async function doUnlock(){
  const inp=$('#c1'),m=$('#lkmsg'),btn=$('#lkgo');const code=inp.value;if(!code||btn.disabled)return;
  btn.disabled=true;btn.dataset.busy='1';m.className='lkmsg muted';m.textContent='Проверяю…';
  const r=await Vault.unlockCode(code);
  inp.value='';delete btn.dataset.busy;
  if(r.ok){await afterUnlock(false);return}
  btn.disabled=false;m.className='lkmsg bad';
  m.textContent='Неверный код.'+(r.fails?' Ошибок подряд: '+r.fails+'.':'');
  if(r.pause)tickPause();
}
/* замок. reload=true — после ухода в фон на ≥60 с: стираем состояние и один раз перезагружаем страницу, чтобы Face ID шёл как при запуске (без касания).
   Только если сохранение удалось; иначе — без перезагрузки. Свежая загрузка сама себя не перезагружает. */
let lockedInBg=false;
async function lockNow(reload){
  stopHold();
  clearTimeout(lockTimer);
  try{await flush()}catch(e){}
  lockedInBg=document.visibilityState==='hidden';
  Vault.lock();S=null;idx=null;adState=null;edState=null;
  ST.sm=null;ST.sy=null;ST.cat=null;ST.mode='month';bannerHidden=false;
  if(askResolve){const f=askResolve;askResolve=null;f(null)}
  $('#view').innerHTML='';const sh=$('#sheet');sh.hidden=true;sh.innerHTML='';$('#toast').hidden=true;document.body.classList.remove('noFab');
  cover(false);
  if(reload===true&&!saveFailed){location.reload();return}
  showLock();
}
/* уход в фон: заставка сразу, замок через 60 секунд; возврат раньше — всё на месте, в том числе недописанная запись в «+» */
function onHide(){
  if(!Vault.isOpen()){if(faceSettled())faceAutoDone=false;return}      // замок: следующий возврат — новый показ
  if(!hiddenAt)hiddenAt=Date.now();
  cover(true);
  flush();
  clearTimeout(lockTimer);lockTimer=setTimeout(lockNow,LOCK_AFTER);
}
function onShow(){
  clearTimeout(lockTimer);
  if(!Vault.isOpen()){
    if(lockedInBg&&!saveFailed){lockedInBg=false;clearTimeout(splashT1);clearTimeout(splashT2);faceAutoDone=true;location.reload();return}      // замок сработал в фоне: одна перезагрузка, дальше как при запуске
    if(faceSettled())faceTrigger();return}                                       // возврат на экран замка
  if(hiddenAt&&Date.now()-hiddenAt>=LOCK_AFTER){hiddenAt=0;lockNow(true);return}
  hiddenAt=0;cover(false);
}
document.addEventListener('visibilitychange',()=>{stopHold();document.hidden?onHide():onShow()});
window.addEventListener('pagehide',()=>{stopHold();onHide()});
window.addEventListener('pageshow',e=>{if(e.persisted)onShow()});

/* ---------- проверка телефона (Настройки → «Проверка телефона»; доступна и до входа) ---------- */
const YN=(ok,label,note)=>'<div class="yn '+(ok?'y':'n')+'"><b>'+(ok?'ДА':'НЕТ')+'</b><span>'+esc(label)+(note?'<small>'+esc(note)+'</small>':'')+'</span></div>';
async function showCheck(back){
  showLockLayer('<div class="lkh">Проверка телефона</div><h1 style="font-size:1.1rem;margin:2px 0 4px">Что умеет этот телефон</h1><p class="small muted" style="margin:2px 0 6px">Личных данных тут нет. Пришлите снимок экрана целиком.</p><div id="ckbody"><div class="muted">Проверяю…</div></div>'
    +'<div id="ckface"></div><button class="primary" id="ckf" style="width:100%;margin-top:8px">Проверить Face ID</button><button class="ghost" id="ckback" style="width:100%;margin-top:8px">Назад</button>');
  $('#ckback').onclick=()=>back&&back();
  const d=await Vault.diag();
  let h='';
  h+=YN(d.standalone,'Открыто с экрана «Домой»',d.standalone?'':'в Safari: Поделиться → На экран «Домой»');
  h+=YN(d.secure,'Защищённое соединение ('+d.host+')');
  h+=YN(d.webauthn,'WebAuthn есть');
  h+=YN(d.platform,'Face ID / Touch ID доступен');
  h+=YN(d.subtle&&d.aes,'Шифрование работает (туда-обратно)');
  h+=YN(d.pbkdf2,'Запасной код: 600 000 повторов',d.pbkdf2?d.pbkdf2ms+' мс':'');
  h+=YN(d.storage,'Сохранение в памяти работает');
  h+='<div class="small muted" style="margin-top:8px">'+esc((navigator.userAgent.match(/(iPhone OS|CPU OS|Android|Mac OS X) [\d_\.]+/)||[''])[0].replace(/_/g,'.'))+'</div>';
  $('#ckbody').innerHTML=h;
  $('#ckf').onclick=async()=>{
    const el=$('#ckface');$('#ckf').disabled=true;el.innerHTML='<div class="muted" style="margin-top:12px">Подтвердите Face ID…</div>';
    const r=await Vault.faceTest();
    let t='<h2>Face ID</h2>';
    t+=YN(r.created,'Ключ доступа создан');
    t+=YN(r.prfCreate,'PRF при создании');
    t+=YN(r.prfLogin,'PRF при входе (секрет получен)');
    t+=YN(r.stable,'Секрет одинаковый при повторе');
    if(r.reason)t+='<div class="small bad">'+(r.reason==='cancel'?'Запрос отменён.':r.reason==='unsupported'?'Нужен защищённый сайт (https).':'Ошибка: '+esc(r.detail||''))+'</div>';
    t+='<div class="big-verdict '+(r.created&&r.prfLogin&&r.stable?'y':'n')+'">'+(r.created&&r.prfLogin&&r.stable?'Face ID подходит':'Face ID не подходит — вход только по коду')+'</div>';
    el.innerHTML=t;$('#ckf').disabled=false;
  };
}

/* общий доступ для stats.js */
const App=window.App={catNames:kind=>{const s=new Set();index().forEach(o=>{Object.keys(kind==='расход'?o.exp:o.inc).forEach(k=>s.add(k))});return Array.from(s)},S:()=>S,views,ST,fmt,money,esc,mLabel,mShift,MON3,mSum,allMonths,visCats,catById,curMonth,go,render,toast,isMonth,get month(){return month}};

if('serviceWorker' in navigator&&/^https?:$/.test(location.protocol)&&!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)){
  navigator.serviceWorker.register('sw.js').catch(()=>{});
}
function boot(){if(!Vault.hasMeta()){showSetup();return}showLock()}
if(document.readyState==='loading')window.addEventListener('DOMContentLoaded',boot);else boot();
})();
