// @ts-nocheck
// The games' own loops (ADR 0232): dense canvas drawing, tuned by playing rather than typed line by line. What they are
// given is typed (engine.ts), and e2e/games.spec.ts opens and plays every one. Points and speeds are kept as they were
// on 30 November 2026, since the boards (ADR 0237) hold bests set at them; from there on only the time won back in Patch
// it and Truss span has changed (it runs down as the rounds go, or a quick pair of hands never finished).
import { SH, type MakeGame } from './engine.ts'

const { C, al, mix, R, RI, pick, shuffle, clamp, ease, fade, round, ground, truss, person, calm, box, text, mono, body, hud, button, inR, glow, caseBox, api, beep, sGood, sBig, sBad, sTick, vib, line } = SH

const disc=(g,x,y,r,fill)=>{g.beginPath();g.arc(x,y,r,0,7);g.fillStyle=fill;g.fill()};
const oval=(g,x,y,rx,ry,fill,a=0)=>{g.beginPath();g.ellipse(x,y,rx,ry,a,0,7);g.fillStyle=fill;g.fill()};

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
  // Upright, the tray is under the van; on its side or on a desk it's beside it, or the van would be the size of a stamp.
  function lay(){const w=api.w,h=api.h;
    if(w>h){const c=Math.floor(Math.min((h-90)/ROWS,w*.5/COLS,88)),cw=Math.min(380,w-c*COLS-84),gx=Math.round((w-c*COLS-44-cw)/2),gy=Math.round(66+Math.max(0,(h-90-c*ROWS)/2)),tx=gx+c*COLS+44,th=c*ROWS-60;
      return{c,gx,gy,tx,ty:gy,sw:cw/3,th,ts:Math.min(c*.62,(cw/3-14)/4,(th-14)/4),btn:{x:tx,y:gy+c*ROWS-46,w:cw,h:46}}}
    const c=Math.floor(Math.min((w-56)/COLS,(h-162)/9.2)),more=Math.max(0,h-162-9.2*c),gx=Math.round((w-c*COLS)/2),gy=Math.round(70+more*.2),ty=gy+ROWS*c+24,th=2.2*c+more*.35,tw=Math.min(w-24,c*COLS+40);
    return{c,gx,gy,tx:(w-tw)/2,ty,sw:tw/3,th,ts:Math.min(c*.56,(tw/3-14)/4,(th-10)/4),btn:{x:Math.max(16,w/2-220),y:ty+th+8,w:Math.min(w-32,440),h:46}}}
  function send(auto){const n=filled();if(!n)return;const L=lay(),full=n===COLS*ROWS,m=mult(n),pts=Math.round(n*10*m),cx=L.gx+COLS*L.c/2,cy=L.gy+ROWS*L.c/2;
    vans++;gone={t:0,placed};api.float(`+${pts}${m>1?'  ×'+m:''}`,cx,cy,C.good,m>1?26:20);api.add(pts);api.burst(cx,cy,m>1?C.good:C.fg,m>1?36:14,m>1?260:170);
    if(m>1)sBig();else sGood();beep(90,.5,'sawtooth',.05,.05);if(full&&!auto){time=Math.min(TOTAL,time+5);api.float('Full van  +5 s',cx,cy+40,C.warn,20)}
    clear();stuck=!anyFit()}
  const lift=L=>api.touch?L.c:0;
  const target=L=>{const p=tray[drag.i];return[Math.round((drag.x-p.w*L.c/2-L.gx)/L.c),Math.round((drag.y-lift(L)-p.h*L.c/2-L.gy)/L.c)]};
  function vanBody(g,L,dy=0){const{c,gx,gy}=L,W=c*COLS,H=c*ROWS,cab=Math.min(38,gy-34),x=gx-9,w=W+18,y=gy-6+dy;
    for(let i=3;i>0;i--)box(g,x-i*4,y-cab+10-i*2,w+i*8,H+cab+10+i*4,14+i*3,al(C.black,.16));
    for(const wy of[y+c*.55,y+H-c*1.6])for(const wx of[x-5,x+w-3])box(g,wx,wy,8,c*1.05,3,C.black,C.line);
    g.beginPath();g.moveTo(x+4,y+4);g.lineTo(x+c*.42,y-cab+8);g.quadraticCurveTo(x+c*.5,y-cab,x+c*.9,y-cab);g.lineTo(x+w-c*.9,y-cab);g.quadraticCurveTo(x+w-c*.5,y-cab,x+w-c*.42,y-cab+8);g.lineTo(x+w-4,y+4);g.closePath();
    g.fillStyle=fade(g,y-cab,y+4,C.pale,C.mid);g.fill();
    g.beginPath();g.moveTo(x+c*.55,y-3);g.lineTo(x+c*.85,y-cab*.68);g.lineTo(x+w-c*.85,y-cab*.68);g.lineTo(x+w-c*.55,y-3);g.closePath();g.fillStyle=fade(g,y-cab*.7,y,C.line,C.black);g.fill();
    line(g,[[x+w*.3,y-6],[x+w*.36,y-cab*.6]],al(C.white,.18),4);
    for(const k of[.14,.86]){glow(g,x+w*k,y-cab*.86,14,C.light,.5);oval(g,x+w*k,y-cab*.86,6,3,C.white)}
    box(g,x,y,w,H+11,6,fade(g,y,y+H,C.pale,C.muted));box(g,gx-3,gy-2+dy,W+6,H+4,3,mix(C.panel,C.light,.05));
    // The floor: ply, with its joins and the lashing rail down each side.
    for(let i=0;i<ROWS;i++){g.fillStyle=i%2?al(C.light,.035):al(C.black,.14);g.fillRect(gx,gy+i*c+dy,W,c)}
    g.fillStyle=C.line;for(let yy=1;yy<ROWS;yy++)for(let xx=1;xx<COLS;xx++)g.fillRect(gx+xx*c-1.5,gy+yy*c-1.5+dy,3,3)}
  return{oneFinger:true,
    update(dt){T+=dt;time-=dt;if(gone&&(gone.t+=dt*1.7)>=1)gone=null;
      if(time>10)sec=99;else if(Math.ceil(time)<sec){sec=Math.ceil(time);sTick()}
      if(time<=0){send(true);api.end('Doors shut',`${vans} van${vans===1?'':'s'} on the road.`)}},
    down(x,y){const L=lay();if(inR(x,y,L.btn)){send();return}
      if(y>=L.ty-6&&y<=L.ty+L.th+6&&x>=L.tx-12&&x<=L.tx+L.sw*3+12){const i=clamp(Math.floor((x-L.tx)/L.sw),0,2);if(tray[i])drag={i,x,y,sx:x,sy:y,moved:false}}},
    move(x,y){if(drag){drag.x=x;drag.y=y;if(Math.hypot(x-drag.sx,y-drag.sy)>8)drag.moved=true}},
    cancel(){drag=null},resize(){drag=null},
    up(){if(!drag)return;const p=tray[drag.i],L=lay();
      if(!drag.moved){[p.w,p.h]=[p.h,p.w];p.born=T;sTick()}
      else{const[cx,cy]=target(L);if(fits(p,cx,cy)){for(let y=cy;y<cy+p.h;y++)for(let x=cx;x<cx+p.w;x++)occ[y][x]=true;placed.push({...p,x:cx,y:cy,born:T});tray[drag.i]=null;beep(130,.09,'square',.06);beep(330,.05,'square',.03,.04);vib(8);
          if(filled()===COLS*ROWS)api.float('Full!',L.gx+COLS*L.c/2,L.gy+30,C.good,24);
          if(tray.every(t=>!t))tray=[piece(),piece(),piece()]}
        // Let go back over the tray is a change of mind; over the van, it didn't fit.
        else if(cx>-p.w&&cy>-p.h&&cx<COLS&&cy<ROWS&&!inR(drag.x,drag.y,{x:L.tx,y:L.ty,w:L.sw*3,h:L.th}))sBad()}
      drag=null;stuck=!anyFit()},
    key(k){if(k===' '||k==='Enter')send();else return false},
    draw(g){const L=lay(),{c,gx,gy}=L,n=filled(),m=mult(n),f=n/(COLS*ROWS);ground(g,(gx+c*3)/api.w,.35);
      hud(g,`Van ${vans+1}`,`${Math.max(0,Math.ceil(time))} s`,time/TOTAL,time<15?C.bad:C.you);
      const drawP=(p,dy=0)=>{const k=1+(calm()?0:.14*(1-ease((T-p.born)/.2))),x=gx+p.x*c+1.5,y=gy+p.y*c+1.5+dy,w=p.w*c-3,h=p.h*c-3;g.save();g.translate(x+w/2,y+h/2);g.scale(k,k);caseBox(g,-w/2,-h/2,w,h,p.col,p.name);g.restore()};
      vanBody(g,L);
      // How full, along the back doors, with the two marks worth reaching for.
      const dy=gy+ROWS*c+8,dw=c*COLS;box(g,gx,dy,dw,7,3.5,C.panel,C.line);if(f>0)box(g,gx,dy,Math.max(7,dw*f),7,3.5,m>=2?C.good:m>1?C.warn:C.you);
      for(const t of[.8,.9]){g.fillStyle=f>=t?C.white:C.muted;g.fillRect(gx+dw*t-1,dy-3,2,13)}
      for(const p of placed)drawP(p);
      if(drag&&drag.moved){const p=tray[drag.i],[cx,cy]=target(L),ok=fits(p,cx,cy);
        if(ok||(cx>-p.w&&cy>-p.h&&cx<COLS&&cy<ROWS)){g.save();g.beginPath();g.rect(gx-3,gy-2,c*COLS+6,c*ROWS+4);g.clip();box(g,gx+cx*c+2,gy+cy*c+2,p.w*c-4,p.h*c-4,4,al(ok?C.good:C.bad,.28),ok?C.good:C.bad,2);g.restore()}}
      if(gone){const off=-ease(gone.t*.6)*gone.t*(gy+c*ROWS+80);g.save();g.globalAlpha=1-gone.t*gone.t;if(calm())g.globalAlpha=0;vanBody(g,L,off);for(const p of gone.placed)drawP(p,off);g.restore()}
      tray.forEach((p,i)=>{const x=L.tx+L.sw*(i+.5),y=L.ty+L.th/2;box(g,L.tx+L.sw*i+4,L.ty,L.sw-8,L.th,8,al(C.panel,.8),drag&&drag.i===i?C.you:C.line);
        if(!p||(drag&&drag.i===i&&drag.moved))return;const k=calm()?1:ease((T-p.born)/.2)*.25+.75,w=p.w*L.ts*k,h=p.h*L.ts*k;caseBox(g,x-w/2,y-h/2,w,h,p.col,p.name)});
      button(g,L.btn.x,L.btn.y,L.btn.w,L.btn.h,n?L.btn.w<250?`Send · ${Math.round(f*100)}% · ×${m}`:`Send van · ${Math.round(f*100)}% full · ×${m}`:L.btn.w<250?'Drag a case in':'Drag a case in. Tap one to turn it.',n>0);
      if(stuck&&n){const y=gy+c*ROWS/2;box(g,gx+c*COLS/2-125,y-17,250,34,17,al(C.bg,.92),C.warn);body(g,'Nothing left fits. Send the van.',gx+c*COLS/2,y+1,14,C.warn,'center',600)}
      if(drag&&drag.moved){const p=tray[drag.i];g.globalAlpha=.92;caseBox(g,drag.x-p.w*c/2,drag.y-lift(L)-p.h*c/2,p.w*c,p.h*c,p.col,p.name);g.globalAlpha=1}}
  }}

