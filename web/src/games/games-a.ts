// @ts-nocheck
// The games' own loops (ADR 0232): dense canvas drawing, kept as it was played and tuned in the prototypes rather than
// typed line by line. What they are given is typed (engine.ts), and e2e/games.spec.ts opens and plays every one.
import { SH, type MakeGame } from './engine.ts'

const { C, al, R, RI, pick, shuffle, clamp, ease, box, text, mono, body, hud, lives, button, inR, glow, caseBox, api, beep, sGood, sBig, sBad, sTick, vib, line } = SH


/* 1. Van pack */
function makeVan(){
  const COLS=6,ROWS=7,TOTAL=90,KIT=[[1,1,'DI',C.audio],[1,1,'Mic',C.audio],[2,1,'Amp rack',C.audio],[2,1,'LED tile',C.video],[2,2,'Sub',C.audio],[2,2,'Mover',C.light],[3,1,'Par bar',C.light],[4,1,'Truss',C.light],[3,2,'Desk',C.audio],[3,2,'LED cart',C.video],[1,1,'Cables',C.light],[2,1,'Stands',C.audio]];
  let occ,placed,tray,time=TOTAL,drag=null,vans=0,stuck=false,gone=null,T=0,sec=99;
  const piece=()=>{const[a,b,name,col]=pick(KIT),t=Math.random()<.5;return{w:t?b:a,h:t?a:b,name,col,born:T}};
  const clear=()=>{occ=Array.from({length:ROWS},()=>Array(COLS).fill(false));placed=[]};
  const fits=(p,cx,cy,w=p.w,h=p.h)=>{if(cx<0||cy<0||cx+w>COLS||cy+h>ROWS)return false;for(let y=cy;y<cy+h;y++)for(let x=cx;x<cx+w;x++)if(occ[y][x])return false;return true};
  const anyFit=()=>tray.some(p=>{if(!p)return false;for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++)if(fits(p,x,y)||fits(p,x,y,p.h,p.w))return true;return false});
  const filled=()=>placed.reduce((n,p)=>n+p.w*p.h,0);
  const mult=n=>{const f=n/(COLS*ROWS);return f>=1?3:f>=.9?2:f>=.8?1.5:1};
  clear();tray=[piece(),piece(),piece()];
  function lay(){const w=api.w,h=api.h,c=Math.floor(Math.min((w-48)/COLS,(h-132)/9.2)),gx=(w-c*COLS)/2,gy=48,ty=gy+ROWS*c+20,th=2.2*c;return{c,gx,gy,ty,th,btn:{x:Math.max(16,w/2-220),y:ty+th+8,w:Math.min(w-32,440),h:44}}}
  function send(auto){const n=filled();if(!n)return;const L=lay(),full=n===COLS*ROWS,m=auto?1:mult(n),pts=Math.round(n*10*m),cy=L.gy+ROWS*L.c/2;
    api.add(pts);vans++;gone={t:0,placed};api.float(`+${pts}${m>1?'  ×'+m:''}`,api.w/2,cy,C.good,m>1?24:18);api.burst(api.w/2,cy,m>1?C.good:C.fg,m>1?30:12);
    if(m>1)sBig();else sGood();if(full&&!auto){time=Math.min(TOTAL,time+5);api.float('Full van  +5 s',api.w/2,cy+34,C.warn)}
    clear();stuck=!anyFit()}
  const target=L=>{const p=tray[drag.i];return[Math.round((drag.x-p.w*L.c/2-L.gx)/L.c),Math.round((drag.y-L.c-p.h*L.c/2-L.gy)/L.c)]};
  return{
    update(dt){T+=dt;time-=dt;if(gone&&(gone.t+=dt*2.4)>=1)gone=null;
      if(time<10&&Math.ceil(time)<sec){sec=Math.ceil(time);sTick()}
      if(time<=0){send(true);api.end('Doors shut',`${vans} van${vans===1?'':'s'} on the road.`)}},
    down(x,y){const L=lay();if(inR(x,y,L.btn)){send();return}
      if(y>=L.ty-6&&y<=L.ty+L.th+6){const i=clamp(Math.floor(x/(api.w/3)),0,2);if(tray[i])drag={i,x,y,sx:x,sy:y,moved:false}}},
    move(x,y){if(drag){drag.x=x;drag.y=y;if(Math.hypot(x-drag.sx,y-drag.sy)>8)drag.moved=true}},
    up(){if(!drag)return;const p=tray[drag.i],L=lay();
      if(!drag.moved){[p.w,p.h]=[p.h,p.w];p.born=T;sTick()}
      else{const[cx,cy]=target(L);if(fits(p,cx,cy)){for(let y=cy;y<cy+p.h;y++)for(let x=cx;x<cx+p.w;x++)occ[y][x]=true;placed.push({...p,x:cx,y:cy,born:T});tray[drag.i]=null;beep(220,.07,'square',.05);beep(330,.05,'square',.03,.04);vib(8);
          if(filled()===COLS*ROWS)api.float('Full!',api.w/2,L.gy+20,C.good,22);
          if(tray.every(t=>!t))tray=[piece(),piece(),piece()]}else if(cy<ROWS)sBad()}
      drag=null;stuck=!anyFit()},
    key(k){if(k===' '||k==='Enter')send();else return false},
    draw(g){const L=lay(),{c,gx,gy}=L,n=filled(),m=mult(n),f=n/(COLS*ROWS);
      hud(g,`Van ${vans+1}`,`${Math.max(0,Math.ceil(time))} s`,time/TOTAL,time<15?C.bad:C.you);
      box(g,gx+c*.5,gy-14,c*(COLS-1),18,7,C.raise,C.line);box(g,gx+c*.9,gy-10,c*(COLS-1.8),7,3,C.line);
      for(const wy of[gy+c*.9,gy+c*(ROWS-1.9)])for(const wx of[gx-11,gx+c*COLS+4])box(g,wx,wy,7,c,3,C.line);
      box(g,gx-4,gy-1,c*COLS+8,c*ROWS+5,5,C.panel,C.line);
      g.fillStyle=C.line;for(let y=0;y<=ROWS;y++)for(let x=0;x<=COLS;x++)g.fillRect(gx+x*c-1,gy+y*c-1,2,2);
      const dy=gy+ROWS*c+3,dw=c*COLS+8;box(g,gx-4,dy,dw,6,3,C.raise);if(f>0)box(g,gx-4,dy,dw*f,6,3,m>=2?C.good:m>1?C.warn:C.you);
      g.fillStyle=C.fg;for(const t of[.8,.9])g.fillRect(gx-4+dw*t,dy-2,1.5,10);
      const drawP=(p,alpha=1,oy=0)=>{const k=1+.14*(1-ease((T-p.born)/.2)),x=gx+p.x*c+2,y=gy+p.y*c+2+oy,w=p.w*c-4,h=p.h*c-4;g.save();g.globalAlpha=alpha;g.translate(x+w/2,y+h/2);g.scale(k,k);caseBox(g,-w/2,-h/2,w,h,p.col,p.name);g.restore()};
      if(gone)for(const p of gone.placed)drawP(p,1-gone.t,-ease(gone.t)*c*2.5);
      for(const p of placed)drawP(p);
      if(drag&&drag.moved){const p=tray[drag.i],[cx,cy]=target(L),ok=fits(p,cx,cy);
        if(cx>-p.w&&cy>-p.h&&cx<COLS&&cy<ROWS){g.globalAlpha=.3;g.fillStyle=ok?C.good:C.bad;g.fillRect(gx+cx*c,gy+cy*c,p.w*c,p.h*c);g.globalAlpha=1}}
      const ts=c*.5;tray.forEach((p,i)=>{if(!p||(drag&&drag.i===i&&drag.moved))return;const k=ease((T-p.born)/.2)*.25+.75,x=api.w*(i+.5)/3,y=L.ty+L.th/2,w=p.w*ts*k,h=p.h*ts*k;caseBox(g,x-w/2,y-h/2,w,h,p.col,w>54||h>54?p.name:'')});
      button(g,L.btn.x,L.btn.y,L.btn.w,L.btn.h,n?`Send van · ${Math.round(f*100)}% full · ×${m}`:'Drag a case in. Tap one to turn it.',n>0);
      if(stuck&&n)body(g,'Nothing left fits. Send the van.',api.w/2,L.ty-4,13,C.warn,'center',600);
      if(drag&&drag.moved){const p=tray[drag.i];g.globalAlpha=.92;caseBox(g,drag.x-p.w*c/2,drag.y-c-p.h*c/2,p.w*c,p.h*c,p.col,p.name);g.globalAlpha=1}}
  }}

