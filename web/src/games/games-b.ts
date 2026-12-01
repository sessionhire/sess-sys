// @ts-nocheck
// The games' own loops (ADR 0232): dense canvas drawing, kept as it was played and tuned in the prototypes rather than
// typed line by line. What they are given is typed (engine.ts), and e2e/games.spec.ts opens and plays every one.
import { trussRound } from '@sh/shared'
import { SH, type MakeGame } from './engine.ts'

const { C, al, R, RI, pick, shuffle, clamp, ease, box, text, mono, body, hud, lives, button, inR, glow, caseBox, api, beep, sGood, sBig, sBad, sTick, vib, line } = SH


/* 7. Higher or lower. What it weighs is the stock list's own (api.kit), or examples when the list hasn't enough weights. */
function makeHilo(){
  const KIT=api.kit.map(k=>[k.name.length>38?k.name.slice(0,37)+'…':k.name,k.kg]);
  let a=pick(KIT),b,recent=[a],life=3,streak=0,n=0,ct=6,max=6,rev=null,slide=0,T=0;
  const fmt=v=>(v<10?v.toFixed(1).replace(/\.0$/,''):Math.round(v))+' kg';
  const apart=x=>x!==a&&Math.max(a[1],x[1])/Math.min(a[1],x[1])>=1.2;
  function nextB(){const far=KIT.filter(apart),fresh=far.filter(x=>!recent.includes(x));b=pick(fresh.length?fresh:far.length?far:KIT.filter(x=>x!==a));recent.push(b);if(recent.length>Math.min(7,Math.floor(KIT.length/3)))recent.shift();max=Math.max(3,6.5-n*.15);ct=max}
  nextB();
  function answer(heavier){if(rev)return;const ok=(b[1]>a[1])===heavier;rev={t:0,ok};
    if(ok){streak++;n++;const pts=Math.min(60,10+(streak-1)*5);api.add(pts);vib(8);if(streak%5===0)sBig();else sGood();api.float(`+${pts}`,api.w/2,api.h/2,C.good,22);if(streak%5===0)api.burst(api.w/2,api.h/2,C.good,26,240)}
    else{life--;streak=0;sBad();api.flash(C.bad);api.shake(7);vib(40)}}
  return{
    update(dt){T+=dt;slide=Math.max(0,slide-dt*4);
      if(rev){rev.t+=dt;if(rev.t>1.25){if(life<=0){api.end('Off the scale',`${n} right.${api.kitReal?'':' These weights were rough examples: the stock list needs more weights for its own.'}`);return}a=b;nextB();rev=null;slide=1}return}
      ct-=dt;if(ct<=0){rev={t:0,ok:false,late:true};life--;streak=0;sBad();api.flash(C.bad)}},
    down(x,y){if(y>api.h-100)answer(x>api.w/2)},
    key(k){k=k.toLowerCase();if(k==='arrowup'||k==='h'||k==='arrowright')answer(true);else if(k==='arrowdown'||k==='l'||k==='arrowleft')answer(false);else return false},
    draw(g){const w=api.w,h=api.h,W=Math.min(w-32,520),x0=(w-W)/2,bh=64,ch=(h-46-12-bh-28)/2;
      hud(g,`Right ${n}${streak>1?'  ·  streak '+streak:''}`,`lives ${lives(life)}`,rev?null:ct/max,ct<1.5?C.bad:C.you);
      const card=(it,y,label,wt,edge,alpha=1)=>{g.globalAlpha=alpha;box(g,x0,y,W,ch,6,C.panel,edge||C.line,edge?2.5:1);mono(g,label,x0+14,y+18,10.5,C.muted,'left');
        text(g,it[0],w/2,y+ch*.42,Math.min(28,W/it[0].length*1.55,ch*.22),C.fg,'center',800);
        mono(g,wt==null?'? kg':fmt(wt),w/2,y+ch*.68,Math.min(26,ch*.2),wt==null?C.muted:C.fg,'center');
        const f=wt==null?0:Math.log(wt/.2)/Math.log(300);box(g,x0+14,y+ch-16,W-28,5,2.5,C.raise);if(f>0)box(g,x0+14,y+ch-16,(W-28)*clamp(f,0.02,1),5,2.5,edge||C.muted);g.globalAlpha=1};
      const ya=46+slide*(ch+12);card(a,ya,'ON THE SCALE',a[1]);
      const k=rev?ease(rev.t/.45):0,done=rev&&rev.t>.45;
      card(b,46+ch+12,'HEAVIER OR LIGHTER THAN THE ONE ABOVE?',rev?b[1]*k:null,done?(rev.ok?C.good:C.bad):null,1-slide);
      if(done)text(g,rev.ok?'Right':rev.late?'Too slow':'Wrong',x0+W-14,46+ch+12+19,17,rev.ok?C.good:C.bad,'right',800);
      const y=h-bh-12,bw=(W-10)/2,btn=(x,l,s)=>{box(g,x,y,bw,bh,6,C.raise,C.line,2);text(g,l,x+bw/2,y+bh/2-8,19,C.fg,'center',800);mono(g,s,x+bw/2,y+bh/2+14,11,C.muted,'center')};
      g.globalAlpha=rev?.4:1;btn(x0,'Lighter','↓ key');btn(x0+bw+10,'Heavier','↑ key');g.globalAlpha=1}
  }}