/* 2. Patch it */
function makePatch(){
  const NAMES=['Kick','Snare','Hats','Bass','Guitar','Keys','Vox','BVs','Toms','Sax','Click','DJ L','DJ R','Fiddle'],COLS=[C.audio,C.light,C.video,C.good,C.you,C.pale,C.muted];
  let rnd=0,n,src,map,done,at,show=0,time=40,drag=null,sel=null,gap=0,T=0,born=0;
  function next(){rnd++;n=Math.min(2+rnd,7);src=shuffle(NAMES).slice(0,n);map=shuffle([...Array(n).keys()]);done=Array(n).fill(false);at=Array(n).fill(0);show=1.4+.7*n;sel=null;drag=null;born=T}
  next();
  // Short and wide (a phone on its side): the peek goes to the corner, so the rows keep a finger's height.
  function lay(){const w=api.w,h=api.h,low=h<430,room=low?h-54:h-176,rh=Math.min(74,room/n),lx=w>600?w/2-(low?130:170):clamp(w*.42,108,w/2-50),rx=w-lx;
    return{rh,lx,rx,low,y0:Math.round(46+Math.max(0,(room-rh*n)*.4)),peek:low?{x:w-186,y:h-60,w:170,h:44}:{x:w/2-120,y:h-62,w:240,h:46}}}
  const rowAt=(y,L)=>{const i=Math.floor((y-L.y0)/L.rh);return i>=0&&i<n?i:-1};
  const taken=j=>map.some((m,i)=>m===j&&done[i]);
  function attempt(i,j){const L=lay(),y=L.y0+L.rh*(j+.5);
    // A channel with a cable in it can't take another: not a wrong patch, just not a place.
    if(taken(j)){sTick();api.float('Already patched',L.rx,y-20,C.warn,15);return}
    if(map[i]===j){done[i]=true;at[i]=T;api.add(10);beep(500+j*60,.08,'triangle');vib(8);api.burst(L.rx,y,COLS[i%COLS.length],10,120);api.float('+10',L.rx,y-20,C.good);
      if(done.every(Boolean)){api.add(n*5);time=Math.min(60,time+Math.max(0,3+n-Math.max(0,rnd-6)));gap=.9;sBig();api.float(`Round clear  +${n*5}`,api.w/2,L.y0+L.rh*n/2,C.good,24)}}
    else{time-=3;sBad();api.flash(C.bad);api.shake(5);vib(30);api.float('Wrong channel  −3 s',api.w/2,y-20,C.bad)}}
  const peek=()=>{const L=lay();if(show<=0){show=1.6;time-=3;sTick();api.float('−3 s',L.peek.x+L.peek.w/2,L.peek.y-14,C.warn)}};
  const firstLeft=()=>done.findIndex(d=>!d);
  // The front of a stage box's socket: a ring, and the three pins' holes.
  const socket=(g,x,y,r,ring,lw=2)=>{disc(g,x,y,r,C.black);g.beginPath();g.arc(x,y,r,0,7);g.strokeStyle=ring;g.lineWidth=lw;g.stroke();for(const[a,b]of[[-.42,-.18],[.42,-.18],[0,.44]])disc(g,x+a*r,y+b*r,r*.14,C.mid)};
  const plug=(g,x,y,dir,col)=>{box(g,x-(dir>0?2:20),y-8,22,16,4,fade(g,y-8,y+8,C.pale,C.mid));box(g,x-(dir>0?-14:20),y-8,6,16,2,col)};
  const cable=(g,x1,y1,x2,y2,col,sag)=>{const path=()=>{g.beginPath();g.moveTo(x1,y1);g.bezierCurveTo(x1+(x2-x1)*.3,y1+sag,x1+(x2-x1)*.7,y2+sag,x2,y2)};g.lineCap='round';
    path();g.strokeStyle=al(C.black,.6);g.lineWidth=10;g.stroke();path();g.strokeStyle=mix(col,C.black,.3);g.lineWidth=7;g.stroke();g.save();g.translate(0,-1.5);path();g.strokeStyle=mix(col,C.white,.25);g.lineWidth=2;g.stroke();g.restore();plug(g,x1,y1,1,col);plug(g,x2,y2,-1,col)};
  return{oneFinger:true,
    update(dt){T+=dt;if(gap>0){gap-=dt;if(gap<=0)next();return}time-=dt;if(show>0)show-=dt;if(time<=0)api.end('Doors are open',`You got to round ${rnd}, patching ${n} channels.`)},
    down(x,y){if(gap>0)return;const L=lay();if(inR(x,y,L.peek)){peek();return}
      const i=rowAt(y,L);if(i<0)return;
      if(x<api.w/2){if(!done[i]){drag={i,x,y,moved:false,sx:x,sy:y};sel=i;sTick()}}else if(sel!=null&&!done[sel]){const s=sel;sel=null;attempt(s,i)}},
    move(x,y){if(drag){drag.x=x;drag.y=y;if(Math.hypot(x-drag.sx,y-drag.sy)>10)drag.moved=true}},
    cancel(){drag=null},resize(){drag=null},
    up(x,y){if(!drag)return;const L=lay(),d=drag;drag=null;if(d.moved){sel=null;const j=rowAt(y,L);if(j>=0&&x>api.w/2)attempt(d.i,j)}},
    // The arrows choose an instrument, its channel's number patches it, and 0 is the peek.
    key(k){if(gap>0)return k===' '||/^(Arrow|\d)/.test(k)?undefined:false;
      if(k==='ArrowDown'||k==='ArrowUp'){const d=k==='ArrowDown'?1:-1;let i=sel??(d>0?-1:n);for(let t=0;t<n;t++){i=(i+d+n)%n;if(!done[i])break}sel=i;sTick()}
      else if(k==='0')peek();
      else if(/^[1-9]$/.test(k)&&+k<=n){const s=sel!=null&&!done[sel]?sel:firstLeft();attempt(s,+k-1);if(done[s]){const l=firstLeft();sel=l<0?null:l}}
      else return false},
    draw(g){const L=lay(),w=api.w,intro=calm()?1:ease((T-born)/.3),H=L.rh*n,sr=Math.min(17,L.rh*.4);ground(g,.5,.4);hud(g,`Round ${rnd}`,`doors in ${Math.max(0,Math.ceil(time))} s`,time/40,time<10?C.bad:C.you);
      const bx=L.rx-34,bw=Math.min(112,w-L.rx+20);
      box(g,bx+3,L.y0-3,bw,H+12,8,al(C.black,.5));box(g,bx,L.y0-6,bw,H+12,8,fade(g,L.y0,L.y0+H,C.line,C.raise),C.mid);
      for(const[a,b]of[[8,2],[bw-8,2],[8,H-2],[bw-8,H-2]])disc(g,bx+a,L.y0+b,2.5,C.mid);
      if(!L.low)mono(g,'STAGE BOX',bx+bw/2,L.y0+H+20,11,C.muted,'center');
      const hover=drag&&drag.moved&&drag.x>w/2?rowAt(drag.y,L):-1;
      g.globalAlpha=intro;
      for(let i=0;i<n;i++){const y=L.y0+L.rh*(i+.5),col=COLS[i%COLS.length],on=sel===i&&!done[i];
        if(on)box(g,Math.max(6,L.lx-104),y-Math.min(24,L.rh*.46),126,Math.min(48,L.rh*.92),8,al(C.you,.16),C.you,1.5);
        text(g,src[i],L.lx-26,y,17,done[i]?C.muted:C.fg,'right',700);
        disc(g,L.lx,y,sr,C.black);g.beginPath();g.arc(L.lx,y,sr,0,7);g.strokeStyle=done[i]?C.line:col;g.lineWidth=4;g.stroke();if(!done[i])disc(g,L.lx,y,sr*.36,col);
        socket(g,L.rx,y,sr,hover===i&&!taken(i)?C.white:C.muted,hover===i?4:2);text(g,String(i+1),L.rx+sr+22,y+1,19,C.fg,'center',700);
        if(show>0&&!done[i]){g.globalAlpha=intro*Math.min(1,show/.3);const cx=(L.lx+sr+bx)/2,cw=Math.min(56,bx-L.lx-sr-6);box(g,cx-cw/2,y-14,cw,28,14,mix(C.you,C.black,.2),C.you);text(g,'→ '+(map[i]+1),cx,y+1,16,C.white,'center',700);g.globalAlpha=intro}}
      for(let i=0;i<n;i++)if(done[i]){const y=L.y0+L.rh*(i+.5),y2=L.y0+L.rh*(map[i]+.5),dt=T-at[i],sag=(22+Math.abs(L.rx-L.lx)*.1)*(1+(calm()?0:.6*Math.cos(dt*14)*Math.exp(-dt*5)));cable(g,L.lx,y,L.rx,y2,COLS[i%COLS.length],sag);disc(g,L.rx+sr+36>bx+bw?bx+bw-6:L.rx+sr+36,y2,3.5,C.good)}
      g.globalAlpha=1;
      if(drag&&drag.moved)cable(g,L.lx,L.y0+L.rh*(drag.i+.5),drag.x,drag.y,COLS[drag.i%COLS.length],30);
      const said=show>0?'Memorise the patch':'Patch from memory';
      if(L.low)body(g,said,L.peek.x+L.peek.w/2,L.peek.y-24,14,show>0?C.warn:C.muted,'center',600);else body(g,said,w/2,Math.min(L.peek.y-16,L.y0+H+46),15,show>0?C.warn:C.muted,'center',600);
      button(g,L.peek.x,L.peek.y,L.peek.w,L.peek.h,L.low?'Peek  −3 s':'Peek at the sheet  −3 s',false)}
  }}