/* 2. Patch it */
function makePatch(){
  const NAMES=['Kick','Snare','Hats','Bass','Guitar','Keys','Vox','BVs','Toms','Sax','Click','DJ L','DJ R','Fiddle'],COLS=[C.audio,C.light,C.video,C.good,C.you,C.pale,C.fg];
  let round=0,n,src,map,done,at,show=0,time=40,drag=null,sel=null,gap=0,T=0,born=0;
  function next(){round++;n=Math.min(2+round,7);src=shuffle(NAMES).slice(0,n);map=shuffle([...Array(n).keys()]);done=Array(n).fill(false);at=Array(n).fill(0);show=1.4+.7*n;sel=null;drag=null;born=T}
  next();
  function lay(){const w=api.w,h=api.h,rh=Math.min(62,(h-132)/7),lx=clamp(w*.42,108,w/2-50),rx=w-lx;return{rh,lx,rx,y0:50,peek:{x:w/2-110,y:h-60,w:220,h:44}}}
  const rowAt=(y,L)=>{const i=Math.floor((y-L.y0)/L.rh);return i>=0&&i<n?i:-1};
  function attempt(i,j){const L=lay(),y=L.y0+L.rh*(j+.5);
    if(map[i]===j){done[i]=true;at[i]=T;api.add(10);beep(500+j*60,.08,'triangle');vib(8);api.burst(L.rx,y,COLS[i%COLS.length],8,110);api.float('+10',L.rx,y-20,C.good);
      if(done.every(Boolean)){api.add(n*5);time=Math.min(60,time+3+n);gap=.9;sBig();api.float(`Round clear  +${n*5}`,api.w/2,L.y0+L.rh*n+18,C.good,20)}}
    else{time-=3;sBad();api.flash(C.bad);api.shake(5);vib(30);api.float('Wrong channel  −3 s',api.w/2,y-20,C.bad)}}
  return{
    update(dt){T+=dt;if(gap>0){gap-=dt;if(gap<=0)next();return}time-=dt;if(show>0)show-=dt;if(time<=0)api.end('Doors are open',`You got to round ${round}, patching ${n} channels.`)},
    down(x,y){if(gap>0)return;const L=lay();if(inR(x,y,L.peek)){if(show<=0){show=1.6;time-=3;sTick();api.float('−3 s',api.w/2,L.peek.y-14,C.warn)}return}
      const i=rowAt(y,L);if(i<0)return;
      if(x<api.w/2){if(!done[i]){drag={i,x,y,moved:false,sx:x,sy:y};sel=i;sTick()}}else if(sel!=null&&!done[sel]){attempt(sel,i);sel=null}},
    move(x,y){if(drag){drag.x=x;drag.y=y;if(Math.hypot(x-drag.sx,y-drag.sy)>10)drag.moved=true}},
    up(x,y){if(!drag)return;const L=lay(),d=drag;drag=null;if(d.moved){sel=null;const j=rowAt(y,L);if(j>=0&&x>api.w/2)attempt(d.i,j)}},
    draw(g){const L=lay(),w=api.w,intro=ease((T-born)/.3);hud(g,`Round ${round}`,`doors in ${Math.max(0,Math.ceil(time))} s`,time/40,time<10?C.bad:C.you);
      box(g,L.rx-30,L.y0-4,Math.min(104,w-L.rx+14),L.rh*n+8,6,C.panel,C.line);mono(g,'STAGE BOX',L.rx-22,L.y0+L.rh*n+16,10,C.muted,'left');
      const cable=(x1,y1,x2,y2,col,sag)=>{g.strokeStyle=col;g.lineWidth=5;g.lineCap='round';g.beginPath();g.moveTo(x1,y1);g.bezierCurveTo(x1+(x2-x1)*.3,y1+sag,x1+(x2-x1)*.7,y2+sag,x2,y2);g.stroke();box(g,x1-4,y1-6,14,12,3,col);box(g,x2-10,y2-6,14,12,3,col)};
      const hover=drag&&drag.moved&&drag.x>w/2?rowAt(drag.y,L):-1;
      g.globalAlpha=intro;
      for(let i=0;i<n;i++){const y=L.y0+L.rh*(i+.5),col=COLS[i%COLS.length];
        text(g,src[i],L.lx-24,y,16,done[i]?C.muted:C.fg,'right',700);
        box(g,L.lx-13,y-13,26,26,13,C.bg,sel===i&&!done[i]?C.you:done[i]?C.good:col,3);
        box(g,L.rx-13,y-13,26,26,13,C.bg,hover===i?C.fg:C.line,hover===i?4:3);mono(g,String(i+1),L.rx+28,y+1,18,C.fg,'left');
        if(show>0&&!done[i]){g.globalAlpha=intro*Math.min(1,show/.3);box(g,L.lx+20,y-13,48,26,13,C.you);mono(g,'→ '+(map[i]+1),L.lx+44,y+1,14,C.white,'center');g.globalAlpha=intro}}
      for(let i=0;i<n;i++)if(done[i]){const y=L.y0+L.rh*(i+.5),y2=L.y0+L.rh*(map[i]+.5),dt=T-at[i],sag=(22+Math.abs(L.rx-L.lx)*.1)*(1+.6*Math.cos(dt*14)*Math.exp(-dt*5));cable(L.lx,y,L.rx,y2,COLS[i%COLS.length],sag);box(g,L.rx-15,y2-15,30,30,15,null,C.good,2)}
      g.globalAlpha=1;
      if(drag&&drag.moved)cable(L.lx,L.y0+L.rh*(drag.i+.5),drag.x,drag.y,COLS[drag.i%COLS.length],30);
      body(g,show>0?'Memorise the patch':'Patch from memory',w/2,L.y0+L.rh*n+36,13);
      button(g,L.peek.x,L.peek.y,L.peek.w,L.peek.h,'Peek at the sheet  −3 s',show<=0)}
  }}

