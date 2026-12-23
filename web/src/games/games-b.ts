// @ts-nocheck
// The games' own loops (ADR 0232): dense canvas drawing, tuned by playing rather than typed line by line. What they are
// given is typed (engine.ts), and e2e/games.spec.ts opens and plays every one. Points and speeds are kept as they were
// on 30 November 2026, since the boards (ADR 0237) hold bests set at them; from there on only the time won back in Patch
// it and Truss span has changed (it runs down as the rounds go, or a quick pair of hands never finished).
import { trussRound } from '@sh/shared'
import { SH, type MakeGame } from './engine.ts'

const { C, al, mix, R, RI, pick, clamp, ease, fade, round, ground, truss, person, calm, box, text, mono, body, hud, inR, glow, caseBox, api, beep, sGood, sBig, sBad, sTick, vib, line } = SH

const disc=(g,x,y,r,fill)=>{g.beginPath();g.arc(x,y,r,0,7);g.fillStyle=fill;g.fill()};
const oval=(g,x,y,rx,ry,fill)=>{g.beginPath();g.ellipse(x,y,rx,ry,0,0,7);g.fillStyle=fill;g.fill()};

/* 7. Higher or lower. What it weighs is the stock list's own (api.kit), or examples when the list hasn't enough weights. */
function makeHilo(){
  const KIT=api.kit.map(k=>[k.name.length>38?k.name.slice(0,37)+'…':k.name,k.kg]);
  let a=pick(KIT),b,recent=[a],life=3,streak=0,n=0,ct=6,max=6,rev=null,slide=0,T=0;
  // Under a kilo in grams: a lead at 40 g read as "0 kg".
  const fmt=v=>v<1?Math.round(v*1000)+' g':(v<10?v.toFixed(1).replace(/\.0$/,''):Math.round(v))+' kg';
  const apart=x=>x!==a&&Math.max(a[1],x[1])/Math.min(a[1],x[1])>=1.2;
  function nextB(){const far=KIT.filter(apart),fresh=far.filter(x=>!recent.includes(x));b=pick(fresh.length?fresh:far.length?far:KIT.filter(x=>x!==a));recent.push(b);if(recent.length>Math.min(7,Math.floor(KIT.length/3)))recent.shift();max=Math.max(3,6.5-n*.15);ct=max}
  nextB();
  function lay(){const w=api.w,h=api.h,low=h<430,W=Math.min(w-32,low?760:520),x0=(w-W)/2,bh=low?54:68,y=h-bh-14,sc=!low&&h>560?clamp(h*.24,140,210):0;
    if(low){const cw=(W-12)/2,ch=y-46-12;return{low,W,x0,bh,y,sc,cw,ch,a:[x0,46],b:[x0+cw+12,46]}}
    const ch=(y-46-sc-24)/2;return{low,W,x0,bh,y,sc,cw:W,ch,a:[x0,46+sc],b:[x0,46+sc+ch+12]}}
  function answer(heavier){if(rev)return;const ok=(b[1]>a[1])===heavier;rev={t:0,ok,said:heavier};const L=lay(),x=L.b[0]+L.cw/2,y=L.b[1]+6;
    if(ok){streak++;n++;const pts=Math.min(60,10+(streak-1)*5);api.add(pts);vib(8);if(streak%5===0)sBig();else sGood();api.float(`+${pts}`,x,y,C.good,24);if(streak%5===0)api.burst(x,y,C.good,30,260)}
    else{life--;streak=0;sBad();api.flash(C.bad);api.shake(7);vib(40)}}
  return{
    update(dt){T+=dt;slide=Math.max(0,slide-dt*4);
      if(rev){rev.t+=dt;if(rev.t>1.25){if(life<=0){api.end('Off the scale',`${n} right.${api.kitReal?'':' These weights were rough examples: the stock list needs more weights for its own.'}`);return}a=b;nextB();rev=null;slide=1}return}
      ct-=dt;if(ct<=0){rev={t:0,ok:false,late:true};life--;streak=0;sBad();api.flash(C.bad);vib(40)}},
    down(x,y){if(y>lay().y-10)answer(x>api.w/2)},
    key(k){k=k.toLowerCase();if(k==='arrowup'||k==='h'||k==='arrowright')answer(true);else if(k==='arrowdown'||k==='l'||k==='arrowleft')answer(false);else return false},
    draw(g){const w=api.w,L=lay(),{W,x0,bh,y,cw,ch}=L,still=calm();ground(g,.5,.25);
      hud(g,`Right ${n}${streak>1?'  ·  streak '+streak:''}`,{lives:life},rev?null:ct/max,ct<1.5?C.bad:C.you);
      const k=rev?still?1:ease(rev.t/.45):0,done=rev&&rev.t>.45,size=v=>clamp(Math.log(v/.2)/Math.log(300),0,1);
      if(L.sc){
        // The balance: level until the answer, then it goes down on the heavier side.
        const cx=w/2,ty=46+L.sc*.24,arm=Math.min(118,W*.3),foot=46+L.sc-16,tilt=rev?clamp(Math.log(b[1]/a[1])*.22,-.3,.3)*(still?1:k*(1+.35*Math.sin(rev.t*14)*Math.exp(-rev.t*5))):still?0:Math.sin(T*1.4)*.012;
        oval(g,cx,foot+5,70,7,al(C.black,.5));box(g,cx-46,foot-6,92,11,4,fade(g,foot-6,foot+5,C.pale,C.mid));box(g,cx-5,ty,10,foot-ty-4,3,round(g,cx-5,cx+5,C.muted));
        const ends=[-1,1].map(d=>[cx+d*Math.cos(tilt)*arm,ty+d*Math.sin(tilt)*arm]);line(g,ends,C.pale,6);disc(g,cx,ty,9,C.muted);disc(g,cx,ty,4,C.black);
        ends.forEach(([px,py],i)=>{const it=i?b:a,know=!i||rev,s=22+24*(know?size(it[1])*(i?k:1)+(i?(1-k)*.4:0):.4),pan=py+L.sc*.4,pw=38;line(g,[[px,py],[px-pw,pan]],C.mid,1.5);line(g,[[px,py],[px+pw,pan]],C.mid,1.5);
          caseBox(g,px-s/2,pan-s,s,s,i?done?rev.ok?C.good:C.bad:C.muted:C.you);if(i&&!rev)text(g,'?',px,pan-s/2+3,19,C.fg,'center',800);
          g.beginPath();g.ellipse(px,pan,pw+4,9,0,0,Math.PI);g.closePath();g.fillStyle=fade(g,pan,pan+9,C.pale,C.mid);g.fill()})}
      const card=(it,[cx,cy],label,wt,edge,alpha=1)=>{g.globalAlpha=alpha;box(g,cx+1,cy+3,cw,ch,10,al(C.black,.45));box(g,cx,cy,cw,ch,10,fade(g,cy,cy+ch,C.raise,C.panel),edge||C.line,edge?3:1);mono(g,label,cx+14,cy+18,11,C.muted,'left');
        const name=it[0],fs=clamp(cw/name.length*1.65,15,Math.min(30,ch*.25)),words=name.split(' ');
        // A long name goes over two lines rather than small.
        let rows=[name];if(name.length*fs*.56>cw-28&&words.length>1){let c=1,bestD=1e9;for(let i=1;i<words.length;i++){const d=Math.abs(words.slice(0,i).join(' ').length-name.length/2);if(d<bestD){bestD=d;c=i}}rows=[words.slice(0,c).join(' '),words.slice(c).join(' ')]}
        const most=Math.max(...rows.map(r=>r.length)),f2=Math.min(fs,(cw-28)/most/.56);rows.forEach((r,i)=>text(g,r,cx+cw/2,cy+ch*.42+(i-(rows.length-1)/2)*f2*1.15,f2,C.fg,'center',800));
        text(g,wt==null?'?':fmt(wt),cx+cw/2,cy+ch*.42+rows.length*f2*.6+Math.min(26,ch*.15),Math.min(30,ch*.22),wt==null?C.muted:edge||C.fg,'center',700);
        box(g,cx+14,cy+ch-17,cw-28,6,3,C.black);if(wt!=null)box(g,cx+14,cy+ch-17,(cw-28)*clamp(size(wt),.03,1),6,3,edge||C.muted);g.globalAlpha=1};
      const sl=still?0:slide,from=[L.a[0]+(L.b[0]-L.a[0])*sl,L.a[1]+(L.b[1]-L.a[1])*sl];card(b,L.b,L.low||w<360?'HEAVIER OR LIGHTER?':'HEAVIER OR LIGHTER THAN THE ONE ABOVE?',rev?b[1]*k:null,done?(rev.ok?C.good:C.bad):null,1-sl);card(a,from,'ON THE SCALE',a[1]);
      if(done)text(g,rev.ok?'Right':rev.late?'Too slow':'Wrong',L.b[0]+cw-14,L.b[1]+(L.low||w<360?19:40),18,rev.ok?C.good:C.bad,'right',800);
      const bw=(W-10)/2,btn=(x,l,s,held)=>{box(g,x,y+4,bw,bh,10,C.black);box(g,x,y+(held?3:0),bw,bh,10,fade(g,y,y+bh,held?C.line:C.raise,C.panel),held?C.you:C.muted,2);text(g,l,x+bw/2,y+bh/2+(api.touch?1:-7),21,C.fg,'center',800);if(!api.touch)mono(g,s,x+bw/2,y+bh/2+16,11.5,C.muted,'center')};
      g.globalAlpha=rev?.6:1;btn(x0,'Lighter','↓ key',rev&&rev.said===false);btn(x0+bw+10,'Heavier','↑ key',rev&&rev.said===true);g.globalAlpha=1}
  }}