/* 3. Cable wrap */
function makeWrap(){
  let p=.4,lap=0,judged=0,sp=.5,want='over',loops=0,kinks=0,streak=0,pulse=0,bad=0,T=0,hit={over:0,under:0};
  function kink(why){kinks++;streak=0;bad=1;sBad();api.flash(C.bad);api.shake(7);vib(40);api.float(why,api.w/2,ring().cy-ring().Rr-28,C.bad);if(kinks>=3)api.end('That cable is a bird’s nest',`${loops} clean loop${loops===1?'':'s'} before it kinked for good.`)}
  function tap(side){hit[side]=1;const k=p>.5?lap+1:lap,d=Math.min(p,1-p);if(k<=judged)return;judged=k;
    if(d>.17)kink(`${p>.5?'Too early':'Too late'}: that was ${want}`);else if(side!==want)kink(`That one was ${want}`);
    else{const L=ring(),perfect=d<.045;streak=perfect?streak+1:0;const pts=(perfect?30:10)+streak*2;loops++;api.add(pts);pulse=1;vib(6);beep(want==='over'?520:390,.07,'triangle');if(perfect)beep(want==='over'?780:585,.07,'triangle',.04,.03);
      api.float(perfect?`Perfect +${pts}`:`+${pts}`,L.cx,L.cy-L.Rr-28,perfect?C.good:C.fg);if(perfect)api.burst(L.cx,L.cy-L.Rr,C.good,10,130);sp=Math.min(1.5,sp*1.035);if(loops===10)api.float('No more hints',L.cx,L.cy+L.Rr*.75,C.warn,20)}
    want=want==='over'?'under':'over'}
  const ring=()=>{const w=api.w,h=api.h,low=h<430,bh=low?60:84,Rr=low?Math.min((h-bh-70)*.5,(h-90)*.5):Math.min(w-64,h-bh-130,520)*.47;return{low,bh,cx:w/2,cy:low?52+Rr:52+(h-bh-64)/2,Rr}};
  return{
    update(dt){T+=dt;p+=sp*dt;pulse=Math.max(0,pulse-dt*4);bad=Math.max(0,bad-dt*2);for(const s in hit)hit[s]=Math.max(0,hit[s]-dt*6);if(p>=1){p-=1;lap++}
      // A loop let go by says which it was: with the hints gone, that's how to know what comes next.
      if(lap>judged&&p>.17&&p<.5){judged=lap;const was=want;want=want==='over'?'under':'over';kink(`Missed: that was ${was}`)}},
    down(x){tap(x<api.w/2?'over':'under')},
    key(k){k=k.toLowerCase();if(k==='arrowleft'||k==='o')tap('over');else if(k==='arrowright'||k==='u')tap('under');else return false},
    draw(g){const w=api.w,h=api.h,{bh,cx,cy,Rr}=ring(),hint=loops<10;ground(g,.5,cy/h,C.raise,.8);
      hud(g,`Loops ${loops}${streak>1?'  ·  streak '+streak:''}`,{lives:3-kinks});
      const A=f=>-Math.PI/2+f*2*Math.PI,arc=(a,b,col,lw,r=Rr)=>{g.strokeStyle=col;g.lineWidth=lw;g.beginPath();g.arc(cx,cy,r,a,b);g.stroke()};
      g.lineCap='round';arc(0,7,al(C.black,.5),20);arc(0,7,C.raise,16);arc(0,7,C.line,1.5,Rr-9);arc(0,7,C.line,1.5,Rr+9);
      arc(A(-.17),A(.17),al(C.good,.28),16);
      if(pulse>0)arc(A(-.06),A(.06),al(C.good,.35*pulse),16+pulse*22);
      arc(A(-.045),A(.045),C.good,16);
      // The coil in the hand: each loop laid on the last, over then under.
      const nL=Math.min(loops,24),lw=clamp(Rr*.055,4,8),ey=cy+Rr*.3;
      if(!nL){g.setLineDash([4,7]);g.strokeStyle=C.line;g.lineWidth=2;g.beginPath();g.ellipse(cx,ey,Rr*.56,Rr*.27,0,0,7);g.stroke();g.setLineDash([])}
      for(let i=0;i<nL;i++){const e=i===nL-1&&!calm()?1+pulse*.08:1,ox=cx+(i%2?3:-3)+Math.sin(i*2.4)*2,oy=ey+nL*1.2-i*2.6,loop=(c,width,d=0)=>{g.strokeStyle=c;g.lineWidth=width;g.beginPath();g.ellipse(ox,oy+d,Rr*.56*e,Rr*.27*e,0,0,7);g.stroke()};
        const col=i%2?C.mid:mix(C.mid,C.black,.25);loop(al(C.black,.75),lw+3);loop(col,lw);loop(mix(col,C.white,.3),lw*.25,-lw*.22)}
      if(nL)box(g,cx+Rr*.56-6,ey+nL*1.2-nL*2.6+2,13,lw*3.4,3,C.you);
      if(bad>0){g.globalAlpha=bad;line(g,[[cx-24,ey-10],[cx-8,ey+10],[cx+8,ey-10],[cx+24,ey+10]],C.bad,5);g.globalAlpha=1}
      const ts=Math.min(46,Rr*.31);text(g,hint?want.toUpperCase():'?',cx,cy-Rr*.42,ts,C.fg,'center',800);
      body(g,hint?'next loop':'keep alternating',cx,cy-Rr*.42+ts*.78,Math.min(15,Rr*.18));
      for(let i=9;i>0;i--){const a=A(p-i*.012*sp/.5);g.globalAlpha=(1-i/10)*.4;disc(g,cx+Math.cos(a)*Rr,cy+Math.sin(a)*Rr,11*(1-i/12),C.you)}g.globalAlpha=1;
      const a=A(p),px=cx+Math.cos(a)*Rr,py=cy+Math.sin(a)*Rr;glow(g,px,py,34,C.you,.55);disc(g,px,py,13,C.white);disc(g,px,py,10,C.you);disc(g,px-3,py-3,3,al(C.white,.7));
      const y=h-bh-12,FW=Math.min(w,640),x0=(w-FW)/2,bw=(FW-40)/2,b=(x,l,on,k,s)=>{const d=k>.3?3:0;box(g,x,y+4,bw,bh,10,C.black);box(g,x,y+d,bw,bh,10,fade(g,y,y+bh,k>.3?C.line:C.raise,C.panel),on?C.you:C.line,on?3:1.5);text(g,l,x+bw/2,y+d+bh/2,24,C.fg,'center',800);if(!s)return;mono(g,s,x+bw/2,y+d+bh-16,11,C.muted,'center')};
      const keys=!api.touch&&bh>70;b(x0+16,'OVER',hint&&want==='over',hit.over,keys&&'← key');b(x0+24+bw,'UNDER',hint&&want==='under',hit.under,keys&&'→ key')}
  }}