/* 3. Cable wrap */
function makeWrap(){
  let p=.4,lap=0,judged=0,sp=.5,want='over',loops=0,kinks=0,streak=0,pulse=0,bad=0,T=0;const trail=[];
  function kink(why){kinks++;streak=0;bad=1;sBad();api.flash(C.bad);api.shake(7);vib(40);api.float(why,api.w/2,api.h*.26,C.bad);if(kinks>=3)api.end('That cable is a bird’s nest',`${loops} clean loops before it kinked for good.`)}
  function tap(side){const k=p>.5?lap+1:lap,d=Math.min(p,1-p);if(k<=judged)return;judged=k;
    if(d>.17)kink(p>.5?'Too early':'Too late');else if(side!==want)kink(`That one was ${want}`);
    else{const perfect=d<.045;streak=perfect?streak+1:0;const pts=(perfect?30:10)+streak*2;loops++;api.add(pts);pulse=1;vib(6);beep(want==='over'?520:390,.07,'triangle');if(perfect)beep(want==='over'?780:585,.07,'triangle',.04,.03);
      api.float(perfect?`Perfect +${pts}`:`+${pts}`,api.w/2,api.h*.26,perfect?C.good:C.fg);if(perfect)api.burst(api.w/2,ring().cy-ring().Rr,C.good,8,120);sp=Math.min(1.5,sp*1.035);if(loops===10)api.float('No more hints',api.w/2,api.h*.26+30,C.warn)}
    want=want==='over'?'under':'over'}
  const ring=()=>{const w=api.w,h=api.h,bh=72,Rr=Math.min(w-56,h-bh-110)*.46;return{bh,cx:w/2,cy:44+(h-bh-54)/2,Rr}};
  return{
    update(dt){T+=dt;p+=sp*dt;pulse=Math.max(0,pulse-dt*4);bad=Math.max(0,bad-dt*2);if(p>=1){p-=1;lap++}
      trail.push(p);if(trail.length>14)trail.shift();
      if(lap>judged&&p>.17&&p<.5){judged=lap;want=want==='over'?'under':'over';kink('Missed the loop')}},
    down(x){tap(x<api.w/2?'over':'under')},
    key(k){k=k.toLowerCase();if(k==='arrowleft'||k==='o')tap('over');else if(k==='arrowright'||k==='u')tap('under');else return false},
    draw(g){const w=api.w,h=api.h,{bh,cx,cy,Rr}=ring(),hint=loops<10;
      hud(g,`Loops ${loops}${streak>1?'  ·  streak '+streak:''}`,`lives ${lives(3-kinks)}`);
      const A=f=>-Math.PI/2+f*2*Math.PI;
      g.lineCap='round';g.strokeStyle=C.raise;g.lineWidth=12;g.beginPath();g.arc(cx,cy,Rr,0,7);g.stroke();
      g.strokeStyle=C.line;g.beginPath();g.arc(cx,cy,Rr,A(-.17),A(.17));g.stroke();
      g.strokeStyle=C.good;g.lineWidth=12+pulse*8;g.beginPath();g.arc(cx,cy,Rr,A(-.045),A(.045));g.stroke();
      const nL=Math.min(loops,28);for(let i=0;i<nL;i++){g.strokeStyle=i%2?C.mid:C.muted;g.lineWidth=3.5;g.beginPath();g.ellipse(cx+(i%2?2.5:-2.5),cy+Rr*.2+nL*1.1-i*2.3,Rr*.62*(1+(i===nL-1?pulse*.06:0)),Rr*.3,0,0,7);g.stroke()}
      if(bad>0){g.globalAlpha=bad;line(g,[[cx-18,cy+Rr*.2-8],[cx-6,cy+Rr*.2+8],[cx+6,cy+Rr*.2-8],[cx+18,cy+Rr*.2+8]],C.bad,4);g.globalAlpha=1}
      text(g,hint?want.toUpperCase():'?',cx,cy-Rr*.34,Math.min(40,Rr*.36),C.fg,'center',800);
      body(g,hint?'next loop':'keep alternating',cx,cy-Rr*.34+Math.min(40,Rr*.36)*.8,13);
      trail.forEach((q,i)=>{const a=A(q);g.globalAlpha=i/trail.length*.35;g.fillStyle=C.you;g.beginPath();g.arc(cx+Math.cos(a)*Rr,cy+Math.sin(a)*Rr,9*i/trail.length,0,7);g.fill()});g.globalAlpha=1;
      const a=A(p);glow(g,cx+Math.cos(a)*Rr,cy+Math.sin(a)*Rr,26,C.you,.5);g.fillStyle=C.you;g.beginPath();g.arc(cx+Math.cos(a)*Rr,cy+Math.sin(a)*Rr,11,0,7);g.fill();
      const y=h-bh-10,bw=(w-40)/2,b=(x,l,on)=>{box(g,x,y,bw,bh,6,on?C.raise:C.panel,on?C.you:C.line,2);text(g,l,x+bw/2,y+bh/2,20,C.fg,'center',800)};
      b(16,'OVER',hint&&want==='over');b(24+bw,'UNDER',hint&&want==='under')}
  }}