/* 8. Truss span. Lengths in half metres. */
function trussSeg(g,x,y,w,h,col,fill){box(g,x+1,y,w-2,h,3,fill||null,col,2);const n=Math.max(1,Math.round(w/h)),s=(w-2)/n,p=[];for(let i=0;i<=n;i++)p.push([x+1+i*s,i%2?y+h-2:y+2]);line(g,p,col,1.5)}
function makeTruss(){
  const COL={1:C.audio,2:C.good,4:C.warn,6:C.video},m=l=>(l/2)+' m';
  let round=0,target,stock,par,order,time=60,gap=0,T=0,nudge=0,sec=99;
  function gen(){round++;const r=trussRound(round);target=r.target;par=r.par;stock=r.stock.map(l=>({l,on:false,t:-9}));order=[]}
  gen();
  const sum=()=>order.reduce((s,i)=>s+stock[i].l,0);
  function lay(){const w=api.w,h=api.h,W=Math.min(w-32,560),x0=(w-W)/2,sy=112,ry=244,rows=Math.ceil(stock.length/2),th=clamp((h-ry-12)/rows-8,34,54);return{W,x0,sy,ry,th,sx:x0+16,sw:W-32,cw:(W-10)/2}}
  const tile=(L,i)=>({x:L.x0+(i%2)*(L.cw+10),y:L.ry+Math.floor(i/2)*(L.th+8),w:L.cw,h:L.th});
  function toggle(i){const p=stock[i],L=lay();if(gap>0)return;
    if(p.on){p.on=false;order.splice(order.indexOf(i),1);sTick();return}
    const s=sum();if(s+p.l>target){nudge=.3;sBad();vib(20);api.float(`${m(s+p.l-target)} too long`,api.w/2,L.sy+92,C.bad);return}
    p.on=true;p.t=T;order.push(i);beep(260+p.l*40,.07,'square',.05);vib(6);
    if(s+p.l===target){const onPar=order.length===par,pts=20+(onPar?30:0)+round*2;api.add(pts);time=Math.min(75,time+6);gap=1.1;if(onPar)sBig();else sGood();
      api.float(onPar?`Fewest pieces  +${pts}`:`Spanned  +${pts}`,api.w/2,L.sy-40,C.good,20);api.burst(api.w/2,L.sy,onPar?C.good:C.fg,onPar?30:14,220)}}
  return{
    update(dt){T+=dt;nudge=Math.max(0,nudge-dt);if(gap>0){gap-=dt;if(gap<=0)gen();return}time-=dt;
      if(time<10&&Math.ceil(time)<sec){sec=Math.ceil(time);sTick()}if(time>10)sec=99;
      if(time<=0)api.end('Doors. The rig stays on the floor.',`${round-1} span${round===2?'':'s'} built.`)},
    down(x,y){const L=lay();
      if(y>L.sy-8&&y<L.sy+40){let px=L.sx;for(const i of order){const pw=stock[i].l/target*L.sw;if(x>=px&&x<px+pw){toggle(i);return}px+=pw}return}
      for(let i=0;i<stock.length;i++)if(inR(x,y,tile(L,i))){toggle(i);return}},
    draw(g){const L=lay(),w=api.w,s=sum(),left=target-s,up=gap>0?ease(1-gap/1.1)*26:0,nx=nudge>0?Math.sin(nudge*60)*4:0;
      hud(g,`Span ${round}`,`${Math.max(0,Math.ceil(time))} s`,time/60,time<10?C.bad:C.you);
      text(g,`Span ${m(target)}`,w/2,56,24,C.fg,'center',800);
      line(g,[[L.sx,84],[L.sx+L.sw,84]],C.muted,1);line(g,[[L.sx,79],[L.sx,89]],C.muted,1);line(g,[[L.sx+L.sw,79],[L.sx+L.sw,89]],C.muted,1);
      for(const tx of[L.x0,L.x0+L.W-14]){box(g,tx,L.sy-22,14,84,2,C.raise,C.line);box(g,tx-8,L.sy+62,30,6,2,C.line)}
      box(g,L.sx,L.sy-up,L.sw,28,3,null,C.line,1);
      let px=L.sx+nx;for(const i of order){const p=stock[i],pw=p.l/target*L.sw,k=ease((T-p.t)/.18);g.globalAlpha=.4+.6*k;trussSeg(g,px,L.sy-up-(1-k)*14,pw,28,COL[p.l],gap>0?al(C.good,.18):null);g.globalAlpha=1;if(pw>34)mono(g,m(p.l),px+pw/2,L.sy-up+44,11,C.muted,'center');px+=pw}
      if(gap<=0)body(g,left?`${m(left)} to go  ·  fewest is ${par} pieces`:'',w/2,L.sy+92,13.5,C.muted);
      mono(g,'ON THE RACK',L.x0,L.ry-12,10.5,C.muted,'left');
      stock.forEach((p,i)=>{const r=tile(L,i),can=!p.on&&p.l<=left;g.globalAlpha=p.on?.28:can||gap>0?1:.5;box(g,r.x,r.y,r.w,r.h,6,C.panel,C.line);
        const tw=(r.w-76)*p.l/6;trussSeg(g,r.x+12,r.y+r.h/2-9,Math.max(18,tw),18,COL[p.l]);text(g,m(p.l),r.x+r.w-12,r.y+r.h/2+1,17,C.fg,'right',700);g.globalAlpha=1})}
  }}