/* 4. Load-out rush */
const deptIcon=(g,d,x,y,s,col)=>{g.fillStyle=col;g.strokeStyle=col;g.lineWidth=Math.max(2,s*.24);g.lineJoin='round';g.beginPath();if(d===0){g.arc(x,y,s,0,7);g.stroke();g.beginPath();g.arc(x,y,s*.35,0,7);g.fill()}else if(d===1){g.moveTo(x,y-s);g.lineTo(x+s,y+s*.8);g.lineTo(x-s,y+s*.8);g.closePath();g.stroke()}else{g.rect(x-s*1.1,y-s*.75,s*2.2,s*1.5);g.stroke()}};
function makeLoadout(){
  const DEPT=[{name:'Audio',col:C.audio},{name:'Lights',col:C.light},{name:'Video',col:C.video}];
  let order=[0,1,2],was=null,swapped=0,stacks=[0,0,0],xs=null,roll=[null,null,null],cases=[],life=3,spawn=.6,sorted=0,note=0,fly=[],T=0;
  const FW=()=>Math.min(api.w,780),X0=()=>(api.w-FW())/2,low=()=>api.h<430,rowH=()=>low()?11:16,by=()=>api.h-(low()?48:66),floorY=()=>by()-rowH()*5-S()/2-20,S=()=>low()?40:Math.min(66,api.w/6),slotX=i=>X0()+FW()*(i+.5)/3;
  function send(slot){if(!cases.length)return;let c=cases[0];for(const k of cases)if(k.y>c.y)c=k;cases.splice(cases.indexOf(c),1);
    // The dollies have only just changed places: a press meant for where one was a moment ago still counts.
    let d=order[slot];if(d!==c.d&&was&&T-swapped<.45&&was[slot]===c.d)d=c.d;
    const x=slotX(order.indexOf(d));
    if(d===c.d){stacks[d]++;sorted++;api.add(10);beep(440+stacks[d]*50,.07,'triangle');vib(6);fly.push({d,x0:api.w/2,y0:c.y,x1:x,t:0});
      if(stacks[d]>=5){roll[d]={t:0,n:5};stacks[d]=0;api.add(50);sBig();api.float('Dolly away  +50',x,by()-rowH()*5-30,C.good,20);api.burst(x,by()-40,DEPT[d].col,24)}
      if(sorted>=12&&sorted%10===2){let o;do{o=shuffle(order)}while(o.join()===order.join());was=order;swapped=T;order=o;note=1.6;spawn=Math.max(spawn,1.1);beep(300,.1,'square',.05);beep(400,.1,'square',.05,.1)}}
    else miss(`That was ${DEPT[c.d].name}`,slotX(slot))}
  function miss(why,x){life--;sBad();api.flash(C.bad);api.shake(8);vib(40);api.float(why,x,by()-rowH()*5-40,C.bad);if(life<=0)api.end('Load-out stalled',`${sorted} case${sorted===1?'':'s'} made it onto the right dolly.`)}
  return{
    resize(fx,fy){for(const c of cases)c.y*=fy;fly=[];xs=null},
    update(dt){T+=dt;const v=Math.min(300,80+sorted*4)*(floorY()-30)/420;spawn-=dt;note=Math.max(0,note-dt);
      if(!xs)xs=order.map((_,d)=>slotX(order.indexOf(d)));xs=xs.map((x,d)=>x+(slotX(order.indexOf(d))-x)*Math.min(1,dt*9));
      roll=roll.map(r=>r&&(r.t+=dt*1.5)<1?r:null);
      if(spawn<=0){cases.push({d:RI(0,2),y:30,seed:R(0,6)});spawn=Math.max(.42,1.5-sorted*.03)*R(.8,1.2)}
      for(const c of cases)c.y+=v*dt;
      fly=fly.filter(f=>(f.t+=dt*5)<1);
      const lost=cases.filter(c=>c.y>floorY());if(lost.length){cases=cases.filter(c=>c.y<=floorY());for(const _ of lost)if(life>0)miss('Dropped',api.w/2)}},
    down(x){send(clamp(Math.floor((x-X0())/(FW()/3)),0,2))},
    key(k){const m={ArrowLeft:0,ArrowDown:1,ArrowRight:2,'1':0,'2':1,'3':2}[k];if(m==null)return false;send(m)},
    draw(g){const w=api.w,h=api.h,s=S(),fy=floorY(),end=fy+s/2+6;ground(g,.5,.1,C.raise,.9);
      if(!xs)xs=order.map((_,d)=>slotX(order.indexOf(d)));
      // The truck ramp down from the stage, wider as it comes nearer.
      const tw=s*.72,bw=s*.92,side=y=>tw+(bw-tw)*clamp((y-50)/(end-50),0,1);
      g.beginPath();g.moveTo(w/2-tw,50);g.lineTo(w/2+tw,50);g.lineTo(w/2+bw,end);g.lineTo(w/2-bw,end);g.closePath();g.fillStyle=fade(g,50,end,C.panel,C.raise);g.fill();
      g.save();g.clip();const off=calm()?0:(T*46)%34;for(let y=16+off;y<end+20;y+=34)line(g,[[w/2-s*.4,y],[w/2,y+11],[w/2+s*.4,y]],al(C.line,.85),4);g.restore();
      for(const k of[-1,1])line(g,[[w/2+k*tw,50],[w/2+k*bw,end]],C.mid,3);
      box(g,w/2-bw-3,end-3,bw*2+6,6,3,C.you);
      for(let i=0;i<3;i++){box(g,X0()+FW()*i/3+5,by()-rowH()*5-10,FW()/3-10,h,10,al(C.panel,.55),al(C.line,.7))}
      let near=null;for(const c of cases)if(!near||c.y>near.y)near=c;
      g.save();g.beginPath();g.rect(0,46,w,h);g.clip();for(const c of cases){const col=DEPT[c.d].col,k=.86+.14*clamp((c.y-50)/(fy-50),0,1);g.save();g.translate(w/2,c.y);g.rotate(calm()?0:Math.sin(c.seed+T*3)*.05);g.scale(k,k);
        if(c===near){glow(g,0,0,s*1.05,C.you,.45);box(g,-s/2-6,-s/2-6,s+12,s+12,9,null,C.you,3)}
        caseBox(g,-s/2,-s/2,s,s,col);deptIcon(g,c.d,0,s*.12,s*.2,C.white);g.restore()}g.restore();
      // The stage edge, which the cases come out from under.
      box(g,0,38,w,16,0,fade(g,38,54,C.line,C.panel));text(g,'STAGE',w/2,47,11,C.fg,'center',700);hud(g,`Cases ${sorted}`,{lives:life});
      const rh=rowH(),dw=Math.min(FW()/3-26,150),dolly=(d,x,y,n,a)=>{const col=DEPT[d].col;g.globalAlpha=a;for(let k=0;k<n;k++)caseBox(g,x-dw*.4,y-(k+1)*rh,dw*.8,rh-1,col);
        for(const dx of[-dw*.36,dw*.36]){disc(g,x+dx,y+13,6,C.black);g.strokeStyle=C.muted;g.lineWidth=2;g.stroke();disc(g,x+dx,y+13,2,C.muted)}box(g,x-dw/2,y,dw,9,3,fade(g,y,y+9,mix(col,C.white,.2),mix(col,C.black,.4)));g.globalAlpha=1};
      for(let d=0;d<3;d++){const x=xs[d],y=by(),r=roll[d];
        for(let k=stacks[d];k<5;k++)box(g,x-dw*.4,y-(k+1)*rh+1,dw*.8,rh-3,3,null,al(C.line,.8));
        if(r)dolly(d,x+(calm()?0:r.t*r.t*FW()*.3*(order.indexOf(d)?1:-1)),y,r.n,1-r.t);dolly(d,x,y,stacks[d],r?r.t:1);
        const lw=low()?30:34;deptIcon(g,d,x-lw,y+(low()?33:39),7,DEPT[d].col);text(g,DEPT[d].name,x-lw+16,y+(low()?34:40),15,C.fg,'left',700)}
      for(const f of fly){const k=ease(f.t),x=f.x0+(f.x1-f.x0)*k,y=f.y0+(by()-rh*3-f.y0)*k-Math.sin(f.t*Math.PI)*46,z=s*(1-.4*k);caseBox(g,x-z/2,y-z/2,z,z,DEPT[f.d].col)}
      if(note>0){box(g,w/2-120,fy-96,240,40,20,al(C.bg,.92),C.warn);text(g,'Dollies swapped!',w/2,fy-75,21,C.warn,'center',800)}}
  }}