/* 4. Load-out rush */
const deptIcon=(g,d,x,y,s,col)=>{g.fillStyle=col;g.strokeStyle=col;g.lineWidth=2.5;g.beginPath();if(d===0){g.arc(x,y,s,0,7);g.stroke();g.beginPath();g.arc(x,y,s*.35,0,7);g.fill()}else if(d===1){g.moveTo(x,y-s);g.lineTo(x+s,y+s*.8);g.lineTo(x-s,y+s*.8);g.closePath();g.stroke()}else{g.rect(x-s*1.1,y-s*.75,s*2.2,s*1.5);g.stroke()}};
function makeLoadout(){
  const DEPT=[{name:'Audio',col:C.audio},{name:'Lights',col:C.light},{name:'Video',col:C.video}];
  let order=[0,1,2],stacks=[0,0,0],xs=null,roll=[null,null,null],cases=[],life=3,spawn=.6,sorted=0,note=0,fly=[],T=0;
  const floorY=()=>api.h-150,S=()=>Math.min(52,api.w/7),slotX=i=>api.w*(i+.5)/3;
  function send(slot){if(!cases.length)return;let c=cases[0];for(const k of cases)if(k.y>c.y)c=k;cases.splice(cases.indexOf(c),1);const d=order[slot],x=slotX(slot);
    if(d===c.d){stacks[d]++;sorted++;api.add(10);beep(440+stacks[d]*50,.07,'triangle');vib(6);fly.push({d,x0:api.w/2,y0:c.y,x1:x,t:0});
      if(stacks[d]>=5){roll[d]={t:0,n:5};stacks[d]=0;api.add(50);sBig();api.float('Dolly away  +50',x,api.h-180,C.good,20);api.burst(x,api.h-110,DEPT[d].col,20)}
      if(sorted>=12&&sorted%10===2){let o;do{o=shuffle(order)}while(o.join()===order.join());order=o;note=1.6;spawn=Math.max(spawn,1.1);beep(300,.1,'square',.05);beep(400,.1,'square',.05,.1)}}
    else miss('Wrong dolly',x)}
  function miss(why,x){life--;sBad();api.flash(C.bad);api.shake(8);vib(40);api.float(why,x,api.h-200,C.bad);if(life<=0)api.end('Load-out stalled',`${sorted} cases made it onto the right dolly.`)}
  return{
    update(dt){T+=dt;const v=Math.min(300,80+sorted*4)*api.h/600;spawn-=dt;note=Math.max(0,note-dt);
      if(!xs)xs=order.map((_,d)=>slotX(order.indexOf(d)));xs=xs.map((x,d)=>x+(slotX(order.indexOf(d))-x)*Math.min(1,dt*9));
      roll=roll.map(r=>r&&(r.t+=dt*1.8)<1?r:null);
      if(spawn<=0){cases.push({d:RI(0,2),y:30,seed:R(0,6)});spawn=Math.max(.42,1.5-sorted*.03)*R(.8,1.2)}
      for(const c of cases)c.y+=v*dt;
      fly=fly.filter(f=>(f.t+=dt*6)<1);
      const lost=cases.filter(c=>c.y>floorY());if(lost.length){cases=cases.filter(c=>c.y<=floorY());for(const _ of lost)if(life>0)miss('Dropped',api.w/2)}},
    down(x){send(clamp(Math.floor(x/(api.w/3)),0,2))},
    key(k){const m={ArrowLeft:0,ArrowDown:1,ArrowRight:2,'1':0,'2':1,'3':2}[k];if(m==null)return false;send(m)},
    draw(g){const w=api.w,h=api.h,s=S(),fy=floorY();hud(g,`Cases ${sorted}`,`lives ${lives(life)}`);
      if(!xs)xs=order.map((_,d)=>slotX(order.indexOf(d)));
      box(g,0,36,w,12,0,C.raise);text(g,'STAGE',w/2,42,9,C.muted,'center',700);
      box(g,w/2-s*.8,48,s*1.6,fy+s/2-48,0,C.panel);
      const off=(T*60)%28;g.save();g.beginPath();g.rect(w/2-s*.8,48,s*1.6,fy+s/2-48);g.clip();for(let y=48-28+off;y<fy+s;y+=28)line(g,[[w/2-s*.4,y],[w/2,y+10],[w/2+s*.4,y]],C.raise,3);g.restore();
      g.fillStyle=C.line;g.fillRect(w/2-s*.8-2,48,2,fy+s/2-48);g.fillRect(w/2+s*.8,48,2,fy+s/2-48);g.fillStyle=C.you;g.fillRect(w/2-s*.8-2,fy+s/2,s*1.6+4,3);
      let low=null;for(const c of cases)if(!low||c.y>low.y)low=c;
      for(const c of cases){const col=DEPT[c.d].col;g.save();g.translate(w/2,c.y);g.rotate(Math.sin(c.seed+T*3)*.07);caseBox(g,-s/2,-s/2,s,s,col);deptIcon(g,c.d,0,0,s*.22,col);if(c===low)box(g,-s/2-5,-s/2-5,s+10,s+10,7,null,C.you,2.5);g.restore()}
      for(const f of fly){const k=ease(f.t),x=f.x0+(f.x1-f.x0)*k,y=f.y0+(h-120-f.y0)*k-Math.sin(f.t*Math.PI)*30;caseBox(g,x-s*.3,y-s*.3,s*.6,s*.6,DEPT[f.d].col)}
      const bw=Math.min(w/3-14,120),dolly=(d,x,by,n,a)=>{const col=DEPT[d].col;g.globalAlpha=a;for(let k=0;k<n;k++)caseBox(g,x-bw*.36,by-16-k*15,bw*.72,13,col);box(g,x-bw/2,by,bw,8,3,col);g.fillStyle=C.muted;for(const dx of[-bw*.34,bw*.34]){g.beginPath();g.arc(x+dx,by+14,5,0,7);g.fill()}g.globalAlpha=1};
      for(let d=0;d<3;d++){const x=xs[d],by=h-64,r=roll[d];if(r)dolly(d,x,by+ease(r.t)*-0+r.t*r.t*160,r.n,1-r.t);dolly(d,x,by,stacks[d],r?r.t:1);
        deptIcon(g,d,x-bw/2+12,by+36,6,DEPT[d].col);text(g,DEPT[d].name,x-bw/2+26,by+37,14,C.fg,'left',700);
        g.globalAlpha=.5;for(let k=stacks[d];k<5;k++)box(g,x-bw*.36,by-16-k*15,bw*.72,13,3,null,C.line);g.globalAlpha=1}
      if(note>0)text(g,'Dollies swapped!',w/2,fy-50,22,C.warn,'center',800)}
  }}