/* 8. Truss span. Lengths in half metres. */
function makeTruss(){
  const COL={1:C.audio,2:C.good,4:C.warn,6:C.video},m=l=>(l/2)+' m';
  let rnd=0,target,stock,par,order,time=60,gap=0,T=0,nudge=0,sec=99;
  function gen(){rnd++;const r=trussRound(rnd);target=r.target;par=r.par;stock=r.stock.map(l=>({l,on:false,t:-9}));order=[]}
  gen();
  const sum=()=>order.reduce((s,i)=>s+stock[i].l,0);
  // On a phone's side the rack is five across, or its lower rows are off the screen.
  function lay(){const w=api.w,h=api.h,low=h<430,W=Math.min(w-32,low?780:600),x0=(w-W)/2,sy=low?88:clamp(h*.17,100,150),ry=low?184:sy+150,cols=low?5:2,rows=Math.ceil(stock.length/cols),th=clamp((h-ry-14)/rows-10,30,66);return{low,W,x0,sy,ry,th,cols,sx:x0+18,sw:W-36,cw:(W-10*(cols-1))/cols}}
  const tile=(L,i)=>({x:L.x0+(i%L.cols)*(L.cw+10),y:L.ry+Math.floor(i/L.cols)*(L.th+10),w:L.cw,h:L.th});
  function toggle(i){const p=stock[i],L=lay();if(gap>0||!p)return;
    if(p.on){p.on=false;order.splice(order.indexOf(i),1);sTick();return}
    const s=sum();if(s+p.l>target){nudge=.3;sBad();vib(20);api.float(`${m(s+p.l-target)} too long`,api.w/2,L.sy+56,C.bad);return}
    p.on=true;p.t=T;order.push(i);beep(180+p.l*30,.09,'square',.05);beep(700,.04,'triangle',.03,.05);vib(6);
    if(s+p.l===target){const onPar=order.length===par,pts=20+(onPar?30:0)+rnd*2;api.add(pts);time=Math.min(75,time+Math.max(0,6-Math.floor((rnd-1)/4)));gap=1.1;if(onPar)sBig();else sGood();
      api.float(onPar?`Fewest pieces  +${pts}`:`Spanned  +${pts}`,api.w/2,L.sy+56,C.good,22);api.burst(api.w/2,L.sy,onPar?C.good:C.fg,onPar?34:16,240)}}
  return{
    update(dt){T+=dt;nudge=Math.max(0,nudge-dt);if(gap>0){gap-=dt;if(gap<=0)gen();return}time-=dt;
      if(time<10&&Math.ceil(time)<sec){sec=Math.ceil(time);sTick()}if(time>10)sec=99;
      if(time<=0)api.end('Doors. The rig stays on the floor.',`${rnd-1} span${rnd===2?'':'s'} built.`)},
    down(x,y){const L=lay();
      if(y>L.sy-12&&y<L.sy+44){let px=L.sx;for(const i of order){const pw=stock[i].l/target*L.sw;if(x>=px&&x<px+pw){toggle(i);return}px+=pw}return}
      for(let i=0;i<stock.length;i++)if(inR(x,y,tile(L,i))){toggle(i);return}},
    // The numbers are the rack's, left to right and down; Backspace takes the last piece off.
    key(k){if(/^[1-9]$/.test(k))toggle(+k-1);else if(k==='Backspace'){if(order.length)toggle(order[order.length-1])}else return false},
    draw(g){const L=lay(),w=api.w,s=sum(),left=target-s,still=calm(),up=gap>0&&!still?ease(1-gap/1.1)*(L.low?10:26):0,nx=nudge>0&&!still?Math.sin(nudge*60)*4:0,fy=L.sy+(L.low?66:84);ground(g,.5,.25);
      hud(g,`Span ${rnd}`,`${Math.max(0,Math.ceil(time))} s`,time/60,time<10?C.bad:C.you);
      text(g,`Span ${m(target)}`,w/2,L.low?48:L.sy-46,L.low?20:28,C.fg,'center',800);
      const dy=L.sy-20;line(g,[[L.sx,dy],[L.sx+L.sw,dy]],C.muted,1.5);for(const[x,d]of[[L.sx,1],[L.sx+L.sw,-1]])line(g,[[x+d*7,dy-4],[x,dy],[x+d*7,dy+4]],C.muted,1.5);
      // The floor and the two towers it hangs between.
      g.fillStyle=fade(g,fy,fy+16,C.raise,al(C.raise,0));g.fillRect(L.x0-10,fy,L.W+20,16);g.fillStyle=C.mid;g.fillRect(L.x0-10,fy,L.W+20,1.5);
      for(const tx of[L.x0,L.x0+L.W-16]){g.save();g.translate(tx+16,L.sy-28);g.rotate(Math.PI/2);truss(g,0,0,fy-L.sy+26,16,C.muted);g.restore();box(g,tx-9,fy-4,34,7,2,fade(g,fy-4,fy+3,C.pale,C.mid));disc(g,tx+8,L.sy-30,5,C.mid)}
      for(const k of[.25,.75])if(up)line(g,[[L.sx+L.sw*k,L.sy-up],[L.sx+L.sw*k,L.sy-up-14]],C.muted,2);
      g.setLineDash([5,5]);box(g,L.sx,L.sy-up,L.sw,30,3,al(C.black,.25),C.line,1.5);g.setLineDash([]);
      let px=L.sx+nx;for(const i of order){const p=stock[i],pw=p.l/target*L.sw,k=still?1:ease((T-p.t)/.18);g.globalAlpha=.4+.6*k;truss(g,px+1,L.sy-up-(1-k)*16,pw-2,30,gap>0?mix(COL[p.l],C.white,.25):COL[p.l]);g.globalAlpha=1;if(pw>30)mono(g,m(p.l),px+pw/2,L.sy-up+43,12,C.fg,'center');px+=pw}
      if(gap<=0)body(g,left?`${m(left)} to go  ·  fewest is ${par} piece${par===1?'':'s'}`:'',w/2,fy+(L.low?12:18),15,C.fg,'center',600);
      mono(g,'ON THE RACK',L.x0,L.ry-(L.low?10:14),11,C.muted,'left');
      stock.forEach((p,i)=>{const r=tile(L,i),can=!p.on&&p.l<=left;g.globalAlpha=p.on?.3:can||gap>0?1:.5;box(g,r.x,r.y+3,r.w,r.h,8,al(C.black,.5));box(g,r.x,r.y,r.w,r.h,8,fade(g,r.y,r.y+r.h,C.raise,C.panel),can?mix(COL[p.l],C.line,.4):C.line,1.5);
        const tw=(r.w-78)*p.l/6,hh=Math.min(24,r.h*.5);truss(g,r.x+12,r.y+r.h/2-hh/2,Math.max(16,tw),hh,COL[p.l]);text(g,m(p.l),r.x+r.w-12,r.y+r.h/2+1,18,C.fg,'right',700);if(!api.touch&&!L.low&&i<9)mono(g,String(i+1),r.x+7,r.y+9,10.5,C.fg,'left');g.globalAlpha=1})}
  }}