/* The heads of the crowd along the bottom, two rows deep, with their hands up when something lands. */
const crowd=(g,T,cheer,y)=>{const w=api.w,still=calm();for(const[row,dy,size,col]of[[0,-12,10,mix(C.bg,C.raise,.55)],[1,0,13,C.black]]){
  for(let i=-1;i<w/(size*2.1)+1;i++){const s=Math.sin(i*12.9+row*4)*43758.5,r=s-Math.floor(s),x=i*size*2.1+row*9+r*6,b=still?0:Math.sin(T*3.2+i*1.7+row)*1.6-Math.abs(Math.sin(cheer*9+i))*10*cheer,k=y+dy+r*6+b;
    disc(g,x,k,size*.72,col);box(g,x-size,k+size*.55,size*2,60,size*.8,col);
    if(r>.55&&cheer>.02)line(g,[[x-size*.8,k+size],[x-size*.9,k-size*1.5*cheer]],col,size*.42),line(g,[[x+size*.8,k+size],[x+size*1.1,k-size*1.7*cheer]],col,size*.42)}}};
/* A moving head, hung at (x, y) and turned to `a`. */
const mover=(g,x,y,a,on)=>{box(g,x-13,y-20,26,11,3,fade(g,y-20,y-9,C.mid,C.line),C.black);for(const k of[-1,1])box(g,x+k*13-3,y-12,6,20,3,C.mid);g.save();g.translate(x,y+4);g.rotate(a);box(g,-11,-15,22,30,7,round(g,-11,11,C.line),C.mid);g.fillStyle=C.black;for(let i=0;i<3;i++)g.fillRect(-7,-11+i*4,14,1.5);oval(g,0,15,9,4,on?C.white:C.black);g.restore()};