/* 9. Follow spot */
function makeSpot(){
  let T=0,P={x:.5,y:.6},tg={x:.5,y:.6},wait=1,dash=false,S=null,aim=null,held=null,keys={},pat=1,onT=0,acc=0,lit=0,isOn=false,face=1;
  const area=()=>({x:16,y:50,w:api.w-32,h:api.h-50-64});
  const init=()=>{if(!S){const a=area();S={x:a.x+a.w/2,y:a.y+a.h*.6};aim={...S}}};
  return{
    update(dt){T+=dt;init();const a=area(),v=Math.min(.9,.2+T*.007)*(dash?2.3:1),dx=tg.x-P.x,dy=tg.y-P.y,len=Math.hypot(dx,dy);
      if(len<.012){wait-=dt;if(wait<=0){tg={x:R(.07,.93),y:R(.3,.92)};dash=T>10&&Math.random()<.3;wait=R(.15,Math.max(.4,1.3-T*.01))}}
      else{const st=Math.min(len,v*dt);P.x+=dx/len*st;P.y+=dy/len*st;if(Math.abs(dx)>.01)face=Math.sign(dx)}
      const kx=(keys.ArrowRight?1:0)-(keys.ArrowLeft?1:0),ky=(keys.ArrowDown?1:0)-(keys.ArrowUp?1:0);aim.x+=kx*460*dt;aim.y+=ky*460*dt;
      aim.x=clamp(aim.x,a.x,a.x+a.w);aim.y=clamp(aim.y,a.y,a.y+a.h);const f=Math.min(1,dt*9);S.x+=(aim.x-S.x)*f;S.y+=(aim.y-S.y)*f;
      const r=Math.max(30,64-T*.45),px=a.x+P.x*a.w,py=a.y+P.y*a.h-22;isOn=Math.hypot(S.x-px,S.y-py)<r;
      if(isOn){onT+=dt;lit+=dt;acc+=dt*10*(1+Math.min(2,onT/4));if(acc>=1){api.add(Math.floor(acc));acc%=1}pat=Math.min(1,pat+dt*.06)}
      else{if(onT>3)beep(200,.08,'square',.04);onT=0;pat-=dt*.28;if(pat<=0)api.end('The crowd lost the singer',`${Math.floor(lit)} seconds in the light.`)}},
    down(x,y){init();held={x,y}},
    move(x,y){init();if(held){aim.x+=(x-held.x)*1.3;aim.y+=(y-held.y)*1.3;held={x,y}}else{aim.x=x;aim.y=y}},
    up(){held=null},
    key(k){if(!k.startsWith('Arrow'))return false;keys[k]=1},keyup(k){delete keys[k]},
    draw(g){init();const a=area(),w=api.w,r=Math.max(30,64-T*.45),px=a.x+P.x*a.w,py=a.y+P.y*a.h,mult=1+Math.min(2,onT/4);
      hud(g,`In the light ${Math.floor(lit)} s  ·  ×${mult.toFixed(1)}`,'crowd',pat,pat<.3?C.bad:C.good);
      box(g,a.x,a.y,a.w,a.h,6,C.black,C.line);g.strokeStyle=C.panel;g.lineWidth=1;for(let y=a.y+a.h*.22;y<a.y+a.h;y+=22){g.beginPath();g.moveTo(a.x+1,y);g.lineTo(a.x+a.w-1,y);g.stroke()}
      const dim=C.raise;box(g,a.x+a.w*.08,a.y+14,a.w*.16,a.h*.12,3,dim);box(g,a.x+a.w*.76,a.y+14,a.w*.16,a.h*.12,3,dim);box(g,a.x+a.w*.36,a.y+10,a.w*.28,a.h*.15,4,dim);
      g.fillStyle=dim;g.beginPath();g.arc(a.x+a.w*.5,a.y+10+a.h*.075,a.h*.05,0,7);g.fill();
      g.fillStyle=al(C.black,.5);g.beginPath();g.ellipse(px,py+2,16,5,0,0,7);g.fill();
      const pc=isOn?C.fg:C.mid,bob=Math.sin(T*9)*1.5;g.fillStyle=pc;g.beginPath();g.arc(px,py-48+bob,9,0,7);g.fill();box(g,px-8,py-37+bob,16,26,5,pc);box(g,px-7,py-12,5,13,2,pc);box(g,px+2,py-12,5,13,2,pc);
      line(g,[[px+face*6,py-30+bob],[px+face*16,py-40+bob]],pc,3.5);g.fillStyle=pc;g.beginPath();g.arc(px+face*17,py-43+bob,3.5,0,7);g.fill();
      g.save();g.beginPath();g.rect(a.x,a.y,a.w,a.h);g.clip();g.globalCompositeOperation='lighter';glow(g,S.x,S.y,r*1.9,C.white,isOn?.3:.2);
      g.fillStyle=al(C.white,.13);g.beginPath();g.arc(S.x,S.y,r,0,7);g.fill();g.globalCompositeOperation='source-over';
      g.strokeStyle=isOn?C.good:C.you;g.lineWidth=2;g.beginPath();g.arc(S.x,S.y,r,0,7);g.stroke();g.restore();
      body(g,'Drag anywhere to steer. Lead the singer.',w/2,api.h-32,13)}
  }}

