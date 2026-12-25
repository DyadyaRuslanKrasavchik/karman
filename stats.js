/* Экран «Статистика»: месяц / год / всё время. Использует App из app.js (суммы истории и записей уже сложены). */
(function(){
const A=window.App,ST=A.ST,esc=A.esc,money=A.money,fmt=A.fmt;
const compact=n=>String(Math.round(n/1000));
const ap=x=>x.a?'≈\u00a0':'';
function color(name,kind){const c=A.S().cats.find(x=>x.name===name&&x.kind===(kind||'расход'));return c?c.color:'#8fa69f'}
function orderedNames(kind){
  const all=A.catNames(kind),order=A.S().cats.filter(c=>c.kind===kind).map(c=>c.name);
  return order.filter(n=>all.includes(n)).concat(all.filter(n=>!order.includes(n)).sort());
}
function lastDataMonth(){const ms=A.allMonths().filter(m=>A.mSum(m,'расход').has);return ms.length?ms[ms.length-1]:A.curMonth()}
function span(a,b){const r=[];for(let m=a;m<=b;m=A.mShift(m,1))r.push(m);return r}
function total(months,kind,name){let s=0,a=false,n=0;for(const m of months){const x=A.mSum(m,kind,name);if(x.has){s+=x.s;if(x.a)a=true;n++}}return{s,a,n,has:n>0}}

A.views.stats=function(){
  if(!ST.sm)ST.sm=lastDataMonth();
  if(!ST.sy)ST.sy=ST.sm.slice(0,4);
  const mode=ST.mode,cat=ST.cat;
  const all=A.allMonths();
  let chart,period,title,navH='';
  /* 12 месяцев до выбранного включительно: по ним по-прежнему считаются среднее, «самые дорогие» и «доход против расхода» */
  const win12=span(A.mShift(ST.sm,-11),ST.sm);
  if(mode==='month'){
    /* лента столбиков — все месяцы от первого до последнего с данными (расширена, если выбранный месяц вне этого); листается пальцем */
    const dm=all.filter(m=>A.mSum(m,'расход').has||A.mSum(m,'доход').has);
    chart=dm.length?span(dm[0]<ST.sm?dm[0]:ST.sm,dm[dm.length-1]>ST.sm?dm[dm.length-1]:ST.sm):[ST.sm];
    period=[ST.sm];title=A.mLabel(ST.sm);
    navH='<div class="mhead"><button data-act="sprev">‹</button><div class="mt">'+esc(title)+'</div><button data-act="snext">›</button></div>'}
  else if(mode==='year'){
    /* итоги и среднее — только по 12 месяцам выбранного года (period); лента столбиков — все месяцы, как во «Всё время» (chart) */
    period=span(ST.sy+'-01',ST.sy+'-12');
    const dm=all.filter(m=>A.mSum(m,'расход').has||A.mSum(m,'доход').has);
    let lo=dm.length?dm[0]:period[0],hi=dm.length?dm[dm.length-1]:period[11];
    if(period[11]<lo)lo=period[0];if(period[0]>hi)hi=period[11];          // выбранный год вне данных — лента дотягивается до него
    chart=span(lo,hi);title=ST.sy+' год';
    navH='<div class="mhead"><button data-act="sprev">‹</button><div class="mt">'+esc(title)+'</div><button data-act="snext">›</button></div>'}
  else{const d=all.filter(m=>A.mSum(m,'расход').has||A.mSum(m,'доход').has);
    chart=d.length?span(d[0],d[d.length-1]):[A.curMonth()];period=chart;title='Всё время';
    navH='<div class="mhead"><div class="mt">'+(d.length?esc(A.mLabel(d[0]))+' — '+esc(A.mLabel(d[d.length-1])):'нет данных')+'</div></div>'}
  const tabs='<div class="tabs">'+[['month','Месяц'],['year','Год'],['all','Всё время']].map(x=>'<button data-act="smode" data-k="'+x[0]+'" class="'+(mode===x[0]?'on':'')+'">'+x[1]+'</button>').join('')+'</div>';
  let h='<h1>Статистика</h1>'+tabs+navH;

  /* категории-фильтр */
  const names=orderedNames('расход');
  h+='<div class="chips"><button data-act="scat" data-n="" class="'+(cat==null?'on':'')+'">Все</button>'+names.map(n=>'<button data-act="scat" data-n="'+esc(n)+'" class="'+(cat===n?'on':'')+'">'+esc(n)+'</button>').join('')+'</div>';

  /* итоги периода */
  const te=total(period,'расход',cat);
  h+='<div class="sum3">';
  h+='<div class="c big"><div class="lab">Расход'+(cat?' · '+esc(cat):'')+' · '+esc(title)+'</div><div class="val">'+(te.has?ap(te)+money(te.s):'<span class="muted" style="font-size:1.1rem">нет данных</span>')+'</div>'+(te.has&&period.length>1?'<div class="small muted">месяцев с данными: '+te.n+'</div>':'')+'</div>';
  if(!cat){
    const ti=total(period,'доход');
    h+='<div class="c"><div class="lab">Доход</div><div class="val" style="font-size:1.1rem">'+(ti.has?ap(ti)+money(ti.s):'<span class="muted" style="font-size:.95rem">нет данных</span>')+'</div></div>';
    const both=period.filter(m=>A.mSum(m,'расход').has&&A.mSum(m,'доход').has);
    const be=total(both,'расход'),bi=total(both,'доход');
    h+='<div class="c"><div class="lab">Доход − расход'+(both.length?' ('+both.length+' мес.)':'')+'</div><div class="val" style="font-size:1.1rem">'+(both.length?'<span class="'+(bi.s-be.s<0?'bad':'good')+'">'+((be.a||bi.a)?'≈\u00a0':'')+(bi.s-be.s>0?'+':'')+money(bi.s-be.s)+'</span>':'<span class="muted" style="font-size:.95rem">нет месяцев с обоими</span>')+'</div></div>';
  }
  h+='</div>';

  /* столбики по месяцам */
  const vals=chart.map(m=>A.mSum(m,'расход',cat));
  const max=Math.max(1,...vals.filter(x=>x.has).map(x=>x.s));
  h+='<h2>По месяцам'+(cat?' · '+esc(cat):'')+'</h2><div class="card" style="padding:8px 6px"><div class="chart'+(mode==='all'?' wide':mode==='year'?' wide ysc':mode==='month'?' scroll':'')+'">';
  chart.forEach((m,i)=>{
    const x=vals[i],hp=x.has?Math.max(2,x.s/max*100):0;
    const lab=A.MON3[+m.slice(5)-1]+(mode==='all'||mode==='year'||(mode==='month'&&(m.slice(5)==='01'||i===0))?"\u2009'"+m.slice(2,4):'');
    const isCur=mode==='month'?m===ST.sm:mode==='year'?m.slice(0,4)===ST.sy:false;       // «Год»: подсвечены месяцы выбранного года
    h+='<button class="bar'+(x.has?'':' nodata')+(isCur?' cur':'')+'" data-act="sbar" data-m="'+m+'" title="'+esc(A.mLabel(m))+': '+(x.has?ap(x)+money(x.s):'нет данных')+'" aria-label="'+esc(A.mLabel(m))+'">'
      +(x.has?'<span class="v">'+ap(x)+compact(x.s)+'</span>':'')+'<div class="b" style="height:'+(x.has?hp:0)+'%"></div><span class="m">'+lab+'</span></button>';
  });
  h+='</div><div class="small muted" style="margin:6px 4px 2px">'+(mode==='month'||mode==='year'?'Ленту можно листать пальцем влево и вправо. ':'')+'Над столбиками — тысячи ₸. Заштрихованный столбик — «нет данных» за месяц. «≈» — в сумме есть значения, округлённые до тысяч.</div></div>';

  /* среднее в месяц (для выбранной категории и для «Все») */
  const win=mode==='month'?win12:period;
  const ta=total(win,'расход',cat);
  if(ta.has)h+='<div class="card"><div class="lab small muted">Среднее в месяц'+(cat?' · '+esc(cat):'')+' ('+(mode==='month'?'за 12 месяцев':mode==='year'?'за год':'за всё время')+', месяцев с данными: '+ta.n+')</div><div class="val" style="font-size:1.4rem;font-weight:700">'+ap(ta)+money(Math.round(ta.s/ta.n))+'</div></div>';

  /* доли категорий */
  const pn=orderedNames('расход');
  const rows=pn.map(n=>({n,x:total(period,'расход',n)})).filter(r=>r.x.has&&r.x.s>0).sort((a,b)=>b.x.s-a.x.s);
  const sumAll=rows.reduce((s,r)=>s+r.x.s,0);
  h+='<h2>Доли категорий · '+esc(title)+'</h2>';
  if(!rows.length)h+='<div class="empty">нет данных</div>';
  rows.forEach(r=>{
    const p=sumAll?r.x.s/sumAll*100:0;
    h+='<div class="share"><button data-act="scat" data-n="'+esc(r.n)+'" style="width:100%;text-align:left;background:none;padding:2px 0;min-height:0"><div class="l"><span>'+esc(r.n)+' · '+p.toFixed(1).replace('.',',')+'%</span><span>'+ap(r.x)+money(r.x.s)+'</span></div>'
      +'<div class="tr"><i style="width:'+p.toFixed(1)+'%;background:'+esc(color(r.n))+'"></i></div></button></div>';
  });

  /* самые дорогие месяцы */
  const base=mode==='month'?win12:period;      // «месяц»: прежние 12 месяцев, «год»: 12 месяцев года, а не вся лента
  const rank=base.map(m=>({m,x:A.mSum(m,'расход',cat)})).filter(r=>r.x.has).sort((a,b)=>b.x.s-a.x.s).slice(0,5);
  if(rank.length){
    h+='<h2>Самые дорогие месяцы'+(cat?' · '+esc(cat):'')+'</h2><div class="card"><table class="tbl">'+rank.map((r,i)=>'<tr><td>'+(i+1)+'. '+esc(A.mLabel(r.m))+'</td><td>'+ap(r.x)+money(r.x.s)+'</td></tr>').join('')+'</table></div>';
  }

  /* доход против расхода — только где есть оба */
  if(!cat){
    const both=base.filter(m=>A.mSum(m,'расход').has&&A.mSum(m,'доход').has);
    h+='<h2>Доход и расход · месяцы, где есть оба</h2>';
    if(!both.length)h+='<div class="empty">нет месяцев с обоими значениями</div>';
    else{
      const sh=both.slice(-24).reverse();
      h+='<div class="card"><table class="tbl"><tr><th>месяц</th><th>доход</th><th>расход</th><th>разница</th></tr>'
        +sh.map(m=>{const e=A.mSum(m,'расход'),i=A.mSum(m,'доход'),d=i.s-e.s,a=(e.a||i.a)?'≈\u00a0':'';
          return '<tr><td>'+A.MON3[+m.slice(5)-1]+' '+m.slice(2,4)+'</td><td>'+(i.a?'≈\u00a0':'')+fmt(i.s)+'</td><td>'+(e.a?'≈\u00a0':'')+fmt(e.s)+'</td><td class="'+(d<0?'bad':'good')+'">'+a+(d>0?'+':d<0?'−':'')+fmt(d)+'</td></tr>'}).join('')+'</table></div>';
    }
  }
  return h;
};
A.onAct=function(act,b){
  if(act==='smode'){ST.mode=b.dataset.k;A.render()}
  else if(act==='sprev'||act==='snext'){
    const d=act==='sprev'?-1:1;
    if(ST.mode==='month')ST.sm=A.mShift(ST.sm,d);else if(ST.mode==='year')ST.sy=String(+ST.sy+d);
    A.render();
  }
  else if(act==='scat'){keep(false,['month','year']);ST.cat=b.dataset.n||null;A.render()}
  else if(act==='sbar'){keep(true,['month']);ST.sm=b.dataset.m;ST.sy=b.dataset.m.slice(0,4);if(ST.mode==='all'||ST.mode==='year')ST.mode='month';A.render()}
};
/* лента месяцев не должна сбрасываться при нажатии на столбик или смене категории: запоминаем позицию ленты (и страницы — для столбика) */
function keep(withY,modes){          // modes — в каких режимах лента остаётся той же (после отрисовки режим не меняется)
  const c=document.querySelector('.chart.scroll,.chart.ysc');
  ST._keep=c&&modes.includes(ST.mode)?{x:c.scrollLeft,y:withY?window.scrollY:null}:(withY?{x:null,y:window.scrollY}:null);
}
})();
/* после отрисовки: в «Всё время» листаем график к последним месяцам; в «Месяц» — позиция ленты прежняя или выбранный месяц по центру.
   Возвращает true, если страница уже поставлена на прежнее место (тогда render не прокручивает её вверх). */