/* 5. Focus */
function makeFocus(){
  let ph=0,life=3,cue=0,mark=.7,mr=46,sp=1.5,ct=7,streak=0,freeze=0,res=null,T=0,cheer=0;
  // A wide screen's stage is a phone's twice over at most: any wider and the beam crosses it faster than anyone can stop it.
  const SW=()=>Math.min(api.w,900),sx=()=>(api.w-SW())/2;
  const bx=()=>api.w/2+(SW()/2-28)*(Math.sin(ph)*(cue>4?.74:1)+(cue>4?Math.sin(ph*1.73+1)*.26:0)),markX=()=>sx()+28+mark*(SW()-56),floor=()=>api.h-(api.h<430?96:140);
  function nextCue(){const cur=(bx()-sx()-28)/(SW()-56);do{mark=R(.08,.92)}while(Math.abs(mark-cur)<.25);mr=Math.max(17,46-cue*2.2);sp=1.5+cue*.16;ct=7;res=null}
  function shot(timeout){if(freeze>0)return;const mx=markX(),off=bx()-mx,d=Math.abs(off),fy=floor();
    if(!timeout&&d<mr){const perfect=d<mr*.35;streak=perfect?streak+1:0;const pts=(perfect?30:10)+streak*5;cue++;api.add(pts);res=perfect?'perfect':'good';cheer=1;vib(8);
      if(perfect){sBig();api.burst(mx,fy-50,C.warn,26,240)}else sGood();api.float(perfect?`On the mark +${pts}`:`+${pts}`,mx,fy-110,perfect?C.good:C.fg,perfect?21:18)}
    else{life--;streak=0;res='miss';sBad();api.flash(C.bad);api.shake(6);vib(40);api.float(timeout?'Cue missed':off<0?'Off the mark: too far left':'Off the mark: too far right',mx,fy-110,C.bad)}
    freeze=.6}
  return{
    update(dt){T+=dt;cheer=Math.max(0,cheer-dt*1.4);if(freeze>0){freeze-=dt;if(freeze<=0){if(life<=0)api.end('Blackout',`${cue} cue${cue===1?'':'s'} landed on the mark.`);else nextCue()}return}
      ph+=sp*dt;ct-=dt;if(ct<=0)shot(true)},
    down(){shot()},key(k){if(k===' '||k==='Enter')shot();else return false},
    draw(g){const w=api.w,h=api.h,fy=floor(),x=bx(),mx=markX(),hx=w/2,hy=74,gy=fy+14,lit=res&&res!=='miss';
      // The drape, lit from below in the three departments' colours.
      for(let i=0,n=Math.ceil(w/34);i<n;i++){const a=i*34;const gr=g.createLinearGradient(a,0,a+34,0);gr.addColorStop(0,al(C.raise,.75));gr.addColorStop(.5,al(C.panel,.6));gr.addColorStop(1,al(C.black,.25));g.fillStyle=gr;g.fillRect(a,40,34,gy-40)}
      g.globalCompositeOperation='lighter';[[.12,C.audio],[.5,C.video],[.88,C.light]].forEach(([f,rgb],i)=>glow(g,w*f,gy,Math.min(w*.4,fy*.8),rgb,.2+(calm()?0:.04*Math.sin(T*1.3+i*2))+cheer*.15));g.globalCompositeOperation='source-over';
      truss(g,-6,42,w+12,16,C.muted);for(const f of[.12,.3,.7,.88]){const X=sx()+SW()*f;mover(g,X,70,(.5-f)*.9,false)}
      hud(g,`Cue ${cue+1}${streak>1?'  ·  streak '+streak:''}`,{lives:life},ct/7,ct<2?C.bad:C.you);
      g.fillStyle=fade(g,gy,h,C.line,C.panel);g.fillRect(0,gy,w,h-gy);g.fillStyle=C.mid;g.fillRect(0,gy,w,2);
      g.save();g.beginPath();g.rect(0,gy+2,w,h);g.clip();for(let i=-14;i<=14;i++)line(g,[[w/2+i*w*.05,gy],[w/2+i*w*.13,h]],al(C.black,.3),1.5);g.restore();
      // The mark: its edge, the part of it that scores most, and the tape cross.
      oval(g,mx,gy+12,mr,mr*.28,al(C.warn,.16));g.strokeStyle=C.warn;g.lineWidth=2;g.setLineDash([6,5]);g.beginPath();g.ellipse(mx,gy+12,mr,mr*.28,0,0,7);g.stroke();g.setLineDash([]);oval(g,mx,gy+12,mr*.35,mr*.1,al(C.warn,.45));
      const j=lit&&!calm()?-Math.abs(Math.sin(cheer*9))*10*cheer:0;oval(g,mx,gy+13,15,4,al(C.black,.6));
      person(g,mx,gy+12+j,h<430?56:78,lit?C.white:C.mid,{arms:lit?[[-1.4,-1.9],[1.4,-1.9]]:[[-1.1,1.9],[.35,.4]],step:0});
      const bw=mr*.7,beam=(k,a)=>{const gr=g.createLinearGradient(0,hy,0,gy+12);gr.addColorStop(0,al(C.white,.55*a));gr.addColorStop(.5,al(mix(C.you,C.white,.4),.26*a));gr.addColorStop(1,al(C.you,.2*a));g.fillStyle=gr;g.beginPath();g.moveTo(hx-6*k,hy+8);g.lineTo(hx+6*k,hy+8);g.lineTo(x+bw*k,gy+12);g.lineTo(x-bw*k,gy+12);g.closePath();g.fill()};
      g.globalCompositeOperation='lighter';beam(1.25,.35);beam(1,.6);beam(.5,.6);oval(g,x,gy+12,bw*1.25,bw*.35,al(C.you,.25));oval(g,x,gy+12,bw,bw*.28,al(mix(C.you,C.white,.35),.6));glow(g,hx,hy+8,34,C.white,.6);g.globalCompositeOperation='source-over';
      // A tick where the beam's middle lands, to judge a miss by.
      g.fillStyle=C.white;g.fillRect(x-1,gy+7,2,10);
      mover(g,hx,hy-6,Math.atan2(gy-hy,x-hx)-Math.PI/2,true);
      crowd(g,T,cheer,h-26);body(g,'Tap when the beam is on the mark',w/2,h-14,15,C.fg)}
  }}