/* 10. Back it in */
function makeBack(){
  let level=0,life=3,van,bay,pal,st=0,keys={},ptr={},phase='wait',pt=0,T=0,beepT=0,result=null;
  const dims=()=>{const L=clamp(api.h*.17,64,110);return{L,W:L*.46,dockY:66}};
  function setup(){const {L,W,dockY}=dims(),w=api.w,bw=W*Math.max(1.32,2.1-level*.1),bx=R(bw/2+26,w-bw/2-26),sx=clamp(bx+pick([-1,1])*R(.3,1)*Math.min(w*.42,50+level*28),W,w-W);
    van={x:sx,y:api.h-L-22,a:-Math.PI/2+R(-1,1)*Math.min(.45,.07*level)};bay={x:bx,w:bw,d:L*.95};
    pal=level>=3?{x:clamp((sx+bx)/2+R(-50,50),30,w-30),y:(van.y+dockY+bay.d)/2+R(-16,16),r:15}:null;phase='wait';pt=.8;st=0;result=null}
  const fin=(ok,msg,pts)=>{const {dockY}=dims();result={ok,msg};phase='done';pt=1.2;
    if(ok){api.add(pts);level++;if(pts>=60+level*5)sBig();else sGood();vib(10);api.float(`${msg}  +${pts}`,bay.x,dockY+bay.d+30,C.good,20);api.burst(bay.x,dockY+20,C.good,20,200)}
    else{life--;sBad();api.flash(C.bad);api.shake(10);vib(60);api.float(msg,van.x,van.y-20,C.bad,20)}};
  return{
    update(dt){T+=dt;if(!van)setup();const {L,W,dockY}=dims(),w=api.w;
      const left=keys.ArrowLeft||Object.values(ptr).some(x=>x<w/2),right=keys.ArrowRight||Object.values(ptr).some(x=>x>=w/2);st+=((right?1:0)-(left?1:0)-st)*Math.min(1,dt*8);
      if(phase==='wait'){pt-=dt;if(pt<=0)phase='go';return}
      if(phase==='done'){pt-=dt;if(pt<=0){if(life<=0)api.end('Keys back in the office',`${level} van${level===1?'':'s'} backed onto the dock.`);else setup()}return}
      const v=api.h*.15*(1+level*.06);van.a+=st*1.5*(1+level*.03)*dt;van.x+=Math.cos(van.a)*v*dt;van.y+=Math.sin(van.a)*v*dt;
      beepT-=dt;if(beepT<=0){beep(1040,.14,'square',.035);beepT=.5}
      const ux=Math.cos(van.a),uy=Math.sin(van.a),bx=van.x+ux*L*.1,by=van.y+uy*L*.1,dx=Math.abs(bx-bay.x);
      if(pal&&[[bx,by],[van.x-ux*L*.4,van.y-uy*L*.4],[van.x-ux*L*.8,van.y-uy*L*.8]].some(([x,y])=>Math.hypot(x-pal.x,y-pal.y)<pal.r+W/2-5))return fin(false,'Hit a pallet');
      if(bx<W/2-6||bx>w-W/2+6||uy>.3)return fin(false,'Off the yard');
      if(by<dockY+bay.d&&Math.abs(dx-bay.w/2)<W/2-4)return fin(false,'Clipped the cones');
      if(by<=dockY+5){if(dx>bay.w/2)return fin(false,'Hit the dock wall');
        const o=clamp(dx/Math.max(1,(bay.w-W)/2),0,1),sq=Math.abs(van.a+Math.PI/2)<.07,pts=20+Math.round(30*(1-o))+(sq?20:0)+level*5;fin(true,sq&&o<.3?'Square on':sq?'Straight':o<.3?'Centred':'It is in',pts)}},
    down(x,y,id){ptr[id]=x},move(x,y,id){if(id in ptr)ptr[id]=x},up(x,y,id){delete ptr[id]},
    key(k){if(k!=='ArrowLeft'&&k!=='ArrowRight')return false;keys[k]=1},keyup(k){delete keys[k]},
    draw(g){if(!van)setup();const {L,W,dockY}=dims(),w=api.w,h=api.h;hud(g,`Bay ${level+1}`,`lives ${lives(life)}`);
      g.strokeStyle=C.panel;g.lineWidth=1;for(let y=dockY+60;y<h;y+=64){g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke()}
      box(g,0,36,w,dockY-36,0,C.raise);g.fillStyle=C.line;g.fillRect(0,dockY-2,w,2);
      box(g,bay.x-bay.w/2+3,40,bay.w-6,dockY-42,2,C.black,C.line);g.strokeStyle=C.line;for(let y=45;y<dockY-4;y+=5){g.beginPath();g.moveTo(bay.x-bay.w/2+5,y);g.lineTo(bay.x+bay.w/2-5,y);g.stroke()}
      g.globalAlpha=.1;g.fillStyle=result&&result.ok?C.good:C.fg;g.fillRect(bay.x-bay.w/2,dockY,bay.w,bay.d);g.globalAlpha=1;
      for(const sx of[-1,1]){const x=bay.x+sx*bay.w/2;g.fillStyle=al(C.fg,.5);g.fillRect(x-1.5,dockY,3,bay.d);for(let i=0;i<4;i++){const y=dockY+8+i*(bay.d-10)/3;g.fillStyle=C.bad;g.beginPath();g.arc(x,y,5.5,0,7);g.fill();g.fillStyle=C.white;g.beginPath();g.arc(x,y,2,0,7);g.fill()}}
      if(pal){box(g,pal.x-pal.r,pal.y-pal.r,pal.r*2,pal.r*2,2,al(C.warn,.35),C.warn,2);for(let i=-1;i<=1;i++)line(g,[[pal.x-pal.r+3,pal.y+i*8],[pal.x+pal.r-3,pal.y+i*8]],C.warn,1.5)}
      const ux=Math.cos(van.a),uy=Math.sin(van.a);
      if(level<2&&phase!=='done'){g.setLineDash([4,7]);line(g,[[van.x+ux*L*.2,van.y+uy*L*.2],[van.x+ux*(L*.2+110),van.y+uy*(L*.2+110)]],al(C.fg,.35),2);g.setLineDash([])}
      g.save();g.translate(van.x,van.y);g.rotate(van.a+Math.PI/2);
      g.fillStyle=C.black;for(const wy of[L*.02,L*.6])for(const wx of[-W/2-3,W/2-3])g.fillRect(wx,wy,6,L*.16);
      box(g,-W/2,-L*.1,W,L,6,C.pale);g.fillStyle=C.you;g.fillRect(-W/2,L*.3,W,L*.07);box(g,-W/2+3,L*.7,W-6,L*.14,3,C.line);
      g.fillStyle=C.muted;g.fillRect(-1,-L*.1,2,L*.08);g.fillRect(-W/2-4,L*.66,4,7);g.fillRect(W/2,L*.66,4,7);
      g.fillStyle=C.you;g.fillRect(-W/2+2,-L*.1,6,4);g.fillRect(W/2-8,-L*.1,6,4);
      if(phase==='go'&&Math.floor(T*4)%2){g.globalCompositeOperation='lighter';glow(g,-W/2+5,-L*.1,16,C.white,.5);glow(g,W/2-5,-L*.1,16,C.white,.5);g.globalCompositeOperation='source-over'}
      g.restore();
      const arrow=(x,dir,on)=>{g.globalAlpha=on?1:.4;box(g,x-30,h-58,60,44,6,on?C.you:C.panel,C.line);text(g,dir<0?'◀':'▶',x,h-35,18,C.fg,'center');g.globalAlpha=1};arrow(46,-1,st<-.2);arrow(w-46,1,st>.2);
      if(phase==='wait')text(g,'Reversing…',w/2,h*.5,22,C.fg,'center',800)}
  }}