/* 9. Follow spot */
function makeSpot(){
  let T=0,P={x:.5,y:.6},tg={x:.5,y:.6},wait=1,dash=false,S=null,aim=null,held=null,keys={},pat=1,onT=0,acc=0,lit=0,isOn=false,face=1,going=0,tier=1;
  const area=()=>({x:16,y:50,w:api.w-32,h:api.h-50-(api.h<430?34:58)});
  const init=()=>{if(!S){const a=area();S={x:a.x+a.w/2,y:a.y+a.h*.6};aim={...S}}};
  // The stage, drawn twice: in the dark, and inside the spot as the light finds it.
  function stage(g,a,on){const back=a.y+a.h*.24,c=(col,dim)=>on?col:mix(col,C.black,dim);
    g.fillStyle=fade(g,a.y,back,c(mix(C.video,C.black,.72),.55),c(mix(C.video,C.black,.5),.6));g.fillRect(a.x,a.y,a.w,back-a.y);
    for(let i=0;i<a.w/26;i++){g.fillStyle=al(C.black,i%2?.22:.05);g.fillRect(a.x+i*26,a.y,26,back-a.y)}
    g.fillStyle=fade(g,back,a.y+a.h,c(C.line,.55),c(C.mid,.62));g.fillRect(a.x,back,a.w,a.y+a.h-back);
    for(let i=1,y=back;y<a.y+a.h;i++){y=back+(a.h*.76)*Math.pow(i/11,1.35);g.fillStyle=al(C.black,on?.28:.4);g.fillRect(a.x,y,a.w,1.5)}
    const cab=(x,y,w,h)=>{box(g,x,y,w,h,3,c(C.raise,.45),c(C.mid,.5),1.5);const n=Math.max(1,Math.round(h/(w*.9)));for(let k=0;k<n;k++){const r=Math.min(w*.36,h/n*.4);disc(g,x+w/2,y+h*(k+.5)/n,r,c(C.black,0));disc(g,x+w/2,y+h*(k+.5)/n,r*.4,c(C.line,.4))}};
    const u=clamp(a.h*.13,26,64);cab(a.x+a.w*.1,back-u*1.25,u*.95,u*1.4);cab(a.x+a.w*.1+u,back-u*.75,u*.95,u*.9);cab(a.x+a.w*.9-u*.95,back-u*1.25,u*.95,u*1.4);cab(a.x+a.w*.9-u*1.95,back-u*.75,u*.95,u*.9);
    // The kit, on its riser.
    const kx=a.x+a.w/2;box(g,kx-u*1.5,back-2,u*3,u*.28,2,c(C.raise,.4),c(C.mid,.5));for(const[dx,dy,r]of[[-.85,-.55,.3],[.85,-.55,.3],[-.35,-.95,.27],[.35,-.95,.27]]){box(g,kx+dx*u-r*u,back+dy*u-r*u*.7,r*u*2,r*u*1.4,4,c(C.bad,.6),c(C.muted,.5))}
    disc(g,kx,back-u*.4,u*.42,c(C.muted,.55));disc(g,kx,back-u*.4,u*.35,c(C.pale,.6));for(const k of[-1,1]){line(g,[[kx+k*u*1.15,back],[kx+k*u*1.1,back-u*1.35]],c(C.muted,.5),1.5);oval(g,kx+k*u*1.1,back-u*1.35,u*.36,u*.08,c(C.warn,.55))}
    for(const f of[.3,.7]){const x=a.x+a.w*f,y=a.y+a.h-6;g.beginPath();g.moveTo(x-22,y);g.lineTo(x-14,y-17);g.lineTo(x+14,y-17);g.lineTo(x+22,y);g.closePath();g.fillStyle=c(C.raise,.5);g.fill();g.strokeStyle=c(C.mid,.5);g.lineWidth=1.5;g.stroke()}}
  return{oneFinger:true,
    resize(fx,fy){if(S){S.x*=fx;S.y*=fy;aim={...S}}held=null},
    update(dt){T+=dt;init();const a=area(),v=Math.min(.9,.2+T*.007)*(dash?2.3:1),dx=tg.x-P.x,dy=tg.y-P.y,len=Math.hypot(dx,dy);
      going=0;if(len<.012){wait-=dt;if(wait<=0){tg={x:R(.07,.93),y:R(.3,.92)};dash=T>10&&Math.random()<.3;wait=R(.15,Math.max(.4,1.3-T*.01))}}
      else{const st=Math.min(len,v*dt);going=dash?2:1;P.x+=dx/len*st;P.y+=dy/len*st;if(Math.abs(dx)>.01)face=Math.sign(dx)}
      const kx=(keys.ArrowRight?1:0)-(keys.ArrowLeft?1:0),ky=(keys.ArrowDown?1:0)-(keys.ArrowUp?1:0);aim.x+=kx*460*dt;aim.y+=ky*460*dt;
      aim.x=clamp(aim.x,a.x,a.x+a.w);aim.y=clamp(aim.y,a.y,a.y+a.h);const f=Math.min(1,dt*9);S.x+=(aim.x-S.x)*f;S.y+=(aim.y-S.y)*f;
      const r=Math.max(30,64-T*.45),px=a.x+P.x*a.w,py=a.y+P.y*a.h-22;isOn=Math.hypot(S.x-px,S.y-py)<r;
      if(isOn){onT+=dt;lit+=dt;acc+=dt*10*(1+Math.min(2,onT/4));if(acc>=1){api.add(Math.floor(acc));acc%=1}pat=Math.min(1,pat+dt*.06);
        const now=1+Math.floor(Math.min(2,onT/4));if(now>tier){tier=now;api.float(`×${now}`,px,py-52,C.good,22);beep(440+now*110,.1,'triangle',.05)}}
      else{if(onT>3)beep(200,.08,'square',.04);onT=0;tier=1;pat-=dt*.28;if(pat<=0)api.end('The crowd lost the singer',`${Math.floor(lit)} second${Math.floor(lit)===1?'':'s'} in the light.`)}},
    // A finger steers from wherever it is, so it never covers the singer. A mouse is where it points.
    down(x,y){init();if(api.touch)held={x,y};else{aim.x=x;aim.y=y}},
    move(x,y){init();if(held){aim.x+=(x-held.x)*1.3;aim.y+=(y-held.y)*1.3;const a=area();aim.x=clamp(aim.x,a.x,a.x+a.w);aim.y=clamp(aim.y,a.y,a.y+a.h);held={x,y}}else if(!api.touch){aim.x=x;aim.y=y}},
    up(){held=null},
    key(k){if(!k.startsWith('Arrow'))return false;keys[k]=1},keyup(k){delete keys[k]},
    draw(g){init();const a=area(),w=api.w,r=Math.max(30,64-T*.45),px=a.x+P.x*a.w,py=a.y+P.y*a.h,mult=1+Math.min(2,onT/4),still=calm();
      hud(g,`In the light ${Math.floor(lit)} s  ·  ×${mult.toFixed(1)}`,'crowd',pat,pat<.3?C.bad:C.good);
      const singer=(col)=>{oval(g,px,py+1,15,4.5,al(C.black,.55));const by=going&&!still?-Math.abs(Math.sin(T*(going>1?13:8)))*2.5:0;person(g,px,py+by,56,col,{face,step:going&&!still?T*(going>1?15:9):0,arms:face>0?[[-1.5,going?1:1.9],[.35,-.75]]:[[-.35,-.75],[1.5,going?1:1.9]]});const u=8,mx=px+face*u*1.05,my=py+by-u*5.75;line(g,[[mx,my],[mx+face*4,my-3]],col,3);disc(g,mx+face*5,my-4,3,mix(col,C.black,.3))};
      g.save();g.beginPath();g.roundRect?g.roundRect(a.x,a.y,a.w,a.h,8):g.rect(a.x,a.y,a.w,a.h);g.clip();stage(g,a,false);singer(C.muted);
      g.save();g.beginPath();g.arc(S.x,S.y,r,0,7);g.clip();stage(g,a,true);g.fillStyle=al(C.white,.2);g.fillRect(a.x,a.y,a.w,a.h);singer(C.white);g.restore();
      g.globalCompositeOperation='lighter';glow(g,S.x,S.y,r*2,C.white,isOn?.26:.16);g.globalCompositeOperation='source-over';
      g.strokeStyle=isOn?C.good:C.you;g.lineWidth=3;g.beginPath();g.arc(S.x,S.y,r,0,7);g.stroke();
      // Lost: which way they went, at the edge of the light.
      if(!isOn&&T>.5){const t=Math.atan2(py-22-S.y,px-S.x),x=S.x+Math.cos(t)*(r+13),y=S.y+Math.sin(t)*(r+13);g.save();g.translate(x,y);g.rotate(t);g.beginPath();g.moveTo(8,0);g.lineTo(-5,-7);g.lineTo(-5,7);g.closePath();g.fillStyle=C.you;g.fill();g.restore()}
      g.restore();box(g,a.x,a.y,a.w,a.h,8,null,C.line,1.5);
      body(g,api.touch?'Drag anywhere to steer. Lead the singer.':'Move the mouse to steer. Lead the singer.',w/2,api.h-(api.h<430?16:28),15,C.fg)}
  }}