window.App.afterRender=function(v){
  if(v!=='stats')return false;
  const ST=window.App.ST,k=ST._keep;ST._keep=null;
  const w=document.querySelector('.chart.wide:not(.ysc)');if(w)w.scrollLeft=w.scrollWidth;
  const c=document.querySelector('.chart.scroll,.chart.ysc');if(!c)return false;
  /* выбранный месяц — один подсвеченный столбик; в «Год» — подсвечены месяцы года, берём их общий промежуток */
  const cr0=c.getBoundingClientRect(),curs=[...c.querySelectorAll('.bar.cur')];
  const pos=()=>{if(!curs.length)return null;const a=curs[0].getBoundingClientRect(),z=curs[curs.length-1].getBoundingClientRect();return{l:a.left-cr0.left+c.scrollLeft,w:z.right-a.left}};
  const center=p=>{c.scrollLeft=p.l-(c.clientWidth-p.w)/2};
  if(k&&typeof k.x==='number')c.scrollLeft=k.x;
  else if(pos())center(pos());
  const p=pos();if(p&&p.w<=c.clientWidth&&(p.l<c.scrollLeft||p.l+p.w>c.scrollLeft+c.clientWidth))center(p);   // выбранное целиком в поле зрения
  if(k&&typeof k.y==='number'){window.scrollTo(0,k.y);return true}
  return false;
};