/* 6. Ring out */
function makeRing(){
  const F=['63','125','250','500','1k','2k','4k','8k'],HZ=[63,125,250,500,1000,2000,4000,8000],N=8;
  let lv=Array(N).fill(0),on=Array(N).fill(false),rate=Array(N).fill(0),cut=Array(N).fill(0),peak=Array(N).fill(0),life=3,t=0,next=1,saved=0,osc=null;
  const lay=()=>{const W=Math.min(api.w-28,680),bw=W/N,y0=api.h<430?52:66;return{W,bw,x0:(api.w-W)/2,y0,mh:api.h-y0-(api.h<430?50:86)}};
  function hush(){if(osc){osc.forEach(x=>{try{x.o.stop()}catch(e){}});osc=null}}
  // The two lowest bands are below what a phone's speaker can make: a buzzier wave puts their overtones where it can.
  function tones(){const a=SH.audio();if(!a){hush();return}
    if(!osc)try{osc=HZ.map(f=>{const o=a.createOscillator(),n=a.createGain();o.type=f<200?'sawtooth':'sine';o.frequency.value=f;n.gain.value=0;o.connect(n).connect(a.destination);o.start();return{o,n}})}catch(e){osc=null;return}
    osc.forEach((x,i)=>x.n.gain.setTargetAtTime(on[i]?lv[i]*lv[i]*.05/(1+i*.3):0,a.currentTime,.03))}
  function hit(i){if(i<0||i>=N)return;const L=lay(),x=L.x0+L.bw*(i+.5);
    if(on[i]){const close=lv[i]>.7,pts=10+Math.round(lv[i]*20);api.add(pts);saved++;on[i]=false;cut[i]=.5;vib(6);beep(300+i*120,.09,'triangle');if(close)api.burst(x,L.y0+L.mh*(1-lv[i]),C.good,16);api.float(close?`Close call +${pts}`:`+${pts}`,x,L.y0+L.mh*(1-lv[i])-14,C.good);lv[i]=0}
    // Still down from the last press: a second tap of the same finger isn't a wrong cut.
    else if(cut[i]<=0){api.add(-10);cut[i]=1.2;sBad();vib(20);api.float('Not ringing  −10',x,L.y0+L.mh*.6,C.bad,15)}}
  return{hush,
    update(dt){t+=dt;next-=dt;
      if(next<=0){const free=[...Array(N).keys()].filter(i=>!on[i]&&cut[i]<=0);if(free.length){const i=pick(free);on[i]=true;lv[i]=.12;rate[i]=(.2+saved*.011)*R(.8,1.25)}next=Math.max(.45,1.9-saved*.045)*R(.7,1.3)}
      for(let i=0;i<N;i++){cut[i]=Math.max(0,cut[i]-dt);peak[i]=Math.max(peak[i]-dt*.5,on[i]?lv[i]:0);if(on[i]){lv[i]+=rate[i]*dt;if(lv[i]>=1){on[i]=false;lv[i]=0;life--;beep(2400,.4,'sawtooth',.08);api.flash(C.bad);api.shake(10);vib(60);api.float(`Squeal at ${F[i]}!`,api.w/2,110,C.bad,26);if(life<=0){api.end('Feedback!',`${saved} ring${saved===1?'':'s'} caught before the room heard them.`);return}}}}
      tones()},
    down(x){const L=lay();hit(Math.floor((x-L.x0)/L.bw))},
    key(k){const i='12345678'.indexOf(k);if(i<0)return false;hit(i)},
    draw(g){const L=lay(),SEG=clamp(Math.round(L.mh/24),12,24),sh=L.mh/SEG,low=api.h<430;ground(g,.5,.5);hud(g,`Caught ${saved}`,{lives:life});
      // The front of the graphic: a rack unit with its ears.
      box(g,L.x0-9,L.y0-16,L.W+18,L.mh+(low?42:50),9,fade(g,L.y0,L.y0+L.mh,C.raise,C.panel),C.line);box(g,L.x0-1,L.y0-1,L.W+2,L.mh+2,4,C.black,C.line);
      mono(g,'SQUEAL',L.x0+L.W-2,L.y0-8,10.5,C.bad,'right');g.fillStyle=C.bad;g.fillRect(L.x0,L.y0-1,L.W,2);
      for(let i=0;i<N;i++){const x=L.x0+L.bw*i+3,w=L.bw-6,noise=.07+.05*Math.sin(t*3.1+i*1.9)+.03*Math.sin(t*7.3+i),v=on[i]?lv[i]+.02*Math.sin(t*30):cut[i]>0?0:noise,k=Math.round(clamp(v,0,1)*SEG);
        for(let s=0;s<SEG;s++){const y=L.y0+L.mh-(s+1)*sh,col=s>=SEG*.7?C.bad:s>=SEG*.35?C.warn:C.good,lit=s<k;box(g,x,y+1.5,w,sh-3,2.5,lit?fade(g,y,y+sh,mix(col,C.white,.25),col):al(col,.09))}
        if(on[i]&&lv[i]>.35){g.globalCompositeOperation='lighter';glow(g,x+w/2,L.y0+L.mh*(1-lv[i]),L.bw*1.5,lv[i]>.7?C.bad:C.warn,(lv[i]-.35)*.7);g.globalCompositeOperation='source-over'}
        if(peak[i]>.15)box(g,x,L.y0+L.mh*(1-peak[i])-1,w,3,1.5,C.fg);
        if(cut[i]>0){box(g,x-1,L.y0,w+2,L.mh,4,al(C.fg,.07),C.muted,1.5);text(g,'CUT',x+w/2,L.y0+L.mh/2,Math.min(14,w*.4),C.fg,'center',800)}
        mono(g,F[i],x+w/2,L.y0+L.mh+(low?14:20),low?11.5:13,on[i]&&lv[i]>.5?C.fg:C.muted,'center')}
      if(!low)body(g,'Tap the band that is climbing',api.w/2,api.h-22,15,C.fg)}
  }}


export const GAMES_A: Record<string, MakeGame> = { van: makeVan, patch: makePatch, wrap: makeWrap, loadout: makeLoadout, focus: makeFocus, ringout: makeRing }
