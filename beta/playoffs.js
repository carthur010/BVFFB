async function published(name){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),6000);
  try{
    const r=await fetch('../data/'+name+'.json?t='+Date.now(),{cache:'no-store',signal:controller.signal});
    if(!r.ok)throw Error('Data unavailable: '+name);
    return await r.json();
  }finally{clearTimeout(timer)}
}
async function seasonPack(league,lineups,status){
  const year=Math.max(...Object.keys(league.S).map(Number)),season=league.S[year];
  if(!Array.isArray(league.M)||!Array.isArray(season.T)||!season.T.length||typeof season.G!=='string'||!Number.isFinite(Date.parse(league.U))||!lineups.teams||lineups.y!==year||!Number.isInteger(lineups.wk))return null;
  const open=season.G.split(';').filter(s=>/,[QU]$/.test(s)).map(s=>+s.split(',')[0]);
  if(open.length&&Math.min(...open)!==lineups.wk)return null;
  const [history,weeks]=await Promise.all(['history','weeks'].map(published));
  if(!history.P||!history.D||!['A','AC','T','W','R','PB'].every(k=>Array.isArray(history[k]))||weeks.y!==year||!weeks.weeks)return null;
  return [league,history,lineups,weeks,status];
}
async function currentData(saved){
  try{
    const [league,lineups,status]=await Promise.all(['league','lineups','status'].map(published));
    if(Date.parse(league.U)<Date.parse(saved[0].U))return saved;
    if(league.U!==saved[0].U||status.ok!==saved[4].ok){
      const pack=await seasonPack(league,lineups,status);
      if(pack)return [...pack,saved[5]];
    }else if(lineups.y===saved[2].y&&lineups.wk===saved[2].wk&&lineups.teams&&Date.parse(lineups.U)>Date.parse(saved[2].U)){
      saved[2]=lineups;
    }
    saved[4]=status;
  }catch{/* Offline or mid-publish. The embedded copy is a complete fallback. */}
  return saved;
}

window.BOOT = function(DATA){
"use strict";
// ---------- league corrections ESPN can't express ----------
// 2012: ESPN ran all 17 weeks as regular season. The league treated Weeks 1-13 as the regular season and
// Weeks 14-17 as a 4-team playoff of two-week matchups (14+15, 16+17). Final placements follow ESPN's trophies.
(function fix2012(){
  const s=DATA.S&&DATA.S['2012']; if(!s||s.fixed) return;
  const games=s.G.split(';').map(x=>{const p=x.split(',');return {wk:+p[0],h:+p[1],hs:+p[2],a:+p[3],as:+p[4]};});
  const reg=games.filter(g=>g.wk<=13), rec={};
  s.T.forEach(t=>rec[t[0]]={w:0,l:0,t:0,pf:0,pa:0});
  reg.forEach(g=>{const H=rec[g.h],A=rec[g.a]; H.pf+=g.hs;H.pa+=g.as;A.pf+=g.as;A.pa+=g.hs; if(g.hs>g.as){H.w++;A.l++;}else if(g.as>g.hs){A.w++;H.l++;}else{H.t++;A.t++;}});
  const order=s.T.map(t=>t[0]).sort((a,b)=>(rec[b].w-rec[a].w)||(rec[b].pf-rec[a].pf));
  s.T.forEach(t=>{const r=rec[t[0]]; t[4]=order.indexOf(t[0])+1; t[5]=r.w;t[6]=r.l;t[7]=r.t;t[8]=Math.round(r.pf*100)/100;t[9]=Math.round(r.pa*100)/100;});
  const field=new Set(order.slice(0,4)), po=[];
  [[14,15],[16,17]].forEach(([w1,w2])=>{
    games.filter(g=>g.wk===w1&&field.has(g.h)&&field.has(g.a)).forEach(g=>{
      const g2=games.find(x=>x.wk===w2&&((x.h===g.h&&x.a===g.a)||(x.h===g.a&&x.a===g.h))); if(!g2) return;
      const hs=g.hs+(g2.h===g.h?g2.hs:g2.as), as=g.as+(g2.h===g.h?g2.as:g2.hs);
      po.push([w1,g.h,hs,g.a,as,'P'].join(','));});
  });
  s.G=reg.map(g=>[g.wk,g.h,g.hs,g.a,g.as,'R'].join(',')).concat(po).join(';');
  s.reg=13; s.po=4; s.fixed=true;
})();
// ---------- helpers ----------
const esc = s => String(s==null?'':s).replace(/[&<>"]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const f2 = x => (x==null||isNaN(x))?'–':(+x).toFixed(2);
const f1 = x => (x==null||isNaN(x))?'–':(+x).toFixed(1);
const f0 = x => (x==null||isNaN(x))?'–':Math.round(x).toLocaleString();
const pct = x => (x==null||isNaN(x))?'–':(x).toFixed(3).replace(/^0/,'');
const sgn = (x,d=1) => (x>0?'+':'')+(+x).toFixed(d);
const sum = a => a.reduce((s,x)=>s+x,0);
const avg = a => a.length?sum(a)/a.length:NaN;
const sd = a => {const m=avg(a);return Math.sqrt(avg(a.map(x=>(x-m)*(x-m))));};
const ord = n => n==null?'–':n+(['th','st','nd','rd'][(n%100>10&&n%100<14)?0:(n%10<4?n%10:0)]||'th');
const rec = (w,l,t) => t?`${w}-${l}-${t}`:`${w}-${l}`;

// ---------- model ----------
// Short names: first name only; a last initial is added only when two managers share a first name (e.g. Jack C. and Jack G.)
const firstOf=n=>n.includes('&')?n.split(' & ').map(x=>x.split(' ')[0]).join(' & '):n.split(' ')[0];
const firstCount={}; DATA.M.forEach(n=>{const f=firstOf(n); firstCount[f]=(firstCount[f]||0)+1;});
const M = DATA.M.map((name,i)=>{const f=firstOf(name), parts=name.split(' '); return {i,name,short:firstCount[f]>1&&!name.includes('&')?`${f} ${parts[parts.length-1][0]}.`:f};});
const YEARS = Object.keys(DATA.S).map(Number).sort((a,b)=>a-b);
const SEASONS = {};
const GAMES = [];
YEARS.forEach(y=>{
  const s = DATA.S[y];
  const teams = {};
  s.T.forEach(t=>{teams[t[0]]={id:t[0],m:t[1],n:t[2],f:t[3],seed:t[4],w:t[5],l:t[6],t:t[7],pf:t[8],pa:t[9],logo:t[10]||'',y};});
  const allG = s.G.split(';').filter(Boolean);
  const upcoming = allG.filter(x=>x.endsWith(',U')).map(x=>{const p=x.split(','); return {y,wk:+p[0],ht:teams[+p[1]],at:teams[+p[3]]};});
  const poUp = allG.filter(x=>x.endsWith(',Q')).map(x=>{const p=x.split(','); return {y,wk:+p[0],ht:teams[+p[1]],at:teams[+p[3]],po:true};});
  const games = allG.filter(x=>!x.endsWith(',U')&&!x.endsWith(',Q')).map(x=>{
    const p=x.split(','); const ht=teams[+p[1]], at=teams[+p[3]];
    return {y,wk:+p[0],ht,at,h:ht.m,a:at.m,hs:+p[2],as:+p[4],po:p[5]==='P'};
  });
  // ESPN breaks some tied scores (bench points etc.) and records them as a win and a loss.
  // Follow its official records without changing any actual score.
  {const reg=games.filter(g=>!g.po), cw={}, cl={};
   Object.values(teams).forEach(t=>{cw[t.id]=0; cl[t.id]=0;});
   reg.forEach(g=>{if(g.hs>g.as){cw[g.ht.id]++; cl[g.at.id]++;} else if(g.as>g.hs){cw[g.at.id]++; cl[g.ht.id]++;}});
   const xw=id=>teams[id].w-cw[id], xl=id=>teams[id].l-cl[id];
   reg.filter(g=>g.hs===g.as).forEach(g=>{const h=g.ht.id, a=g.at.id;
     const hw=xw(h)>0&&xl(a)>0, aw=xw(a)>0&&xl(h)>0; if(hw===aw) return;
     if(hw){g.tbWinner=g.ht; cw[h]++; cl[a]++;} else {g.tbWinner=g.at; cw[a]++; cl[h]++;} g.tb=true;});}
  const complete = s.T.every(t=>t[3]!=null);
  // Resolve playoff ties only from published advancement or finishing positions.
  const poGames=games.filter(g=>g.po);
  for(const g of poGames.filter(g=>g.hs===g.as)){
    const next=[...poGames,...poUp].filter(x=>x.wk>g.wk);
    const candidates=[g.ht,g.at].filter(t=>next.some(x=>x.ht===t||x.at===t));
    if(candidates.length===1)g.tbWinner=candidates[0];
    else if(complete&&g.ht.f!=null&&g.at.f!=null&&g.ht.f!==g.at.f)g.tbWinner=g.ht.f<g.at.f?g.ht:g.at;
    g.tb=!!g.tbWinner;
  }
  const regS=[],poS=[];
  games.forEach(g=>{(g.po?poS:regS).push(g.hs,g.as);});
  const twoWk = poS.length>0 && avg(poS) > 1.5*avg(regS);
  games.forEach(g=>{g.multi = g.po && twoWk; GAMES.push(g);});
  SEASONS[y] = {y,reg:s.reg,po:s.po,teams,list:Object.values(teams),games,complete,twoWk,upcoming,poUp};
});
const CUR = YEARS[YEARS.length-1];
const DONE = YEARS.filter(y=>SEASONS[y].complete);
const curS = SEASONS[CUR];
const curWeek = Math.max(...curS.games.map(g=>g.wk));
// game helpers
GAMES.forEach((g,i)=>{g.id=i; g.margin=Math.abs(g.hs-g.as); g.tot=g.hs+g.as; g.tie=g.hs===g.as&&!g.tbWinner;
  g.win = g.tie?null:(g.tbWinner?.m??(g.hs>g.as?g.h:g.a)); g.lose = g.tie?null:(g.win===g.h?g.a:g.h);
  g.ws = Math.max(g.hs,g.as); g.ls=Math.min(g.hs,g.as);
  g.wt = g.tbWinner||(g.hs>=g.as?g.ht:g.at); g.lt = g.wt===g.ht?g.at:g.ht;});
GAMES.sort((a,b)=>a.y-b.y||a.wk-b.wk);

// weekly context (regular season only): ranks, all-play
const weekly = {}; // key y-wk -> [{m,team,s}]
GAMES.filter(g=>!g.po).forEach(g=>{
  const k=g.y+'-'+g.wk; (weekly[k]=weekly[k]||[]).push({m:g.h,t:g.ht,s:g.hs,g},{m:g.a,t:g.at,s:g.as,g});
});
Object.values(weekly).forEach(arr=>{
  const n=arr.length;
  arr.forEach(e=>{
    let w=0; arr.forEach(o=>{if(o!==e){ if(e.s>o.s) w++; else if(e.s===o.s) w+=.5; }});
    e.apw=w; e.apl=(n-1)-w; e.rank = 1+arr.filter(o=>o.s>e.s).length; e.n=n;
    e.t.ap = e.t.ap||{w:0,l:0,hi:0,lo:0}; e.t.ap.w+=w; e.t.ap.l+=(n-1)-w;
  });
  const hi=Math.max(...arr.map(e=>e.s)), lo=Math.min(...arr.map(e=>e.s));
  arr.forEach(e=>{ if(e.s===hi) e.t.ap.hi++; if(e.s===lo) e.t.ap.lo++; e.isHi=e.s===hi; e.isLo=e.s===lo; });
});
// expected wins and luck per team-season
YEARS.forEach(y=>SEASONS[y].list.forEach(t=>{
  t.ap = t.ap||{w:0,l:0,hi:0,lo:0};
  const gp = t.ap.w+t.ap.l; t.apPct = gp?t.ap.w/gp:NaN;
  t.games = t.w+t.l+t.t; t.xw = t.apPct*t.games; t.luck = t.w + t.t/2 - t.xw;
  t.ppg = t.games? t.pf/t.games : NaN; t.papg = t.games? t.pa/t.games : NaN;
  t.wp = t.games? (t.w+t.t/2)/t.games : NaN;
  const S=SEASONS[y]; t.made = S.po>0 && t.seed<=S.po;
}));
// season-level awards
YEARS.forEach(y=>{
  const S=SEASONS[y];
  S.pfLeader = S.list.slice().sort((a,b)=>b.pf-a.pf)[0];
  S.topSeed = S.list.find(t=>t.seed===1);
  S.lgPpg = avg(S.list.map(t=>t.ppg));
  if(S.complete){
    S.champ = S.list.find(t=>t.f===1); S.ru=S.list.find(t=>t.f===2); S.third=S.list.find(t=>t.f===3);
    S.last = S.list.slice().sort((a,b)=>b.f-a.f)[0];
    const pw = [...new Set(S.games.filter(g=>g.po).map(g=>g.wk))].sort((a,b)=>a-b);
    S.final = pw.length? S.games.find(g=>g.po && g.wk===pw[pw.length-1]) : null;
  }
  S.worst = S.list.slice().sort((a,b)=>a.wp-b.wp||a.pf-b.pf)[0];
});

// per manager careers
const C = M.map(m=>({m, i:m.i, teams:[], games:[], h2h:{}, badges:{}}));
YEARS.forEach(y=>SEASONS[y].list.forEach(t=>C[t.m].teams.push(t)));
GAMES.forEach(g=>{
  [[g.h,g.a,g.hs,g.as,g.ht,g.at],[g.a,g.h,g.as,g.hs,g.at,g.ht]].forEach(([me,op,ms,os,mt,ot])=>{
    const r = g.tie?'T':g.win===me?'W':'L';
    C[me].games.push({g,op,ms,os,r,mt,ot,po:g.po,y:g.y,wk:g.wk});
  });
});
C.forEach(c=>{
  const T=c.teams, done=T.filter(t=>SEASONS[t.y].complete);
  c.name=c.m.name; c.years=T.map(t=>t.y); c.active=c.years.includes(CUR);
  c.curTeam=T[T.length-1].n; c.curLogo=T[T.length-1];
  c.seasons=T.length; c.w=sum(T.map(t=>t.w)); c.l=sum(T.map(t=>t.l)); c.t=sum(T.map(t=>t.t));
  c.gp=c.w+c.l+c.t; c.wp=(c.w+c.t/2)/c.gp; c.pf=sum(T.map(t=>t.pf)); c.pa=sum(T.map(t=>t.pa));
  c.ppg=c.pf/c.gp; c.papg=c.pa/c.gp;
  const pg=c.games.filter(x=>x.po); c.pow=pg.filter(x=>x.r==='W').length; c.pol=pg.filter(x=>x.r==='L').length;
  c.titles=done.filter(t=>t.f===1).map(t=>t.y); c.finals=done.filter(t=>t.f<=2).map(t=>t.y);
  c.rus=done.filter(t=>t.f===2).map(t=>t.y); c.thirds=done.filter(t=>t.f===3).map(t=>t.y);
  c.poApps=done.filter(t=>t.made).map(t=>t.y); c.eligible=done.filter(t=>SEASONS[t.y].po>0).length;
  c.topSeeds=done.filter(t=>t.seed===1).map(t=>t.y);
  c.pfKings=done.filter(t=>SEASONS[t.y].pfLeader===t).map(t=>t.y);
  c.best=done.length?Math.min(...done.map(t=>t.f)):null; c.avgFin=done.length?avg(done.map(t=>t.f)):NaN;
  c.apw=sum(T.map(t=>t.ap.w)); c.apl=sum(T.map(t=>t.ap.l)); c.apPct=c.apw/(c.apw+c.apl);
  c.xw=sum(T.map(t=>t.xw)); c.luck=(c.w+c.t/2)-c.xw;
  c.hiWeeks=sum(T.map(t=>t.ap.hi)); c.loWeeks=sum(T.map(t=>t.ap.lo));
  const single=c.games.filter(x=>!x.g.multi);
  c.g150=single.filter(x=>x.ms>=150).length;
  c.legacy = c.titles.length*10 + c.rus.length*5 + c.thirds.length*3 + c.poApps.length*2 + c.topSeeds.length*2 + c.pfKings.length + (c.w-c.l)*0.25;
  c.relPpg = avg(T.map(t=>t.ppg/SEASONS[t.y].lgPpg-1))*100;
  // streaks
  let best={n:0},worst={n:0},cw=null,cl=null;
  c.games.forEach(x=>{
    if(x.r==='W'){ if(!cw)cw={n:0,from:x}; cw.n++; cw.to=x; if(cw.n>best.n)best={...cw}; cl=null; }
    else if(x.r==='L'){ if(!cl)cl={n:0,from:x}; cl.n++; cl.to=x; if(cl.n>worst.n)worst={...cl}; cw=null; }
    else {cw=null;cl=null;}
  });
  c.winStreak=best; c.loseStreak=worst;
  const last=c.games[c.games.length-1]; let n=0; for(let k=c.games.length-1;k>=0&&c.games[k].r===last.r;k--)n++;
  c.curStreak = c.active? last.r+n : null;
  // playoff streak / drought (skip seasons with no playoffs)
  const seq = done.filter(t=>SEASONS[t.y].po>0);
  let ps={n:0},pd={n:0},cur1=null,cur2=null,prev=null;
  seq.forEach(t=>{
    const contiguous = prev!=null && YEARS.filter(y=>y>prev&&y<t.y&&SEASONS[y].po>0).length===0;
    if(!contiguous){cur1=null;cur2=null;}
    if(t.made){ cur1=cur1&&{...cur1,n:cur1.n+1,to:t.y}||{n:1,from:t.y,to:t.y}; if(cur1.n>ps.n)ps={...cur1}; cur2=null; }
    else { cur2=cur2&&{...cur2,n:cur2.n+1,to:t.y}||{n:1,from:t.y,to:t.y}; if(cur2.n>pd.n)pd={...cur2}; cur1=null; }
    prev=t.y;
  });
  c.poStreak=ps; c.poDrought=pd;
  // title drought: longest run of completed seasons without a title
  let td={n:0},ct=null;
  done.forEach(t=>{ if(t.f===1){ct=null;} else { ct=ct?{...ct,n:ct.n+1,to:t.y}:{n:1,from:t.y,to:t.y}; if(ct.n>td.n)td={...ct}; } });
  c.titleDrought=td; c.curDrought = c.active? (ct?ct.n:0) : null;
  // h2h
  c.games.forEach(x=>{const h=c.h2h[x.op]=c.h2h[x.op]||{w:0,l:0,t:0,pw:0,pl:0,pf:0,pa:0,n:0,list:[]};
    h.n++; h.pf+=x.ms; h.pa+=x.os; h.list.push(x);
    if(x.r==='W'){h.w++; if(x.po)h.pw++;} else if(x.r==='L'){h.l++; if(x.po)h.pl++;} else h.t++;});
});
const RANKED = C.slice().sort((a,b)=>b.legacy-a.legacy);
RANKED.forEach((c,k)=>c.rank=k+1);
const ACTIVE = RANKED.filter(c=>c.active);

// ---------- achievements ----------
const BADGES = [
  {k:'champ',name:'Champion',ab:'CH',type:'t',d:'Won the BVFFB title.'},
  {k:'final',name:'Finalist',ab:'FN',type:'a',d:'Reached the championship game and came up short.'},
  {k:'podium',name:'Podium',ab:'P3',type:'a',d:'Finished top three in the final standings.'},
  {k:'b2b',name:'Back-to-Back',ab:'BB',type:'t',d:'Won titles in consecutive seasons.'},
  {k:'wire',name:'Wire to Wire',ab:'WW',type:'t',d:'Earned the #1 seed and won the title.'},
  {k:'cinder',name:'Cinderella Run',ab:'CR',type:'a',d:'Won the title as the 4 seed or lower.'},
  {k:'break',name:'Long-Awaited Breakthrough',ab:'LB',type:'a',d:'First title after five or more seasons in the league.'},
  {k:'seed1',name:'Regular Season Crown',ab:'#1',type:'a',d:'Finished the regular season as the #1 seed.'},
  {k:'pfking',name:'Points King',ab:'PK',type:'a',d:'Scored the most points in a season.'},
  {k:'perfect',name:'Perfect Regular Season',ab:'PR',type:'t',d:'Went undefeated in the regular season.'},
  {k:'dd',name:'Double Digits',ab:'10',type:'a',d:'Won 10 or more regular season games.'},
  {k:'tophi',name:'Top Dog',ab:'TD',type:'a',d:'Posted the highest score of a regular season week.'},
  {k:'c150',name:'150 Club',ab:'15',type:'a',d:'Scored 150+ in a single week.'},
  {k:'iron',name:'Ironman',ab:'IR',type:'a',d:'Has played in every BVFFB season.'},
  {k:'toilet',name:'Toilet Bowl',ab:'TB',type:'f',d:'Finished dead last in the final standings.'},
  {k:'doormat',name:'Doormat',ab:'DM',type:'f',d:'Worst regular season record in the league.'},
  {k:'flop',name:'Top Seed Flop',ab:'TS',type:'f',d:'Earned the #1 seed and missed the title game.'},
  {k:'nopride',name:'Points, No Pride',ab:'NP',type:'f',d:'Top three in points and still missed the playoffs.'},
  {k:'snake',name:'Snakebitten',ab:'SB',type:'f',d:'Lost a week while posting a top-three score.'},
  {k:'lucky',name:'Lucky Duck',ab:'LD',type:'a',d:'Won a week with a bottom-three score.'},
  {k:'heart',name:'Heartbreaker',ab:'HB',type:'f',d:'Lost a game by less than one point.'},
  {k:'blown',name:'Blown Out',ab:'BO',type:'f',d:'Lost a game by 70 or more.'},
  {k:'dud',name:'Dud',ab:'DU',type:'f',d:'Scored under 60 in a single week.'},
  {k:'lowman',name:'Low Man',ab:'LM',type:'f',d:'Posted the lowest score of a regular season week.'},
];
const BK = Object.fromEntries(BADGES.map(b=>[b.k,b]));
function award(i,k,label){(C[i].badges[k]=C[i].badges[k]||[]).push(label);}
DONE.forEach(y=>{
  const S=SEASONS[y];
  S.list.forEach(t=>{
    if(t.f===1){award(t.m,'champ',y);
      if(S.po>0&&t.seed===1)award(t.m,'wire',y);
      if(S.po>0&&t.seed>=4)award(t.m,'cinder',`${y} (${t.seed} seed)`);
      const prevC = SEASONS[y-1]&&SEASONS[y-1].champ; if(prevC&&prevC.m===t.m)award(t.m,'b2b',`${y-1}-${y}`);
      const before=C[t.m].teams.filter(x=>x.y<y).length, prevT=C[t.m].titles.filter(x=>x<y).length;
      if(before>=5&&prevT===0)award(t.m,'break',`${y} (season ${before+1})`);
    }
    if(t.f===2&&S.po>0)award(t.m,'final',y);
    if(t.f<=3)award(t.m,'podium',`${y} (${ord(t.f)})`);
    if(t.seed===1&&S.po>0)award(t.m,'seed1',y);
    if(S.pfLeader===t)award(t.m,'pfking',`${y} (${f0(t.pf)})`);
    if(t.l===0)award(t.m,'perfect',`${y} (${rec(t.w,t.l,t.t)})`);
    if(t.w>=10)award(t.m,'dd',`${y} (${rec(t.w,t.l,t.t)})`);
    if(t===S.last)award(t.m,'toilet',y);
    if(t===S.worst)award(t.m,'doormat',`${y} (${rec(t.w,t.l,t.t)})`);
    if(t.seed===1&&S.po>0&&t.f>2)award(t.m,'flop',`${y} (finished ${ord(t.f)})`);
    const top3=S.list.slice().sort((a,b)=>b.pf-a.pf).slice(0,3);
    if(S.po>0&&top3.includes(t)&&!t.made)award(t.m,'nopride',`${y} (${f0(t.pf)} pts)`);
  });
});
Object.values(weekly).forEach(arr=>arr.forEach(e=>{
  const lbl=`${e.g.y} Wk ${e.g.wk}`;
  if(e.isHi)award(e.m,'tophi',`${lbl} (${f2(e.s)})`);
  if(e.isLo)award(e.m,'lowman',`${lbl} (${f2(e.s)})`);
  const opp = e.g.h===e.m?e.g.as:e.g.hs;
  if(e.rank<=3 && e.s<opp)award(e.m,'snake',`${lbl}: ${f2(e.s)}-${f2(opp)}`);
  if(e.rank>=e.n-2 && e.s>opp)award(e.m,'lucky',`${lbl}: ${f2(e.s)}-${f2(opp)}`);
}));
GAMES.filter(g=>!g.multi).forEach(g=>{
  const lbl=`${g.y} Wk ${g.wk}`;
  if(!g.tie&&g.margin<1)award(g.lose,'heart',`${lbl}: ${f2(g.ls)}-${f2(g.ws)}`);
  if(!g.tie&&g.margin>=70)award(g.lose,'blown',`${lbl}: ${f2(g.ls)}-${f2(g.ws)}`);
  [[g.h,g.hs],[g.a,g.as]].forEach(([m,s])=>{ if(s>=150)award(m,'c150',`${lbl} (${f2(s)})`); if(s<60)award(m,'dud',`${lbl} (${f2(s)})`); });
});
C.forEach(c=>{ if(c.seasons===YEARS.length) award(c.i,'iron',`${YEARS[0]}-${CUR}`); });

// ---------- UI primitives ----------
const initials=t=>esc((M[t?.m]?.name||'BV').split(' ').map(v=>v[0]).slice(0,2).join(''));
const tlogo=(t,sz)=>t&&t.logo&&/^https?:\/\//.test(t.logo)?`<img class="tlogo" data-initials="${initials(t)}" src="${esc(t.logo.replace(/^http:/,'https:'))}" alt="" loading="lazy" referrerpolicy="no-referrer" style="width:${sz||22}px;height:${sz||22}px" >`:t?`<span class="tlogo crest">${initials(t)}</span>`:'';
const mlink = (i,label) => `<a class="mgr" href="#franchise-${i}">${esc(label||M[i].name)}</a>`;
function finishPill(t){
  const S=SEASONS[t.y];
  if(!S.complete) return `<span class="pill p-prog">In progress</span>`;
  if(t.f===1) return `<span class="pill p-champ">Champion</span>`;
  if(t.f===2) return `<span class="pill p-ru">Runner-up</span>`;
  if(t===S.last) return `<span class="pill p-last">Last place</span>`;
  if(t.made) return `<span class="pill p-po">Playoffs</span>`;
  return `<span class="pill p-miss">Missed</span>`;
}
const TBL = {};
function table(id, cols, rows, sortK, dir){
  TBL[id]={cols,rows,sortK,dir:dir||'desc'};
  return `<div class="tblwrap" id="${id}">${tableInner(id)}</div>`;
}
function tableInner(id){
  const st=TBL[id], col=st.cols.find(c=>c.k===st.sortK);
  const rows=st.rows.slice();
  if(col){ const v=col.sv||(r=>r[col.k]); rows.sort((a,b)=>{let x=v(a),y=v(b); if(typeof x==='string')return st.dir==='asc'?x.localeCompare(y):y.localeCompare(x); x=isNaN(x)?-Infinity:x; y=isNaN(y)?-Infinity:y; return st.dir==='asc'?x-y:y-x;}); }
  return `<table><thead><tr>${st.cols.map(c=>`<th class="${c.r?'r ':''}${c.pin?'pin ':''}${c.nosort?'':'s '}${c.k===st.sortK?'sorted':''}" ${c.nosort?'':`data-t="${id}" data-k="${c.k}" tabindex="0"`}>${c.label}${c.k===st.sortK?(st.dir==='asc'?' ▲':' ▼'):''}</th>`).join('')}</tr></thead><tbody>${rows.map((r,ix)=>`<tr${id==='dsStand'&&st.sortK==='seed'&&st.dir==='asc'&&r.seed===curS.po+1&&!nowModel().up.length?' class="ds-cutoff"':''}>${st.cols.map(c=>`<td class="${c.r?'r num':''}${c.pin?' pin':''}${c.cls?' '+c.cls:''}">${c.f?c.f(r,ix):esc(r[c.k])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
document.addEventListener('click',e=>{
  const mb=e.target.closest('button[data-more]');
  if(mb){const box=mb.closest('.badges'); const on=box.classList.toggle('all'); mb.textContent=on?'Show less':`+${mb.dataset.more} more`; return;}
  const bb=e.target.closest('button[data-badge]');
  if(bb){ const wrap=bb.closest('.badgewrap'), det=wrap.querySelector('.bdetail'), b=BK[bb.dataset.badge], c=C[+bb.dataset.m];
    const open=bb.classList.contains('on');
    wrap.querySelectorAll('button.badge').forEach(x=>{x.classList.remove('on');x.setAttribute('aria-expanded','false');});
    if(open){det.hidden=true;return;}
    bb.classList.add('on'); bb.setAttribute('aria-expanded','true');
    const list=c.badges[b.k];
    det.innerHTML=`<b>${b.name}</b> <span class="sub">· ${esc(b.d)}</span><ul>${list.map(x=>`<li class="num">${esc(String(x))}</li>`).join('')}</ul>`;
    det.hidden=false; return; }
  const th=e.target.closest('th[data-t]'); if(!th)return;
  sortTh(th);
});
document.addEventListener('keydown',e=>{const th=e.target.closest&&e.target.closest('th[data-t]'); if(th&&(e.key==='Enter'||e.key===' ')){e.preventDefault();sortTh(th);}});
function sortTh(th){const id=th.dataset.t,k=th.dataset.k,st=TBL[id];
  if(st.sortK===k)st.dir=st.dir==='asc'?'desc':'asc'; else {st.sortK=k; const c=st.cols.find(c=>c.k===k); st.dir=c.asc?'asc':'desc';}
  lastSort={hash:location.hash,id,k,dir:st.dir};
  document.getElementById(id).innerHTML=tableInner(id);}

// SVG line chart
function lineChart({series, xs, yMin, yMax, invert, yFmt, h=260, yTicks, marks, endLabels, w=760}){
  const W=w,H=h,L=w<500?36:46,R=endLabels?(w<500?108:134):14,T=14,B=30, iw=W-L-R, ih=H-T-B;
  const allY=series.flatMap(s=>s.pts.filter(p=>p[1]!=null).map(p=>p[1]));
  let lo=yMin!=null?yMin:Math.min(...allY), hi=yMax!=null?yMax:Math.max(...allY);
  if(yMin==null){const pad=(hi-lo)*.1||1; lo-=pad; hi+=pad;}
  const xi=x=>L+(xs.length===1?iw/2:xs.indexOf(x)*iw/(xs.length-1));
  const yv=v=>invert? T+(v-lo)/(hi-lo)*ih : T+ih-(v-lo)/(hi-lo)*ih;
  if(!yTicks&&yMin==null){const st=(hi-lo)/4>8?10:5; lo=Math.floor(lo/st)*st; hi=Math.ceil(hi/st)*st;}
  const ticks = yTicks || (()=>{const st=(hi-lo)/4>8?10:((hi-lo)/4>3?5:(hi-lo)/4); const out=[]; for(let v=lo; v<=hi+1e-9; v+=st) out.push(v); return out.length>7?out.filter((_,k)=>k%2===0):out;})();
  let s=`<svg viewBox="0 0 ${W} ${H}" role="img">`;
  ticks.forEach(t=>{s+=`<line x1="${L}" x2="${W-R}" y1="${yv(t)}" y2="${yv(t)}" stroke="var(--line)"/><text x="${L-6}" y="${yv(t)+4}" font-size="11" text-anchor="end" fill="var(--muted)">${yFmt?yFmt(t):Math.round(t)}</text>`;});
  (marks||[]).forEach((m,mi)=>{ if(xs.indexOf(m.x)<0) return; const x=xi(m.x); s+=`<line x1="${x}" x2="${x}" y1="${T}" y2="${T+ih}" stroke="var(--muted)" stroke-dasharray="2 3"/><text x="${x+4}" y="${T+10+mi*13}" font-size="10" fill="var(--muted)">${esc(m.label)}</text>`; });
  const step=Math.ceil(xs.length/(W<500?6:12));
  xs.forEach((x,k)=>{ if(k%step===0||k===xs.length-1) s+=`<text x="${xi(x)}" y="${H-8}" font-size="11" text-anchor="middle" fill="var(--muted)">${/^\d{4}$/.test(String(x))?"'"+String(x).slice(2):x}</text>`; });
  series.forEach(se=>{
    const pts=se.pts.filter(p=>p[1]!=null);
    if(se.area&&pts.length>1){ s+=`<path d="M${xi(pts[0][0])},${T+ih} ${pts.map(p=>`L${xi(p[0])},${yv(p[1])}`).join(' ')} L${xi(pts[pts.length-1][0])},${T+ih} Z" fill="${se.color}" opacity=".12"/>`; }
    // break line on gaps
    let d='', prevIdx=null;
    se.pts.forEach(p=>{ if(p[1]==null){prevIdx=null;return;} const k=xs.indexOf(p[0]); d+=(prevIdx!=null&&k===prevIdx+1?'L':'M')+xi(p[0])+','+yv(p[1])+' '; prevIdx=k; });
    s+=`<path d="${d}" fill="none" stroke="${se.color}" stroke-width="${se.w||2.5}" stroke-linejoin="round" ${se.dash?'stroke-dasharray="5 4"':''}/>`;
    pts.forEach((p,k)=>{ const end=k===pts.length-1; s+=`<circle cx="${xi(p[0])}" cy="${yv(p[1])}" r="${end?4.5:3}" fill="${end?se.color:'var(--surface)'}" stroke="${se.color}" stroke-width="2"><title>${esc(se.name)} ${p[0]}: ${yFmt?yFmt(p[1]):p[1]}${p[2]?' · '+esc(p[2]):''}</title></circle>`; });
  });
  if(endLabels){const lab=series.map(se=>{const pts=se.pts.filter(p=>p[1]!=null), q=pts[pts.length-1]; return q?{se,x:xi(q[0]),y:yv(q[1]),v:q[1]}:null;}).filter(Boolean).sort((a,b)=>a.y-b.y);
    for(let k=1;k<lab.length;k++) if(lab[k].y-lab[k-1].y<14) lab[k].y=lab[k-1].y+14;
    const over=lab.length?lab[lab.length-1].y-(T+ih+4):0; if(over>0) lab.forEach(l=>l.y-=over);
    lab.forEach(l=>{s+=`<text x="${l.x+9}" y="${l.y+4}" font-size="12" font-weight="700" fill="${l.se.color}">${esc(l.se.name)} ${yFmt?yFmt(l.v):''}</text>`;});}
  return `<div class="chart">${s}</svg></div>`;
}
function barChart({items, h=240, yFmt, color='var(--accent)', hl, ref, low, max}){
  const W=760,H=h,L=46,R=10,T=14,B=30, iw=W-L-R, ih=H-T-B;
  const hi=max||Math.max(...items.map(i=>Math.max(i.v,i.ref||0)))*1.1, bw=iw/items.length;
  const y=v=>T+ih-v/hi*ih;
  let s=`<svg viewBox="0 0 ${W} ${H}" role="img">`;
  for(let k=0;k<=4;k++){const t=hi*k/4; s+=`<line x1="${L}" x2="${W-R}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${L-6}" y="${y(t)+4}" font-size="11" text-anchor="end" fill="var(--muted)">${yFmt?yFmt(t):Math.round(t)}</text>`;}
  items.forEach((it,k)=>{const x=L+k*bw+bw*.15; s+=`<rect x="${x}" y="${y(it.v)}" width="${bw*.7}" height="${T+ih-y(it.v)}" rx="2" fill="${hl&&hl(it)?'var(--gold)':(low&&low(it)?'var(--muted)':color)}" ${low&&low(it)?'opacity=".55"':''}><title>${esc(it.label)}: ${yFmt?yFmt(it.v):it.v}</title></rect><text x="${x+bw*.35}" y="${H-8}" font-size="11" text-anchor="middle" fill="var(--muted)">${esc(it.x)}</text>`;});
  if(items.some(i=>i.ref!=null)){ const d=items.map((it,k)=>`${k?'L':'M'}${L+k*bw+bw*.1},${y(it.ref)} L${L+k*bw+bw*.9},${y(it.ref)}`).join(' ');
    s+=`<path d="${d}" fill="none" stroke="var(--ink)" stroke-width="2" stroke-dasharray="4 3"/>`; }
  return `<div class="chart">${s}</svg></div>`;
}

// ---------- views ----------
const app=document.getElementById('app');

function historyNav(on){
  const items=[['standings','All-Time Standings'],['champions','The Champions'],['ratings','League Ratings'],['season-'+(on&&on.startsWith('season')?on.split('-')[1]:CUR),'Season Archive'],['trends','League Trends'],['timeline','League Timeline']];
  return `<div class="subtabs">${items.map(([h,l])=>`<a class="chip ${on&&(on===h||(h.startsWith('season')&&on.startsWith('season')))?'on':''}" href="#${h}">${l}</a>`).join('')}</div>`;
}
function rafters(wrap){
  return `<div class="rafters${wrap?' rafters-wrap':''}">${DONE.slice().reverse().map(y=>{const t=SEASONS[y].champ;return `<a class="banner" href="#season-${y}">${tlogo(t,30)||`<span class="tlogo ph" style="width:30px;height:30px">${esc(M[t.m].name.split(' ').map(v=>v[0]).slice(0,2).join(''))}</span>`}<span class="yr">${y}</span><span class="who">${esc(M[t.m].name)}</span><span class="tm">${esc(t.n)}</span></a>`;}).join('')}</div>`;
}

let STAND_MORE=false;
function vStandings(){
  const cols=[
    {k:'rank',label:'#',r:1,asc:1,f:r=>r.rank},
    {k:'name',label:'Manager',pin:1,f:r=>`${mlink(r.i)}<div class="sub">${esc(r.curTeam)}${r.active?'':' · former'}</div>`,sv:r=>r.name,asc:1},
    {k:'seasons',label:'Yrs',r:1},
    {k:'rec',label:'W-L-T',r:1,f:r=>rec(r.w,r.l,r.t),sv:r=>r.w},
    {k:'wp',label:'Win %',r:1,f:r=>pct(r.wp)},
    {k:'pf',label:'PF',r:1,f:r=>f0(r.pf),x:1},
    {k:'pa',label:'PA',r:1,f:r=>f0(r.pa),x:1},
    {k:'ppg',label:'PF/G',r:1,f:r=>f1(r.ppg)},
    {k:'apPct',label:'All-Play',r:1,f:r=>pct(r.apPct),x:1},
    {k:'luck',label:'Luck',r:1,f:r=>`<span class="${r.luck>=0?'pos':'neg'}">${sgn(r.luck)}</span>`,x:1},
    {k:'po',label:'Playoff W-L',r:1,f:r=>rec(r.pow,r.pol),sv:r=>r.pow,x:1},
    {k:'apps',label:'Playoffs',r:1,f:r=>`${r.poApps.length}<span class="sub">/${r.eligible}</span>`,sv:r=>r.poApps.length},
    {k:'tt',label:'Titles',r:1,f:r=>r.titles.length?`<b>${r.titles.length}</b>`:'0',sv:r=>r.titles.length*100+r.finals.length},
    {k:'fin',label:'Finals',r:1,f:r=>r.finals.length,sv:r=>r.finals.length},
    {k:'best',label:'Best',r:1,asc:1,f:r=>ord(r.best)},
    {k:'avgFin',label:'Avg Fin',r:1,asc:1,f:r=>f1(r.avgFin),x:1},
  ].filter(c=>STAND_MORE||!c.x);
  return `${historyNav('standings')}
  <div class="head"><div><h2>All-Time Standings</h2><p class="lede">Every manager who has ever held a BVFFB franchise, ${YEARS[0]} to today. Records are regular season; playoffs are tracked separately. All-Play is your record if you played every team every week. Luck is actual wins minus All-Play expected wins. Tap More stats for points, All-Play, luck and playoff records.</p></div></div>
  <div class="card"><div class="more-toggle"><label class="toggle"><input type="checkbox" id="st-more" ${STAND_MORE?'checked':''}> More stats</label></div>${table('t-stand',cols,C,'rank','asc')}</div>`;
}

function vChampions(){
  const rows=DONE.slice().reverse().map(y=>{const S=SEASONS[y];return {y,S};});
  const cols=[
    {k:'y',label:'Season',f:r=>`<a class="mgr" href="#season-${r.y}">${r.y}</a>`},
    {k:'c',label:'Champion',pin:1,nosort:1,f:r=>`${mlink(r.S.champ.m)}<div class="sub">${esc(r.S.champ.n)} · ${rec(r.S.champ.w,r.S.champ.l,r.S.champ.t)}${r.S.po?` · ${r.S.champ.seed} seed`:''}</div>`},
    {k:'ru',label:'Runner-up',nosort:1,f:r=>`${mlink(r.S.ru.m)}<div class="sub">${esc(r.S.ru.n)}</div>`},
    {k:'fs',label:'Title Game',nosort:1,f:r=>r.S.final?`<span class="num">${f2(r.S.final.ws)} – ${f2(r.S.final.ls)}</span><div class="sub">vs ${esc(M[r.S.final.lose].short)}${r.S.twoWk?' · two-week final':''}${r.y===2012?' · see note':''}</div>`:'<span class="sub">No playoff that year</span>'},
    {k:'ts',label:'#1 Seed',nosort:1,f:r=>mlink(r.S.topSeed.m,M[r.S.topSeed.m].short)},
    {k:'pl',label:'Points Leader',nosort:1,f:r=>`${mlink(r.S.pfLeader.m,M[r.S.pfLeader.m].short)} <span class="sub num">${f0(r.S.pfLeader.pf)}</span>`},
    {k:'ls',label:'Last Place',nosort:1,f:r=>mlink(r.S.last.m,M[r.S.last.m].short)},
  ];
  const tally=C.filter(c=>c.titles.length).sort((a,b)=>b.titles.length-a.titles.length||a.titles[0]-b.titles[0]);
  const seedChamps=DONE.filter(y=>SEASONS[y].po>0).map(y=>SEASONS[y].champ.seed);
  const distinct=new Set(DONE.map(y=>SEASONS[y].champ.m)).size;
  return `${historyNav('champions')}
  <div class="head"><div><h2>The Champions</h2><p class="lede">${DONE.length} completed seasons, ${distinct} different champions. </p></div></div>
  <div class="card">${rafters(true)}</div>
  <div class="grid2">
    <div class="card"><h3>Title Count</h3><div class="rec-list">${tally.map((c,k)=>`<div class="rec-row"><span class="rk">${k+1}</span><span>${mlink(c.i)}<div class="sub">${c.titles.join(', ')}</div></span><span class="val">${c.titles.length}</span></div>`).join('')}</div></div>
    <div class="card"><h3>Where Champions Come From</h3>${(()=>{const cnt=[1,2,3,4,5,6].map(s=>({s,n:seedChamps.filter(x=>x===s).length,ys:DONE.filter(y=>SEASONS[y].po>0&&SEASONS[y].champ.seed===s)})); const mx=Math.max(...cnt.map(c=>c.n));
      return `<div>${cnt.map(c=>`<div class="seedrow ${c.n===mx?'top':''}"><b>${ord(c.s)} seed</b><div><div class="seedbar"><i style="width:${mx?c.n/mx*100:0}%"></i></div><div class="sub" style="margin-top:3px">${c.ys.length?c.ys.join(', '):'never'}</div></div><span class="val num" style="text-align:right">${c.n} title${c.n===1?'':'s'}</span></div>`).join('')}</div>`;})()}<p class="note">Seed of every playoff-era champion.</p></div>
  </div>
  <div class="card">${table('t-champ',cols,rows,'y','desc')}<div style="margin-top:12px"><div class="note-box"><b>About 2012:</b> ESPN ran all 17 weeks as one regular season and set the final places by the standings, so George is listed as runner-up even though Matt is the one who played Royce in the final (Weeks 16–17).</div></div></div>`;
}

function story(c){
  const parts=[];
  if(c.titles.length) parts.push(`${c.titles.length}x champ (${c.titles.join(', ')})`); else parts.push(c.finals.length?`${c.finals.length} final${c.finals.length>1?'s':''}, no ring yet`:'still chasing a first final');
  parts.push(`${c.poApps.length} playoff trips in ${c.eligible} chances`);
  if(c.poStreak.n>=3) parts.push(`best run ${c.poStreak.from}–${c.poStreak.to}`);
  if(c.pfKings.length) parts.push(`${c.pfKings.length}x points leader`);
  if(c.active&&c.curDrought>=5&&c.titles.length) parts.push(`${c.curDrought} seasons since last title`);
  if(!c.active) parts.push(`last played ${c.years[c.years.length-1]}`);
  return parts.join(' · ');
}
function vRatings(){
  const cols=[
    {k:'rank',label:'Rank',r:1,asc:1},
    {k:'name',label:'Manager',pin:1,f:r=>mlink(r.i),sv:r=>r.name,asc:1},
    {k:'legacy',label:'Legacy Score',r:1,f:r=>`<b>${f1(r.legacy)}</b>`},
    {k:'tt',label:'Titles',r:1,f:r=>r.titles.length,sv:r=>r.titles.length},
    {k:'ru',label:'Runner-up',r:1,f:r=>r.rus.length,sv:r=>r.rus.length},
    {k:'th',label:'3rd',r:1,f:r=>r.thirds.length,sv:r=>r.thirds.length},
    {k:'pa',label:'Playoffs',r:1,f:r=>r.poApps.length,sv:r=>r.poApps.length},
    {k:'sd',label:'#1 Seeds',r:1,f:r=>r.topSeeds.length,sv:r=>r.topSeeds.length},
    {k:'relPpg',label:'Scoring vs Avg',r:1,f:r=>`<span class="${r.relPpg>=0?'pos':'neg'}">${sgn(r.relPpg)}%</span>`},
    {k:'st',label:'Legacy Context',nosort:1,cls:'story',f:r=>esc(story(r))},
  ];
  return `${historyNav('ratings')}
  <div class="head"><div><h2>League Ratings</h2><p class="lede">One number for a whole career.</p><details class="how"><summary>How it's scored</summary><p>Legacy Score: 10 per title, 5 per runner-up, 3 per third place, 2 per playoff trip, 2 per #1 seed, 1 per points crown, plus a quarter point for every regular season game over .500.</p><p>Scoring vs Avg: how far above or below the league's points per game a manager has run, season by season.</p></details></div></div>
  <div class="card">${table('t-rate',cols,C,'rank','asc')}</div>`;
}

function roundName(idx,total){const fromEnd=total-1-idx; return ['Championship','Semifinals','Quarterfinals'][fromEnd]||'Round '+(idx+1);}
let SEASON_WK={};
function roadBracket(S){
  const y=S.y, po=S.games.filter(g=>g.po);
  if(po.length){
    const wks=[...new Set(po.map(g=>g.wk))].sort((a,b)=>a-b);
    const byes=S.po===6?S.list.filter(t=>t.seed<=2&&t.made):[];
    return `<div class="card"><div class="head" style="margin-bottom:12px"><h3>Road to the Title</h3>${S.twoWk?'<span class="sub">Two-week matchups</span>':''}</div><div class="bracket2">${wks.map((w,k)=>{const gs=po.filter(g=>g.wk===w); const isF=k===wks.length-1;
      return `<div class="round2"><h4>${roundName(k,wks.length)}<span class="sub"> · ${y===2012?`Wks ${w}–${w+1}`:S.twoWk?`Period ${w}`:`Week ${w}`}</span></h4>${k===0&&byes.length?`<div class="bye">Byes: ${byes.sort((a,b)=>a.seed-b.seed).map(t=>`${esc(t.n)} (${t.seed})`).join(', ')}</div>`:''}${gs.map(g=>{const rows=[[g.ht,g.hs],[g.at,g.as]].sort((a,b)=>a[0].seed-b[0].seed);
        return `<div class="match2 ${isF?'final':''}">${rows.map(([t,s])=>{const w=s===g.ws&&!g.tie; return `<div class="${w?'w':''}"><span class="sd">${t.seed}</span><span class="tn">${esc(t.n)}<span class="sub">${esc(M[t.m].short)}</span></span><span class="num sc">${f2(s)}</span>${w&&isF?'<span class="pill p-champ">Champion</span>':''}</div>`;}).join('')}</div>`;}).join('')}</div>`;}).join('')}</div></div>`;
  }
  if(S.complete) return `<div class="card"><h3>Road to the Title</h3><p class="note">No playoff in ${y}. The best regular season record took the title.</p></div>`;
  return '';
}
function vSeason(y){
  y=+y; const S=SEASONS[y]; if(!S) return vSeason(CUR);
  const iy=YEARS.indexOf(y), prevY=YEARS[iy-1], nextY=YEARS[iy+1];
  const yearNav=`<div class="ynav">${prevY?`<a class="chip" href="#season-${prevY}" aria-label="Previous season">‹ ${prevY}</a>`:'<span></span>'}<select id="yr-sel" aria-label="Choose a season">${YEARS.slice().reverse().map(x=>`<option value="${x}" ${x===y?'selected':''}>${x} season</option>`).join('')}</select>${nextY?`<a class="chip" href="#season-${nextY}" aria-label="Next season">${nextY} ›</a>`:'<span></span>'}</div>`;
  const standings=S.list.slice().sort((a,b)=>S.complete?a.f-b.f:a.seed-b.seed);
  const cols=[
    {k:'f',label:S.complete?'Finish':'Rank',r:1,asc:1,f:r=>{const n=S.complete?r.f:r.seed; return `<span class="fin fin-${S.complete&&n<=3?n:'x'}">${n}</span>`;},sv:r=>S.complete?r.f:r.seed},
    {k:'n',label:'Team',pin:1,f:r=>`<span class="tl-row">${tlogo(r,26)}<span><b>${esc(r.n)}</b><div class="sub">${mlink(r.m)}</div></span></span>`,asc:1},
    {k:'seed',label:'Seed',r:1,asc:1},
    {k:'wp',label:'Record',r:1,f:r=>rec(r.w,r.l,r.t)},
    {k:'pf',label:'PF',r:1,f:r=>f2(r.pf)},
    {k:'pa',label:'PA',r:1,f:r=>f2(r.pa)},
    {k:'apPct',label:'All-Play',r:1,f:r=>`${f0(r.ap.w)}-${f0(r.ap.l)}`},
    {k:'luck',label:'Luck',r:1,f:r=>`<span class="${r.luck>=0?'pos':'neg'}">${sgn(r.luck)}</span>`},
    {k:'res',label:'Result',nosort:1,f:r=>finishPill(r)},
  ];
  const reg=S.games.filter(g=>!g.po), po=S.games.filter(g=>g.po);
  const nmL=i=>mlink(i,M[i].name);
  // ---- hero
  let story='', hero='';
  if(S.complete){const ch=S.champ, fin=S.final;
    story=`${nmL(ch.m)} won the ${y} title with ${esc(ch.n)}, going ${rec(ch.w,ch.l,ch.t)}${S.po?` as the ${ord(ch.seed)} seed`:''}${fin?` and beating ${nmL(fin.lose)} ${f2(fin.ws)}–${f2(fin.ls)} in the final`:''}. `;
    if(S.topSeed!==ch) story+=`${nmL(S.topSeed.m)} had the best regular season at ${rec(S.topSeed.w,S.topSeed.l,S.topSeed.t)}${S.topSeed.f?` but finished ${ord(S.topSeed.f)}`:''}. `;
    story+=`${S.pfLeader===ch?'The champion also':nmL(S.pfLeader.m)} led the league with ${f0(S.pfLeader.pf)} points, and ${nmL(S.last.m)} finished last.`;
    hero=`<a class="banner s-banner" href="#franchise-${ch.m}"><span class="sub" style="color:#b8c0d4;text-transform:uppercase;letter-spacing:.08em;font-weight:700;font-size:11px">Champion</span><span class="yr">${y}</span><span class="who">${esc(M[ch.m].name)}</span><span class="tm">${esc(ch.n)}</span><span class="tm">${rec(ch.w,ch.l,ch.t)}${S.po?` · ${ord(ch.seed)} seed`:''}</span></a>`;
  } else { const lead=S.list.slice().sort((a,b)=>a.seed-b.seed)[0];
    story=`Through Week ${curWeek}, ${nmL(lead.m)} leads at ${rec(lead.w,lead.l,lead.t)}. ${S.pfLeader===lead?'They have also':nmL(S.pfLeader.m)+' has'} scored the most points (${f0(S.pfLeader.pf)}). <a class="mgr" href="#now">Follow the ${y} race</a>.`;
    hero=`<div class="banner s-banner s-live"><span class="sub" style="color:#b8c0d4;text-transform:uppercase;letter-spacing:.08em;font-weight:700;font-size:11px">In progress</span><span class="yr">${y}</span><span class="who">Week ${curWeek} of ${S.reg}</span><span class="tm">Leader: ${esc(M[lead.m].name)}</span></div>`; }
  const facts=[[S.list.length,'Teams'],[S.reg,'Regular season weeks'],[S.po||'None','Playoff teams'],[f1(S.lgPpg),'Avg score']];
  // ---- superlatives
  const L=S.list, sup=[];
  const T=(k,who,v,d,grp)=>sup.push({k,who,v,d,grp});
  if(S.complete&&S.ru) T('Runner-up',S.ru.m,esc(S.ru.n),S.final?`lost ${f2(S.final.ls)}–${f2(S.final.ws)}`:rec(S.ru.w,S.ru.l,S.ru.t),'r');
  T('#1 Seed',S.topSeed.m,rec(S.topSeed.w,S.topSeed.l,S.topSeed.t),esc(S.topSeed.n),'r');
  T('Points Leader',S.pfLeader.m,f0(S.pfLeader.pf)+' pts',esc(S.pfLeader.n),'r');
  const hiG=reg.slice().sort((a,b)=>b.ws-a.ws)[0], blow=reg.filter(g=>!g.tie).sort((a,b)=>b.margin-a.margin)[0];
  if(hiG) T('High Score',hiG.win||hiG.h,f2(hiG.ws),`Week ${hiG.wk}`,'r');
  if(blow) T('Biggest Blowout',blow.win,'+'+f1(blow.margin),`over ${esc(M[blow.lose].short)}, Week ${blow.wk}`,'r');
  if(S.complete) T('Last Place',S.last.m,esc(S.last.n),rec(S.last.w,S.last.l,S.last.t),'r');
  const best=L.slice().sort((a,b)=>b.apPct-a.apPct)[0]; T('Best Team',best.m,'All-Play '+pct(best.apPct),esc(best.n),'a');
  const lk=L.slice().sort((a,b)=>b.luck-a.luck); T('Luckiest',lk[0].m,sgn(lk[0].luck)+' wins',esc(lk[0].n),'a'); T('Unluckiest',lk[lk.length-1].m,sgn(lk[lk.length-1].luck)+' wins',esc(lk[lk.length-1].n),'a');
  const delta=L.map(t=>{const p=C[t.m].teams.find(x=>x.y===y-1); return p?{t,p,d:t.wp-p.wp}:null;}).filter(Boolean);
  if(delta.length){const up=delta.slice().sort((a,b)=>b.d-a.d)[0], dn=delta.slice().sort((a,b)=>a.d-b.d)[0];
    if(up.d>0) T('Comeback Team',up.t.m,rec(up.t.w,up.t.l,up.t.t),`from ${rec(up.p.w,up.p.l,up.p.t)} in ${y-1}`,'a');
    if(dn.d<0) T('Biggest Drop-off',dn.t.m,rec(dn.t.w,dn.t.l,dn.t.t),`from ${rec(dn.p.w,dn.p.l,dn.p.t)} in ${y-1}`,'a');}
  const td=L.slice().sort((a,b)=>b.ap.hi-a.ap.hi)[0]; T('Top Dog',td.m,`${td.ap.hi} week${td.ap.hi===1?'':'s'}`,'most weekly high scores','a');
  const tough=L.slice().sort((a,b)=>b.pa-a.pa)[0]; T('Toughest Schedule',tough.m,f0(tough.pa)+' PA',esc(tough.n),'a');
  const supHtml=g=>sup.filter(s=>s.grp===g).map(s=>`<div class="sup"><div class="k">${s.k}</div><div class="who">${mlink(s.who,M[s.who].name)}</div><div class="v num">${s.v}</div><div class="sub">${s.d}</div></div>`).join('');
  // ---- standings with cut line
  const standRows=standings;
  // ---- bracket
  const bracket=roadBracket(S);
  // ---- weekly results, one week at a time
  const wks=[...new Set(reg.map(g=>g.wk))].sort((a,b)=>a-b);
  let wsel=SEASON_WK[y]; if(!wks.includes(wsel)) wsel=wks[wks.length-1];
  const wg=reg.filter(g=>g.wk===wsel);
  const wHi=wg.length?Math.max(...wg.flatMap(g=>[g.hs,g.as])):0;
  const side=(t,s,win)=>`<div class="rs ${win?'w':''}"><span class="tn">${esc(t.n)}<span class="sub">${esc(M[t.m].short)}</span></span><span class="num sc">${f2(s)}${s===wHi?' <span class="pill p-champ" title="Top score of the week">Top</span>':''}</span></div>`;
  const weeksHtml=wks.length?`<div class="card" id="wk-card"><div class="head" style="margin-bottom:10px"><h3>Weekly Results</h3><div class="wkpick">${wks.map(w=>`<button type="button" class="wkb ${w===wsel?'on':''}" data-y="${y}" data-wk="${w}" aria-pressed="${w===wsel}">${w}</button>`).join('')}</div></div>
    <div class="results">${wg.map(g=>`<div class="res">${side(g.wt,g.ws,!g.tie)}${side(g.lt,g.ls,false)}<div class="sub mg">${g.tie?'Tie':`by ${f2(g.margin)}`}</div></div>`).join('')}</div></div>`:'';
  return `${historyNav('season-'+y)}
  <div class="s-hero">${hero}<div class="s-copy"><div class="head" style="align-items:center"><h2>${y} Season</h2>${yearNav}</div><p class="story">${story}</p>${y===2012?`<div class="note-box"><b>About 2012:</b> ESPN ran all 17 weeks as one regular season and set the final places by the standings, so George is listed as runner-up even though Matt is the one who played Royce in the final (Weeks 16–17).</div>`:''}<div class="strip">${facts.map(f=>`<div><div class="v num">${f[0]}</div><div class="k">${f[1]}</div></div>`).join('')}</div></div></div>
  <div class="card"><h3>Superlatives</h3><div class="sup-grid">${supHtml('r')}</div><div class="sup-grid" style="margin-top:10px">${supHtml('a')}</div></div>
  <div class="card"><h3>${S.complete?'Final Standings':'Standings'}</h3>${table('t-season',cols,standRows,'f','asc')}${S.po?`<p class="note">${S.po} teams made the playoff${S.po===6?'; the top two seeds had byes':''}.</p>`:''}</div>
  ${S.complete?schedGrid(S):''}
  ${bracket}${weeksHtml}`;
}

function vTrends(){
  const xs=YEARS, live=!curS.complete;
  const regOf=y=>SEASONS[y].games.filter(g=>!g.po);
  const scoresOf=y=>regOf(y).flatMap(g=>[g.hs,g.as]);
  const median=a=>{const s=a.slice().sort((x,y)=>x-y),n=s.length;return n?(n%2?s[(n-1)/2]:(s[n/2-1]+s[n/2])/2):NaN;};
  // scoring
  const avgS=xs.map(y=>[y,avg(scoresOf(y))]);
  const medS=xs.map(y=>[y,median(scoresOf(y))]);
  const hiS=xs.map(y=>[y,Math.max(...SEASONS[y].games.filter(g=>!g.multi).flatMap(g=>[g.hs,g.as]))]);
  const loS=xs.map(y=>[y,Math.min(...SEASONS[y].games.filter(g=>!g.multi).flatMap(g=>[g.hs,g.as]))]);
  // eras
  const ERA=[[2011,2013,'Early days','var(--muted)'],[2014,2018,'Decimal era','var(--gold)'],[2019,2022,'Expansion years','var(--ink)'],[2023,CUR,'Modern era','var(--accent)']];
  const eraYears=e=>YEARS.filter(y=>y>=e[0]&&y<=e[1]);
  // distribution
  const bins=[]; for(let b=40;b<=170;b+=10) bins.push(b);
  const binLbl=b=>b===40?'<50':b===170?'170+':String(b);
  const dist=ERA.map(e=>{const sc=eraYears(e).flatMap(scoresOf); return {e,pts:bins.map(b=>[binLbl(b), sc.filter(s=>b===40?s<50:b===170?s>=170:(s>=b&&s<b+10)).length/sc.length*100])};});
  // scoring by week of season
  const weeksN=14, wkx=Array.from({length:weeksN},(_,k)=>k+1);
  const wkLine=(ys)=>wkx.map(w=>{const sc=ys.flatMap(y=>regOf(y).filter(g=>g.wk===w).flatMap(g=>[g.hs,g.as]));return [w,sc.length?avg(sc):null];});
  const early=YEARS.filter(y=>y<=2018), modern=YEARS.filter(y=>y>=2019);
  // parity + concentration
  const done=xs.filter(y=>SEASONS[y].complete);
  const parity=done.map(y=>({x:"'"+String(y).slice(2),label:String(y),v:sd(SEASONS[y].list.map(t=>t.wp))}));
  const seen=new Set(); const conc=done.map(y=>{seen.add(SEASONS[y].champ.m); return [y,seen.size];});
  // closeness
  const marg=xs.map(y=>[y,avg(regOf(y).map(g=>g.margin))]);
  const close=xs.map(y=>{const r=regOf(y);return [y,r.filter(g=>g.margin<10).length/r.length*100];});
  const blow=xs.map(y=>{const r=regOf(y);return [y,r.filter(g=>g.margin>=50).length/r.length*100];});
  // playoffs: chalk rate and scoring
  const poYears=done.filter(y=>SEASONS[y].po>0);
  const chalk=poYears.map(y=>{const P=SEASONS[y].games.filter(g=>g.po&&!g.tie&&g.ht.seed!==g.at.seed); const fav=P.filter(g=>Math.min(g.ht.seed,g.at.seed)===g.wt.seed).length; return {x:"'"+String(y).slice(2),label:`${y}: favorites won ${fav} of ${P.length}`,v:P.length?fav/P.length*100:0};});
  const chalkAll=(()=>{const P=poYears.flatMap(y=>SEASONS[y].games.filter(g=>g.po&&!g.tie&&g.ht.seed!==g.at.seed)); return P.filter(g=>Math.min(g.ht.seed,g.at.seed)===g.wt.seed).length/P.length*100;})();
  const poVsReg=xs.map(y=>{const S=SEASONS[y]; const P=S.games.filter(g=>g.po&&!g.multi).flatMap(g=>[g.hs,g.as]); return [y,P.length?avg(P):null];});
  const topSeedTitles=poYears.filter(y=>SEASONS[y].champ.seed<=2).length;
  // KPIs
  const eraAvg=e=>avg(eraYears(e).flatMap(scoresOf));
  const allReg=GAMES.filter(g=>!g.po);
  const kpis=[
    ['Avg score, modern era',f1(eraAvg(ERA[3])),`up from ${f1(eraAvg(ERA[0]))} in ${ERA[0][0]}–${ERA[0][1]}`],
    ['Games decided by under 10',f0(allReg.filter(g=>g.margin<10).length/allReg.length*100)+'%',`${allReg.filter(g=>g.margin<10).length} of ${allReg.length} regular season games`],
    ['Different champions',new Set(done.map(y=>SEASONS[y].champ.m)).size,`in ${done.length} completed seasons`],
    ['Favorites in the playoffs',f0(chalkAll)+'%','of playoff games won by the higher seed'],
    ['Top-2 seed champions',`${topSeedTitles} of ${poYears.length}`,'titles won by a 1 or 2 seed'],
  ];
  // finish heatmap
  const hmRows=RANKED.map(c=>{const by=Object.fromEntries(c.teams.map(t=>[t.y,t]));
    return `<tr><th class="pin rowh" style="text-align:left">${mlink(c.i,c.m.short)}</th>${xs.map(y=>{const t=by[y]; if(!t) return '<td class="hm-empty"></td>'; const S=SEASONS[y];
      if(!S.complete) return `<td class="hm hm-live" title="${y} ${esc(t.n)}: currently ${ord(t.seed)}">${t.seed}</td>`;
      const cls=t.f===1?'hm-1':t.f===2?'hm-2':t===S.last?'hm-last':t.made?'hm-po':'hm-miss';
      return `<td class="hm ${cls}" title="${y} ${esc(t.n)}: ${rec(t.w,t.l,t.t)}, finished ${ord(t.f)}"><a href="#season-${y}">${t.f}</a></td>`;}).join('')}</tr>`;}).join('');
  const eraRows=ERA.map(e=>{const ys=eraYears(e); const g=ys.flatMap(regOf); const ch=ys.filter(y=>SEASONS[y].complete).map(y=>M[SEASONS[y].champ.m].short);
    return {n:e[2],span:`${e[0]}–${e[1]===CUR?'now':e[1]}`,ppg:avg(g.flatMap(x=>[x.hs,x.as])),mg:avg(g.map(x=>x.margin)),cl:g.filter(x=>x.margin<10).length/g.length*100,teams:Math.max(...ys.map(y=>SEASONS[y].list.length)),champs:ch.join(', ')||'TBD'};});
  const legend=items=>`<div class="legend">${items.map(([c,l])=>`<span style="--c:${c}">${l}</span>`).join('')}</div>`;
  return `${historyNav('trends')}
  <div class="head"><div><h2>League Trends</h2><p class="lede">How scoring, balance and the playoffs have changed since ${YEARS[0]}. Whole-number scoring ended in 2014 and the league grew from 8 teams to 12, so some jumps track rule changes as much as talent.</p></div></div>
  <div class="tiles">${kpis.map(k=>`<div class="tile"><div class="k">${k[0]}</div><div class="v num">${k[1]}</div><div class="sub">${esc(k[2])}</div></div>`).join('')}</div>
  <div class="card"><h3>Scoring by Season</h3>${legend([['var(--gold)','Season high'],['var(--accent)','Average'],['var(--ink)','Median'],['var(--muted)','Season low']])}
  ${lineChart({xs,series:[{name:'High',color:'var(--gold)',pts:hiS},{name:'Average',color:'var(--accent)',pts:avgS,area:1},{name:'Median',color:'var(--ink)',pts:medS,w:1.5,dash:1},{name:'Low',color:'var(--muted)',pts:loS,dash:1}],yMin:0,yMax:220,yTicks:[0,50,100,150,200],yFmt:v=>v.toFixed(0),marks:[{x:2014,label:'Decimal scoring'},{x:2015,label:'12 teams'}]})}${live?`<p class="note">${CUR} is in progress, so its high and low can still move.</p>`:''}</div>
  <div class="grid2">
    <div class="card"><h3>Score Distribution by Era</h3>${legend(ERA.map(e=>[e[3],`${e[2]} (${e[0]}–${e[1]===CUR?'now':String(e[1]).slice(2)})`]))}
      ${lineChart({xs:bins.map(binLbl),series:dist.map(d=>({name:d.e[2],color:d.e[3],pts:d.pts,w:2})),yMin:0,yFmt:v=>v.toFixed(0)+'%',h:240})}
      <p class="note">Share of regular season scores in each 10-point range. The whole curve has shifted right as scoring has climbed.</p></div>
    <div class="card"><h3>Scoring by Week of the Season</h3>${legend([['var(--muted)','2011–2018'],['var(--accent)','2019–now']])}
      ${lineChart({xs:wkx,series:[{name:'2011–2018',color:'var(--muted)',pts:wkLine(early)},{name:'2019–now',color:'var(--accent)',pts:wkLine(modern),area:1}],yFmt:v=>v.toFixed(0),h:240})}
      <p class="note">Average team score in each regular season week. Bye weeks and injuries usually show up as a mid-season dip.</p></div>
  </div>
  <div class="grid2">
    <div class="card"><h3>Parity Index</h3>${barChart({items:parity,yFmt:v=>v.toFixed(2),hl:i=>i.v===Math.min(...parity.map(p=>p.v))})}<p class="note">Spread of regular season win percentage. Lower means a tighter league. Gold marks the most balanced season.</p></div>
    <div class="card"><h3>Title Concentration</h3>${lineChart({xs:done,series:[{name:'Different champions so far',color:'var(--gold)',pts:conc,area:1}],yMin:0,yMax:Math.max(10,seen.size+1),yFmt:v=>v.toFixed(0),h:240})}<p class="note">Running count of different champions. A flat stretch means repeat winners; a climb means new blood.</p></div>
  </div>
  <div class="grid2">
    <div class="card"><h3>How Close Are the Games</h3>${legend([['var(--accent)','Avg margin of victory'],['var(--ink)','% decided by under 10'],['var(--gold)','% blowouts (50+)']])}${lineChart({xs,series:[{name:'Avg margin',color:'var(--accent)',pts:marg},{name:'% within 10',color:'var(--ink)',pts:close,dash:1},{name:'% blowouts',color:'var(--gold)',pts:blow,w:2}],yMin:0,yMax:50,yTicks:[0,10,20,30,40,50],yFmt:v=>v.toFixed(0)})}</div>
    <div class="card"><h3>Do Favorites Win in the Playoffs?</h3>${barChart({items:chalk,yFmt:v=>v.toFixed(0)+'%',h:240,low:i=>i.v<50,max:100})}<p class="note">Share of playoff games won by the higher seed each season. Grey bars are years when the underdogs won more often.</p></div>
  </div>
  <div class="card"><h3>Playoff vs. Regular Season Scoring</h3>${legend([['var(--accent)','Regular season average'],['var(--gold)','Playoff average']])}${lineChart({xs,series:[{name:'Regular season',color:'var(--accent)',pts:avgS},{name:'Playoffs',color:'var(--gold)',pts:poVsReg}],yFmt:v=>v.toFixed(0),h:220})}<p class="note">Single-week playoff games only, so the two-week playoff seasons are left blank.</p></div>
  <div class="card"><div class="head" style="margin-bottom:8px"><h3>Finish Heatmap</h3><div class="legend"><span style="--c:var(--gold)">Champion</span><span style="--c:#9aa3b8">Runner-up</span><span style="--c:var(--good)">Playoffs</span><span style="--c:var(--bad)">Last place</span></div></div>
    <div class="tblwrap"><table class="heat"><thead><tr><th class="pin"></th>${xs.map(y=>`<th><a href="#season-${y}">'${String(y).slice(2)}</a></th>`).join('')}</tr></thead><tbody>${hmRows}</tbody></table></div>
    <p class="note">Every manager's final finish in every season, ordered by Legacy Score. ${live?`${CUR} shows the current seed. `:''}Tap a cell for that season.</p></div>
  <div class="card"><h3>Eras</h3>${table('t-era',[{k:'n',label:'Era',nosort:1,pin:1,f:r=>`<b>${r.n}</b>`},{k:'span',label:'Seasons',nosort:1},{k:'teams',label:'Teams',r:1,nosort:1},{k:'ppg',label:'Avg Score',r:1,nosort:1,f:r=>f1(r.ppg)},{k:'mg',label:'Avg Margin',r:1,nosort:1,f:r=>f1(r.mg)},{k:'cl',label:'Close Games',r:1,nosort:1,f:r=>f0(r.cl)+'%'},{k:'champs',label:'Champions',nosort:1,cls:'story'}],eraRows,null)}</div>`;
}

// ----- Record book -----
const ERAS=[['all','All-time'],['2011-2013','2011–2013'],['2014-2018','2014–2018'],['2019-2022','2019–2022'],['2023-2099','2023–now']];
let REC_F={type:'all',era:'all',active:false,n:5};
// running records entering each regular season game
YEARS.forEach(y=>{const run={}; SEASONS[y].games.filter(g=>!g.po).sort((a,b)=>a.wk-b.wk).forEach(g=>{
  [g.ht,g.at].forEach(t=>{run[t.id]=run[t.id]||{w:0,l:0,t:0};});
  g.hRec={...run[g.ht.id]}; g.aRec={...run[g.at.id]};
  if(!g.tie&&g.wt===g.ht){run[g.ht.id].w++;run[g.at.id].l++;} else if(!g.tie&&g.wt===g.at){run[g.at.id].w++;run[g.ht.id].l++;} else {run[g.ht.id].t++;run[g.at.id].t++;}
});});
// weekly averages
Object.values(weekly).forEach(arr=>{const a=avg(arr.map(e=>e.s)); arr.forEach(e=>{e.wavg=a; e.diff=e.s-a;});});
// season-level extras per team
YEARS.forEach(y=>SEASONS[y].list.forEach(t=>{
  const gs=SEASONS[y].games.filter(g=>!g.po&&(g.ht===t||g.at===t)).sort((a,b)=>a.wk-b.wk);
  const sc=gs.map(g=>g.ht===t?g.hs:g.as), res=gs.map(g=>{const m=g.ht===t?g.hs:g.as,o=g.ht===t?g.as:g.hs;return m>o?'W':m<o?'L':'T';});
  let k=0; while(k<res.length&&res[k]==='W')k++; t.startW=k; k=0; while(k<res.length&&res[k]==='L')k++; t.startL=k;
  t.cv = sc.length>2? sd(sc)/avg(sc)*100 : NaN;
  t.diffpg = t.games? (t.pf-t.pa)/t.games : NaN;
  const pg=SEASONS[y].games.filter(g=>g.po&&(g.ht===t||g.at===t)).sort((a,b)=>a.wk-b.wk);
  t.poPts = pg.length&&!SEASONS[y].twoWk ? sum(pg.map(g=>g.ht===t?g.hs:g.as)) : null; t.poGames=pg.length;
  t.firstExit = pg.length>0 && (pg[0].lose===t.m);
}));

function recList(title, items, fmt, sub){
  const rows=items.slice(0,REC_F.n);
  return `<div class="card"><h3>${title}</h3>${sub?`<p class="note" style="margin:-6px 0 8px">${sub}</p>`:''}<div class="rec-list">${rows.length?rows.map((it,k)=>`<div class="rec-row"><span class="rk">${k+1}</span><span>${it.who}<div class="sub">${it.det}</div></span><span class="val">${fmt(it.v)}</span></div>`).join(''):'<p class="note">Nothing matches these filters.</p>'}</div></div>`;
}
function gd(g){return `${g.y} Wk ${g.wk}${g.po?' · playoffs':''}`;}
function vRecords(sec){
  sec=sec||'games';
  const secs=[['games','Single Game'],['seasons','Season'],['playoffs','Playoffs'],['streaks','Streaks & Droughts'],['career','Career']];
  secs.push(['players','Players']);
  const nav=`<div class="subtabs">${secs.map(([k,l])=>`<a class="chip ${k===sec?'on':''}" href="#records-${k}">${l}</a>`).join('')}</div>`;
  if(sec==='players') return vPlayerRecords(nav);
  const [ea,eb]=REC_F.era==='all'?[0,9999]:REC_F.era.split('-').map(Number);
  const inEra=y=>y>=ea&&y<=eb, okM=m=>!REC_F.active||C[m].active;
  const typeOk=g=>REC_F.type==='all'||(REC_F.type==='reg'?!g.po:g.po);
  const careerSec = sec==='streaks'||sec==='career';
  const filters=`<div class="card ctrl" style="padding:12px 16px">
    ${careerSec?'':`<label for="rf-type">Games</label><select id="rf-type"><option value="all" ${REC_F.type==='all'?'selected':''}>Regular season + playoffs</option><option value="reg" ${REC_F.type==='reg'?'selected':''}>Regular season</option><option value="po" ${REC_F.type==='po'?'selected':''}>Playoffs</option></select>
    <label for="rf-era">Era</label><select id="rf-era">${ERAS.map(([v,l])=>`<option value="${v}" ${REC_F.era===v?'selected':''}>${l}</option>`).join('')}</select>`}
    <label class="toggle"><input type="checkbox" id="rf-active" ${REC_F.active?'checked':''}> Active managers only</label>
    <label for="rf-n">Show</label><select id="rf-n"><option value="5" ${REC_F.n===5?'selected':''}>Top 5</option><option value="10" ${REC_F.n===10?'selected':''}>Top 10</option></select>
    ${careerSec?'<span class="note">Career records cover every season, so the game and era filters don\'t apply here.</span>':''}
  </div>`;
  const G0=GAMES.filter(g=>inEra(g.y)&&typeOk(g)), SG=G0.filter(g=>!g.multi);
  const scores=SG.flatMap(g=>[{m:g.h,t:g.ht,s:g.hs,op:g.a,os:g.as,g},{m:g.a,t:g.at,s:g.as,op:g.h,os:g.hs,g}]).filter(x=>okM(x.m));
  const W=SG.filter(g=>!g.tie&&okM(g.win));
  const sc=(a,dir,key)=>a.slice().sort((x,y)=>dir*(y[key]-x[key]));
  const wk=Object.values(weekly).flat().filter(e=>inEra(e.g.y)&&REC_F.type!=='po'&&okM(e.m));
  let body='';
  if(sec==='games'){
    const upsets=W.filter(g=>!g.po&&g.wk>=4).map(g=>{const wr=g.win===g.h?g.hRec:g.aRec, lr=g.win===g.h?g.aRec:g.hRec; const wp=r=>(r.w+r.t/2)/Math.max(1,r.w+r.l+r.t); return {g,wr,lr,v:wp(lr)-wp(wr)};}).filter(x=>x.v>0).sort((a,b)=>b.v-a.v||b.lr.w-a.lr.w);
    const badBeats=wk.filter(e=>e.rank===2&&e.s<(e.g.h===e.m?e.g.as:e.g.hs)).sort((a,b)=>b.s-a.s);
    const weeks={}; wk.forEach(e=>{const k=e.g.y+'-'+e.g.wk; (weeks[k]=weeks[k]||{y:e.g.y,wk:e.g.wk,arr:[]}).arr.push(e.s);});
    const wl=Object.values(weeks).map(w=>({...w,a:avg(w.arr)}));
    body=`<div class="grid-rec">
    ${recList('Highest Score',sc(scores,1,'s').map(x=>({v:x.s,who:mlink(x.m),det:`${esc(x.t.n)} vs ${esc(M[x.op].short)} · ${gd(x.g)}`})),f2)}
    ${recList('Lowest Score',sc(scores,-1,'s').map(x=>({v:x.s,who:mlink(x.m),det:`${esc(x.t.n)} vs ${esc(M[x.op].short)} · ${gd(x.g)}`})),f2)}
    ${recList('Biggest Blowout',sc(W,1,'margin').map(g=>({v:g.margin,who:mlink(g.win),det:`${f2(g.ws)}-${f2(g.ls)} over ${esc(M[g.lose].short)} · ${gd(g)}`})),f2)}
    ${recList('Closest Game',W.slice().sort((a,b)=>a.margin-b.margin).map(g=>({v:g.margin,who:mlink(g.win),det:`${f2(g.ws)}-${f2(g.ls)} over ${esc(M[g.lose].short)} · ${gd(g)}`})),f2)}
    ${recList('Biggest Upset',upsets.map(x=>({v:x,who:mlink(x.g.win),det:`${rec(x.wr.w,x.wr.l,x.wr.t)} team beat ${esc(M[x.g.lose].short)} at ${rec(x.lr.w,x.lr.l,x.lr.t)} · ${gd(x.g)}`})),x=>`${rec(x.wr.w,x.wr.l)} > ${rec(x.lr.w,x.lr.l)}`,'Records entering the game, Week 4 on')}
    ${recList('Bad Beat',badBeats.map(e=>({v:e.s,who:mlink(e.m),det:`Lost to ${esc(M[e.g.h===e.m?e.g.a:e.g.h].short)}, the only team that outscored them · ${gd(e.g)}`})),f2,'Second-best score of the week, and it ran into the best')}
    ${recList('Best Week vs League',wk.slice().sort((a,b)=>b.diff-a.diff).map(e=>({v:e.diff,who:mlink(e.m),det:`${f2(e.s)} vs a ${f1(e.wavg)} league average · ${gd(e.g)}`})),v=>sgn(v,1),'Points above that week\'s league average')}
    ${recList('Worst Week vs League',wk.slice().sort((a,b)=>a.diff-b.diff).map(e=>({v:e.diff,who:mlink(e.m),det:`${f2(e.s)} vs a ${f1(e.wavg)} league average · ${gd(e.g)}`})),v=>sgn(v,1))}
    ${recList('Highest Score in a Loss',W.slice().sort((a,b)=>b.ls-a.ls).map(g=>({v:g.ls,who:mlink(g.lose),det:`lost to ${esc(M[g.win].short)} ${f2(g.ws)}-${f2(g.ls)} · ${gd(g)}`})).filter(x=>okM(+x.who.match(/franchise-(\d+)/)[1])),f2)}
    ${recList('Lowest Score in a Win',W.slice().sort((a,b)=>a.ws-b.ws).map(g=>({v:g.ws,who:mlink(g.win),det:`beat ${esc(M[g.lose].short)} ${f2(g.ws)}-${f2(g.ls)} · ${gd(g)}`})),f2)}
    ${recList('Highest Scoring Week',wl.slice().sort((a,b)=>b.a-a.a).map(w=>({v:w.a,who:`<a class="mgr" href="#season-${w.y}">${w.y} Week ${w.wk}</a>`,det:`${f0(sum(w.arr))} total points across ${w.arr.length} teams`})),f1,'League-wide average team score')}
    ${recList('Lowest Scoring Week',wl.slice().sort((a,b)=>a.a-b.a).map(w=>({v:w.a,who:`<a class="mgr" href="#season-${w.y}">${w.y} Week ${w.wk}</a>`,det:`${f0(sum(w.arr))} total points across ${w.arr.length} teams`})),f1)}
    </div>`;
  } else if(sec==='seasons'){
    const TS=DONE.filter(inEra).flatMap(y=>SEASONS[y].list).filter(t=>okM(t.m));
    const tw=t=>mlink(t.m), td=t=>`${esc(t.n)} · ${t.y} · ${rec(t.w,t.l,t.t)}`;
    const poS=TS.filter(t=>SEASONS[t.y].po>0);
    const turn=[]; TS.forEach(t=>{const p=C[t.m].teams.find(x=>x.y===t.y-1); if(p&&SEASONS[p.y].complete) turn.push({t,p,v:(t.wp-p.wp)*100});});
    body=`<p class="note">Completed seasons only. Per-game numbers keep 12, 13, 14 and 17-week seasons comparable.</p><div class="grid-rec">
    ${recList('Best Record',TS.slice().sort((a,b)=>b.wp-a.wp||b.pf-a.pf).map(t=>({v:t.wp,who:tw(t),det:td(t)})),pct)}
    ${recList('Worst Record',TS.slice().sort((a,b)=>a.wp-b.wp||a.pf-b.pf).map(t=>({v:t.wp,who:tw(t),det:td(t)})),pct)}
    ${recList('Most Points Per Game',TS.slice().sort((a,b)=>b.ppg-a.ppg).map(t=>({v:t.ppg,who:tw(t),det:td(t)})),f2)}
    ${recList('Fewest Points Per Game',TS.slice().sort((a,b)=>a.ppg-b.ppg).map(t=>({v:t.ppg,who:tw(t),det:td(t)})),f2)}
    ${recList('Most Points vs League Avg',TS.slice().sort((a,b)=>(b.ppg/SEASONS[b.y].lgPpg)-(a.ppg/SEASONS[a.y].lgPpg)).map(t=>({v:(t.ppg/SEASONS[t.y].lgPpg-1)*100,who:tw(t),det:td(t)})),v=>sgn(v)+'%')}
    ${recList('Best Point Differential',TS.slice().sort((a,b)=>b.diffpg-a.diffpg).map(t=>({v:t.diffpg,who:tw(t),det:td(t)})),v=>sgn(v,1),'Per game')}
    ${recList('Best Team to Miss the Playoffs',poS.filter(t=>!t.made).sort((a,b)=>b.wp-a.wp||b.pf-a.pf).map(t=>({v:t.wp,who:tw(t),det:td(t)+` · ${f0(t.pf)} pts`})),pct)}
    ${recList('Worst Team to Make the Playoffs',poS.filter(t=>t.made).sort((a,b)=>a.wp-b.wp||a.pf-b.pf).map(t=>({v:t.wp,who:tw(t),det:td(t)+` · ${t.seed} seed, finished ${ord(t.f)}`})),pct)}
    ${recList('Worst Record by a Champion',TS.filter(t=>t.f===1).sort((a,b)=>a.wp-b.wp).map(t=>({v:t.wp,who:tw(t),det:td(t)+(SEASONS[t.y].po?` · ${t.seed} seed`:'')})),pct)}
    ${recList('Best Start',TS.filter(t=>t.startW>0).sort((a,b)=>b.startW-a.startW||b.wp-a.wp).map(t=>({v:t.startW,who:tw(t),det:td(t)+' final'})),v=>v+'-0')}
    ${recList('Worst Start',TS.filter(t=>t.startL>0).sort((a,b)=>b.startL-a.startL||a.wp-b.wp).map(t=>({v:t.startL,who:tw(t),det:td(t)+' final'})),v=>'0-'+v)}
    ${recList('Most Weekly High Scores',TS.slice().sort((a,b)=>b.ap.hi-a.ap.hi||b.pf-a.pf).map(t=>({v:t.ap.hi,who:tw(t),det:td(t)})),v=>v+' wks','In one season')}
    ${recList('Biggest Turnaround',turn.slice().sort((a,b)=>b.v-a.v).map(x=>({v:x.v,who:mlink(x.t.m),det:`${rec(x.p.w,x.p.l,x.p.t)} in ${x.p.y} to ${rec(x.t.w,x.t.l,x.t.t)} in ${x.t.y}`})),v=>sgn(v,0)+' pts','Change in win %, year over year')}
    ${recList('Biggest Collapse',turn.slice().sort((a,b)=>a.v-b.v).map(x=>({v:x.v,who:mlink(x.t.m),det:`${rec(x.p.w,x.p.l,x.p.t)} in ${x.p.y} to ${rec(x.t.w,x.t.l,x.t.t)} in ${x.t.y}`})),v=>sgn(v,0)+' pts')}
    ${recList('Most Consistent',TS.filter(t=>!isNaN(t.cv)).sort((a,b)=>a.cv-b.cv).map(t=>({v:t.cv,who:tw(t),det:td(t)+` · ${f1(t.ppg)} per game`})),v=>f1(v)+'%','Lowest week-to-week swing (coefficient of variation)')}
    ${recList('Most Boom or Bust',TS.filter(t=>!isNaN(t.cv)).sort((a,b)=>b.cv-a.cv).map(t=>({v:t.cv,who:tw(t),det:td(t)+` · ${f1(t.ppg)} per game`})),v=>f1(v)+'%')}
    ${recList('Luckiest Season',TS.slice().sort((a,b)=>b.luck-a.luck).map(t=>({v:t.luck,who:tw(t),det:td(t)+` · all-play ${pct(t.apPct)}`})),v=>sgn(v)+' W')}
    ${recList('Unluckiest Season',TS.slice().sort((a,b)=>a.luck-b.luck).map(t=>({v:t.luck,who:tw(t),det:td(t)+` · all-play ${pct(t.apPct)}`})),v=>sgn(v)+' W')}
    </div>`;
  } else if(sec==='playoffs'){
    const PY=DONE.filter(y=>inEra(y)&&SEASONS[y].po>0);
    const P=GAMES.filter(g=>g.po&&inEra(g.y));
    const PS=P.filter(g=>!g.multi).flatMap(g=>[{m:g.h,t:g.ht,s:g.hs,op:g.a,g},{m:g.a,t:g.at,s:g.as,op:g.h,g}]).filter(x=>okM(x.m));
    const finals=PY.map(y=>SEASONS[y].final).filter(g=>g&&okM(g.win));
    const PT=PY.flatMap(y=>SEASONS[y].list).filter(t=>okM(t.m));
    const tally=k=>{const o={}; PT.forEach(t=>{if(k(t)){(o[t.m]=o[t.m]||[]).push(t.y);}}); return Object.entries(o).map(([m,ys])=>({m:+m,ys})).sort((a,b)=>b.ys.length-a.ys.length);};
    const pw={}; P.forEach(g=>{[[g.h,g.wt===g.ht],[g.a,g.wt===g.at]].forEach(([m,w])=>{if(!okM(m))return; pw[m]=pw[m]||{w:0,l:0}; w?pw[m].w++:pw[m].l++;});});
    const pwl=Object.entries(pw).map(([m,r])=>({m:+m,...r,p:r.w/(r.w+r.l)}));
    const ups=P.filter(g=>!g.tie&&g.wt.seed>g.lt.seed&&okM(g.win)).sort((a,b)=>(b.wt.seed-b.lt.seed)-(a.wt.seed-a.lt.seed)||b.y-a.y);
    const seedRows=[1,2,3,4,5,6].map(s=>{const ts=PY.flatMap(y=>SEASONS[y].list.filter(t=>t.seed===s&&t.made)); const gs=P.filter(g=>g.ht.seed===s||g.at.seed===s); let w=0,l=0; gs.forEach(g=>{if(g.ht.seed===s){g.wt===g.ht?w++:l++;} if(g.at.seed===s){g.wt===g.at?w++:l++;}}); return {s,n:ts.length,t:ts.filter(t=>t.f===1).length,f:ts.filter(t=>t.f<=2).length,w,l};}).filter(r=>r.n);
    body=`<div class="grid-rec">
    ${recList('Most Championships',tally(t=>t.f===1).map(x=>({v:x.ys.length,who:mlink(x.m),det:x.ys.join(', ')})),v=>v)}
    ${recList('Most Title Game Trips',tally(t=>t.f<=2).map(x=>({v:x.ys.length,who:mlink(x.m),det:x.ys.join(', ')})),v=>v)}
    ${recList('Most Playoff Trips',tally(t=>t.made).map(x=>({v:x.ys.length,who:mlink(x.m),det:`${x.ys[0]}–${x.ys[x.ys.length-1]}`})),v=>v)}
    ${recList('Best Playoff Win %',pwl.filter(r=>r.w+r.l>=4).sort((a,b)=>b.p-a.p||b.w-a.w).map(r=>({v:r.p,who:mlink(r.m),det:`${r.w}-${r.l} in playoff games`})),pct,'Minimum 4 playoff games')}
    ${recList('Most Playoff Losses',pwl.slice().sort((a,b)=>b.l-a.l).map(r=>({v:r.l,who:mlink(r.m),det:`${r.w}-${r.l} in playoff games`})),v=>v)}
    ${recList('Most First-Round Exits',tally(t=>t.made&&t.firstExit).map(x=>({v:x.ys.length,who:mlink(x.m),det:x.ys.join(', ')})),v=>v,'Lost the first playoff game they played')}
    ${recList('Highest Playoff Score',PS.sort((a,b)=>b.s-a.s).map(x=>({v:x.s,who:mlink(x.m),det:`${esc(x.t.n)} vs ${esc(M[x.op].short)} · ${x.g.y} Wk ${x.g.wk}`})),f2,'Single-week playoff games')}
    ${recList('Most Points in a Playoff Run',PT.filter(t=>t.poPts!=null).sort((a,b)=>b.poPts-a.poPts).map(t=>({v:t.poPts,who:mlink(t.m),det:`${esc(t.n)} · ${t.y} · ${t.poGames} games · finished ${ord(t.f)}`})),f2,'Seasons with single-week playoff games')}
    ${recList('Biggest Playoff Upset',ups.map(g=>({v:g.wt.seed-g.lt.seed,who:mlink(g.win),det:`${g.wt.seed} seed over ${g.lt.seed} seed ${esc(M[g.lose].short)}, ${f2(g.ws)}-${f2(g.ls)} · ${g.y} Wk ${g.wk}`})),v=>v+' seeds')}
    ${recList('Biggest Title Game Win',finals.slice().sort((a,b)=>b.margin-a.margin).map(g=>({v:g.margin,who:mlink(g.win),det:`${f2(g.ws)}-${f2(g.ls)} over ${esc(M[g.lose].short)} · ${g.y}${g.multi?' · two-week final':''}`})),f2)}
    ${recList('Closest Title Game',finals.slice().sort((a,b)=>a.margin-b.margin).map(g=>({v:g.margin,who:mlink(g.win),det:`${f2(g.ws)}-${f2(g.ls)} over ${esc(M[g.lose].short)} · ${g.y}${g.multi?' · two-week final':''}`})),f2)}
    ${recList('Most #1 Seeds',tally(t=>t.seed===1).map(x=>({v:x.ys.length,who:mlink(x.m),det:x.ys.join(', ')})),v=>v)}
    </div>
    <div class="card"><h3>Playoff Record by Seed</h3><p class="note" style="margin:-6px 0 8px">How each seed has fared${REC_F.era==='all'?' since the playoff era began':' in this era'}. Byes count as an appearance, not a win.</p>
    ${table('t-seed',[{k:'s',label:'Seed',r:1,asc:1},{k:'n',label:'Appearances',r:1},{k:'t',label:'Titles',r:1,f:r=>`<b>${r.t}</b>`},{k:'f',label:'Title Games',r:1},{k:'tp',label:'Title %',r:1,f:r=>pct(r.t/r.n),sv:r=>r.t/r.n},{k:'wl',label:'Playoff W-L',r:1,f:r=>rec(r.w,r.l),sv:r=>r.w/(r.w+r.l||1)}],seedRows,'s','asc')}</div>`;
  } else if(sec==='streaks'){
    const CC=C.filter(c=>okM(c.i));
    const sDet=s=>s.from?`${s.from.y} Wk ${s.from.wk} to ${s.to.y} Wk ${s.to.wk}`:'–';
    const run=(arr,ok)=>{let best={n:0},cur=null; arr.forEach(x=>{ if(ok(x)){cur=cur?{...cur,n:cur.n+1,to:x}:{n:1,from:x,to:x}; if(cur.n>best.n)best={...cur};} else cur=null;}); return best;};
    const s100=CC.map(c=>({c,s:run(c.games.filter(x=>!x.g.multi),x=>x.ms>=100)}));
    const seasonRun=(c,ok)=>{let best={n:0},cur=null,prev=null; c.teams.filter(t=>SEASONS[t.y].complete).forEach(t=>{ if(prev!=null&&t.y!==prev+1)cur=null; if(ok(t)){cur=cur?{...cur,n:cur.n+1,to:t.y}:{n:1,from:t.y,to:t.y}; if(cur.n>best.n)best={...cur};} else cur=null; prev=t.y;}); return best;};
    const vsRun=[]; CC.forEach(c=>Object.entries(c.h2h).forEach(([o,h])=>{const s=run(h.list,x=>x.r==='W'); if(s.n)vsRun.push({c,o:+o,s});}));
    const active=CC.filter(c=>c.active);
    body=`<p class="note">Game streaks include playoffs and carry across seasons.</p><div class="grid-rec">
    ${recList('Longest Win Streak',CC.slice().sort((a,b)=>b.winStreak.n-a.winStreak.n).map(c=>({v:c.winStreak.n,who:mlink(c.i),det:sDet(c.winStreak)})),v=>v+' W')}
    ${recList('Longest Losing Streak',CC.slice().sort((a,b)=>b.loseStreak.n-a.loseStreak.n).map(c=>({v:c.loseStreak.n,who:mlink(c.i),det:sDet(c.loseStreak)})),v=>v+' L')}
    ${recList('Win Streak vs One Opponent',vsRun.sort((a,b)=>b.s.n-a.s.n).map(x=>({v:x.s.n,who:`${mlink(x.c.i)} <span class="sub">over</span> ${mlink(x.o,M[x.o].short)}`,det:sDet(x.s)})),v=>v+' W')}
    ${recList('Consecutive 100-Point Games',s100.sort((a,b)=>b.s.n-a.s.n).map(x=>({v:x.s.n,who:mlink(x.c.i),det:sDet(x.s)})),v=>v+' gms')}
    ${recList('Consecutive Winning Seasons',CC.map(c=>({c,s:seasonRun(c,t=>t.wp>.5)})).sort((a,b)=>b.s.n-a.s.n).map(x=>({v:x.s.n,who:mlink(x.c.i),det:x.s.n?`${x.s.from}–${x.s.to}`:'–'})),v=>v+' yrs')}
    ${recList('Consecutive Losing Seasons',CC.map(c=>({c,s:seasonRun(c,t=>t.wp<.5)})).sort((a,b)=>b.s.n-a.s.n).map(x=>({v:x.s.n,who:mlink(x.c.i),det:x.s.n?`${x.s.from}–${x.s.to}`:'–'})),v=>v+' yrs')}
    ${recList('Longest Playoff Streak',CC.slice().sort((a,b)=>b.poStreak.n-a.poStreak.n).map(c=>({v:c.poStreak.n,who:mlink(c.i),det:c.poStreak.n?`${c.poStreak.from}–${c.poStreak.to}`:'–'})),v=>v+' yrs')}
    ${recList('Longest Playoff Drought',CC.slice().sort((a,b)=>b.poDrought.n-a.poDrought.n).map(c=>({v:c.poDrought.n,who:mlink(c.i),det:c.poDrought.n?`${c.poDrought.from}–${c.poDrought.to}`:'–'})),v=>v+' yrs')}
    ${recList('Longest Title Drought',CC.slice().sort((a,b)=>b.titleDrought.n-a.titleDrought.n).map(c=>({v:c.titleDrought.n,who:mlink(c.i),det:`${c.titleDrought.from}–${c.titleDrought.to}${c.titles.length?'':' · never won'}`})),v=>v+' yrs')}
    ${recList('Current Title Drought',active.slice().sort((a,b)=>b.curDrought-a.curDrought).map(c=>({v:c.curDrought,who:mlink(c.i),det:c.titles.length?`last title ${c.titles[c.titles.length-1]}`:`never won, since ${c.years[0]}`})),v=>v+' yrs','Active managers')}
    ${recList('Hottest Right Now',active.filter(c=>c.curStreak&&c.curStreak[0]==='W').sort((a,b)=>parseInt(b.curStreak.slice(1))-parseInt(a.curStreak.slice(1))).map(c=>({v:c.curStreak,who:mlink(c.i),det:esc(c.curTeam)})),v=>v,'Active win streaks')}
    ${recList('Coldest Right Now',active.filter(c=>c.curStreak&&c.curStreak[0]==='L').sort((a,b)=>parseInt(b.curStreak.slice(1))-parseInt(a.curStreak.slice(1))).map(c=>({v:c.curStreak,who:mlink(c.i),det:esc(c.curTeam)})),v=>v,'Active losing streaks')}
    </div>`;
  } else {
    const CC=C.filter(c=>okM(c.i)), q=CC.filter(c=>c.seasons>=3);
    CC.forEach(c=>{
      const cl=c.games.filter(x=>!x.g.multi&&x.r!=='T'&&Math.abs(x.ms-x.os)<10); c.clW=cl.filter(x=>x.r==='W').length; c.clL=cl.length-c.clW;
      const vw=c.games.filter(x=>!x.po&&SEASONS[x.y].complete&&x.ot.wp>.5&&x.r!=='T'); c.vwW=vw.filter(x=>x.r==='W').length; c.vwL=vw.length-c.vwW;
      c.lasts=(c.badges.toilet||[]).length; c.tens=c.teams.filter(t=>SEASONS[t.y].complete&&t.w>=10).length;
    });
    const MS=[['wins',c=>c.w,[100,150],'career wins',v=>v],['pts',c=>c.pf,[15000,20000,25000],'career points',f0],['po',c=>c.poApps.length,[5,10],'playoff trips',v=>v],['hi',c=>c.hiWeeks,[25],'weekly high scores',v=>v]];
    const msHtml=MS.map(([k,fn,levels,label,fm])=>{
      const top=levels[levels.length-1];
      return levels.map(L=>{const club=C.filter(c=>fn(c)>=L).sort((a,b)=>fn(b)-fn(a)); const next=C.filter(c=>c.active&&fn(c)<L).sort((a,b)=>fn(b)-fn(a)).slice(0,2);
        return `<div class="rec-row" style="grid-template-columns:1fr auto"><span><b>${fm(L)} ${label}</b><div class="sub">${club.length?club.map(c=>mlink(c.i,c.m.short)).join(', '):'Nobody yet'}</div>${next.length?`<div class="sub">On the verge: ${next.map(c=>`${esc(c.m.short)} (needs ${fm(L-fn(c))})`).join(', ')}</div>`:''}</span><span class="val">${club.length}</span></div>`;}).join('');}).join('');
    body=`<div class="grid-rec">
    ${recList('Most Wins',CC.slice().sort((a,b)=>b.w-a.w).map(c=>({v:c.w,who:mlink(c.i),det:`${rec(c.w,c.l,c.t)} in ${c.seasons} seasons`})),v=>v)}
    ${recList('Most Points',CC.slice().sort((a,b)=>b.pf-a.pf).map(c=>({v:c.pf,who:mlink(c.i),det:`${f1(c.ppg)} per game`})),f0)}
    ${recList('Best Win %',q.slice().sort((a,b)=>b.wp-a.wp).map(c=>({v:c.wp,who:mlink(c.i),det:rec(c.w,c.l,c.t)})),pct,'Minimum 3 seasons')}
    ${recList('Best Scoring vs League Avg',q.slice().sort((a,b)=>b.relPpg-a.relPpg).map(c=>({v:c.relPpg,who:mlink(c.i),det:`${f1(c.ppg)} per game`})),v=>sgn(v)+'%','Minimum 3 seasons')}
    ${recList('Clutch Record',CC.filter(c=>c.clW+c.clL>=15).sort((a,b)=>b.clW/(b.clW+b.clL)-a.clW/(a.clW+a.clL)).map(c=>({v:c.clW/(c.clW+c.clL),who:mlink(c.i),det:`${c.clW}-${c.clL} in games decided by under 10`})),pct,'Minimum 15 close games')}
    ${recList('Best vs Winning Teams',CC.filter(c=>c.vwW+c.vwL>=20).sort((a,b)=>b.vwW/(b.vwW+b.vwL)-a.vwW/(a.vwW+a.vwL)).map(c=>({v:c.vwW/(c.vwW+c.vwL),who:mlink(c.i),det:`${c.vwW}-${c.vwL} against teams that finished over .500`})),pct,'Regular season, minimum 20 games')}
    ${recList('Most 10-Win Seasons',CC.filter(c=>c.tens).sort((a,b)=>b.tens-a.tens).map(c=>({v:c.tens,who:mlink(c.i),det:c.teams.filter(t=>SEASONS[t.y].complete&&t.w>=10).map(t=>t.y).join(', ')})),v=>v)}
    ${recList('Most Last-Place Finishes',CC.filter(c=>c.lasts).sort((a,b)=>b.lasts-a.lasts).map(c=>({v:c.lasts,who:mlink(c.i),det:(c.badges.toilet||[]).join(', ')})),v=>v)}
    ${recList('Toughest Career Schedule',q.slice().sort((a,b)=>b.papg-a.papg).map(c=>({v:c.papg,who:mlink(c.i),det:`${f0(c.pa)} points allowed`})),f2,'Points allowed per game, minimum 3 seasons')}
    ${recList('Most Weekly High Scores',CC.slice().sort((a,b)=>b.hiWeeks-a.hiWeeks).map(c=>({v:c.hiWeeks,who:mlink(c.i),det:`in ${c.seasons} seasons`})),v=>v)}
    ${recList('Most 150-Point Games',CC.slice().sort((a,b)=>b.g150-a.g150).map(c=>({v:c.g150,who:mlink(c.i),det:`${c.gp} regular season games`})),v=>v)}
    ${recList('Luckiest Career',q.slice().sort((a,b)=>b.luck-a.luck).map(c=>({v:c.luck,who:mlink(c.i),det:`all-play ${pct(c.apPct)} vs actual ${pct(c.wp)}`})),v=>sgn(v)+' W')}
    ${recList('Unluckiest Career',q.slice().sort((a,b)=>a.luck-b.luck).map(c=>({v:c.luck,who:mlink(c.i),det:`all-play ${pct(c.apPct)} vs actual ${pct(c.wp)}`})),v=>sgn(v)+' W')}
    ${recList('Most Weekly Low Scores',CC.slice().sort((a,b)=>b.loWeeks-a.loWeeks).map(c=>({v:c.loWeeks,who:mlink(c.i),det:`in ${c.seasons} seasons`})),v=>v)}
    </div>
    <div class="card"><h3>Milestones</h3><p class="note" style="margin:-6px 0 8px">Every club, who's in it, and which active managers are closest to joining.</p><div class="rec-list" style="columns:2 360px;column-gap:28px;display:block">${msHtml}</div></div>`;
  }
  return `<div class="head"><div><h2>Record Book</h2><p class="lede">Two-week playoff totals from 2011, 2013 and 2014 are left out of single-game records so they don't bury everything else.</p></div></div>${nav}${filters}${body}`;
}

// ----- Franchise -----
function badgeChips(c,compact,limit){
  const ks=BADGES.filter(b=>c.badges[b.k]);
  if(!ks.length) return '<span class="note">No badges yet.</span>';
  const extra=limit&&ks.length>limit?ks.length-limit:0;
  return `<div class="badgewrap"><div class="badges">${ks.map((b,k)=>`<button type="button" class="badge ${b.type==='f'?'f':b.type==='t'?'t':''}${extra&&k>=limit?' xtra':''}" data-badge="${b.k}" data-m="${c.i}" aria-expanded="false"><i>${b.ab}</i>${b.name}${c.badges[b.k].length>1?` <b>×${c.badges[b.k].length}</b>`:''}</button>`).join('')}${extra?`<button type="button" class="badge more-b" data-more="${extra}">+${extra} more</button>`:''}</div><div class="bdetail" hidden></div></div>`;
}
function bestWorst(c){
  const done=c.teams.filter(t=>SEASONS[t.y].complete); if(!done.length) return '';
  const rel=t=>(t.ppg/SEASONS[t.y].lgPpg-1)*100;
  const pick=(arr,cmp)=>arr.slice().sort(cmp)[0];
  const best=pick(done,(a,b)=>a.f-b.f||b.wp-a.wp), worst=pick(done,(a,b)=>b.f-a.f||a.wp-b.wp);
  const hot=pick(done,(a,b)=>rel(b)-rel(a)), cold=pick(done,(a,b)=>rel(a)-rel(b));
  const lucky=pick(done,(a,b)=>b.luck-a.luck), unlucky=pick(done,(a,b)=>a.luck-b.luck);
  const tile=(k,t,extra,cls)=>`<a class="tile bw ${cls||''}" href="#season-${t.y}"><div class="k">${k}</div><div class="v num">${t.y}</div><div class="sub">${esc(t.n)}</div><div class="sub">${rec(t.w,t.l,t.t)} · ${ord(t.f)}${extra?' · '+extra:''}</div></a>`;
  return `<div class="card"><h3>Best and Worst Seasons</h3><div class="tiles">
    ${tile('Best season',best,best.f===1?'champion':'','bw-good')}
    ${tile('Worst season',worst,worst===SEASONS[worst.y].last?'last place':'','bw-bad')}
    ${tile('Best scoring',hot,`${sgn(rel(hot))}% vs league`,'bw-good')}
    ${tile('Worst scoring',cold,`${sgn(rel(cold))}% vs league`,'bw-bad')}
    ${tile('Luckiest',lucky,`${sgn(lucky.luck)} wins`,'')}
    ${tile('Unluckiest',unlucky,`${sgn(unlucky.luck)} wins`,'')}
  </div></div>`;
}
function vFranchise(i){
  if(i==null||!C[i]) i=myTeam()?.m??(ACTIVE.find(c=>c.name==='Charles Arthur')||RANKED[0]).i;
  const sel=`<div class="ctrl"><label for="fsel">Franchise</label><select id="fsel">${RANKED.map(c=>`<option value="${c.i}" ${c.i===+i?'selected':''}>${esc(c.name)}${c.active?'':' (former)'}</option>`).join('')}</select></div>`;
  const c=C[+i];
  const tiles=[
    ['All-Time Record',rec(c.w,c.l,c.t),`${pct(c.wp)} · #${C.slice().sort((a,b)=>b.wp-a.wp).indexOf(c)+1} in league`],
    ['Championships',c.titles.length,c.titles.join(', ')||'Still hunting'],
    ['Title Games',c.finals.length,c.finals.join(', ')||'–'],
    ['Playoff Trips',c.poApps.length,`of ${c.eligible} · ${rec(c.pow,c.pol)} in games`],
    ['Points For',f0(c.pf),`${f1(c.ppg)} per game`],
    ['Avg Finish',f1(c.avgFin),`best: ${ord(c.best)}`],
    ['All-Play',pct(c.apPct),`luck ${sgn(c.luck)} wins`],
    ['Legacy Rank','#'+c.rank,`${f1(c.legacy)} pts`],
  ];
  const cols=[
    {k:'y',label:'Season',f:r=>`<a class="mgr" href="#season-${r.y}">${r.y}</a>`},
    {k:'n',label:'Team',f:r=>esc(r.n),asc:1},
    {k:'wp',label:'Record',r:1,f:r=>rec(r.w,r.l,r.t)},
    {k:'pf',label:'PF',r:1,f:r=>f2(r.pf)},
    {k:'pa',label:'PA',r:1,f:r=>f2(r.pa)},
    {k:'seed',label:'Seed',r:1,asc:1},
    {k:'f',label:'Finish',r:1,asc:1,f:r=>r.f?ord(r.f):'–'},
    {k:'res',label:'Result',nosort:1,f:r=>finishPill(r)},
  ];
  const opp=Object.entries(c.h2h).map(([o,h])=>({o:+o,...h,wp:(h.w+h.t/2)/h.n}));
  const most=opp.slice().sort((a,b)=>b.n-a.n)[0];
  const q=opp.filter(o=>o.n>=5);
  const fav=q.slice().sort((a,b)=>b.wp-a.wp)[0], nem=q.slice().sort((a,b)=>a.wp-b.wp)[0];
  const ocols=[
    {k:'o',label:'Opponent',pin:1,f:r=>mlink(r.o),sv:r=>M[r.o].name,asc:1},
    {k:'n',label:'GP',r:1},
    {k:'wp',label:'W-L',r:1,f:r=>rec(r.w,r.l,r.t)},
    {k:'pct',label:'Win %',r:1,f:r=>`<span class="${r.wp>.5?'pos':r.wp<.5?'neg':''}">${pct(r.wp)}</span>`,sv:r=>r.wp},
    {k:'po',label:'Playoffs',r:1,f:r=>r.pw+r.pl?rec(r.pw,r.pl):'–',sv:r=>r.pw+r.pl},
    {k:'avg',label:'Avg Score',r:1,f:r=>`${f1(r.pf/r.n)}–${f1(r.pa/r.n)}`,sv:r=>r.pf/r.n-r.pa/r.n},
    {k:'vs',label:'',nosort:1,f:r=>`<a class="mgr" href="#versus-${c.i}-${r.o}">Versus</a>`},
  ];
  const doneT=c.teams.filter(t=>SEASONS[t.y].complete||t.y===CUR);
  const chart=lineChart({xs:c.years,series:[{name:'Finish',color:'var(--accent)',pts:c.teams.map(t=>[t.y,SEASONS[t.y].complete?t.f:null,t.n])},{name:'Regular season seed',color:'var(--muted)',dash:1,w:2,pts:c.teams.map(t=>[t.y,t.seed,t.n])}],yMin:1,yMax:12,invert:1,yTicks:[1,3,6,9,12],yFmt:v=>ord(Math.round(v)),h:230});
  const rel=barChart({items:c.teams.map(t=>({x:"'"+String(t.y).slice(2),label:`${t.y} ${t.n}: ${f1(t.ppg)} per game vs league ${f1(SEASONS[t.y].lgPpg)}`,v:Math.max(0,t.ppg),ref:SEASONS[t.y].lgPpg})),yFmt:v=>v.toFixed(0),h:200,low:it=>it.v<it.ref});
  const above=c.teams.filter(t=>t.ppg>=SEASONS[t.y].lgPpg).length;
  const sg=c.games.filter(x=>!x.g.multi);
  const bestG=sg.slice().sort((a,b)=>b.ms-a.ms)[0], worstG=sg.slice().sort((a,b)=>a.ms-b.ms)[0];
  const bigW=sg.filter(x=>x.r==='W').sort((a,b)=>(b.ms-b.os)-(a.ms-a.os))[0], badL=sg.filter(x=>x.r==='L').sort((a,b)=>(a.ms-a.os)-(b.ms-b.os))[0];
  const gl=(x,t)=>x?`<div class="tile"><div class="k">${t}</div><div class="v num">${f2(x.ms)}–${f2(x.os)}</div><div class="sub">vs ${esc(M[x.op].short)} · ${x.y} Wk ${x.wk}${x.po?' · playoffs':''}</div></div>`:'';
  return `${sel}
  <div class="head"><div><h2 class="tl-row">${tlogo(c.curLogo,40)}<span>${esc(c.name)}</span> ${c.active?'':'<span class="pill p-miss" style="vertical-align:middle;border:1px solid var(--line)">Former member</span>'}</h2><p class="lede">${c.active?esc(c.curTeam):`Last played ${c.years[c.years.length-1]} with ${esc(c.curTeam)}`} · ${c.seasons} season${c.seasons>1?'s':''} (${c.years[0]}–${c.active?'now':c.years[c.years.length-1]})${c.active&&c.curStreak?` · current streak ${c.curStreak}`:''}</p><p class="lede">${esc(story(c))}</p></div></div>
  <div class="tiles">${tiles.map(t=>`<div class="tile"><div class="k">${t[0]}</div><div class="v num">${t[1]}</div><div class="sub">${esc(String(t[2]))}</div></div>`).join('')}</div>
  <div class="card"><h3>Trophies & Achievements</h3>${badgeChips(c)}</div>
  <div class="grid2">
    <div class="card"><h3>Career Arc</h3><div class="legend"><span style="--c:var(--accent)">Final finish</span><span style="--c:var(--muted)">Regular season seed</span></div>${chart}</div>
    <div class="card"><h3>Points Per Game by Season</h3>${rel}<div class="legend"><span style="--c:var(--accent)">Beat the league average</span><span style="--c:var(--muted)">Below average</span><span style="--c:var(--ink)">League average (dashed)</span></div><p class="note">Above the league average in ${above} of ${c.teams.length} seasons.</p></div>
  </div>
  ${bestWorst(c)}
  ${franchiseDraft(c)}
  <div class="card"><h3>Season by Season</h3>${table('t-flog',cols,c.teams.slice().reverse(),'y','desc')}</div>
  <div class="card"><h3>Rivalries</h3>
    <div class="tiles" style="margin-bottom:14px">
      ${most?`<div class="tile"><div class="k">Most played</div><div class="v">${mlink(most.o,M[most.o].short)}</div><div class="sub">${most.n} games · ${rec(most.w,most.l,most.t)}</div></div>`:''}
      ${fav?`<div class="tile"><div class="k">Favorite victim</div><div class="v">${mlink(fav.o,M[fav.o].short)}</div><div class="sub">${rec(fav.w,fav.l,fav.t)} · ${pct(fav.wp)}</div></div>`:''}
      ${nem?`<div class="tile"><div class="k">Nemesis</div><div class="v">${mlink(nem.o,M[nem.o].short)}</div><div class="sub">${rec(nem.w,nem.l,nem.t)} · ${pct(nem.wp)}</div></div>`:''}
    </div>
    ${table('t-fopp',ocols,opp,'n','desc')}</div>
  <div class="card"><h3>Signature Games</h3><div class="tiles">${gl(bestG,'Best score')}${gl(bigW,'Biggest win')}${gl(worstG,'Worst score')}${gl(badL,'Worst loss')}</div></div>`;
}

// ----- H2H -----
let H2H_OPTS={active:true,po:true};
function rec2(c,o,po){const h=c.h2h[o]; if(!h) return null; if(po) return h; const r=h.list.filter(x=>!x.po); return {w:r.filter(x=>x.r==='W').length,l:r.filter(x=>x.r==='L').length,t:r.filter(x=>x.r==='T').length,n:r.length};}
function vH2H(){
  const list=(H2H_OPTS.active?ACTIVE:RANKED);
  const cell=(a,b)=>{ if(a===b) return `<td style="background:var(--soft)"></td>`; const h=rec2(a,b.i,H2H_OPTS.po); if(!h||!h.n) return `<td class="sub">–</td>`;
    const p=(h.w+h.t/2)/h.n; const bg=p>.5?`color-mix(in srgb, var(--good) ${Math.round((p-.5)*120+10)}%, var(--surface))`:p<.5?`color-mix(in srgb, var(--bad) ${Math.round((.5-p)*120+10)}%, var(--surface))`:'var(--soft)';
    return `<td class="cell num" style="background:${bg}" data-vs="${a.i}-${b.i}" title="${esc(a.name)} vs ${esc(b.name)}: ${rec(h.w,h.l,h.t)}">${rec(h.w,h.l,h.t)}</td>`;};
  return `<div class="head"><div><h2>Head-to-Head</h2></div></div>
  ${vVersusBody(...defaultPair(),true)}
  <div class="card"><div class="head" style="margin-bottom:12px"><div><h3>Head-to-Head Grid</h3><p class="note" style="margin:4px 0 0">Read across: each row is that manager's record against the column. Green means they own the matchup. Click any cell to load it into Versus above.</p></div><div class="ctrl"><label class="toggle"><input type="checkbox" id="h-act" ${H2H_OPTS.active?'checked':''}> Active managers only</label><label class="toggle"><input type="checkbox" id="h-po" ${H2H_OPTS.po?'checked':''}> Include playoffs</label></div></div><div class="tblwrap"><table class="h2h"><thead><tr><th class="rowh"></th>${list.map(b=>`<th class="colh">${esc(b.m.short)}</th>`).join('')}<th class="colh">Total</th></tr></thead><tbody>${list.map(a=>{let w=0,l=0,t=0; list.forEach(b=>{if(a!==b){const h=rec2(a,b.i,H2H_OPTS.po); if(h){w+=h.w;l+=h.l;t+=h.t;}}}); return `<tr><th class="rowh">${mlink(a.i,a.m.short)}</th>${list.map(b=>cell(a,b)).join('')}<td class="num"><b>${rec(w,l,t)}</b></td></tr>`;}).join('')}</tbody></table></div></div>`;
}
function defaultPair(){
  // most-played active rivalry
  let best=null; ACTIVE.forEach(a=>ACTIVE.forEach(b=>{if(a.i<b.i){const h=a.h2h[b.i]; if(h&&(!best||h.n>best[2]))best=[a.i,b.i,h.n];}}));
  return best?[best[0],best[1]]:[RANKED[0].i,RANKED[1].i];
}
function rankOf(key,c,asc){const s=C.slice().filter(x=>!isNaN(key(x))).sort((a,b)=>asc?key(a)-key(b):key(b)-key(a)); return s.indexOf(c)+1;}
function vVersusBody(ai,bi,embedded){
  const a=C[ai], b=C[bi];
  const opts=sel=>RANKED.map(c=>`<option value="${c.i}" ${c.i===sel?'selected':''}>${esc(c.name)}</option>`).join('');
  const h=a.h2h[bi]||{w:0,l:0,t:0,n:0,list:[],pw:0,pl:0,pf:0,pa:0};
  const reg=h.list.filter(x=>!x.po), po=h.list.filter(x=>x.po);
  const rw=reg.filter(x=>x.r==='W').length, rl=reg.filter(x=>x.r==='L').length;
  let streak='–'; if(h.list.length){const last=h.list[h.list.length-1]; let n=0; for(let k=h.list.length-1;k>=0&&h.list[k].r===last.r;k--)n++; streak=`${last.r==='W'?a.m.short:last.r==='L'?b.m.short:'Tied'} ${last.r==='T'?'':n+' straight'}`;}
  const sg=h.list.filter(x=>!x.g.multi);
  const bigA=sg.filter(x=>x.r==='W').sort((p,q)=>(q.ms-q.os)-(p.ms-p.os))[0], bigB=sg.filter(x=>x.r==='L').sort((p,q)=>(p.ms-p.os)-(q.ms-q.os))[0];
  const close=sg.filter(x=>x.r!=='T').sort((p,q)=>Math.abs(p.ms-p.os)-Math.abs(q.ms-q.os))[0];
  const stats=[
    ['Titles',c=>c.titles.length,0],['Title games',c=>c.finals.length,0],['Playoff trips',c=>c.poApps.length,0],
    ['Win %',c=>c.wp,0,pct],['Points per game',c=>c.ppg,0,f2],['All-Play %',c=>c.apPct,0,pct],
    ['Luck (wins vs expected)',c=>c.luck,0,v=>sgn(v)],['Weekly high scores',c=>c.hiWeeks,0],['Avg finish',c=>c.avgFin,1,f1],['Legacy score',c=>c.legacy,0,f1]];
  const cmp=stats.map(([n,k,asc,fm])=>{const va=k(a),vb=k(b); const fmt=fm||(v=>v); const aw=asc?va<vb:va>vb, bw=asc?vb<va:vb>va;
    return `<div class="mx-tr"><span class="num ${aw?'better':''}">${fmt(va)} <span class="sub">#${rankOf(k,a,asc)}</span></span><span class="k">${n}</span><span class="num ${bw?'better':''}"><span class="sub">#${rankOf(k,b,asc)}</span> ${fmt(vb)}</span></div>`;}).join('');
  const series=(()=>{const L=h.list; if(L.length<3) return ''; let d=0; const pts=L.map((x,k)=>{d+=x.r==='W'?1:x.r==='L'?-1:0; return [k+1,d,`${x.y} Wk ${x.wk}`];});
    const mx=Math.max(1,...pts.map(p=>Math.abs(p[1]))), ia=a.m.short[0], ib=b.m.short[0]===ia?b.m.short.slice(0,2):b.m.short[0], lab=v=>v>0?`${ia} +${v}`:v<0?`${ib} +${-v}`:'Even';
    return `<div class="mx-lbl" style="margin-top:0">Series lead over time</div>${lineChart({xs:pts.map(p=>p[0]),series:[{name:'Series lead',color:'var(--accent)',pts}],yMin:-mx-1,yMax:mx+1,yTicks:[-mx,0,mx],yFmt:v=>lab(Math.round(v)),h:220})}<p class="note" style="margin-top:2px">Meeting 1 is ${L[0].y}. Above the line, ${esc(a.m.short)} (${ia}) leads; below it, ${esc(b.m.short)} (${ib}).</p>`;})();
  const moments=(()=>{if(!sg.length) return ''; const all=sg.flatMap(x=>[{m:a,s:x.ms,x},{m:b,s:x.os,x}]); const hi=all.slice().sort((p,q)=>q.s-p.s)[0], lo=all.slice().sort((p,q)=>p.s-q.s)[0];
    return `<div class="mx-lbl">Biggest moments</div><div class="tiles"><div class="tile"><div class="k">Highest score</div><div class="v num">${f2(hi.s)}</div><div class="sub">${esc(hi.m.m.short)}, ${hi.x.y} Wk ${hi.x.wk}</div></div><div class="tile"><div class="k">Lowest score</div><div class="v num">${f2(lo.s)}</div><div class="sub">${esc(lo.m.m.short)}, ${lo.x.y} Wk ${lo.x.wk}</div></div></div>`;})();
  const lucky = a.luck>b.luck?a:b;
  const hist=h.list.slice().reverse().map(x=>({y:x.y,wk:x.wk,po:x.po,ms:x.ms,os:x.os,r:x.r,mt:x.mt,ot:x.ot}));
  const hcols=[
    {k:'y',label:'Season',f:r=>`<a class="mgr" href="#season-${r.y}">${r.y}</a>`,sv:r=>r.y*100+r.wk},
    {k:'wk',label:'Week',r:1,f:r=>r.wk+(r.po?' <span class="pill p-po">Playoffs</span>':'')},
    {k:'ms',label:esc(a.m.short),r:1,f:r=>`<span style="${r.r==='W'?'font-weight:700':''}">${f2(r.ms)}</span>`},
    {k:'os',label:esc(b.m.short),r:1,f:r=>`<span style="${r.r==='L'?'font-weight:700':''}">${f2(r.os)}</span>`},
    {k:'mg',label:'Margin',r:1,f:r=>`<span class="${r.ms>r.os?'pos':r.ms<r.os?'neg':''}">${sgn(r.ms-r.os,2)}</span>`,sv:r=>r.ms-r.os},
    {k:'tm',label:'Teams',nosort:1,f:r=>`<span class="sub">${esc(r.mt.n)} vs ${esc(r.ot.n)}</span>`},
  ];
  return `<div class="card" id="versus">
    <div class="head" style="margin-bottom:14px"><h3>Versus</h3><div class="ctrl"><select id="vs-a" aria-label="Manager A">${opts(ai)}</select><span class="sub">vs</span><select id="vs-b" aria-label="Manager B">${opts(bi)}</select></div></div>
    <div class="vs-head"><div><div class="nm">${mlink(ai)}</div><div class="sub">${esc(a.curTeam)}</div></div><div><div class="big num">${h.w}<span class="sub" style="font-size:28px"> – </span>${h.l}</div>${h.t?`<div class="sub">${h.t} tie${h.t>1?'s':''}</div>`:''}</div><div><div class="nm">${mlink(bi)}</div><div class="sub">${esc(b.curTeam)}</div></div></div>
    <div class="tiles" style="margin-top:16px">
      <div class="tile"><div class="k">Regular season</div><div class="v num">${rw}-${rl}</div></div>
      <div class="tile"><div class="k">Playoffs</div><div class="v num">${h.pw}-${h.pl}</div></div>
      <div class="tile"><div class="k">Avg score</div><div class="v num" style="font-size:22px;white-space:nowrap">${h.n?f1(h.pf/h.n)+' – '+f1(h.pa/h.n):'–'}</div></div>
      <div class="tile"><div class="k">Current streak</div><div class="v" style="font-size:20px">${esc(streak)}</div></div>
      ${bigA?`<div class="tile"><div class="k">${esc(a.m.short)} biggest win</div><div class="v num">${sgn(bigA.ms-bigA.os)}</div><div class="sub">${bigA.y} Wk ${bigA.wk}</div></div>`:''}
      ${bigB?`<div class="tile"><div class="k">${esc(b.m.short)} biggest win</div><div class="v num">${sgn(bigB.os-bigB.ms)}</div><div class="sub">${bigB.y} Wk ${bigB.wk}</div></div>`:''}
      ${close?`<div class="tile"><div class="k">Closest game</div><div class="v num">${f2(Math.abs(close.ms-close.os))}</div><div class="sub">${close.y} Wk ${close.wk}</div></div>`:''}
    </div>
    <div class="h2-grid" style="margin-top:20px"><div>
      <div class="mx-lbl" style="margin-top:0">Tale of the tape · career</div>
      <div class="mx-tape"><div class="mx-th"><b>${esc(a.m.short)}</b><span></span><b>${esc(b.m.short)}</b></div>${cmp}</div>
      <p class="note">League rank in small type. Luckier: ${esc(lucky.m.short)}, ${sgn(lucky.luck)} wins over what their All-Play scoring predicts, vs ${sgn((lucky===a?b:a).luck)}.</p>
    </div><div>${series}${moments}</div></div>
    <h3 style="margin:20px 0 8px">Matchup History</h3>
    ${h.n?table('t-vs',hcols,hist,'y','desc'):'<p class="note">These two have never met.</p>'}
  </div>`;
}
function vVersus(ai,bi){ return `<div class="head"><div><h2>Versus</h2><p class="lede">Pick any two managers. Who has beaten who, who has scored more, and who has gotten luckier.</p></div><a class="chip" href="#h2h">Back to the grid</a></div>${vVersusBody(+ai,+bi)}`; }

// ----- Achievements -----
function vAch(){
  const card=c=>`<div class="card"><div class="head" style="margin-bottom:10px"><div>${mlink(c.i)}<div class="sub">${esc(c.curTeam)}${c.active?'':' · former'}</div></div><div class="sub">${c.titles.length?`<span class="pill p-champ">${c.titles.length}x champ</span>`:''}</div></div>${badgeChips(c,true,6)}</div>`;
  const catalog=type=>BADGES.filter(b=>type==='f'?b.type==='f':b.type!=='f').map(b=>{
    const holders=C.filter(c=>c.badges[b.k]).sort((x,y)=>y.badges[b.k].length-x.badges[b.k].length);
    return `<div class="rec-row" style="grid-template-columns:30px 1fr auto"><span class="badge ${b.type==='f'?'f':b.type==='t'?'t':''}" style="padding:0;border:0"><i>${b.ab}</i></span><span><b>${b.name}</b><div class="sub">${b.d}</div><div class="sub" style="margin-top:3px">${holders.length?holders.slice(0,6).map(c=>`${mlink(c.i,c.m.short)} ${c.badges[b.k].length}`).join(' · '):'Nobody yet'}</div></span><span class="val">${sum(holders.map(c=>c.badges[b.k].length))}</span></div>`;}).join('');
  return `<div class="head"><div><h2>Achievements</h2></div></div>
  <h3>Trophy Case</h3>
  <div class="tc-grid">${C.filter(c=>c.active).sort((a,b)=>b.titles.length-a.titles.length||a.rank-b.rank).map(card).join('')}</div>
  ${C.some(c=>!c.active)?`<h3>Former Members</h3><div class="tc-grid tc-former">${C.filter(c=>!c.active).sort((a,b)=>b.titles.length-a.titles.length||a.rank-b.rank).map(card).join('')}</div>`:''}
  <div class="grid2">
    <div class="card"><h3>Accomplishments</h3><div class="rec-list">${catalog('a')}</div></div>
    <div class="card"><h3>Follies</h3><div class="rec-list">${catalog('f')}</div></div>
  </div>`;
}

// ----- rivalry spotlight (home) -----
let RIV_SEL=null, RIV_LAB=null;
function rivalrySpotlight(){
  const pairs=[]; ACTIVE.forEach(a=>ACTIVE.forEach(b=>{ if(a.i<b.i){const h=a.h2h[b.i]; if(h&&h.n) pairs.push({a,b,h,key:a.i+'-'+b.i});}}));
  if(!pairs.length) return '';
  const byKey=k=>pairs.find(p=>p.key===k);
  const lead=p=>p.h.w>=p.h.l?{x:p.a,y:p.b,w:p.h.w,l:p.h.l}:{x:p.b,y:p.a,w:p.h.l,l:p.h.w};
  const curStreak=p=>{const L=p.h.list; const last=L[L.length-1]; let n=0; for(let k=L.length-1;k>=0&&L[k].r===last.r;k--)n++; return {n,who:last.r==='W'?p.a:last.r==='L'?p.b:null};};
  const longest=p=>{let best={n:0},cur=null; p.h.list.forEach(x=>{if(x.r==='T'){cur=null;return;} if(cur&&cur.r===x.r){cur.n++; cur.to=x.y;} else cur={r:x.r,n:1,from:x.y,to:x.y}; if(cur.n>best.n)best={...cur};}); return {...best,who:best.r==='W'?p.a:p.b};};
  // the rivalries
  const closest=pairs.filter(p=>p.h.n>=12).sort((x,y)=>Math.abs(x.h.w-x.h.l)-Math.abs(y.h.w-y.h.l)||y.h.n-x.h.n)[0]||pairs[0];
  const most=pairs.slice().sort((x,y)=>y.h.n-x.h.n)[0];
  const lop=pairs.filter(p=>p.h.n>=10).sort((x,y)=>Math.abs(y.h.w-y.h.l)/y.h.n-Math.abs(x.h.w-x.h.l)/x.h.n)[0];
  const strk=pairs.map(p=>({p,s:curStreak(p)})).filter(x=>x.s.who).sort((x,y)=>y.s.n-x.s.n)[0];
  const poR=pairs.filter(p=>p.h.pw+p.h.pl>0).sort((x,y)=>(y.h.pw+y.h.pl)-(x.h.pw+x.h.pl)||y.h.n-x.h.n)[0];
  const fam=ACTIVE.filter(c=>/sarget/i.test(c.name));
  const famPairs=pairs.filter(p=>fam.includes(p.a)&&fam.includes(p.b)).sort((x,y)=>Math.abs(x.h.w-x.h.l)-Math.abs(y.h.w-y.h.l));
  let gow=null;
  if(!curS.complete&&curS.upcoming&&curS.upcoming.length){
    const wk=Math.min(...curS.upcoming.map(g=>g.wk));
    const c=curS.upcoming.filter(g=>g.wk===wk).map(g=>{const a=Math.min(g.ht.m,g.at.m),b=Math.max(g.ht.m,g.at.m),p=byKey(a+'-'+b); return {g,p,wk,score:p?p.h.n-3*Math.abs(p.h.w-p.h.l):-99};}).filter(x=>x.p).sort((x,y)=>y.score-x.score)[0];
    if(c) gow=c;
  }
  const L=p=>lead(p);
  // menu items: [key, label, line, sub, cls]
  const items=[];
  items.push([closest.key,'Closest rivalry',`${esc(closest.a.m.short)} ${closest.h.w}-${closest.h.l} ${esc(closest.b.m.short)}`,`${closest.h.n} meetings, ${closest.h.w===closest.h.l?'dead even':`separated by ${Math.abs(closest.h.w-closest.h.l)}`}`,'']);
  if(gow) items.push([gow.p.key,`Rivalry game of Week ${gow.wk}`,`${esc(M[gow.g.ht.m].short)} vs ${esc(M[gow.g.at.m].short)}`,`${gow.p.h.w}-${gow.p.h.l} all-time · ${esc(gow.g.ht.n)} vs ${esc(gow.g.at.n)}`,'riv-gow']);
  items.push([most.key,'Most played',`${esc(L(most).x.m.short)} ${L(most).w}-${L(most).l} ${esc(L(most).y.m.short)}`,`${most.h.n} meetings since ${most.h.list[0].y}`,'']);
  if(lop) items.push([lop.key,'Most lopsided',`${esc(L(lop).x.m.short)} ${L(lop).w}-${L(lop).l} ${esc(L(lop).y.m.short)}`,`${f0(L(lop).w/lop.h.n*100)}% for one side`,'']);
  if(strk) items.push([strk.p.key,'Longest active streak',`${esc(strk.s.who.m.short)} has won ${strk.s.n} straight`,`vs ${esc((strk.s.who===strk.p.a?strk.p.b:strk.p.a).m.short)}`,'']);
  if(poR) items.push([poR.key,'Biggest playoff rivalry',`${esc(L(poR).x.m.short)} ${Math.max(poR.h.pw,poR.h.pl)}-${Math.min(poR.h.pw,poR.h.pl)} ${esc(L(poR).y.m.short)}`,`${poR.h.pw+poR.h.pl} playoff meetings`,'']);
  // featured selection
  let feat=(RIV_SEL&&byKey(RIV_SEL))||closest;
  const featItem=items.find(x=>x[0]===feat.key&&x[1]===RIV_LAB)||items.find(x=>x[0]===feat.key);
  const featLabel=featItem?featItem[1]:(famPairs.includes(feat)?'Sargetis family feud':'Rivalry');
  const {a,b,h}=feat;
  const sg=h.list.filter(x=>!x.g.multi);
  const bigA=sg.filter(x=>x.r==='W').sort((p,q)=>(q.ms-q.os)-(p.ms-p.os))[0], bigB=sg.filter(x=>x.r==='L').sort((p,q)=>(p.ms-p.os)-(q.ms-q.os))[0];
  const cs=curStreak(feat), ls=longest(feat);
  const last6=h.list.slice(-6).reverse();
  const nextMeet=(curS.upcoming||[]).filter(g=>(g.ht.m===a.i&&g.at.m===b.i)||(g.ht.m===b.i&&g.at.m===a.i)).sort((x,y)=>x.wk-y.wk)[0];
  const chip=x=>{const w=x.r==='W'?a:x.r==='L'?b:null; return `<a class="mtg ${x.r==='W'?'mtg-a':x.r==='L'?'mtg-b':''}" href="#season-${x.y}" title="${x.y} Wk ${x.wk}${x.po?' (playoffs)':''}: ${esc(a.m.short)} ${f2(x.ms)}, ${esc(b.m.short)} ${f2(x.os)}"><b>${w?esc(w.m.short):'Tie'}</b><span>${x.y}${x.po?' PO':''}</span><span class="num">${f1(Math.max(x.ms,x.os))}–${f1(Math.min(x.ms,x.os))}</span></a>`;};
  const tile=(k,v,s)=>`<div class="tile"><div class="k">${k}</div><div class="v num">${v}</div>${s?`<div class="sub">${s}</div>`:''}</div>`;
  const diff=Math.abs(h.w-h.l), ld=lead(feat);
  const blurb=`${h.n} meetings since ${h.list[0].y}, ${h.w===h.l?'dead even':`${esc(ld.x.m.short)} up by ${diff}`}.${h.pw+h.pl?` ${h.pw+h.pl} in the playoffs.`:''}`;
  const featHtml=`
    <div class="riv-label">${esc(featLabel)}</div>
    <div class="vs-head" style="margin:4px 0 6px"><div><div class="nm" style="font-size:22px">${mlink(a.i)}</div><div class="sub">${esc(a.curTeam)}</div></div><div class="big num" style="font-size:52px">${h.w}–${h.l}${h.t?`<span class="sub" style="font-size:18px">–${h.t}</span>`:''}</div><div><div class="nm" style="font-size:22px">${mlink(b.i)}</div><div class="sub">${esc(b.curTeam)}</div></div></div>
    <p class="note" style="text-align:center;margin:0 0 12px">${blurb}</p>
    <div class="tiles">
      ${tile('Playoff meetings',`${h.pw}-${h.pl}`,h.pw+h.pl?'':'never met in the playoffs')}
      ${tile('Avg score',`${f1(h.pf/h.n)}–${f1(h.pa/h.n)}`)}
      ${tile('Current streak',cs.who?`${esc(cs.who.m.short)} ${cs.n}`:'Tied',cs.n>1?`${cs.n} straight`:'won the last one')}
      ${tile('Longest streak',ls.n?`${esc(ls.who.m.short)} ${ls.n}`:'–',ls.n?`${ls.from}–${ls.to}`:'')}
      ${bigA?tile(`${esc(a.m.short)} biggest win`,`+${f1(bigA.ms-bigA.os)}`,`${bigA.y} Wk ${bigA.wk}`):''}
      ${bigB?tile(`${esc(b.m.short)} biggest win`,`+${f1(bigB.os-bigB.ms)}`,`${bigB.y} Wk ${bigB.wk}`):''}
    </div>
    <div class="head" style="margin:14px 0 6px"><span class="sub" style="text-transform:uppercase;letter-spacing:.05em;font-weight:700">Last ${last6.length} meetings</span>${nextMeet?`<span class="pill p-live">Next: ${CUR} Week ${nextMeet.wk}</span>`:''}</div>
    <div class="mtgs">${last6.map(chip).join('')}</div>
    <div style="text-align:center;margin-top:12px"><a class="chip" href="#versus-${a.i}-${b.i}">Full breakdown</a></div>`;
  const menu=items.map(([k,lab,line,sub,cls])=>`<button type="button" class="riv ${k===feat.key&&lab===featLabel?'on':''}" data-riv="${k}" data-lab="${esc(lab)}" aria-pressed="${k===feat.key&&lab===featLabel}"><span class="k">${lab}</span><b>${line}</b><span class="sub">${sub}</span></button>`).join('');
  const famTot=fam.map(c=>{let w=0,l=0; fam.forEach(o=>{if(o!==c){const hh=c.h2h[o.i]; if(hh){w+=hh.w;l+=hh.l;}}}); return {c,w,l};}).sort((x,y)=>y.w-x.w);
  const famHtml=famPairs.length?`<div class="riv ${famPairs.includes(feat)?'on':''}"><span class="k">Sargetis family feud</span><b>${famTot.map(x=>`${esc(x.c.m.short)} ${x.w}-${x.l}`).join(' · ')}</b><span class="riv-fam">${famPairs.map(p=>`<button type="button" class="riv-pair ${p===feat?'on':''}" data-riv="${p.key}">${esc(p.a.m.short)} ${p.h.w}-${p.h.l} ${esc(p.b.m.short)}</button>`).join('')}</span></div>`:'';
  return `<div class="card" id="riv-card"><div class="head" style="margin-bottom:10px"><h3>Rivalry Spotlight</h3><a class="chip" href="#h2h">Head-to-Head</a></div>
    <div class="riv-wrap"><div class="riv-feat">${featHtml}</div><div class="riv-side">${menu}${famHtml}</div></div></div>`;
}

// ----- League Wire & Milestone Watch (home) -----
function upTo(x,y,wk){return x.y<y||(x.y===y&&x.wk<=wk);}
function wireItems(S,wk,latest){
  const wg=S.games.filter(g=>g.wk===wk&&!g.multi);
  const SG=GAMES.filter(g=>!g.multi&&upTo(g,S.y,wk));
  const allSc=SG.flatMap(g=>[{m:g.h,s:g.hs,g},{m:g.a,s:g.as,g}]).sort((a,b)=>b.s-a.s);
  const items=[];
  const add=(tag,cls,html,w=1)=>items.push({tag,cls,html,w});
  const nm=i=>`<a class="mgr" href="#franchise-${i}">${esc(M[i].short)}</a>`;
  const wsc=wg.flatMap(g=>[{m:g.h,s:g.hs,g,t:g.ht},{m:g.a,s:g.as,g,t:g.at}]).sort((a,b)=>b.s-a.s);
  if(wsc.length){const top=wsc[0], r=allSc.findIndex(x=>x.g===top.g&&x.m===top.m)+1;
    add('High score','w-rec',`${nm(top.m)} led Week ${wk} with <b>${f2(top.s)}</b>${r<=50?`, the <b>${ord(r)}-best</b> score in league history`:''}.`,r<=25?3:2);
    const low=wsc[wsc.length-1]; const lr=allSc.length-allSc.findIndex(x=>x.g===low.g&&x.m===low.m);
    if(lr<=40) add('Low point','w-bad',`${nm(low.m)} managed just <b>${f2(low.s)}</b>, the ${ord(lr)}-lowest score ever.`,2);}
  const nt=wg.filter(g=>!g.tie);
  const blow=nt.slice().sort((a,b)=>b.margin-a.margin)[0];
  if(blow){const r=SG.filter(g=>!g.tie).sort((a,b)=>b.margin-a.margin).indexOf(blow)+1;
    if(blow.margin>=40) add('Blowout','w-rec',`${nm(blow.win)} crushed ${nm(blow.lose)} by <b>${f1(blow.margin)}</b>${r<=30?`, the ${ord(r)}-biggest margin ever`:''}.`,r<=30?2:1);}
  const close=nt.slice().sort((a,b)=>a.margin-b.margin)[0];
  if(close&&close.margin<5) add('Nail-biter','w-neu',`${nm(close.win)} edged ${nm(close.lose)} by <b>${f2(close.margin)}</b>, ${f2(close.ws)}–${f2(close.ls)}.`,2);
  const ups=nt.filter(g=>g.hRec&&g.aRec).map(g=>{const wr=g.win===g.h?g.hRec:g.aRec, lr=g.win===g.h?g.aRec:g.hRec; return {g,wr,lr,d:(lr.w-lr.l)-(wr.w-wr.l)};}).filter(x=>x.d>=4).sort((a,b)=>b.d-a.d)[0];
  if(ups) add('Upset','w-neu',`${rec(ups.wr.w,ups.wr.l)} ${nm(ups.g.win)} took down ${rec(ups.lr.w,ups.lr.l)} ${nm(ups.g.lose)}.`,2);
  wg.forEach(g=>{ if(g.tie) return; const L=C[g.win].h2h[g.lose].list.filter(x=>upTo(x,S.y,wk)); let n=0; for(let k=L.length-1;k>=0&&L[k].r==='W';k--)n++;
    const w=L.filter(x=>x.r==='W').length, l=L.filter(x=>x.r==='L').length, tt=L.length-w-l;
    if(n>=5) add('Rivalry','w-neu',`${nm(g.win)} has now beaten ${nm(g.lose)} <b>${n} straight</b> (${rec(w,l,tt)} all-time).`,n>=10?3:2);
    else if(L.length>=15&&Math.abs(w-l)<=1) add('Rivalry','w-neu',`${nm(g.win)} pulled ${w===l?'even with':'within one of'} ${nm(g.lose)}: <b>${rec(w,l,tt)}</b> after ${L.length} meetings.`,1); });
  // streaks entering/after this week (regular season, this season and prior)
  C.filter(c=>c.teams.some(t=>t.y===S.y)).forEach(c=>{const gs=c.games.filter(x=>upTo(x,S.y,wk)); const last=gs[gs.length-1]; if(!last||last.y!==S.y||last.wk!==wk) return;
    let n=0; for(let k=gs.length-1;k>=0&&gs[k].r===last.r;k--)n++; if(n>=4&&last.r!=='T') add('Streak',last.r==='W'?'w-good':'w-bad',`${nm(c.i)} has ${last.r==='W'?'won':'lost'} <b>${n} straight</b>.`,n>=6?2:1);});
  const LV={wins:[50,100,150,200],pts:[10000,15000,20000,25000,30000]};
  C.forEach(c=>{const wkG=c.games.filter(x=>x.y===S.y&&x.wk===wk&&!x.po); if(!wkG.length) return;
    const prior=c.games.filter(x=>!x.po&&upTo(x,S.y,wk)), after={w:prior.filter(x=>x.r==='W').length,p:sum(prior.map(x=>x.ms))}, before={w:after.w-wkG.filter(x=>x.r==='W').length,p:after.p-sum(wkG.map(x=>x.ms))};
    LV.wins.forEach(L=>{if(before.w<L&&after.w>=L) add('Milestone','w-gold',`${nm(c.i)} reached <b>${L} career wins</b>.`,3);});
    LV.pts.forEach(L=>{if(before.p<L&&after.p>=L) add('Milestone','w-gold',`${nm(c.i)} passed <b>${f0(L)} career points</b>.`,3);});});
  if(latest&&!curS.complete&&S===curS&&curS.upcoming&&curS.upcoming.length){const NM=nowModel(); const fav=curS.list.slice().sort((a,b)=>NM.res[b.id].title-NM.res[a.id].title)[0];
    const bubble=curS.list.filter(t=>{const p=NM.res[t.id].po/NM.N; return p>.3&&p<.7;}).sort((a,b)=>NM.res[b.id].po-NM.res[a.id].po);
    add('Odds','w-neu',`${nm(fav.m)} is the title favorite at <b>${f0(NM.res[fav.id].title/NM.N*100)}%</b>.${bubble.length?` On the bubble: ${bubble.map(t=>`${nm(t.m)} (${f0(NM.res[t.id].po/NM.N*100)}%)`).join(', ')}.`:''}`,2);}
  return items.sort((a,b)=>b.w-a.w).slice(0,6);
}
function leagueWire(){
  const S=curS.complete?SEASONS[DONE[DONE.length-1]]:curS;
  const reg=S.games.filter(g=>!g.po);
  const wk=reg.length?Math.max(...reg.map(g=>g.wk)):0; if(!wk) return '';
  const top=wireItems(S,wk,true);
  return `<div class="card"><div class="head" style="margin-bottom:8px"><h3>League Wire</h3><a class="chip" href="#now">${S.y} Week ${wk}</a></div><div class="wire fill">${top.map(x=>`<div class="wire-item"><span class="wtag ${x.cls}">${x.tag}</span><span>${x.html}</span></div>`).join('')}</div></div>`;
}
function milestoneWatch(){
  const stats=[
    ['career wins',c=>c.w,[50,100,150,200],v=>v],
    ['career points',c=>c.pf,[10000,15000,20000,25000,30000],f0],
    ['playoff trips',c=>c.poApps.length,[5,10,15],v=>v],
    ['weekly high scores',c=>c.hiWeeks,[10,25,50],v=>v],
    ['150-point games',c=>c.g150,[10,20,30],v=>v],
    ['career playoff wins',c=>c.pow,[5,10,15],v=>v]];
  const rows=[];
  C.filter(c=>c.active).forEach(c=>stats.forEach(([label,fn,levels,fm])=>{const v=fn(c), L=levels.find(x=>x>v); if(!L) return; const prev=[0,...levels].filter(x=>x<=v).pop(); const need=L-v;
    rows.push({c,label,v,L,need,fm,pct:(v-prev)/(L-prev),close:need/L});}));
  const top=rows.sort((a,b)=>a.close-b.close).slice(0,6);
  return `<div class="card"><div class="head" style="margin-bottom:8px"><h3>Milestone Watch</h3><a class="chip" href="#records-career">All milestones</a></div><div class="rec-list fill">${top.map(r=>`<div class="ms-row"><div class="head" style="align-items:baseline"><span>${mlink(r.c.i)} <span class="sub">needs ${r.fm(r.need)} for ${r.fm(r.L)} ${r.label}</span></span><span class="sub num">${r.fm(r.v)}</span></div><div class="bar"><i style="width:${Math.max(4,Math.min(100,r.pct*100))}%"></i></div></div>`).join('')}</div></div>`;
}

// ----- Weekly recap (plain text for the group chat) -----
let RECAP_WK=null;
const plain=h=>h.replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&#39;/g,"'").replace(/&quot;/g,'"').replace(/&lt;/g,'<').replace(/&gt;/g,'>');
function recapText(S,wk){
  const reg=S.games.filter(g=>!g.po), wg=reg.filter(g=>g.wk===wk);
  const lastWk=Math.max(...reg.map(g=>g.wk)), latest=wk===lastWk;
  const sh=i=>M[i].short;
  const lines=[`BVFFB ${S.y} · Week ${wk} Recap`,''];
  const sc=wg.flatMap(g=>[[g.ht,g.hs],[g.at,g.as]]).sort((a,b)=>b[1]-a[1]);
  const nt=wg.filter(g=>!g.tie), bl=nt.slice().sort((a,b)=>b.margin-a.margin)[0], cl=nt.slice().sort((a,b)=>a.margin-b.margin)[0];
  lines.push(`Top score: ${sh(sc[0][0].m)} (${sc[0][0].n}) ${f2(sc[0][1])}`);
  lines.push(`Low score: ${sh(sc[sc.length-1][0].m)} (${sc[sc.length-1][0].n}) ${f2(sc[sc.length-1][1])}`);
  if(bl) lines.push(`Blowout: ${sh(bl.win)} over ${sh(bl.lose)} by ${f1(bl.margin)}`);
  if(cl) lines.push(`Nail-biter: ${sh(cl.win)} over ${sh(cl.lose)} by ${f2(cl.margin)}`);
  lines.push('','RESULTS');
  wg.forEach(g=>lines.push(`${sh(g.wt.m)} ${f2(g.ws)} def. ${sh(g.lt.m)} ${f2(g.ls)}`));
  const heads=wireItems(S,wk,latest).filter(x=>!['High score','Blowout','Nail-biter'].includes(x.tag));
  if(heads.length){lines.push('','HEADLINES'); heads.forEach(x=>lines.push(`- ${plain(x.html)}`));}
  // standings through this week
  const W={},L={},PF={}; S.list.forEach(t=>{W[t.id]=0;L[t.id]=0;PF[t.id]=0;});
  reg.filter(g=>g.wk<=wk).forEach(g=>{PF[g.ht.id]+=g.hs;PF[g.at.id]+=g.as; if(!g.tie&&g.wt===g.ht){W[g.ht.id]++;L[g.at.id]++;} else if(!g.tie&&g.wt===g.at){W[g.at.id]++;L[g.ht.id]++;}});
  const ord_=S.list.slice().sort((a,b)=>W[b.id]-W[a.id]||PF[b.id]-PF[a.id]);
  lines.push('','STANDINGS');
  ord_.forEach((t,k)=>{lines.push(`${k+1}. ${sh(t.m)} ${W[t.id]}-${L[t.id]} (${f1(PF[t.id])})`); if(S.po&&k===S.po-1) lines.push('---- playoff line ----');});
  if(latest&&S===curS&&!S.complete&&S.upcoming.length){
    const NM=nowModel(); const nw=Math.min(...S.upcoming.map(g=>g.wk));
    const best=S.upcoming.filter(g=>g.wk===nw).map(g=>({g,h:C[g.ht.m].h2h[g.at.m]})).sort((a,b)=>((b.h?b.h.n:0)-3*(b.h?Math.abs(b.h.w-b.h.l):0))-((a.h?a.h.n:0)-3*(a.h?Math.abs(a.h.w-a.h.l):0)))[0];
    lines.push('','PLAYOFF ODDS');
    const pp=x=>{const v=x/NM.N*100; return v>=99.5&&v<100?'99':v>0&&v<0.5?'<1':f0(v);}; S.list.slice().sort((a,b)=>NM.res[b.id].po-NM.res[a.id].po).forEach(t=>lines.push(`${sh(t.m)}: ${NM.status[t.id].clinched?'clinched':pp(NM.res[t.id].po)+'% playoffs'}, ${pp(NM.res[t.id].title)}% title`));
    if(best){const g=best.g,h=best.h; lines.push('',`GAME TO WATCH, WEEK ${nw}: ${sh(g.ht.m)} vs ${sh(g.at.m)}${h?` (${h.w}-${h.l}${h.t?'-'+h.t:''} all-time)`:''}`);}
  }
  lines.push('','Full stats: '+location.origin+location.pathname);
  return lines.join('\n');
}
function recapHtml(txt){
  const L=txt.split('\n').slice(2).filter(l=>!l.startsWith('Full stats:'));
  let out='', open=false;
  L.forEach(l=>{ if(!l.trim()) return;
    if(l.startsWith('GAME TO WATCH')||(/^[A-Z][A-Z ,0-9']+(:|$)/.test(l)&&l===l.toUpperCase()&&!/^\d/.test(l))){ if(open) out+='</div>'; const [h,...rest]=l.split(': '); out+=`<div class="rc-sec"><h4>${esc(h)}</h4>${rest.length?`<div>${esc(rest.join(': '))}</div>`:''}`; open=true; }
    else if(l.startsWith('---- ')) out+='<div class="rc-line"></div>';
    else { if(!open){out+='<div class="rc-sec"><h4>Highlights</h4>'; open=true;} out+=`<div>${esc(l.replace(/^- /,''))}</div>`; } });
  if(open) out+='</div>';
  return out;
}
function recapCard(){
  const S=curS.complete?SEASONS[DONE[DONE.length-1]]:curS;
  const reg=S.games.filter(g=>!g.po); if(!reg.length) return '';
  const weeks=[...new Set(reg.map(g=>g.wk))].sort((a,b)=>b-a);
  if(RECAP_WK==null||!weeks.includes(RECAP_WK)) RECAP_WK=weeks[0];
  const wk=RECAP_WK, wg=reg.filter(g=>g.wk===wk);
  const sc=wg.flatMap(g=>[{t:g.ht,s:g.hs},{t:g.at,s:g.as}]).sort((a,b)=>b.s-a.s);
  const nt=wg.filter(g=>!g.tie), bl=nt.slice().sort((a,b)=>b.margin-a.margin)[0], cl=nt.slice().sort((a,b)=>a.margin-b.margin)[0];
  const tile=(k,v,who,sub,cls)=>`<div class="sup ${cls||''}"><div class="k">${k}</div><div class="v num">${v}</div><div class="who">${who}</div><div class="sub">${sub}</div></div>`;
  const tiles=[
    tile('Top score',f2(sc[0].s),mlink(sc[0].t.m,M[sc[0].t.m].name),esc(sc[0].t.n),'rc-top'),
    tile('Low score',f2(sc[sc.length-1].s),mlink(sc[sc.length-1].t.m,M[sc[sc.length-1].t.m].name),esc(sc[sc.length-1].t.n),'rc-low'),
    bl?tile('Blowout','+'+f1(bl.margin),mlink(bl.win,M[bl.win].name),`over ${esc(M[bl.lose].short)}, ${f2(bl.ws)}–${f2(bl.ls)}`):'',
    cl?tile('Nail-biter','+'+f2(cl.margin),mlink(cl.win,M[cl.win].name),`over ${esc(M[cl.lose].short)}, ${f2(cl.ws)}–${f2(cl.ls)}`):''].join('');
  const lastWk=weeks[0];
  const heads=wireItems(S,wk,wk===lastWk).filter(x=>!['High score','Blowout','Nail-biter','Odds'].includes(x.tag));
  // record through this week (tied scores already follow ESPN's tiebreak)
  const recAt=t=>{let w=0,l=0,tt=0; S.games.filter(g=>!g.po&&g.wk<=wk&&(g.ht===t||g.at===t)).forEach(g=>{const me=g.ht===t?g.hs:g.as, op=g.ht===t?g.as:g.hs; if(me>op)w++; else if(me<op)l++; else tt++;}); return rec(w,l,tt);};
  const rrow=(t,sc,win)=>`<div class="mr-row"><div class="mr-team">${tlogo(t,28)}<div class="mr-tx"><b class="mr-name" title="${esc(t.n)}">${esc(t.n)}</b><div class="sub mr-own">${mlink(t.m)} · ${recAt(t)}</div></div></div><div class="mr-right"><div class="mr-score num ${win?'lead':''}">${f2(sc)}</div></div></div>`;
  const resCard=g=>{const go=S===curS?`game-${wk}-${g.ht.id}-${g.at.id}`:'';
    return `<div class="mu mu2${go?' mu-click':''}"${go?` role="link" tabindex="0" aria-label="Game recap: ${esc(g.wt.n)} vs ${esc(g.lt.n)}" onclick="if(!event.target.closest('a'))location.hash='${go}'" onkeydown="if(event.key==='Enter')location.hash='${go}'"`:''}>
      <div class="mr-top"><span class="pill p-po">${g.tb?'Final · Won on tiebreaker':g.tie?'Final · Tie':'Final'}</span>${go?'<span class="mr-go">›</span>':''}</div>${rrow(g.wt,g.ws,!g.tie)}${rrow(g.lt,g.ls,false)}</div>`;};
  return `<div class="card" id="recap"><div class="head" style="margin-bottom:12px"><h3>Week ${wk} Recap</h3>
    <div class="ctrl"><label for="recap-wk">Week</label><select id="recap-wk">${weeks.map(w=>`<option value="${w}" ${w===wk?'selected':''}>Week ${w}</option>`).join('')}</select></div></div>
    <div class="sup-grid rc-tiles">${tiles}</div>
    ${heads.length?`<div class="rc-lbl">Headlines</div><div class="wire rc-wire">${heads.map(x=>`<div class="wire-item"><span class="wtag ${x.cls}">${x.tag}</span><span>${x.html}</span></div>`).join('')}</div>`:''}
    <div class="rc-lbl">Results</div><div class="mu-grid rc-res">${wg.map(resCard).join('')}</div></div>`;
}

// historical pre-game win chances (same idea as the live model, simplified), for upset context
let HISTP=null;
function histProbs(){
  if(HISTP) return HISTP; HISTP=[];
  YEARS.forEach(y=>{const gs=GAMES.filter(g=>g.y===y&&!g.po&&!g.multi).sort((a,b)=>a.wk-b.wk); const sc={}, all=[];
    const wks=[...new Set(gs.map(g=>g.wk))];
    wks.forEach(w=>{const wg=gs.filter(g=>g.wk===w);
      if(all.length>=20){const L=avg(all), sdv=sd(all);
        wg.forEach(g=>{const a=sc[g.ht.id]||[], b=sc[g.at.id]||[]; if(a.length<3||b.length<3||g.tie) return;
          const ma=(a.length*avg(a)+3*L)/(a.length+3), mb=(b.length*avg(b)+3*L)/(b.length+3); const ph=Phi((ma-mb)/(sdv*Math.SQRT2));
          const favH=ph>=.5; HISTP.push({y,wk:w,p:favH?ph:1-ph,favM:favH?g.h:g.a,dogM:favH?g.a:g.h,favWon:g.win===(favH?g.h:g.a),g});});}
      wg.forEach(g=>{(sc[g.ht.id]=sc[g.ht.id]||[]).push(g.hs); (sc[g.at.id]=sc[g.at.id]||[]).push(g.as); all.push(g.hs,g.as);});});});
  return HISTP;
}
function lineupCard(A,B,wk){
  const L=window.LINEUPS;
  if(!L) return `<div class="card"><div class="head"><h3>Starting Lineups</h3></div><p class="note" style="margin:0">Loading lineups…</p></div>`;
  if(L.y!==curS.y||L.wk!==wk||!L.teams[A.id]||!L.teams[B.id]) return '';
  const ra=L.teams[A.id], rb=L.teams[B.id], order=[...new Set([...ra,...rb].map(r=>r.s))];
  const val=r=>r?((r.espn??r.ours)+r.ours)/2:0;
  const flag=r=>`${r.bye?'<span class="pill lu-bad">BYE</span>':''}${r.inj?`<span class="pill ${r.inj==='Q'?'lu-q':'lu-bad'}">${r.inj}</span>`:''}`;
  const avgL=r=>r.last&&r.last.length?f1(avg(r.last)):'–';
  const cellA=r=>r?`<div class="lu-p"><b>${esc(r.n)}</b>${flag(r)}<div class="sub">${r.pos} · ${r.pro} · last ${r.last.length}: ${avgL(r)} avg</div></div>`:'<div class="lu-p sub">Empty</div>';
  const rows=[]; let tot={ae:0,ao:0,be:0,bo:0}, edges={a:0,b:0};
  order.forEach(sl=>{const xa=ra.filter(r=>r.s===sl), xb=rb.filter(r=>r.s===sl), n=Math.max(xa.length,xb.length);
    for(let k=0;k<n;k++){const a=xa[k], b=xb[k], va=val(a), vb=val(b), win=Math.abs(va-vb)<.5?0:va>vb?1:-1; if(win>0)edges.a++; else if(win<0)edges.b++;
      if(a){tot.ae+=a.espn||0; tot.ao+=a.ours;} if(b){tot.be+=b.espn||0; tot.bo+=b.ours;}
      const warn=x=>x&&(x.bye||x.inj==='O'||x.inj==='IR'||x.inj==='SSPD')?' lu-warn':'';
      rows.push(`<div class="lu-row">
        <div class="lu-side${warn(a)}">${cellA(a)}<span class="num lu-n">${a&&a.espn!=null?f1(a.espn):'–'}</span><span class="num lu-n ${win>0?'better':''}">${a?f1(a.ours):'–'}</span></div>
        <div class="lu-slot ${win>0?'ea':win<0?'eb':''}">${esc(L.slots[sl]||'')}<i>${win>0?'◀':win<0?'▶':'='}</i></div>
        <div class="lu-side r${warn(b)}"><span class="num lu-n ${win<0?'better':''}">${b?f1(b.ours):'–'}</span><span class="num lu-n">${b&&b.espn!=null?f1(b.espn):'–'}</span>${cellA(b)}</div></div>`);}});
  const hd=`<div class="lu-row lu-hd"><div class="lu-side"><span class="lu-tn">${esc(A.n)}</span><span class="lu-n">ESPN</span><span class="lu-n">Ours</span></div><div class="lu-slot"></div><div class="lu-side r"><span class="lu-n">Ours</span><span class="lu-n">ESPN</span><span class="lu-tn" style="text-align:right">${esc(B.n)}</span></div></div>`;
  const ft=`<div class="lu-row lu-tot"><div class="lu-side"><span>Projected total</span><span class="num lu-n">${f1(tot.ae)}</span><span class="num lu-n ${tot.ao>tot.bo?'better':''}">${f1(tot.ao)}</span></div><div class="lu-slot"></div><div class="lu-side r"><span class="num lu-n ${tot.bo>tot.ao?'better':''}">${f1(tot.bo)}</span><span class="num lu-n">${f1(tot.be)}</span><span></span></div></div>`;
  const upd=L.U?new Date(L.U).toLocaleString('en-US',{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
  const espnFav=Math.abs(tot.ae-tot.be)<.05?'even':`${esc(M[(tot.ae>tot.be?A:B).m].short)} by ${f1(Math.abs(tot.ae-tot.be))}`, ourFav=Math.abs(tot.ao-tot.bo)<.05?'even':`${esc(M[(tot.ao>tot.bo?A:B).m].short)} by ${f1(Math.abs(tot.ao-tot.bo))}`;
  return `<div class="card"><div class="head" style="margin-bottom:10px"><h3>Starting Lineups</h3><span class="sub">as of ${upd}</span></div>
    <div class="tiles" style="margin-bottom:12px">
      <div class="tile"><div class="k">ESPN projection</div><div class="v num">${f1(tot.ae)}–${f1(tot.be)}</div><div class="sub">${espnFav}</div></div>
      <div class="tile"><div class="k">Our projection</div><div class="v num">${f1(tot.ao)}–${f1(tot.bo)}</div><div class="sub">${ourFav}</div></div>
      <div class="tile"><div class="k">Position edges</div><div class="v num">${edges.a}–${edges.b}</div><div class="sub">${edges.a===edges.b?'even':`${esc(M[(edges.a>edges.b?A:B).m].short)} has the edge`}</div></div></div>
    ${(()=>{const dis=[...ra.map(r=>({r,t:A})),...rb.map(r=>({r,t:B}))].filter(x=>x.r.espn!=null&&!x.r.bye).map(x=>({...x,d:x.r.espn-x.r.ours})).sort((p,q)=>Math.abs(q.d)-Math.abs(p.d)).slice(0,3).filter(x=>Math.abs(x.d)>=2);
      return dis.length?`<div class="mx-lbl" style="margin-top:0">Biggest disagreements</div><div class="tiles" style="margin-bottom:14px">${dis.map(x=>`<div class="tile"><div class="k">${esc(x.r.n)} · ${esc(M[x.t.m].short)}</div><div class="v num">${f1(Math.max(x.r.espn,x.r.ours))}–${f1(Math.min(x.r.espn,x.r.ours))}</div><div class="sub">${x.d>0?'ESPN':'We'} ${x.d>0?'likes':'like'} him more, by ${f1(Math.abs(x.d))}</div></div>`).join('')}</div>`:'';})()}
    <div class="lu">${hd}${rows.join('')}${ft}</div>
    <details class="how"><summary>How this works</summary><p class="note">ESPN's numbers are ESPN's own projections. Ours come from each player's recent games (recent weeks count more), pulled toward a typical starter at his position, with zero for byes and players ruled out and a discount for doubtful or questionable. In a 2026 backtest, ours missed by about 6.4 points per starter and ESPN's by 6.35. The arrow marks the edge at each spot using the average of both. The header's blended projection is 85% these lineups (ESPN 70%, ours 30%) and 15% season form. Lineups refresh Thursday afternoon, Saturday night and Sunday morning, so late swaps may not show yet.</p></details></div>`;
}
// ----- Projections scorecard, game recap pages -----
function scorecard(){
  const Wd=window.WEEKS; if(!Wd||Wd.y!==curS.y) return '';
  const wks=Object.keys(Wd.weeks).map(Number).sort((a,b)=>a-b).filter(w=>w>=1); if(!wks.length) return '';
  let tot={e:0,o:0,n:0}, weekWins={e:0,o:0,t:0}, picks={e:0,o:0,n:0}; const per=[];
  wks.forEach(w=>{const T=Wd.weeks[w]; let e=0,o=0,n=0;
    Object.values(T).forEach(x=>x.st.forEach(r=>{if(r[5]==null) return; e+=Math.abs(r[5]-r[4]); o+=Math.abs(r[6]-r[4]); n++;}));
    tot.e+=e; tot.o+=o; tot.n+=n; const me=e/n, mo=o/n; if(Math.abs(me-mo)<.005) weekWins.t++; else if(me<mo) weekWins.e++; else weekWins.o++;
    curS.games.filter(g=>g.wk===w&&!g.po&&!g.tie).forEach(g=>{const a=T[g.ht.id], b=T[g.at.id]; if(!a||!b) return; const sE=x=>sum(x.st.map(r=>r[5]||0)), sO=x=>sum(x.st.map(r=>r[6])); const hw=g.wt===g.ht;
      picks.n++; if((sE(a)>sE(b))===hw) picks.e++; if((sO(a)>sO(b))===hw) picks.o++;});
    per.push({w,me,mo,snap:!!(Wd.snap&&Wd.snap[w])});});
  const last=wks[wks.length-1], T=Wd.weeks[last];
  const all=Object.entries(T).flatMap(([tid,x])=>x.st.filter(r=>r[5]!=null).map(r=>({tid:+tid,r,d:r[4]-r[5]})));
  const boom=all.slice().sort((a,b)=>b.d-a.d)[0], bust=all.slice().sort((a,b)=>a.d-b.d)[0];
  const who=x=>{const t=curS.list.find(t=>t.id===x.tid); return t?esc(M[t.m].short):'';};
  const cmp=(k,e,o,fmt,lowWins,sub)=>{const eW=lowWins?e<o:e>o, oW=lowWins?o<e:o>e;
    return `<div class="tile"><div class="k">${k}</div><div class="sc-two"><div class="${eW?'win':''}"><span>ESPN</span><b class="num">${fmt(e)}</b></div><div class="${oW?'win':''}"><span>Us</span><b class="num">${fmt(o)}</b></div></div><div class="sub">${sub}</div></div>`;};
  const rebuilt=per.filter(p=>!p.snap).map(p=>p.w);
  return `<div class="card" id="scorecard"><div class="head" style="margin-bottom:12px"><h3>Projections Scorecard</h3><span class="sub">ESPN vs Us · ${CUR} starters</span></div>
    <div class="sc-tiles">
      ${cmp('Average miss per starter',tot.e/tot.n,tot.o/tot.n,f1,true,'points off, lower is better')}
      ${cmp('Weeks won',weekWins.e,weekWins.o,v=>v,false,'closer on average that week')}
      ${cmp('Winners picked',picks.e,picks.o,v=>v,false,`of ${picks.n} games`)}
      ${boom?`<div class="tile"><div class="k">Week ${last} boom</div><div class="v num gm-up">+${f1(boom.d)}</div><div class="sub">${esc(boom.r[1])} (${who(boom)}) · ${f1(boom.r[4])} vs ${f1(boom.r[5])}</div></div>`:''}
      ${bust?`<div class="tile"><div class="k">Week ${last} bust</div><div class="v num gm-dn">${f1(bust.d)}</div><div class="sub">${esc(bust.r[1])} (${who(bust)}) · ${f1(bust.r[4])} vs ${f1(bust.r[5])}</div></div>`:''}
    </div>
    <div class="mx-lbl">Week by week</div>
    <div class="sc-wks">${per.map(p=>`<div class="sc-wk ${p.mo<p.me?'us':'espn'}" title="Week ${p.w}: ESPN missed by ${f1(p.me)}, we missed by ${f1(p.mo)}"><span>Wk ${p.w}</span><b>${p.mo<p.me?'Us':'ESPN'}</b></div>`).join('')}</div>
    ${rebuilt.length?`<p class="note">Our Week ${rebuilt.length>1?`${rebuilt[0]}–${rebuilt[rebuilt.length-1]}`:rebuilt[0]} numbers were rebuilt after the fact. From Week ${rebuilt[rebuilt.length-1]+1} on, they're locked in before kickoff.</p>`:''}</div>`;
}
function vGame(wk,hid,aid){
  let back=`<a class="chip" href="#now">‹ ${CUR} Season</a>`;
  const g=curS.games.find(x=>x.wk===wk&&((x.ht.id===hid&&x.at.id===aid)||(x.ht.id===aid&&x.at.id===hid)));
  if(!g) return `<div class="card">${back}<p class="note">Game not found.</p></div>`;
  if(g.po)back='<a class="chip" href="#playoffs">‹ Playoff Bracket</a>';
  const Wd=window.WEEKS, T=Wd&&Wd.y===curS.y&&Wd.weeks[wk];
  const A=g.ht, B=g.at, as=g.hs, bs=g.as;
  const preP=(()=>{const h=histProbs().find(x=>x.g===g); if(!h) return ''; const fav=M[h.favM].short, up=!h.favWon; return `<div class="sub mx-basis">Historical Win Model: ${esc(fav)} ${f0(h.p*100)}% favorite${g.tie?'':up?' · <b>upset</b>':' · held up'}</div>`;})();
  const liveUp=window.LIVE&&window.LIVE.wk===wk&&window.LIVE.y===curS.y&&(NOWM||nowModel()).up.some(x=>x.wk===wk&&((x.ht===A&&x.at===B)||(x.ht===B&&x.at===A)));
  const seriesTxt=(()=>{const h=C[A.m]&&C[A.m].h2h[B.m]; if(!h||!h.list) return ''; const L=h.list.filter(x=>x.y<curS.y||(x.y===curS.y&&x.wk<=wk)); const w=L.filter(x=>x.r==='W').length, l=L.filter(x=>x.r==='L').length, t=L.length-w-l;
    const txt=w>l?`${esc(M[A.m].short)} leads the series ${w}-${l}${t?'-'+t:''}`:l>w?`${esc(M[B.m].short)} leads the series ${l}-${w}${t?'-'+t:''}`:`Series tied ${w}-${l}${t?'-'+t:''}`; return `<div class="sub mx-basis">${txt}</div>`;})();
  const recAfter=t=>{let w=0,l=0,tt=0; curS.games.filter(x=>!x.po&&x.wk<=wk&&(x.ht===t||x.at===t)).forEach(x=>{if(x.tie)tt++; else if(x.wt===t)w++; else l++;}); return rec(w,l,tt);};
  const side=(t,s,al)=>`<div class="mx-side ${al}"><div class="mx-seed">${g.wt===t&&!g.tie?'Winner':g.tie?'Tie':'&nbsp;'}</div>${tlogo(t,48)}<div class="mx-tn">${esc(t.n)}</div><div>${mlink(t.m)}</div><div class="sub">${g.po?'':`${recAfter(t)} after Week ${wk}`}</div><div class="mx-p num ${g.wt===t&&!g.tie?'fav':''}">${f2(s)}</div></div>`;
  const hero=`<div class="card mx-hero"><div class="mx-top">${back}<span class="pill p-live">Week ${wk} recap</span></div>
    <div class="mx-grid">${side(A,as,'l')}<div class="mx-mid"><div class="mx-vs">final</div><div class="sub">${g.tie?'Tie':g.tb?`Tied ${f2(as)}–${f2(bs)}. ${esc(M[g.wt.m].short)} won on ESPN's tiebreaker`:`${esc(M[g.wt.m].short)} by ${f2(g.margin)}`}</div>${preP}${seriesTxt}${liveUp?`<div style="margin-top:8px"><a class="chip" href="#matchup-${A.id}-${B.id}">Matchup page ›</a></div>`:''}</div>${side(B,bs,'r')}</div></div>`;
  if(!T||!T[A.id]||!T[B.id]) return hero+`<div class="card"><p class="note" style="margin:0">${Wd?'Player scoring for this game is not available.':'Loading player scoring…'}</p></div>`;
  const ra=T[A.id], rb=T[B.id];
  const sE=x=>sum(x.st.map(r=>r[5]||0)), sO=x=>sum(x.st.map(r=>r[6]));
  const slotName=sl=>(window.LINEUPS&&window.LINEUPS.slots&&window.LINEUPS.slots[sl])||({0:'QB',2:'RB',4:'WR',5:'WR/TE',6:'TE',16:'D/ST',17:'K',23:'FLEX'}[sl]||'');
  const order=[...new Set([...ra.st,...rb.st].map(r=>r[0]))];
  const cell=(r,al)=>r?`<div class="lu-p"><b>${esc(r[1])}</b><div class="sub">${r[2]} · ${r[3]} · ours ${f1(r[6])}</div></div>`:'<div class="lu-p sub">Empty</div>';
  const pts=r=>{if(!r) return '<span class="lu-n">–</span>'; const d=r[5]!=null?r[4]-r[5]:null; return `<span class="num lu-n ${d==null||Math.abs(d)<.05?'':d>0?'pos':'neg'}"><b>${f2(r[4])}</b>${d!=null?`<div class="lb-d">${d>=0?'+':''}${f1(d)}</div>`:''}</span>`;};
  const delta=r=>r?`<span class="num lu-n sub">${r[5]!=null?f1(r[5]):'–'}</span>`:'<span class="lu-n"></span>';
  const rows=[]; order.forEach(sl=>{const xa=ra.st.filter(r=>r[0]===sl), xb=rb.st.filter(r=>r[0]===sl); for(let k=0;k<Math.max(xa.length,xb.length);k++){const a=xa[k], b=xb[k];
    rows.push(`<div class="lu-row"><div class="lu-side">${cell(a)}${delta(a)}${pts(a)}</div><div class="lu-slot">${slotName(sl)}</div><div class="lu-side r">${pts(b)}${delta(b)}${cell(b)}</div></div>`);}});
  const hd=`<div class="lu-row lu-hd"><div class="lu-side"><span class="lu-tn">${esc(A.n)}</span><span class="lu-n">ESPN</span><span class="lu-n">Pts</span></div><div class="lu-slot"></div><div class="lu-side r"><span class="lu-n">Pts</span><span class="lu-n">ESPN</span><span class="lu-tn" style="text-align:right">${esc(B.n)}</span></div></div>`;
  const ft=`<div class="lu-row lu-tot"><div class="lu-side"><span>Total</span><span></span><span class="num lu-n">${f2(as)}</span></div><div class="lu-slot"></div><div class="lu-side r"><span class="num lu-n">${f2(bs)}</span><span></span><span></span></div></div>`;
  const empties={[A.id]:[],[B.id]:[]}; order.forEach(sl=>{const xa=ra.st.filter(r=>r[0]===sl).length, xb=rb.st.filter(r=>r[0]===sl).length; for(let k=xa;k<xb;k++) empties[A.id].push(slotName(sl)); for(let k=xb;k<xa;k++) empties[B.id].push(slotName(sl));});
  const mistakes=[[A,ra],[B,rb]].map(([t,x])=>{const zero=x.st.filter(r=>r[5]===0&&r[4]===0).map(r=>`${esc(r[1])} (${r[2]}, projected 0.0)`), em=empties[t.id];
    if(!zero.length&&!em.length) return ''; const parts=[]; if(zero.length) parts.push(`started ${zero.join(' and ')}`); if(em.length) parts.push(`left ${em.length>1?em.length+' spots':'a '+em[0]+' spot'} empty`);
    return `<li><b>${esc(M[t.m].short)}</b> ${parts.join(' and ')}${g.wt===t&&!g.tie?' and still won':''}.</li>`;}).join('');
  const allP=[...ra.st.map(r=>({r,t:A})),...rb.st.map(r=>({r,t:B}))];
  const mvp=allP.slice().sort((x,y)=>y.r[4]-x.r[4])[0], bust=allP.filter(x=>x.r[5]!=null).sort((x,y)=>(x.r[4]-x.r[5])-(y.r[4]-y.r[5]))[0], boom=allP.filter(x=>x.r[5]!=null).sort((x,y)=>(y.r[4]-y.r[5])-(x.r[4]-x.r[5]))[0];
  const left=(x,s)=>Math.max(0,x.opt-s);
  const loser=g.tie?null:g.lt, lx=loser===A?ra:rb, ws=g.tie?null:Math.max(as,bs);
  const couldWin=loser&&lx.opt>ws;
  const tile=(k,v,sub)=>`<div class="tile"><div class="k">${k}</div><div class="v num">${v}</div><div class="sub">${sub}</div></div>`;
  const wkSc=(weekly[curS.y+'-'+wk]||[]).map(o=>Math.round(o.s*100)), nT=wkSc.length;
  const ord=n=>n+(['th','st','nd','rd'][(n%100-20)%10]||['th','st','nd','rd'][n%100]||'th');
  const rankTxt=s0=>{if(!nT) return ''; const sc=Math.round(s0*100), hi=wkSc.filter(v=>v>sc).length, same=wkSc.filter(v=>v===sc).length; const r=hi+1; return `${same>1?'tied for ':''}${r===1?'highest':r+same-1===nT?'lowest':ord(r)} of ${nT} that week`;};
  let oddsTiles='';
  if(!g.po&&curS===SEASONS[CUR]){oddsHistory(); const H=ODDS_HIST||[], pre=H.find(h=>h.wk===wk-1), aft=H.find(h=>h.wk===wk);
    if(pre&&aft){const pct=p=>p>=1?'In':p<=0?'Out':p>=.995?'>99%':p<.005?'<1%':f0(p*100)+'%';
      oddsTiles=[A,B].map(t=>{const a=pre.p[t.id], b=aft.p[t.id], d=Math.round((b-a)*100), wl=g.wt===t?'win':'loss', lbl=`${esc(M[t.m].short)}'s playoff odds`;
        if(a<=0&&b<=0) return tile(lbl,'Out','already out of the race'); if(a>=1&&b>=1) return tile(lbl,'In','already clinched');
        const sub=b>=1?(wl==='win'?'clinched with this win':'clinched despite the loss'):b<=0?(wl==='win'?'eliminated despite the win':'eliminated with this loss'):d?`${d>0?'up':'down'} ${Math.abs(d)} points with this ${wl}`:'no change';
        return tile(lbl,`${pct(a)} → ${pct(b)}`,sub);}).join('');}}
  const stats=`<div class="card"><div class="head" style="margin-bottom:12px"><h3>Game Story</h3><span class="sub">Week ${wk}</span></div><div class="tiles">
    ${tile('Player of the game',f2(mvp.r[4]),`${esc(mvp.r[1])} (${esc(M[mvp.t.m].short)})`)}
    ${boom?tile('Biggest boom',`+${f1(boom.r[4]-boom.r[5])}`,`${esc(boom.r[1])} (${esc(M[boom.t.m].short)}) vs ESPN`):''}
    ${bust?tile('Biggest bust',f1(bust.r[4]-bust.r[5]),`${esc(bust.r[1])} (${esc(M[bust.t.m].short)}) vs ESPN`):''}
    ${tile('ESPN projected',`${f1(sE(ra))}–${f1(sE(rb))}`,`${esc(M[(sE(ra)>=sE(rb)?A:B).m].short)} favored · ${(sE(ra)>=sE(rb))===(as>=bs)?'got it right':'got it wrong'}`)}
    ${tile('We projected',`${f1(sO(ra))}–${f1(sO(rb))}`,`${esc(M[(sO(ra)>=sO(rb)?A:B).m].short)} favored · ${(sO(ra)>=sO(rb))===(as>=bs)?'got it right':'got it wrong'}`)}
    </div>${nT||oddsTiles?`<div class="mx-lbl" style="margin-top:14px">What it meant</div><div class="tiles">${nT?tile(`${esc(M[A.m].short)}'s score`,f2(as),rankTxt(as))+tile(`${esc(M[B.m].short)}'s score`,f2(bs),rankTxt(bs)):''}${oddsTiles}</div>`:''}${mistakes?`<div class="mx-lbl" style="margin-top:14px">Lineup mistakes</div><ul class="mx-scen">${mistakes}</ul>`:''}</div>`;
  const bench=`<div class="card"><div class="head" style="margin-bottom:12px"><h3>Bench Report</h3><span class="sub">best possible lineup, from the same roster</span></div><div class="tiles">
    ${tile(`${esc(M[A.m].short)} left on the bench`,f2(left(ra,as)),`best possible ${f2(ra.opt)} · bench scored ${f2(ra.bench)}`)}
    ${tile(`${esc(M[B.m].short)} left on the bench`,f2(left(rb,bs)),`best possible ${f2(rb.opt)} · bench scored ${f2(rb.bench)}`)}
    </div>${[[A,ra],[B,rb]].map(([t,x])=>{const sw=(x.sw||[]).filter(w=>w[1]>0&&(!w[2]||w[1]>w[3])); return sw.length?`<p class="note"><b>${esc(M[t.m].short)}'s best lineup:</b> ${sw.slice(0,3).map(w=>`start ${esc(w[0])} (${f2(w[1])})${w[2]?` over ${esc(w[2])} (${f2(w[3])})`:empties[t.id].length?' in the empty spot':''}`).join('; ')}.</p>`:'';}).join('')}${loser?`<p class="note">${couldWin?`<b>${esc(M[loser.m].short)} could have won.</b> The best possible lineup scores ${f2(lx.opt)}, more than ${esc(M[g.wt.m].short)}'s ${f2(ws)}.`:`Even a perfect lineup wouldn't have saved ${esc(M[loser.m].short)}: ${f2(lx.opt)} vs ${f2(ws)}.`}</p>`:''}</div>`;
  const others=curS.games.filter(x=>x.wk===wk&&x!==g&&!x.po);
  return `${hero}${stats}<div class="card"><div class="head" style="margin-bottom:10px"><h3>Box Score</h3><a class="chip" href="#versus-${A.m}-${B.m}">Head-to-head history</a></div><div class="lu">${hd}${rows.join('')}${ft}</div><p class="note">ESPN is ESPN's projection before the game. Points are green when a player beat it and red when he fell short; the small number is the difference. "ours" is our projection.</p></div>${bench}
    ${others.length?`<div class="card"><div class="head" style="margin-bottom:10px"><h3>Other Week ${wk} Games</h3></div><div class="mx-others">${others.map(x=>`<a href="#game-${wk}-${x.ht.id}-${x.at.id}">${esc(M[x.wt.m].short)} ${f2(x.ws)}, ${esc(M[x.lt.m].short)} ${f2(x.ls)}</a>`).join('')}</div></div>`:''}`;
}
// ----- Transactions: draft and trades; player records -----
const histWait=title=>{window.needHist(); return `<div class="card"><h3>${title}</h3><p class="note" style="margin:0">Loading…</p></div>`;};
const pName=id=>{const p=window.HIST.P[id]; return p?p[0]:'Unknown';}, pPos=id=>{const p=window.HIST.P[id]; return p?p[1]:'';};
const tMgr=(y,tid)=>{const t=SEASONS[y]&&SEASONS[y].teams[tid]; return t?t.m:null;};
const txNav=on=>`<div class="subtabs"><a class="chip ${on==='draft'?'on':''}" href="#draft">Draft</a><a class="chip ${on==='trades'?'on':''}" href="#trades">Trades</a><a class="chip ${on==='waivers'?'on':''}" href="#waivers">Waivers</a></div>`;
let TRADE_F='all';
let DRAFTS=null, STARTS=null;
const STARTS_BY=()=>{ if(STARTS) return STARTS; STARTS={}; (window.HIST.R||[]).forEach(r=>{(STARTS[r[0]]=STARTS[r[0]]||{})[r[1]+'-'+r[2]]=r[4];}); return STARTS; };
function draftModel(){
  if(DRAFTS) return DRAFTS; const H=window.HIST; DRAFTS={};
  Object.entries(H.D).forEach(([ys,picks])=>{const y=+ys, S=SEASONS[y]; if(!S) return; const n=S.list.length;
    const rep={QB:1,RB:2.5,WR:2.5,TE:1,K:1,'D/ST':1};
    const byPos={}; picks.forEach(p=>{(byPos[pPos(p[3])]=byPos[pPos(p[3])]||[]).push(p[4]);});
    const repPts={}; Object.entries(byPos).forEach(([pos,v])=>{v.sort((a,b)=>b-a); const k=Math.max(1,Math.round((rep[pos]||1)*n)); repPts[pos]=v[Math.min(v.length-1,k-1)];});
    const rows=picks.map(p=>({y,ov:p[0],rd:p[1],tid:p[2],pid:p[3],pts:p[4],keeper:!!p[5],bid:p[6]||0,pos:pPos(p[3]),m:tMgr(y,p[2])}));
    // BVFFB went to an auction (salary cap) draft in 2024; earlier drafts were snake
    const mode=rows.some(r=>r.bid>0)?'auction':(y>=2024?'noprice':'snake');
    if(mode==='auction'){ rows.slice().sort((a,b)=>b.bid-a.bid||a.ov-b.ov).forEach((r,i)=>{r.costRank=i+1; r.rd=Math.ceil((i+1)/n);}); }
    rows.forEach(r=>{r.par=r.pts-(repPts[r.pos]??0); r.skill=!['K','D/ST'].includes(r.pos);});
    // kickers and defenses are drafted late by habit, so value is ranked among QB/RB/WR/TE only
    const sk=rows.filter(r=>r.skill); sk.slice().sort((a,b)=>mode==='auction'?(b.bid-a.bid||a.ov-b.ov):a.ov-b.ov).forEach((r,i)=>r.pickRank=i+1); sk.slice().sort((a,b)=>b.par-a.par).forEach((r,i)=>r.parRank=i+1);
    rows.forEach(r=>{r.value=r.skill&&mode!=='noprice'?r.pickRank-r.parRank:0; r.scored=r.skill&&mode!=='noprice';});
    // from 2018 on, a pick only counts what he scored in the drafting team's own lineup
    const own=y>=2018?STARTS_BY()[y]||null:null;
    rows.forEach(r=>{r.forTeam=own?(own[r.tid+'-'+r.pid]||0):null;});
    const teams={}; rows.forEach(r=>{const t=teams[r.tid]=teams[r.tid]||{tid:r.tid,m:r.m,par:0,pts:0,spent:0,picks:[]}; if(own) t.par+=r.forTeam; else if(r.skill) t.par+=Math.max(r.par,0); t.pts+=own?r.forTeam:r.pts; t.spent+=r.bid; t.picks.push(r);});
    const tl=Object.values(teams).sort((a,b)=>b.par-a.par); tl.forEach((t,i)=>{t.rank=i+1; const q=tl.length>1?(tl.length-1-i)/(tl.length-1):1; t.grade=q>=.9?'A+':q>=.75?'A':q>=.6?'B+':q>=.45?'B':q>=.3?'C+':q>=.15?'C':'D';});
    // board slots: position within the round, snake order (picks can be traded, so slot != team)
    const nT=rows.filter(r=>r.rd===1).length; const rounds=Math.max(...rows.map(r=>r.rd));
    const rt=rd=>mode!=='snake'?[]:rows.filter(r=>r.rd===rd).sort((a,b)=>a.ov-b.ov).map(r=>r.tid), r1=rt(1), r2=rt(2);
    const snake=mode==='snake'&&new Set(r1).size===r1.length&&r2.join()===r1.slice().reverse().join();
    for(let rd=1;rd<=rounds;rd++){const rr=rows.filter(r=>r.rd===rd).sort((a,b)=>a.ov-b.ov); rr.forEach((r,k)=>{r.slot=snake&&rd%2===0?nT-1-k:k;});}
    const order=snake?r1:null;
    DRAFTS[y]={y,rows,teams:tl,order,snake,nT,rounds,mode,own:!!own,live:!S.complete};});
  return DRAFTS;
}
function vDraft(ys){
  if(!window.HIST) return txNav('draft')+histWait('Draft History');
  const DM=draftModel(), yrs=Object.keys(DM).map(Number).sort((a,b)=>b-a); if(!yrs.length) return txNav('draft')+`<div class="card"><p class="note">No draft data.</p></div>`;
  const doneY=yrs.filter(y=>!DM[y].live);
  const y=ys==='all'?'all':(ys&&DM[+ys]?+ys:(doneY[0]||yrs[0]));
  const sel=`<div class="ctrl"><label for="dr-y">Season</label><select id="dr-y"><option value="all" ${y==='all'?'selected':''}>All-time</option>${yrs.map(v=>`<option value="${v}" ${v===y?'selected':''}>${v}${DM[v].mode!=='snake'?' · auction':''}${DM[v].live?' (so far)':''}</option>`).join('')}</select></div>`;
  const head=`${txNav('draft')}<div class="head"><div><h2>Draft History</h2></div>${sel}</div>`;
  const nm=r=>`${esc(pName(r.pid))} <span class="sub">${r.pos}</span>`;
  const mg=m=>m!=null?mlink(m,M[m].short):'?';
  const tile=(k,v,sub)=>`<div class="tile"><div class="k">${k}</div><div class="v num">${v}</div><div class="sub">${sub}</div></div>`;
  if(y==='all'){
    const all=doneY.flatMap(v=>DM[v].rows);
    const steals=all.filter(r=>r.scored&&r.par>0).sort((a,b)=>b.value-a.value).slice(0,10);
    const busts=all.filter(r=>r.scored&&r.rd<=3).sort((a,b)=>a.value-b.value).slice(0,10);
    const byM={}; doneY.forEach(v=>DM[v].teams.forEach(t=>{if(t.m==null) return; const b=byM[t.m]=byM[t.m]||{m:t.m,n:0,rank:0,As:0,picks:[]}; b.n++; b.rank+=t.rank/DM[v].teams.length; if(t.grade.startsWith('A'))b.As++; b.picks.push(...t.picks);}));
    const bands=[[1,2,'Rounds 1–2'],[3,5,'Rounds 3–5'],[6,9,'Rounds 6–9'],[10,99,'Rounds 10+']];
    const mrows=Object.values(byM).map(b=>({...b,avg:b.rank/b.n,band:bands.map(([lo,hi])=>{const ps=b.picks.filter(r=>r.scored&&r.rd>=lo&&r.rd<=hi); return ps.length?avg(ps.map(r=>r.value)):null;})})).sort((a,b)=>a.avg-b.avg);
    const lst=(arr,f)=>`<div class="rec-list">${arr.map((r,i)=>`<div class="rec-row" style="grid-template-columns:22px 1fr auto"><span class="rk">${i+1}</span><span>${nm(r)}<div class="sub">${mg(r.m)} · <a href="#draft-${r.y}">${r.y}</a> · ${r.bid?`$${r.bid}`:`round ${r.rd}, pick ${r.ov}`} · ${f1(r.pts)} pts</div></span><span class="val">${f(r)}</span></div>`).join('')}</div>`;
    const cell=v=>v==null?'<td class="r sub">–</td>':`<td class="r num ${v>=5?'gm-up':v<=-5?'gm-dn':''}">${v>0?'+':''}${f0(v)}</td>`;
    return `${head}
    <div class="grid2"><div class="card"><div class="head" style="margin-bottom:10px"><h3>Best Picks Ever</h3><span class="sub">drafted much later than they finished</span></div>${lst(steals,r=>`+${r.value}`)}</div>
    <div class="card"><div class="head" style="margin-bottom:10px"><h3>Biggest Busts</h3><span class="sub">rounds 1–3, or a top-36 price in auction years</span></div>${lst(busts,r=>r.value)}</div></div>
    <div class="card"><div class="head" style="margin-bottom:10px"><h3>Best Drafters</h3><span class="sub">${doneY.length} drafts, ${doneY[doneY.length-1]}–${doneY[0]}</span></div>
      <div class="tblwrap"><table><thead><tr><th class="r">#</th><th class="pin">Manager</th><th class="r">Drafts</th><th class="r">A grades</th><th class="r">Avg draft finish</th>${bands.map(b=>`<th class="r">${b[2]}</th>`).join('')}</tr></thead><tbody>
      ${mrows.map((b,i)=>`<tr><td class="r num">${i+1}</td><td class="pin">${mlink(b.m)}</td><td class="r num">${b.n}</td><td class="r num">${b.As}</td><td class="r num">${f0(b.avg*100)}%</td>${b.band.map(cell).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="note">Avg draft finish: where their draft ranked each year, as a share of the league (lower is better). Round columns: average picks gained or lost versus where the player finished. Green is a good round for that manager.</p></div>
    ${draftTrends(DM)}
    ${draftMethod()}`;
  }
  const D=DM[y], S=SEASONS[y];
  const top=D.rows.filter(r=>r.scored&&r.par>0).sort((a,b)=>b.value-a.value)[0], bust=D.rows.filter(r=>r.scored&&r.rd<=3).sort((a,b)=>a.value-b.value)[0], first=D.rows.find(r=>r.ov===1);
  const best=D.teams[0], worst=D.teams[D.teams.length-1];
  const tiles=`<div class="tiles">
    ${top?tile(D.mode==='auction'?'Best bargain':'Steal of the draft',`+${top.value}`,`${esc(pName(top.pid))} (${top.pos}), ${D.mode==='auction'?'$'+top.bid:'pick '+top.ov} · ${mg(top.m)}`):''}
    ${bust?tile('Biggest bust',bust.value,`${esc(pName(bust.pid))} (${bust.pos}), ${D.mode==='auction'?'$'+bust.bid:'pick '+bust.ov} · ${mg(bust.m)}`):''}
    ${D.mode==='auction'?(()=>{const x=D.rows.slice().sort((a,b)=>b.bid-a.bid)[0]; return tile('Priciest player','$'+x.bid,`${esc(pName(x.pid))} (${x.pos}) · ${mg(x.m)} · ${f0(x.pts)} pts`);})():''}
    ${tile('Best draft',best.grade,`${mg(best.m)} · ${esc(S.teams[best.tid].n)}`)}
    ${tile('Worst draft',worst.grade,`${mg(worst.m)} · ${esc(S.teams[worst.tid].n)}`)}
    ${first&&D.mode==='snake'&&first.scored?tile('No. 1 pick',`#${first.parRank}`,`${esc(pName(first.pid))} finished ${ord(first.parRank)} in value · ${mg(first.m)}`):''}</div>`;
  const cls=r=>!r.scored?'':r.value>=24?'db-g2':r.value>=8?'db-g1':r.value<=-24?'db-r2':r.value<=-8?'db-r1':'';
  const cols=Array.from({length:D.nT},(_,i)=>i);
  const rosterBoard=()=>{const ts=D.teams.slice().sort((a,b)=>a.rank-b.rank); const per=ts.map(t=>t.picks.slice().sort((a,b)=>D.mode==='auction'?(b.bid-a.bid||a.ov-b.ov):(b.pts-a.pts))); const n=Math.max(...per.map(p=>p.length));
    return `<div class="db-wrap"><div class="db" style="grid-template-columns:44px repeat(${ts.length},minmax(96px,1fr))"><div></div>${ts.map(t=>`<div class="db-h">${esc(M[t.m]?.short||'?')}${D.mode==='auction'?`<br><span style="font-weight:600">$${t.spent}</span>`:''}</div>`).join('')}
      ${Array.from({length:n},(_,i)=>`<div class="db-rd">${i+1}</div>${per.map(p=>{const r=p[i]; return r?`<div class="db-c ${cls(r)}" title="${esc(pName(r.pid))}${r.bid?' · $'+r.bid:''} · ${f1(r.pts)} pts${r.scored?` · finished ${ord(r.parRank)} in value`:''}"><b>${esc(pName(r.pid))}</b><span>${r.pos}${r.bid?' · $'+r.bid:''} · ${f0(r.pts)}${r.keeper?' · K':''}</span></div>`:'<div class="db-c"></div>';}).join('')}`).join('')}</div></div>`;};
  const mob=(()=>{const ts=D.teams.slice().sort((a,b)=>a.rank-b.rank);
    return `<div class="db-mob"><div class="ctrl" style="margin-bottom:8px"><label for="db-team">Team</label><select id="db-team">${ts.map((t,i)=>`<option value="${t.tid}">${esc(S.teams[t.tid].n)} (${esc(M[t.m]?.short||'')})</option>`).join('')}</select></div>
      ${ts.map((t,i)=>`<div class="rec-list db-ml" data-t="${t.tid}" ${i?'hidden':''}>${t.picks.slice().sort((a,b)=>D.mode==='auction'?(b.bid-a.bid):(a.ov-b.ov)).map(r=>`<div class="rec-row db-${cls(r)||'n'}" style="grid-template-columns:52px 1fr auto"><span class="sub">${D.mode==='auction'?'$'+r.bid:'Rd '+r.rd}</span><span><b>${esc(pName(r.pid))}</b> <span class="sub">${r.pos}${r.keeper?' · keeper':''}</span></span><span class="num">${f0(r.pts)}</span></div>`).join('')}</div>`).join('')}</div>`;})();
  const board=D.mode!=='snake'?rosterBoard():`<div class="db-wrap"><div class="db" style="grid-template-columns:44px repeat(${D.nT},minmax(96px,1fr))"><div></div>${cols.map(si=>`<div class="db-h">${D.snake?esc(M[tMgr(y,D.order[si])]?.short||'?'):'Pick '+(si+1)}</div>`).join('')}
    ${Array.from({length:D.rounds},(_,i)=>i+1).map(rd=>`<div class="db-rd">R${rd}</div>${cols.map(si=>{const tid=D.snake?D.order[si]:null; const r=D.rows.find(x=>x.rd===rd&&x.slot===si); return r?`<div class="db-c ${cls(r)}" title="${esc(pName(r.pid))} · pick ${r.ov} by ${esc(M[r.m]?.short||'?')} · ${f1(r.pts)} pts${r.skill?` · finished ${ord(r.parRank)} in value`:''}"><b>${esc(pName(r.pid))}</b><span>${r.pos} · ${f0(r.pts)}${r.keeper?' · K':''}${!D.snake?` · ${esc(M[r.m]?.short||'?')}`:r.tid!==tid?` · <i>${esc(M[r.m]?.short||'?')}</i>`:''}</span></div>`:'<div class="db-c"></div>';}).join('')}`).join('')}</div></div>`;
  const grades=`<div class="tblwrap"><table><thead><tr><th class="r">#</th><th class="pin">Team</th><th class="r">Grade</th>${D.mode==='auction'?'<th class="r">Spent</th>':''}<th class="r">${D.own?'Started points from picks':'Points from picks'}</th>${D.mode==='noprice'?'<th>Top scorer</th>':'<th>Best pick</th><th>Worst early pick</th>'}</tr></thead><tbody>${D.teams.map(t=>{const b=t.picks.filter(r=>r.scored).sort((a,b)=>b.value-a.value)[0], w=t.picks.filter(r=>r.scored&&r.rd<=4).sort((a,b)=>a.value-b.value)[0];
    return `<tr><td class="r num">${t.rank}</td><td class="pin"><b>${esc(S.teams[t.tid].n)}</b><div class="sub">${mg(t.m)}</div></td><td class="r"><span class="grade g-${t.grade[0]}">${t.grade}</span></td>${D.mode==='auction'?`<td class="r num">$${t.spent}</td>`:''}<td class="r num">${f0(t.pts)}</td>${D.mode==='noprice'?(()=>{const x=t.picks.slice().sort((a,b)=>b.pts-a.pts)[0]; return `<td>${esc(pName(x.pid))} <span class="sub">${x.pos} · ${f0(x.pts)} pts</span></td>`;})():`<td>${b?`${esc(pName(b.pid))} <span class="sub">${D.mode==='auction'?'$'+b.bid:'rd '+b.rd} · +${b.value}</span>`:''}</td><td>${w?`${esc(pName(w.pid))} <span class="sub">${D.mode==='auction'?'$'+w.bid:'rd '+w.rd} · ${w.value}</span>`:''}</td>`}</tr>`;}).join('')}</tbody></table></div>`;
  const modeNote=D.mode==='auction'?`Auction draft. Picks are judged by price: a cheap player who finished near the top is a bargain.`:D.mode==='noprice'?`Auction draft. ESPN didn't keep the ${y} prices, so there are no steals or busts this year, and grades come from what each roster scored.`:'';
  return `${head}${modeNote||D.live?`<p class="note" style="margin:-6px 0 0">${modeNote}${D.live?` The ${y} season is still going, so grades use points scored so far.`:''}</p>`:''}
    <div class="card"><div class="head" style="margin-bottom:12px"><h3>${y} Draft</h3><a class="chip" href="#season-${y}">${y} season</a></div>${tiles}</div>
    <div class="card"><div class="head" style="margin-bottom:12px"><h3>Draft Grades</h3><span class="sub">${D.own?'graded by points the picks scored in their drafter\'s lineup':'graded by what the picks did that season'}</span></div>${grades}</div>
    <div class="card"><div class="head" style="margin-bottom:12px"><h3>${D.mode==='snake'?'Draft Board':'Auction Board'}</h3><span class="sub"><span class="db-key db-g2"></span> ${D.mode==='auction'?'bargain':'steal'} <span class="db-key db-r2"></span> bust · K = keeper${D.mode==='auction'?' · each team\'s buys, most expensive first, teams in grade order':D.mode==='noprice'?' · each team\'s picks, best season first':D.snake?' · a name in italics means a traded pick':' · columns are pick order within each round'}</span></div>${board}${mob}</div>
    ${D.mode==='auction'?auctionCard(D,S):''}
    ${draftMethod()}`;
}
const draftMethod=()=>`<details class="how card"><summary>How picks and drafts are graded</summary><p class="note">Each player's value is his season points above a replacement-level starter at his position (the 12th QB, TE, K and D/ST and about the 30th RB and WR in a 12-team year). Players are ranked by that value, and a pick's score is where he was drafted minus where he finished: a player taken 90th among QBs, RBs, WRs and TEs who finished 10th is +80. From 2024 the league used an auction, so in auction years "taken 90th" means the 90th-highest price, and "rounds" are price tiers of one pick per team. A draft's grade comes from the total value its picks produced, ranked against the rest of the league that year. From 2018 on, it only counts points the picks scored in the drafting team's starting lineup, so a player traded or cut early doesn't help the team that drafted him. Kickers and defenses are left out of pick scores and grades, since everyone takes them late. It measures what happened, not whether the pick was smart in August.</p></details>`;

function auctionCard(D,S){
  const posC={QB:'#c8102e',RB:'#1d2a52',WR:'#b8902a',TE:'#3a7d5c',K:'#8a8fa3','D/ST':'#5b6274'}, P=['QB','RB','WR','TE','K','D/ST'];
  const rows=D.teams.slice().map(t=>{const sp={}; P.forEach(p=>sp[p]=0); t.picks.forEach(r=>sp[r.pos]=(sp[r.pos]||0)+r.bid); const tot=Math.max(1,t.spent); const top3=t.picks.map(r=>r.bid).sort((a,b)=>b-a).slice(0,3); return {t,sp,tot,top3:sum(top3)/tot,fin:S.teams[t.tid].f||S.teams[t.tid].seed};}).sort((a,b)=>b.top3-a.top3);
  const qs=rows.map(r=>r.top3).sort((a,b)=>a-b), q1=qs[Math.floor(qs.length/3)], q2=qs[Math.floor(2*qs.length/3)];
  const style=x=>x>=q2?'Stars and scrubs':x>=q1?'Top-heavy':'Balanced';
  const done=!D.live; const corr=(()=>{const xs=rows.map(r=>r.top3), ys=rows.map(r=>r.fin); if(!done||ys.some(v=>!v)) return ''; const mx=avg(xs), my=avg(ys); const c=sum(xs.map((x,i)=>(x-mx)*(ys[i]-my)))/Math.sqrt(sum(xs.map(x=>(x-mx)**2))*sum(ys.map(v=>(v-my)**2))); return Math.abs(c)<.2?'This year, how concentrated a team spent had little to do with where it finished.':c<0?'This year, teams that spent more on their top three buys tended to finish higher.':'This year, the more balanced builds tended to finish higher.';})();
  return `<div class="card"><div class="head" style="margin-bottom:10px"><h3>Auction Strategy</h3><span class="sub">${P.map(p=>`<span style="color:${posC[p]}">■</span> ${p}`).join(' ')}</span></div>
    <div class="rec-list">${rows.map(r=>`<div class="rec-row" style="grid-template-columns:160px 1fr 150px"><span>${mlink(r.t.m,M[r.t.m]?.short)}<div class="sub">${S.complete?ord(r.fin)+' place':'seed '+S.teams[r.t.tid].seed}</div></span><span class="as-bar">${P.map(p=>r.sp[p]?`<i style="width:${r.sp[p]/r.tot*100}%;background:${posC[p]}" title="${p}: $${r.sp[p]}"></i>`:'').join('')}</span><span class="r"><b>${style(r.top3)}</b><div class="sub">${f0(r.top3*100)}% on top 3 buys</div></span></div>`).join('')}</div>
    <p class="note">Bars show how each team split its budget by position. The labels compare teams within this draft: the most concentrated third is "stars and scrubs," the least is "balanced."${corr?' '+corr:''}</p></div>`;
}
function draftTrends(DM){
  const ys=Object.keys(DM).map(Number).sort((a,b)=>a-b);
  const rows=ys.map(y=>{const D=DM[y]; const key=r=>D.mode==='auction'?r.costRank||r.ov:r.ov; const first=p=>{const x=D.rows.filter(r=>r.pos===p).sort((a,b)=>key(a)-key(b))[0]; return x?key(x):null;};
    const rd1=D.rows.filter(r=>r.rd===1); return {y,mode:D.mode,qb:first('QB'),te:first('TE'),k:first('K'),dst:first('D/ST'),rb1:rd1.filter(r=>r.pos==='RB').length,n:rd1.length,
      topRB:D.mode==='auction'?Math.max(0,...D.rows.filter(r=>r.pos==='RB').map(r=>r.bid)):null,topWR:D.mode==='auction'?Math.max(0,...D.rows.filter(r=>r.pos==='WR').map(r=>r.bid)):null,topQB:D.mode==='auction'?Math.max(0,...D.rows.filter(r=>r.pos==='QB').map(r=>r.bid)):null};});
  const TOPY=Math.ceil(Math.max(...rows.flatMap(r=>[r.qb,r.te,r.k]).filter(v=>v!=null))/40)*40;
  const ch=lineChart({xs:rows.map(r=>r.y),series:[{name:'First QB',color:'var(--accent)',pts:rows.map(r=>[r.y,r.qb])},{name:'First TE',color:'var(--gold)',pts:rows.map(r=>[r.y,r.te])},{name:'First K',color:'var(--muted)',dash:1,pts:rows.map(r=>[r.y,r.k])}],invert:true,yMin:1,yMax:TOPY,yTicks:[1,40,80,120,160,200].filter(v=>v<=TOPY),yFmt:v=>'#'+Math.round(v),h:240});
  const auc=rows.filter(r=>r.mode==='auction');
  return `<div class="card"><div class="head" style="margin-bottom:8px"><h3>Draft Trends</h3><span class="sub">pick number when each position first went (price rank in auction years)</span></div>
    <div class="legend"><span style="--c:var(--accent)">First QB</span><span style="--c:var(--gold)">First TE</span><span style="--c:var(--muted)">First kicker</span></div>${ch}
    <div class="tblwrap" style="margin-top:10px"><table><thead><tr><th>Season</th><th class="r">First QB</th><th class="r">First TE</th><th class="r">First K</th><th class="r">First D/ST</th><th class="r">RBs in round 1</th>${auc.length?'<th class="r">Top RB price</th><th class="r">Top WR price</th><th class="r">Top QB price</th>':''}</tr></thead><tbody>
    ${rows.slice().reverse().map(r=>`<tr><td><a class="mgr" href="#draft-${r.y}">${r.y}</a>${r.mode==='auction'?' <span class="sub">auction</span>':''}</td><td class="r num">${r.qb??'–'}</td><td class="r num">${r.te??'–'}</td><td class="r num">${r.k??'–'}</td><td class="r num">${r.dst??'–'}</td><td class="r num">${r.rb1} of ${r.n}</td>${auc.length?(r.mode==='auction'?`<td class="r num">$${r.topRB}</td><td class="r num">$${r.topWR}</td><td class="r num">$${r.topQB}</td>`:'<td></td><td></td><td></td>'):''}</tr>`).join('')}</tbody></table></div>
    <p class="note">In auction years, round 1 means the 12 most expensive players.</p></div>`;
}

function vWaivers(){
  if(!window.HIST) return txNav('waivers')+histWait('Waivers');
  const H=window.HIST, A0=(H.A||[]).map(a=>({y:a[0],wk:a[1],m:tMgr(a[0],a[2]),pid:a[3],bid:a[4],st:a[5],tot:a[6],n:a[7]})).filter(a=>a.m!=null);
  // a player picked up more than once by the same team in a season counts once (his first add, with the points that followed)
  const A=Object.values(A0.reduce((o,a)=>{const k=a.y+'-'+a.m+'-'+a.pid; const p=o[k]; o[k]=p?{...(a.wk<p.wk?a:p),st:Math.max(a.st,p.st),n:Math.max(a.n,p.n),bid:Math.max(a.bid,p.bid)}:a; return o;},{}));
  const head=`${txNav('waivers')}<div class="head"><div><h2>Waivers &amp; Free Agents</h2></div></div>`;
  if(!A.length) return head+`<div class="card"><p class="note">No pickups on record.</p></div>`;
  const AC=(H.AC||[]).map(a=>({y:a[0],m:tMgr(a[0],a[1]),adds:a[2],spent:a[3]})).filter(a=>a.m!=null);
  const G=Object.values((H.G||[]).map(g=>({y:g[0],wk:g[1],m:tMgr(g[0],g[2]),pid:g[3],to:tMgr(g[0],g[4]),st:g[5],n:g[6]})).filter(g=>g.m!=null&&g.to!=null).reduce((o,g)=>{const k=g.y+'-'+g.m+'-'+g.pid; if(!o[k]||g.wk<o[k].wk) o[k]=g; return o;},{}));
  const yrs=[...new Set(AC.map(a=>a.y))].sort((a,b)=>a-b), last=yrs[yrs.length-1];
  const tile=(k,v,sub)=>`<div class="tile"><div class="k">${k}</div><div class="v num">${v}</div><div class="sub">${sub}</div></div>`;
  const best=A.slice().sort((a,b)=>b.st-a.st), totAdds=sum(AC.map(a=>a.adds));
  const byM={}; AC.forEach(a=>{const r=byM[a.m]=byM[a.m]||{m:a.m,adds:0,spent:0,yrs:new Set(),st:0,best:null}; r.adds+=a.adds; r.spent+=a.spent; r.yrs.add(a.y);});
  A.forEach(a=>{const r=byM[a.m]; if(!r) return; r.st+=a.st; if(!r.best||a.st>r.best.st) r.best=a;});
  const ml=Object.values(byM).sort((a,b)=>b.st-a.st);
  const most=Object.values(byM).sort((a,b)=>b.adds/b.yrs.size-a.adds/a.yrs.size)[0];
  const bigBid=A.slice().sort((a,b)=>b.bid-a.bid)[0];
  const lst=(arr,f,sub)=>`<div class="rec-list">${arr.map((r,i)=>`<div class="rec-row" style="grid-template-columns:22px 1fr auto"><span class="rk">${i+1}</span><span><b>${esc(pName(r.pid))}</b> <span class="sub">${pPos(r.pid)}</span><div class="sub">${sub(r)}</div></span><span class="val">${f(r)}</span></div>`).join('')}</div>`;
  const when=r=>`<a href="#season-${r.y}">${r.y} Wk ${r.wk}</a>`;
  const cur=A.filter(a=>a.y===last).sort((a,b)=>b.st-a.st).slice(0,5);
  const anyBids=A.some(a=>a.bid>0);
  return `${head}
    <div class="card"><div class="tiles">
      ${tile('Pickups since '+yrs[0],totAdds.toLocaleString(),`${f0(totAdds/yrs.length)} a season`)}
      ${tile('Best pickup ever',f0(best[0].st),`${esc(pName(best[0].pid))} · ${esc(M[best[0].m].short)}, ${best[0].y}`)}
      ${most?tile('Most active',esc(M[most.m].short),`${f0(most.adds/most.yrs.size)} adds a season`):''}
      ${anyBids&&bigBid?tile('Biggest bid','$'+bigBid.bid,`${esc(pName(bigBid.pid))} · ${esc(M[bigBid.m].short)}, ${bigBid.y} · ${f0(bigBid.st)} pts`):''}
    </div></div>
    <div class="grid2">
      <div class="card"><div class="head" style="margin-bottom:10px"><h3>Best Pickups Ever</h3><span class="sub">started points after the add</span></div>${lst(best.slice(0,10),r=>f0(r.st),r=>`${mlink(r.m,M[r.m].short)} · ${when(r)}${r.bid?` · $${r.bid}`:''} · ${r.n} starts`)}</div>
      <div class="card"><div class="head" style="margin-bottom:10px"><h3>The Ones That Got Away</h3><span class="sub">dropped, then started for someone else</span></div>${lst(G.sort((a,b)=>b.st-a.st).slice(0,10),r=>f0(r.st),r=>`${mlink(r.m,M[r.m].short)} dropped him ${when(r)} · ${mlink(r.to,M[r.to].short)} got ${r.n} starts`)}</div>
    </div>
    ${cur.length?`<div class="card"><div class="head" style="margin-bottom:10px"><h3>${last} Best Pickups So Far</h3></div><div class="tiles">${cur.map(r=>tile(esc(pName(r.pid)),f0(r.st),`${esc(M[r.m].short)} · Wk ${r.wk}${r.bid?` · $${r.bid}`:''} · ${r.n} starts`)).join('')}</div></div>`:''}
    <div class="card"><div class="head" style="margin-bottom:10px"><h3>Waiver Wire Report Card</h3><span class="sub">${yrs[0]}–${last}</span></div><div class="tblwrap"><table><thead><tr><th class="r">#</th><th class="pin">Manager</th><th class="r">Adds</th><th class="r">Per season</th>${anyBids?'<th class="r">Budget spent</th>':''}<th class="r">Started pts from pickups</th><th>Best pickup</th></tr></thead><tbody>
      ${ml.map((r,i)=>`<tr><td class="r num">${i+1}</td><td class="pin">${mlink(r.m)}</td><td class="r num">${r.adds}</td><td class="r num">${f0(r.adds/r.yrs.size)}</td>${anyBids?`<td class="r num">$${r.spent}</td>`:''}<td class="r num"><b>${f0(r.st)}</b></td><td>${r.best?`${esc(pName(r.best.pid))} <span class="sub">${r.best.y} · ${f0(r.best.st)}</span>`:''}</td></tr>`).join('')}</tbody></table></div>
      <p class="note">Started points count only what a pickup scored in that manager's lineup for the rest of the season. ESPN keeps waiver records from 2018 on.</p></div>`;
}

function franchiseDraft(c){
  if(!window.HIST){ window.needHist(); return `<div class="card"><h3>Draft History</h3><p class="note" style="margin:0">Loading…</p></div>`; }
  const DM=draftModel(), ys=Object.keys(DM).map(Number).sort((a,b)=>b-a);
  const mine=ys.map(y=>({y,D:DM[y],t:DM[y].teams.find(t=>t.m===c.i)})).filter(x=>x.t);
  if(!mine.length) return '';
  const picks=mine.flatMap(x=>x.t.picks), sc=picks.filter(r=>r.scored);
  const best=sc.slice().sort((a,b)=>b.value-a.value)[0], bust=sc.filter(r=>r.rd<=3).sort((a,b)=>a.value-b.value)[0];
  const bands=[[1,2,'Rounds 1–2'],[3,5,'Rounds 3–5'],[6,9,'Rounds 6–9'],[10,99,'Rounds 10+']].map(([lo,hi,l])=>{const ps=sc.filter(r=>r.rd>=lo&&r.rd<=hi); return {l,v:ps.length?avg(ps.map(r=>r.value)):null};}).filter(b=>b.v!=null);
  const bestBand=bands.slice().sort((a,b)=>b.v-a.v)[0];
  const As=mine.filter(x=>!x.D.live&&x.t.grade.startsWith('A')).length;
  const tile=(k,v,sub)=>`<div class="tile"><div class="k">${k}</div><div class="v num">${v}</div><div class="sub">${sub}</div></div>`;
  return `<div class="card"><div class="head" style="margin-bottom:10px"><h3>Draft History</h3><a class="chip" href="#draft-all">All drafts</a></div>
    <div class="tiles">
      ${tile('A grades',As,`in ${mine.filter(x=>!x.D.live).length} drafts`)}
      ${best?tile('Best pick ever',`+${best.value}`,`${esc(pName(best.pid))}, ${best.y} ${best.bid?'$'+best.bid:'rd '+best.rd}`):''}
      ${bust?tile('Biggest bust',bust.value,`${esc(pName(bust.pid))}, ${bust.y} ${bust.bid?'$'+bust.bid:'rd '+bust.rd}`):''}
      ${bestBand?tile('Best range',bestBand.l,`${bestBand.v>0?'+':''}${f0(bestBand.v)} picks per player`):''}
    </div>
    <div class="fd-strip">${mine.map(x=>{const top=x.t.picks.slice().sort((a,b)=>x.D.mode==='auction'?b.bid-a.bid:a.ov-b.ov)[0]; return `<a class="fd-y" href="#draft-${x.y}"><span>${x.y}</span><span class="grade g-${x.t.grade[0]}">${x.t.grade}</span><span class="sub">${esc(pName(top.pid))}${x.D.mode==='auction'?' $'+top.bid:''}</span></a>`;}).join('')}</div>
    <p class="note">Each year shows the draft grade and first pick (or priciest buy).</p></div>`;
}

function homeTx(){
  if(!window.HIST){ window.needHist(); return ''; }
  const H=window.HIST; const tile=(k,v,sub,href)=>`<a class="tile tx-tile" href="${href}"><div class="k">${k}</div><div class="v">${v}</div><div class="sub">${sub}</div></a>`;
  const t=H.T[H.T.length-1]; let trade='';
  if(t){const sides=[...new Set(t[3].flatMap(i=>[i[1],i[2]]))].map(tid=>({m:tMgr(t[0],tid),got:t[3].filter(i=>i[2]===tid)})); trade=tile('Latest trade',sides.map(sd=>esc(M[sd.m]?.short||'?')).join(' ⇄ '),`${t[0]} Wk ${t[1]} · ${sides.map(sd=>sd.got.map(i=>esc(pName(i[0]))).join(', ')).join(' for ')}`,'#trades');}
  const yr=curS.y, ad=(H.A||[]).filter(a=>a[0]===yr).sort((a,b)=>b[5]-a[5])[0];
  const pick=ad?tile(`${yr} best pickup`,esc(pName(ad[3])),`${esc(M[tMgr(ad[0],ad[2])]?.short||'?')} · ${f0(ad[5])} started pts`,'#waivers'):'';
  const DM=draftModel(), D=DM[yr]||DM[Math.max(...Object.keys(DM).map(Number))]; const g=D&&D.teams[0];
  const dr=g?tile(`${D.y} top draft`,`${esc(M[g.m]?.short||'?')} · ${g.grade}`,`${esc(SEASONS[D.y].teams[g.tid].n)}${D.live?' · so far':''}`,'#draft-'+D.y):'';
  return `<div class="card"><div class="head"><h3>Transactions</h3><a class="chip" href="#draft">Draft, trades &amp; waivers</a></div><div class="tiles">${trade}${pick}${dr}</div></div>`;
}
function vTrades(){
  if(!window.HIST) return txNav('trades')+histWait('Trades');
  const H=window.HIST, T=H.T.slice().reverse();
  const head=`${txNav('trades')}<div class="head"><div><h2>Trade Tracker</h2></div></div>`;
  if(!T.length) return head+`<div class="card"><p class="note">No trades on record.</p></div>`;
  const ev=T.map(t=>{const [y,wk,date,items]=t; const teams=[...new Set(items.flatMap(i=>[i[1],i[2]]))];
    const sides=teams.map(tid=>{const got=items.filter(i=>i[2]===tid); return {tid,m:tMgr(y,tid),got,pts:sum(got.map(i=>i[3]))};}).sort((a,b)=>b.pts-a.pts);
    return {y,wk,date,sides,margin:sides.length>1?sides[0].pts-sides[1].pts:0};});
  const rec={}; ev.forEach(e=>e.sides.forEach((sd,i)=>{if(sd.m==null) return; const r=rec[sd.m]=rec[sd.m]||{m:sd.m,n:0,w:0,l:0,net:0,partners:{}}; r.n++; const opp=e.sides.find(o=>o!==sd); if(Math.abs(e.margin)<1){} else if(i===0)r.w++; else r.l++; r.net+=sd.pts-(opp?opp.pts:0); if(opp&&opp.m!=null) r.partners[opp.m]=(r.partners[opp.m]||0)+1;}));
  const rl=Object.values(rec).sort((a,b)=>b.net-a.net);
  const most=Object.values(rec).sort((a,b)=>b.n-a.n)[0], big=ev.slice().sort((a,b)=>b.margin-a.margin)[0];
  const pairs={}; ev.forEach(e=>{if(e.sides.length<2) return; const k=e.sides.map(s=>s.m).sort().join('-'); pairs[k]=(pairs[k]||0)+1;}); const tp=Object.entries(pairs).sort((a,b)=>b[1]-a[1])[0];
  const tile=(k,v,sub)=>`<div class="tile"><div class="k">${k}</div><div class="v num">${v}</div><div class="sub">${sub}</div></div>`;
  const side=(sd,win)=>`<div class="tr-side ${win?'w':''}"><div class="tr-who">${sd.m!=null?mlink(sd.m,M[sd.m].short):'?'} got${win?' <span class="pill p-po">won the trade</span>':''}</div>${sd.got.map(i=>`<div class="tr-p"><span>${esc(pName(i[0]))} <span class="sub">${pPos(i[0])}</span></span><span class="num">${f1(i[3])}<span class="sub"> in ${i[5]} start${i[5]===1?'':'s'}</span></span></div>`).join('')}<div class="tr-tot"><span>Started points after the trade</span><b class="num">${f1(sd.pts)}</b></div></div>`;
  const tm=[...new Set(ev.flatMap(e=>e.sides.map(sd=>sd.m)).filter(m=>m!=null))].sort((a,b)=>M[a].short.localeCompare(M[b].short));
  const shown=TRADE_F==='all'?ev:ev.filter(e=>e.sides.some(sd=>sd.m===+TRADE_F));
  const filt=`<div class="ctrl"><label for="tr-f">Manager</label><select id="tr-f"><option value="all">Everyone</option>${tm.map(m=>`<option value="${m}" ${String(m)===String(TRADE_F)?'selected':''}>${esc(M[m].short)} (${ev.filter(e=>e.sides.some(sd=>sd.m===m)).length})</option>`).join('')}</select></div>`;
  const cards=shown.map(e=>`<div class="card tr"><div class="head" style="margin-bottom:10px"><h3>${e.y} · Week ${e.wk}</h3><span class="sub">${e.date?new Date(e.date+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):''}${e.sides.length>1?` · won by ${f1(e.margin)}`:''}</span></div><div class="tr-grid">${e.sides.map((sd,i)=>side(sd,i===0&&e.margin>=1)).join('')}</div></div>`).join('');
  return `${head}
    <div class="card"><div class="tiles">
      ${tile('Trades since 2018',ev.length,`${H.T[0][0]}–${H.T[H.T.length-1][0]}`)}
      ${tile('Most active',most?esc(M[most.m].short):'–',most?`${most.n} trades`:'')}
      ${tile('Most lopsided',`+${f0(big.margin)}`,`${esc(M[big.sides[0].m]?.short||'?')} over ${esc(M[big.sides[1]?.m]?.short||'?')}, ${big.y}`)}
      ${tp?tile('Favorite trade partners',`${tp[1]} trades`,tp[0].split('-').map(m=>esc(M[+m].short)).join(' & ')):''}
    </div></div>
    <div class="card"><div class="head" style="margin-bottom:10px"><h3>Career Trade Records</h3><span class="sub">who comes out ahead</span></div><div class="tblwrap"><table><thead><tr><th class="r">#</th><th class="pin">Manager</th><th class="r">Trades</th><th class="r">Won</th><th class="r">Lost</th><th class="r">Net started points</th></tr></thead><tbody>
      ${rl.map((r,i)=>`<tr><td class="r num">${i+1}</td><td class="pin">${mlink(r.m)}</td><td class="r num">${r.n}</td><td class="r num">${r.w}</td><td class="r num">${r.l}</td><td class="r num ${r.net>=0?'gm-up':'gm-dn'}">${r.net>=0?'+':''}${f0(r.net)}</td></tr>`).join('')}</tbody></table></div>
      <p class="note">A trade is won by the side whose new players scored more points in their starting lineup for the rest of that season. ESPN only keeps trade records from 2018 on.</p></div>
    <div class="head"><h3>Every Trade</h3>${filt}</div>${cards}`;
}
function vPlayerRecords(nav){
  const head=`<div class="head"><div><h2>Record Book</h2></div></div>${nav}`;
  if(!window.HIST) return head+histWait('Player Records');
  const H=window.HIST; if(!H.W.length) return head+`<div class="card"><p class="note">No player data.</p></div>`;
  const slot=s=>({0:'QB',2:'RB',4:'WR',5:'WR/TE',6:'TE',16:'D/ST',17:'K',23:'FLEX'}[s]||'');
  const okM=m=>m!=null&&(!REC_F.active||C[m].active);
  const W=H.W.map(r=>({y:r[0],wk:r[1],m:tMgr(r[0],r[2]),pid:r[3],pts:r[4],pos:pPos(r[3])})).filter(r=>okM(r.m));
  const N=REC_F.n||10;
  const lst=(arr,f,sub)=>`<div class="rec-list">${arr.map((r,i)=>`<div class="rec-row" style="grid-template-columns:22px 1fr auto"><span class="rk">${i+1}</span><span><b>${esc(pName(r.pid))}</b> <span class="sub">${r.pos}</span><div class="sub">${sub(r)}</div></span><span class="val">${f(r)}</span></div>`).join('')}</div>`;
  const wk=r=>`${mlink(r.m,M[r.m].short)} · <a href="#season-${r.y}">${r.y} Wk ${r.wk}</a>`;
  const top=W.slice().sort((a,b)=>b.pts-a.pts).slice(0,N);
  const byPos=['QB','RB','WR','TE'].map(p=>[p,W.filter(r=>r.pos===p).sort((a,b)=>b.pts-a.pts).slice(0,5)]);
  const Rr=H.R.map(r=>({y:r[0],m:tMgr(r[0],r[1]),pid:r[2],starts:r[3],pts:r[4],pos:pPos(r[2])})).filter(r=>okM(r.m));
  const seasons=Rr.slice().sort((a,b)=>b.pts-a.pts).slice(0,N);
  const career={}; Rr.forEach(r=>{const k=r.m+'-'+r.pid; const c=career[k]=career[k]||{m:r.m,pid:r.pid,pos:r.pos,starts:0,pts:0,yrs:new Set()}; c.starts+=r.starts; c.pts+=r.pts; c.yrs.add(r.y);});
  const loyal=Object.values(career).sort((a,b)=>b.starts-a.starts).slice(0,N);
  const franchise=C.filter(c=>okM(c.i)).map(c=>{const best=Object.values(career).filter(x=>x.m===c.i).sort((a,b)=>b.pts-a.pts)[0]; return best?{...best}:null;}).filter(Boolean).sort((a,b)=>b.pts-a.pts);
  const minY=Math.min(...H.R.map(r=>r[0]));
  return `${head}
    <div class="card ctrl" style="padding:12px 16px"><label class="toggle"><input type="checkbox" id="rf-active" ${REC_F.active?'checked':''}> Active managers only</label><label for="rf-n">Show</label><select id="rf-n"><option value="5" ${N===5?'selected':''}>Top 5</option><option value="10" ${N===10?'selected':''}>Top 10</option></select><span class="sub">Player scoring is on record from ${minY} on. Starters only${minY<2018?'; ESPN is missing a few players from pre-2018 lineups':''}.</span></div>
    <div class="grid2">
      <div class="card"><h3>Best Single Weeks</h3>${lst(top,r=>f2(r.pts),wk)}</div>
      <div class="card"><h3>Best Seasons for One Team</h3>${lst(seasons,r=>f1(r.pts),r=>`${mlink(r.m,M[r.m].short)} · <a href="#season-${r.y}">${r.y}</a> · ${r.starts} starts`)}</div>
    </div>
    <div class="grid2">
      <div class="card"><h3>Most Starts for One Manager</h3>${lst(loyal,r=>`${r.starts}`,r=>`${mlink(r.m,M[r.m].short)} · ${[...r.yrs].sort().join(', ')} · ${f0(r.pts)} pts`)}</div>
      <div class="card"><h3>Most Points for One Manager</h3>${lst(Object.values(career).sort((a,b)=>b.pts-a.pts).slice(0,N),r=>f0(r.pts),r=>`${mlink(r.m,M[r.m].short)} · ${r.starts} starts`)}</div>
    </div>
    <div class="card"><div class="head" style="margin-bottom:10px"><h3>Franchise Players</h3><span class="sub">each manager's top scorer, starts only</span></div><div class="tiles">${franchise.map(r=>`<div class="tile"><div class="k">${esc(M[r.m].short)}</div><div class="v" style="font-size:18px">${esc(pName(r.pid))}</div><div class="sub">${r.pos} · ${f0(r.pts)} pts in ${r.starts} starts</div></div>`).join('')}</div></div>
    <div class="card"><h3>Best Week by Position</h3><div class="grid4p">${byPos.map(([p,a])=>`<div><div class="mx-lbl" style="margin-top:0">${p}</div>${lst(a,r=>f1(r.pts),wk)}</div>`).join('')}</div></div>`;
}

// ----- Schedule luck grid: every team's record with every other team's schedule -----
function schedGrid(S){
  const reg=S.games.filter(g=>!g.po&&!g.multi); if(!reg.length) return '';
  const wks=[...new Set(reg.map(g=>g.wk))].sort((a,b)=>a-b);
  const sc={}, op={}; reg.forEach(g=>{(sc[g.ht.id]=sc[g.ht.id]||{})[g.wk]=g.hs; (sc[g.at.id]=sc[g.at.id]||{})[g.wk]=g.as; (op[g.ht.id]=op[g.ht.id]||{})[g.wk]=g.at.id; (op[g.at.id]=op[g.at.id]||{})[g.wk]=g.ht.id;});
  const teams=S.list.filter(t=>sc[t.id]).sort((a,b)=>(b.w+b.t/2)-(a.w+a.t/2)||b.pf-a.pf);
  const recWith=(i,j)=>{let w=0,l=0,t=0; wks.forEach(wk=>{const o0=op[j.id]&&op[j.id][wk]; if(o0==null||!sc[i.id]||sc[i.id][wk]==null) return; const o=o0===i.id?j.id:o0; const a=sc[i.id][wk], b=sc[o][wk]; if(b==null) return; if(a>b)w++; else if(a<b)l++; else t++;}); return {w,l,t};};
  const M2=teams.map(i=>teams.map(j=>recWith(i,j)));
  const rows=teams.map((i,ri)=>{const act=M2[ri][ri], ws=M2[ri].map(r=>r.w+r.t/2), best=Math.max(...ws), worst=Math.min(...ws), avgW=avg(ws); return {i,act,best,worst,luck:(act.w+act.t/2)-avgW};});
  const shade=(r,act)=>{const d=(r.w+r.t/2)-(act.w+act.t/2); return d>=2?'sg-up2':d>=1?'sg-up1':d<=-2?'sg-dn2':d<=-1?'sg-dn1':'';};
  const luckiest=rows.slice().sort((a,b)=>b.luck-a.luck)[0], unluckiest=rows.slice().sort((a,b)=>a.luck-b.luck)[0];
  return `<div class="card"><div class="head" style="margin-bottom:10px"><h3>Schedule Luck</h3><span class="sub">each team's record with every other team's schedule</span></div>
    <p class="note" style="margin:0 0 10px">Read across: ${esc(M[luckiest.i.m].short)} is ${luckiest.luck>=0?'+':''}${f1(luckiest.luck)} wins better than their average across every schedule; ${esc(M[unluckiest.i.m].short)} is ${f1(unluckiest.luck)}. Green means that schedule would have been better for them, red worse.</p>
    <div class="tblwrap"><table class="sg"><thead><tr><th class="pin">Team ↓ · schedule →</th>${teams.map(j=>`<th class="r">${esc(M[j.m].short)}</th>`).join('')}<th class="r">Best</th><th class="r">Luck</th></tr></thead><tbody>
    ${rows.map((r,ri)=>`<tr><td class="pin"><b>${esc(M[r.i.m].short)}</b> <span class="sub">${rec(r.act.w,r.act.l,r.act.t)}</span></td>${M2[ri].map((c,ci)=>`<td class="r num ${ci===ri?'sg-self':shade(c,r.act)}" title="${esc(M[r.i.m].short)} with ${esc(M[teams[ci].m].short)}'s schedule">${rec(c.w,c.l,c.t)}</td>`).join('')}<td class="r num">${f0(r.best)}</td><td class="r num ${r.luck>=.5?'gm-up':r.luck<=-.5?'gm-dn':''}">${r.luck>=0?'+':''}${f1(r.luck)}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">Bold diagonal is the real record. When a schedule has a team playing itself, it plays the schedule's owner instead. Luck is wins above the average across all schedules.</p></div>`;
}
// ----- Playoff odds through the season (rebuilt week by week with the same model) -----
let ODDS_HIST=null;
function oddsHistory(){
  const S=curS; if(S.complete) return '';
  if(!ODDS_HIST){
    const reg=S.games.filter(g=>!g.po), G=S.reg, po=S.po||6, list=S.list; const lastWk=reg.length?Math.max(...reg.map(g=>g.wk)):0;
    const prevS=SEASONS[S.y-1], prevReg=prevS?prevS.games.filter(g=>!g.po&&!g.multi):[], prevLg=prevReg.length?avg(prevReg.flatMap(g=>[g.hs,g.as])):NaN;
    const prevRatio=m=>{if(!prevReg.length) return 1; const v=prevReg.flatMap(g=>g.h===m?[g.hs]:g.a===m?[g.as]:[]); return v.length?avg(v)/prevLg:1;};
    let seed=777; const rnd=()=>{seed|=0; seed=seed+0x6D2B79F5|0; let t=Math.imul(seed^seed>>>15,1|seed); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296;};
    const norm=()=>{let u=0,v=0; while(!u)u=rnd(); while(!v)v=rnd(); return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
    const out=[];
    for(let cw=Math.min(3,lastWk);cw<=lastWk;cw++){
      const done=reg.filter(g=>g.wk<=cw), rest=[...reg.filter(g=>g.wk>cw),...S.upcoming.filter(g=>g.wk<=G)];
      const sc={}; list.forEach(t=>sc[t.id]=[]); done.forEach(g=>{sc[g.ht.id].push([g.wk,g.hs]); sc[g.at.id].push([g.wk,g.as]);});
      const all=done.flatMap(g=>[g.hs,g.as]), lgM=avg(all), lgSd=sd(all);
      const res=[]; list.forEach(t=>{const a=sc[t.id].map(x=>x[1]); if(a.length){const m=avg(a); a.forEach(v=>res.push(v-m));}}); const wSd=Math.sqrt(sum(res.map(r=>r*r))/Math.max(1,all.length-list.length))||lgSd;
      const md={}; list.forEach(t=>{const a=sc[t.id], n=a.length; let sw=0,sv=0; a.forEach(([w,v])=>{const k=Math.pow(.9,cw-w); sw+=k; sv+=k*v;}); const m=sw?sv/sw:lgM, pm=lgM*(1+.3*(prevRatio(t.m)-1)); const s0=n>1?sd(a.map(x=>x[1])):wSd; const mu=(n*m+10*pm)/(n+10), sig=Math.sqrt((n*s0*s0+4*wSd*wSd)/(n+4)); md[t.id]={mu,sig,se:1.5*sig/Math.sqrt(n+10)};});
      const W0={},P0={}; list.forEach(t=>{W0[t.id]=0;P0[t.id]=0;}); done.forEach(g=>{P0[g.ht.id]+=g.hs; P0[g.at.id]+=g.as; if(!g.tie&&g.wt===g.ht)W0[g.ht.id]++; else if(!g.tie&&g.wt===g.at)W0[g.at.id]++; else {W0[g.ht.id]+=.5;W0[g.at.id]+=.5;}});
      const N=2500, cnt={}, tc={}; list.forEach(t=>{cnt[t.id]=0; tc[t.id]=0;});
      let s2=991+cw; const r2=()=>{s2|=0; s2=s2+0x6D2B79F5|0; let t=Math.imul(s2^s2>>>15,1|s2); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296;};
      const n2=()=>{let u=0,v=0; while(!u)u=r2(); while(!v)v=r2(); return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
      for(let k=0;k<N;k++){const MU={}; list.forEach(t=>MU[t.id]=md[t.id].mu+md[t.id].se*norm()); const W={...W0},P={...P0};
        rest.forEach(g=>{const a=MU[g.ht.id]+md[g.ht.id].sig*norm(), b=MU[g.at.id]+md[g.at.id].sig*norm(); P[g.ht.id]+=a; P[g.at.id]+=b; if(a>b)W[g.ht.id]++; else W[g.at.id]++;});
        const sd6=list.map(t=>t.id).sort((x,y)=>W[y]-W[x]||P[y]-P[x]).slice(0,po); sd6.forEach(id=>cnt[id]++);
        if(po===6){const pl=(a,b)=>(MU[a]+md[a].sig*n2())>(MU[b]+md[b].sig*n2())?a:b;
          const f1=pl(sd6[0],pl(sd6[3],sd6[4])), f2=pl(sd6[1],pl(sd6[2],sd6[5])); tc[pl(f1,f2)]++;}}
      out.push({wk:cw,p:Object.fromEntries(list.map(t=>[t.id,cnt[t.id]/N])),t:Object.fromEntries(list.map(t=>[t.id,tc[t.id]/N]))});}
    ODDS_HIST=out;
  }
  if(!ODDS_HIST.length) return '';
  const NM=nowModel(), cur=Object.fromEntries(S.list.map(t=>[t.id,NM.res[t.id].po/NM.N]));
  const teams=S.list.slice().sort((a,b)=>cur[b.id]-cur[a.id]||a.seed-b.seed);
  const band=p=>p<=0?0:p<.1?1:p<.3?2:p<.5?3:p<.7?4:p<.9?5:6;
  const lbl=p=>p>=.995?'>99':p<=.005?'<1':Math.round(p*100);
  const shade=p=>p>=.5?`background:color-mix(in srgb,var(--good) ${Math.round((p-.5)*2*60)}%,transparent)`:`background:color-mix(in srgb,var(--bad) ${Math.round((.5-p)*2*40)}%,transparent)`;
  const cell=(p,now,st,firstOut)=>{const c=now?' oh-now':'';
    if(now&&st&&st.clinched) return `<td class="r num oh in${c}" title="Clinched a playoff spot">IN</td>`;
    if(st&&st.elim) return firstOut||now?`<td class="r num oh out${c}" title="Eliminated">OUT</td>`:`<td class="r oh gone${c}"></td>`;
    if(p<=0) return `<td class="r num oh${c}" style="${shade(0)}" title="Not eliminated, but missed the playoffs in every simulation">&lt;1</td>`;
    return `<td class="r num oh${c}" style="${shade(p)}">${lbl(p)}</td>`;};
  const first=ODDS_HIST[0], last=ODDS_HIST[ODDS_HIST.length-1];
  // biggest climb: from a team's lowest week to now; biggest fall: from its highest week to now
  const ext=(t,hi)=>ODDS_HIST.reduce((b,h)=>(!b||(hi?h.p[t.id]>b.p:h.p[t.id]<b.p))?{p:h.p[t.id],wk:h.wk}:b,null);
  const up=teams.map(t=>{const lo=ext(t,false); return {t,from:lo,d:cur[t.id]-lo.p};}).filter(x=>x.d>0).sort((a,b)=>b.d-a.d)[0];
  const dn=teams.map(t=>{const hi=ext(t,true); return {t,from:hi,d:hi.p-cur[t.id]};}).filter(x=>x.d>0).sort((a,b)=>b.d-a.d)[0];
  const pctTxt=(p,now)=>now&&regOver?(p>=.5?'in':'out'):p>=.995?'>99%':p<=.005?'<1%':f0(p*100)+'%';
  const chg=t=>{const d=Math.round((cur[t.id]-last.p[t.id])*100); return d>0?`<span class="pos">▲${d}</span>`:d<0?`<span class="neg">▼${-d}</span>`:'<span class="sub">–</span>';};
  const po=S.po||6, regOver=!NM.up.length;
  // once the regular season is over, every team is settled: top seeds are in, the rest are out
  const st=regOver?Object.fromEntries(S.list.map(t=>[t.id,t.seed<=po?{clinched:true}:{elim:true}])):NM.status;
  // per-team elimination flag for past weeks: once a team is out for good, show OUT from that week on
  const outFrom=t=>{if(!(st[t.id]&&st[t.id].elim)) return Infinity; let w=Infinity; for(let i=ODDS_HIST.length-1;i>=0&&ODDS_HIST[i].p[t.id]===0;i--) w=ODDS_HIST[i].wk; return w;};
  const keyCols=[['b1','under 10'],['b2','10–30'],['b3','30–50'],['b4','50–70'],['b5','70–90'],['b6','90+']];
  return `<div class="card" id="sec-hist"><div class="head" style="margin-bottom:10px"><h3>Playoff Odds Through the Season</h3><span class="sub">Each team's chance to make the playoffs, week by week</span></div>
    ${up||dn?`<p class="note" style="margin:0 0 10px">${up?`<b>Biggest climb:</b> ${esc(M[up.t.m].short)}, from ${pctTxt(up.from.p)} after Week ${up.from.wk} ${regOver?`to ${pctTxt(cur[up.t.id],1)}`:`to ${pctTxt(cur[up.t.id])} now`}.`:''} ${dn?`<b>Biggest fall:</b> ${esc(M[dn.t.m].short)}, from ${pctTxt(dn.from.p)} after Week ${dn.from.wk} ${regOver?`to ${pctTxt(cur[dn.t.id],1)}`:`to ${pctTxt(cur[dn.t.id])} now`}.`:''}</p>`:''}
    <div class="oh-key"><span>Unlikely</span><i class="oh-grad"></i><span>Likely</span><span class="oh-k2"><b class="oh-in">IN</b> clinched</span><span class="oh-k2"><b class="oh-outk">OUT</b> eliminated that week</span></div>
    <div class="tblwrap"><table class="oh-grid"><thead><tr><th class="pin">Team · week</th>${ODDS_HIST.map(h=>`<th class="r oh-wk">${h.wk}</th>`).join('')}<th class="r oh-now">${regOver?'Final':'Now'}</th>${regOver?'':`<th class="r">vs Wk ${last.wk}</th>`}</tr></thead><tbody>
    ${teams.map((t,i)=>{const of=outFrom(t); return `<tr><td class="pin"><b>${esc(M[t.m].short)}</b> <span class="sub">${rec(t.w,t.l,t.t)}</span></td>${ODDS_HIST.map(h=>regOver&&h.wk===S.reg&&t.seed<=po?cell(1,true,{clinched:true}).replace(' oh-now',''):cell(h.p[t.id],false,h.wk>=of?{elim:true}:null,h.wk===of)).join('')}${cell(cur[t.id],true,st[t.id])}${regOver?'':`<td class="r num oh-d">${chg(t)}</td>`}</tr>${i===po-1?`<tr class="oh-cut"><td colspan="${ODDS_HIST.length+3}"></td></tr>`:''}`;}).join('')}</tbody></table></div>
    <p class="note">Each column is the playoff chance after that week, rebuilt using only the games played by then.${regOver?'':` "Now" also uses this week's lineups and live scores.`} ${regOver?`The regular season is over, so the final column shows who made it. The dashed line marks the top ${po}.`:`Teams are sorted by their chance now, and the dashed line marks the top ${po}. The last column shows the change since Week ${last.wk}.`}</p></div>`;
}

// ----- What needs to happen: exact playoff and bye scenarios for the last regular-season week -----
function playoffPicture(){
  const S=curS; if(S.complete) return '';
  const NM=nowModel(), {list,po,up,res,N,cond}=NM;
  if(!up.length) return '';
  const wks=[...new Set(up.map(g=>g.wk))]; if(wks.length!==1) return '';   // only once a single week is left
  const G=up, n=G.length, nm=t=>esc(M[t.m].short);
  const base={}; list.forEach(t=>base[t.id]=t.w+t.t/2);
  // every combination of this week's results: who's in, who's out, and who comes down to points
  const outcomes=[];
  for(let mask=0;mask<(1<<n);mask++){
    const W={...base}, win=G.map((g,i)=>(mask>>i)&1?g.at:g.ht); win.forEach(t=>W[t.id]++);
    const st={}, tied={};
    list.forEach(t=>{const w=W[t.id], ahead=list.filter(o=>W[o.id]>w), same=list.filter(o=>o!==t&&W[o.id]===w);
      const slots=(k)=>{if(ahead.length>=k) return 'out'; if(ahead.length+same.length+1<=k) return 'in'; return 'pts';};
      st[t.id]={po:slots(po),bye:slots(2)}; tied[t.id]=same;});
    outcomes.push({win,st,tied});
  }
  const pfNow={}; list.forEach(t=>pfNow[t.id]=t.pf);
  const stand=list.slice().sort((a,b)=>(base[b.id]-base[a.id])||(b.pf-a.pf));
  // finds a plain condition on the other games: one game, two games (and / or), or three games (all)
  const findCond=(subset,others,ok)=>{
    const lits=[]; others.forEach(i=>['ht','at'].forEach(side=>lits.push({i,side,m:subset.map(o=>o.win[i]===G[i][side]),t:G[i][side]})));
    const eq=a=>a.every((v,k)=>v===ok[k]);
    for(const a of lits) if(eq(a.m)) return [[a]];
    for(let x=0;x<lits.length;x++) for(let y=x+1;y<lits.length;y++){const a=lits[x],b=lits[y]; if(a.i===b.i) continue;
      if(eq(a.m.map((v,k)=>v&&b.m[k]))) return [[a,b]]; if(eq(a.m.map((v,k)=>v||b.m[k]))) return [[a],[b]];}
    for(let x=0;x<lits.length;x++) for(let y=x+1;y<lits.length;y++) for(let z=y+1;z<lits.length;z++){const a=lits[x],b=lits[y],c=lits[z]; if(a.i===b.i||a.i===c.i||b.i===c.i) continue;
      if(eq(a.m.map((v,k)=>v&&b.m[k]&&c.m[k]))) return [[a,b,c]]; if(eq(a.m.map((v,k)=>v||b.m[k]||c.m[k]))) return [[a],[b],[c]];}
    return null;
  };
  const loser=lit=>G[lit.i][lit.side==='ht'?'at':'ht'];
  const list3=a=>a.length===1?a[0]:a.length===2?`${a[0]} and ${a[1]}`:`${a.slice(0,-1).join(', ')} and ${a[a.length-1]}`;
  const listOr=a=>a.length===1?a[0]:a.length===2?`${a[0]} or ${a[1]}`:`${a.slice(0,-1).join(', ')} or ${a[a.length-1]}`;
  // turn a condition into plain words about the rivals: "Matt or Jack C. loses", "Matt and Jack C. both lose"
  // live check marks: ✓ if that result is happening right now (or final), ✗ if not
  const LVm=NM.LIVEW===wks[0]?NM.live:null;
  const mark=(t,o,want)=>{if(!LVm||!LVm[t.id]||!LVm[o.id]) return ''; const a=LVm[t.id], b=LVm[o.id], fin=a.final&&b.final;
    const ok=want==='lose'?a.pts<b.pts:a.pts>b.pts; return `<span class="lk ${ok?'ok':'no'}${fin?' fin':''}" title="${fin?'Final':'Right now'}: ${esc(M[t.m].short)} ${f1(a.pts)}–${f1(b.pts)}">${ok?'✓':'✗'}</span>`;};
  const nmL=l=>nm(loser(l))+mark(loser(l),l.t,'lose'), nmW=l=>nm(l.t)+mark(l.t,loser(l),'win');
  const needTxt=c=>{ if(c.length===1){const ls=c[0].map(nmL); return ls.length===1?`${ls[0]} loses`:`${list3(ls)} all lose`;}
    const ls=c.map(x=>nmL(x[0])); return `${listOr(ls)} loses`; };
  const winTxt=c=>{ if(c.length===1){const ws=c[0].map(nmW); return ws.length===1?`${ws[0]} wins`:`${list3(ws)} all win`;}
    const ws=c.map(x=>nmW(x[0])); return `${listOr(ws)} wins`; };
  const describe=(subset,gi,want)=>{
    const others=G.map((_,i)=>i).filter(i=>i!==gi), ok=subset.map(want);
    if(ok.every(Boolean)) return {all:true}; if(!ok.some(Boolean)) return {none:true};
    const c=findCond(subset,others,ok); if(c) return {txt:`if ${needTxt(c)}`};
    const nc=findCond(subset,others,ok.map(v=>!v)); if(nc) return {txt:`unless ${winTxt(nc)}`};
    return {txt:`with some help (${ok.filter(Boolean).length} of ${ok.length} ways)`};
  };
  const rows=stand.map(t=>{
    const gi=G.findIndex(g=>g.ht===t||g.at===t), opp=gi<0?null:(G[gi].ht===t?G[gi].at:G[gi].ht);
    const r=res[t.id], c=cond[t.id];
    const all=outcomes.map(o=>o.st[t.id].po), allB=outcomes.map(o=>o.st[t.id].bye);
    if(all.every(v=>v==='in')) return {t,badge:allB.every(v=>v==='in')?['Clinched a bye','p-champ']:['Clinched a spot','p-po']};
    if(all.every(v=>v==='out')) return {t,badge:['Eliminated','p-miss']};
    const tb=new Set(); outcomes.forEach(o=>{if(o.st[t.id].po==='pts') o.tied[t.id].forEach(x=>tb.add(x));});
    const tbAhead=[...tb].filter(o=>t.pf>o.pf), tbBehind=[...tb].filter(o=>t.pf<=o.pf);
    const res2=won=>{const sub=outcomes.filter(o=>(o.win[gi]===t)===won);
      const d=describe(sub,gi,o=>o.st[t.id].po==='in'), canPts=sub.some(o=>o.st[t.id].po==='pts');
      const p=won?(c.w?c.wpo/c.w:0):(c.l?c.lpo/c.l:0);
      let cls, tag, txt;
      let note='';
      if(d.all){cls='ok'; tag='In'; txt='Clinches a playoff spot'; return {cls,tag,txt,sub:note,p:1};}
      else if(d.none&&!canPts){cls='no'; tag='Out'; txt='Eliminated'; return {cls,tag,txt,sub:note,p:0};}
      else if(d.none){cls='mid'; tag='Points'; txt='Can only get in on the points tiebreaker';}
      else if(p>=.995&&canPts){cls='safe'; tag='Safe'; txt=`In ${d.txt}`;}
      else {cls='mid'; tag='Needs help'; txt=`In ${d.txt}`; note=canPts?'If not, it goes to the points tiebreaker':'';}
      return {cls,tag,txt,sub:note,p};};
    let bye='';
    if(gi>=0&&!allB.every(v=>v==='out')){const sub=outcomes.filter(o=>o.win[gi]===t), d=describe(sub,gi,o=>o.st[t.id].bye==='in');
      bye=d.all?'Gets a bye with a win':d.none?'':`Gets a bye with a win ${d.txt}`;}
    return {t,opp,win:res2(true),loss:res2(false),bye,p:r.po/N,tbAhead,tbBehind};
  });
  const alive=rows.filter(r=>!r.badge).sort((a,b)=>b.p-a.p), settled=rows.filter(r=>r.badge);
  const pr=(p,sure)=>sure?f0(p*100)+'%':p>=.995?'>99%':p<=.005?'<1%':f0(p*100)+'%';
  const line=(lab,x)=>`<div class="wn-pan ${x.cls}"><div class="wn-ph"><span class="wn-lab">${lab}</span><span class="wn-tag ${x.cls}">${x.tag}</span><span class="wn-p num">${pr(x.p,x.cls==='ok'||x.cls==='no')}</span></div><div class="wn-txt">${x.txt}</div>${x.sub?`<div class="wn-sub">${x.sub}</div>`:''}</div>`;
  const tbTxt=r=>{const a=r.tbAhead.map(o=>nm(o)), b=r.tbBehind.map(o=>nm(o)); if(!a.length&&!b.length) return '';
    return `<div class="wn-tb"><span class="wn-tbh">Points tiebreaker so far</span>${a.length?`<div class="wn-tbr"><b>Ahead of</b><span>${a.map(x=>`<span class="wn-ch a">${x}</span>`).join('')}</span></div>`:''}${b.length?`<div class="wn-tbr"><b>Behind</b><span>${b.map(x=>`<span class="wn-ch b">${x}</span>`).join('')}</span></div>`:''}</div>`;};
  const liveTxt=r=>{const L=NM.LIVEW===wks[0]&&NM.live; if(!L||!r.opp||!L[r.t.id]||!L[r.opp.id]) return ''; const a=L[r.t.id], b=L[r.opp.id];
    return `<span class="wn-live">${a.final?'Final':'Live'} ${f1(a.pts)}–${f1(b.pts)}</span>`;};
  return `<div class="card" id="sec-wnth"><div class="head" style="margin-bottom:10px"><h3>What Needs to Happen</h3><span class="sub">Week ${wks[0]} is the last week of the regular season</span></div>
    <div class="wn-set">${settled.map(r=>`<span class="wn-chip"><span class="pill ${r.badge[1]}">${r.badge[0]}</span> ${mlink(r.t.m,M[r.t.m].short)}</span>`).join('')}</div>
    <div class="mu-grid">${alive.map(r=>`<div class="wn-card">
      <div class="wn-head"><span class="tl-row">${tlogo(r.t,30)}<span><b>${esc(r.t.n)}</b> <span class="wn-rec num">${rec(r.t.w,r.t.l,r.t.t)}</span><div class="sub">${mlink(r.t.m)}</div></span></span><div class="wn-big num ${r.p>=.5?'fav':''}">${pr(r.p,false)}<span>playoff chance</span></div></div>
      <div class="wn-meta"><span class="wn-vs" title="vs ${esc(r.opp.n)}">vs ${esc(r.opp.n)}</span>${liveTxt(r)}<span class="wn-wc">${f0(NM.winP(r.t,r.opp,wks[0])*100)}% to win</span></div>
      ${line('If they win',r.win)}${line('If they lose',r.loss)}
      ${r.bye?`<div class="wn-bye">★ ${r.bye}</div>`:''}
      ${tbTxt(r)}</div>`).join('')}</div>
    <p class="note">Top ${po} make the playoffs and the top 2 get a bye. Teams with the same record are separated by total points for the season. The percentages come from the playoff simulations, which also play out the points.${LVm?' During games, ✓ means that result is happening right now and ✗ means it isn\'t; they lock in when the game ends.':''}</p></div>`;
}

// ----- Projected final standings: this week's projected finals (live when games are on) added to the season so far
function projStandings(){
  const S=curS; if(S.complete) return '';
  const NM=nowModel(), {list,po,up,res,N,tm,winP}=NM;
  if(!up.length){ // regular season is over: final seeds
    if(!S.games.some(g=>!g.po)) return '';
    const fin=list.slice().sort((a,b)=>((b.w+b.t/2)-(a.w+a.t/2))||(b.pf-a.pf));
    const tm2=t=>`<span class="tl-row">${tlogo(t,24)}<span><b>${esc(t.n)}</b><div class="sub">${mlink(t.m)}</div></span></span>`;
    const rowsF=fin.map((t,k)=>`<tr><td class="r num"><b>${k+1}</b></td><td class="pin">${tm2(t)}</td><td class="r num">${rec(t.w,t.l,t.t)}</td><td class="r num">${f2(t.pf)}</td><td class="r">${k<2?'<span class="pill p-champ">Bye</span>':k<po?'<span class="pill p-po">Playoffs</span>':'<span class="sub">Out</span>'}</td></tr>${k===1?'<tr class="ps-cut bye"><td colspan="5"><span>Bye line</span></td></tr>':''}${k===po-1?'<tr class="ps-cut po"><td colspan="5"><span>Playoff line</span></td></tr>':''}`).join('');
    return `<div class="card" id="sec-proj"><div class="head" style="margin-bottom:10px"><h3>Final Seeds</h3><span class="sub">Regular season complete</span></div><div class="tblwrap"><table class="ps fs"><thead><tr><th class="r">Seed</th><th class="pin">Team</th><th class="r">W-L</th><th class="r">PF</th><th class="r"></th></tr></thead><tbody>${rowsF}</tbody></table></div></div>`;
  }
  const wks=[...new Set(up.map(g=>g.wk))]; if(wks.length!==1) return '';
  const wk=wks[0], isLive=NM.LIVEW===wk;
  const cur=list.slice().sort((a,b)=>((b.w+b.t/2)-(a.w+a.t/2))||(b.pf-a.pf));
  const rows=list.map(t=>{const g=up.find(x=>x.ht===t||x.at===t), o=g?(g.ht===t?g.at:g.ht):null;
    const me=g?tm(t,wk):null, op=g?tm(o,wk):null, wp=g?winP(t,o,wk):0, won=g?me.mu>op.mu:false;
    const L=isLive&&NM.live[t.id], LO=isLive&&o&&NM.live[o.id];
    return {t,o,me,op,wp,won,L,LO,w:t.w+(won?1:0),l:t.l+(g&&!won?1:0),pf:t.pf+(me?me.mu:0),now:cur.indexOf(t)+1};});
  rows.sort((a,b)=>(b.w-a.w)||(b.pf-a.pf));
  const pr=p=>p>=.995?'>99%':p<=.005?'<1%':f0(p*100)+'%';
  // mathematically out: at least k teams already have more wins than this team can reach
  const maxW=t=>t.w+t.t/2+(up.some(g=>g.ht===t||g.at===t)?1:0), outOf=(t,k)=>list.filter(o=>o!==t&&o.w+o.t/2>maxW(t)).length>=k;
  const E='<span class="ps-e" title="Eliminated">E</span>';
  const team=t=>`<span class="tl-row">${tlogo(t,24)}<span><b>${esc(t.n)}</b><div class="sub">${mlink(t.m)}</div></span></span>`;
  const line=(cls,lab)=>`<tr class="ps-cut ${cls}"><td colspan="8"><span>${lab}</span></td></tr>`;
  const body=rows.map((r,k)=>{const mv=r.now-(k+1);
    const wkTxt=r.o?`<span class="ps-res ${r.won?'w':'l'}">${r.won?'W':'L'}</span> <span class="num">${f1(r.me.mu)}–${f1(r.op.mu)}</span><div class="sub">${r.L&&!r.L.final?`now ${f1(r.L.pts)}–${f1(r.LO.pts)} · `:''}${f0(r.wp*100)}% to win</div>`:'<span class="sub">Bye</span>';
    return `<tr><td class="r num"><b>${k+1}</b></td><td class="r num">${mv>0?`<span class="pos">▲${mv}</span>`:mv<0?`<span class="neg">▼${-mv}</span>`:'<span class="sub">–</span>'}</td><td class="pin">${team(r.t)}</td><td>${wkTxt}</td><td class="r num">${r.w}-${r.l}${r.t.t?'-'+r.t.t:''}</td><td class="r num">${f1(r.pf)}</td><td class="r num"><b>${outOf(r.t,po)?E:pr(res[r.t.id].po/N)}</b></td><td class="r num">${outOf(r.t,2)?E:pr(res[r.t.id].bye/N)}</td></tr>${k===1?line('bye','Bye line'):''}${k===po-1?line('po','Playoff line'):''}`;}).join('');
  const sd=rows.map(r=>r.t), pc2=p=>p>=.995?'>99%':p<=.005?'<1%':f0(p*100)+'%';
  const bt=(k)=>{const t=sd[k]; return `<div class="bk2-t"><span class="bk2-s">${k+1}</span>${tlogo(t,20)}<span class="bk2-n">${esc(M[t.m].short)}</span><span class="bk2-p num" title="Title chance">${pc2(res[t.id].title/N)}</span></div>`;};
  const bye=k=>`<div class="bk2-t bye"><span class="bk2-s"></span><span class="bk2-n sub">Winner of ${k}</span></div>`;
  const bracket=po===6&&sd.length>=6?`<div class="bk2"><div class="bk2-col"><div class="bk2-h">Quarterfinals</div><div class="bk2-g">${bt(3)}${bt(4)}</div><div class="bk2-g">${bt(2)}${bt(5)}</div></div>
    <div class="bk2-col"><div class="bk2-h">Semifinals</div><div class="bk2-g">${bt(0)}${bye('4 vs 5')}</div><div class="bk2-g">${bt(1)}${bye('3 vs 6')}</div></div>
    <div class="bk2-col"><div class="bk2-h">Championship</div><div class="bk2-g">${bye('semifinal 1')}${bye('semifinal 2')}</div></div></div>`:'';
  return `<div class="card" id="sec-proj"><div class="head" style="margin-bottom:10px"><h3>Projected Final Standings</h3><span class="sub">${isLive?'From live scores and ESPN\'s projected finals':'From this week\'s projections'}</span></div>
    <div class="tblwrap"><table class="ps"><thead><tr><th class="r">#</th><th class="r">Move</th><th class="pin">Team</th><th>Week ${wk} projected</th><th class="r">Final W-L</th><th class="r">Final PF</th><th class="r">Playoffs</th><th class="r">Bye</th></tr></thead><tbody>${body}</tbody></table></div>
    <p class="note">Each game goes to the team projected to finish ahead, and projected points are added to season totals for the tiebreaker. Move compares to the current standings. E means mathematically eliminated. Playoff and bye chances come from the simulations, which allow for upsets${isLive?' and update with every live refresh':''}.</p>
    ${bracket?`<h3 style="margin:18px 0 10px">Projected Bracket</h3>${bracket}<p class="note">Seeds from the projected standings above. The percentage next to each team is its chance to win the title.</p>`:''}</div>`;
}

// ----- Live box score on a matchup page: each starter's points so far while the games are on
function liveBox(A,B,wk){
  const LV=window.LIVE; if(!LV||LV.y!==curS.y||LV.wk!==wk) return '';
  const g=LV.games.find(x=>(x.h.id===A.id&&x.a.id===B.id)||(x.h.id===B.id&&x.a.id===A.id)); if(!g) return '';
  const sa=g.h.id===A.id?g.h:g.a, sb=g.h.id===A.id?g.a:g.h; if(!sa.pl||!sb.pl) return '';
  const ORDER=[0,2,3,4,5,6,7,23,16,17], SL=(window.LINEUPS&&LINEUPS.slots)||{};
  const slots=[...new Set([...sa.pl,...sb.pl].map(p=>p.s))].sort((x,y)=>(ORDER.indexOf(x)+99*(ORDER.indexOf(x)<0))-(ORDER.indexOf(y)+99*(ORDER.indexOf(y)<0)));
  const kick=k=>new Date(k).toLocaleString('en-US',{weekday:'short',hour:'numeric',minute:'2-digit'});
  const stTag=p=>p.st===1?'<span class="lb-st live">Playing</span>':p.st===0?`<span class="lb-st pre">${p.k?'Plays '+kick(p.k):'Yet to play'}</span>`:'<span class="lb-st done">Done</span>';
  const cell=p=>p?`<span class="lu-p"><b>${esc(p.n)}</b> <span class="sub">${p.pos}</span><div>${stTag(p)}</div></span>`:'<span class="lu-p sub">Empty</span>';
  const pts=p=>{if(!p) return '<span class="lu-n">–</span>'; const d=p.pts-p.proj, cls=p.st===2?(d>=0?'pos':'neg'):p.st===0?'sub':'';
    return `<span class="num lu-n ${cls}"><b>${f2(p.pts)}</b>${p.st===2?`<div class="lb-d">${d>=0?'+':''}${f1(d)}</div>`:''}</span>`;};
  const pj=p=>p?`<span class="num lu-n sub">${f1(p.proj)}</span>`:'<span class="lu-n"></span>';
  const rows=[]; slots.forEach(sl=>{const xa=sa.pl.filter(p=>p.s===sl), xb=sb.pl.filter(p=>p.s===sl); for(let k=0;k<Math.max(xa.length,xb.length);k++){const a=xa[k], b=xb[k];
    rows.push(`<div class="lu-row"><div class="lu-side">${cell(a)}${pj(a)}${pts(a)}</div><div class="lu-slot">${SL[sl]||''}</div><div class="lu-side r">${pts(b)}${pj(b)}${cell(b)}</div></div>`);}});
  const hd=`<div class="lu-row lu-hd"><div class="lu-side"><span class="lu-tn">${esc(A.n)}</span><span class="lu-n">Proj</span><span class="lu-n">Pts</span></div><div class="lu-slot"></div><div class="lu-side r"><span class="lu-n">Pts</span><span class="lu-n">Proj</span><span class="lu-tn" style="text-align:right">${esc(B.n)}</span></div></div>`;
  const ft=`<div class="lu-row lu-tot"><div class="lu-side"><span>Total</span><span class="num lu-n sub">${f1(sa.proj)}</span><span class="num lu-n">${f2(sa.pts)}</span></div><div class="lu-slot"></div><div class="lu-side r"><span class="num lu-n">${f2(sb.pts)}</span><span class="num lu-n sub">${f1(sb.proj)}</span><span></span></div></div>`;
  const when=new Date(LV.U).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'});
  return `<div class="card"><div class="head" style="margin-bottom:10px"><h3>${g.final?'Final':'Live'} Box Score</h3><span class="sub">${g.final?'':`<span class="pill p-live">Live</span> `}updated ${when}</span></div><div class="lu">${hd}${rows.join('')}${ft}</div><p class="note">Pts is each starter's score so far, in green when a finished player beat his projection and red when he fell short (the small number is the difference). Proj is ESPN's projection for the full game. Total Proj is ESPN's projected final.</p></div>`;
}

// what the trailing team needs, from the live box score
function liveNeed(A,B,wk){
  const LV=window.LIVE; if(!LV||LV.y!==curS.y||LV.wk!==wk) return '';
  const g=LV.games.find(x=>(x.h.id===A.id&&x.a.id===B.id)||(x.h.id===B.id&&x.a.id===A.id)); if(!g||g.final) return '';
  const S={[g.h.id]:g.h,[g.a.id]:g.a}, a=S[A.id], b=S[B.id]; if(!a.pl||!b.pl) return '';
  const left=x=>x.pl.filter(p=>p.st!==2), rest=x=>left(x).reduce((m,p)=>m+Math.max(0,p.st===0?p.proj:p.proj-p.pts),0);
  const [T,TS,O,OS]=a.pts<b.pts?[A,a,B,b]:[B,b,A,a]; if(TS.pts===OS.pts) return '';
  const tl=left(TS), ol=left(OS), oFin=OS.pts+rest(OS), need=oFin-TS.pts;
  if(!tl.length) return `<div class="mx-need">${esc(M[T.m].short)} is out of players${ol.length?`. ${esc(M[O.m].short)} leads by ${f2(OS.pts-TS.pts)}`:''}.</div>`;
  const names=tl.slice().sort((x,y)=>y.proj-x.proj).slice(0,3).map(p=>`${esc(p.n)}, proj ${f1(p.st===0?p.proj:Math.max(0,p.proj-p.pts))}`).join('; ');
  const exp=rest(TS);
  return `<div class="mx-need"><b>${esc(M[T.m].short)} needs ${f1(need)} more</b> from ${tl.length} player${tl.length>1?'s':''} left (${names}${tl.length>3?'; …':''})${ol.length?` to pass ${esc(M[O.m].short)}'s projected finish`:` to pass ${esc(M[O.m].short)}`}. ${exp>=need?'On pace to do it.':`Projected for ${f1(exp)}.`}</div>`;
}

// ----- Matchup preview page -----
// Matchup Center: the existing forecast remains authoritative; archived scores are descriptive only.
const mcMedian=a=>{const x=a.slice().sort((a,b)=>a-b),i=Math.floor(x.length/2);return x.length?x.length%2?x[i]:(x[i-1]+x[i])/2:0};
const MC_TABS=['Overview','Lineups','Analytics','History','Recap'];
let mcTab='Overview',mcKey='',mcFilter='all',mcWasFinal=false;
const mcFmt=n=>Number.isFinite(n)?f1(n):'–';
const mcTile=(k,v,sub='')=>'<div class="tile"><div class="k">'+k+'</div><div class="v num">'+v+'</div>'+(sub?'<div class="sub">'+sub+'</div>':'')+'</div>';
const mcCard=(h,body,note='')=>'<section class="card mc-card"><div class="head"><h3>'+h+'</h3>'+(note?'<span class="sub">'+note+'</span>':'')+'</div>'+body+'</section>';
const mcRound=(wk,po)=>po?(['Quarterfinals','Semifinals','Championship'][wk-curS.reg-1]||'Playoffs'):'Regular Season';
function mcFeed(A,B,wk){
 const find=d=>d&&d.y===CUR&&d.wk===wk&&d.games?.find(g=>[g.h.id,g.a.id].includes(A.id)&&[g.h.id,g.a.id].includes(B.id));
 const fresh=find(window.LIVE), archived=validFeed(window.ARCH)?find(window.ARCH):null, g=fresh||archived, d=fresh?window.LIVE:window.ARCH;
 return g?{a:g.h.id===A.id?g.h:g.a,b:g.h.id===B.id?g.h:g.a,final:!!g.final,fresh:!!fresh,stamp:d.U}:null;
}
function mcPlayers(t,wk,feed){
 const L=window.LINEUPS, saved=L&&L.y===CUR&&L.wk===wk?L.teams[t.id]||[]:[];
 if(feed?.pl?.length)return feed.pl.map(p=>({...saved.find(r=>r.n===p.n),...p,base:p.proj,remaining:p.st===2?0:Math.max(0,p.proj-p.pts)}));
 return saved.map(p=>({...p,st:0,pts:0,proj:p.espn??p.ours,base:p.espn??p.ours,remaining:Math.max(0,p.espn??p.ours)}));
}
let mcPlayerIds=null;
function mcPlayerImage(p){
 if(!p)return '';
 if(!mcPlayerIds){mcPlayerIds=new Map();const dup=new Set();Object.entries(window.HIST?.P||{}).forEach(([id,x])=>{const key=x[0]+'|'+x[1];if(mcPlayerIds.has(key))dup.add(key);else mcPlayerIds.set(key,id)});dup.forEach(k=>mcPlayerIds.delete(k));}
 const id=mcPlayerIds.get(p.n+'|'+p.pos);
 const img=id&&p.pos!=='D/ST'?'https://a.espncdn.com/i/headshots/nfl/players/full/'+id+'.png':p.pro?'https://a.espncdn.com/i/teamlogos/nfl/500/'+encodeURIComponent(p.pro.toLowerCase())+'.png':'';
 return img?'<img class="mc-face" src="'+esc(img)+'" alt="" loading="lazy" onerror="this.hidden=true">':'';
}
function mcScoreboard(A,B,wk,isPO,NM,feed,pa,pb){
 const pa0=preModel().winP(A,B,wk), pre=preModel(), game=feed, a=game?.a,b=game?.b;
 const live=game?.fresh, started=game&&[a,b].some(t=>t.pts!==0||t.pl?.some(p=>p.st>0)), label=game?(game.final?(a.pts===b.pts?'Awaiting Tiebreaker':'Final'):!started?'Upcoming':live?'Live Scores':'Last Verified Scores'):'Upcoming';
 const side=(t,p,p0,r)=>{const pr=NM.tm(t,wk).mu, count=r?.pl?{left:r.pl.filter(x=>x.st!==2).length,playing:r.pl.filter(x=>x.st===1).length,done:r.pl.filter(x=>x.st===2).length}:null;
 return '<div class="mc-team">'+tlogo(t,64)+'<div class="mx-seed">#'+t.seed+' Seed · '+rec(t.w,t.l,t.t)+'</div><div class="mc-name">'+esc(t.n)+'</div><div>'+mlink(t.m)+'</div><div class="mc-score num">'+(r?f2(r.pts):'–')+'</div><div class="mc-projection">'+(r&&game?.final?'Final Score':f2(pr)+' Projected Final')+'</div>'+(count?'<div class="mc-count"><b>'+count.left+'</b> Remaining · '+count.playing+' Playing · '+count.done+' Finished</div>':'<div class="mc-count">Kickoff Pending</div>')+'<b class="mc-prob num">'+f0(p*100)+'%</b><span class="sub">Pregame '+f0(p0*100)+'%'+(live?' · '+(p-p0>=0?'+':'')+f1((p-p0)*100)+' pp':'')+'</span></div>';};
 const pm=NM.tm(A,wk).mu-NM.tm(B,wk).mu, diff=a&&b?a.pts-b.pts:null;
 const edge=(v)=>Math.abs(v)<.005?'Even':esc(M[(v>0?A:B).m].short)+' +'+f2(Math.abs(v));
 const games=(isPO?curS.poUp:NM.up).filter(g=>g.wk===wk);
 const i=games.findIndex(g=>[g.ht.id,g.at.id].includes(A.id)&&[g.ht.id,g.at.id].includes(B.id)), nav=(g,txt)=>g?'<a class="chip" href="#matchup-'+g.ht.id+'-'+g.at.id+'">'+txt+'</a>':'';
 return '<section class="card mc-scoreboard"><div class="mc-top"><a class="chip" href="'+(isPO?'#playoffs':'#now')+'">‹ '+(isPO?'Playoff Bracket':CUR+' Season')+'</a><span class="mc-round">'+mcRound(wk,isPO)+' · Week '+wk+'</span><span class="pill '+(live?'p-live':'p-po')+'">'+label+'</span></div><div class="mc-match">'+side(A,pa,pa0,a)+'<div class="mc-vs">VS</div>'+side(B,pb,1-pa0,b)+'</div><div class="mc-margin"><span>'+(diff===null?'No Score Yet':'Score Margin: '+edge(diff))+'</span><span>Projected Margin: '+edge(pm)+'</span></div><div class="mc-bar" aria-label="Win probability: '+f0(pa*100)+' to '+f0(pb*100)+' percent"><i style="width:'+pa*100+'%"></i></div><div class="mc-bartext"><span>'+f0(pa*100)+'%</span><span>'+(live?'Live Model':'Pregame Model')+' Win Probability</span><span>'+f0(pb*100)+'%</span></div><div class="mc-meta"><span class="sub">'+(game?(live?'Updated ':'Saved Snapshot: ')+esc(stamp(game.stamp)):'Saved Projections')+(game&&!live?' · Odds Do Not Use Archived Scores':'')+'</span><div><button class="xbtn" onclick="checkScores(this)">Check Scores</button> '+nav(games[i-1],'‹ Previous')+' '+nav(games[i+1],'Next ›')+'</div><small role="status" id="feedmsg"></small></div></section>';
}
function mcInsights(A,B,wk,feed,players){
 const all=players.flatMap((ps,i)=>ps.map(p=>({p,t:[A,B][i]}))), finished=all.filter(x=>x.p.st===2), byDelta=(x,y)=>(y.p.pts-y.p.base)-(x.p.pts-x.p.base), sorted=finished.slice().sort(byDelta), boom=sorted.find(x=>x.p.pts>x.p.base), bust=sorted.slice().reverse().find(x=>x.p.pts<x.p.base), factor=all.filter(x=>x.p.st!==2).sort((x,y)=>y.p.remaining-x.p.remaining)[0];
 const label=x=>x?esc(x.p.n)+' · '+esc(M[x.t.m].short):'No Finished Players';
 const insight=(k,x,v,s)=>'<div class="mc-insight"><div class="mc-insight-label">'+k+'</div><b>'+v+'</b><div class="sub">'+(x?label(x):s)+'</div></div>';
 const need=feed?Math.abs(feed.a.pts-feed.b.pts):null, trailing=feed&&feed.a.pts!==feed.b.pts?(feed.a.pts<feed.b.pts?A:B):null;
 return mcCard('Matchup Insights','<div class="mc-insights">'+insight('Biggest Overperformer',boom,boom?'+'+f1(boom.p.pts-boom.p.base)+' pts':'–','No Positive Deviation Yet')+insight('Biggest Disappointment',bust,bust?f1(bust.p.pts-bust.p.base)+' pts':'–','No Negative Deviation Yet')+insight('X-Factor',factor,factor?f1(factor.p.remaining)+' pts':'–','No Players Remaining')+insight('Path to Victory',null,trailing?f2(need+.01)+' pts':need===0?'Tied':'Pregame',trailing?esc(M[trailing.m].short)+' Needs This Scoring Edge Over Opponent From Here':need===0?'Either Side Can Take the Lead':'Awaiting Scores')+'</div>',feed&&!feed.fresh?'From Saved Snapshot':'');
}
function mcLineups(A,B,wk,feed,players){
 const slots=window.LINEUPS?.slots||{}, keys=[0,2,3,4,5,6,7,23,16,17], [a,b]=players, ss=keys.filter(k=>[...a,...b].some(p=>p.s===k));
 const row=(p,rev)=>p?'<details class="mc-player '+(rev?'mc-player-r':'')+'"><summary>'+mcPlayerImage(p)+'<span><b>'+esc(p.n)+'</b><small>'+esc(p.pos||'')+(p.pro?' · <img class="mc-nfl" src="https://a.espncdn.com/i/teamlogos/nfl/500/'+encodeURIComponent(p.pro.toLowerCase())+'.png" alt="" loading="lazy" onerror="this.hidden=true"> '+esc(p.pro):'')+(p.inj?' · '+esc(p.inj):'')+(p.bye?' · BYE':'')+'</small><small>'+(feed?(p.st===2?'Finished':p.st===1?'Playing':p.k?esc(new Date(p.k).toLocaleString('en-US',{weekday:'short',hour:'numeric',minute:'2-digit'})):'Yet to Play'):'Pregame')+'</small></span><strong class="num">'+(feed?f2(p.pts):f1(p.base))+'<small>'+ (feed?'Proj '+f1(p.base):'ESPN')+'</small></strong></summary><div class="mc-player-detail">'+(p.last?.length?'Recent Games: '+p.last.map(f1).join(' · '):'Recent Game Scores Unavailable')+(Number.isFinite(p.ours)?'<br>BVFFB Projection: '+f1(p.ours):'')+(feed&&p.st===2?'<br>Vs Projection: '+(p.pts-p.base>=0?'+':'')+f1(p.pts-p.base):'')+'</div></details>':'<div class="sub">Empty Slot</div>';
 const battles=ss.map(k=>{let x=a.filter(p=>p.s===k),y=b.filter(p=>p.s===k);return Array.from({length:Math.max(x.length,y.length)},(_,i)=>{const u=x[i],v=y[i],ap=u?.base??0,bp=v?.base??0,m=Math.max(1,ap,bp);return '<div class="mc-battle"><div class="mc-battlebar"><span><i style="width:'+100*Math.max(0,ap)/m+'%"></i></span><b>'+esc(slots[k]||'Slot')+'</b><span><i style="width:'+100*Math.max(0,bp)/m+'%"></i></span></div><div class="mc-players">'+row(u,false)+row(v,true)+'</div></div>'}).join('')}).join('');
 const missing=players.flatMap((ps,i)=>ps.filter(p=>p.bye||['O','IR','SSPD','D'].includes(p.inj)).map(p=>esc(M[[A,B][i].m].short)+': '+esc(p.n)+' ('+esc(p.inj||'BYE')+')'));
 return mcCard('Position Battles','<div class="mc-pairnames"><b>'+esc(A.n)+'</b><b>'+esc(B.n)+'</b></div>'+(battles||'<p class="note">No Starting Lineup Snapshot Available.</p>')+(missing.length?'<p class="mx-warn">'+missing.join(' · ')+'</p>':'')+'<p class="note">Bars compare ESPN projections. Expand a player for recent results and BVFFB projections. NFL opponent and live bench details are not provided by this snapshot.</p>',feed?(feed.fresh?'Live Scores':'Archived Scores'):'Pregame Projections');
}
function mcBench(A,B,wk){
 const W=window.WEEKS, available=W?.y===CUR?Object.keys(W.weeks).map(Number).filter(x=>x<=wk&&W.weeks[x]?.[A.id]&&W.weeks[x]?.[B.id]).sort((a,b)=>b-a):[], w=available[0];
 if(!w)return mcCard('Bench & Lineup Efficiency','<p class="note">No Completed Lineup Data Available.</p>');
 const rows=[A,B].map(t=>{const x=W.weeks[w][t.id],act=sum(x.st.map(r=>r[4])),left=Math.max(0,x.opt-act);return '<div class="tile"><div class="k">'+esc(M[t.m].short)+'</div><div class="v num">'+f1(x.opt>0?100*act/x.opt:0)+'%</div><div class="sub">'+f2(left)+' Points Left · '+f2(x.bench)+' Bench Points</div><div class="sub">'+(x.sw||[]).filter(s=>s[1]>(s[3]||0)).slice(0,3).map(s=>esc(s[0])+' over '+esc(s[2]||'Empty Slot')).join(' · ')+'</div></div>'});
 return mcCard('Bench & Lineup Efficiency','<div class="tiles">'+rows.join('')+'</div>',('Completed Week '+w+(w===wk?'':' · Not Current Bench')));
}
function mcPositionRanks(A,B){
 const W=window.WEEKS;if(W?.y!==CUR)return '';
 const stats={},slots=['QB','RB','WR','TE','K','D/ST'];for(const week of Object.values(W.weeks||{}))for(const [id,v] of Object.entries(week)){if(!v.st)continue;const a=stats[id]||={}; for(const pos of slots){const x=v.st.filter(r=>r[2]===pos);if(x.length)(a[pos]||=[]).push(sum(x.map(r=>r[4])))}}
 return mcCard('Positional Scoring Ranks','<div class="mx-tape"><div class="mx-th"><b>'+esc(A.n)+'</b><span>Average / Rank</span><b>'+esc(B.n)+'</b></div>'+slots.map(pos=>{const ordered=Object.keys(stats).filter(id=>stats[id][pos]?.length).sort((x,y)=>avg(stats[y][pos])-avg(stats[x][pos]));const cell=t=>ordered.includes(String(t.id))?f1(avg(stats[t.id][pos]))+' · #'+(ordered.indexOf(String(t.id))+1):'–';return '<div class="mx-tr"><span class="num">'+cell(A)+'</span><span class="k">'+pos+'</span><span class="num">'+cell(B)+'</span></div>'}).join('')+'</div><p class="note">Average weekly starter points by NFL position, using available completed weeks. Teams without data are excluded from that position.</p>');
}
function mcTracker(A,B,wk,NM,feed,pa){
 const key='bvffb-match-history-'+CUR+'-'+wk+'-'+[A.id,B.id].sort((a,b)=>a-b).join('-'), canonical=A.id<B.id, pre=preModel().winP(A,B,wk); let points=[];
 try{const v=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(v))points=v.filter(x=>Number.isFinite(x.time)&&Number.isFinite(x.p)&&x.p>=0&&x.p<=1).slice(-60)}catch{}
 if(feed?.fresh){const time=Date.parse(feed.stamp);if(Number.isFinite(time)&&!points.some(x=>x.time===time)){points.push({time,p:canonical?pa:1-pa});points=points.sort((a,b)=>a.time-b.time).slice(-60);try{localStorage.setItem(key,JSON.stringify(points))}catch{}}}
 const data=[{label:'Pregame',p:pre}].concat(points.map(x=>({label:new Date(x.time).toLocaleString('en-US',{weekday:'short',hour:'numeric',minute:'2-digit'}),p:canonical?x.p:1-x.p})));
 const largest=data.slice(1).map((x,i)=>({change:x.p-data[i].p,label:x.label})).sort((a,b)=>Math.abs(b.change)-Math.abs(a.change))[0];
 const chart=data.length>1?lineChart({xs:data.map((_,i)=>i+1),series:[{name:A.n,color:'var(--accent)',pts:data.map((x,i)=>[i+1,100*x.p,x.label])},{name:B.n,color:'#8e9fbd',pts:data.map((x,i)=>[i+1,100*(1-x.p),x.label])}],yMin:0,yMax:100,yTicks:[0,25,50,75,100],yFmt:v=>v+'%',h:210}):'';
 return mcCard('Win Probability Tracker','<div class="tiles">'+mcTile(esc(M[A.m].short)+' Pregame',f0(pre*100)+'%')+mcTile(esc(M[B.m].short)+' Pregame',f0((1-pre)*100)+'%')+(largest?mcTile('Largest Swing',f1(Math.abs(largest.change)*100)+' pp',esc(largest.label)):'')+'</div>'+chart+'<p class="note">'+(points.length?'Recorded '+points.length+' verified score check'+(points.length===1?'':'s')+' on this device.':'No Verified Live Updates Recorded Yet.')+' Pregame is the saved-lineup model. The timeline records new scores automatically while this matchup is open.</p>');
}
function mcSimulator(A,B,wk,feed,players,NM){
 const live=!!feed?.fresh, base=live?[feed.a.pts,feed.b.pts]:[0,0], sig=Math.hypot(NM.tm(A,wk).sd,NM.tm(B,wk).sd), initial=[A,B].map((t,i)=>Math.max(0,NM.tm(t,wk).mu-base[i]));
 const groups=players.map((ps,i)=>{const open=ps.filter(p=>!live||p.st!==2), total=sum(open.map(p=>live?p.remaining:Math.max(0,p.base))), proportional=open.map(p=>{const v=live?p.remaining:Math.max(0,p.base);return {n:p.n,v:total?initial[i]*v/total:0}});return proportional.length&&total?proportional:[{n:'Team Remaining Points',v:initial[i]}]});
 return mcCard('What-If Simulator','<div class="mc-sim" data-base-a="'+base[0]+'" data-base-b="'+base[1]+'" data-sigma="'+sig+'"><div class="mc-sim-results"><div><span>'+esc(M[A.m].short)+'</span><strong data-mc-total="0"></strong><small data-mc-odds="0"></small></div><b data-mc-result></b><div><span>'+esc(M[B.m].short)+'</span><strong data-mc-total="1"></strong><small data-mc-odds="1"></small></div></div><div class="mc-sim-grid">'+groups.map((ps,i)=>'<div><h4>'+esc([A,B][i].n)+'</h4>'+ps.map(p=>{const v=Math.round(p.v*10)/10;return '<label class="mc-range"><span>'+esc(p.n)+' <output>'+f1(v)+'</output></span><input type="range" min="0" max="'+Math.max(75,Math.ceil(v+30))+'" step="0.1" value="'+v+'" data-mc-side="'+i+'" data-mc-default="'+v+'"></label>'}).join('')+'</div>').join('')+'</div><button class="xbtn" data-mc-reset>Reset Projections</button></div><p class="note">Illustrative probability uses the existing scoring uncertainty with your adjusted projected totals. '+(live?'Current points are locked.':'Uses pregame assumptions; archived scores are not locked.')+' Changes do not affect league projections.</p>');
}
function mcWire(){
 const root=document.querySelector('.mc-center');if(!root||!root.querySelectorAll('[data-mc-tab]').length)return;
 const tabs=[...root.querySelectorAll('[data-mc-tab]')], panels=[...root.querySelectorAll('[data-mc-panel]')];
 function select(k){mcTab=k;tabs.forEach(b=>{const on=b.dataset.mcTab===k;b.classList.toggle('on',on);b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1});panels.forEach(p=>p.hidden=p.dataset.mcPanel!==k)}
 tabs.forEach(b=>{b.onclick=()=>select(b.dataset.mcTab);b.onkeydown=e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const i=tabs.indexOf(b), j=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;select(tabs[j].dataset.mcTab);tabs[j].focus()}});
 select(mcTab);
 const sim=root.querySelector('.mc-sim');if(sim){const inputs=[...sim.querySelectorAll('input[type=range]')], put=(sel,v)=>{const e=sim.querySelector(sel);if(e)e.textContent=v};function draw(){const t=[+sim.dataset.baseA,+sim.dataset.baseB];inputs.forEach(x=>{t[+x.dataset.mcSide]+=+x.value;x.closest('label').querySelector('output').textContent=f1(+x.value)});const delta=t[0]-t[1], p=Phi(delta/Math.max(.01,+sim.dataset.sigma));put('[data-mc-total="0"]',f2(t[0]));put('[data-mc-total="1"]',f2(t[1]));put('[data-mc-odds="0"]',f0(p*100)+'% Estimated Win');put('[data-mc-odds="1"]',f0((1-p)*100)+'% Estimated Win');put('[data-mc-result]',Math.abs(delta)<.005?'Even':(delta>0?'Left':'Right')+' +'+f2(Math.abs(delta)))}inputs.forEach(x=>x.oninput=draw);sim.querySelector('[data-mc-reset]').onclick=()=>{inputs.forEach(x=>x.value=x.dataset.mcDefault);draw()};draw()}
 const filters=[...root.querySelectorAll('[data-mc-filter]')];function filter(k){mcFilter=k;filters.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mcFilter===k)));root.querySelectorAll('[data-mc-meeting]').forEach(r=>r.hidden=k==='cur'?+r.dataset.year!==CUR:k!=='all'&&r.dataset.mcMeeting!==k);const rows=[...root.querySelectorAll('[data-mc-meeting]')].filter(r=>!r.hidden);const text=root.querySelector('[data-mc-series]');if(text){const counts=['W','L','T'].map(k=>rows.filter(r=>r.dataset.result===k).length);text.textContent=rows.length+' Meetings · '+counts.join('–')+' (Left W–L–T)'}}filters.forEach(b=>b.onclick=()=>filter(b.dataset.mcFilter));filter(mcFilter);
}
function mcHistory(A,B){
 const L=(C[A.m].h2h[B.m]?.list||[]).slice().reverse(), wins=L.filter(x=>x.r==='W'),losses=L.filter(x=>x.r==='L'),margin=L.length?avg(L.map(x=>Math.abs(x.ms-x.os))):0;
 return mcCard('Rivalry Timeline','<div class="tiles">'+mcTile('Average Margin',f1(margin),'All Meetings')+mcTile('Total Points',f1(sum(L.map(x=>x.ms)))+' / '+f1(sum(L.map(x=>x.os))),esc(M[A.m].short)+' / '+esc(M[B.m].short))+mcTile('Current Season',rec(wins.filter(x=>x.y===CUR).length,losses.filter(x=>x.y===CUR).length,L.filter(x=>x.y===CUR&&x.r==='T').length))+'</div><div class="mc-filters">'+[['all','All-Time'],['reg','Regular Season'],['po','Playoffs'],['cur','This Season']].map(([k,v])=>'<button class="xbtn" data-mc-filter="'+k+'" aria-pressed="false">'+v+'</button>').join('')+'</div><p class="sub" data-mc-series></p><div class="rec-list mc-meetings">'+L.map(x=>'<div class="rec-row" data-mc-meeting="'+(x.po?'po':'reg')+'" data-year="'+x.y+'" data-result="'+x.r+'"><span>'+x.y+' · W'+x.wk+(x.po?' · PO':'')+'</span><span>'+ (x.r==='T'?'Tie':esc(M[(x.r==='W'?A:B).m].short)+' Won')+'</span><a class="num" href="'+(x.y===CUR?'#game-'+x.wk+'-'+x.g.ht.id+'-'+x.g.at.id:'#season-'+x.y)+'">'+f2(x.ms)+' – '+f2(x.os)+'</a></div>').join('')+'</div>');
}
function mcPostseason(A,B,wk,BS){
 if(!BS||!BS.res[A.id]||!BS.res[B.id])return '';
 const b=BS.B, next=wk===b.wks[0]?2:wk===b.wks[1]?4:null;
 return mcCard('Road to the Championship','<div class="mc-insights">'+[A,B].map(t=>{const c=C[t.m], r=BS.res[t.id];let opps=[];if(next===2)opps=[b.sd(t.seed===4||t.seed===5?1:2)];else if(next===4){const other=t.seed===1||t.seed===4||t.seed===5?[2,3,6]:[1,4,5];opps=other.map(b.sd).filter(Boolean)}return '<div class="mc-insight"><b>'+esc(M[t.m].short)+'</b><div class="sub">'+rec(c.pow,c.pol)+' Career Playoff Record · '+c.titles.length+' Titles · '+c.finals.length+' Finals</div><div class="sub">'+(c.titles.length?'Last Title: '+c.titles.at(-1):'No Titles Yet')+'</div><div class="sub">'+(opps.length?'Possible Next Opponent'+(opps.length>1?'s':'')+': '+opps.map(x=>esc(M[x.m].short)).join(', '):'Championship Round')+'</div><b>'+f0(100*r.title/BS.N)+'% Title Probability</b></div>'}).join('')+'</div><p class="note">Bracket uses fixed seeds and the existing simulation model. A postseason loss ends the title run.</p><a class="chip" href="#playoffs">Explore Full Bracket ›</a>');
}
function mcRecap(A,B,wk,feed,players,isPO){
 if(!feed?.final)return mcCard('Game Recap','<p class="note">The Recap Will Appear When the Matchup Is Final. Official Results and Optimal Lineups Are Added With the Completed-Week Data.</p>');
 const a=feed.a.pts,b=feed.b.pts, winner=a===b?null:a>b?A:B, all=players.flatMap((ps,i)=>ps.map(p=>({p,t:[A,B][i]}))), mvp=all.slice().sort((x,y)=>y.p.pts-x.p.pts)[0], deltas=all.slice().sort((x,y)=>(y.p.pts-y.p.base)-(x.p.pts-x.p.base)), pre=preModel().winP(A,B,wk), correct=winner?((pre>=.5)===(winner===A))?'Model Favorite Won':'Upset':'Tie · Tiebreak Pending', hi=winner?C[winner.m].games.filter(x=>x.op===(winner===A?B:A).m&&x.r==='W').length:0;
 const slots=window.LINEUPS?.slots||{},slotDiff=[...new Set(all.map(x=>x.p.s))].map(sl=>({sl,d:sum(players[0].filter(p=>p.s===sl).map(p=>p.pts))-sum(players[1].filter(p=>p.s===sl).map(p=>p.pts))})).sort((x,y)=>Math.abs(y.d)-Math.abs(x.d))[0];
 return mcCard('Final Game Story','<p class="mc-story">'+(winner?esc(winner.n)+' won '+f2(Math.max(a,b))+' to '+f2(Math.min(a,b))+' by '+f2(Math.abs(a-b))+' points. '+(isPO?'The winner advances (or wins the title); the loser is eliminated. ':'')+'The winner had '+hi+' earlier recorded wins in this rivalry.':'The teams finished tied; official postseason tiebreak information is pending.')+'</p><div class="tiles">'+mcTile('Pregame Prediction',correct)+(slotDiff?mcTile('Largest Position Battle',esc(slots[slotDiff.sl]||'Slot')+' · '+f2(Math.abs(slotDiff.d)),esc(M[(slotDiff.d>=0?A:B).m].short)+' Advantage'):'')+ (mvp?mcTile('Matchup MVP',f2(mvp.p.pts),esc(mvp.p.n)):'')+(deltas.length?mcTile('Top Projection Delta',f1(deltas[0].p.pts-deltas[0].p.base),esc(deltas[0].p.n))+mcTile('Lowest Projection Delta',f1(deltas.at(-1).p.pts-deltas.at(-1).p.base),esc(deltas.at(-1).p.n)):'')+'</div>'+mcBench(A,B,wk));
}

function vMatchup(aid,bid){
  const back=`<a class="chip" href="#now">‹ ${CUR} Season</a>`;

  const NM=nowModel(), {list,po,G,lastWk,sc,model,up,remaining,winP,tm,LW,res,N,status,sos,cond,nxW,lgM}=NM;
  const A=list.find(t=>t.id===aid), B=list.find(t=>t.id===bid);
  if(!A||!B) return `<div class="card">${back}<p class="note">Matchup not found.</p></div>`;
  const isG=g=>(g.ht===A&&g.at===B)||(g.ht===B&&g.at===A);
  const game=up.find(isG)||(curS.poUp||[]).find(isG), isPO=!!(game&&game.po);
  if(!game){const pg=curS.games.filter(g=>(g.ht===A&&g.at===B)||(g.ht===B&&g.at===A)).sort((x,y)=>y.wk-x.wk)[0]; if(pg) return vGame(pg.wk,pg.ht.id,pg.at.id);}
  if(!game) return `<div class="card">${back}<h3 style="margin-top:12px">No upcoming game</h3><p class="note">${esc(A.n)} and ${esc(B.n)} don't have a game left on the schedule. <a href="#versus-${A.m}-${B.m}">See their head-to-head history</a>.</p></div>`;
  const wk=game?game.wk:nxW;
  const feed=mcFeed(A,B,wk), players=[mcPlayers(A,wk,feed?.a),mcPlayers(B,wk,feed?.b)];
  const newKey=CUR+'-'+wk+'-'+aid+'-'+bid;
  if(mcKey!==newKey){mcKey=newKey;mcTab=feed?.final?'Recap':'Overview';mcFilter='all';}else if(feed?.final&&!mcWasFinal)mcTab='Recap';mcWasFinal=!!feed?.final;
  const pa=winP(A,B,wk), pb=1-pa, TA=tm(A,wk), TB=tm(B,wk);
  const LVA=NM.LIVEW===wk&&NM.live[A.id], LVB=NM.LIVEW===wk&&NM.live[B.id], isLive=!!(LVA&&LVB), isFinal=isLive&&LVA.final&&LVB.final;
  const pct=p=>isFinal?f0(p*100)+'%':p>=.995?'>99%':p<=.005?'<1%':f0(p*100)+'%';
  const stand=list.slice().sort((x,y)=>(y.w+y.t/2)-(x.w+x.t/2)||y.pf-x.pf), rank=t=>stand.indexOf(t)+1;
  const pc=x=>{const p=x*100; return p>=99.95?'>99.9%':p<=0.05&&x>0?'<0.1%':x===0?'0%':f1(p)+'%';};
  const scores=t=>sc[t.id].map(x=>x.s);
  // all-play
  const allPlay=t=>{let w=0,l=0; sc[t.id].forEach(x=>{(weekly[curS.y+'-'+x.wk]||[]).forEach(o=>{if(o.t!==t){if(x.s>o.s)w++; else if(x.s<o.s)l++;}});}); return {w,l};};
  const hiWks=t=>sc[t.id].filter(x=>{const all=(weekly[curS.y+'-'+x.wk]||[]).map(o=>o.s); return x.s>=Math.max(...all);}).length;
  const form=t=>sc[t.id].slice(-5).map(x=>`<span class="fdot ${x.r==='W'?'w':x.r==='L'?'l':''}" title="Wk ${x.wk}: ${f2(x.s)}-${f2(x.o)}">${x.r}</span>`).join('');
  const sosR=list.filter(t=>remaining[t.id].length).slice().sort((x,y)=>sos[y.id]-sos[x.id]);
  const tsd=t=>tm(t,wk).sd;
  const rangeTile=t=>`<div class="tile"><div class="k">${esc(t.n)} ${isLive?'final range':'range'}</div><div class="v num">${f0(Math.max(0,tm(t,wk).mu-1.2816*tsd(t)))}–${f0(tm(t,wk).mu+1.2816*tsd(t))}</div><div class="sub">${isLive?'8 in 10 finishes land here':'8 in 10 weeks land here'}</div></div>`;
  const dmu=TA.mu-TB.mu, dsd=Math.sqrt(tsd(A)**2+tsd(B)**2);
  const pClose=Phi((5-dmu)/dsd)-Phi((-5-dmu)/dsd), pBlow=1-Phi((40-dmu)/dsd)+Phi((-40-dmu)/dsd);
  const hero=mcScoreboard(A,B,wk,isPO,NM,feed,pa,pb);
  const forecast=mcCard('Matchup Forecast',`<div class="tiles">${rangeTile(A)}${rangeTile(B)}
    ${mcTile('Nail-Biter',f0(pClose*100)+'%','Decided By Under 5 Points')}${mcTile('Blowout',f0(pBlow*100)+'%','Decided By 40+ Points')}</div>`,isLive?'Live Model':'Pregame Model');
  // playoff stakes
  const PRE=isLive?preModel():null;
  const stake=t=>{const c=cond[t.id], r=res[t.id], st=status[t.id], MIN=50;
    const cv=(k,n)=>n>=MIN?pc(k/n):`<span class="sub" title="Too unlikely to measure: fewer than ${MIN} of ${N.toLocaleString()} simulations">–</span>`;
    const pr=PRE&&PRE.res[t.id], pN=PRE&&PRE.N;
    const row=(k,now,pre,w,l)=>`<tr><td>${k}</td>${PRE?`<td class="r num sub">${pc(pre)}</td>`:''}<td class="r num">${pc(now)}</td><td class="r num"><b>${w}</b></td><td class="r num">${l}</td></tr>`;
    const tag=st.elim?'Eliminated':st.bye?'Clinched a bye':st.clinched?'Clinched a playoff spot':'';
    const sw=c.w>=MIN&&c.l>=MIN?[['playoff',c.wpo/c.w-c.lpo/c.l],['bye',c.wbye/c.w-c.lbye/c.l]].sort((x,y)=>y[1]-x[1])[0]:null;
    return `<div><div class="mx-sh">${esc(t.n)}${tag?` <span class="pill p-po">${tag}</span>`:''}</div>
      <table><thead><tr><th></th>${PRE?'<th class="r">Pregame</th><th class="r">Live</th>':'<th class="r">Now</th>'}<th class="r">With a win</th><th class="r">With a loss</th></tr></thead><tbody>
      ${row('Playoffs',r.po/N||(st.elim?0:1e-4),pr&&(pr.po/pN||(st.elim?0:1e-4)),cv(c.wpo,c.w),cv(c.lpo,c.l))}${row('Bye',r.bye/N,pr&&pr.bye/pN,cv(c.wbye,c.w),cv(c.lbye,c.l))}${row('Title',r.title/N,pr&&pr.title/pN,cv(c.wt,c.w),cv(c.lt,c.l))}</tbody></table>
      ${(c.w<MIN||c.l<MIN)?`<p class="note">– means that result is too unlikely to measure${isLive?' from the live score':''}.</p>`:''}
      ${sw&&sw[1]>=0.01?`<p class="note">This game swings ${esc(M[t.m].short)}'s ${sw[0]} odds by <b>${f0(sw[1]*100)} points</b>.</p>`:''}${wk===nxW?scenHtml(t):''}</div>`;};
  // exact clinch / elimination scenarios for this week
  const wkG=up.filter(g=>g.wk===wk);
  const afterWeek=winners=>{const W={},rem={}; list.forEach(t=>{W[t.id]=t.w+t.t/2; rem[t.id]=remaining[t.id].length;});
    wkG.forEach((g,i)=>{W[winners[i].id]++; rem[g.ht.id]--; rem[g.at.id]--;});
    return t=>{const w=W[t.id], o=list.filter(x=>x!==t), canPass=o.filter(x=>W[x.id]+rem[x.id]>=w).length, ahead=o.filter(x=>W[x.id]>w+rem[t.id]).length;
      return {po:canPass<=po-1, bye:canPass<=1, elim:ahead>=po};};};
  const scen=t=>{const gi=wkG.findIndex(g=>g.ht===t||g.at===t); if(gi<0) return []; const st=status[t.id];
    const oi=wkG.map((_,i)=>i).filter(i=>i!==gi), n=oi.length, combos=[];
    // a game that is already final only goes one way
    // a game that is final, or all but decided on the live score (99.5%+), only goes one way
    const done=gk=>{const g=wkG[gk], a=NM.LIVEW===wk&&NM.live[g.ht.id], b=NM.LIVEW===wk&&NM.live[g.at.id]; if(!a||!b) return null;
      if(a.final&&b.final) return a.pts>=b.pts?g.ht:g.at; const p=winP(g.ht,g.at,wk); return p>=.995?g.ht:p<=.005?g.at:null;};
    for(let mask=0;mask<(1<<n);mask++){const win=wkG.map(g=>g.ht); let ok=true; oi.forEach((gk,b)=>{win[gk]=(mask>>b)&1?wkG[gk].at:wkG[gk].ht; const d=done(gk); if(d&&win[gk]!==d) ok=false;}); if(ok) combos.push(win);}
    const oiOpen=oi.filter(gk=>!done(gk));
    const lines=[];
    const loser=(win,gk)=>win[gk]===wkG[gk].ht?wkG[gk].at:wkG[gk].ht;
    const describe=(set,byWin)=>{ const nm=(g,side,w)=>{const t=w?(side==='ht'?g.ht:g.at):(side==='ht'?g.at:g.ht); return esc(M[t.m].short);}; // set: boolean array over combos; returns text or null
      if(set.every(Boolean)) return '';
      if(!set.some(Boolean)) return null;
      for(const gk of oiOpen) for(const side of ['ht','at']){const ok=combos.map(c=>c[gk]===wkG[gk][side]); if(ok.every((v,k)=>v===set[k])) return byWin?` and a ${nm(wkG[gk],side,1)} win`:` and a ${nm(wkG[gk],side,0)} loss`;}
      for(let x=0;x<oiOpen.length;x++) for(let y=x+1;y<oiOpen.length;y++) for(const sx of ['ht','at']) for(const sy of ['ht','at']){
        const gx=oiOpen[x], gy=oiOpen[y], A1=combos.map(c=>c[gx]===wkG[gx][sx]), B1=combos.map(c=>c[gy]===wkG[gy][sy]);
        const nx=nm(wkG[gx],sx,byWin), ny=nm(wkG[gy],sy,byWin), wd=byWin?'wins':'losses', w1=byWin?'win':'loss';
        if(A1.every((v,k)=>(v&&B1[k])===set[k])) return ` plus ${wd} by ${nx} and ${ny}`;
        if(A1.every((v,k)=>(v||B1[k])===set[k])) return ` and a ${w1} by ${nx} or ${ny}`;}
      const k=set.filter(Boolean).length; return ` and some help (${k} of ${set.length} ways the ${oiOpen.length<oi.length?'unfinished ':''}games can go)`;};
    const ev=[['bye','Clinches a first-round bye'],['po','Clinches a playoff spot'],['elim','Eliminated']];
    ev.forEach(([key,label])=>{ if(st[key==='po'?'clinched':key]) return;
      const opp=wkG[gi].ht===t?wkG[gi].at:wkG[gi].ht;
      const res=[true,false].map(win=>combos.map(c=>{const cc=c.slice(); cc[gi]=win?t:opp; return afterWeek(cc)(t)[key];}));
      if(res[0].every(Boolean)&&res[1].every(Boolean)){lines.push(`${label} no matter what`); return;}
      const own=done(gi); // this game is decided: only its real result counts
      [[0,'with a win'],[1,'with a loss']].forEach(([r,txt])=>{ if(own&&(own===t)!==(r===0)) return; if(res[r].some(Boolean)) lines.push(`${label} ${txt}${describe(res[r],key==='elim')}`);});});
    // don't repeat a playoff clinch line when the bye line covers the same case
    return lines;};
  const scenHtml=t=>{const L=scen(t); return `<div class="mx-lbl">This week's scenarios${isLive?' <span class="sub" style="text-transform:none;letter-spacing:0;font-weight:400">· games that are final or all but decided count as decided</span>':''}</div>${L.length?`<ul class="mx-scen">${L.map(x=>`<li>${x}.</li>`).join('')}</ul>`:'<p class="note" style="margin:0">Nothing can be clinched or lost for good this week.</p>'}`;};
  const BS=isPO?bracketSim():null;
  const poStake=t=>{const c=BS.cond[t.id], r=BS.res[t.id]; const now=r.title/BS.N, w=c.w?c.wt/c.w:0;
    return `<div class="tile"><div class="k">${esc(M[t.m].short)}'s title odds</div><div class="v num">${f0(now*100)}%</div><div class="sub">${f0(w*100)}% with a win · out with a loss</div></div>`;};
  const poStakes=BS&&BS.res[A.id]&&BS.res[B.id]?`<div class="card"><div class="head" style="margin-bottom:12px"><h3>Playoff Stakes</h3><span class="sub">win or go home · ${BS.outcomes} weighted bracket outcomes</span></div><div class="tiles">${poStake(A)}${poStake(B)}</div></div>`:'';
  const stakes=isPO?poStakes:wk===nxW?`<div class="card"><div class="head" style="margin-bottom:12px"><h3>Playoff Stakes</h3><span class="sub">from ${N.toLocaleString()} season simulations${isLive?' · Pregame ignores live scores, Live uses them':''}</span></div><div class="mx-two">${stake(A)}${stake(B)}</div></div>`:'';
  // upset watch
  const fav=pa>=pb?A:B, dog=fav===A?B:A, fp=Math.max(pa,pb), HP=histProbs();
  let band=.05, sim=HP.filter(x=>Math.abs(x.p-fp)<=band); while(sim.length<40&&band<.2){band+=.03; sim=HP.filter(x=>Math.abs(x.p-fp)<=band);}
  const upRate=sim.length?sim.filter(x=>!x.favWon).length/sim.length:NaN;
  const asDog=HP.filter(x=>x.dogM===dog.m), dogW=asDog.filter(x=>!x.favWon).length;
  const asFav=HP.filter(x=>x.favM===fav.m), favW=asFav.filter(x=>x.favWon).length;
  const bigUp=HP.filter(x=>!x.favWon&&x.dogM===dog.m).sort((a,b)=>b.p-a.p)[0];
  const upset=`<div class="card"><div class="head" style="margin-bottom:12px"><h3>Upset Watch</h3><span class="sub">${esc(M[fav.m].short)} favored at ${f0(fp*100)}%</span></div>
    <div class="tiles">
      <div class="tile"><div class="k">League history</div><div class="v num">${isNaN(upRate)?'–':f0(upRate*100)+'%'}</div><div class="sub">underdogs won ${sim.filter(x=>!x.favWon).length} of ${sim.length} games with a favorite at ${f0((fp-band)*100)}–${f0(Math.min(.99,fp+band)*100)}%</div></div>
      <div class="tile"><div class="k">${esc(M[dog.m].short)} as an underdog</div><div class="v num">${rec(dogW,asDog.length-dogW)}</div><div class="sub">${asDog.length?f0(dogW/asDog.length*100)+'% all-time':'no history'}</div></div>
      <div class="tile"><div class="k">${esc(M[fav.m].short)} as a favorite</div><div class="v num">${rec(favW,asFav.length-favW)}</div><div class="sub">${asFav.length?f0(favW/asFav.length*100)+'% all-time':'no history'}</div></div>
      ${bigUp?`<div class="tile"><div class="k">${esc(M[dog.m].short)}'s biggest upset</div><div class="v num">${f0(bigUp.p*100)}%</div><div class="sub">beat ${esc(M[bigUp.favM].short)} when ${esc(M[bigUp.favM].short)} was a ${f0(bigUp.p*100)}% favorite, <a href="#season-${bigUp.y}">${bigUp.y} Wk ${bigUp.wk}</a></div></div>`:''}
    </div><p class="note">Favorites are judged from each team's scoring up to that week. Regular season, from Week 4 on.</p></div>`;
  // tale of the tape
  const sa=scores(A), sb=scores(B), apA=allPlay(A), apB=allPlay(B);
  const l3=t=>avg(scores(t).slice(-3));
  const tape=[
    ['Record',rec(A.w,A.l,A.t),rec(B.w,B.l,B.t),A.w+A.t/2-(B.w+B.t/2)],
    ['Points per game',f1(A.ppg),f1(B.ppg),A.ppg-B.ppg],
    ['Points against per game',f1(A.pa/sa.length),f1(B.pa/sb.length),-(A.pa/sa.length-B.pa/sb.length)],
    ['Last 3 games',f1(l3(A)),f1(l3(B)),l3(A)-l3(B)],
    ['Best week',f2(Math.max(...sa)),f2(Math.max(...sb)),Math.max(...sa)-Math.max(...sb)],
    ['Worst week',f2(Math.min(...sa)),f2(Math.min(...sb)),Math.min(...sa)-Math.min(...sb)],
    ['All-play record',rec(apA.w,apA.l),rec(apB.w,apB.l),apA.w/(apA.w+apA.l)-apB.w/(apB.w+apB.l)],
    ['Weekly high scores',hiWks(A),hiWks(B),hiWks(A)-hiWks(B)],
    ['Median Score',f1(mcMedian(sa)),f1(mcMedian(sb)),mcMedian(sa)-mcMedian(sb)],
    ['Scoring Volatility',f1(sd(sa)),f1(sd(sb)),sd(sb)-sd(sa)],
    ['Luck (Wins vs Expected)',f1(A.luck),f1(B.luck),0],
    ['Points Rank','#'+(list.slice().sort((x,y)=>y.pf-x.pf).indexOf(A)+1),'#'+(list.slice().sort((x,y)=>y.pf-x.pf).indexOf(B)+1),A.pf-B.pf],
    ...(isPO&&BS&&BS.res[A.id]&&BS.res[B.id]?[['Title Odds',pc(BS.res[A.id].title/BS.N),pc(BS.res[B.id].title/BS.N),BS.res[A.id].title-BS.res[B.id].title],['Career Playoff Win %',C[A.m].pow+C[A.m].pol?f0(100*C[A.m].pow/(C[A.m].pow+C[A.m].pol))+'%':'–',C[B.m].pow+C[B.m].pol?f0(100*C[B.m].pow/(C[B.m].pow+C[B.m].pol))+'%':'–',0]]:isPO?[]:[
    ['Playoff Odds',pc(res[A.id].po/N),pc(res[B.id].po/N),res[A.id].po-res[B.id].po],
    ['Title Odds',pc(res[A.id].title/N),pc(res[B.id].title/N),res[A.id].title-res[B.id].title],
    ['Remaining Schedule',remaining[A.id].length?`#${sosR.indexOf(A)+1} hardest`:'–',remaining[B.id].length?`#${sosR.indexOf(B)+1} hardest`:'–',0]]),
  ];
  const tapeHtml=`<div class="card"><div class="head" style="margin-bottom:12px"><h3>Tale of the Tape</h3><span class="sub">${CUR} season</span></div>
    <div class="mx-tape"><div class="mx-th"><b>${esc(A.n)}</b><span></span><b>${esc(B.n)}</b></div>${tape.map(([k,a,b,d])=>`<div class="mx-tr"><span class="num ${d>0?'better':''}">${a}</span><span class="k">${k}</span><span class="num ${d<0?'better':''}">${b}</span></div>`).join('')}</div></div>`;
  // weekly chart
  const xs=[]; for(let w=1;w<=lastWk;w++) xs.push(w);
  const addLive=isLive&&wk>lastWk; if(addLive) xs.push(wk);
  const lvPt=L=>addLive?[[wk,L.pts,isFinal?'final':'live so far']]:[];
  const lgW=xs.map(w=>{const v=(weekly[curS.y+'-'+w]||[]).map(o=>o.s); return [w,v.length?avg(v):null];});
  const chart=`<div class="card"><div class="head" style="margin-bottom:8px"><h3>Week by Week</h3><span class="sub"><span style="color:var(--accent)">●</span> ${esc(M[A.m].short)} &nbsp; <span style="color:var(--navy)">●</span> ${esc(M[B.m].short)} &nbsp; - - league average${addLive?` &nbsp;· Wk ${wk} ${isFinal?'final':'live so far'}`:''}</span></div>
    ${lineChart({xs,series:[{name:'League average',color:'var(--muted)',dash:1,w:1.5,pts:lgW},{name:A.n,color:'var(--accent)',pts:sc[A.id].map(x=>[x.wk,x.s,x.r]).concat(lvPt(LVA))},{name:B.n,color:'var(--navy)',pts:sc[B.id].map(x=>[x.wk,x.s,x.r]).concat(lvPt(LVB))}],yFmt:v=>f0(v)})}</div>`;
  // all-time h2h
  const h=C[A.m].h2h[B.m];
  let h2hHtml;
  if(h&&h.n){
    const L=h.list, last=L[L.length-1]; let n=0; for(let k=L.length-1;k>=0&&L[k].r===last.r;k--)n++;
    const lead=h.w>h.l?`${esc(M[A.m].short)} leads ${h.w}-${h.l}${h.t?'-'+h.t:''}`:h.l>h.w?`${esc(M[B.m].short)} leads ${h.l}-${h.w}${h.t?'-'+h.t:''}`:`Tied ${h.w}-${h.l}${h.t?'-'+h.t:''}`;
    const tile=(k,v,sub)=>`<div class="tile"><div class="k">${k}</div><div class="v num">${v}</div>${sub?`<div class="sub">${sub}</div>`:''}</div>`;
    h2hHtml=`<div class="card"><div class="head" style="margin-bottom:12px"><h3>All-Time Head-to-Head</h3><a class="chip" href="#versus-${A.m}-${B.m}">Full breakdown</a></div>
      <div class="h2-grid"><div><div class="tiles">${tile('Series',lead,`${h.n} meetings since ${L[0].y}`)}${tile('Playoffs',`${h.pw}-${h.pl}`,h.pw+h.pl?`${esc(M[A.m].short)}'s record`:'never met')}${tile('Avg score',`${f1(h.pf/h.n)}–${f1(h.pa/h.n)}`)}${tile('Streak',last.r==='T'?'Tied last':`${esc(M[last.r==='W'?A.m:B.m].short)} ${n}`,last.r==='T'?'':`won the last ${n>1?n:'one'}`)}</div>
      ${(()=>{const sg=L.filter(x=>!x.g.multi); if(!sg.length) return ''; const hiA=sg.slice().sort((p,q)=>q.ms-p.ms)[0], hiB=sg.slice().sort((p,q)=>q.os-p.os)[0];
        const best=hiA.ms>=hiB.os?{m:A.m,s:hiA.ms,x:hiA}:{m:B.m,s:hiB.os,x:hiB};
        const lo=sg.flatMap(x=>[{m:A.m,s:x.ms,x},{m:B.m,s:x.os,x}]).sort((p,q)=>p.s-q.s)[0];
        const nt=sg.filter(x=>x.r!=='T'), blow=nt.slice().sort((p,q)=>Math.abs(q.ms-q.os)-Math.abs(p.ms-p.os))[0], close=nt.slice().sort((p,q)=>Math.abs(p.ms-p.os)-Math.abs(q.ms-q.os))[0];
        const wn=x=>esc(M[x.r==='W'?A.m:B.m].short), when=x=>`<a href="#season-${x.y}">${x.y} Wk ${x.wk}</a>`;
        return `<div class="mx-lbl">Biggest moments</div><div class="tiles">
          <div class="tile"><div class="k">Highest score</div><div class="v num">${f2(best.s)}</div><div class="sub">${esc(M[best.m].short)}, ${when(best.x)}</div></div>
          <div class="tile"><div class="k">Lowest score</div><div class="v num">${f2(lo.s)}</div><div class="sub">${esc(M[lo.m].short)}, ${when(lo.x)}</div></div>
          ${blow?`<div class="tile"><div class="k">Biggest blowout</div><div class="v num">+${f1(Math.abs(blow.ms-blow.os))}</div><div class="sub">${wn(blow)}, ${when(blow)}</div></div>`:''}
          ${close?`<div class="tile"><div class="k">Closest game</div><div class="v num">+${f2(Math.abs(close.ms-close.os))}</div><div class="sub">${wn(close)}, ${when(close)}</div></div>`:''}</div>`;})()}
      ${L.length>=3?(()=>{let d=0; const pts=L.map((x,k)=>{d+=x.r==='W'?1:x.r==='L'?-1:0; return [k+1,d,`${x.y} Wk ${x.wk}: ${x.r==='W'?M[A.m].short:x.r==='L'?M[B.m].short:'Tie'}`];});
        const mx=Math.max(1,...pts.map(p=>Math.abs(p[1]))), ia=M[A.m].short[0], ib=M[B.m].short[0]===ia?M[B.m].short.slice(0,2):M[B.m].short[0], lab=v=>v>0?`${ia} +${v}`:v<0?`${ib} +${-v}`:'Even';
        return `<div class="mx-lbl">Series lead over time</div>${lineChart({xs:pts.map(p=>p[0]),series:[{name:'Series lead',color:'var(--accent)',pts}],yMin:-mx-1,yMax:mx+1,yTicks:[-mx,0,mx],yFmt:v=>lab(Math.round(v)),h:200})}<p class="note" style="margin-top:2px">Meeting 1 is ${L[0].y}. Above the middle line, ${esc(M[A.m].short)} (${ia}) leads the series; below it, ${esc(M[B.m].short)} (${ib}) does.</p>`;})():''}
      </div><div><div class="mx-lbl">Recent meetings</div><div class="rec-list">${L.slice().reverse().slice(0,8).map(x=>{const w=x.r==='W'?A.m:x.r==='L'?B.m:null; return `<div class="rec-row" style="grid-template-columns:90px 1fr auto"><span class="sub">${x.y} Wk ${x.wk}${x.po?' <span class="pill p-po">PO</span>':''}</span><span>${w!=null?`<b>${esc(M[w].short)}</b> won`:'Tie'}</span><a class="num" href="#season-${x.y}">${f2(x.ms)}–${f2(x.os)}</a></div>`;}).join('')}</div>
      ${L.length>8?`<p class="note">Most recent 8 of ${L.length} meetings.</p>`:''}</div></div></div>`;
  } else h2hHtml=`<div class="card"><h3>All-Time Head-to-Head</h3><p class="note">First ever meeting.</p></div>`;
  // rest of schedule
  const restRow=t=>{const r=up.filter(g=>(g.ht===t||g.at===t)&&g.wk!==wk).sort((x,y)=>x.wk-y.wk);
    return `<div><div class="mx-sh">${esc(t.n)}</div><div class="rec-list">${r.length?r.map(g=>{const o=g.ht===t?g.at:g.ht, p=winP(t,o,g.wk); return `<div class="rec-row" style="grid-template-columns:52px 1fr auto"><span class="sub">Wk ${g.wk}</span><span><a href="#matchup-${t.id}-${o.id}" class="mgr">${esc(o.n)}</a><div class="sub">${rec(o.w,o.l,o.t)}</div></span><span class="num ${p>=.5?'better':''}">${f0(p*100)}%</span></div>`;}).join(''):'<p class="note">No games left after this one.</p>'}</div></div>`;};
  const restN=t=>up.filter(g=>(g.ht===t||g.at===t)&&g.wk!==wk).length;
  const rest=isPO||(!restN(A)&&!restN(B))?'':`<div class="card"><div class="head" style="margin-bottom:12px"><h3>Rest of the Schedule</h3><span class="sub">win chance each week</span></div><div class="mx-two">${restRow(A)}${restRow(B)}</div></div>`;
  // other games this week
  const others=(isPO?curS.poUp:up).filter(g=>g.wk===wk&&g!==game);
  const otherHtml=others.length?`<div class="mx-others">${others.map(g=>`<a href="#matchup-${g.ht.id}-${g.at.id}">${esc(M[g.ht.m].short)} vs ${esc(M[g.at.m].short)}</a>`).join('')}</div>`:'';
  const warn=(()=>{const L=window.LINEUPS; if(!L||L.y!==curS.y||L.wk!==wk) return ''; const out=[];
    [A,B].forEach(t=>{const rows=L.teams[t.id]||[]; rows.forEach(r=>{const why=r.bye?'on bye':r.inj==='O'?'ruled out':r.inj==='IR'?'on IR':r.inj==='SSPD'?'suspended':r.inj==='D'?'doubtful':null; if(why) out.push(`<b>${esc(M[t.m].short)}</b> is starting ${esc(r.n)} (${r.pos}, ${why})`);});
      const mx=Math.max(...Object.values(L.teams).map(v=>v.length)); if(rows.length&&rows.length<mx) out.push(`<b>${esc(M[t.m].short)}</b> has an empty starting spot`);});
    return out.length?`<div class="mx-warn"><b>Lineup warning.</b> ${out.join(' · ')}.</div>`:'';})();
  const recapG=isFinal&&curS.games.find(g=>g.wk===wk&&((g.ht===A&&g.at===B)||(g.ht===B&&g.at===A)));
  const otherNav=otherHtml?mcCard('Other Week '+wk+' Matchups',otherHtml):'';
  const legacyLineups=lineupCard(A,B,wk);
  const panel=(name,content)=>`<section id="mc-panel-${name}" class="mc-panel" role="tabpanel" aria-labelledby="mc-tab-${name}" data-mc-panel="${name}" ${mcTab===name?'':'hidden'}>${content}</section>`;
  return `<div class="mc-center">${hero}<nav class="mc-nav" role="tablist" aria-label="Matchup Center">${MC_TABS.map(name=>`<button role="tab" id="mc-tab-${name}" aria-controls="mc-panel-${name}" aria-selected="${mcTab===name}" data-mc-tab="${name}" class="${mcTab===name?'on':''}" tabindex="${mcTab===name?0:-1}">${name}</button>`).join('')}</nav>
    ${panel('Overview',mcInsights(A,B,wk,feed,players)+stakes+mcPostseason(A,B,wk,BS)+(isFinal?'':forecast)+otherNav)}
    ${panel('Lineups',mcLineups(A,B,wk,feed,players)+mcBench(A,B,wk)+(legacyLineups?`<details class="mx-pre"><summary>Detailed Projection Comparison</summary>${legacyLineups}</details>`:'')+warn)}
    ${panel('Analytics',mcTracker(A,B,wk,NM,feed,pa)+(!feed?.final?mcSimulator(A,B,wk,feed,players,NM):'')+upset+tapeHtml+mcPositionRanks(A,B)+chart+rest)}
    ${panel('History',mcHistory(A,B)+h2hHtml)}
    ${panel('Recap',mcRecap(A,B,wk,feed,players,isPO)+(recapG?`<a class="chip" href="#game-${wk}-${recapG.ht.id}-${recapG.at.id}">Official Game Recap ›</a>`:'')+otherNav)}
  </div>`;
}

// ----- League timeline -----
function vTimeline(){
  const ev={}; const add=(y,type,text)=>{(ev[y]=ev[y]||[]).push({type,text});};
  let prevN=null, prevPo=null, prevReg=null, decimals=false, hiRec=0;
  const titled=new Set(), seenM=new Set();
  YEARS.forEach((y,k)=>{const S=SEASONS[y], n=S.list.length;
    if(k===0) add(y,'league',`The league is founded with ${n} teams.`);
    else if(n!==prevN) add(y,'league',`The league ${n>prevN?'expands':'shrinks'} from ${prevN} to ${n} teams.`);
    if(k>0&&S.po!==prevPo) add(y,'format',S.po?`The playoff field ${prevPo?`changes from ${prevPo} to ${S.po}`:`is set at ${S.po}`} teams${S.po===6?', with byes for the top two seeds':''}.`:'No playoff this season.');
    if(k>0&&S.reg!==prevReg) add(y,'format',`The regular season ${S.reg>prevReg?'grows':'shrinks'} to ${S.reg} weeks.`);
    if(!decimals&&S.games.some(g=>g.hs%1!==0||g.as%1!==0)){decimals=true; if(k>0) add(y,'format','Decimal scoring arrives.');}
    if(S.twoWk) add(y,'format','Playoff matchups are two-week totals.');
    const newbies=S.list.filter(t=>!seenM.has(t.m)); if(k>0&&newbies.length) add(y,'people',`New ${newbies.length>1?'managers':'manager'}: ${newbies.map(t=>`${mlink(t.m)} (${esc(t.n)})`).join(', ')}.`);
    S.list.forEach(t=>seenM.add(t.m));
    const leaving=S.list.filter(t=>!C[t.m].years.some(x=>x>y)&&y<CUR); if(leaving.length) add(y,'people',`Final season for ${leaving.map(t=>mlink(t.m)).join(', ')}.`);
    // scoring record progression
    S.games.filter(g=>!g.multi).sort((a,b)=>a.wk-b.wk).forEach(g=>{[[g.h,g.hs,g.ht],[g.a,g.as,g.at]].forEach(([m,s,t])=>{ if(s>hiRec){ if(hiRec>0) add(y,'record',`${mlink(m)} sets a new league scoring record: <b>${f2(s)}</b> in Week ${g.wk}${g.po?' (playoffs)':''}.`); hiRec=s; }});});
    S.list.filter(t=>t.l===0&&t.games>0&&S.complete).forEach(t=>add(y,'record',`${mlink(t.m)} goes ${rec(t.w,t.l,t.t)}, a perfect regular season.`));
    if(S.complete){const ch=S.champ, c=C[ch.m], nth=c.titles.indexOf(y)+1;
      const fin=S.final; const vs=fin?` over ${mlink(fin.lose)}, ${f2(fin.ws)}–${f2(fin.ls)}`:'';
      if(!titled.has(ch.m)) add(y,'title',`${mlink(ch.m)} wins a first title with ${esc(ch.n)}${vs}.`);
      else add(y,'title',`${mlink(ch.m)} wins title No. ${nth}${vs}.${c.titles.includes(y-1)?' Back-to-back!':''}`);
      titled.add(ch.m);
      const most=Math.max(...C.map(x=>x.titles.filter(t=>t<=y).length)); if(nth===most&&nth>=3&&C.filter(x=>x.titles.filter(t=>t<=y).length===nth).length===1) add(y,'title',`${mlink(ch.m)} becomes the first ${nth}-time champion.`);
    } else add(y,'live',`Season in progress. <a class="mgr" href="#now">See the ${y} race</a>.`);
    prevN=n; prevPo=S.po; prevReg=S.reg;
  });
  const lab={league:'League',format:'Format',people:'Members',record:'Record',title:'Title',live:'Live'};
  return `${historyNav('timeline')}
  <div class="head"><div><h2>League Timeline</h2></div></div>
  <div class="card"><div class="tl">${YEARS.slice().reverse().map(y=>`<div class="tl-yr"><a class="tl-y" href="#season-${y}">${y}</a><div class="tl-ev">${(ev[y]||[]).sort((a,b)=>['title','live','record','league','format','people'].indexOf(a.type)-['title','live','record','league','format','people'].indexOf(b.type)).map(e=>`<div class="tl-item"><span class="wtag tl-${e.type}">${lab[e.type]}</span><span>${e.text}</span></div>`).join('')}</div></div>`).join('')}</div></div>`;
}
// ----- Search -----
let SIDX=null;
function searchIndex(){
  if(SIDX) return SIDX;
  const out=[];
  C.forEach(c=>out.push({k:c.name.toLowerCase(),label:c.name,sub:`${c.curTeam} · ${c.seasons} season${c.seasons>1?'s':''}`,href:'#franchise-'+c.i,type:'Manager'}));
  const seenT=new Set();
  YEARS.forEach(y=>SEASONS[y].list.forEach(t=>{const key=t.n.toLowerCase()+'|'+t.m; if(seenT.has(key)) return; seenT.add(key);
    const yrs=C[t.m].teams.filter(x=>x.n===t.n).map(x=>x.y); out.push({k:t.n.toLowerCase(),label:t.n,sub:`${M[t.m].name} · ${yrs.length>1?`${yrs[0]}–${yrs[yrs.length-1]}`:yrs[0]}`,href:'#franchise-'+t.m,type:'Team'});}));
  YEARS.forEach(y=>out.push({k:String(y),label:`${y} Season`,sub:SEASONS[y].complete?`Champion: ${M[SEASONS[y].champ.m].name}`:'In progress',href:'#season-'+y,type:'Season'}));
  [['Home','#home'],[`${CUR} Season`,'#now'],['All-Time Standings','#standings'],['The Champions','#champions'],['League Ratings','#ratings'],['League Trends','#trends'],['League Timeline','#timeline'],['Record Book','#records'],['Head-to-Head','#h2h'],['Achievements','#achievements']].forEach(([l,h])=>out.push({k:l.toLowerCase(),label:l,sub:'Page',href:h,type:'Page'}));
  SIDX=out; return out;
}
function runSearch(q){
  q=q.trim().toLowerCase(); if(!q) return [];
  const words=q.split(/\s+/);
  return searchIndex().map(x=>{if(!words.every(w=>x.k.includes(w))) return null; const s=(x.k.startsWith(q)?0:x.k.split(/\s+/).some(w=>w.startsWith(words[0]))?1:2)+({Manager:0,Season:.1,Team:.2,Page:.3}[x.type]); return {...x,s};}).filter(Boolean).sort((a,b)=>a.s-b.s).slice(0,8);
}
function wireSearch(){
  const inp=document.getElementById('q'), box=document.getElementById('q-res'); if(!inp||inp.dataset.wired) return; inp.dataset.wired='1';
  let sel=0, res=[];
  const draw=()=>{ if(!res.length){box.hidden=!inp.value.trim(); box.innerHTML=inp.value.trim()?'<div class="q-empty">No matches</div>':''; return;}
    box.hidden=false; box.innerHTML=res.map((r,k)=>`<a href="${r.href}" class="q-item ${k===sel?'on':''}" role="option"><span><b>${esc(r.label)}</b><span class="sub">${esc(r.sub)}</span></span><span class="q-type">${r.type}</span></a>`).join('');};
  const close=()=>{box.hidden=true; inp.value=''; res=[];};
  inp.addEventListener('input',()=>{res=runSearch(inp.value); sel=0; draw();});
  inp.addEventListener('keydown',e=>{ if(e.key==='ArrowDown'){sel=Math.min(sel+1,res.length-1);draw();e.preventDefault();} else if(e.key==='ArrowUp'){sel=Math.max(sel-1,0);draw();e.preventDefault();} else if(e.key==='Enter'&&res[sel]){location.hash=res[sel].href.slice(1); close(); inp.blur();} else if(e.key==='Escape'){close(); inp.blur();}});
  box.addEventListener('click',e=>{ if(e.target.closest('a')) setTimeout(close,0);});
  document.addEventListener('click',e=>{ if(!e.target.closest('.search')) box.hidden=true;});
  document.addEventListener('keydown',e=>{ if(e.key==='/'&&document.activeElement.tagName!=='INPUT'&&document.activeElement.tagName!=='TEXTAREA'){e.preventDefault(); inp.focus();}});
}

// ----- Home (history front page) -----
let favorite='';
try{favorite=localStorage.getItem('bvffb-beta-team')||''}catch{}
const myTeam=()=>curS.list.find(t=>String(t.m)===favorite);
const labLinks={swap:'Schedule Swap',picks:'Playoff Predictor',explore:'Stat Explorer',players:'Players',trees:'Trade History',scout:'Scouting',yearbook:'Year In Review'};
const labnav=()=>'<div class="lablinks">'+Object.entries(labLinks).map(([k,n])=>'<a href="#'+k+'" class="'+(location.hash.split('/')[0]==='#'+k?'current':'')+'">'+n+'</a>').join('')+'</div>';
const named=i=>esc(M[i]?.short||'Unknown'), shareBtn='<button class="xbtn" onclick="shareBeta(this)">Share</button>';
window.shareBeta=async b=>{const txt=b.parentElement.innerText.replace('Share','').trim();try{if(navigator.share)await navigator.share({text:txt});else {await navigator.clipboard.writeText(txt);b.textContent='Copied'}}catch(e){if(e.name!=='AbortError')prompt('Copy this summary',txt)}};
const listTable=(heads,rows)=>'<div class="tblwrap labtable"><table><thead><tr>'+heads.split('|').map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
const formSel=(id,name,opt,val)=>'<label>'+name+'<select id="'+id+'">'+opt.map(([v,n])=>'<option value="'+v+'" '+(String(val)===String(v)?'selected':'')+'>'+esc(String(n))+'</option>').join('')+'</select></label>';
const mgrOpt=RANKED.map(c=>[c.i,c.name]), teamOpt=curS.list.map(t=>[t.m,M[t.m].name]);
const fxGames=()=>[...(curS.poUp||[]),...(curS.upcoming||[])];
function myPanel(){
 const t=myTeam();if(!t)return '';
 const c=C[t.m],n=nowModel(),v=bracketSim(),r=v?.res[t.id],last=c.games.filter(x=>x.y===CUR).sort((a,b)=>b.wk-a.wk)[0],next=fxGames().find(g=>[g.ht,g.at].includes(t)),opp=next&&(next.ht===t?next.at:next.ht),h=opp&&c.h2h[opp.m];
 const prev=C.slice().sort((a,b)=>(b.legacy-(curS.list.find(t=>t.m===b.i)?.w||0)*.25+(curS.list.find(t=>t.m===b.i)?.l||0)*.25)-(a.legacy-(curS.list.find(t=>t.m===a.i)?.w||0)*.25+(curS.list.find(t=>t.m===a.i)?.l||0)*.25)).indexOf(c)+1;
 return `<p>${r?'<a href="#picks">'+(100*r.title/v.N).toFixed(1)+'% title chance</a> · '+(opp?'vs '+named(opp.m):'First-round bye'):'Outside the playoff field'}</p><details><summary>Career &amp; Weekly Report</summary>
 <p>${rec(c.w,c.l,c.t)} · ${pct(c.wp)} · ${c.finals.length} finals · ${c.poApps.length} playoff trips</p><p>${f0(c.pf)} points · ${f0((Math.floor(c.pf/5000)+1)*5000-c.pf)} to the next 5,000 milestone</p>
 <p>Legacy rank · #${prev} entering ${CUR} → #${c.rank}</p>
 ${last?`<p>Week ${last.wk} · ${last.r} ${f2(last.ms)} to ${f2(last.os)} vs ${named(last.op)}</p>`:''}
 ${opp?`<p><a href="#versus-${t.m}-${opp.m}">Week ${next.wk} · ${named(opp.m)}</a> · ${h?rec(h.w,h.l,h.t)+' all-time':'First meeting'}</p>`:''}
 <p>Recent pickups · ${HIST.A.filter(a=>a[0]===CUR&&a[2]===t.id).sort((a,b)=>b[1]-a[1]).slice(0,3).map(a=>'W'+a[1]+' '+playerLink(a[3])).join(', ')||'None recorded'}</p><a href="#yearbook">Year In Review ›</a></details>`;
}
function summaryBoard(){
 const standings=curS.list.slice().sort((a,b)=>a.seed-b.seed);
 return '<div class="card"><div class="head"><h3>Standings</h3><a href="#now">Season ›</a></div>'+listTable('Seed|Manager|Record|Last 5',standings.map(t=>[t.seed,mlink(t.m,M[t.m].short),rec(t.w,t.l,t.t),'<span class="mini">'+C[t.m].games.filter(x=>x.y===CUR&&!x.po).slice(-5).map(x=>'<i title="Week '+x.wk+' · '+f2(x.ms)+'" style="height:'+Math.max(2,x.ms/7)+'px;background:'+(x.r==='W'?'var(--good)':'var(--muted)')+'"></i>').join('')+'</span>']))+'<small>Seeds 1–2 earn byes. Seeds 3–6 play in the quarterfinals. Green bars mark wins.</small></div>';
}
function feature(){
 const n=nowModel(),g=fxGames().sort((a,b)=>Math.abs(n.winP(a.ht,a.at,a.wk)-.5)-Math.abs(n.winP(b.ht,b.at,b.wk)-.5))[0];
 return g?'<section class="card"><h3>Matchup Of The Week</h3>'+muCardG(g)+shareBtn+'</section>':'';
}
function around(){
 const inj=curS.list.flatMap(t=>(LINEUPS.teams[t.id]||[]).filter(p=>p.inj).map(p=>named(t.m)+' · '+esc(p.n)+' ('+esc(String(p.inj))+')'));
 return homeTx().replace('>Transactions<','>Around The League<')+'<details class="card"><summary>Lineup Injury Flags ('+inj.length+')</summary><p>'+inj.join('<br>')+'</p></details>';
}
function swapModel(S){
 const ts=S.list, wks=[];
 for(let k=1;k<=S.reg;k++){
 const gs=S.games.filter(g=>!g.po&&g.wk===k),pts={},op={};
 for(const g of gs){pts[g.h]=g.hs;pts[g.a]=g.as;op[g.h]=g.a;op[g.a]=g.h}
 if(Object.keys(pts).length!==ts.length)continue;
 const vals=Object.values(pts).sort((a,b)=>a-b);wks.push({pts,op,med:(vals[vals.length/2-1]+vals[vals.length/2])/2});
 }
 const tally=(m,get)=>{let w=0,l=0,t=0;for(const k of wks){const x=k.pts[m],y=get(k);if(x>y)w++;else if(x<y)l++;else t++}return {w,l,t,v:w+t/2,str:rec(w,l,t)}};
 return ts.map(t=>{const m=t.m,sw=ts.map(s=>tally(m,k=>k.pts[k.op[s.m]===m?s.m:k.op[s.m]])),vs=ts.map(s=>tally(m,k=>k.pts[s.m])),bal=avg(vs.filter((_,i)=>ts[i].m!==m).map(x=>x.v)),actual=sw[ts.indexOf(t)];return {t,m,sw,vs,bal,actual,med:tally(m,k=>k.med),luck:actual.v-bal}});
}
function swapPage(y,mi){
 const S=SEASONS[y]||curS,rows=swapModel(S),r=rows.find(x=>x.m===mi)||rows[0],tot={};
 for(const yr of YEARS.filter(z=>z<=S.y).slice(-5))for(const x of swapModel(SEASONS[yr]))tot[x.m]=(tot[x.m]||0)+x.luck;
 const leader=Object.keys(tot).sort((a,b)=>tot[b]-tot[a])[0];
 return `<div class="labform">${formSel('xy','Season',YEARS.slice().reverse().map(y=>[y,y]),S.y)}${formSel('xm','Manager',rows.map(x=>[x.m,M[x.m].name]),r.m)}</div>
 <div class="xhero">${named(r.m)} · ${S.y}<h2>${r.actual.str} from weekly scores · ${r.med.str} vs median</h2>Equal opponents · ${r.bal.toFixed(2)} expected wins. Biggest cumulative schedule benefit over the five seasons ending ${S.y} (or available years) · ${named(leader)} +${tot[leader].toFixed(2)} wins.</div>
 <h3>Schedule Swap Matrix</h3>${rows.filter(x=>x.actual.str!==rec(x.t.w,x.t.l,x.t.t)).map(x=>'<p>Archive discrepancy · '+named(x.m)+' has an official record of '+rec(x.t.w,x.t.l,x.t.t)+' but the stored weekly scores yield '+x.actual.str+'. The matrix uses weekly scores.</p>').join('')}<p>Read across each row to try another manager’s schedule. When two managers met, they still face each other. Gold cells use the manager’s own schedule. Only complete regular-season weeks count.</p>
 ${listTable('Manager|'+rows.map(x=>named(x.m)).join('|'),rows.map(x=>[mlink(x.m,M[x.m].short),...x.sw.map((a,i)=>x===rows[i]?'<mark>'+a.str+'</mark>':a.str)]))}
 <h3>Weekly Opponent Test</h3>${listTable('Opponent|Every Week vs '+named(r.m)+' (from '+named(r.m)+'’s side)|Using Their Schedule',rows.map((x,i)=>[named(x.m),x===r?'N/A':r.vs[i].str,r.sw[i].str]))}
 <h3>Alternative Standings</h3><p>Median replaces the opponent. Equal weighting averages wins against each other manager. Ties count half. Top eight qualify in each test, with points scored breaking ties.</p>${listTable('Manager|Score-Based|Median|Balanced|8-Team Field · Score-Based / Median / Balanced',rows.map(x=>[named(x.m),x.actual.str,x.med.str,x.bal.toFixed(2),['actual','med','bal'].map(k=>rows.slice().sort((a,b)=>(b[k].v??b[k])-(a[k].v??a[k])||b.t.pf-a.t.pf).indexOf(x)<8?'In':'Out').join(' / ')]))}`;
}

let picks=[];try{const saved=JSON.parse(localStorage.getItem('bvffb-beta-picks-'+CUR));if(Array.isArray(saved))picks=saved.slice(0,5)}catch{}
function paths(selection=picks){
 const b=bracketState(),n=nowModel(),s=b.sd,out=[];
 function game(i,a,d,prob,seq){
 const p=n.winP(a,d,b.wks[i<2?0:i<4?1:2]),forced=[b.q1,b.q2,b.s1,b.s2,b.fin][i],pin=forced?b.winner(forced).id:selection[i];
 for(const w of [a,d]){
 if(pin!=null&&pin!==w.id)continue;
 const next=[...seq,w],pr=prob*(forced?1:w===a?p:1-p);
 if(i===0)game(1,s(3),s(6),pr,next);
 if(i===1)game(2,s(1),next[0],pr,next);
 if(i===2)game(3,s(2),next[1],pr,next);
 if(i===3)game(4,next[2],next[3],pr,next);
 if(i===4)out.push({seq:next,pr});
 }}
 game(0,s(4),s(5),1,[]);return out;
}
function pickPage(){
 const b=bracketState();if(!b)return 'No active six-team bracket.';
 let all=paths();if(!all.length){picks=[];all=paths()}
 const total=sum(all.map(z=>z.pr)),s=b.sd,odds=b.seeds.map(t=>[t,sum(all.filter(q=>q.seq[4]===t).map(z=>z.pr))/total]).sort((a,b)=>b[1]-a[1]);
 const games=[[s(4),s(5)],[s(3),s(6)],[s(1),curS.teams[picks[0]]],[s(2),curS.teams[picks[1]]],[curS.teams[picks[2]],curS.teams[picks[3]]]];
 const html=games.map(([a,d],i)=>'<div><strong>'+['Quarterfinal 1','Quarterfinal 2','Semifinal 1','Semifinal 2','Championship'][i]+'</strong><div class="xchoice">'+[a,d].map(t=>t?'<button class="xbtn" aria-pressed="'+(picks[i]===t.id)+'" data-pick="'+i+','+t.id+'" '+(!a||!d?'disabled':'')+'>'+t.seed+' · '+named(t.m)+'</button>':'<span>Awaiting pick</span>').join('')+'</div></div>').join('');
 return '<p>Pick a winner in each pairing. Tap again to undo. Picks save on this device.</p><div class="pair"><section>'+html+'<button class="xbtn" data-pick="reset">Reset Bracket</button></section><section><h3>Conditional Title Odds</h3>'+odds.map(([t,p])=>'<div class="odd"><span>'+named(t.m)+'</span><meter min="0" max="1" value="'+p+'"></meter><b>'+(p*100).toFixed(1)+'%</b></div>').join('')+'<p>'+all.length+' possible outcomes, weighted by the existing matchup model. These projections use the saved lineups.</p><p>BVFFB '+CUR+' picks · '+games.map((g,i)=>named(curS.teams[picks[i]]?.m).replace('Unknown','Open')).join(' / ')+shareBtn+'</p></section></div>';
}
function results(){
 const id=v=>document.getElementById(v).value,who=id('em'),typ=id('et'),out=id('er'),min=+id('ep'),since=+id('ey'),champ=id('ec');
 const games=C.filter(c=>who==='all'||+who===c.i).flatMap(c=>c.games.filter(x=>x.y>=since&&x.ms>min&&(typ==='all'||x.po===(typ==='po'))&&(out==='all'||x.r===out)&&(champ==='all'||C[x.op].titles.some(y=>y<x.y))).map(x=>({...x,i:c.i}))).sort((a,b)=>b.y-a.y||b.wk-a.wk);
 document.getElementById('xresults').innerHTML='<p><b>'+games.length+' team performances · '+rec(...['W','L','T'].map(z=>games.filter(x=>x.r===z).length))+'</b> · Both sides can qualify. Two-week games use combined scores.</p>'+listTable('Game|Manager|Opponent|Result|Score',games.map(x=>['<a href="#game-'+x.y+'-'+x.wk+'-'+x.g.ht.id+'">'+x.y+' W'+x.wk+'</a>',named(x.i),named(x.op),x.r,f2(x.ms)+' / '+f2(x.os)]));
}
function explorer(){
 return '<div class="labform">'+formSel('em','Manager',[['all','Everyone'],...mgrOpt],'all')+formSel('ey','Since',YEARS.map(y=>[y,y]),2015)+formSel('et','Games',[['all','All'],['reg','Regular season'],['po','Playoffs']],'reg')+formSel('er','Result',[['all','Any'],['W','Win'],['L','Loss'],['T','Tie']],'L')+formSel('ec','Opponent',[['all','Anyone'],['ch','Prior champions']],'all')+'<label>Scored Above<input id="ep" type="number" step="any" value="140"></label></div><div id="xresults"></div>';
}
function playerLink(id){return '<a href="#players/'+id+'">'+esc(pName(id))+'</a>'}
function playerFind(q){
 const items=Object.keys(HIST.P).filter(i=>pName(i).toLowerCase().includes(q.toLowerCase().trim())).sort((a,b)=>pName(a).localeCompare(pName(b)));
 return '<p>'+items.length+' matches · Showing up to 40</p><div class="playergrid">'+items.slice(0,40).map(id=>'<div>'+playerLink(id)+' <small>'+esc(pPos(id))+'</small></div>').join('')+'</div>';
}
function playerPage(id){
 const H=HIST,header='<label>Find A Player<input type="search" id="findp" placeholder="Search by name" autocomplete="off"></label><div id="pout">'+(H.P[id]?'':playerFind(''))+'</div>';
 if(!H.P[id])return header;
 const starts=H.R.filter(r=>r[2]===id),drafts=Object.values(draftModel()).flatMap(d=>d.rows.filter(r=>r.pid===id)),adds=H.A.filter(a=>a[3]===id),trade=H.T.filter(t=>t[3].some(i=>i[0]===id)),bench=H.PB.filter(r=>r[3]===id&&[20,21,24].includes(r[5])),totals={};
 starts.forEach(([y,t,p,n,pts])=>{const m=tMgr(y,t);totals[m]=(totals[m]||0)+pts});
 const best=Object.keys(totals).sort((a,b)=>totals[b]-totals[a])[0];
 return header+'<div class="xhero">'+esc(pPos(id))+'<h2>'+esc(pName(id))+'</h2>'+sum(starts.map(r=>r[3]))+' starts · '+f2(sum(starts.map(r=>r[4])))+' started points · '+bench.length+' recorded bench weeks ('+f2(sum(bench.map(r=>r[4])))+' pts)'+(best?' · Most points for '+named(best):'')+'</div><p>Recorded appearances only. Starts and bench coverage vary by season. Acquisitions and trades begin in 2018. A title denotes starts for that season’s champion.</p><h3>Starts By Team</h3>'+listTable('Season|Manager|Starts|Points',starts.map(([y,t,p,n,v])=>[y,named(tMgr(y,t))+(SEASONS[y].champ?.id===t?' · Title':''),n,f2(v)]))+'<h3>Draft History</h3>'+listTable('Year|Manager|Pick / Bid|Points|Value Rank Gain',drafts.map(r=>[r.y,named(r.m),r.bid?'$'+r.bid:'#'+r.ov,f2(r.pts),r.scored?r.value:'N/A']))+'<h3>Acquisitions</h3>'+listTable('Week|Manager|Bid|Started Points',adds.map(a=>[a[0]+' W'+a[1],named(tMgr(a[0],a[2])),'$'+a[4],f2(a[5])]))+'<h3>Trades</h3>'+trade.map(t=>'<p><a href="#trees/'+H.T.indexOf(t)+'">'+t[2]+' · View Trade ›</a></p>').join('')+(trade.length?'':'None recorded');
}
function treePage(idx){
 const T=HIST.T,selected=T[idx]?idx:T.length-1, [y,wk,date,items]=T[selected];
 return formSel('tradeid','Trade',T.map(([y,w,d,is],i)=>[i,d+' · '+[...new Set(is.map(x=>M[tMgr(y,x[2])]?.short))].join(' / ')]).reverse(),selected)+'<p>Points reflect starts for the receiving team after the deal. Later trades trace the same player within that season.</p>'+[...new Set(items.map(x=>x[2]))].map(t=>{
 const got=items.filter(a=>a[2]===t),sent=items.filter(a=>a[1]===t),pts=arr=>sum(arr.map(a=>a[3]));
 return '<div class="xhero">'+date+' · '+named(tMgr(y,t))+'<h2>'+f2(pts(got))+' received · '+f2(pts(sent))+' sent</h2>Net '+f2(pts(got)-pts(sent))+' starting points</div>'+listTable('Received|Starts|Points|Next Trade',got.map(i=>{const next=T.findIndex((z,k)=>k>selected&&z[0]===y&&z[3].some(a=>a[0]===i[0]&&a[1]===t));return [playerLink(i[0]),i[5],f2(i[3]),next<0?'None':'<a href="#trees/'+next+'">'+T[next][2]+' ›</a>']}));
 }).join('');
}

function scouting(){
 const elo=C.map(()=>1500);
 for(const g of GAMES.slice().sort((a,b)=>a.y-b.y||a.wk-b.wk)){
 const d=24*((g.tie?.5:g.wt===g.ht?1:0)-1/(1+10**((elo[g.a]-elo[g.h])/400)));elo[g.h]+=d;elo[g.a]-=d;
 }
 return '<p>Elo starts at 1,500 and updates after each game, including playoffs, with K = 24. Wins above expected compare actual wins to all-play. Era compares average scoring to the league in each season. Volatility measures weekly scoring standard deviation. Lower is steadier.</p>'+listTable('Manager|Elo|Wins Above Expected|Era|Volatility|Opp. Win % In Wins|Playoff / Regular PPG|Within 5 pts|Trades|Adds|Repeat Picks|Top Position',C.slice().sort((a,b)=>elo[b.i]-elo[a.i]).map(c=>{
 const reg=c.games.filter(x=>!x.po),post=c.games.filter(x=>x.po&&!x.g.multi),wins=reg.filter(x=>x.r==='W'),close=reg.filter(x=>Math.abs(x.ms-x.os)<=5),picks=Object.values(draftModel()).flatMap(d=>d.rows.filter(x=>x.m===c.i)),count={};
 for(const p of picks)count[p.pos]=(count[p.pos]||0)+1;
 return [mlink(c.i,M[c.i].short),Math.round(elo[c.i]),f1(c.luck),f1(c.relPpg)+'%',f1(Math.sqrt(avg(reg.map(x=>(x.ms-c.ppg)**2)))),wins.length?pct(avg(wins.map(x=>x.ot.wp))):'N/A',post.length?f1(100*avg(post.map(x=>x.ms))/c.ppg)+'%':'N/A',rec(...['W','L','T'].map(z=>close.filter(x=>x.r===z).length)),HIST.T.filter(t=>t[3].some(i=>tMgr(t[0],i[2])===c.i)).length,HIST.A.filter(a=>tMgr(a[0],a[2])===c.i).length,picks.length-new Set(picks.map(x=>x.pid)).size,Object.keys(count).sort((a,b)=>count[b]-count[a])[0]||'N/A'];
 }))+'<p>Trades and acquisitions begin in 2018. Close games and volatility cover regular seasons. Two-week playoff totals are excluded from playoff PPG. Top position is the most frequently drafted.</p>';
}
function yearReview(y,m){
 const S=SEASONS[y]||curS,t=S.list.find(t=>t.m===m)||S.list[0],games=C[t.m].games.filter(x=>x.y===S.y&&!x.po),hi=games.slice().sort((a,b)=>b.ms-a.ms)[0],low=games.filter(x=>x.r==='L').sort((a,b)=>(a.os-a.ms)-(b.os-b.ms))[0],star=HIST.R.filter(r=>r[0]===S.y&&r[1]===t.id).sort((a,b)=>b[4]-a[4])[0];
 return '<div class="labform">'+formSel('xy','Season',YEARS.slice().reverse().map(y=>[y,y]),S.y)+formSel('xm','Manager',S.list.map(t=>[t.m,M[t.m].name]),t.m)+'</div><div class="xhero"><b>BVFFB / '+S.y+' · '+(S.complete?'Final':'Through Week '+games.length)+'</b><h2>'+esc(t.n)+'</h2>'+esc(M[t.m].name)+' · '+rec(t.w,t.l,t.t)+' · '+f2(t.pf)+' points · Seed '+t.seed+'<p>Best week · '+f2(hi.ms)+' vs '+named(hi.op)+' in Week '+hi.wk+'</p><p>'+(low?'Closest loss · '+f2(low.os-low.ms)+' points vs '+named(low.op):'Undefeated regular season')+'</p>'+(star?'<p>Most started points · '+playerLink(star[2])+' · '+f2(star[4])+'</p>':'')+shareBtn+'</div><div class="pair"><div class="card"><h3>Hall Of Fame</h3>'+DONE.slice().reverse().map(y=>'<p><a href="#season-'+y+'">'+y+' · '+named(SEASONS[y].champ.m)+'</a></p>').join('')+'</div><div class="card"><h3>Hall Of Shame</h3><small>Lowest regular-season weekly score</small>'+DONE.slice().reverse().map(y=>{const g=SEASONS[y].games.filter(g=>!g.po).sort((a,b)=>Math.min(a.hs,a.as)-Math.min(b.hs,b.as))[0];return '<p><a href="#game-'+y+'-'+g.wk+'-'+g.ht.id+'">'+y+' · '+named(g.hs<g.as?g.h:g.a)+' · '+f2(Math.min(g.hs,g.as))+'</a></p>'}).join('')+'</div></div>';
}
function labPage(h){
 const [k,y,m]=h.split('/'),id=m===undefined?(myTeam()?.m??1):+m;
 return labnav()+'<section class="card labbody"><h2>'+labLinks[k]+'</h2>'+({swap:()=>swapPage(+y,id),picks:pickPage,explore:explorer,players:()=>playerPage(+y),trees:()=>treePage(+y),scout:scouting,yearbook:()=>yearReview(+y,id)})[k]()+'</section>';
}
function stamp(u){return new Date(u).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'})}
function notes(){
 return '<details class="bnote"><summary>Beta 2 · Week '+LINEUPS.wk+' · Data Details</summary>Results through Week '+Math.max(...curS.games.filter(g=>!g.po).map(g=>g.wk))+' · '+stamp(DATA.U)+'<br>Lineups · '+stamp(LINEUPS.U)+'<br>Archived score feed · '+stamp(ARCH.U)+' · Excluded from projections<br>Last refresh check · '+stamp(STATUS.ok)+' · <a href="https://carthur010.github.io/BVFFB/#now" target="_blank" rel="noopener">Check Current Site</a></details>';
}
function enhance(h){
 if(h.startsWith('playoffs'))cupWire(h);
 app.querySelectorAll('#showTitles').forEach(btn=>btn.onclick=()=>{
   const expanded=btn.closest('.honors').classList.toggle('expanded');
   btn.setAttribute('aria-expanded',String(expanded));
   btn.textContent=expanded?'Show Recent Banners ↑':'Show All '+DONE.length+' Banners ↓';
   if(!expanded)btn.closest('.honors').scrollIntoView({block:'start'});
 });
 const key=h.split('/')[0],by=id=>document.getElementById(id);
 if(key==='explore'){results();app.querySelectorAll('.labform select,.labform input').forEach(e=>e.oninput=results)}
 if(key==='players')by('findp').oninput=e=>by('pout').innerHTML=playerFind(e.target.value);
 if(key==='trees')by('tradeid').onchange=e=>location.hash='trees/'+e.target.value;
 if(['swap','yearbook'].includes(key))for(const id of ['xy','xm'])by(id).onchange=()=>location.hash=key+'/'+by('xy').value+'/'+by('xm').value;
 if(key==='picks')app.querySelectorAll('[data-pick]').forEach(b=>b.onclick=()=>{
 const [i,v]=b.dataset.pick.split(',').map(Number);if(!Number.isFinite(i))picks=[];else {picks[i]=picks[i]===v?null:v;if(i<2)picks[i+2]=null;if(i<4)picks[4]=null}
 try{localStorage.setItem('bvffb-beta-picks-'+CUR,JSON.stringify(picks))}catch{}route();
 });
 app.querySelectorAll('img.tlogo').forEach(im=>{im.onerror=()=>{const e=document.createElement('span');e.className='tlogo crest';e.textContent=im.dataset.initials||'BV';im.replaceWith(e)};if(im.complete&&!im.naturalWidth)im.onerror()});
 if(myTeam())app.querySelectorAll('a[href="#franchise-'+myTeam().m+'"]').forEach(a=>{a.classList.add('chosen');a.closest('tr,.rec-row')?.classList.add('selectedrow')});
 app.querySelectorAll('.card').forEach(card=>{
 const title=card.querySelector(':scope > .head > h3, :scope > h3');
 if(!title||card.classList.contains('bteam')||card.closest('.heritage'))return;
 const b=document.createElement('button');b.className='fold';b.textContent='−';b.setAttribute('aria-label','Toggle '+title.textContent);b.setAttribute('aria-expanded','true');title.prepend(b);b.onclick=()=>{const closed=card.classList.toggle('folded');b.textContent=closed?'+':'−';b.setAttribute('aria-expanded',String(!closed))};
 });
 app.querySelectorAll('.secnav button').forEach(b=>b.addEventListener('click',()=>{const el=by(b.dataset.sec);el?.querySelectorAll('.folded .fold').forEach(f=>f.click())}));
 app.querySelectorAll('svg').forEach(svg=>{if(!svg.parentElement||svg.getBoundingClientRect().width<200)return;const z=document.createElement('button');z.className='xbtn';z.textContent='Expand Chart';z.onclick=()=>{const d=document.createElement('dialog');d.className='bigchart';d.innerHTML='<button class="xbtn">Close</button>';d.append(svg.cloneNode(true));document.body.append(d);d.querySelector('button').onclick=()=>d.close();d.onclose=()=>d.remove();d.showModal()};svg.after(z)});
}

function scoreStrip(d){
 const visible=fxGames().map(g=>d.games.find(z=>[z.h.id,z.a.id].includes(g.ht.id)&&[z.h.id,z.a.id].includes(g.at.id))).filter(Boolean);
 return visible.map(z=>'<a href="#matchup-'+z.h.id+'-'+z.a.id+'">'+named(curS.teams[z.h.id].m)+' '+f2(z.h.pts)+' · '+named(curS.teams[z.a.id].m)+' '+f2(z.a.pts)+'</a>').join('');
}
let lastSort=null;
const MINUTE=60000;
let updatedScore=null,scoreRequest=null,expiryTimer,checkedAt=0,metaAt=Date.now(),metaPending=false;
function validFeed(d){
  if(!d||d.y!==CUR||d.wk!==LINEUPS.wk||!Array.isArray(d.games)||!d.games.length||!Number.isFinite(Date.parse(d.U))||Date.parse(d.U)>Date.now())return false;
  const teams=new Set();
  for(const g of d.games){
    if(!g||typeof g.final!=='boolean')return false;
    for(const t of [g.h,g.a]){
      if(!Number.isInteger(t?.id)||!curS.teams[t.id]||teams.has(t.id)||![t.pts,t.proj,t.left,t.rest].every(Number.isFinite)||t.left<0)return false;
      if(t.pl!=null&&(!Array.isArray(t.pl)||!t.pl.every(p=>typeof p?.n==='string'&&Number.isFinite(p.pts)&&Number.isFinite(p.proj))))return false;
      teams.add(t.id);
    }
  }
  const fixtures=fxGames().filter(x=>x.wk===d.wk);
  return fixtures.length>0&&fixtures.every(x=>d.games.some(g=>[g.h.id,g.a.id].includes(x.ht.id)&&[g.h.id,g.a.id].includes(x.at.id)));
}
function postedFinal(d){
  return d.games.filter(g=>fxGames().some(x=>x.wk===d.wk&&[x.ht.id,x.at.id].includes(g.h.id))).every(g=>g.final);
}
function freshScore(d){
  return validFeed(d)&&(postedFinal(d)||(d.on===true&&Date.now()-Date.parse(d.U)<30*MINUTE));
}
function livePage(){
  const h=location.hash.slice(1);
  if(curS.complete||!fxGames().length)return false;
  if(!h||['home','now','now/overview','now/matchups','now/matchups/'+LINEUPS.wk,'picks'].includes(h))return true;
  if(/^playoffs(?:$|-(?:matchups|teams|odds|predict|simulate|championship)(?:\/|$))/.test(h))return true;
  if(h.startsWith('matchup-')){
    const ids=h.split('-').slice(1).map(Number);
    return fxGames().some(x=>x.wk===LINEUPS.wk&&ids.includes(x.ht.id)&&ids.includes(x.at.id));
  }
  return false;
}
function seasonPage(){
  const h=location.hash.slice(1);
  return livePage()||h.startsWith('now/')||h==='waivers'||h==='trades'||h==='draft'||h==='draft-'+CUR||h==='season-'+CUR;
}
function scoreLabel(){
  if(updatedScore)return (postedFinal(updatedScore)?'Final Scores':'Live Scores')+' · '+stamp(updatedScore.U);
  if(validFeed(window.ARCH))return 'Last Verified Scores · '+stamp(ARCH.U)+' (Not Live)';
  return 'Saved Projections · '+stamp(LINEUPS.U);
}
function repaintScores(){
  renderFooter();
  if(!livePage()&&!app.querySelector(".feed"))return;
  const y=window.scrollY,x=window.scrollX;
  const draft=document.getElementById('cpName')?.value;
  const expanded=[...app.querySelectorAll('details')].map(d=>d.open);
  const folded=[...app.querySelectorAll('.fold[aria-expanded="false"]')].map(b=>b.getAttribute('aria-label'));
  const ranges=()=>[...app.querySelectorAll('.mc-sim input[type=range]')];
  const key=e=>e.dataset.mcSide+':'+e.closest('label').querySelector('span').firstChild.textContent;
  const edits=new Map(ranges().filter(e=>+e.value!==+e.dataset.mcDefault).map(e=>[key(e),e.value]));
  const focus=document.activeElement,focusID=focus?.id,slider=focus?.matches('.mc-sim input[type=range]')?key(focus):null;
  const scrolls=[...app.querySelectorAll('.tblwrap,.scores,.mc-nav,.runNav')].map(t=>t.scrollLeft);
  const sort=lastSort;
  route();
  if(draft&&document.getElementById('cpName'))document.getElementById('cpName').value=draft;
  app.querySelectorAll('details').forEach((d,i)=>{if(i<expanded.length)d.open=expanded[i]});
  app.querySelectorAll('.fold').forEach(b=>{if(folded.includes(b.getAttribute('aria-label')))b.click()});
  for(const e of ranges()){
    if(edits.has(key(e))){e.value=edits.get(key(e));e.oninput?.()}
    if(slider===key(e))e.focus({preventScroll:true});
  }
  if(sort&&sort.hash===location.hash&&TBL[sort.id]&&document.getElementById(sort.id)){
    Object.assign(TBL[sort.id],{sortK:sort.k,dir:sort.dir});
    document.getElementById(sort.id).innerHTML=tableInner(sort.id);
  }
  app.querySelectorAll('.tblwrap,.scores,.mc-nav,.runNav').forEach((t,i)=>t.scrollLeft=scrolls[i]||0);
  if(focusID)document.getElementById(focusID)?.focus({preventScroll:true});
  window.scrollTo(x,y);
}
function setScores(d){
  clearTimeout(expiryTimer);
  updatedScore=window.LIVE=d;
  window.RESETNOW();
  if(d&&!postedFinal(d))expiryTimer=setTimeout(expireScores,Math.max(1,Date.parse(d.U)+30*MINUTE-Date.now()+20));
}
function expireScores(){
  if(updatedScore&&!freshScore(updatedScore)){setScores(null);repaintScores()}
}
async function pollScores(){
  checkedAt=Date.now();
  let d;
  try{d=await published('live')}catch{return 'Score check unavailable. Retrying automatically.'}
  if(!validFeed(d))return 'No verified scores available for this week.';
  if(validFeed(window.ARCH)&&Date.parse(d.U)<Date.parse(ARCH.U))return 'No newer scores available.';
  const changed=d.U!==ARCH.U;
  window.ARCH=d;
  const fresh=freshScore(d);
  if(updatedScore?.U!==(fresh?d.U:undefined)||changed){
    setScores(fresh?d:null);
    repaintScores();
  }
  return fresh?'Scores checked · '+stamp(d.U):'No recent scores. Showing saved projections.';
}
window.checkScores=async button=>{
  const message=s=>{const el=document.getElementById('feedmsg');if(el)el.textContent=s};
  if(button){button.disabled=true;message('Checking scores…')}
  try{
    if(!scoreRequest)scoreRequest=pollScores().finally(()=>scoreRequest=null);
    const msg=await scoreRequest;
    if(button){message(msg);if(!metaPending)syncLeague();}
  }finally{if(button)button.disabled=false}
};
async function syncLeague(){
  metaAt=Date.now();metaPending=true;
  try{
    const [league,lineups,status]=await Promise.all(['league','lineups','status'].map(published));
    if(Date.parse(league.U)>Date.parse(DATA.U)||Date.parse(status.ok)>Date.parse(STATUS.ok)){
      // Season records are built once at startup. Only replace them with a complete data set.
      if(document.querySelector('#cpName')?.value||app.querySelector('.mc-sim input:focus')||document.activeElement?.matches('input,textarea,select')||!seasonPage()||document.hidden)return;
      const pack=await seasonPack(league,lineups,status);
      if(pack&&!document.hidden&&seasonPage()&&!document.querySelector('#cpName')?.value){
        if(league.U!==DATA.U||JSON.stringify(pack[1])!==JSON.stringify(HIST)||JSON.stringify(pack[3])!==JSON.stringify(WEEKS)){
          if(!document.activeElement?.matches('input,textarea,select')&&!app.querySelector('.mc-sim input[type=range]:focus')&&![...app.querySelectorAll('.mc-sim input[type=range]')].some(e=>+e.value!==+e.dataset.mcDefault))location.reload();
          return;
        }
        window.STATUS=status;
      }
    }
    if(lineups.y===CUR&&lineups.wk===LINEUPS.wk&&Date.parse(lineups.U)>Date.parse(LINEUPS.U)&&lineups.teams){
      window.LINEUPS=lineups;
      window.RESETNOW();repaintScores();
    }
  }catch{/* Keep the last complete season data. */}
  finally{metaPending=false}
}
function resumeScores(force=false){
  if(document.hidden)return;
  expireScores();
  if(livePage()&&(force||Date.now()-checkedAt>=2*MINUTE))window.checkScores();
  if(seasonPage()&&!metaPending&&Date.now()-metaAt>=(curS.poUp.length?2:15)*MINUTE)syncLeague();
}
function ticker(){
 const fresh=freshScore(updatedScore),d=fresh?updatedScore:ARCH;
 if(!d||d.y!==CUR||d.wk!==LINEUPS.wk||!scoreStrip(d))return '';
 return '<div class="feed"><details '+(fresh?'open':'')+'><summary>'+(fresh?scoreLabel().split(' · ')[0]:'Archived scores')+' · '+stamp(d.U)+'</summary><div class="ticker">'+scoreStrip(d)+'</div><small>'+(fresh?'Updated scores and remaining projections.':'Archived scores. Odds use saved projections.')+'</small></details><button class="xbtn" onclick="checkScores(this)">Check Scores</button><small role="status" id="feedmsg"></small></div>';
}


function betaHome(){
 const team=myTeam(), c=team&&C[team.m], games=curS.poUp?.length?curS.poUp:curS.upcoming||[], wk=Math.min(...games.map(x=>x.wk));
 const rows=games.filter(x=>x.wk===wk).sort((a,b)=>Number([b.ht,b.at].includes(team))-Number([a.ht,a.at].includes(team)));
 const side=(t,o)=>{const n=nowModel(),live=wk===n.LIVEW?n.live[t.id]:null;return `<span class="bside"><strong>${esc(t.n)}</strong><small>${esc(M[t.m].name)} · ${rec(t.w,t.l,t.t)}</small><small class="forecast">${live?'<b>'+f2(live.pts)+'</b> · ':''}${live?.final?'Final':f1(n.tm(t,wk).mu)+' proj · '+Math.round(100*n.winP(t,o,wk))+'% win'}</small></span>`;};
 return `<div class="bgrid"><section class="bround"><div class="bhead"><div><small>${CUR} / ${rows.length?'Week '+wk:'Results'}</small><h2>${curS.poUp?.length?['Quarterfinals','Semifinals','Championship'][wk-curS.reg-1]||'Playoffs':'Matchups'}</h2></div><a href="${curS.poUp?.length?'#playoffs':'#now'}">${curS.poUp?.length?'View Bracket':'Full Season'} ›</a></div>
 ${rows.length?'<p class="sub" style="margin:6px 0 10px">'+scoreLabel()+'</p>':''}<div class="scores">${rows.map(g=>`<a class="bgame ${[g.ht,g.at].includes(team)?'mine':''}" href="#matchup-${g.ht.id}-${g.at.id}">${side(g.ht,g.at)}<b>VS</b>${side(g.at,g.ht)}</a>`).join('')||'<a href="#now">View Season Results ›</a>'}</div><div style="margin-top:14px"><a href="#picks">Pick The Bracket ›</a> · <a href="#swap">Schedule Swap ›</a></div></section>
 <section class="card bteam"><h3>My Franchise</h3><select id="betaFav" aria-label="My Franchise"><option value="">Choose Your Team</option>${curS.list.map(t=>`<option value="${t.m}" ${team===t?'selected':''}>${esc(M[t.m].name)}</option>`).join('')}</select>
 ${team?`<a href="#franchise-${team.m}"><strong>${esc(team.n)} ›</strong></a><div class="bstats"><div>${rec(team.w,team.l,team.t)}<small>Season</small></div><div>${c.titles.length}<small>Titles</small></div><div>#${c.rank}<small>Legacy</small></div></div>`:'<p>Pick a manager to put your matchup first and open your franchise in one tap. Saved on this device.</p>'}${myPanel()}</section></div>`;
}
function betaNav(g){
 const mine=myTeam(), url=mine?'#franchise-'+mine.m:'#home';
 const fav=document.getElementById('betaFav');
 if(fav)fav.onchange=()=>{favorite=fav.value;try{localStorage.setItem('bvffb-beta-team',favorite)}catch{}route();document.getElementById('betaFav').focus()};
 let nav=document.getElementById('bnav');
 if(!nav){nav=document.createElement('nav');nav.id='bnav';nav.setAttribute('aria-label','Quick Links');document.body.append(nav)}
 nav.innerHTML=[['home','#home','Home'],['now','#now','Season'],['franchise',url,'My Team'],['history','#standings','History']].map(([k,u,n])=>`<a class="${k===g?'sel':''}" href="${u}">${n}</a>`).join('')+'<button aria-expanded="false">More</button>';
 let tabs=document.getElementById('bpanel');
 if(!tabs){tabs=document.createElement('nav');tabs.id='bpanel';tabs.setAttribute('aria-label','All Pages');document.body.append(tabs)}
 tabs.innerHTML=document.getElementById('tabs').innerHTML.replace(/ id="[^"]*"/g,'');
 const btn=nav.querySelector('button');
 tabs.classList.remove('bopen');
 btn.onclick=()=>btn.setAttribute('aria-expanded',String(tabs.classList.toggle('bopen')));
 tabs.onclick=()=>{tabs.classList.remove('bopen');btn.setAttribute('aria-expanded','false')};
 if(!mine)nav.children[2].onclick=()=>setTimeout(()=>document.getElementById('betaFav')?.focus(),100);
}

function vHome(){
  

  // dynasty leaderboard
  const dyn=RANKED.slice(0,6);
  // record watch
  const SG=GAMES.filter(g=>!g.multi);
  const allScores=SG.flatMap(g=>[{m:g.h,t:g.ht,s:g.hs,g},{m:g.a,t:g.at,s:g.as,g}]).sort((a,b)=>b.s-a.s);
  const allHi=allScores[0], allLo=allScores[allScores.length-1], blow=SG.filter(g=>!g.tie).sort((a,b)=>b.margin-a.margin)[0];
  const TS=DONE.flatMap(y=>SEASONS[y].list), bestSzn=TS.slice().sort((a,b)=>b.wp-a.wp||b.pf-a.pf)[0];
  const ws=C.slice().sort((a,b)=>b.winStreak.n-a.winStreak.n)[0];
  const watch=[
    ['Highest score ever',f2(allHi.s),`${M[allHi.m].short} · ${allHi.t.n} · ${allHi.g.y}`],
    ['Lowest score ever',f2(allLo.s),`${M[allLo.m].short} · ${allLo.t.n} · ${allLo.g.y}`],
    ['Biggest blowout',f2(blow.margin),`${M[blow.win].short} over ${M[blow.lose].short} · ${blow.y}`],
    ['Best season',rec(bestSzn.w,bestSzn.l,bestSzn.t),`${M[bestSzn.m].short} · ${bestSzn.n} · ${bestSzn.y}`],
    ['Longest win streak',ws.winStreak.n,`${M[ws.i].short} · ${ws.winStreak.from.y}–${ws.winStreak.to.y}`],
  ];
  // this week in history: same week number in past seasons
  const live=!curS.complete, wkNow=live?Math.min(curWeek+1,curS.reg):1;
  const hist=YEARS.filter(y=>y<CUR).slice().reverse().map(y=>{const gs=SEASONS[y].games.filter(g=>g.wk===wkNow&&!g.multi); if(!gs.length)return null;
    const top=gs.flatMap(g=>[{m:g.h,t:g.ht,s:g.hs,o:g.a},{m:g.a,t:g.at,s:g.as,o:g.h}]).sort((a,b)=>b.s-a.s)[0];
    const big=gs.filter(g=>!g.tie).sort((a,b)=>b.margin-a.margin)[0]; return {y,top,big,po:gs.some(g=>g.po)};}).filter(Boolean).slice(0,6);
  const histHtml=hist.map(h=>`<div class="rec-row" style="grid-template-columns:44px 1fr auto"><a class="rk" style="color:var(--ink)" href="#season-${h.y}">${h.y}</a><span>${mlink(h.top.m,M[h.top.m].short)}${h.po?' <span class="pill p-po">Playoffs</span>':''}<div class="sub">${esc(M[h.big.win].short)} beat ${esc(M[h.big.lose].short)} by ${f2(h.big.margin)}</div></span><span class="val num">${f2(h.top.s)}</span></div>`).join('');
  // classic title games & drought
  const finals=DONE.map(y=>SEASONS[y].final).filter(g=>g&&!g.multi).sort((a,b)=>a.margin-b.margin).slice(0,5);
  const drought=ACTIVE.slice().sort((a,b)=>b.curDrought-a.curDrought||a.titles.length-b.titles.length).slice(0,5);
  const links=[allHi.g,allLo.g,blow].map(g=>'#game-'+g.y+'-'+g.wk+'-'+g.ht.id).concat('#season-'+bestSzn.y,'#franchise-'+ws.i);
  return `<div class="hm heritage">
    <section class="honors">
      <div class="halltitle" style="margin-bottom:16px">
        <div><span class="halllabel">Bella Vista Fantasy Football &nbsp; / &nbsp; Since ${YEARS[0]}</span>
          <h2>The Rafters</h2></div>
        <a href="#champions">All Champions ↗</a>
      </div>
      ${rafters(true)}
      <div class="hallfoot" style="justify-content:flex-end">
        <button id="showTitles" aria-expanded="false">Show All ${DONE.length} Banners ↓</button></div>
    </section>
    <div class="pair leaders">
    <div class="card"><div class="head" style="margin-bottom:6px"><h3>Dynasty Leaderboard</h3><a class="chip" href="#ratings">League Ratings</a></div>      <div class="tblwrap fill"><table><thead><tr><th class="r">#</th><th class="pin">Manager</th><th class="r">Titles</th><th class="r">Finals</th><th class="r">Legacy</th><th class="r">Win %</th></tr></thead><tbody>${dyn.map(c=>`<tr><td class="r num">${c.rank}</td><td class="pin">${mlink(c.i)}<div class="sub">${c.titles.length?c.titles.join(', '):'no titles yet'}</div></td><td class="r num"><b>${c.titles.length}</b></td><td class="r num">${c.finals.length}</td><td class="r num">${c.legacy.toFixed(2).replace(/0$/,"")}</td><td class="r num">${pct(c.wp)}</td></tr>`).join('')}</tbody></table></div><details><summary>How Legacy Points Work</summary><p>Champion +10, runner-up +5, third +3. Each playoff trip and No. 1 seed earns 2. Each points crown earns 1. Add 0.25 per regular-season win and subtract 0.25 per loss. Awards count completed seasons.</p></details></div>
    <section class="card"><div class="head"><h3>The Record Book</h3><a class="chip" href="#records">All Records</a></div>
      <div class="ledger">${watch.map(([label,value,note],i)=>`<a href="${links[i]}"><span><b>${esc(label)}</b><small>${esc(String(note))}</small></span><strong>${value}</strong></a>`).join('')}</div>
    </section></div>
    ${rivalrySpotlight()}
    <section class="seasonbox"><div class="halltitle"><h2>${CUR} Season</h2><a href="#now">Season Dashboard ↗</a></div>
    ${betaHome()}
    <details><summary>Scores, Standings &amp; League Wire</summary>${notes()}${ticker()}<div class="pair">${leagueWire()}${summaryBoard()}</div>${feature()}${around()}</details></section>
      <div class="pair">
    <div class="card"><div class="head"><h3>Closest Title Games</h3><a class="chip" href="#champions">All champions</a></div><div class="rec-list fill">${finals.map(g=>`<div class="rec-row" style="grid-template-columns:44px 1fr auto"><span class="rk" style="color:var(--ink)">${g.y}</span><span>${mlink(g.win,M[g.win].short)} over ${mlink(g.lose,M[g.lose].short)}<div class="sub num">${f2(g.ws)}–${f2(g.ls)}</div></span><span class="val">${f2(g.margin)}</span></div>`).join('')}</div></div>
    <div class="card"><div class="head"><h3>Title Drought Clock</h3><a class="chip" href="#franchise">Franchises</a></div><div class="rec-list fill">${drought.map(c=>`<div class="rec-row" style="grid-template-columns:1fr auto"><span>${mlink(c.i)}<div class="sub">${c.titles.length?'last title '+c.titles[c.titles.length-1]:'never won · since '+c.years[0]}</div></span><span class="val">${c.curDrought} yrs</span></div>`).join('')}</div></div>
  </div>
      <div class="pair">${milestoneWatch()}    <div class="card"><div class="head" style="margin-bottom:6px"><h3>Week ${wkNow} in History</h3><a class="chip" href="#timeline">Timeline</a></div><div class="rec-list fill">${histHtml}</div></div></div>
    ${labnav()}
  </div>`;
}

// ----- This season -----
let NOWM=null, PREM=null;
function preModel(){ if(!window.LIVE) return nowModel(); if(PREM) return PREM; const L=window.LIVE, keep=NOWM; window.LIVE=null; NOWM=null; try{PREM=nowModel();} finally{window.LIVE=L; NOWM=keep;} return PREM; }
function erfc_(x){const z=Math.abs(x),t=1/(1+.5*z);const r=t*Math.exp(-z*z-1.26551223+t*(1.00002368+t*(.37409196+t*(.09678418+t*(-.18628806+t*(.27886807+t*(-1.13520398+t*(1.48851587+t*(-.82215223+t*.17087277)))))))));return x>=0?r:2-r;}
const Phi=x=>.5*erfc_(-x/Math.SQRT2);
function nowModel(){
  if(NOWM) return NOWM;
  const S=curS, list=S.list, reg=S.games.filter(g=>!g.po), po=S.po||6, G=S.reg;
  const lastWk=reg.length?Math.max(...reg.map(g=>g.wk)):0;
  const sc={}; list.forEach(t=>sc[t.id]=[]);
  reg.forEach(g=>{sc[g.ht.id].push({wk:g.wk,s:g.hs,o:g.as,op:g.at,g,r:g.tie?'T':g.wt===g.ht?'W':'L'}); sc[g.at.id].push({wk:g.wk,s:g.as,o:g.hs,op:g.ht,g,r:g.tie?'T':g.wt===g.at?'W':'L'});});
  list.forEach(t=>sc[t.id].sort((a,b)=>a.wk-b.wk));
  const allS=reg.flatMap(g=>[g.hs,g.as]), lgM=avg(allS), lgSd=sd(allS);
  // Scoring model (tuned on a backtest of 2015-2025, checked weekly from Week 4 on):
  // recent weeks count more, early-season numbers are pulled toward the league average,
  // last season's scoring nudges that starting point, and we stay honest about not
  // knowing each team's true level yet.
  const K=10, KS=4, REC=.9, HIST=.3, UNC=1.5;
  const prevS=SEASONS[S.y-1], prevReg=prevS?prevS.games.filter(g=>!g.po&&!g.multi):[];
  const prevLg=prevReg.length?avg(prevReg.flatMap(g=>[g.hs,g.as])):NaN;
  const prevRatio=m=>{if(!prevReg.length) return 1; const v=prevReg.flatMap(g=>g.h===m?[g.hs]:g.a===m?[g.as]:[]); return v.length?avg(v)/prevLg:1;};
  const resid=[]; list.forEach(t=>{const a=sc[t.id].map(x=>x.s); if(a.length){const m=avg(a); a.forEach(v=>resid.push(v-m));}});
  const dof=allS.length-list.filter(t=>sc[t.id].length).length;
  const wSd=dof>0?Math.sqrt(sum(resid.map(r=>r*r))/dof):lgSd;
  const model={}; list.forEach(t=>{const a=sc[t.id], n=a.length;
    let sw=0,sv=0; a.forEach(x=>{const w=Math.pow(REC,lastWk-x.wk); sw+=w; sv+=w*x.s;});
    const m=sw?sv/sw:lgM, pm=lgM*(1+HIST*(prevRatio(t.m)-1));
    const s=n>1?sd(a.map(x=>x.s)):wSd;
    const mu=(n*m+K*pm)/(n+K), sig=Math.sqrt((n*s*s+KS*wSd*wSd)/(n+KS));
    model[t.id]={mu,sig,se:UNC*sig/Math.sqrt(n+K)};});
  const up=S.upcoming.filter(g=>g.wk<=G).sort((a,b)=>a.wk-b.wk);
  const remaining={}; list.forEach(t=>remaining[t.id]=up.filter(g=>g.ht===t||g.at===t).map(g=>g.ht===t?g.at:g.ht));
    // Lineup-based projections for the week lineups were pulled (ESPN 70% / ours 30% per player),
  // blended 85/15 with the season model. Backtest 2023-2026: log loss 0.661 (season model alone) -> 0.605.
  const LU=window.LINEUPS, LW=(LU&&LU.y===S.y)?LU.wk:null, lproj={};
  if(LW!=null) list.forEach(t=>{const r=LU.teams[t.id]; if(r) lproj[t.id]=sum(r.map(x=>.7*(x.espn??x.ours)+.3*x.ours));});
  const LSD=21.7, LWT=.85;
  // live scores (refreshed every 15 minutes during games): projected final = current points + what's left to play
  const LV=window.LIVE, liveOK=LV&&LV.y===S.y&&LV.wk>lastWk, LIVEW=liveOK?LV.wk:null, live={};
  if(liveOK) LV.games.forEach(g=>[g.h,g.a].forEach(x=>{if(Number.isFinite(x.pts)) live[x.id]={...x,final:g.final};}));
  const tm=(t,wk)=>{const m=model[t.id];
    if(wk===LIVEW&&live[t.id]){const L=live[t.id], base=(wk===LW&&lproj[t.id]!=null)?lproj[t.id]:m.mu; const frac=L.final?0:Math.max(.02,Math.min(1,L.rest/Math.max(1,base)));
      return {mu:L.final?L.pts:L.proj, sd:L.final?.01:LSD*Math.sqrt(frac), lu:true, live:L};}
    if(wk===LW&&lproj[t.id]!=null) return {mu:LWT*lproj[t.id]+(1-LWT)*m.mu, sd:LSD, lu:true}; return {mu:m.mu, sd:Math.sqrt(m.sig**2+m.se**2), lu:false};};
  const winP=(a,b,wk)=>{const A=tm(a,wk),B=tm(b,wk); return Phi((A.mu-B.mu)/Math.sqrt(A.sd**2+B.sd**2));};
  // simulation
  let seed=20261111; const rnd=()=>{seed|=0; seed=seed+0x6D2B79F5|0; let t=Math.imul(seed^seed>>>15,1|seed); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296;};
  const norm=()=>{let u=0,v=0; while(!u)u=rnd(); while(!v)v=rnd(); return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};
  let MU={}; const draw=id=>MU[id]+model[id].sig*norm();
  const N=10000, res={}; list.forEach(t=>res[t.id]={po:0,bye:0,title:0,final:0,semi:0,w:0,pf:0,seed:0,sd:new Array(list.length).fill(0)});
  const nxW=up.length?up[0].wk:null, cond={}; list.forEach(t=>cond[t.id]={w:0,wpo:0,wbye:0,wt:0,l:0,lpo:0,lbye:0,lt:0});
  for(let k=0;k<N;k++){
    MU={}; list.forEach(t=>MU[t.id]=model[t.id].mu+model[t.id].se*norm());
    const W={},PF={}; list.forEach(t=>{W[t.id]=t.w+t.t/2; PF[t.id]=t.pf;});
    const won={};
    up.forEach(g=>{ if(g.wk===LIVEW&&live[g.ht.id]&&live[g.at.id]){const A=tm(g.ht,g.wk), B=tm(g.at,g.wk), a=A.mu+A.sd*norm(), b=B.mu+B.sd*norm(); PF[g.ht.id]+=a; PF[g.at.id]+=b; if(a>b)W[g.ht.id]++; else W[g.at.id]++; if(g.wk===nxW){won[g.ht.id]=a>b; won[g.at.id]=!(a>b);} return;}
      const lu=g.wk===LW&&lproj[g.ht.id]!=null&&lproj[g.at.id]!=null; const a=lu?LWT*lproj[g.ht.id]+(1-LWT)*MU[g.ht.id]+LSD*norm():draw(g.ht.id), b=lu?LWT*lproj[g.at.id]+(1-LWT)*MU[g.at.id]+LSD*norm():draw(g.at.id); PF[g.ht.id]+=a; PF[g.at.id]+=b; if(a>b)W[g.ht.id]++; else W[g.at.id]++; if(g.wk===nxW){won[g.ht.id]=a>b; won[g.at.id]=!(a>b);}});
    const order=list.map(t=>t.id).sort((x,y)=>W[y]-W[x]||PF[y]-PF[x]);
    order.forEach((id,i)=>{if(!(id in won))return; const c=cond[id]; if(won[id]){c.w++; if(i<po)c.wpo++; if(i<2)c.wbye++;} else {c.l++; if(i<po)c.lpo++; if(i<2)c.lbye++;}});
    order.forEach((id,i)=>{const r=res[id]; r.w+=W[id]; r.pf+=PF[id]; r.seed+=i+1; r.sd[i]++; if(i<po)r.po++; if(i<2)r.bye++;});
    if(po===6){const o=order, g=(a,b)=>draw(a)>draw(b)?a:b; const w45=g(o[3],o[4]), w36=g(o[2],o[5]); [o[0],o[1],w45,w36].forEach(x=>res[x].semi++); const f1=g(o[0],w45), f2=g(o[1],w36); res[f1].final++; res[f2].final++; const ch=g(f1,f2); res[ch].title++; if(ch in won){if(won[ch])cond[ch].wt++; else cond[ch].lt++;}}
  }
  // clinch / elimination (ties broken by points, so ties count as not yet decided)
  const cur=list.slice().sort((a,b)=>(b.w-a.w)||(b.pf-a.pf));
  const maxW=t=>t.w+t.t/2+remaining[t.id].length;
  const status={};
  list.forEach(t=>{const others=list.filter(o=>o!==t), w=t.w+t.t/2;
    const canPass=others.filter(o=>maxW(o)>=w).length, surelyAhead=others.filter(o=>o.w+o.t/2>maxW(t)).length;
    const st={clinched:canPass<=po-1, bye:canPass<=1, elim:surelyAhead>=po};
    const out=cur[po], inLast=cur[po-1];
    if(!st.clinched&&!st.elim){
      const idx=cur.indexOf(t);
      if(idx<po&&out){ st.magic=Math.max(1, G+1-w-(out.l+out.t/2)); }
      else if(inLast){ st.gb=((inLast.w-t.w)+(t.l-inLast.l))/2; }
    }
    status[t.id]=st;});
  const sos={}; list.forEach(t=>{const r=remaining[t.id]; sos[t.id]=r.length?avg(r.map(o=>model[o.id].mu)):NaN;});
  // power rankings at a given week
  const powerAt=wk=>{const rows=list.map(t=>{const gs=sc[t.id].filter(x=>x.wk<=wk); if(!gs.length) return {t,score:0};
      const w=gs.filter(x=>x.r==='W').length+gs.filter(x=>x.r==='T').length/2, wp=w/gs.length;
      let apw=0,apn=0; gs.forEach(x=>{const k=S.y+'-'+x.wk; (weekly[k]||[]).forEach(o=>{if(o.t!==t){apn++; if(x.s>o.s)apw++; else if(x.s===o.s)apw+=.5;}});});
      const ap=apn?apw/apn:.5; const l3=gs.slice(-3), lgW=avg(reg.filter(g=>g.wk<=wk&&g.wk>wk-3).flatMap(g=>[g.hs,g.as]));
      const form=avg(l3.map(x=>x.s))/lgW;
      return {t,wp,ap,form,score:.35*wp+.35*ap+.3*(.5+(form-1)*2)};});
    rows.sort((a,b)=>b.score-a.score); rows.forEach((r,i)=>r.rank=i+1); return rows;};
  const pNow=powerAt(lastWk), pPrev=lastWk>1?powerAt(lastWk-1):pNow;
  pNow.forEach(r=>{const p=pPrev.find(x=>x.t===r.t); r.move=p?p.rank-r.rank:0;});
  // rank by week
  const rankByWeek=[]; for(let w=1;w<=lastWk;w++){ const W={},PF={}; list.forEach(t=>{W[t.id]=0;PF[t.id]=0;});
    reg.filter(g=>g.wk<=w).forEach(g=>{PF[g.ht.id]+=g.hs; PF[g.at.id]+=g.as; if(!g.tie&&g.wt===g.ht)W[g.ht.id]++; else if(!g.tie&&g.wt===g.at)W[g.at.id]++; else {W[g.ht.id]+=.5;W[g.at.id]+=.5;}});
    const o=list.map(t=>t.id).sort((x,y)=>W[y]-W[x]||PF[y]-PF[x]); rankByWeek.push(Object.fromEntries(o.map((id,i)=>[id,i+1])));}
  NOWM={powerWeeks: Array.from({length:lastWk},(_,i)=>i===lastWk-1?pNow:powerAt(i+1)),S,list,reg,po,G,lastWk,sc,model,up,remaining,winP,tm,LW,live,LIVEW,LV:liveOK?LV:null,res,N,status,sos,pNow,rankByWeek,lgM,cond,nxW};
  return NOWM;
}
function muCardG(g,seasonOnly=false,playoffCompact=false){const NM=nowModel(), winP=NM.winP, sc=NM.sc; const form=t=>sc[t.id].slice(-3).map(x=>x.r).join('');
const a=g.ht,b=g.at, pa=winP(a,b,g.wk), h=C[a.m].h2h[b.m]; const fav=pa>=.5?a:b, fp=Math.max(pa,1-pa);
    let hist='First meeting'; if(h&&h.n){const lead=h.w>h.l?`${M[a.m].short} leads ${h.w}-${h.l}${h.t?'-'+h.t:''}`:h.l>h.w?`${M[b.m].short} leads ${h.l}-${h.w}${h.t?'-'+h.t:''}`:`Tied ${h.w}-${h.l}`; const L=h.list[h.list.length-1]; const lw=L.r==='W'?a.m:b.m;
      hist=`${lead} all-time · last met ${L.y} Wk ${L.wk}, ${esc(M[lw].short)} won ${f2(Math.max(L.ms,L.os))}-${f2(Math.min(L.ms,L.os))}`;}
    const fresh=NM.LIVEW===g.wk&&NM.live[a.id]&&NM.live[b.id], cache=mcFeed(a,b,g.wk);
    const La=fresh?NM.live[a.id]:cache?.a, Lb=fresh?NM.live[b.id]:cache?.b, isLive=!!(La&&Lb), done=isLive&&!!(fresh?La.final&&Lb.final:cache?.final);
    const started=isLive&&[La,Lb].some(t=>t.pts!==0||t.pl?.some(p=>p.st>0));
    const gameStatus=done?(La.pts===Lb.pts?'Awaiting Tiebreaker':'Final'):!isLive||!started?'Upcoming':fresh?'Live':'Last Verified';
    if(isLive&&h&&h.n) hist=h.w>h.l?`Series: ${esc(M[a.m].short)} ${h.w}-${h.l}${h.t?'-'+h.t:''}`:h.l>h.w?`Series: ${esc(M[b.m].short)} ${h.l}-${h.w}${h.t?'-'+h.t:''}`:`Series: tied ${h.w}-${h.l}`;
    if(seasonOnly){
      const prior=curS.games.filter(x=>x.wk<g.wk&&[x.ht,x.at].includes(a)&&[x.ht,x.at].includes(b));
      hist=prior.length?prior.map(x=>'W'+x.wk+' · '+(x.tie?'Tie':esc(M[x.win].short)+' won')+' '+f2(x.ws)+'–'+f2(x.ls)).join(' · '):'First Meeting This Season';
    }
    const nSt=t=>{const r=window.LINEUPS&&LINEUPS.teams&&LINEUPS.teams[t.id]; return r&&r.length?r.length:9;};
    const dots=(L,t)=>{const n=nSt(t),k=Math.min(n,L.left||0);return `<span class="mr-remaining" title="${k} of ${n} players left"> · ${k} Left</span>`;};
    const row=(t,L,O)=>{const lead=isLive?L.pts>O.pts:false, T=NM.tm(t,g.wk);
      const right=isLive?`<div class="mr-score num ${lead?'lead':''}">${f2(L.pts)}</div><div class="mr-proj">${done?'Final':`proj ${f1(fresh?L.proj:T.mu)}`}${done?'':(seasonOnly?' · '+L.left+' left':' '+dots(L,t))}</div>`
        :`<div class="mr-pre num">${f1(T.mu)}</div><div class="mr-proj">projected</div>`;
      return `<div class="mr-row"><div class="mr-team">${tlogo(t,28)}<div class="mr-tx"><b class="mr-name" title="${esc(t.n)}">${seasonOnly||playoffCompact?"#"+t.seed+" ":""}${esc(t.n)}</b><div class="sub mr-own">${mlink(t.m)}${isLive?(seasonOnly?' · '+rec(t.w,t.l,t.t):''):` · ${rec(t.w,t.l,t.t)} · ${f1(t.ppg)} PPG · ${form(t)||'–'}`}</div></div></div><div class="mr-right">${right}</div></div>`;};
    const wpc=p=>cupPct(p);
    const liveTag=`<div class="mr-top"><span class="pill ${gameStatus==='Live'?'p-live':'p-po'}">${gameStatus}</span></div>`;
    const bar=done?'':`<div class="mr-bar">${(seasonOnly||playoffCompact)?`<div class="pm-odds-label">${done?"Final Score":fresh&&started?"Live Win Probability":"Pregame Win Probability"}</div>`:""}<div class="mr-bl"><span class="${pa>=.5?'lead':''}">${esc(M[a.m].short)} ${wpc(pa)}</span><span class="${pa<.5?'lead':''}">${wpc(1-pa)} ${esc(M[b.m].short)}</span></div><div class="mr-track"><i class="${pa>=.5?'lead':''}" style="width:${pa*100}%"></i><i class="${pa<.5?'lead':''}" style="width:${(1-pa)*100}%"></i></div></div>`;
    const go=`matchup-${a.id}-${b.id}`;
    return `<div class="mu mu2 mu-click" role="link" tabindex="0" aria-label="Matchup preview: ${esc(a.n)} vs ${esc(b.n)}" onclick="if(!event.target.closest('a'))location.hash='${go}'" onkeydown="if(event.key==='Enter')location.hash='${go}'">${liveTag}${row(a,La,Lb)}${row(b,Lb,La)}${bar}<div class="mr-foot"><span class="sub">${hist}</span><span class="mr-go">›</span></div></div>`;}
function vNow(){
  const S=curS,NM=nowModel(),{list,sc,reg,lastWk,G,rankByWeek,powerWeeks}=NM;
  const [,page='overview',arg]=location.hash.split('/');
  const pending=fxGames(),current=pending.length?Math.min(...pending.map(g=>g.wk)):Math.max(1,...S.games.map(g=>g.wk));
  const stage=w=>w>G?roundName(w-G-1,3):'Regular Season';
  const selected=+arg>=1&&+arg<=G+3&&Number.isInteger(+arg)?+arg:current;
  const tabs={overview:'Overview',matchups:'Matchups',standings:'Standings',power:'Power Rankings',stats:'Statistics',awards:'Weekly Awards',moves:'Transactions'};
  const nav=(items,key,prefix)=>`<nav class="dsNav" aria-label="${prefix?'View':'Season Sections'}">${Object.entries(items).map(([k,v])=>`<a href="#now${prefix}/${k}" ${key===k?'aria-current="page"':''}>${v}</a>`).join('')}</nav>`;
  const card=(title,body,link='')=>`<section class="card"><div class="head"><h3>${title}</h3>${link}</div>${body}</section>`;
  const note=s=>`<p class="note">${s}</p>`;
  const link=(to,s)=>`<a class="chip" href="#${to}">${s} ›</a>`;
  const name=t=>`<span class="tl-row">${tlogo(t,26)}<span><b>${esc(t.n)}</b><span class="sub" style="display:block">${mlink(t.m)}${!NM.up.length&&page!=='moves'?` <span class="ds-status ${t.seed<=2?'bye':t.seed<=S.po?'in':'out'}">${t.seed<=2?'Bye':t.seed<=S.po?'Playoffs':'Out'}</span>`:''}</span></span></span>`;
  const short=t=>esc(M[t.m].short);
  const refresh=livePage()&&!S.complete&&pending.length&&LINEUPS.y===CUR&&LINEUPS.wk===current;
  const header=`<div class="ds"><style>
.ds .head{margin-bottom:14px;align-items:center}
.dsNav{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 16px}
.dsNav a{padding:9px 13px;font-size:13px;font-weight:700;color:var(--ink);background:var(--soft);border-radius:9px;text-decoration:none;white-space:nowrap}
.dsNav a:hover{box-shadow:inset 0 0 0 1px var(--accent)}
.dsNav a[aria-current]{background:var(--ink);color:var(--bg)}
.dsFeed{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ds .mu-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,310px),1fr))}
.ds .mu{min-width:0;color:var(--ink);text-decoration:none}
.ds .tiles{grid-template-columns:repeat(auto-fit,minmax(min(100%,175px),1fr))}
.ds .tl-row{max-width:220px;white-space:normal}
.ds .tl-row b{overflow-wrap:anywhere}
.ds .labtable td{white-space:nowrap}
.ds .labtable td:first-child{position:sticky;left:0;background:var(--soft);z-index:1}
.dsBin{display:grid;grid-template-columns:105px 1fr 34px;align-items:center;font-size:14px;gap:10px;padding:4px}
.dsBin meter{width:100%;height:24px}
.ds .mr-proj{font-size:12px}
.ds select{max-width:100%}@media(max-width:640px){.ds .tiles{grid-template-columns:repeat(2,minmax(0,1fr))}
.ds .tl-row{max-width:134px}
.ds .tl-row img,.ds .tl-row .crest{display:none}
.dsNav a{padding:9px 10px;font-size:12px}
.ds .mr-row{flex-wrap:wrap}
.ds .mr-name{white-space:normal;overflow-wrap:anywhere}
.ds .mr-team{min-width:115px}
.ds .tile .v{font-size:20px}}
</style><div class="head"><div><h2>${CUR} Season${S.complete?' Recap':''}</h2><p class="lede">${S.complete?'Champion · '+esc(S.champ.n):`Week ${page==="matchups"?selected:current} · ${stage(page==="matchups"?selected:current)}`}</p></div>
  <div class="dsFeed"><span class="sub">${refresh?scoreLabel():'Updated '+stamp(DATA.U)}</span>
  ${refresh?'<button class="xbtn" onclick="checkScores(this)">Refresh Scores</button><small role="status" id="feedmsg"></small>':''}</div></div>
  ${nav(tabs,page,'')}`;
  const stand=list.slice().sort((a,b)=>a.seed-b.seed);
  const wkData=window.WEEKS?.y===CUR?WEEKS.weeks:{};
  const weekLinks=w=>`<select aria-label="Select Week" onchange="location.hash='now/matchups/'+this.value">${Array.from({length:G+3},(_,i)=>`<option value="${i+1}" ${i+1===w?'selected':''}>Week ${i+1} · ${stage(i+1)}</option>`).join('')}</select>`;
  function matchups(w){
    const results=S.games.filter(g=>g.wk===w),future=pending.filter(g=>g.wk===w);
    const row=(t,s,o,won)=>`<div class="mr-row"><div class="mr-team">${tlogo(t,28)}<div class="mr-tx"><b class="mr-name">${esc(t.n)}</b><div class="sub">${short(t)}</div></div></div><strong class="mr-score num ${won?'lead':''}">${f2(s)}</strong></div>`;
    const games=results.map(g=>`<a class="mu mu2 mu-click" href="#game-${w}-${g.ht.id}-${g.at.id}">${row(g.ht,g.hs,g.as,!g.tie&&g.wt===g.ht)}${row(g.at,g.as,g.hs,!g.tie&&g.wt===g.at)}<div class="mr-foot"><span class="sub">Final · ${g.tie?'Tie':g.tb?esc(M[g.win].short)+' Wins Tiebreaker':f2(g.margin)+' Point Margin'}</span>Box Score ›</div></a>`).join('')+future.map(g=>muCardG(g,true)).join('');
    const byes=w===G+1&&stand.length&&S.po===6?note(`First-Round Byes · ${stand.slice(0,2).map(t=>esc(t.n)).join(' and ')}`):'';
    return card(`Week ${w} Matchups`,(games?`<div class="mu-grid">${games}</div>`:note('Matchups will appear when the teams are set.'))+byes+(w>G?link('playoffs','View Playoff Bracket'):''),weekLinks(w));
  }
  const weeks=Array.from({length:lastWk},(_,i)=>i+1);
  const efficiency=(t,w)=>{const opt=wkData[w]?.[t.id]?.opt,p=sc[t.id].find(x=>x.wk===w);return opt>0&&p?p.s/opt*100:null};
  const data=stand.map(t=>{
    const games=sc[t.id],points=games.map(x=>x.s),form=games.map(x=>x.r).join('');
    const run=c=>Math.max(0,...(form.match(new RegExp(c+'+','g'))||[]).map(x=>x.length));
    const ranks=powerWeeks.map(a=>a.find(r=>r.t===t).rank);
    const valid=games.filter(x=>efficiency(t,x.wk)!=null);
    return {...t,team:t,record:rec(t.w,t.l,t.t),last3:form.slice(-3),last5:form.slice(-5),streak:(form.at(-1)||'')+(form.match(/(.)\1*$/)?.[0].length||0),
      high:Math.max(...points),low:Math.min(...points),spread:sd(points),diff:t.pf-t.pa,winRun:run('W'),lossRun:run('L'),
      sos:avg(games.map(x=>x.op.wp)),eff:valid.length?100*sum(valid.map(x=>x.s))/sum(valid.map(x=>wkData[x.wk][t.id].opt)):null,
      rank:ranks.at(-1),prev:ranks.at(-2),move:ranks.length>1?ranks.at(-2)-ranks.at(-1):0,best:Math.min(...ranks),worst:Math.max(...ranks)};
  });
  const fmtPct=v=>v==null?'–':f1(v)+'%',delta=v=>v>0?`<span class="pos">▲ ${v}</span>`:v<0?`<span class="neg">▼ ${-v}</span>`:'–';
  const col=(k,label,fn,asc=false)=>({k,label,asc,r:k!=='team',pin:k==='team',f:r=>fn?fn(r[k]):esc(r[k]??'–')});
  const team=col('team','Team',name,true);team.sv=r=>r.n;
  const seed=col('seed','#',null,true),record={...col('record','W-L'),sv:r=>r.wp},pf=col('pf','PF',f2),pa=col('pa','PA',f2),eff=col('eff','Efficiency',fmtPct);
  function standings(brief){
    const views={standard:[seed,team,record,col('wp','Win %',pct),pf,pa,col('ppg','PPG',f2),col('streak','Streak'),col('last5','Last 5')],
      advanced:[seed,team,{...col('ap','All-Play',v=>`${+v.w.toFixed(1)}-${+v.l.toFixed(1)}`),sv:r=>r.apPct},col('xw','Expected Wins',f2),col('luck','Luck',v=>sgn(v,2)),col('sos','Opponent Win %',pct),col('diff','Differential',v=>sgn(v,2)),eff],
      performance:[seed,team,col('last3','Last 3'),col('last5','Last 5'),col('streak','Streak'),col('high','High',f2),col('low','Low',f2),col('spread','Std. Dev.',f2,true)]};
    const key=Object.hasOwn(views,arg)?arg:'standard';
    const help={standard:'Teams are ordered by regular-season seed. Form runs from oldest to newest.',advanced:'Expected wins use all-play win percentage. Luck measures wins above expectation. Efficiency compares starter points with the optimal lineup.',performance:'A lower standard deviation means more consistent weekly scoring.'};
    return card('Regular Season Standings',(brief?'':nav({standard:'Standard',advanced:'Advanced',performance:'Performance'},key,'/standings'))+table('dsStand',brief?[seed,team,record,pf,pa,col('streak','Streak')]:views[key],data,'seed','asc')+(!brief?note(help[key]):''),brief?link('now/standings','Full Standings'):'');
  }
  function chart(mode){
    const colors=['#c8102e','#4682b4','#b8860b','#1f8a4c','#9467bd','#e07b00','#2a7fbf','#9aa3b8','#d6457a','#739428','#00a3a3','#8a5a2b'];
      const legend=items=>`<div class="legend">${items.map(([c,l])=>`<span style="--c:${c}">${l}</span>`).join('')}</div>`;
    const lines=stand.map((t,i)=>({name:M[t.m].short,color:colors[i],w:2,pts:weeks.map((w,j)=>[w,mode==='power'?powerWeeks[j].find(r=>r.t===t).rank:mode==='scores'?sc[t.id].find(x=>x.wk===w)?.s:rankByWeek[j][t.id],t.n])}));
    return legend(lines.map(x=>[x.color,x.name]))+lineChart({xs:weeks,series:lines,...(mode==='scores'?{}:{yMin:1,yMax:list.length,invert:true,yTicks:list.map((_,i)=>i+1)})});
  }
  function power(){
    return card('Power Rankings',table('dsPower',[col('rank','#',null,true),team,col('prev','Previous'),col('move','Move',delta),col('best','Best'),col('worst','Worst'),record],data,'rank','asc')+note('35% win percentage, 35% all-play win percentage and 30% recent scoring relative to the league over the last three weeks.'))+card('Power Rankings By Week',chart('power'));
  }
  function leaders(){
    const pairs=[['pf','Most Points','Fewest Points'],['high','Highest Score'],['low',null,'Lowest Score'],['winRun','Longest Win Streak'],['lossRun','Longest Losing Streak'],['sos','Toughest Schedule','Easiest Schedule'],['luck','Luckiest','Unluckiest'],['spread','Least Consistent','Most Consistent']];
    const tile=(label,val,who)=>`<div class="tile"><div class="k">${label}</div><div class="v num">${val}</div><div class="sub">${who}</div></div>`;
    const tiles=pairs.map(([k,...labels])=>labels.map((label,i)=>{
      if(!label)return '';
      const v=(i?Math.min:Math.max)(...data.map(r=>r[k]));
      return tile(label,k==='sos'?pct(v):k.endsWith('Run')?v:k==='luck'?sgn(v,2):f2(v),data.filter(r=>r[k]===v).map(short).join(', '));
    }).join('')).join('');
    const gs=reg.filter(g=>!g.tie).sort((a,b)=>a.margin-b.margin);
    return card('Regular Season Leaders',`<div class="tiles">${tiles}${gs.length?[gs.at(-1),gs[0]].map((g,i)=>tile(i?'Closest Game':'Biggest Blowout',f2(g.margin),`${esc(M[g.win].short)} over ${esc(M[g.lose].short)} · W${g.wk}`)).join(''):''}</div>`+note('Schedule strength uses opponent win percentage. Consistency uses scoring standard deviation. Luck is measured in wins.'));
  }
  function stats(){
    const views={leaders:'Leaders',standings:'Standings By Week',scores:'Scoring By Week',teams:'Team Stats',schedule:'Schedule Luck',projections:'Projection Accuracy',distribution:'Score Distribution'};
    const k=Object.hasOwn(views,arg)?arg:'leaders';
    const body=()=>{switch(k){
      case 'leaders':return leaders();
      case 'standings':case 'scores':return card(views[k],chart(k));
      case 'schedule':return schedGrid(S);
      case 'projections':return scorecard()||note('No projections recorded yet.');
      case 'teams':return card('Team Stats',table('dsStats',[team,pf,pa,col('diff','Differential',v=>sgn(v,2)),col('sos','Opponent Win %',pct),col('spread','Std. Dev.',f2,true),eff],data,'pf','desc'));
      case 'distribution':{
        const values=reg.flatMap(g=>[g.hs,g.as]),start=Math.floor(Math.min(...values)/10)*10;
        let rows='';
        for(let lo=start;lo<=Math.max(...values);lo+=10){const count=values.filter(v=>v>=lo&&v<lo+10).length;
          rows+=`<div class="dsBin"><span>${lo}–${lo+9}.99</span><meter min="0" max="${values.length}" value="${count}"></meter><b>${count}</b></div>`}
        return card('Weekly Team Scores',rows+note(`${values.length} scores through Week ${lastWk}.`));
      }
    }};
    return nav(views,k,'/stats')+body();
  }
  function awards(){
    const probs=histProbs().filter(x=>x.y===CUR&&!x.favWon);
    const rows=weeks.slice().reverse().map(w=>{
      const games=reg.filter(g=>g.wk===w&&!g.tie).sort((a,b)=>a.margin-b.margin);
      const scores=data.flatMap(t=>sc[t.id].filter(x=>x.wk===w).map(x=>({t,s:x.s,eff:efficiency(t,w)}))).sort((a,b)=>a.s-b.s);
      const managers=scores.filter(x=>x.eff!=null).sort((a,b)=>a.eff-b.eff);
      const upset=probs.filter(x=>x.wk===w).sort((a,b)=>b.p-a.p)[0];
      const best=(arr,key,fmt=f2)=>arr.length?arr.filter(x=>Math.abs(x[key]-arr[0][key])<.00001).map(x=>short(x.t)).join(', ')+' · '+fmt(arr[0][key]):'–';
      const win=games.map(g=>({t:S.list.find(t=>t.m===g.win),s:g.ws})).sort((a,b)=>a.s-b.s);
      const loss=games.map(g=>({t:S.list.find(t=>t.m===g.lose),s:g.ls})).sort((a,b)=>b.s-a.s);
      const margin=g=>g?`<a href="#game-${w}-${g.ht.id}-${g.at.id}">${esc(M[g.win].short)} +${f2(g.margin)}</a>`:'–';
      return [`<a href="#now/matchups/${w}">W${w}</a>`,best(scores.slice().reverse(),'s'),best(scores,'s'),margin(games.at(-1)),margin(games[0]),best(win,'s'),best(loss,'s'),upset?esc(M[upset.dogM].short)+' · '+fmtPct((1-upset.p)*100):'–',best(managers.slice().reverse(),'eff',fmtPct),best(managers,'eff',fmtPct)];
    });
    return card('Weekly Awards',listTable('Week|Highest Score|Lowest Score|Biggest Blowout|Closest Game|Luckiest Win|Unluckiest Loss|Biggest Upset|Best Manager|Worst Manager',rows)+note('Luckiest win and unluckiest loss use the lowest winning and highest losing scores. Manager awards use lineup efficiency. Upsets show the winner’s estimated pregame chance from Week 4 onward.'));
  }
  function moves(){
    const adds=[...new Map(HIST.A.filter(a=>a[0]===CUR).sort((a,b)=>a[5]-b[5]).map(a=>[a[2]+'-'+a[3],a])).values()].sort((a,b)=>b[5]-a[5]),trades=HIST.T.map((x,i)=>({x,i})).filter(({x})=>x[0]===CUR);
    const rows=HIST.AC.filter(a=>a[0]===CUR).sort((a,b)=>b[2]-a[2]).map(([,id,n,cost])=>{
      const picks=adds.filter(a=>a[2]===id);
      return [name(S.teams[id]),n,'$'+cost,f2(sum(picks.map(a=>a[5]))),picks.length?playerLink(picks[0][3]):'–'];
    });
    return card('Manager Activity',listTable('Team|Adds|FAAB Spent|Starter Points From Adds|Best Pickup',rows))+card('Top Pickups',listTable('Player|Team|Week|FAAB|Starter Points',adds.slice(0,10).map(a=>[playerLink(a[3]),short(S.teams[a[2]]),a[1],'$'+a[4],f2(a[5])])) )+card('Trade Tracker',trades.length?trades.map(({x,i})=>link('trees/'+i,`Week ${x[1]} · ${esc(x[2])}`)).join(' '):note(`No ${CUR} trades recorded.`));
  }
  const overview=()=>matchups(current)+standings(true)+(NM.up.length?playoffPicture()+projStandings():'')+leaders();
  const pages={overview,matchups:()=>matchups(selected),standings:()=>standings(false),power,stats,awards,moves};
  return header+(!lastWk&&page!=='moves'?matchups(selected):(Object.hasOwn(pages,page)?pages[page]:overview)())+'</div>';
}

// ----- footer -----
function renderFooter(){
  const f=document.getElementById('foot'); if(!f) return;
  const iso=DATA.U||window.__LM; let when='';
  if(iso){const d=new Date(iso); if(!isNaN(d)) when=d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});}
  const lastWk=curS.games.filter(g=>!g.po).reduce((m,g)=>Math.max(m,g.wk),0);
  f.innerHTML=`<span><b>BVFFB</b> · Bella Vista Fantasy Football · Est. ${YEARS[0]}</span><span>${when?`Updated ${when} · `:''}${curS.complete?`${CUR} season complete`:`${CUR} through Week ${lastWk}`} · Data from ESPN${window.LIVE&&window.LIVE.U?` · ${scoreLabel()}`:''} · <a href="https://github.com/carthur010/BVFFB">GitHub</a></span>`;
}
function staleBanner(){
  // goes by data/status.json, which the refresh job writes after every run: ok = last good pull, fail = last failed run
  const S=window.STATUS; if(!S||!S.ok) return ''; const ok=new Date(S.ok); if(isNaN(ok)) return '';
  const fail=S.fail?new Date(S.fail):null, day=d=>d.toLocaleDateString('en-US',{month:'short',day:'numeric'});
  const runs='Check the refresh runs on <a href="https://github.com/carthur010/BVFFB/actions" target="_blank" rel="noopener">GitHub</a>.';
  if(fail&&!isNaN(fail)&&fail>ok) return `<div class="stale"><b>Heads up:</b> the data refresh on ${day(fail)} failed${S.why?` (${esc(S.why)})`:''}, so the site is showing the last good pull from ${day(ok)}. ${runs}</div>`;
  // no failure on record, but no good pull for days in season: the refresh isn't running at all
  const days=(Date.now()-ok)/864e5, mo=new Date().getMonth(); if(curS.complete||days<4||(mo>1&&mo<8)) return '';
  return `<div class="stale"><b>Heads up:</b> no data refresh has run since ${day(ok)}. ${runs}</div>`;
}
function wireTheme(){
  const b=document.getElementById('theme-btn'); if(!b||b.dataset.w) return; b.dataset.w=1;
  const cur=()=>{const a=document.documentElement.getAttribute('data-theme'); if(a) return a; return window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';};
  const paint=()=>{const d=cur()==='dark'; b.textContent=d?'☀':'☾'; b.setAttribute('aria-label',d?'Switch to light mode':'Switch to dark mode');};
  b.onclick=()=>{const next=cur()==='dark'?'light':'dark'; document.documentElement.setAttribute('data-theme',next); try{localStorage.setItem('bvffb-beta-theme',next);}catch(e){} paint();};
  paint();
}
function wireHeader(){ wireTheme();
  const btn=document.getElementById('search-btn'), hdr=document.querySelector('header.top'); if(!btn||btn.dataset.wired) return; btn.dataset.wired='1';
  btn.onclick=()=>{const open=hdr.classList.toggle('s-open'); btn.setAttribute('aria-expanded',open); if(open) setTimeout(()=>document.getElementById('q').focus(),0);};
  document.addEventListener('click',e=>{ if(hdr.classList.contains('s-open')&&!e.target.closest('.search')&&!e.target.closest('#search-btn')) {hdr.classList.remove('s-open'); btn.setAttribute('aria-expanded','false');}});
  window.addEventListener('hashchange',()=>{hdr.classList.remove('s-open'); btn.setAttribute('aria-expanded','false'); const on=document.querySelector('#tabs a.on'); if(on&&on.scrollIntoView) on.scrollIntoView({block:'nearest',inline:'center'});});
}
// ----- playoff bracket for the live season (after the regular season ends) -----
function bracketState(){
  const S=curS; if(S.complete||S.po!==6) return null;
  const regDone=!(S.upcoming||[]).length&&S.games.filter(g=>!g.po).reduce((m,g)=>Math.max(m,g.wk),0)>=S.reg; if(!regDone) return null;
  const seeds=S.list.filter(t=>t.seed<=6).sort((a,b)=>a.seed-b.seed); if(seeds.length<6) return null; const sd=n=>seeds[n-1];
  const po=S.games.filter(g=>g.po), find=(a,b)=>a&&b?po.find(g=>!g.tie&&((g.ht===a&&g.at===b)||(g.ht===b&&g.at===a))):null;
  const winner=g=>g&&!g.tie?g.wt:null;
  const q1=find(sd(4),sd(5)), q2=find(sd(3),sd(6)), s1a=sd(1), s1b=winner(q1), s2a=sd(2), s2b=winner(q2), s1=find(s1a,s1b), s2=find(s2a,s2b), fa=winner(s1), fb=winner(s2), fin=find(fa,fb);
  return {S,seeds,sd,q1,q2,s1,s2,fin,s1a,s1b,s2a,s2b,fa,fb,winner,wks:[S.reg+1,S.reg+2,S.reg+3]};
}
let BSIM=null;
function bracketSim(){
  if(BSIM) return BSIM;
  const B=bracketState(); if(!B)return null;
  // Enumerate the same weighted outcomes used by official championship odds.
  const dist=cpDist([]), res={}, cond={}, pairs={};
  B.seeds.forEach(t=>{res[t.id]={final:0,title:0,semi:0};cond[t.id]={w:0,wt:0,l:0,lt:0};});
  const fixed=cpPreset(B);
  for(const {seq:q,p} of dist){
    [B.sd(1),B.sd(2),q[0],q[1]].forEach(t=>res[t.id].semi+=p);
    [q[2],q[3]].forEach(t=>res[t.id].final+=p);
    res[q[4].id].title+=p;
    const key=q[2].id+'-'+q[3].id, pair=pairs[key]=pairs[key]||{n:0,a:0};
    pair.n+=p;if(q[4]===q[2])pair.a+=p;
    const seen=new Set();
    cpPairs(B,q.map(t=>t.id)).forEach((teams,i)=>{
      if(fixed[i])return;
      teams.forEach(t=>{if(!t||seen.has(t.id))return;seen.add(t.id);const c=cond[t.id];
        if(t===q[i]){c.w+=p;if(t===q[4])c.wt+=p;}else{c.l+=p;if(t===q[4])c.lt+=p;}
      });
    });
  }
  BSIM={N:1,outcomes:dist.length,res,cond,pairs,B};return BSIM;
}
function liveBracket(){
  const B=bracketState(); if(!B) return '';
  const {sd,q1,q2,s1,s2,fin,s1a,s1b,s2a,s2b,fa,fb,winner,wks}=B, NM=nowModel(), BS=bracketSim();
  const box=(a,b,g,wk,isF)=>{const pa=!g&&a&&b?NM.winP(a,b,wk):null;
    const L=!g&&a&&b&&NM.LIVEW===wk&&NM.live[a.id]&&NM.live[b.id]?NM.live:null;
    const row=(t,p)=>{ if(!t) return `<div><span class="sd"></span><span class="tn sub">TBD</span><span></span></div>`; const s=g?(g.ht===t?g.hs:g.as):L?L[t.id].pts:null, w=g&&winner(g)===t;
      return `<div class="${w?'w':''}"><span class="sd">${t.seed}</span><span class="tn">${esc(t.n)}<span class="sub">${esc(M[t.m].short)}</span></span><span class="num sc">${s!=null?f2(s):p!=null?`<span class="${p>=.5?'better':'sub'}">${f0(p*100)}%</span>`:''}</span>${w&&isF?'<span class="pill p-champ">Champion</span>':''}</div>`;};
    return `<div class="match2 ${isF?'final':''}">${row(a,pa)}${row(b,pa==null?null:1-pa)}${pa!=null?`<a class="bk-link" href="#matchup-${a.id}-${b.id}">${L?`● Live · ${f0(pa*100)}% / ${f0((1-pa)*100)}% · `:''}Matchup ›</a>`:g?`<a class="bk-link" href="#game-${g.y}-${g.wk}-${g.ht.id}">Recap ›</a>`:''}</div>`;};
  const odds=BS?B.seeds.slice().sort((x,y)=>BS.res[y.id].title-BS.res[x.id].title).map(t=>{const r=BS.res[t.id], p=r.title/BS.N;
    return `<div class="tile"><div class="k">${t.seed} · ${esc(M[t.m].short)}</div><div class="v num">${p>=.9995?'Champ':p<=0?'Out':f0(p*100)+'%'}</div><div class="sub">final ${f0(r.final/BS.N*100)}%</div></div>`;}).join(''):'';
  return `<div class="card"><div class="head" style="margin-bottom:12px"><h3>${CUR} Playoff Bracket</h3><span class="sub">Byes: ${esc(sd(1).n)} (1), ${esc(sd(2).n)} (2)</span></div><div class="bracket2">
    <div class="round2"><h4>Quarterfinals<span class="sub"> · Week ${wks[0]}</span></h4>${box(sd(4),sd(5),q1,wks[0])}${box(sd(3),sd(6),q2,wks[0])}</div>
    <div class="round2"><h4>Semifinals<span class="sub"> · Week ${wks[1]}</span></h4>${box(s1a,s1b,s1,wks[1])}${box(s2a,s2b,s2,wks[1])}</div>
    <div class="round2"><h4>Championship<span class="sub"> · Week ${wks[2]}</span></h4>${box(fa,fb,fin,wks[2],true)}</div></div>
    ${odds&&!fin?`<div class="mx-lbl">Title odds</div><div class="tiles">${odds}</div><p class="note">${BS.outcomes} weighted outcomes for the rest of the bracket${NM.LW!=null&&[[q1,0],[q2,0],[s1,1],[s2,1],[fin,2]].some(x=>!x[0]&&wks[x[1]]===NM.LW)?`, using this week's lineups for Week ${NM.LW}`:''}.</p>`:''}</div>`;
}

// Title Case for card subtitles ("Seeds Locked · Chance to Reach Each Round")
function titleCaseSubs(html){const small=new Set(['a','an','and','as','at','but','by','for','in','of','on','or','the','to','vs','via','per','with','from']);
  const tc=txt=>txt.replace(/[A-Za-z][\w'’-]*/g,(w,i)=>{if(txt[i-1]==='&'||txt[i-1]==='#') return w; const lw=w.toLowerCase(); if(i>0&&small.has(lw)&&!/[·:]\s*$/.test(txt.slice(0,i))) return lw; return w.split('-').map(x=>/^[a-z]/.test(x)?x[0].toUpperCase()+x.slice(1):x).join('-');});
  const re=/<\/h3>\s*<span class="sub">/g; let out='', last=0, m;
  while((m=re.exec(html))){const st=m.index+m[0].length; let d=1, k=st; const tag=/<(\/?)span\b[^>]*>/g; tag.lastIndex=st; let t;
    while(d>0&&(t=tag.exec(html))){d+=t[1]?-1:1; k=t.index;} if(d>0) break;
    const inner=html.slice(st,k), fixed=inner.trim().toLowerCase()==='vs'?inner:inner.split(/(<[^>]+>)/).map(x=>x.startsWith('<')?x:tc(x)).join('');
    out+=html.slice(last,st)+fixed; last=k; re.lastIndex=k;}
  return out+html.slice(last);}
// ---------- playoffs tab ----------

// Postseason workspace. Results, user picks and random draws remain separate.
const cupIcon=`<svg width="36" height="42" viewBox="0 0 48 56" aria-hidden="true" fill="currentColor"><path d="M12 5h24v10q0 14-10 18v7h7v4H15v-4h7v-7Q12 29 12 15ZM8 9H2q0 17 13 19l-3-5q-6-3-6-10h2zm32 0h6q0 17-13 19l3-5q6-3 6-10h-2zM10 47h28v5H10z"/><path fill="#17233f" d="m24 10 2 5 6 .3-4.6 3.7 1.4 5.7L24 21.4l-4.8 3.3 1.4-5.7-4.6-3.7 6-.3z"/></svg>`;
const cupGames=GAMES.filter(g=>g.po&&!g.tie), titleGames=DONE.map(y=>SEASONS[y].final).filter(Boolean);
const cupName=t=>named(t.m), cupPct=p=>!Number.isFinite(p)?'–':p<=0?'0%':p>=1-1e-12?'100%':p<.001?'<0.1%':p>.999?'>99.9%':(p*100).toFixed(1)+'%';
const cupTitle=t=>C[t.m].titles.length;
const cupStars=t=>cupTitle(t)?`<span class="cpStars" title="${cupTitle(t)} championships" aria-label="${cupTitle(t)} championships">${'★'.repeat(cupTitle(t))}</span>`:'';
const cupKey='bvffb-beta-cup-'+CUR;
let cupSaved=[],cupDraw=null,cupTrack='',cupToast='',cupTimer,cpWide=false,cpQuery='',cpTeam='',cpResults=[];
try{const a=JSON.parse(localStorage.getItem(cupKey));if(Array.isArray(a))cupSaved=a.filter(x=>typeof x?.name==='string'&&Array.isArray(x.ids)).slice(0,20)}catch{}
const cpLink=(t,label)=>mlink(t.m,label||M[t.m].short);
const cpButton=(a,label)=>`<button type="button" class="cpBtn" data-cup="${a}">${label}</button>`;
const cpOpt=(a,b,x)=>`<option value="${a}" ${String(x)===String(a)?'selected':''}>${esc(b)}</option>`;
const cpFold=(label,body,open=false)=>`<details class="cpFold" ${open?'open':''}><summary>${label}</summary><div>${body}</div></details>`;
const cpCard=(title,body,note='')=>`<section class="cpCard"><h3>${title}</h3>${note?`<p class="cpNote">${note}</p>`:''}${body}</section>`;
const cpGameUrl=g=>'#playoffs-game/'+g.y+'/'+g.wk+'/'+g.ht.id;
const cpRate=(w,l)=>w+l?Math.round(100*w/(w+l))+'%':'N/A';
const cpForm=t=>C[t.m].games.filter(x=>x.y===t.y&&!x.po);
const cpRecord=games=>rec(...['W','L','T'].map(r=>games.filter(x=>x.r===r).length));
const cpField=()=>curS.list.filter(t=>t.seed<=6).sort((a,b)=>a.seed-b.seed);
function cpStats(items){
 return '<div class="cpStats">'+items.map(([name,value,desc,url])=>`<a href="${url}"><small>${name}</small><strong>${value}</strong><span>${desc}</span></a>`).join('')+'</div>';
}
function cpOverview(B,N,prob){
 const sorted=B.seeds.filter(t=>prob(t)>0).sort((a,b)=>prob(b)-prob(a)),a=sorted[0],b=sorted.at(-1);
 const delta=g=>Math.abs(N.tm(g.ht,g.wk).mu-N.tm(g.at,g.wk).mu);
 const close=curS.poUp.slice().sort((a,b)=>delta(a)-delta(b))[0],champ=SEASONS[DONE.at(-1)].champ;
 return cpStats([['Title Favorite',cupName(a),cupPct(prob(a))+' to win','#playoffs-odds'],['Closest Matchup',close?cupName(close.ht)+' vs '+cupName(close.at):'Pending',close?f1(delta(close))+' projected margin':'Awaiting pairings','#playoffs-matchups'],['Biggest Underdog',cupName(b),cupPct(prob(b))+' to win','#playoffs-teams'],['Defending Champion',cupName(champ),champ.y+' · '+esc(champ.n),'#playoffs-championship']]);
}
function cpSeasonSelect(y){return `<select aria-label="Playoff season" id="cupYear">${YEARS.slice().reverse().map(z=>cpOpt(z,z,y)).join('')}</select>`}
function cpPreset(b){return [b.q1,b.q2,b.s1,b.s2,b.fin].map(g=>g?b.winner(g).id:null)}
function cpPairs(b,ids){
 const s=b.sd,t=i=>curS.teams[ids[i]];
 return [[s(4),s(5)],[s(3),s(6)],[s(1),t(0)],[s(2),t(1)],[t(2),t(3)]];
}
function cpClean(b,input){
 const ids=cpPreset(b);
 for(let i=0;i<5;i++){
  const pair=cpPairs(b,ids)[i];
  if(!ids[i]&&pair.every(Boolean)&&pair.some(t=>t.id===input[i]))ids[i]=input[i];
 }
 return ids;
}
function cpDist(ids){
 const all=paths(ids),mass=sum(all.map(o=>o.pr));
 return all.map(o=>({seq:o.seq,p:mass?o.pr/mass:1/all.length}));
}
function cpDrawMany(ids,n){
 const dist=cpDist(ids),counts={};let chosen;
 for(let k=0;k<n;k++){
  let x=Math.random();chosen=dist.find(o=>(x-=o.p)<0)||dist.at(-1);
  const id=chosen.seq[4].id;counts[id]=(counts[id]||0)+1;
 }
 return {ids:chosen.seq.map(t=>t.id),counts,n};
}
function cpBrackets(b,mode){
 const fixed=cpPreset(b),edit=mode==='predict',sim=mode==='simulate',official=!sim&&!edit;
 const ids=cpClean(b,edit?picks:sim&&cupDraw?.n===1?cupDraw.ids:fixed),pairs=cpPairs(b,ids);
 const n=nowModel(),dist=cpDist(ids),tr=b.seeds.find(t=>String(t.id)===cupTrack);
 const prob=t=>sim&&cupDraw?.n===10000?(cupDraw.counts[t.id]||0)/10000:sum(dist.filter(o=>o.seq[4]===t).map(o=>o.p));
 const active=tr||myTeam(),road=tr?tr.seed===1?[2,4]:tr.seed===2?[3,4]:[tr.seed===4||tr.seed===5?0:1,tr.seed===4||tr.seed===5?2:3,4]:[];
 const fixtures=[b.q1,b.q2,b.s1,b.s2,b.fin];
 function game(i){
  const pair=pairs[i],g=fixtures[i],wk=b.wks[i<2?0:i<4?1:2],ready=pair.every(Boolean), unresolved=ready&&b.S.games.find(x=>x.po&&x.tie&&x.wk===wk&&pair.includes(x.ht)&&pair.includes(x.at));
  const link=g?cpGameUrl(g):ready?'#matchup-'+pair[0].id+'-'+pair[1].id:'';
  const body=pair.map((t,j)=>{
    if(!t){const prev=i===2?0:i===3?1:j+2;return `<div class="runSide runPending"><span>?</span><div><b>${prev<2?'Winner of '+(prev?'3 vs 6':'4 vs 5'):'Semifinal '+(prev-1)+' winner'}</b><small>${pairs[prev].filter(Boolean).length===2?pairs[prev].map(cupName).join(' or '):prev===2?'Seeds 1, 4 or 5':'Seeds 2, 3 or 6'}</small></div></div>`}
    const won=ids[i]===t.id,p=ready?n.winP(t,pair[1-j],wk):0,live=wk===n.LIVEW?n.live[t.id]:null;
    const cached=ready&&!live?mcFeed(pair[0],pair[1],wk):null,snapshot=live||(cached?(j?cached.b:cached.a):null);
    const stat=g?f2(t===g.ht?g.hs:g.as):unresolved?f2(unresolved.hs):snapshot?f2(snapshot.pts):won?'✓':!ready?(i<4?'BYE':'Finalist'):official?f1(n.tm(t,wk).mu)+' proj':cupPct(p);
    const cap=unresolved||((live?.final||cached?.final)&&ready&&mcFeed(pair[0],pair[1],wk)?.a.pts===mcFeed(pair[0],pair[1],wk)?.b.pts)?'Awaiting Tiebreaker':g||live?.final||cached?.final?'Final':snapshot?snapshot.left+' Left · '+f1(live?live.proj:n.tm(t,wk).mu)+' proj':won?(sim?'Simulated':'Picked'):!ready?'':official?cupPct(p)+' win':'Win chance';
    const tag=edit&&ready&&!g&&!unresolved?'button':'div';
    return `<${tag} class="runSide ${won?'cpWin':ids[i]?'cpLost':''} ${active===t?'runMine':''}" ${tag==='button'?`data-cup="pick:${i}:${t.id}" aria-pressed="${won}"`:''}><span class="runSeed">${t.seed}</span><span ${official?`data-track="${t.id}" title="Highlight path"`:''}>${tlogo(t,36)}</span><span class="runName"><b>${cupName(t)} ${cupStars(t)}</b><small title="${esc(t.n)}">${rec(t.w,t.l,t.t)} · ${esc(t.n)}</small></span><span class="runStat ${stat==='BYE'?'cpBye':''}"><b>${stat}</b><small>${cap}</small></span></${tag}>`;
  }).join('');
  const scores=ready&&wk===n.LIVEW?pair.map(t=>n.live[t.id]):[];
  const liveOdds=scores.length===2&&scores.every(Boolean)&&!scores.every(t=>t.final)&&scores.some(t=>t.pts!==0||t.pl?.some(p=>p.st>0));
  const done=!!g||!!unresolved||scores.length===2&&scores.every(t=>t?.final)||ready&&mcFeed(pair[0],pair[1],wk)?.final;
  const pWin=official&&ready&&!done?n.winP(pair[0],pair[1],wk):null;
  const pLeft=Number.isFinite(pWin)?Math.max(0,Math.min(100,pWin*100)):null;
  const pctText=p=>cupPct(p/100);
  const odds=pLeft===null?'':`<div class="cpLiveOdds" aria-label="${liveOdds?'Live':'Pregame'} win probability: ${cupName(pair[0])} ${pctText(pLeft)}, ${cupName(pair[1])} ${pctText(100-pLeft)}"><div class="cpLiveOddsLabels"><b title="${cupName(pair[0])}">${cupName(pair[0])} ${pctText(pLeft)}</b><span>${liveOdds?'Live Win Probability':'Pregame Win Probability'}</span><b title="${cupName(pair[1])}">${cupName(pair[1])} ${pctText(100-pLeft)}</b></div><div class="cpLiveOddsBar" aria-hidden="true"><i style="width:${pLeft}%"></i></div></div>`;
  const tag=official&&link?'a':'div';
  return `<${tag} class="runGame ${road.includes(i)?'cpRoad':''}" ${tag==='a'?'href="'+link+'"':''}>${body}${odds}</${tag}>`;
 }
 const col=(i,html)=>`<section class="runCol ${i===(b.s1&&b.s2?2:b.q1&&b.q2?1:0)?'runActive':''}"><div class="runTitle"><h3>${['Quarterfinals','Semifinals','Championship'][i]}</h3><span>Wk ${b.wks[i]}</span></div><div class="runGames">${html}</div></section>`;
 const champ=curS.teams[ids[4]];
 const modes=[['','Official'],['-predict','Make Predictions'],['-simulate','Simulate']];
 const controls=`<div class="cpTools"><div class="cpModes">${modes.map(([suffix,label])=>`<a href="#playoffs${suffix}" class="${suffix==='-'+mode||!suffix&&official?'cpOn':''}">${label}</a>`).join('')}</div>
 <select aria-label="Highlight a team's path" id="cupTrack"><option value="">Highlight Path</option>${b.seeds.map(t=>cpOpt(t.id,M[t.m].short,cupTrack)).join('')}</select>
 ${cpButton('wide',cpWide?'Exit Fullscreen':'Fullscreen')}\n${cpButton('png','Save PNG')}${cpButton('share','Share')}</div>`;
 const actions=edit?`<div class="cpBar"><span>Pick each winner to advance. Tap again to undo.</span>${cpButton('reset','Reset')}<input id="cpName" maxlength="45" placeholder="Scenario name" aria-label="Scenario name">${cpButton('save','Save Scenario')}</div>`:sim?`<div class="cpBar">${cpButton('one','Simulate Once')}${cpButton('many','Run 10,000')}${cpButton('clear','Reset')}<span>${cupDraw?.n===10000?'10,000 draws · See team odds below':cupDraw?'One simulated bracket':'Draws use official results and matchup probabilities.'}</span></div>`:'';
 const odds=`<div class="oddsPanel"><div class="runHead"><h3>${edit?'Title Odds With Your Picks':sim&&cupDraw?'Simulation Results':'Championship Odds'}</h3><a href="#playoffs-odds">All Odds ›</a></div><div class="oddsLine">${b.seeds.slice().sort((a,b)=>prob(b)-prob(a)).map(t=>`<a href="#franchise-${t.m}"><span>${cupName(t)}</span><b>${cupPct(prob(t))}</b><i><em style="width:${prob(t)*100}%"></em></i></a>`).join('')}</div><small>${sim&&cupDraw?'Simulated, not official results.':dist.length+' weighted outcomes · '+(scoreLabel())} · Stars show previous championships.</small></div>`;
 return `<div class="cpBoard ${cpWide?'cpWide':''}">${controls}${actions}<div class="runBracket">${col(0,game(0)+game(1))}${col(1,game(2)+game(3))}${col(2,'<div class="cpTrophy">'+cupIcon+'</div>'+game(4))}</div>
 ${champ?`<div class="cpCrown">${cupIcon}<b>${sim?'Simulated':edit?'Predicted':CUR} Champion · ${esc(champ.n)}</b></div>`:''}${odds}<span role="status" class="cpNotice">${esc(cupToast)}</span></div>${edit?cupScenarios(b):''}`;
}
function cupScenarios(b){
 const results=cpPreset(b).map((id,i)=>id||cpResults[i]);
 return cpCard('Saved Scenarios',cupSaved.length?cupSaved.map((s,k)=>{
 const done=results.map((id,i)=>id&&s.ids[i]?[id,s.ids[i]]:null).filter(Boolean);
 return `<div class="cpBar"><b>${esc(s.name)}</b><span>${s.ids.map(id=>curS.teams[id]?cupName(curS.teams[id]):'–').join(' / ')}</span><span>${done.length?done.filter(([x,y])=>x===y).length+' of '+done.length+' correct':'Awaiting results'}</span>${cpButton('open:'+k,'Load')}${cpButton('delete:'+k,'Remove')}</div>`}).join(''):'<p>No scenarios saved yet.</p>','Saved on this device. Compare picks against completed rounds. '+cpButton('results','Check Results'));
}


function cpOdds(B,H){
 const all=cpDist([]),n=nowModel(),s=B.sd,pr=fn=>sum(all.filter(({seq})=>fn(seq)).map(o=>o.p)),prob=t=>pr(q=>q[4]===t);
 const defender=SEASONS[DONE.at(-1)].champ.m;
 const special=cpStats([['Both Bye Teams',cupPct(pr(q=>q[2]===s(1)&&q[3]===s(2))),'Reach the final','#playoffs-teams'],['Two Underdogs',cupPct(pr(q=>q[2].seed>2&&q[3].seed>2)),'Both bye seeds eliminated','#playoffs-teams'],['First Title',cupPct(pr(q=>!cupTitle(q[4]))),'New champion','#playoffs-championship'],['Repeat Title',cupPct(pr(q=>q[4].m===defender)),'Defending champion wins','#playoffs-championship']]);
 const finish=B.seeds.map(t=>{
 let ranks=[0,0,0,0,0,0];
 for(const {seq:q,p} of all){
 const semis=[s(1),s(2),q[0],q[1]],final=q.slice(2,4);
 if(t===q[4])ranks[0]+=p;
 else if(final.includes(t))ranks[1]+=p;
 else {const sf=semis.includes(t),opp=(sf?semis:B.seeds).find(o=>o!==t&&!(sf?final:semis).includes(o));
 const rate=n.winP(t,opp,sf?B.wks[2]:B.wks[1]),i=sf?2:4;
 ranks[i]+=rate*p;ranks[i+1]+=(1-rate)*p;}
 }
 return [cpLink(t),...ranks.map(cupPct),f2(sum(ranks.map((p,i)=>p*(i+1))))];
 });
 const routes=B.seeds.map(t=>{
 const by=new Map();
 for(const {seq:q,p} of all){
 if(q[4]!==t)continue;
 const games=cpPairs(B,q.map(o=>o.id)).map((pair,i)=>[pair,i]).filter(([pair])=>pair.includes(t));
 const rivals=games.map(([pair])=>pair.find(o=>o!==t)),key=rivals.map(o=>o.id).join('/');
 if(!by.has(key))by.set(key,{rivals,rate:games.reduce((v,[pair,i])=>v*(cpPreset(B)[i]?1:n.winP(t,pair.find(o=>o!==t),B.wks[i<2?0:i<4?1:2])),1),mass:0});
 by.get(key).mass+=p;
 }
 const a=[...by.values()].sort((x,y)=>y.rate-x.rate);
 if(!a.length)return [cpLink(t),'Eliminated','–','–'];
 const label=r=>r.rivals.map(cupName).join(' → ')+' · '+cupPct(r.rate);
 return [cpLink(t),label(a[0]),label(a.at(-1)),label(a.slice().sort((x,y)=>y.mass-x.mass)[0])+' ('+cupPct(Math.max(...a.map(x=>x.mass)))+' overall)'];
 });
 const pairs=[];
 for(const a of [s(1),s(4),s(5)])for(const b of [s(2),s(3),s(6)]){
 const chance=pr(q=>q[2]===a&&q[3]===b);
 if(chance)pairs.push([a,b,chance]);
 }
 const move=B.seeds.map(t=>{
 const values=H.map(h=>({v:h.t[t.id],w:'W'+h.wk})),now=prob(t),last=values.at(-1)?.v;
 values.push({v:now,w:'Now'});const hi=values.reduce((a,b)=>a.v>b.v?a:b),lo=values.reduce((a,b)=>a.v<b.v?a:b);
 const delta=v=>v==null?'N/A':`<b class="${now>=v?'cpUp':'cpDown'}">${now>=v?'+':''}${f1((now-v)*100)} pp</b>`;
 return [cpLink(t),cupPct(now),last==null?'N/A':cupPct(last),delta(last),delta(H.find(h=>h.wk===curS.reg)?.t[t.id]),cupPct(hi.v)+' '+hi.w,cupPct(lo.v)+' '+lo.w];
 });
 return special+cpCard('Odds Movement',listTable('Manager|Now|Last Week|Weekly Change|Since Playoffs Began|High|Low',move),'Prior weeks are reconstructed from completed games beginning Week 3. No preseason estimates are on file. Changes are in percentage points. The playoff baseline is the end of Week '+curS.reg+'.')+
 cpCard('Paths To The Trophy',listTable('Manager|Easiest|Hardest|Most Likely Winning Path',routes),'Odds assume the listed opponents advance. Most likely includes the probability those opponents reach each round.')+
 cpCard('Finish Probabilities',listTable('Manager|1st|2nd|3rd|4th|5th|6th|Expected Finish',finish),'Third through sixth are estimates assuming placement games between the semifinal losers and between the quarterfinal losers. They do not affect the championship.')+
 cpCard('Championship Pairings',listTable('Finalists|Chance Of Meeting|Favorite If They Meet',pairs.sort((a,b)=>b[2]-a[2]).map(([a,b,p])=>{const x=n.winP(a,b,B.wks[2]);return [cpLink(a)+' vs '+cpLink(b),cupPct(p),cupName(x>.5?a:b)+' · '+cupPct(Math.max(x,1-x))]})));
}
const cpLine=t=>LINEUPS.teams[t.id]||[];
const cpGroup=p=>({0:'QB',2:'RB',4:'WR',5:'WR / TE',6:'TE',16:'D/ST',17:'K',23:'FLEX'})[p.s]||p.pos;
const cpProj=p=>p.ours??p.espn??0;
function cpTape(g){
 const a=g.ht,b=g.at,n=nowModel(),h=C[a.m].h2h[b.m],past=h?.list||[],reg=[a,b].map(cpForm);
 const meet=reg.map(r=>r.filter(x=>reg.every(z=>z.some(w=>w.op===x.op))));
 const rows=[];
 function metric(label,f,show=String,dir=1){
 const v=[a,b].map((t,i)=>f(t,i));rows.push([label,...v.map((x,i)=>`<span class="${dir*x>dir*v[1-i]?'cpEdge':''}">${show(x,i)}</span>`)]);
 }
 metric('Seed',t=>t.seed,String,-1);
 metric('Regular season',t=>t.wp,(_,i)=>cpRecord(reg[i]));
 metric('Points per game',t=>t.ppg,f1);
 metric('Points against',t=>t.pa,f2,-1);
 metric('All-play',t=>t.apPct,(_,i)=>[a,b][i].ap.w+'–'+[a,b][i].ap.l);
 metric('Last five',(_,i)=>reg[i].slice(-5).filter(x=>x.r==='W').length,(_,i)=>cpRecord(reg[i].slice(-5)));
 metric('Scoring std. dev.',(_,i)=>sd(reg[i].map(x=>x.ms)),f1,-1);
 metric('Season high',(_,i)=>Math.max(...reg[i].map(x=>x.ms)),f2);
 metric('Season low',(_,i)=>Math.min(...reg[i].map(x=>x.ms)),f2);
 for(const po of [false,true]){const r=past.filter(x=>!po||x.po);metric(po?'Playoff series':'All-time series',(_,i)=>r.filter(x=>x.r===(i?'L':'W')).length,(v,i)=>r.length?rec(v,r.filter(x=>x.r===(i?'W':'L')).length,r.filter(x=>x.r==='T').length):'First meeting')}
 metric('Championships',cupTitle);metric('Prior playoff trips',t=>C[t.m].poApps.length);metric('Common opponents',(_,i)=>meet[i].filter(x=>x.r==='W').length,(_,i)=>cpRecord(meet[i]));
 const slots=['QB','RB','WR','TE','WR / TE','FLEX','D/ST','K'],by=t=>slots.map(pos=>sum(cpLine(t).filter(p=>cpGroup(p)===pos).map(cpProj)));
 const gap=by(a).map((x,i)=>x-by(b)[i]);
 const table=()=>listTable('Category|'+cupName(a)+'|'+cupName(b),rows);
 const tape=table();rows.length=0;
 for(let i=0;i<slots.length;i++)if([a,b].some(t=>cpLine(t).some(p=>cpGroup(p)===slots[i])))metric(slots[i],t=>by(t)[i],f1);
 const v=n.tm(a,g.wk).mu-n.tm(b,g.wk).mu;
 const insights=[a,b].map((t,i)=>{
 const swing=cpLine(t).slice().sort((x,y)=>sd(y.last||[0])-sd(x.last||[0]))[0],edges=gap.map(x=>i?-x:x),max=Math.max(...edges),def=Math.min(...edges);
 return `<div><b>${cpLink(t)} · X-Factor</b><p>${swing?esc(swing.n)+' has the widest recent scoring swings ('+f1(sd(swing.last||[0]))+' pts standard deviation).':'No recent player data.'}</p><p>${max>0?'Protect a '+f1(max)+'-point edge at '+slots[edges.indexOf(max)]+'. ':''}${def<0?'The biggest gap to close is '+f1(-def)+' points at '+slots[edges.indexOf(def)]+'.':''}</p></div>`;
 }).join('');
 const last=past.filter(x=>x.po).at(-1);
 return cpCard(cupName(a)+' vs '+cupName(b),`<div class="cpSplit">${insights}</div>`+
 cpFold('Tale Of The Tape',tape+'<p class="cpNote">Highlights mark the statistical edge. Lower scoring deviation means greater consistency. Shared opponents include all games against those managers.</p>',true)+
 cpFold('Projected Position Advantage',table()+'<p class="cpNote">Based on saved starter projections and league slots. Matchup totals also account for team form.</p>')+
 cpFold('Common Opponents',listTable('Opponent|'+cupName(a)+'|'+cupName(b),[...new Set(meet[0].map(x=>x.op))].map(m=>[named(m),...meet.map(z=>cpRecord(z.filter(x=>x.op===m)))])))+
 cpFold('All Previous Meetings ('+past.length+')',listTable('Season|Round|'+cupName(a)+'|'+cupName(b),past.slice().reverse().map(x=>[x.y,x.po?'<a href="'+cpGameUrl(x.g)+'">'+roundNameOf(x.g)+'</a>':'Week '+x.wk,f2(x.ms),f2(x.os)])))+
 `<p><a href="#matchup-${a.id}-${b.id}">Full Matchup ›</a> · <a href="#versus-${a.m}-${b.m}">Rivalry History ›</a></p>`,
 (v?cupName(v>0?a:b)+' favored by '+f1(Math.abs(v))+' points.':'Projected tie.')+' '+(last?cupName(last.g.wt)+' eliminated '+cupName(last.g.lt)+' in '+last.y+'.':'First playoff meeting.'));
}
function cpPower(B,prob){
 const teams=B.seeds.map(t=>{
 const games=cpForm(t),scores=games.map(x=>x.ms),line=cpLine(t),total=sum(line.map(cpProj)),pos=[...new Set(line.map(cpGroup))].map(k=>[k,sum(line.filter(p=>cpGroup(p)===k).map(cpProj))/(line.filter(p=>cpGroup(p)===k).length||1)]).sort((a,b)=>b[1]-a[1]);
 const availability=sum(line.map(p=>!cpProj(p)||/^(out|o|ir|doubtful|d|suspended)$/i.test(p.inj)?0:/^(q|questionable)$/i.test(p.inj)?.75:1))/Math.max(...B.seeds.map(x=>cpLine(x).length),1);
 return {t,games,line,scores,pos,v:[total,avg(scores.slice(-3)),t.ppg,-sd(scores),availability]};
 });
 const weights=[30,25,20,15,10];
 for(const r of teams)r.score=sum(weights.map((w,i)=>w*avg(teams.filter(x=>x!==r).map(x=>r.v[i]===x.v[i]?.5:r.v[i]>x.v[i]?1:0))));
 teams.sort((a,b)=>b.score-a.score);
 const cards=teams.map(({t,games,scores,line,pos,v,score},rank)=>{
 const c=C[t.m],star=line.slice().sort((a,b)=>cpProj(b)-cpProj(a))[0],add=HIST.A.filter(a=>a[0]===CUR&&a[2]===t.id).sort((a,b)=>b[5]-a[5])[0];
 const streak=games.slice().reverse().findIndex(x=>x.r!==games.at(-1).r),recent=avg(scores.slice(-3)),diff=recent-t.ppg;
 const sos=avg(games.map(x=>x.ot.wp)),off=curS.list.filter(x=>x.ppg>t.ppg).length+1;
 const weak=pos.filter(x=>!['D/ST','K'].includes(x[0])).map(([k,v])=>[k,v-avg(teams.flatMap(x=>x.pos.filter(z=>z[0]===k).map(z=>z[1])))]).sort((a,b)=>a[1]-b[1])[0];
 return `<article class="cpProfile"><div class="cpIdentity">${tlogo(t,46)}<div><b>#${rank+1} · ${cpLink(t)} ${cupStars(t)}</b><small>${esc(t.n)}</small></div><strong>${f1(score)}</strong></div>
 <p>Seed ${t.seed} · ${cpRecord(games)} · ${cupPct(prob(t))} title chance</p>
 <div class="cpTrend" aria-label="Weekly scoring">${scores.map((s,i)=>`<i title="Week ${i+1} · ${f2(s)}" style="height:${Math.max(2,100*s/Math.max(...scores))}%;background:var(--${games[i].r==='W'?'good':'muted'})"></i>`).join('')}</div>
 <p>${cupName(t)} started ${cpRecord(games.slice(0,5))} and finished ${cpRecord(games.slice(-5))} over the last five. The last three averaged ${f1(recent)} points, ${f1(Math.abs(diff))} ${diff<0?'below':'above'} the season average.</p>
 <dl>${[['Streak',games.at(-1).r+(streak<0?games.length:streak)],['Offense','#'+off+' · '+f1(t.ppg)+' PPG'],['Opponent win rate',cupPct(sos)],['Playoffs',rec(c.pow,c.pol,0)],['Titles',c.titles.join(', ')||'None'],['Top projection',star?esc(star.n)+' · '+f1(cpProj(star)):'N/A'],['Top pickup',add?playerLink(add[3])+' · '+f1(add[5])+' pts':'N/A'],['Biggest gap',weak&&weak[1]<0?weak[0]+' · '+f1(-weak[1])+' below field':'No skill slot below field'],['Availability',cupPct(v[4])]].map(([a,b])=>`<div><dt>${a}</dt><dd>${b}</dd></div>`).join('')}</dl></article>`;
 }).join('');
 return cpCard('Playoff Power Rankings','<div class="cpProfiles">'+cards+'</div>','Score out of 100 based on head-to-head statistical comparisons with the five other playoff teams. Starter projections 30%, last three games 25%, season scoring 20%, consistency 15%, availability 10%. No bye bonus. Green bars are wins. Pickups use started points and position gaps are per starter.');
}


function cpBox(g,t){
 const scores=new Map(), weeks=g.y===2012?[g.wk,g.wk+1]:[g.wk];
 for(const r of HIST.PB)if(r[0]===g.y&&weeks.includes(r[1])&&r[2]===t.id&&![20,21,24].includes(r[5]))scores.set(r[3],(scores.get(r[3])||0)+r[4]);
 return [...scores].sort((a,b)=>b[1]-a[1]);
}
function cpBoxHtml(g){
 const line=t=>{
 const rows=cpBox(g,t);
 return `<div><h4>${cpLink(t)} · ${esc(t.n)}</h4>${rows.length?listTable('Starter|Pos|Pts',rows.map(([id,p])=>[playerLink(id),esc(pPos(id)),f2(p)]))+'<small>Recorded total · '+f2(sum(rows.map(r=>r[1])))+'</small>':'<p>No starter data recorded.</p>'}</div>`;
 };
 return `<div class="cpSplit">${line(g.wt)}${line(g.lt)}</div><p class="cpNote">Only archived starts are listed. Missing players or scoring corrections can leave totals short of the official score.</p>`;
}
function cpBanner(g){
 const best=cpBox(g,g.wt)[0];
 return `<div class="cpFinal"><div>${tlogo(g.wt,44)}<b>#${g.wt.seed} ${cpLink(g.wt)}</b><small>${esc(g.wt.n)}</small></div><div><strong>${f2(g.ws)} – ${f2(g.ls)}</strong><small>${f2(g.margin)} point margin</small></div><div>${tlogo(g.lt,44)}<b>#${g.lt.seed} ${cpLink(g.lt)}</b><small>${esc(g.lt.n)}</small></div></div>
 <p class="cpNote">${best?'Statistical MVP · '+playerLink(best[0])+' ('+f2(best[1])+' points), highest recorded starter for the winner.':'No player box score available.'}</p>`;
}
function cpGameDetail(g){
 return cpCard(g.y+' · '+roundNameOf(g),cpBanner(g)+cpBoxHtml(g)+`<p><a href="#playoffs-year/${g.y}">View Bracket</a> · <a href="#playoffs-history">All Playoff Games</a></p>`,g.multi?'Two-week aggregate':'Week '+g.wk);
}
function cpArchiveGrid(S){
 const games=S.games.filter(g=>g.po),weeks=[...new Set(games.map(g=>g.wk))].sort((a,b)=>a-b);
 let later=[S.final];const cols=[];
 for(let i=weeks.length-1;i>=0;i--){
 const wk=weeks[i],teams=later.flatMap(g=>[g.ht,g.at]),matches=games.filter(g=>g.wk===wk).sort((a,b)=>teams.indexOf(a.wt)-teams.indexOf(b.wt));
 const body=matches.map(g=>`<a class="runGame" href="${cpGameUrl(g)}">${[g.ht,g.at].map(t=>`<div class="runSide ${g.wt===t?'cpWin':'cpLost'}"><span class="runSeed">${t.seed}</span>${tlogo(t,36)}<span class="runName"><b>${cupName(t)}</b><small>${esc(t.n)}</small></span><span class="runStat"><b>${f2(g.ht===t?g.hs:g.as)}</b><small>${t===g.wt?'Winner':'Final'}</small></span></div>`).join('')}</a>`).join('');
 cols.unshift(`<section class="runCol"><div class="runTitle"><h3>${roundName(i,weeks.length)}</h3><span>${S.y===2012?'Wks '+wk+'–'+(wk+1):S.twoWk?'Period '+wk:'Wk '+wk}</span></div><div class="runGames">${i===weeks.length-1?'<div class="cpTrophy">'+cupIcon+'</div>':''}${body}</div></section>`);
 later=matches;
 }
 return `<div class="cpBoard ${cpWide?'cpWide':''}"><div class="cpTools"><a href="#season-${S.y}">Season Archive ›</a>${cpButton('wide',cpWide?'Exit Fullscreen':'Fullscreen')}${cpButton('png','Save PNG')}${cpButton('share','Share')}</div>
 <div class="runBracket ${weeks.length===2?'cpFour':''}">${cols.join('')}</div><div class="cpCrown">${cupIcon}<div><small>${S.y} Champion</small><b>${esc(S.champ.n)} · ${cpLink(S.champ)}</b></div></div><span class="cpNotice" role="status">${esc(cupToast)}</span></div>
 ${cpCard('Championship Game',cpBanner(S.final)+cpFold('Starting Lineups',cpBoxHtml(S.final)),S.twoWk?'Two-week totals':'Select any game for its box score.') }`;
}
function cpHistory(){
 const pool=C.filter(c=>c.poApps.length).sort((a,b)=>b.pow-a.pow),rank=pool.map(c=>{
 const games=cupGames.filter(g=>g.h===c.i||g.a===c.i),outs=games.filter(g=>g.lose===c.i),first=outs.filter(g=>!games.some(o=>o.y===g.y&&o.wk<g.wk)).length;
 return [mlink(c.i,M[c.i].short),c.poApps.length,c.pow,c.pol,cpRate(c.pow,c.pol),c.finals.length,c.titles.length,c.poStreak.n,first,games.filter(g=>g.win===c.i&&g.wt.seed>g.lt.seed).length,outs.filter(g=>g.margin<=5).length];
 });
 const cells=pool.map(c=>[mlink(c.i,M[c.i].short),...pool.map(o=>{
 const matches=cupGames.filter(g=>g.win===c.i&&g.lose===o.i);
 return c===o?'–':!matches.length?'0':`<a class="cpCell" style="--level:${Math.min(matches.length,5)}" href="#versus-${c.i}-${o.i}" title="${esc(c.name)} eliminated ${esc(o.name)} in ${matches.map(g=>g.y).join(', ')}">${matches.length}</a>`;
 })]);
 const sorts={close:['Closest Games',g=>g.margin],blow:['Biggest Blowouts',g=>-g.margin],upset:['Biggest Seed Upsets',g=>g.lt.seed-g.wt.seed],sum:['Combined Score',g=>-g.tot],high:['Highest Winning Score',g=>-g.ws],low:['Lowest Winning Score',g=>g.ws],loss:['Highest Losing Score',g=>-g.ls],final:['Title Game Performances',g=>-g.ws],year:['Latest Games',g=>-g.y*100-g.wk]};
 const [sort,multi,who]=location.hash.split('/').slice(1);
 const key=Object.hasOwn(sorts,sort)?sort:'close',test=sorts[key][1];
 const games=cupGames.filter(g=>(multi==='all'||!g.multi)&&(who==null||who==='all'||[g.h,g.a].includes(+who))&&(key!=='upset'||test(g)<0)&&(key!=='final'||g===SEASONS[g.y].final)).sort((a,b)=>test(a)-test(b));
 const controls=`<div class="cpTools"><select aria-label="Sort playoff games" id="cpOrder">${Object.entries(sorts).map(([v,[name]])=>cpOpt(v,name,key)).join('')}</select><select aria-label="Game length" id="cpLength">${cpOpt('single','Single Week',multi)+cpOpt('all','Include Two-Week Totals',multi)}</select><select aria-label="Filter playoff manager" id="cpManager">${cpOpt('all','All Managers',who)+pool.map(c=>cpOpt(c.i,c.name,who)).join('')}</select></div>`;
 return cpCard('Playoff Game Archive',controls+listTable('Season|Round|Winner|Loser|Score|Margin|Total|Seed Gap',games.map(g=>[`<a href="${cpGameUrl(g)}">${g.y} ›</a>`,roundNameOf(g)+(g.multi?' · 2 wks':''),cpLink(g.wt),cpLink(g.lt),f2(g.ws)+' – '+f2(g.ls),f2(g.margin),f2(g.tot),g.wt.seed-g.lt.seed]))+(games.length?'':'No matching games.'),'Open a year for the box score. A positive seed gap marks an upset.')+
 cpCard('All-Time Playoff Leaders',listTable('Manager|Trips|Wins|Losses|Win %|Finals|Titles|Longest Run|First Exits|Upsets|Close Losses',rank),'Ordered by wins. Each win eliminates one opponent. First exits count losses in a team’s opening game, including after a bye. Close losses are by five points or fewer.')+
 cpCard('Who Ended Whose Season?',listTable('Winner|'+pool.map(c=>named(c.i)).join('|'),cells),'Rows eliminated columns. Select a count for the rivalry, or hover to see the years.');
}
function cpChampions(B,prob){
 const max=Math.max(...C.map(c=>c.titles.length)),old=SEASONS[DONE.at(-1)].champ,low=Math.max(...DONE.map(y=>SEASONS[y].champ.seed)),drought=Math.max(...ACTIVE.map(c=>c.curDrought)),repeat=DONE.some((y,k)=>k&&SEASONS[y].champ.m===SEASONS[DONE[k-1]].champ.m);
 const rows=B.seeds.map(t=>{
 const c=C[t.m],n=c.titles.length,stories=[];
 if(!n)stories.push('First title');
 if(n+1===max)stories.push('Tie the record of '+max);
 if(n+1>max)stories.push('Set a new titles record');
 if(t.m===old.m)stories.push(repeat?'Back-to-back titles':'First back-to-back champion');
 if(c.curDrought===drought)stories.push('End league-long '+drought+'-season drought');
 if(t.seed>=low)stories.push((t.seed===low?'Match':'Set')+' lowest winning seed');
 return [cpLink(t),n,n+1,cupPct(prob(t)),prob(t)?stories.join(' · ')||'First title since '+c.titles.at(-1):'Eliminated'];
 });
 return `<div class="cpCrown">${cupIcon}<div><small>Defending Champion · ${old.y}</small><b>${esc(old.n)} · ${cpLink(old)}</b></div></div>`+
 cpCard('Championship Race',listTable('Manager|Titles|With A Win|Odds|What’s At Stake',rows),C.filter(c=>c.titles.length===max).map(c=>esc(c.name)).join(', ')+' holds the league record with '+max+' titles.')+
 cpCard('Championship Archive',titleGames.slice().reverse().map(g=>cpFold(g.y+' · '+cupName(g.wt)+' over '+cupName(g.lt)+' · '+f2(g.ws)+' – '+f2(g.ls),cpBanner(g)+`<a href="#playoffs-year/${g.y}">Full Bracket ›</a> · <a href="${cpGameUrl(g)}">Box Score ›</a>`+cpFold('Starting Lineups',cpBoxHtml(g)),g.y===old.y)).join(''),'Each season includes the final score and any available player records.');
}


function cpPng(){
 const c=document.createElement('canvas');c.width=1680;c.height=900;
 const p=c.getContext('2d'),board=document.querySelector('.cpBoard'),cols=[...board.querySelectorAll('.runCol')];
 const box=(x,y,w,h,color)=>{p.fillStyle=color;p.fillRect(x,y,w,h)};
 const label=(text,x,y,size,w,color='#fff')=>{p.font='bold '+size+'px Arial';p.fillStyle=color;p.fillText(text,x,y,w)};
 const gold='#edc26c';box(0,0,1680,900,'#0d1c33');
 label('BVFFB   /   '+document.querySelector('#cupYear').value+' PLAYOFFS',60,94,50,930,gold);
 label(board.querySelector('.cpOn')?.textContent==='Make Predictions'?'MY PREDICTIONS':cupDraw&&location.hash.includes('simulate')?cupDraw.n+' SIMULATIONS':document.querySelector('.runInfo').textContent,990,90,28,620);
 const w=1560/cols.length;
 cols.forEach((col,i)=>{
 const x=60+i*w;label(col.querySelector('h3').textContent,x,186,36,w-40);
 const games=col.querySelectorAll('.runGame');
 games.forEach((g,j)=>{
 const y=games.length===1?370:240+j*260;
 if(i<cols.length-1){box(x+w-40,y+91,40,4,gold);if(games.length===2&&cols[i+1].querySelectorAll('.runGame').length===1)box(x+w-22,331,4,264,gold)}
 g.querySelectorAll('.runSide').forEach((row,k)=>{
 const top=y+k*94;box(x,top,w-40,91,row.classList.contains('cpWin')?'#175846':'#1e3553');
 label(row.querySelector('.runSeed')?.textContent||'',x+15,top+53,23,32,gold);
 label(row.querySelector('b').textContent,x+54,top+41,26,w-255);
 label(row.querySelector('small').textContent,x+54,top+70,18,w-215,'#b4c9e1');
 label(row.querySelector('.runStat b')?.textContent||'',x+w-184,top+52,26,130,gold);
 });
 });
 });
 label(board.querySelector('.cpCrown')?.innerText||[...board.querySelectorAll('.oddsLine a')].map(a=>a.querySelector('span').innerText+' '+a.querySelector('b').innerText).join('     '),60,810,26,1540,gold);
 const link=document.createElement('a');link.download='BVFFB-'+document.querySelector('#cupYear').value+'-Playoffs.png';link.href=c.toDataURL();link.click();
}
function cpReadResults(b,raw){
 const ids=cpPreset(b);
 for(const line of raw.split(';')){
 const [w,h,x,a,y,k]=line.split(',');
 if(k!=='P'||!x||!y)continue;
 const i=cpPairs(b,ids).findIndex(([t,u],i)=>t&&u&&b.wks[i<2?0:i<4?1:2]===+w&&[+h,+a].includes(t.id)&&[+h,+a].includes(u.id));
 if(i>=0&&+x!==+y)ids[i]=+x>+y?+h:+a;
 }
 return ids;
}
let cpLast='';
function cupWire(h){
 app.querySelectorAll('[data-track]').forEach(el=>el.onclick=e=>{e.preventDefault();cupTrack=cupTrack===el.dataset.track?'':el.dataset.track;route()});
 const on=(s,f)=>app.querySelectorAll(s).forEach(e=>e.onchange=()=>f(e.value));
 on('#cupYear',y=>location.hash=+y===CUR?'playoffs':'playoffs-year/'+y);
 on('#cupTrack',v=>{cupTrack=v;route()});
 on('#cpManager,#cpOrder,#cpLength',()=>location.hash='playoffs-history/'+['cpOrder','cpLength','cpManager'].map(id=>document.getElementById(id).value).join('/'));
 on('#cpTrend',id=>{cpTeam=id;route()});
 const b=bracketState(),notice=s=>{cupToast=s;app.querySelectorAll('.cpNotice').forEach(el=>el.textContent=s)};
 app.querySelectorAll('[data-cup]').forEach(el=>el.onclick=async()=>{
 const nameField=document.getElementById('cpName'),draft=nameField?.value;
 const [a,i,id]=el.dataset.cup.split(':');cupToast='';
 if(a==='png')return cpPng();
 if(a==='share'){
 const ids=h.startsWith('playoffs-predict')?picks:h==='playoffs-simulate'&&cupDraw?.n===1?cupDraw.ids:null;
 const url=ids?location.href.split('#')[0]+'#playoffs-predict/'+cpClean(b,ids).map(x=>x||0).join(','):location.href;
 try{if(navigator.share)return await navigator.share({title:'BVFFB Playoffs',url});await navigator.clipboard.writeText(url);notice('Link copied.')}catch(e){if(e.name!=='AbortError')notice(url)}return;
 }
 if(a==='wide')cpWide=!cpWide;
 if(a==='one'||a==='many')cupDraw=cpDrawMany(cpPreset(b),a==='one'?1:10000);
 if(a==='clear')cupDraw=null;
 if(a==='results'){
 notice('Checking results…');
 try{const r=await fetch('https://carthur010.github.io/BVFFB/data/league.json',{cache:'no-store',signal:AbortSignal.timeout(8000)});
 cpResults=cpReadResults(b,(await r.json()).S[CUR].G);cupToast=cpResults.some(Boolean)?'Results updated.':'No completed playoff games posted yet.'}catch{return notice('Results unavailable. Try again later.')}
 }
 if(a==='pick'||a==='open'||a==='reset'){
 picks=cpClean(b,a==='open'?cupSaved[i].ids:a==='reset'?[]:picks);
 if(a==='pick'){picks[i]=picks[i]===+id?null:+id;picks=cpClean(b,picks)}
 try{localStorage.setItem('bvffb-beta-picks-'+CUR,JSON.stringify(picks))}catch{cupToast='Picks are only available this session.'}
 }
 if(a==='save'||a==='delete'){
 if(a==='save'){
 if(cupSaved.length>=20)return notice('Remove a scenario before saving another.');
 const name=draft.trim()||'Scenario '+(cupSaved.length+1);
 cupSaved.push({name,ids:cpClean(b,picks)});cupToast='Saved '+name;
 }else cupSaved.splice(+i,1);
 try{localStorage.setItem(cupKey,JSON.stringify(cupSaved))}catch{cupToast='Device storage unavailable. Changes are temporary.'}
 }
 route();
 if(draft&&a!=='save'&&document.getElementById('cpName'))document.getElementById('cpName').value=draft;
 });
 app.querySelectorAll('#cpClock').forEach(el=>{
 const teams=curS.poUp.flatMap(g=>[g.ht.id,g.at.id]);
 const starts=(window.LIVE||ARCH).games.flatMap(g=>[g.h,g.a]).filter(t=>teams.includes(t.id)).flatMap(t=>t.pl||[]).map(p=>p.k);
 const update=()=>{const m=Math.ceil((Math.min(...starts.filter(k=>k>Date.now()))-Date.now())/60000);el.textContent=isFinite(m)?' · Next starter kickoff in '+Math.floor(m/60)+'h '+m%60+'m':''};
 update();cupTimer=setInterval(update,30000);
 });
}
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&cpWide){cpWide=false;route()}});


function vPlayoffs(){
  const S=curS, NM=nowModel(), BS=bracketSim(), B=bracketState(), N=NM.N, wks=[S.reg+1,S.reg+2,S.reg+3];
  const pc=p=>cupPct(p);
  const nm=t=>esc(M[t.m].short);
  const go=id=>`onclick="const e=document.getElementById('${id}'); if(e) e.scrollIntoView({behavior:'smooth',block:'start'})"`;
  if(S.complete){
    return `<div class="head"><div><h2>Playoffs</h2><p class="lede">${CUR} is in the books. ${esc(M[S.champ.m].short)} won the title.</p></div></div>${roadBracket(S)}<section id="po-hist"><div class="po-tabs"><button type="button" class="on" onclick="poTab(this,'po-seedh')">History by Seed</button><button type="button" onclick="poTab(this,'po-bye')">With A Bye</button><button type="button" onclick="poTab(this,'po-fh')">The Field's History</button></div>${withBye()}${seedHistory(S.list.filter(t=>t.made).sort((a,b)=>a.seed-b.seed))}${fieldHistory(S.list.filter(t=>t.made).sort((a,b)=>a.seed-b.seed))}</section>`;
  }
  const locked=!!B;
  const exact=locked?cpDist([]):[];
  const P=(t,k)=>locked?(k==='title'?sum(exact.filter(o=>o.seq[4]===t).map(o=>o.p)):BS.res[t.id][k]/BS.N):NM.res[t.id][k]/N;
  const poP=t=>locked?(t.seed<=6?1:0):NM.res[t.id].po/N;
  const seeds=locked?B.seeds:S.list.slice().sort((a,b)=>NM.res[a.id].seed-NM.res[b.id].seed).slice(0,6);
  const sd=n=>seeds[n-1], seedOf=t=>seeds.indexOf(t)+1;
  const g4=B&&B.q1, g3=B&&B.q2, gS1=B&&B.s1, gS2=B&&B.s2, gF=B&&B.fin, win=g=>g&&!g.tie?g.wt:null;
  const L=(a,b,wk)=>a&&b&&NM.LIVEW===wk&&NM.live[a.id]&&NM.live[b.id]?NM.live:null;
  const wp=(a,b,wk)=>NM.winP(a,b,wk);

  // ---- 1. the field
  const stat=t=>{ if(locked) return t.seed<=2?'<span class="pf-chip bye">Bye</span>':'<span class="pf-chip in">In</span>';
    const st=NM.status[t.id]; if(st.bye) return '<span class="pf-chip bye">Bye clinched</span>'; if(st.clinched) return '<span class="pf-chip in">Clinched</span>';
    const po=poP(t), by=NM.res[t.id].bye/N;
    if(po>=.995&&by>=.01) return `<span class="pf-chip in">Bye chance ${pc(by)}</span>`;
    if(po>=.995) return '<span class="pf-chip in">All but in</span>';
    return `<span class="pf-chip bub">Bubble · ${pc(po)} in</span>`;};
  const path=t=>{const k=seedOf(t);
    if(k<=2){const q=k===1?[sd(4),sd(5)]:[sd(3),sd(6)]; return `Bye, then winner of ${nm(q[0])}–${nm(q[1])}`;}
    const o=sd({3:6,4:5,5:4,6:3}[k]); const g=k===4||k===5?g4:g3; if(g) return win(g)===t?'Won the quarterfinal':'Lost the quarterfinal';
    return `1st round vs ${nm(o)} · ${pc(wp(t,o,wks[0]))} to win`;};
  const fieldTeams=S.list.filter(t=>locked?t.seed<=6:(seeds.includes(t)||NM.res[t.id].po>0)).sort((a,b)=>{const ia=seeds.indexOf(a), ib=seeds.indexOf(b); return (ia<0?99:ia)-(ib<0?99:ib)||poP(b)-poP(a);});
  const maxT=Math.max(...fieldTeams.map(t=>P(t,'title')));
  const byeP=t=>locked?(t.seed<=2?1:0):NM.res[t.id].bye/N;
  const field=`<div class="card" id="po-field"><div class="head" style="margin-bottom:10px"><h3>The Field</h3><span class="sub">${locked?'Seeds locked · ':''}Chance to reach each round</span></div>
    <div class="tblwrap"><table class="pot ptt"><thead><tr><th class="r">Seed</th><th>Team</th>${locked?'':'<th class="r ph-h">Playoffs</th><th class="r ph-h">Bye</th>'}<th class="r">Semis</th><th class="r">Final</th><th class="r">Title</th></tr></thead><tbody>
    ${fieldTeams.map(t=>{const k=seeds.indexOf(t)+1;
      return `<tr><td class="r"><span class="sh-sd">${k||'–'}</span></td><td class="pin"><span class="tl-row">${tlogo(t,26)}<span><b>${nm(t)}</b> ${stat(t)}<div class="sub">${rec(t.w,t.l,t.t)}<span class="ph-h"> · ${f1(t.ppg)} PPG</span></div>${k?`<div class="sub fd-path">${path(t)}</div>`:''}</span></span></td>${locked?'':`<td class="r num ph-h">${pc(poP(t))}</td><td class="r num ph-h">${byeP(t)>=1?'✓':byeP(t)?pc(byeP(t)):'–'}</td>`}<td class="r num">${byeP(t)>=1&&locked?'✓':pc(P(t,'semi'))}</td><td class="r num">${pc(P(t,'final'))}</td><td class="r num pt-t"><span class="pt-bar" style="width:${maxT?P(t,'title')/maxT*100:0}%"></span><b>${pc(P(t,'title'))}</b></td></tr>`;}).join('')}</tbody></table></div>
    <p class="note">${locked?'':`Seeds shown are each team's most likely spot. They lock when Week ${S.reg} ends. `}${locked?BS.outcomes+' weighted bracket outcomes':N.toLocaleString()+' simulations of the remaining season and bracket'}.</p></div>`;

  // ---- 2. seeding odds
  let seedGrid='';
  if(!locked){const rows=S.list.filter(t=>!NM.status[t.id].elim||NM.res[t.id].po>0).sort((a,b)=>NM.res[a.id].seed-NM.res[b.id].seed);
    const cell=p=>p<=0?'<td class="r sg"></td>':`<td class="r num sg" style="background:color-mix(in srgb,#2a7fbf ${Math.round(8+p*70)}%,transparent);${p>.5?'color:#fff;font-weight:800':''}">${p<.005?'<1':f0(p*100)}</td>`;
    seedGrid=`<div class="card" id="po-seeds"><div class="head" style="margin-bottom:10px"><h3>Seeding Odds</h3><span class="sub">chance of each finish · % · top two get byes</span></div>
      <div class="tblwrap"><table class="pot sgt"><thead><tr><th>Team</th>${[1,2,3,4,5,6].map(n=>`<th class="r">${n}</th>`).join('')}<th class="r">Out</th></tr></thead><tbody>
      ${rows.map(t=>{const r=NM.res[t.id]; return `<tr><td class="pin"><span class="tl-row">${tlogo(t,22)}<span><b>${nm(t)}</b><div class="sub">${rec(t.w,t.l,t.t)}</div></span></span></td>${[0,1,2,3,4,5].map(i=>cell(r.sd[i]/N)).join('')}${cell(1-r.po/N)}</tr>`;}).join('')}</tbody></table></div>
      <p class="note">${N.toLocaleString()} simulations of the rest of the regular season, ties broken by points for. Live scores count while games are on.</p></div>`;}

  // ---- head-to-head (shown inside the bracket)
  const rn=g=>{const ws=[...new Set(SEASONS[g.y].games.filter(x=>x.po).map(x=>x.wk))].sort((a,b)=>a-b); return roundName(ws.indexOf(g.wk),ws.length);};
  const h2hCard=(a,b)=>{const h=C[a.m].h2h[b.m]||{w:0,l:0,t:0,list:[]}; const po=h.list.filter(x=>x.po), thisY=h.list.filter(x=>x.y===CUR&&!x.po);
    const lead=h.w>h.l?`${nm(a)} leads ${h.w}-${h.l}${h.t?'-'+h.t:''}`:h.l>h.w?`${nm(b)} leads ${h.l}-${h.w}${h.t?'-'+h.t:''}`:h.w?`Tied ${h.w}-${h.l}`:'Never played';
    const p=wp(a,b,wks[0]);
    return `<details class="bx-h2h"><summary>Head-to-head</summary><div class="qh">
      <div class="qh-row"><span class="sub">All-time</span><b>${lead}</b></div>
      <div class="qh-row"><span class="sub">${CUR}</span><span>${thisY.length?thisY.map(x=>`Wk ${x.wk}: ${esc(M[x.r==='W'?a.m:b.m].short)} ${f2(Math.max(x.ms,x.os))}–${f2(Math.min(x.ms,x.os))}`).join(' · '):'Didn\'t meet'}</span></div>
      ${(()=>{const hs=seedOf(a), ls=seedOf(b), r=seedFirstRound(hs,ls), n=r.w+r.l; if(!n||g4||g3) return '';
        const hiT=hs<ls?a:b, loT=hiT===a?b:a, pm=hiT===a?p:1-p, hp=r.w/n;
        return `<div class="qh-row qh-hist"><span class="sub">History says</span><span><b>${hs} seeds are ${r.w}-${r.l}</b> vs ${ls} seeds in the first round.</span></div>`;})()}
      <div class="qh-row"><span class="sub">Playoffs</span><span>${po.length?po.map(x=>`<a href="${cpGameUrl(x.g)}">${x.y} ${rn(x.g).toLowerCase()}</a>: ${esc(M[x.r==='W'?a.m:b.m].short)} won`).join('<br>'):'First playoff meeting'}</span></div></div></details>`;};
  const round=gS1&&gS2?2:g4&&g3?1:0;
  const names=['Quarterfinals','Semifinals','Championship'];
  const trophy='<svg viewBox="0 0 32 32" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" aria-hidden="true"><path d="M8 4h16v6c0 14-16 14-16 0zM8 7H3q0 10 7 10M24 7h5q0 10-7 10M16 21v6m-7 1h14"/></svg>';
  const participant=(t,stat,cap,won=false)=>`<div class="runSide ${won?'runWon':''} ${myTeam()?.m===t.m?'runMine':''}"><span class="runSeed">${seedOf(t)}</span>${tlogo(t,32)}<span class="runName"><b>${nm(t)}</b><small>${esc(t.n)}</small></span><span class="runStat"><b>${stat}</b><small>${cap}</small></span></div>`;
  const pending=(caption,desc)=>`<div class="runSide runPending"><span>?</span><div><b>${caption}</b><small>${desc}</small></div></div>`;
  const match=(a,b,g,wk)=>{
    const odds=wp(a,b,wk);
    const row=(t,p)=>g?participant(t,f2(g.ht===t?g.hs:g.as),'Final',win(g)===t):participant(t,f1(NM.tm(t,wk).mu)+' proj',pc(p)+' to win',p>.5);
    const link=g?'#game-'+g.y+'-'+g.wk+'-'+g.ht.id:'#matchup-'+a.id+'-'+b.id;
    const body=row(a,odds)+row(b,1-odds);
    return locked?`<a class="runGame" href="${link}">${body}</a>`:`<div class="runGame">${body}</div>`;
  };
  const semi=(i,a,b,q,g)=>q?match(sd(i),win(q),g,wks[1]):`<div class="runGame">${participant(sd(i),'Bye',pc(P(sd(i),'final'))+' to final')}${pending('Winner of '+a+' vs '+b,nm(sd(a))+' or '+nm(sd(b)))}</div>`;
  const finalSide=(g,i)=>g?participant(win(g),pc(P(win(g),'title')),'to win'):pending('Semifinal '+i+' winner',i===1?'Seeds 1, 4 or 5':'Seeds 2, 3 or 6');
  const finalCard=gS1&&gS2?match(win(gS1),win(gS2),gF,wks[2]):`<div class="runGame">${finalSide(gS1,1)}${finalSide(gS2,2)}</div>`;
  const col=(i,games)=>`<section class="runCol ${i===round?'runActive':''}"><div class="runTitle"><h3>${names[i]}</h3><span>Wk ${wks[i]}</span></div><div class="runGames">${games}</div></section>`;
  const bracket=`<div class="runBracket" aria-label="Playoff bracket">
    ${col(0,match(sd(4),sd(5),g4,wks[0])+match(sd(3),sd(6),g3,wks[0]))}
    ${col(1,semi(1,4,5,g4,gS1)+semi(2,3,6,g3,gS2))}
    ${col(2,finalCard)}
  </div>`;
  const oddsStrip=`<section class="oddsPanel"><div class="runHead"><h3>Championship Odds</h3><a href="#playoffs-odds">Full Odds ›</a></div>
    <div class="oddsLine">${seeds.slice().sort((a,b)=>P(b,'title')-P(a,'title')).map(t=>`<a href="#franchise-${t.m}"><span>${nm(t)}</span><b>${pc(P(t,'title'))}</b><i><em style="width:${100*P(t,'title')/maxT}%"></em></i></a>`).join('')}</div>
    <small>${locked?BS.outcomes+' weighted outcomes':N.toLocaleString()+' simulations'} · Based on ${window.LIVE?'updated scores':'pregame projections'}</small></section>`;
  // ================= this week + the teams (needs a locked bracket) =================
  let thisWeek='', teamsSec='', histSec='';
  if(locked&&BS){
    const sc=NM.sc, ord=n=>n+(['th','st','nd','rd'][(n%100-20)%10]||['th','st','nd','rd'][n%100]||'th');
    const curWk=(S.poUp||[]).length?Math.min(...S.poUp.map(g=>g.wk)):null;
    const wkGames=curWk?(S.poUp||[]).filter(g=>g.wk===curWk):[];
    const LU=window.LINEUPS&&LINEUPS.y===S.y&&LINEUPS.wk===curWk?LINEUPS:null;
    // 1. what a win is worth
    const nextOpp=t=>{const g=wkGames.find(g=>g.ht===t||g.at===t); return g?(g.ht===t?g.at:g.ht):null;};
    const worthRows=seeds.filter(t=>BS.res[t.id].title>0).map(t=>{const c=BS.cond[t.id], now=P(t,'title'), ifW=c.w?c.wt/c.w:0; return {t,now,ifW,o:nextOpp(t)};}).sort((a,b)=>b.ifW-a.ifW);
    const worth=`<div class="card" id="po-worth"><div class="head" style="margin-bottom:10px"><h3>What a Win Is Worth</h3><span class="sub">Title odds with the next win</span></div>
      ${worthRows.map(r=>{const d=Math.round((r.ifW-r.now)*100); return `<div class="ww-r"><span class="ww-t">${tlogo(r.t,22)}<span><b>${nm(r.t)}</b><div class="sub">${r.o?`vs ${nm(r.o)} this week`:'Bye this week'}</div></span></span><span class="num ww-now">${pc(r.now)}</span><span class="ww-arrow">→</span><span class="num ww-if"><b>${pc(r.ifW)}</b></span><span class="num pos ww-d">+${d}</span></div>`;}).join('')}
      <p class="note">A loss ends the season. For the bye teams, the next win is the semifinal.</p></div>`;
    // 4. upset watch
    const ups=wkGames.map(g=>{const p=wp(g.ht,g.at,g.wk), fav=p>=.5?g.ht:g.at, dog=fav===g.ht?g.at:g.ht; return {fav,dog,pf:Math.max(p,1-p)};});
    const chalk=ups.reduce((m,u)=>m*u.pf,1);
    const pairList=Object.entries(BS.pairs).map(([k,v])=>{const [a,b]=k.split('-').map(Number); return {a:S.list.find(t=>t.id===a),b:S.list.find(t=>t.id===b),p:v.n/BS.N,aw:v.a/v.n};}).sort((x,y)=>y.p-x.p);
    const top=pairList[0];
    const upset=`<div class="card" id="po-upset"><div class="head" style="margin-bottom:10px"><h3>Upset Watch</h3><span class="sub">${curWk?`${roundName(curWk-S.reg-1,3)} · Week ${curWk}`:''}</span></div>
      <div class="tiles uw">${ups.length?`<div class="tile"><div class="k">At least one upset</div><div class="v num">${pc(1-chalk)}</div><div class="sub">${ups.map(u=>`${nm(u.dog)} ${pc(1-u.pf)}`).join(' · ')}</div></div>
      <div class="tile"><div class="k">Both favorites win</div><div class="v num">${pc(chalk)}</div><div class="sub">${ups.map(u=>nm(u.fav)).join(' and ')}</div></div>`:''}
      ${top?`<div class="tile"><div class="k">Most likely title game</div><div class="v">${nm(top.a)} vs ${nm(top.b)}</div><div class="sub">${pc(top.p)} of weighted outcomes</div></div>`:''}</div></div>`;
    // 3. players to watch
    const grp=sl=>{const n=(LU&&LU.slots[sl])||''; return /FLEX|OP|\//.test(n)?'FLEX':n;};
    const breakdown=g=>{const A=g.ht,Bt=g.at, ra=(LU&&LU.teams[A.id])||[], rb=(LU&&LU.teams[Bt.id])||[]; if(!ra.length||!rb.length) return '';
      const tot=r=>r.reduce((m,p)=>m+(p.espn||0),0);
      const byG=r=>{const o={}; r.forEach(p=>{const k=grp(p.s); o[k]=(o[k]||0)+(p.espn||0);}); return o;};
      const ga=byG(ra), gb=byG(rb), keys=[...new Set([...Object.keys(ga),...Object.keys(gb)])];
      const edges=keys.map(k=>({k,d:(ga[k]||0)-(gb[k]||0)})).sort((x,y)=>Math.abs(y.d)-Math.abs(x.d));
      const e=edges[0], lbl={QB:'QB',RB:'RBs',WR:'WRs',TE:'TE',FLEX:'flex spots','D/ST':'defense',K:'kicker'};
      const stars=r=>r.slice().sort((x,y)=>(y.espn||0)-(x.espn||0)).slice(0,3).map(p=>`<div class="pw-p"><span><b>${esc(p.n)}</b> <span class="sub">${p.pos} · ${esc(p.pro||'')}</span></span><span class="num">${f1(p.espn||0)}</span></div>`).join('');
      return `<div class="pw"><div class="pw-h"><span>${tlogo(A,22)} <b>${nm(A)}</b> <span class="num sub">${f1(tot(ra))}</span></span><span class="sub">vs</span><span><span class="num sub">${f1(tot(rb))}</span> <b>${nm(Bt)}</b> ${tlogo(Bt,22)}</span></div>
        <div class="pw-cols"><div>${stars(ra)}</div><div>${stars(rb)}</div></div>
        ${e&&Math.abs(e.d)>=1?`<div class="pw-edge">Biggest edge: <b>${nm(e.d>0?A:Bt)}'s ${lbl[e.k]||e.k}</b> project ${f1(Math.abs(e.d))} more</div>`:''}</div>`;};
    const watch=LU?`<div class="card" id="po-watch"><div class="head" style="margin-bottom:10px"><h3>Players to Watch</h3><span class="sub">Top projected starters · ESPN projections</span></div><div class="pw-grid">${wkGames.map(breakdown).join('')}</div></div>`:'';
    thisWeek=`<div class="pm-page"><style>.pm-page{display:grid;gap:12px}.pm-page .matchPairs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:0}.pm-page .matchPairs>section{min-width:0}.pm-page .mu{margin:0;padding:12px}.pm-page .mr-row{padding:7px 0;gap:8px}.pm-page .mr-name{font-size:15px}.pm-page .mr-score,.pm-page .mr-pre{font-size:24px;line-height:1.1}.pm-page .mr-foot{display:none}.pm-page .pm-odds-label{font-size:11px;font-weight:700;color:var(--muted);margin:5px 0}.pm-page .mr-bar{margin:8px 0 0}.pm-page .pm-fold{border:1px solid var(--line);background:var(--surface);border-radius:8px;margin-top:6px;min-width:0}.pm-page .pm-fold>summary{cursor:pointer;padding:10px 12px;font-weight:600;font-size:13px}.pm-page .pm-fold>div{padding:0 10px 10px;min-width:0;overflow-x:auto}.pm-page .cpCard{margin:0;padding:10px}.pm-page .cpSplit{gap:8px}.pm-page .grid2{gap:10px}.pm-page .card{padding:12px;margin:0}.pm-page .pm-round{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--muted);font-size:13px}.pm-page .pm-round h3{margin:0;color:var(--ink);font-size:20px}@media(max-width:700px){.pm-page .matchPairs,.pm-page .grid2{grid-template-columns:minmax(0,1fr)}.pm-page .cpSplit{grid-template-columns:1fr}.pm-page .mr-name{font-size:14px}.pm-page .mr-score,.pm-page .mr-pre{font-size:22px}}</style><div class="pm-round"><h3>${names[round]} · Week ${curWk||wks[round]}</h3><a href="#playoffs">Full Bracket ›</a></div><div class="matchPairs">${wkGames.map(g=>`<section>${muCardG(g,false,true)}<details class="pm-fold"><summary>Matchup Analysis &amp; History</summary><div>${cpTape(g)}${h2hCard(g.ht,g.at)}</div></details></section>`).join("")||"<p class=\"note\">No active playoff matchups. See the full bracket for results.</p>"}</div><details class="pm-fold"><summary>Round Outlook &amp; Title Odds</summary><div class="grid2">${worth}${upset}</div></details>${watch?`<details class="pm-fold"><summary>Players to Watch</summary><div>${watch}</div></details>`:""}</div>`;

    // 6. who's hot + 5. team profiles
    const stdev=a=>{const m=avg(a); return Math.sqrt(avg(a.map(x=>(x-m)*(x-m))));}; const allSd=S.list.map(t=>({t,sd:stdev(sc[t.id].map(x=>x.s))})).sort((a,b)=>a.sd-b.sd);
    const ppgRank=S.list.slice().sort((a,b)=>b.ppg-a.ppg);
    const l3=t=>avg(sc[t.id].slice(-3).map(x=>x.s));
    const hot=seeds.map(t=>({t,v:l3(t),d:l3(t)-t.ppg})).sort((a,b)=>b.v-a.v), hmax=Math.max(...hot.map(h=>h.v));
    const hotCard=`<div class="card" id="po-hot"><div class="head" style="margin-bottom:10px"><h3>Who's Hot</h3><span class="sub">Points per game, last 3 weeks</span></div>
      ${hot.map((h,k)=>`<div class="hot-r"><span class="rk">${k+1}</span><span><b>${nm(h.t)}</b></span><span class="hot-bar"><i style="width:${h.v/hmax*100}%"></i></span><span class="num"><b>${f1(h.v)}</b> <small class="${h.d>=0?'pos':'neg'}">${h.d>=0?'+':''}${f1(h.d)}</small></span></div>`).join('')}
      <p class="note">Small number is the gap to that team's season average.</p></div>`;
    const spark=v=>{const w=150,h=36,mn=Math.min(...v),mx=Math.max(...v),x=i=>i*(w-8)/(v.length-1)+4,y=x0=>h-4-(x0-mn)/((mx-mn)||1)*(h-8);
      return `<svg viewBox="0 0 ${w} ${h}" class="spark"><polyline fill="none" stroke="var(--accent)" stroke-width="2" points="${v.map((p,i)=>x(i)+','+y(p)).join(' ')}"/>${v.map((p,i)=>`<circle cx="${x(i)}" cy="${y(p)}" r="2.5" fill="var(--accent)"/>`).join('')}</svg>`;};
    const vsPO=t=>{let w=0,l=0; sc[t.id].forEach(x=>{if(seeds.includes(x.op)){if(x.r==='W')w++; else if(x.r==='L')l++;}}); return `${w}-${l}`;};
    const profile=t=>{const v=sc[t.id], last5=v.slice(-5).map(x=>x.s), best=v.slice().sort((a,b)=>b.s-a.s)[0], worst=v.slice().sort((a,b)=>a.s-b.s)[0], sdr=allSd.findIndex(x=>x.t===t)+1;
      return `<div class="tp"><div class="tp-h"><span class="sh-sd">${seedOf(t)}</span>${tlogo(t,28)}<span><b>${nm(t)}</b><div class="sub">${esc(t.n)}</div></span></div>
        <div class="tp-sp">${spark(last5)}<span class="sub">last 5: ${last5.map(x=>f0(x)).join(' · ')}</span></div>
        <div class="tp-stats"><div><span class="sub">PPG</span><b class="num">${f1(t.ppg)}</b><small>${ord(ppgRank.indexOf(t)+1)}</small></div><div><span class="sub">Best</span><b class="num">${f1(best.s)}</b><small>Wk ${best.wk}</small></div><div><span class="sub">Worst</span><b class="num">${f1(worst.s)}</b><small>Wk ${worst.wk}</small></div><div><span class="sub">Steadiness</span><b class="num">${ord(sdr)}</b><small>±${f0(allSd[sdr-1].sd)}</small></div><div><span class="sub">vs playoff teams</span><b class="num">${vsPO(t)}</b><small>&nbsp;</small></div></div></div>`;};
    const profiles=`<div class="card" id="po-prof"><div class="head" style="margin-bottom:12px"><h3>Team Profiles</h3><span class="sub">Regular season · ranks out of ${S.list.length}</span></div><div class="tp-grid">${seeds.map(profile).join('')}</div>
      <p class="note"><span class="ph-only">Swipe for all six teams. </span>Steadiness ranks how little a team's weekly score swings (1st is the steadiest).</p></div>`;
    // 7. possible semifinal history
    const semiRow=(top,cands)=>`<div class="ps-h">${tlogo(top,22)} <b>${seedOf(top)} ${nm(top)}</b> could face</div>${cands.map(([o,p])=>{const h=C[top.m].h2h[o.m]||{w:0,l:0,t:0,list:[]}; const po=h.list.filter(x=>x.po);
      const pw=po.filter(x=>x.r==='W').length;
      return `<div class="ps-r"><span><b>${seedOf(o)} ${nm(o)}</b> <span class="sub">${pc(p)} to get there</span></span><span class="num">${h.w}-${h.l}${h.t?'-'+h.t:''}<small>all-time</small></span><span class="num">${po.length?`${pw}-${po.length-pw}`:'–'}<small>playoffs</small></span></div>`;}).join('')}`;
    const sCand=(qx,qy,g)=>{const w=g?win(g):null; if(w) return [[w,1]]; const p=wp(sd(qx),sd(qy),wks[0]); return [[sd(qx),p],[sd(qy),1-p]].sort((a,b)=>b[1]-a[1]);};
    const semis=gS1&&gS2?'':`<div class="card" id="po-semis"><div class="head" style="margin-bottom:10px"><h3>Possible Semifinals</h3><span class="sub">Week ${wks[1]} · records from the bye team's side</span></div>
      <div class="ps-grid"><div>${semiRow(sd(1),sCand(4,5,g4))}</div><div>${semiRow(sd(2),sCand(3,6,g3))}</div></div></div>`;
    // 8. every possible title game
    const topH=[1,4,5].map(sd), botH=[2,3,6].map(sd);
    const pairP=(a,b)=>{const v=BS.pairs[a.id+'-'+b.id]; return v?{p:v.n/BS.N,aw:v.a/v.n}:{p:0,aw:wp(a,b,wks[2])};};
    const tg=`<div class="card" id="po-tg"><div class="head" style="margin-bottom:10px"><h3>Every Possible Title Game</h3><span class="sub">Chance of each matchup · favorite in it</span></div>
      <div class="tblwrap"><table class="pot tgt"><thead><tr><th></th>${botH.map(t=>`<th class="r">${seedOf(t)} ${nm(t)}</th>`).join('')}</tr></thead><tbody>
      ${topH.map(a=>`<tr><td class="pin"><b>${seedOf(a)} ${nm(a)}</b></td>${botH.map(b=>{const x=pairP(a,b), aw=x.p?x.aw:wp(a,b,wks[2]), f=aw>=.5?a:b;
        return `<td class="r tg-c" style="background:color-mix(in srgb,var(--gold) ${Math.round(x.p/(top?top.p:1)*45)}%,transparent)"><b class="num">${pc(x.p)}</b><small>${nm(f)} ${pc(Math.max(aw,1-aw))}</small></td>`;}).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="note">Rows are the top half of the bracket (1, 4, 5), columns the bottom half (2, 3, 6). The small line is who would be favored in that title game.</p></div>`;
    histSec=historySays(seeds,P,wks,curWk,t=>nextOpp(t));
    teamsSec=`<div class="grid2">${hotCard}${semis||tg}</div>${profiles}${semis?tg:''}`;
  }

  // ---- 5. title race
  let race=''; oddsHistory(); const H=(ODDS_HIST||[]).filter(h=>h.t);
  if(H.length){const PAL=['#c8102e','#2a7fbf','#b8860b','#1f8a4c','#7b3fa0','#e07b00'];
    const xs=[...H.map(h=>'Wk '+h.wk),'Now'];
    const ser=seeds.map((t,k)=>({name:M[t.m].short,color:PAL[k],w:2.4,pts:[...H.map(h=>['Wk '+h.wk,h.t[t.id]*100]),['Now',P(t,'title')*100]]}));
    const pk=t=>H.reduce((b,h)=>h.t[t.id]>b.p?{p:h.t[t.id],wk:h.wk}:b,{p:0});
    const lead=seeds.slice().sort((a,b)=>P(b,'title')-P(a,'title'))[0], lp=pk(lead);
    const riser=seeds.map(t=>({t,d:P(t,'title')-H[H.length-1].t[t.id]})).sort((a,b)=>b.d-a.d)[0];
    race=`<div class="card" id="po-race"><div class="head" style="margin-bottom:6px"><h3>Title Odds Race</h3><span class="sub">the six ${locked?'':'likeliest '}playoff teams, week by week</span></div>
      <p class="note" style="margin:0 0 6px">${nm(lead)} peaked at ${pc(lp.p)} in Week ${lp.wk}${riser&&riser.d>.005?`. Biggest mover since Week ${H[H.length-1].wk}: ${nm(riser.t)}, up ${f0(riser.d*100)} points`:''}.</p>
      <div class="ch-d">${lineChart({xs,series:ser,yMin:0,yFmt:v=>v.toFixed(0)+'%',h:300,endLabels:1})}</div><div class="ch-m">${lineChart({xs,series:ser,yMin:0,yFmt:v=>v.toFixed(0)+'%',h:380,endLabels:1,w:380})}</div></div>`;}

  const history=`<section id="po-hist"><div class="po-tabs" role="tablist"><button type="button" class="on" onclick="poTab(this,'po-seedh')">History by Seed</button><button type="button" onclick="poTab(this,'po-bye')">With A Bye</button><button type="button" onclick="poTab(this,'po-fh')">The Field's History</button></div>${seedHistory(seeds,t=>pc(P(t,'title')))}${withBye(seeds)}${fieldHistory(seeds,!locked)}</section>`+histSec;

  const [key,year,week,home]=location.hash.slice(9).split('/'),past=DONE.includes(+year)&&SEASONS[+year];
  const detail=key==='-game'&&cupGames.find(g=>g.y===+year&&g.wk===+week&&g.ht.id===+home);
  const historic=detail||key==='-year'&&past;
  const panels=[['','Bracket'],['-matchups','Matchups'],['-odds','Odds'],['-teams','Teams'],['-history','History'],['-championship','Championship']];
  const tab=detail?'-history':panels.some(a=>a[0]===key)?key:'';
  const mode=key==='-predict'?'predict':key==='-simulate'?'simulate':'official',prob=t=>P(t,'title');
  if(locked&&mode==='predict'&&year&&/^\d+(,\d+){4}$/.test(year)&&cpQuery!==year){
    cpQuery=year;picks=cpClean(B,year.split(',').map(Number));cupToast='Shared picks loaded. Save a scenario to keep them.';
  }
  let body='';
  if(detail)body=cpGameDetail(detail);
  else if(historic)body=cpArchiveGrid(past);
  else if(tab==='-matchups')body=thisWeek||'<p class="note">Matchups will appear when the playoff field is locked.</p>';
  else if(tab==='-odds'){
    const focus=seeds.find(t=>String(t.id)===cpTeam);
    const chart=focus?lineChart({xs:[...H.map(h=>'Wk '+h.wk),'Now'],series:[{name:M[focus.m].short,color:PAL[0],w:3,pts:[...H.map(h=>['Wk '+h.wk,h.t[focus.id]*100]),['Now',prob(focus)*100]]}],yMin:0,yFmt:v=>v.toFixed(0)+'%',w:Math.min(innerWidth-70,940),h:285}):race;
    body=field+'<div class="cpTools"><select id="cpTrend" aria-label="Title odds trend"><option value="">All Teams</option>'+seeds.map(t=>cpOpt(t.id,M[t.m].short,cpTeam)).join('')+'</select></div>'+chart+(locked?cpOdds(B,H):'')+seedGrid;
  }
  else if(tab==='-teams')body=(locked?cpPower(B,prob):'')+teamsSec;
  else if(tab==='-history')body=cpHistory()+history;
  else if(tab==='-championship')body=cpChampions({seeds},prob);
  else body=locked?cpBrackets(B,mode)+cpOverview(B,NM,prob):bracket+oddsStrip;
  return `<div class="postseason">
    <header class="runHead runHero"><div><h2>${historic?year:CUR} Playoffs</h2><div class="runInfo">${historic?'Season Archive':(locked?names[round]+' · Week '+wks[round]:'Projected seeds')+' · '+(scoreLabel())+'<span id="cpClock"></span>'}</div></div><div class="runHeadControls">${!historic&&livePage()?'<button class="xbtn" onclick="checkScores(this)">Refresh Scores</button><small role="status" id="feedmsg"></small>':''}${cpSeasonSelect(historic?year:CUR)}</div></header>
    <nav class="runNav" aria-label="Playoff sections">${panels.map(([k,name])=>`<a href="#playoffs${k}" ${k===tab?'aria-current="page"':''}>${name}</a>`).join('')}</nav>
    <div class="runPanel">${body}</div>${historic?'':`<div class="runSource">${notes()}</div>`}
  </div>`;
}

// record of the higher seed in first-round games between two seeds, six-team seasons
function seedFirstRound(hi,lo){let w=0,l=0;
  DONE.filter(y=>SEASONS[y].po===6&&SEASONS[y].complete).forEach(y=>{const S=SEASONS[y], po=S.games.filter(g=>g.po&&!g.tie), wk=Math.min(...po.map(g=>g.wk));
    po.filter(g=>g.wk===wk).forEach(g=>{const a=g.ht.seed,b=g.at.seed; if(Math.min(a,b)!==hi||Math.max(a,b)!==lo) return; const H=a===hi?g.ht:g.at; if(g.ws===(H===g.ht?g.hs:g.as)) w++; else l++;});});
  return {w,l};}
// ---- steady vs boom: does consistency win, and do you need studs to go off in the playoffs?
function steadyBoom(seeds){
  const sg=v=>(v>=0?'+':'−')+Math.abs(v).toFixed(2), pcx=(a,b)=>b?f0(a/b*100)+'%':'–', nm=t=>esc(M[t.m].short);
  const stdev=a=>{const m=avg(a); return Math.sqrt(avg(a.map(x=>(x-m)*(x-m))));};
  const prof={}; // team -> {ppg, cv, v}
  const ys=DONE.filter(y=>SEASONS[y].po>0&&SEASONS[y].complete);
  ys.concat(CUR).forEach(y=>{const S=SEASONS[y]; S.list.forEach(t=>{const v=S.games.filter(g=>!g.po&&(g.ht===t||g.at===t)).map(g=>g.ht===t?g.hs:g.as); if(v.length<4) return; const m=avg(v); prof[t.y+'-'+t.id]={t,v,m,sd:stdev(v),cv:stdev(v)/m};});});
  const P=t=>prof[t.y+'-'+t.id];
  // regular season
  const regG=GAMES.filter(g=>!g.po&&!g.tie&&ys.includes(g.y)&&P(g.ht)&&P(g.at));
  const won=(g,t)=>g.ws===(g.ht===t?g.hs:g.as);
  const volW=regG.filter(g=>{const a=P(g.ht),b=P(g.at), v=a.cv>b.cv?g.ht:g.at; return won(g,v);}).length;
  const evenG=regG.filter(g=>Math.abs(P(g.ht).m/P(g.at).m-1)<.03), evenSteady=evenG.filter(g=>won(g,P(g.ht).cv<P(g.at).cv?g.ht:g.at)).length;
  // playoffs (single-week games)
  const poG=GAMES.filter(g=>g.po&&!g.multi&&!g.tie&&ys.includes(g.y)&&P(g.ht)&&P(g.at));
  const poVol=poG.filter(g=>won(g,P(g.ht).cv>P(g.at).cv?g.ht:g.at)).length;
  const z=(t,s)=>(s-P(t).m)/P(t).sd;
  const wz=poG.map(g=>{const w=g.wt; return z(w,w===g.ht?g.hs:g.as);}), lz=poG.map(g=>{const l=g.lt; return z(l,l===g.ht?g.hs:g.as);});
  const aboveAvg=wz.filter(x=>x>0).length;
  // champions' steadiness rank within their playoff field
  const ch=ys.filter(y=>SEASONS[y].champ&&SEASONS[y].po===6).map(y=>{const S=SEASONS[y], f=S.list.filter(t=>t.made&&P(t)).sort((a,b)=>P(a).cv-P(b).cv); return {y,t:S.champ,rank:f.indexOf(S.champ)+1,n:f.length};}).filter(c=>c.rank>0);
  const chAvg=avg(ch.map(c=>c.rank)), chTop=ch.filter(c=>c.rank===1), chBot=ch.filter(c=>c.rank===c.n);
  // players: top scorer in each playoff game (needs the playoff box scores)
  let players='';
  const PB=window.HIST&&window.HIST.PB;
  if(!window.HIST) window.needHist();
  if(PB&&PB.length){const BENCH=new Set([20,21,24]);
    const pts=(y,wk,tid)=>PB.filter(r=>r[0]===y&&r[1]===wk&&r[2]===tid&&!BENCH.has(r[5])).map(r=>r[4]).sort((a,b)=>b-a);
    const rows=poG.map(g=>{const a=pts(g.y,g.wk,g.ht.id), b=pts(g.y,g.wk,g.at.id); if(!a.length||!b.length) return null; const aw=g.wt===g.ht;
      return {g, wTop:aw?a[0]:b[0], lTop:aw?b[0]:a[0], wShare:(aw?a[0]/g.hs:b[0]/g.as), lShare:(aw?b[0]/g.as:a[0]/g.hs), w30:(aw?a:b).filter(x=>x>=30).length, l30:(aw?b:a).filter(x=>x>=30).length};}).filter(Boolean);
    if(rows.length){const topWon=rows.filter(r=>r.wTop>r.lTop).length, w30=rows.filter(r=>r.w30>0).length, l30=rows.filter(r=>r.l30>0).length, onlyW=rows.filter(r=>r.w30>0&&r.l30===0).length, onlyL=rows.filter(r=>r.l30>0&&r.w30===0).length;
      const shareW=avg(rows.map(r=>r.wShare)), shareL=avg(rows.map(r=>r.lShare));
      players=`<div class="mx-lbl" style="margin-top:14px">Do you need a stud to go off?</div><div class="tiles">
        <div class="tile"><div class="k">Best player wins it</div><div class="v num">${topWon}-${rows.length-topWon}</div><div class="sub">team with the game's top scorer, ${pcx(topWon,rows.length)}</div></div>
        <div class="tile"><div class="k">A 30-point game</div><div class="v num">${onlyW}-${onlyL}</div><div class="sub">when only one side had a 30+ point player</div></div>
        <div class="tile"><div class="k">Top player's share</div><div class="v num">${f0(shareW*100)}%</div><div class="sub">of winners' points, vs ${f0(shareL*100)}% for losers</div></div></div>
        <p class="note">Playoff box scores from ${Math.min(...rows.map(r=>r.g.y))} on (${rows.length} games). Starters only. Before 2018, only games where ESPN still has both full lineups count.</p>`;}}
  else players=`<p class="note" style="margin-top:12px">Player-level numbers (top scorer in every playoff game) are loading from ESPN and will show here after the next data refresh.</p>`;
  // this year's field
  const cur=seeds.filter(t=>P(t)).map(t=>({t,cv:P(t).cv,sd:P(t).sd})).sort((a,b)=>a.cv-b.cv);
  return `<div class="card" id="po-steady"><div class="head" style="margin-bottom:10px"><h3>Steady vs Boom</h3><span class="sub">${ys[0]}–${ys[ys.length-1]} · ${regG.length} Regular-Season and ${poG.length} Playoff Games</span></div>
    <p class="note" style="margin:0 0 10px">Steady teams win in the regular season, and it doesn't flip in the playoffs: boom-or-bust teams win at the same low rate either way. But winning in the playoffs usually takes a big week. Winners scored ${sg(avg(wz))} standard deviations above their own average; losers ${sg(avg(lz))}.</p>
    <div class="tiles">
      <div class="tile"><div class="k">Steadier team, even matchup</div><div class="v num">${pcx(evenSteady,evenG.length)}</div><div class="sub">regular-season wins when the two averages were within 3%</div></div>
      <div class="tile"><div class="k">Boom-or-bust team wins</div><div class="v num">${pcx(volW,regG.length)}</div><div class="sub">regular season · ${pcx(poVol,poG.length)} in the playoffs (${poVol}-${poG.length-poVol})</div></div>
      <div class="tile"><div class="k">Champions' steadiness</div><div class="v num">${chAvg.toFixed(1)}</div><div class="sub">average rank in the 6-team field (1 = steadiest) · ${chTop.length} steadiest, ${chBot.length} least steady</div></div>
      <div class="tile"><div class="k">Winners above their average</div><div class="v num">${aboveAvg} of ${wz.length}</div><div class="sub">playoff winners who beat their season average</div></div></div>
    ${players}
    <div class="mx-lbl" style="margin-top:14px">${CUR} field, steadiest first</div>
    <div class="sb-row">${cur.map((x,k)=>`<span class="sb-chip"><b>${k+1}</b> ${nm(x.t)} <span class="sub">±${f0(x.sd)}</span></span>`).join('')}</div>
    <p class="note">"Steady" means a smaller week-to-week swing relative to a team's own average. Two-week playoff games (2011–2014) are left out of the playoff numbers.</p></div>`;
}
// ---- what history says about this year's field
function historySays(seeds,P,wks,curWk,opps){
  const pc=p=>p>=.9995?'>99.9%':p<=0?'0%':p<.005?'<1%':f0(p*100)+'%', sg=v=>(v>=0?'+':'−')+f1(Math.abs(v)), nm=t=>esc(M[t.m].short);
  const PS=DONE.filter(y=>SEASONS[y].po>0&&SEASONS[y].complete&&SEASONS[y].games.some(g=>g.po));
  // 1. clutch rating: playoff scoring vs regular season, single-week games only
  const clutch=m=>{const mine=GAMES.filter(g=>!g.multi&&SEASONS[g.y].complete&&(g.h===m||g.a===m)), sc=g=>g.h===m?g.hs:g.as;
    const po=mine.filter(g=>g.po), reg=mine.filter(g=>!g.po); if(!po.length) return null;
    // compare each playoff game to that season's regular-season average, so scoring eras don't skew it
    const dif=po.map(g=>{const r=reg.filter(x=>x.y===g.y); return r.length?sc(g)-avg(r.map(sc)):0;});
    return {n:po.length,ppg:avg(po.map(sc)),d:avg(dif),w:po.filter(g=>g.ws===sc(g)&&!g.tie).length,l:po.filter(g=>g.ls===sc(g)&&!g.tie).length};};
  const all=C.filter(c=>c.active).map(c=>({c,x:clutch(c.i)})).filter(r=>r.x&&r.x.n>=3).sort((a,b)=>b.x.d-a.x.d);
  const inF=m=>seeds.some(t=>t.m===m);
  const clutchCard=`<div class="card" id="po-clutch"><div class="head" style="margin-bottom:10px"><h3>Clutch Rating</h3><span class="sub">Playoff scoring vs that season's regular season</span></div>
    <div class="tblwrap"><table class="pot clt"><thead><tr><th class="r">#</th><th>Manager</th><th class="r">Clutch</th><th class="r ph-h">Playoff PPG</th><th class="r">Games</th><th class="r">W-L</th></tr></thead><tbody>
    ${all.map((r,k)=>`<tr class="${inF(r.c.i)?'cl-in':'cl-out'}"><td class="r num">${k+1}</td><td class="pin">${mlink(r.c.i,M[r.c.i].short)}${inF(r.c.i)?' <span class="pf-chip in">2026</span>':''}</td><td class="r num"><b class="${r.x.d>=0?'pos':'neg'}">${sg(r.x.d)}</b></td><td class="r num ph-h">${f1(r.x.ppg)}</td><td class="r num">${r.x.n}</td><td class="r num">${r.x.w}-${r.x.l}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">Clutch is how many more (or fewer) points a manager scores in playoff games than his regular-season average that same year. Managers with at least 3 playoff games. Two-week playoff games from 2011–2013 are left out.</p></div>`;
  // 2. champion profiles
  const prof=y=>{const S=SEASONS[y], ch=S.champ; if(!ch) return null; const L=S.list, regG=S.games.filter(g=>!g.po);
    const last3=t=>{const v=regG.filter(g=>g.ht===t||g.at===t).sort((a,b)=>a.wk-b.wk).slice(-3).map(g=>g.ht===t?g.hs:g.as); return avg(v);};
    const ppgR=L.slice().sort((a,b)=>b.ppg-a.ppg).indexOf(ch)+1, formD=last3(ch)-ch.ppg;
    const formR=L.slice().sort((a,b)=>(last3(b)-b.ppg)-(last3(a)-a.ppg)).indexOf(ch)+1;
    return {y,ch,seed:ch.seed,ppgR,formD,formR,rec:rec(ch.w,ch.l,ch.t)};};
  const champs=PS.map(prof).filter(Boolean).filter(p=>p.seed);
  const n=champs.length;
  const crit=[
    {k:'Top-3 scoring offense',hit:p=>p.ppgR<=3,cur:t=>t.ppgR<=3},
    {k:'Top-2 seed',hit:p=>p.seed<=2,cur:t=>t.seed<=2},
    {k:'Hot finish (last 3 weeks above his average)',hit:p=>p.formD>0,cur:t=>t.formD>0},
    {k:'Record 3+ games over .500',hit:p=>p.ch.w-p.ch.l>=3,cur:t=>t.t.w-t.t.l>=3}];
  crit.forEach(c=>c.n=champs.filter(c.hit).length);
  const NM=nowModel(), cs=curS, l3=t=>avg(NM.sc[t.id].slice(-3).map(x=>x.s));
  const curP=seeds.map(t=>({t,seed:t.seed,ppgR:cs.list.slice().sort((a,b)=>b.ppg-a.ppg).indexOf(t)+1,formD:l3(t)-t.ppg}));
  const look=x=>{const hits=crit.filter(c=>c.cur(x)); return {hits,score:crit.reduce((m,c)=>m+(c.cur(x)?c.n/n:0),0)/crit.reduce((m,c)=>m+c.n/n,0)};};
  const champCard=`<div class="card" id="po-champs"><div class="head" style="margin-bottom:10px"><h3>Champion Profiles</h3><span class="sub">Every Champion Since ${champs[0]?champs[0].y:''} · ${n} Titles</span></div>
    <div class="tiles">${crit.map(c=>`<div class="tile"><div class="k">${c.k}</div><div class="v num">${c.n} of ${n}</div><div class="sub">champions</div></div>`).join('')}</div>
    <div class="tblwrap" style="margin-top:12px"><table class="pot chp"><thead><tr><th>Year</th><th>Champion</th><th class="r">Seed</th><th class="r">Record</th><th class="r">Scoring rank</th><th class="r ph-h">Last 3 vs avg</th></tr></thead><tbody>
    ${champs.slice().reverse().map(p=>`<tr><td class="num"><b>${p.y}</b></td><td class="pin">${mlink(p.ch.m,M[p.ch.m].short)}</td><td class="r num">${p.seed}</td><td class="r num">${p.rec}</td><td class="r num">${ord2(p.ppgR)}</td><td class="r num ph-h"><span class="${p.formD>=0?'pos':'neg'}">${sg(p.formD)}</span></td></tr>`).join('')}</tbody></table></div>
    <div class="mx-lbl" style="margin-top:14px">2026 Champion Lookalike</div>
    <div class="lk-grid">${curP.map(x=>({x,l:look(x)})).sort((a,b)=>b.l.score-a.l.score).map(({x,l})=>`<div class="lk"><div class="lk-h"><span class="sh-sd">${x.seed}</span><b>${nm(x.t)}</b><span class="lk-s num">${f0(l.score*100)}</span></div>
      <div class="lk-c">${crit.map(c=>`<span class="${c.cur(x)?'ok':'no'}">${c.cur(x)?'✓':'✕'} ${c.k.replace(' (last 3 weeks above his average)','')}</span>`).join('')}</div></div>`).join('')}</div>
    <p class="note">The lookalike score (0–100) weights each trait by how many past champions had it. It's a history check, not a prediction, and it isn't used in the odds.</p></div>`;
  // 3. history report per team
  const seedRec=(k)=>{let w=0,l=0,t=0; DONE.filter(y=>SEASONS[y].po===6&&SEASONS[y].complete).forEach(y=>{const S=SEASONS[y]; const tm=S.list.find(x=>x.made&&x.seed===k); if(!tm) return; S.games.filter(g=>g.po&&(g.ht===tm||g.at===tm)).forEach(g=>{if(g.tie) return; if(g.ws===(g.ht===tm?g.hs:g.as)) w++; else l++;}); if(S.champ===tm) t++;}); return {w,l,t};};
  const report=x=>{const t=x.t, c=C[t.m], cl=clutch(t.m), sr=seedRec(t.seed), lt=c.titles.filter(y=>y<CUR).slice(-1)[0], o=opps(t), items=[];
    // each item: [good?, text, weight]; the history score is the weighted share of good signs
    if(cl) items.push([cl.d>=0,`Clutch ${sg(cl.d)} per playoff game (${cl.n} games, ${cl.w}-${cl.l})`,1]); else items.push([null,'No playoff games yet',0]);
    items.push([sr.w>=sr.l,`All ${t.seed} seeds since 2015: ${sr.w}-${sr.l} in the playoffs, ${sr.t?`${sr.t} title${sr.t===1?'':'s'}`:'never won a championship'}`,1]);
    if(o){const h=c.h2h[o.m]||{list:[]}, po=h.list.filter(z=>z.po), pw=po.filter(z=>z.r==='W').length; items.push(po.length?[pw>=po.length-pw,`${pw}-${po.length-pw} vs ${nm(o)} in the playoffs`,.5]:[null,`Never met ${nm(o)} in the playoffs`,0]);}
    items.push([lt?CUR-lt<=5:false,lt?`His last title: ${lt} (${CUR-lt} year${CUR-lt===1?'':'s'} ago)`:'Still chasing his first title',.5]);
    items.push([x.formD>=0,`Last 3 weeks ${sg(x.formD)} vs his average`,1]);
    const hits=crit.filter(c2=>c2.cur(x)), lk=look(x).score;
    items.push([hits.length>=3?true:hits.length===2?null:false,`Champion profile: ${hits.length} of ${crit.length} traits${hits.length?` (${hits.map(c2=>c2.k.replace(' (last 3 weeks above his average)','').toLowerCase()).join(', ')})`:''}`,1.5]);
    const tw=items.reduce((m,it)=>m+(it[0]==null?0:it[2]),0), gw=items.reduce((m,it)=>m+(it[0]===true?it[2]:0),0), score=tw?Math.round(gw/tw*100):50;
    return `<div class="hr"><div class="hr-h"><span class="sh-sd">${t.seed}</span>${tlogo(t,24)}<b>${nm(t)}</b><span class="hr-odds sub">${pc(P(t,'title'))} title</span></div>
      ${items.map(([g,txt])=>`<div class="hr-i ${g===true?'up':g===false?'dn':''}">${g===true?'▲':g===false?'▼':'•'} ${txt}</div>`).join('')}
      <div class="hr-f"><span class="sub">History score</span><b class="num ${score>=60?'pos':score<40?'neg':''}">${score}</b></div></div>`;};
  const reportCard=`<div class="card" id="po-report"><div class="head" style="margin-bottom:12px"><h3>History Report</h3><span class="sub">What the Past Says About Each Team</span></div><div class="hr-grid">${curP.map(report).join('')}</div>
    <p class="note"><span class="ph-only">Swipe for all six teams. </span>▲ is a good sign from history, ▼ a bad one. The history score is the share of good signs, with the champion profile counting most and head-to-head and title recency counting half. Seed stats start in 2015, when the six-team playoff began; everything about the manager himself (clutch, titles, head-to-head) goes back to 2011. None of this changes the odds, which come only from this season's scoring and lineups.</p></div>`;
  return `<h2 class="po-sh" id="po-history">What History Says</h2>${reportCard}${steadyBoom(seeds)}${clutchCard}${champCard}`;
}
const ord2=n=>n+(['th','st','nd','rd'][(n%100-20)%10]||['th','st','nd','rd'][n%100]||'th');
// ---- how bye teams have done (six-team seasons)
function withBye(cur){
  const ys=DONE.filter(y=>SEASONS[y].po===6&&SEASONS[y].complete); if(!ys.length) return '';
  const rows=[];
  ys.forEach(y=>{const S=SEASONS[y], po=S.games.filter(g=>g.po), wks=[...new Set(po.map(g=>g.wk))].sort((a,b)=>a-b); if(wks.length<3) return;
    const sc=(g,t)=>g.ht===t?g.hs:g.as;
    po.filter(g=>g.wk===wks[1]).forEach(g=>{const b=g.ht.seed<g.at.seed?g.ht:g.at, o=b===g.ht?g.at:g.ht; if(b.seed>2) return;
      const q=po.find(x=>x.wk===wks[0]&&(x.ht===o||x.at===o)), fin=po.find(x=>x.wk===wks[2]&&(x.ht===b||x.at===b));
      rows.push({y,b,o,bs:sc(g,b),os:sc(g,o),win:sc(g,b)>sc(g,o),oq:q?sc(q,o):null,title:S.champ===b});});});
  if(!rows.length) return '';
  const n=rows.length, W=rows.filter(r=>r.win).length, titles=rows.filter(r=>r.title).length;
  const by=k=>rows.filter(r=>r.b.seed===k), rec=a=>`${a.filter(r=>r.win).length}-${a.filter(r=>!r.win).length}`;
  const dOwn=a=>avg(a.map(r=>r.bs-r.b.ppg)), cold=rows.filter(r=>r.bs<r.b.ppg).length, favs=rows.filter(r=>r.b.ppg>r.o.ppg), favW=favs.filter(r=>r.win).length;
  const oq=rows.filter(r=>r.oq!=null), oqAvg=avg(oq.map(r=>r.oq)), oqHot=avg(oq.map(r=>r.oq-r.o.ppg));
  const sg=v=>(v>=0?'+':'−')+f1(Math.abs(v));
  const tile=(k,v,sub)=>`<div class="tile"><div class="k">${k}</div><div class="v num">${v}</div><div class="sub">${sub}</div></div>`;
  const yrs=[...new Set(rows.map(r=>r.y))].sort((a,b)=>b-a);
  const cell=r=>r?`<span class="${r.win?'pos':'neg'}"><b>${r.win?'W':'L'}</b></span> <span class="num">${f1(r.bs)}–${f1(r.os)}</span> <span class="sub">vs ${r.o.seed} ${esc(M[r.o.m].short)}${r.title?' · 🏆':''}</span>`:'';
  let now='';
  if(cur&&cur.length>=2){const NM=nowModel(), l3=t=>avg(NM.sc[t.id].slice(-3).map(x=>x.s));
    now=`<p class="note" style="margin:12px 0 0"><b>This year:</b> ${cur.slice(0,2).map(t=>{const a=by(t.seed); return `${esc(M[t.m].short)} (${t.seed} seed, ${a.length?rec(a)+' history in this spot':'no history'}) has averaged ${f1(l3(t))} over the last 3 weeks, ${sg(l3(t)-t.ppg)} vs his season average`;}).join('. ')}.</p>`;}
  return `<div class="card" id="po-bye"><div class="head" style="margin-bottom:10px"><h3>With A Bye</h3><span class="sub">Six-Team Playoffs · ${ys[0]}–${ys[ys.length-1]} · ${n} Bye Teams</span></div>
    <p class="note" style="margin:0 0 10px">The bye helps win titles but not the semifinal. Bye teams are ${W}-${n-W} in the semis, even though they had the better scoring average in ${favs.length} of those ${n} games (and won ${favW}). Still, they've produced ${titles} of ${ys.length} champions.</p>
    <div class="tiles">${tile('1 seeds in the semis',rec(by(1)),`${sg(dOwn(by(1)))} vs their own average`)}${tile('2 seeds in the semis',rec(by(2)),`${sg(dOwn(by(2)))} vs their own average`)}${tile('Below their average',`${cold} of ${n}`,'bye teams in the semifinal')}${tile('Opponents came in hot',f1(oqAvg),`first-round score, ${sg(oqHot)} vs their average`)}</div>
    <div class="tblwrap" style="margin-top:12px"><table class="pot byt"><thead><tr><th>Year</th><th>1 seed in the semifinal</th><th>2 seed in the semifinal</th></tr></thead><tbody>
    ${yrs.map(y=>`<tr><td class="num"><b>${y}</b></td><td>${cell(rows.find(r=>r.y===y&&r.b.seed===1))}</td><td>${cell(rows.find(r=>r.y===y&&r.b.seed===2))}</td></tr>`).join('')}</tbody></table></div>
    ${now}<p class="note">Starts in 2015, the first season with byes. "Own average" is the bye team's regular-season points per game. 🏆 marks the bye teams that went on to win the title.</p></div>`;
}
// ---- history by seed (six-team format seasons)
function seedHistory(cur,P){
  const ys=DONE.filter(y=>SEASONS[y].po===6&&SEASONS[y].complete);
  if(!ys.length) return '';
  const st={}; for(let k=1;k<=6;k++) st[k]={n:0,semi:0,fin:0,title:0,w:0,l:0,champs:[]};
  const mu={}; const addM=(key,hiWon)=>{const m=mu[key]=mu[key]||{hi:0,lo:0}; if(hiWon)m.hi++; else m.lo++;};
  ys.forEach(y=>{const S=SEASONS[y], po=S.games.filter(g=>g.po&&!g.tie), wks=[...new Set(po.map(g=>g.wk))].sort((a,b)=>a-b);
    S.list.filter(t=>t.made&&t.seed<=6).forEach(t=>{const x=st[t.seed]; x.n++;
      const mine=po.filter(g=>g.ht===t||g.at===t);
      mine.forEach(g=>{if(g.ws===(g.ht===t?g.hs:g.as))x.w++; else x.l++;});
      if(t.seed<=2||mine.some(g=>g.wk===wks[1])) x.semi++;
      if(mine.some(g=>g.wk===wks[wks.length-1])) x.fin++;
      if(S.champ===t){x.title++; x.champs.push({y,t});}});
    po.forEach(g=>{const a=g.ht,b=g.at, hi=a.seed<b.seed?a:b, lo=hi===a?b:a, hiWon=g.ws===(hi===g.ht?g.hs:g.as);
      const r=wks.indexOf(g.wk); addM(r===0?`${hi.seed}v${lo.seed}`:r===1?`${hi.seed}vQF`:'final',hiWon);});});
  const n=ys.length, pc0=(a,b)=>b?f0(a/b*100)+'%':'–';
  const bar=(a,b)=>`<span class="sh-bar"><i style="width:${b?a/b*100:0}%"></i></span>`;
  const rows=[1,2,3,4,5,6].map(k=>{const x=st[k], t=cur&&cur[k-1];
    return `<tr><td class="r"><span class="sh-sd">${k}</span></td>
      <td class="pin">${t?`<span class="tl-row">${tlogo(t,20)}<span><b>${esc(M[t.m].short)}</b>${P?`<div class="sub">${P(t)} title</div>`:''}</span></span>`:'<span class="sub">–</span>'}</td>
      <td class="r num ph-h">${k<=2?'<span class="sub">Bye</span>':`${x.semi}/${x.n}`}</td>
      <td class="r num">${x.fin}/${x.n}</td>
      <td class="r num sh-t"><b>${x.title}</b>${bar(x.title,n)}</td>
      <td class="r num ph-h">${x.w}-${x.l}</td>
      <td class="sh-ch ph-h">${x.champs.length?x.champs.map(c=>`<a class="sub" href="#season-${c.y}">${String(c.y).slice(2).padStart(3,"'")} ${esc(M[c.t.m].short)}</a>`).join(' · '):'<span class="sub">None yet</span>'}</td></tr>`;}).join('');
  const mrec=(key,lbl,hiLbl,loLbl)=>{const m=mu[key]; if(!m) return ''; const t=m.hi+m.lo;
    const up=m.lo>m.hi; return `<div class="sh-m"><span class="sh-l">${lbl}</span><b class="num">${m.hi}-${m.lo}</b><span class="sh-bar2"><i style="width:${m.hi/t*100}%"></i></span><span class="sub">${up?`${loLbl[0].toUpperCase()+loLbl.slice(1)} win ${pc0(m.lo,t)}`:m.hi>m.lo?`${hiLbl[0].toUpperCase()+hiLbl.slice(1)} wins ${pc0(m.hi,t)}`:'Dead even'}</span></div>`;};
  const best=[1,2,3,4,5,6].sort((a,b)=>st[b].title-st[a].title)[0];
  const low=[6,5,4,3,2,1].find(k=>st[k].title);
  const lbl={'4v5':['4 seeds','5 seeds'],'3v6':['3 seeds','6 seeds'],'1vQF':['1 seeds','4/5 seeds'],'2vQF':['2 seeds','3/6 seeds']};
  const wow=Object.entries(lbl).map(([k,l])=>({k,l,m:mu[k]})).filter(x=>x.m&&x.m.hi+x.m.lo>=6).map(x=>({...x,r:Math.max(x.m.hi,x.m.lo)/(x.m.hi+x.m.lo)})).sort((a,b)=>b.r-a.r)[0];
  const wowTxt=wow&&wow.r>=.8?(wow.m.hi>=wow.m.lo?` ${wow.l[0]} are ${wow.m.hi}-${wow.m.lo} against ${wow.l[1]}.`:` ${wow.l[1]} are ${wow.m.lo}-${wow.m.hi} against ${wow.l[0]}.`):'';
  const curNote=cur&&wow&&wow.k==='4v5'&&cur[3]&&cur[4]?` This year that's ${esc(M[cur[3].m].short)} vs ${esc(M[cur[4].m].short)}.`:'';
  return `<div class="card" id="po-seedh"><div class="head" style="margin-bottom:10px"><h3>History by Seed</h3><span class="sub">six-team playoffs · ${ys[0]}–${ys[ys.length-1]} · ${n} seasons</span></div>
    <p class="note" style="margin:0 0 10px">${best} seeds have won the most titles (${st[best].title} of ${n})${low&&low<6?`, and no seed lower than ${low} has won it all`:''}.${wowTxt}${curNote}</p>
    <div class="tblwrap"><table class="pot sht"><thead><tr><th class="r">Seed</th><th>${CUR}</th><th class="r ph-h">Made semis</th><th class="r">Made final</th><th class="r">Titles</th><th class="r ph-h">Playoff W-L</th><th class="ph-h">Champions</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="sh-grid">${mrec('4v5','1st Round · 4 vs 5','4 seed','5 seeds')}${mrec('3v6','1st Round · 3 vs 6','3 seed','6 seeds')}${mrec('1vQF','Semi · 1 vs 4/5','1 seed','4/5 seeds')}${mrec('2vQF','Semi · 2 vs 3/6','2 seed','3/6 seeds')}${mrec('final','Final · higher vs lower','higher seed','lower seeds')}</div>
    <p class="note">Records are from the higher seed's side. Starts in 2015, when the six-team playoff with byes began. Before that, 2011–2014 used four teams and no byes, and 2012 had no playoff.</p></div>`;
}
function poTab(b,id){const w=b.closest('section'); w.querySelectorAll('.po-tabs button').forEach(x=>x.classList.toggle('on',x===b)); ['po-seedh','po-bye','po-fh'].forEach(k=>{const e=document.getElementById(k); if(e) e.style.display=k===id?'block':'none';});}
window.poTab=poTab;
// ---- 7. history, only for this year's field
function fieldHistory(teams,proj){
  const nm=t=>esc(M[t.m].short), prior=c=>c.teams.filter(t=>t.y<CUR&&SEASONS[t.y].complete);
  const rows=teams.map(t=>{const c=C[t.m], pr=prior(c), trips=pr.filter(x=>x.made).map(x=>x.y), lastT=c.titles.filter(y=>y<CUR).slice(-1)[0];
    return `<tr><td class="pin"><span class="tl-row">${tlogo(t,22)}<span><b>${mlink(t.m,M[t.m].short)}</b><div class="sub">${proj?'proj. ':''}${t.seed&&!proj?t.seed:teams.indexOf(t)+1} seed</div></span></span></td>
      <td class="r num">${c.titles.length?`<b>${c.titles.length}</b>`:'0'}</td><td class="r num ph-h">${c.finals.length}</td><td class="r num ph-h">${trips.length}<span class="sub">/${pr.filter(x=>SEASONS[x.y].po>0).length}</span></td><td class="r num">${c.pow}-${c.pol}</td>
      <td class="r">${lastT?`<b>${lastT}</b>`:'<span class="sub">Never</span>'}<div class="sub">${trips.length?'last trip '+trips[trips.length-1]:'first trip'}</div></td></tr>`;}).join('');
  const last5=DONE.slice(-5).reverse().map(y=>{const ch=SEASONS[y].champ; return `<a class="chip" href="#season-${y}">${y} · ${esc(M[ch.m].short)}</a>`;}).join('');
  return `<div class="card" id="po-fh"><div class="head" style="margin-bottom:10px"><h3>The Field's Playoff History</h3><a class="chip" href="#records-playoffs">All-time playoff records ›</a></div>
    <div class="tblwrap"><table class="pot fht"><thead><tr><th>Manager</th><th class="r">Titles</th><th class="r ph-h">Finals</th><th class="r ph-h">Trips</th><th class="r" title="Playoff record">W-L</th><th class="r">Last title</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="po-l5"><span class="sub">Recent champions</span>${last5}<a class="chip" href="#champions">All ›</a></div></div>`;
}
function roundNameOf(g){const S=SEASONS[g.y], wks=[...new Set(S.games.filter(x=>x.po).map(x=>x.wk))].sort((a,b)=>a-b); return roundName(wks.indexOf(g.wk),wks.length).replace('Championship','final').replace('Semifinals','semifinal').replace('Quarterfinals','quarterfinal');}
// ---------- router ----------
function pageHeader(h,g){
  if(g==='playoffs'||h.startsWith('matchup'))return;
  const find=s=>app.querySelector(s);
  const top=find(':scope > .head, .ds > .head, .s-copy > .head');
  const title=g==='lab'?find('.labbody > h2'):top?.querySelector('h2');
  const match=g==='now'&&!find('.ds');
  const home=g==='home';
  const group={history:'League History',records:'Record Book',tx:'Transactions',lab:'Tools',now:CUR+' Season',franchise:'Franchises',h2h:'Head-to-Head',achievements:'Achievements',home:'League Home'}[g];
  const root=document.createElement('div');
  root.className='postseason pageBanner';
  root.innerHTML='<header class="runHead runHero"><div class="pageCopy"><h2></h2><div class="runInfo"></div></div></header><nav class="runNav" aria-label="Page Sections"></nav>';
  const hero=root.firstElementChild,nav=root.lastElementChild;if(!hero||!nav)return;const info=hero.querySelector('.runInfo');
  if(title)hero.querySelector('h2').replaceWith(title);
  else hero.querySelector('h2').textContent=match?(h.startsWith('game')?'Game Recap':'Matchup Preview'):group;
  let subtitle={
    home:`Bella Vista Fantasy Football · Est. ${YEARS[0]}`,
    history:`League History · ${YEARS[0]}–${CUR}`,
    tx:`Transactions · ${YEARS[0]}–${CUR}`,
    records:`League Records · ${YEARS[0]}–${CUR}`,
    achievements:'Manager Trophies · Accomplishments · Follies',
    h2h:'Manager Comparisons · All-Time Matchups',
    lab:'League Tools · '+YEARS[0]+'–'+CUR
  }[g]||group;
  const lede=top?.querySelector('.lede');
  if(lede&&lede.textContent.length<126){subtitle=lede.textContent;lede.remove()}
  if(match)subtitle=CUR+' Season · '+(find('.mx-top .pill')?.textContent||'Matchups');
  info.textContent=subtitle;
  const feed=top?.querySelector('.dsFeed');
  if(feed){
    info.append(' · '+feed.querySelector('.sub').textContent);
    const msg=feed.querySelector('#feedmsg');
    if(msg)info.append(msg);
    feed.querySelector('.sub').remove();
    if(feed.children.length)hero.append(feed);
  }
  const controls=find('#fsel, #dr-y, #tr-f')?.closest('.ctrl')||top?.querySelector('.ynav, a.chip')||find('.mx-top a');
  if(controls)hero.append(controls);
  if(match)find('.mx-top')?.remove();
  if(top){
    if(top.querySelector('.lede,details'))top.classList.add('pageDetail');
    else top.remove();
  }
  const old=home?null:find(':scope > .subtabs, .ds > .dsNav, :scope > .lablinks');
  if(old){
    nav.setAttribute('aria-label',old.getAttribute('aria-label')||group+' Sections');
    for(const a of old.querySelectorAll('a')){
      if(a.matches('.on,.current'))a.setAttribute('aria-current','page');
      a.removeAttribute('class');
      nav.append(a);
    }
    old.remove();
  }else{
    const jump=(label,target)=>{
      if(!target)return;
      const b=document.createElement('button');
      b.type='button';b.textContent=label;
      if(!nav.children.length)b.setAttribute('aria-current','location');
      b.onclick=()=>{
        for(const item of nav.children)item.removeAttribute('aria-current');
        b.setAttribute('aria-current','location');
        const liveTarget=target.isConnected?target:find('#vs-a');
        if(!liveTarget)return;
        const box=liveTarget.closest('.card')||liveTarget;
        box.closest('details')?.setAttribute('open','');
        box.querySelector('.fold[aria-expanded="false"]')?.click();
        box.scrollIntoView({block:'start'});
      };
      nav.append(b);
    };
    const heading=re=>[...app.querySelectorAll('h3')].find(el=>re.test(el.textContent.trim()));
    const go=(name,url)=>{const a=document.createElement('a');a.href=url;a.textContent=name;nav.append(a)};
    if(home){
      jump('The Rafters',find('.honors'));jump('Leaders',find('.leaders'));jump('Rivalries',heading(/rivalry/i));jump(CUR+' Season',find('.seasonbox'));jump('Title Games',heading(/closest title/i));jump('Tools',find('.lablinks'));
    }else if(g==='franchise'){
      jump('Overview',find(':scope > .tiles'));jump('Trophies',heading(/^Trophies/));jump('Career Arc',heading(/^Career Arc/));jump('Drafts',heading(/draft/i));jump('Seasons',heading(/^Season by Season/i));jump('Rivalries',heading(/^Rivalries/));
    }else if(g==='achievements'){
      jump('Trophy Case',heading(/^Trophy Case/));jump('Former Members',heading(/^Former Members/));jump('Accomplishments',heading(/^Accomplishments/));jump('Follies',heading(/^Follies/));
    }else if(g==='h2h'){
      jump('Versus',find('#vs-a'));jump('Head-to-Head Grid',heading(/^Head-to-Head Grid/));
      if(h!=='h2h')go('All Matchups','#h2h');
    }else if(match){
      jump('Matchup',find('.mx-hero'));jump('Game Story',heading(/^Game Story/));jump('Lineups',heading(/lineups|box score/i));jump('Tale of the Tape',heading(/tale of the tape/i));jump('Other Games',heading(/other week/i));go('Season','#now');
    }
  }
  nav.style.setProperty('--items',Math.max(1,nav.children.length));
  nav.classList.toggle('many',nav.children.length>6);
  if(!nav.children.length)nav.remove();
  const host=find(':scope > .ds')||app;
  host.prepend(root);
  const details=find(':scope > .bnote');
  if(details)app.querySelector('.totop')?.before(details);
}
function route(){
  const h=(location.hash||'#home').slice(1);
  if(cupTimer)clearInterval(cupTimer);
  if(cpLast!==h){cpLast=h;cpWide=false;cupToast='';cpQuery=''}
  let g='history', html='';
  if(h==='home'||h===''){g='home'; html=vHome();}
  else if(h==='now'||h.startsWith('now/')){g='now'; html=vNow();}
  else if(h.startsWith('matchup')){g='now'; const p=h.split('-'); html=vMatchup(+p[1],+p[2]);}
  else if(h.startsWith('game')){g='now'; const p=h.split('-'); html=vGame(+p[1],+p[2],+p[3]);}
  else if(h.startsWith('playoffs')){g='playoffs'; html=vPlayoffs();}
  else if(h==='standings') html=vStandings();
  else if(h==='champions') html=vChampions();
  else if(h==='ratings') html=vRatings();
  else if(h==='trends') html=vTrends();
  else if(h==='timeline') html=vTimeline();
  else if(h.startsWith('season')) html=vSeason(h.split('-')[1]||CUR);
  else if(h.startsWith('records')){g='records'; html=vRecords(h.split('-')[1]);}
  else if(h.startsWith('draft')){g='tx'; html=vDraft(h.split('-')[1]);}
  else if(h==='trades'){g='tx'; html=vTrades();}
  else if(h==='waivers'){g='tx'; html=vWaivers();}
  else if(h.startsWith('franchise')){g='franchise'; const p=h.split('-')[1]; html=vFranchise(p==null?null:+p);}
  else if(h==='h2h'){g='h2h'; html=vH2H();}
  else if(h.startsWith('versus')){g='h2h'; const p=h.split('-'); html=vVersus(p[1]||defaultPair()[0],p[2]||defaultPair()[1]);}
  else if(h==='achievements'){g='achievements'; html=vAch();}
  else if(Object.hasOwn(labLinks,h.split("/")[0])){g="lab";html=labPage(h)}
  else html=vStandings();
  app.innerHTML=(h==='now'||h.startsWith('now/')||h.startsWith('matchup')?'':(g==='home'||g==='playoffs'?'':notes()))+titleCaseSubs(html).replace(/\b(20\d\d)–\1\b/g,'$1')+'<button class="xbtn totop" onclick="window.scrollTo(0,0)">Back To Top ↑</button>';
  pageHeader(h,g);
  betaNav(g);enhance(h);if(h.startsWith('matchup'))mcWire();
  if(innerWidth<640) app.querySelectorAll('.tblwrap').forEach(e=>{if(e.querySelector('.oh-grid')) e.scrollLeft=e.scrollWidth;});
  app.querySelectorAll('.secnav button').forEach(b=>{b.hidden=!document.getElementById(b.dataset.sec);});
  document.querySelectorAll('#tabs a').forEach(a=>a.classList.toggle('on',a.dataset.g===g));
  wire();
}
function wire(){
  wireSearch(); wireHeader();
  document.querySelectorAll('#riv-card [data-riv]').forEach(b=>b.onclick=()=>{RIV_SEL=b.dataset.riv; RIV_LAB=b.dataset.lab||'Sargetis family feud'; const card=document.getElementById('riv-card'); card.outerHTML=rivalrySpotlight(); wire(); const n=document.getElementById('riv-card'); if(window.innerWidth<800&&n) n.scrollIntoView({behavior:'smooth',block:'start'});});
  const ys=document.getElementById('yr-sel'); if(ys) ys.onchange=()=>{location.hash='season-'+ys.value;};
  document.querySelectorAll('.wkb').forEach(b=>b.onclick=()=>{SEASON_WK[+b.dataset.y]=+b.dataset.wk; const yy=window.scrollY; route(); window.scrollTo(0,yy);});
  const rw=document.getElementById('recap-wk'); if(rw) rw.onchange=()=>{RECAP_WK=+rw.value; document.getElementById('recap').outerHTML=recapCard(); wire();};

  const fs=document.getElementById('fsel'); if(fs) fs.onchange=()=>{location.hash='franchise-'+fs.value;};
  const va=document.getElementById('vs-a'), vb=document.getElementById('vs-b');
  if(va&&vb){ const go=()=>{ if(location.hash.startsWith('#versus')) location.hash=`versus-${va.value}-${vb.value}`; else { document.getElementById('versus').outerHTML=vVersusBody(+va.value,+vb.value,true); wire(); } }; va.onchange=go; vb.onchange=go; }
  [['rf-type','type'],['rf-era','era'],['rf-n','n']].forEach(([id,k])=>{const el=document.getElementById(id); if(el) el.onchange=()=>{REC_F[k]=k==='n'?+el.value:el.value; const y=window.scrollY; route(); window.scrollTo(0,y);};});
  const dry=document.getElementById('dr-y'); if(dry) dry.onchange=()=>{location.hash='draft-'+dry.value;};
  const trf=document.getElementById('tr-f'); if(trf) trf.onchange=()=>{TRADE_F=trf.value; const y=window.scrollY; route(); window.scrollTo(0,y);};
  const dbt=document.getElementById('db-team'); if(dbt) dbt.onchange=()=>{document.querySelectorAll('.db-ml').forEach(el=>el.hidden=el.dataset.t!==dbt.value);};
  const ra=document.getElementById('rf-active'); if(ra) ra.onchange=()=>{REC_F.active=ra.checked; const y=window.scrollY; route(); window.scrollTo(0,y);};
  const sm=document.getElementById('st-more'); if(sm) sm.onchange=()=>{STAND_MORE=sm.checked; route();};
  const ha=document.getElementById('h-act'), hp=document.getElementById('h-po');
  if(ha) ha.onchange=()=>{H2H_OPTS.active=ha.checked; route();};
  if(hp) hp.onchange=()=>{H2H_OPTS.po=hp.checked; route();};
  document.querySelectorAll('td[data-vs]').forEach(td=>td.onclick=()=>{const [x,y]=td.dataset.vs.split('-'); const v=document.getElementById('versus'); if(v){v.outerHTML=vVersusBody(+x,+y,true); wire(); document.getElementById('versus').scrollIntoView({behavior:'smooth'});} else location.hash='versus-'+td.dataset.vs;});
}
document.getElementById('tab-now').textContent=CUR+' Season';
renderFooter();
window.tabSw=b=>{const c=b.closest('.tabcard'), bs=[...b.parentNode.querySelectorAll('button')], i=bs.indexOf(b); bs.forEach((x,k)=>x.classList.toggle('on',k===i)); [...c.children].filter(e=>e.classList.contains('tabpane')).forEach((p,k)=>p.style.display=k===i?'block':'none'); c.querySelectorAll('.tblwrap').forEach(e=>{if(e.querySelector('.oh-grid')) e.scrollLeft=e.scrollWidth;});};
window.STALE=staleBanner; window.REFOOT=renderFooter; window.ROUTE=route; window.RESETNOW=()=>{NOWM=null; PREM=null; BSIM=null;};
window.addEventListener('hashchange',()=>{route();window.scrollTo(0,0);resumeScores()});
document.addEventListener('visibilitychange',()=>resumeScores(true));
window.addEventListener('online',()=>resumeScores(true));
window.addEventListener('pageshow',e=>{if(e.persisted)resumeScores(true)});
setInterval(()=>resumeScores(),30000);
route();
resumeScores(true);
};