/* 11. Hold the mix */
function makeMix(){
  const CH=[['Vox',C.audio],['Guitar',C.light],['Bass',C.video],['Drums',C.good]];
  let T=0,f=[.5,.5,.5,.5],grab={},health=1,acc=0,live=2,ph=CH.map(()=>[R(0,6),R(0,6)]);
  const lay=()=>{const W=Math.min(api.w-32,600),cw=W/4;return{W,cw,x0:(api.w-W)/2,y0:60,y1:api.h-84}};
  const inp=i=>.5+Math.min(.42,.2+T*.004)*(.6*Math.sin(T*(.5+i*.13)*(1+T*.012)+ph[i][0])+.4*Math.sin(T*(1.3+i*.21)+ph[i][1]));
  const out=i=>clamp(inp(i)+(f[i]-.5)*.9,0,1);
  const setF=(i,y,L)=>{f[i]=clamp((L.y1-y)/(L.y1-L.y0),0,1)};
  return{
    update(dt){T+=dt;const want=T<10?2:T<24?3:4;if(want>live){live=want;f[live-1]=.5;const L=lay();api.float(`${CH[live-1][0]} is live`,L.x0+L.cw*(live-.5),L.y0+30,C.warn);beep(500,.1,'triangle')}
      let inN=0;for(let i=0;i<live;i++)if(Math.abs(out(i)-.5)<.1)inN++;const all=inN===live;
      acc+=dt*6*inN*(all?2:1);if(acc>=1){api.add(Math.floor(acc));acc%=1}
      health=Math.min(1,health+(all?dt*.05:-dt*.14*(live-inN)));if(health<=0)api.end('The mix fell apart',`You held it together for ${Math.floor(T)} seconds.`)},
    down(x,y,id){const L=lay(),i=Math.floor((x-L.x0)/L.cw);if(i>=0&&i<live){grab[id]=i;setF(i,y,L)}},
    move(x,y,id){if(id in grab)setF(grab[id],y,lay())},up(x,y,id){delete grab[id]},
    draw(g){const L=lay(),H=L.y1-L.y0;let inN=0;for(let i=0;i<live;i++)if(Math.abs(out(i)-.5)<.1)inN++;
      hud(g,`On air ${Math.floor(T)} s${inN===live?'  ·  sitting nicely ×2':''}`,'mix',health,health<.3?C.bad:C.good);
      for(let i=0;i<4;i++){const cx=L.x0+L.cw*(i+.5),on=i<live,o=on?out(i):0,d=Math.abs(o-.5),ok=d<.1,mx=cx-26,fx=cx+18;g.globalAlpha=on?1:.3;
        box(g,mx,L.y0,18,H,3,C.panel,C.line);g.fillStyle=al(C.good,.22);g.fillRect(mx-4,L.y0+H*.4,26,H*.2);g.fillStyle=C.good;g.fillRect(mx-4,L.y0+H*.4,26,1.5);g.fillRect(mx-4,L.y0+H*.6,26,1.5);
        if(on){box(g,mx+3,L.y1-o*H,12,o*H,2,ok?C.good:d>.3?C.bad:C.warn);g.fillStyle=C.fg;g.fillRect(mx,L.y1-o*H-1,18,2)}
        box(g,fx-2,L.y0,4,H,2,C.raise);for(let k=0;k<=10;k++){g.fillStyle=C.line;g.fillRect(fx-8,L.y0+H*k/10,16,1)}
        const fy=L.y1-f[i]*H,held=Object.values(grab).includes(i);box(g,fx-22,fy-13,44,26,5,held?C.you:C.raise,held?C.you:C.fg,2);g.fillStyle=held?C.white:C.fg;g.fillRect(fx-14,fy-1,28,2);
        text(g,CH[i][0],cx,L.y1+22,14,on?C.fg:C.muted,'center',700);if(!on)mono(g,'soon',cx,L.y1+40,10.5,C.muted,'center');g.globalAlpha=1}
      body(g,'Drag each fader so its meter stays between the green lines',api.w/2,api.h-12,12.5)}
  }}


export const GAMES_B: Record<string, MakeGame> = { hilo: makeHilo, truss: makeTruss, spot: makeSpot, backin: makeBack, mix: makeMix }