/* 5. Focus */
function makeFocus(){
  let ph=0,life=3,cue=0,mark=.7,mr=46,sp=1.5,ct=7,streak=0,freeze=0,res=null,T=0,cheer=0;
  const bx=()=>api.w/2+(api.w/2-28)*(Math.sin(ph)*(cue>4?.74:1)+(cue>4?Math.sin(ph*1.73+1)*.26:0));
  function nextCue(){const cur=(bx()-28)/(api.w-56);do{mark=R(.08,.92)}while(Math.abs(mark-cur)<.25);mr=Math.max(17,46-cue*2.2);sp=1.5+cue*.16;ct=7;res=null}
  function shot(timeout){if(freeze>0)return;const mx=28+mark*(api.w-56),d=Math.abs(bx()-mx),fy=api.h-130;
    if(!timeout&&d<mr){const perfect=d<mr*.35;streak=perfect?streak+1:0;const pts=(perfect?30:10)+streak*5;cue++;api.add(pts);res=perfect?'perfect':'good';cheer=1;vib(8);
      if(perfect){sBig();api.burst(mx,fy-40,C.warn,22,220)}else sGood();api.float(perfect?`On the mark +${pts}`:`+${pts}`,mx,fy-100,perfect?C.good:C.fg,perfect?20:17)}
    else{life--;streak=0;res='miss';sBad();api.flash(C.bad);api.shake(6);vib(40);api.float(timeout?'Cue missed':'Off the mark',mx,fy-100,C.bad)}
    freeze=.6}
  return{
    update(dt){T+=dt;cheer=Math.max(0,cheer-dt*1.4);if(freeze>0){freeze-=dt;if(freeze<=0){if(life<=0)api.end('Blackout',`${cue} cues landed on the mark.`);else nextCue()}return}
      ph+=sp*dt;ct-=dt;if(ct<=0)shot(true)},
    down(){shot()},key(k){if(k===' '||k==='Enter')shot();else return false},
    draw(g){const w=api.w,h=api.h,fy=h-130,x=bx(),mx=28+mark*(w-56),hx=w/2,hy=62;
      hud(g,`Cue ${cue+1}${streak>1?'  ·  streak '+streak:''}`,`lives ${lives(life)}`,ct/7,C.you);
      g.globalCompositeOperation='lighter';[[.15,C.audio],[.5,C.video],[.85,C.light]].forEach(([f,rgb],i)=>glow(g,w*f,fy-10,w*.34,rgb,.07+.02*Math.sin(T*1.3+i*2)));g.globalCompositeOperation='source-over';
      box(g,20,44,w-40,9,2,C.raise,C.line);for(let i=0;i<10;i++)line(g,[[20+(w-40)*i/10,44],[20+(w-40)*(i+.5)/10,53],[20+(w-40)*(i+1)/10,44]],C.line,1);
      for(const f of[.15,.5,.85])if(Math.abs(w*f-hx)>20)box(g,w*f-7,53,14,12,3,C.raise,C.line);
      box(g,0,fy+14,w,h-fy,0,C.panel);g.fillStyle=C.line;g.fillRect(0,fy+14,w,2);
      g.strokeStyle=C.muted;g.lineWidth=2;g.setLineDash([5,4]);g.beginPath();g.ellipse(mx,fy+14,mr,mr*.28,0,0,7);g.stroke();g.setLineDash([]);
      line(g,[[mx-7,fy+11],[mx+7,fy+17]],C.fg,2);line(g,[[mx+7,fy+11],[mx-7,fy+17]],C.fg,2);
      const lit=res&&res!=='miss',pc=lit?C.fg:C.mid,j=lit?-Math.abs(Math.sin(cheer*9))*8*cheer:0;
      g.fillStyle=pc;g.beginPath();g.arc(mx,fy-46+j,9,0,7);g.fill();box(g,mx-8,fy-34+j,16,34,5,pc);box(g,mx-6,fy+j,5,13,2,pc);box(g,mx+1,fy+j,5,13,2,pc);
      if(lit){line(g,[[mx-8,fy-28+j],[mx-18,fy-46+j]],pc,4);line(g,[[mx+8,fy-28+j],[mx+18,fy-46+j]],pc,4)}
      const bw=mr*.7;g.globalCompositeOperation='lighter';const grad=g.createLinearGradient(0,hy,0,fy+14);grad.addColorStop(0,al(C.white,.5));grad.addColorStop(1,al(C.you,.16));
      g.fillStyle=grad;g.beginPath();g.moveTo(hx-5,hy);g.lineTo(hx+5,hy);g.lineTo(x+bw,fy+14);g.lineTo(x-bw,fy+14);g.closePath();g.fill();
      g.fillStyle=al(C.you,.45);g.beginPath();g.ellipse(x,fy+14,bw,bw*.28,0,0,7);g.fill();glow(g,hx,hy,26,C.white,.5);g.globalCompositeOperation='source-over';
      g.save();g.translate(hx,hy);g.rotate(Math.atan2(fy-hy,x-hx)-Math.PI/2);box(g,-10,-14,20,26,5,C.raise,C.fg,2);g.restore();
      g.fillStyle=C.black;for(let i=0;i<w/26+1;i++){const cxx=i*26+8,b=Math.sin(T*4+i*1.7)*2-(cheer>0?Math.abs(Math.sin(cheer*10+i))*9*cheer:0);g.beginPath();g.arc(cxx,h-34+b,11,0,7);g.fill();g.fillRect(cxx-13,h-26+b,26,40)}
      body(g,'Tap when the beam is on the mark',w/2,h-76,14)}
  }}