/* 10. Back it in */
function makeBack(){
  let level=0,life=3,van,bay,pal,st=0,keys={},ptr={},phase='wait',pt=0,T=0,beepT=0,result=null,marks=[];
  const dims=()=>{const L=clamp(api.h*.17,64,110);return{L,W:L*.46,dockY:76}};
  function setup(){const {L,W,dockY}=dims(),w=api.w,bw=W*Math.max(1.32,2.1-level*.1),bx=R(bw/2+26,w-bw/2-26),sx=clamp(bx+pick([-1,1])*R(.3,1)*Math.min(w*.42,50+level*28),W,w-W);
    van={x:sx,y:api.h-L-22,a:-Math.PI/2+R(-1,1)*Math.min(.45,.07*level)};bay={x:bx,w:bw,d:L*.95};marks=[];
    pal=level>=3?{x:clamp((sx+bx)/2+R(-50,50),30,w-30),y:(van.y+dockY+bay.d)/2+R(-16,16),r:15}:null;phase='wait';pt=.8;st=0;result=null}
  const cones=()=>{const{dockY}=dims(),out=[];for(const k of[-1,1])for(let i=0;i<4;i++)out.push([bay.x+k*bay.w/2,dockY+8+i*(bay.d-10)/3]);return out};
  const fin=(ok,msg,pts,at)=>{const {dockY}=dims();result={ok,at};phase='done';pt=1.2;
    if(ok){api.add(pts);level++;if(pts>=60+level*5)sBig();else sGood();vib(10);api.float(`${msg}  +${pts}`,bay.x,dockY+bay.d+34,C.good,22);api.burst(bay.x,dockY+20,C.good,24,220)}
    else{life--;sBad();api.flash(C.bad);api.shake(10);vib(60);api.float(msg,van.x,van.y-20,C.bad,22)}};
  const speed=()=>api.h*.15*(1+level*.06),turn=()=>1.5*(1+level*.03);
  return{
    resize(fx,fy){if(!van)return;for(const o of[van,bay,pal])if(o){o.x*=fx;if(o.y!=null)o.y*=fy}marks=[];const{L,W}=dims();bay.w=W*Math.max(1.32,2.1-level*.1);bay.d=L*.95},
    update(dt){T+=dt;if(!van)setup();const {L,W,dockY}=dims(),w=api.w;
      const left=keys.ArrowLeft||Object.values(ptr).some(x=>x<w/2),right=keys.ArrowRight||Object.values(ptr).some(x=>x>=w/2);st+=((right?1:0)-(left?1:0)-st)*Math.min(1,dt*8);
      if(phase==='wait'){pt-=dt;if(pt<=0)phase='go';return}
      if(phase==='done'){pt-=dt;if(pt<=0){if(life<=0)api.end('Keys back in the office',`${level} van${level===1?'':'s'} backed onto the dock.`);else setup()}return}
      const v=speed();van.a+=st*turn()*dt;van.x+=Math.cos(van.a)*v*dt;van.y+=Math.sin(van.a)*v*dt;
      const lm=marks[marks.length-1];if(!lm||Math.hypot(lm[0]-van.x,lm[1]-van.y)>7){marks.push([van.x,van.y,van.a]);if(marks.length>90)marks.shift()}
      beepT-=dt;if(beepT<=0){beep(1040,.14,'square',.035);beepT=.5}
      const ux=Math.cos(van.a),uy=Math.sin(van.a),bx=van.x+ux*L*.1,by=van.y+uy*L*.1,dx=Math.abs(bx-bay.x);
      if(pal&&[[bx,by],[van.x-ux*L*.4,van.y-uy*L*.4],[van.x-ux*L*.8,van.y-uy*L*.8]].some(([x,y])=>Math.hypot(x-pal.x,y-pal.y)<pal.r+W/2-5))return fin(false,'Hit a pallet',0,[pal.x,pal.y]);
      if(bx<W/2-6||bx>w-W/2+6||uy>.3)return fin(false,'Off the yard');
      // Any part of the van on a cone is a clip, and nothing short of one is: a shade is given back, as a mirror would.
      const cone=cones().find(([x,y])=>{const ax=x-van.x,ay=y-van.y,along=ax*ux+ay*uy,side=Math.abs(ay*ux-ax*uy);return along<L*.1&&along>-L*.88&&side<W/2-3});
      if(cone)return fin(false,'Clipped a cone',0,cone);
      if(by<=dockY+5){if(dx>bay.w/2)return fin(false,'Hit the dock wall',0,[bx,dockY]);
        const o=clamp(dx/Math.max(1,(bay.w-W)/2),0,1),sq=Math.abs(van.a+Math.PI/2)<.07,pts=20+Math.round(30*(1-o))+(sq?20:0)+level*5;fin(true,sq&&o<.3?'Square on':sq?'Straight':o<.3?'Centred':'It is in',pts)}},
    down(x,y,id){ptr[id]=x},move(x,y,id){if(id in ptr)ptr[id]=x},up(x,y,id){delete ptr[id]},
    key(k){if(k!=='ArrowLeft'&&k!=='ArrowRight')return false;keys[k]=1},keyup(k){delete keys[k]},
    draw(g){if(!van)setup();const {L,W,dockY}=dims(),w=api.w,h=api.h,still=calm();
      // The yard: tarmac with its patches, and the old bay lines.
      g.fillStyle=fade(g,dockY,h,C.raise,C.panel);g.fillRect(0,dockY,w,h-dockY);
      for(let i=0;i<70;i++){const r=Math.abs(Math.sin(i*78.2)*43758.5)%1,q=Math.abs(Math.sin(i*31.7)*24634.6)%1;g.fillStyle=al(i%3?C.black:C.muted,i%3?.3:.12);g.fillRect(r*w,dockY+q*(h-dockY),2+r*3,2)}
      for(let x=(bay.x-bay.w/2)%(bay.w+24)-bay.w-24;x<w;x+=bay.w+24)if(Math.abs(x-bay.x+bay.w/2)>4){g.fillStyle=al(C.pale,.12);g.fillRect(x-1.5,dockY,3,bay.d);g.fillRect(x+bay.w-1.5,dockY,3,bay.d)}
      // The dock: its wall, the shutter that's up, the rubber bumpers and the lamp over it.
      box(g,-4,38,w+8,dockY-38,0,fade(g,38,dockY,C.line,C.raise));g.strokeStyle=al(C.black,.35);g.lineWidth=1;for(let y=48;y<dockY;y+=10){g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke()}g.fillStyle=C.black;g.fillRect(0,dockY-2,w,4);
      box(g,bay.x-bay.w/2+1,42,bay.w-2,dockY-42,3,C.black,C.muted,2);box(g,bay.x-bay.w/2+3,43,bay.w-6,9,2,fade(g,43,52,C.muted,C.mid));glow(g,bay.x,dockY-6,bay.w*.8,C.warn,.22);text(g,String(level+1+(phase==='done'&&result?.ok?-1:0)),bay.x,dockY-13,17,C.warn,'center',800);
      for(const k of[-1,1])box(g,bay.x+k*bay.w*.32-7,dockY-3,14,7,2,C.black,C.mid);
      g.fillStyle=al(result?result.ok?C.good:C.bad:C.warn,.13);g.fillRect(bay.x-bay.w/2,dockY+2,bay.w,bay.d);for(const k of[-1,1]){g.fillStyle=al(C.warn,.75);g.fillRect(bay.x+k*bay.w/2-1.5,dockY+2,3,bay.d)}
      g.setLineDash([6,8]);line(g,[[bay.x,dockY+8],[bay.x,dockY+bay.d]],al(C.pale,.3),1.5);g.setLineDash([]);
      if(marks.length>1)for(const k of[-.36,.36])line(g,marks.map(([x,y,a])=>[x-Math.sin(a)*W*k-Math.cos(a)*L*.05,y+Math.cos(a)*W*k-Math.sin(a)*L*.05]),al(C.black,.35),4);
      if(pal){oval(g,pal.x+2,pal.y+5,pal.r+3,pal.r,al(C.black,.4));for(let i=-2;i<=2;i++)box(g,pal.x-pal.r,pal.y+i*6.4-2.4,pal.r*2,5,1,mix(C.light,C.black,.35),mix(C.light,C.black,.6),1);caseBox(g,pal.x-9,pal.y-9,18,18,C.audio)}
      const ux=Math.cos(van.a),uy=Math.sin(van.a);
      // Where it's going, bent by how it's being steered, for the first two bays.
      if(level<2&&phase!=='done'){const path=[];let x=van.x+ux*L*.1,y=van.y+uy*L*.1,a=van.a;for(let i=0;i<18;i++){path.push([x,y]);a+=st*turn()*.055;x+=Math.cos(a)*speed()*.055;y+=Math.sin(a)*speed()*.055}g.setLineDash([5,7]);line(g,path,al(C.fg,.5),2.5);g.setLineDash([])}
      g.save();g.translate(van.x+4,van.y+6);g.rotate(van.a+Math.PI/2);box(g,-W/2,-L*.1,W,L,8,al(C.black,.4));g.restore();
      g.save();g.translate(van.x,van.y);g.rotate(van.a+Math.PI/2);
      for(const wx of[-W/2-2,W/2-4]){box(g,wx,L*.02,6,L*.17,2,C.black);g.save();g.translate(wx+3,L*.68);g.rotate(-st*.4);box(g,-3,-L*.085,6,L*.17,2,C.black);g.restore()}
      box(g,-W/2,-L*.1,W,L,8,round(g,-W/2,W/2,C.pale));box(g,-W/2+4,-L*.06,W-8,L*.62,4,al(C.white,.35),al(C.mid,.5),1);for(let i=1;i<5;i++){g.fillStyle=al(C.mid,.35);g.fillRect(-W/2+6,-L*.06+L*.62*i/5,W-12,1)}
      g.fillStyle=C.you;g.fillRect(-W/2+1,L*.24,W-2,L*.08);
      g.beginPath();g.moveTo(-W/2+4,L*.62);g.lineTo(W/2-4,L*.62);g.lineTo(W/2-7,L*.76);g.quadraticCurveTo(0,L*.8,-W/2+7,L*.76);g.closePath();g.fillStyle=fade(g,L*.62,L*.8,C.black,C.line);g.fill();
      for(const k of[-1,1]){box(g,k<0?-W/2-6:W/2,L*.62,6,8,2,C.mid);oval(g,k*(W/2-7),L*.87,5,3,C.white);box(g,k<0?-W/2+2:W/2-9,-L*.1,7,5,1.5,C.you)}
      g.fillStyle=C.muted;g.fillRect(-.75,-L*.1,1.5,L*.05);
      if(phase==='go'&&(still||Math.floor(T*4)%2)){g.globalCompositeOperation='lighter';for(const k of[-1,1])glow(g,k*(W/2-5),-L*.11,20,C.white,.55);g.globalCompositeOperation='source-over'}
      g.restore();
      const hit=result&&!result.ok&&result.at;for(const[x,y]of cones()){const over=hit&&hit[0]===x&&hit[1]===y;oval(g,x+2,y+3,8,6,al(C.black,.4));box(g,x-6.5,y-6.5,13,13,3,mix(C.bad,C.black,.45));if(over)line(g,[[x-9,y-9],[x+9,y+9]],C.bad,7);else{disc(g,x,y,5.5,C.bad);disc(g,x,y,3.6,C.white);disc(g,x,y,2,C.bad)}}
      hud(g,`Bay ${level+1}`,{lives:life});
      const arrow=(x,dir,on)=>{box(g,x-38,h-66,76,52,10,on?mix(C.you,C.black,.2):al(C.panel,.9),on?C.you:C.muted,2);const y=h-40;g.beginPath();g.moveTo(x+dir*11,y);g.lineTo(x-dir*7,y-11);g.lineTo(x-dir*7,y+11);g.closePath();g.fillStyle=C.fg;g.fill()};arrow(54,-1,st<-.2);arrow(w-54,1,st>.2);
      if(phase==='wait'){box(g,w/2-90,h*.5-24,180,48,24,al(C.bg,.85),C.line);text(g,'Reversing…',w/2,h*.5+1,22,C.fg,'center',800)}}
  }}