/* 6. Ring out */
function makeRing(){
  const F=['63','125','250','500','1k','2k','4k','8k'],HZ=[63,125,250,500,1000,2000,4000,8000],N=8;
  let lv=Array(N).fill(0),on=Array(N).fill(false),rate=Array(N).fill(0),cut=Array(N).fill(0),peak=Array(N).fill(0),life=3,t=0,next=1,saved=0,osc=null;
  const lay=()=>{const W=Math.min(api.w-24,640),bw=W/N;return{bw,x0:(api.w-W)/2,y0:58,mh:api.h-58-72}};
  function hush(){if(osc){osc.forEach(x=>{try{x.o.stop()}catch(e){}});osc=null}}
  function tones(){const a=SH.audio();if(!a){hush();return}
    if(!osc)try{osc=HZ.map(f=>{const o=a.createOscillator(),n=a.createGain();o.frequency.value=f;n.gain.value=0;o.connect(n).connect(a.destination);o.start();return{o,n}})}catch(e){osc=null;return}
    osc.forEach((x,i)=>x.n.gain.setTargetAtTime(on[i]?lv[i]*lv[i]*.05/(1+i*.3):0,a.currentTime,.03))}
  function hit(i){if(i<0||i>=N)return;const L=lay(),x=L.x0+L.bw*(i+.5);
    if(on[i]){const close=lv[i]>.7,pts=10+Math.round(lv[i]*20);api.add(pts);saved++;on[i]=false;cut[i]=.5;vib(6);beep(300+i*120,.09,'triangle');if(close)api.burst(x,L.y0+L.mh*(1-lv[i]),C.good,14);api.float(close?`Close call +${pts}`:`+${pts}`,x,L.y0+L.mh*(1-lv[i])-14,C.good);lv[i]=0}
    else{api.add(-10);cut[i]=1.2;sBad();vib(20);api.float('Not ringing  −10',x,L.y0+L.mh*.6,C.bad,14)}}
  return{hush,
    update(dt){t+=dt;next-=dt;
      if(next<=0){const free=[...Array(N).keys()].filter(i=>!on[i]);if(free.length){const i=pick(free);on[i]=true;lv[i]=.12;rate[i]=(.2+saved*.011)*R(.8,1.25)}next=Math.max(.45,1.9-saved*.045)*R(.7,1.3)}
      for(let i=0;i<N;i++){cut[i]=Math.max(0,cut[i]-dt);peak[i]=Math.max(peak[i]-dt*.5,on[i]?lv[i]:0);if(on[i]){lv[i]+=rate[i]*dt;if(lv[i]>=1){on[i]=false;lv[i]=0;life--;beep(2400,.4,'sawtooth',.08);api.flash(C.bad);api.shake(10);vib(60);api.float('Squeal!',api.w/2,96,C.bad,24);if(life<=0){api.end('Feedback!',`${saved} rings caught before the room heard them.`);return}}}}
      tones()},
    down(x){const L=lay();hit(Math.floor((x-L.x0)/L.bw))},
    key(k){const i='12345678'.indexOf(k);if(i<0)return false;hit(i)},
    draw(g){const L=lay(),SEG=18,sh=L.mh/SEG;hud(g,`Caught ${saved}`,`lives ${lives(life)}`);
      mono(g,'SQUEAL',L.x0+L.bw*N-2,46,10,C.bad,'right');g.fillStyle=C.bad;g.fillRect(L.x0,L.y0-3,L.bw*N,1.5);
      for(let i=0;i<N;i++){const x=L.x0+L.bw*i+3,w=L.bw-6,noise=.07+.05*Math.sin(t*3.1+i*1.9)+.03*Math.sin(t*7.3+i),v=on[i]?lv[i]+.02*Math.sin(t*30):cut[i]>0?0:noise,k=Math.round(clamp(v,0,1)*SEG);
        if(on[i]&&lv[i]>.6){g.globalCompositeOperation='lighter';glow(g,x+w/2,L.y0+L.mh*(1-lv[i]),L.bw*1.4,C.bad,(lv[i]-.6)*.9);g.globalCompositeOperation='source-over'}
        for(let s=0;s<SEG;s++){const y=L.y0+L.mh-(s+1)*sh;g.fillStyle=s<k?(s>SEG*.7?C.bad:s>SEG*.35?C.warn:C.good):C.panel;g.fillRect(x,y+1.5,w,sh-3)}
        if(peak[i]>.15){g.fillStyle=C.fg;g.fillRect(x,L.y0+L.mh*(1-peak[i]),w,2)}
        if(cut[i]>0)box(g,x-1,L.y0,w+2,L.mh,3,null,C.muted,1);
        mono(g,F[i],x+w/2,L.y0+L.mh+18,12,C.muted,'center')}
      body(g,'Tap the band that is climbing',api.w/2,api.h-24,14)}
  }}


export const GAMES_A: Record<string, MakeGame> = { van: makeVan, patch: makePatch, wrap: makeWrap, loadout: makeLoadout, focus: makeFocus, ringout: makeRing }