/* 11. Hold the mix */
function makeMix(){
  const CH=[['Vox',C.audio],['Guitar',C.light],['Bass',C.video],['Drums',C.good]];
  let T=0,f=[.5,.5,.5,.5],grab={},health=1,acc=0,live=2,sel=null,keys={},ph=CH.map(()=>[R(0,6),R(0,6)]);
  const lay=()=>{const low=api.h<430,W=Math.min(api.w-24,640),cw=W/4;return{low,W,cw,x0:(api.w-W)/2,y0:low?54:66,y1:api.h-(low?62:104)}};
  const inp=i=>.5+Math.min(.42,.2+T*.004)*(.6*Math.sin(T*(.5+i*.13)*(1+T*.012)+ph[i][0])+.4*Math.sin(T*(1.3+i*.21)+ph[i][1]));
  const out=i=>clamp(inp(i)+(f[i]-.5)*.9,0,1);
  const setF=(i,y,L)=>{f[i]=clamp((L.y1-y)/(L.y1-L.y0),0,1)};
  const choose=i=>{sel=clamp(i,0,live-1);sTick()};
  return{
    update(dt){T+=dt;const want=T<10?2:T<24?3:4;if(want>live){live=want;f[live-1]=.5;const L=lay();api.float(`${CH[live-1][0]} is live`,L.x0+L.cw*(live-.5),L.y0+40,C.warn,19);beep(500,.1,'triangle')}
      if(sel!=null)f[sel]=clamp(f[sel]+((keys.ArrowUp?1:0)-(keys.ArrowDown?1:0))*dt*.9,0,1);
      let inN=0;for(let i=0;i<live;i++)if(Math.abs(out(i)-.5)<.1)inN++;const all=inN===live;
      acc+=dt*6*inN*(all?2:1);if(acc>=1){api.add(Math.floor(acc));acc%=1}
      health=Math.min(1,health+(all?dt*.05:-dt*.14*(live-inN)));if(health<=0)api.end('The mix fell apart',`You held it together for ${Math.floor(T)} seconds.`)},
    down(x,y,id){const L=lay(),i=Math.floor((x-L.x0)/L.cw);if(i>=0&&i<live){grab[id]=i;sel=null;setF(i,y,L)}},
    move(x,y,id){if(id in grab)setF(grab[id],y,lay())},up(x,y,id){delete grab[id]},
    // Without a finger: 1 to 4 or left and right choose the fader, up and down ride it.
    key(k){const i='1234'.indexOf(k);if(i>=0){if(i<live)choose(i)}else if(k==='ArrowLeft')choose((sel??1)-1);else if(k==='ArrowRight')choose((sel??-1)+1);else if(k==='ArrowUp'||k==='ArrowDown'){if(sel==null)choose(0);keys[k]=1}else return false},keyup(k){delete keys[k]},
    draw(g){const L=lay(),H=L.y1-L.y0;let inN=0;for(let i=0;i<live;i++)if(Math.abs(out(i)-.5)<.1)inN++;ground(g,.5,.4);
      hud(g,`On air ${Math.floor(T)} s${inN===live?'  ·  all in ×2':''}`,'mix',health,health<.3?C.bad:C.good);
      box(g,L.x0-6,L.y0-14,L.W+12,H+(L.low?56:70),10,fade(g,L.y0,L.y1,C.raise,C.panel),C.line,1.5);
      const SEG=30,sh=H/SEG;
      for(let i=0;i<4;i++){const x=L.x0+L.cw*i,cx=x+L.cw/2,on=i<live,o=on?out(i):0,d=Math.abs(o-.5),ok=d<.1,mw=clamp(L.cw*.17,14,24),mx=cx-L.cw*.29,fx=cx+L.cw*.16,held=Object.values(grab).includes(i)||sel===i;g.globalAlpha=on?1:.35;
        box(g,x+4,L.y0-8,L.cw-8,H+16,7,al(C.black,.28),on&&ok?al(C.good,.7):on?al(d>.3?C.bad:C.warn,.7):C.line,1.5);
        // The meter: a ladder of lamps, and the window to keep it in.
        box(g,mx-3,L.y0-3,mw+6,H+6,3,C.black);const top=Math.round(o*SEG);
        for(let s=0;s<SEG;s++){const win=s>=SEG*.4&&s<SEG*.6,lit=on&&s<top;g.fillStyle=lit?ok?C.good:d>.3?C.bad:C.warn:al(win?C.good:C.muted,win?.28:.13);g.fillRect(mx,L.y1-(s+1)*sh+1,mw,sh-2)}
        for(const k of[.4,.6]){g.fillStyle=C.good;g.fillRect(mx-6,L.y1-H*k-1,mw+12,2)}if(on){g.fillStyle=C.white;g.fillRect(mx-3,L.y1-o*H-1.5,mw+6,3)}
        // The fader: its slot, its scale and its cap.
        for(let k=0;k<=10;k++){g.fillStyle=k===5?C.muted:C.line;g.fillRect(fx-(k===5?16:11),L.y0+H*k/10-.5,k===5?32:22,1.5)}box(g,fx-3,L.y0-2,6,H+4,3,C.black,C.line);
        const fy=L.y1-f[i]*H,cw=Math.min(44,L.cw*.5);box(g,fx-cw/2+2,fy-12,cw,32,5,al(C.black,.5));box(g,fx-cw/2,fy-16,cw,32,5,fade(g,fy-16,fy+16,held?mix(C.you,C.white,.2):C.pale,held?mix(C.you,C.black,.35):C.mid),held?C.you:C.black,held?2:1);for(const k of[-9,-6,6,9]){g.fillStyle=al(C.black,.3);g.fillRect(fx-cw/2+5,fy+k,cw-10,1)}g.fillStyle=held?C.white:C.black;g.fillRect(fx-cw/2+3,fy-1,cw-6,2.5);
        const ly=L.y1+(L.low?21:26);box(g,x+8,ly-11,L.cw-16,22,3,on?mix(CH[i][1],C.black,.15):C.raise);text(g,on?CH[i][0]:`${CH[i][0]} soon`,cx,ly+1,on?15:12,on?C.black:C.fg,'center',700);g.globalAlpha=1}
      body(g,L.low||api.w<360?'Keep every meter in the green':'Drag each fader to keep its meter in the green',api.w/2,api.h-(L.low?10:22),L.low?13:15,C.fg)}
  }}


export const GAMES_B: Record<string, MakeGame> = { hilo: makeHilo, truss: makeTruss, spot: makeSpot, backin: makeBack, mix: makeMix }
