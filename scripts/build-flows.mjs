// Draws the user flow charts from docs/flows/data.mjs. Run: node scripts/build-flows.mjs
//
// Writes three things from the one set of data:
//   docs/flows/index.html            the charts as a page on their own (published as an Artifact)
//   docs/hub/template.html           the Blueprint's "Flow charts" section, between its FLOWS markers
//   docs/user-flows-2026-12-14.md    the same in words, for the Blueprint's library
// Then run scripts/build-hub.mjs as usual.
//
// On a desk each flow is a swimlane chart: people down the side, stages across, arrows drawn
// between the boxes once they are laid out. On a phone it is the same steps, stage by stage.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { META, PEOPLE, STATES, SHORT, FLOWS, ROUTES, SWITCHES, FINDINGS } from '../docs/flows/data.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

// Every edge names two nodes of its own flow; every finding a node points at exists.
for (const f of FLOWS) {
  const ids = new Set(f.nodes.map((n) => n.id))
  for (const n of f.nodes) {
    if (!f.lanes.includes(n.l)) throw new Error(`${f.id}.${n.id}: lane ${n.l} is not in the flow`)
    if (n.c < 0 || n.c >= f.stages.length) throw new Error(`${f.id}.${n.id}: no stage ${n.c}`)
    if (n.s && !STATES[n.s]) throw new Error(`${f.id}.${n.id}: no state ${n.s}`)
    if (n.f && !FINDINGS.some((x) => x.n === n.f)) throw new Error(`${f.id}.${n.id}: no finding ${n.f}`)
  }
  for (const [a, b] of f.edges) if (!ids.has(a) || !ids.has(b)) throw new Error(`${f.id}: edge ${a} → ${b} names a node it lacks`)
}

const DATA = { META, PEOPLE, STATES, SHORT, FLOWS, ROUTES, SWITCHES, FINDINGS }
const json = JSON.stringify(DATA).replace(/</g, '\\u003c')

const steps = FLOWS.reduce((t, f) => t + f.nodes.length, 0)
const fresh = FLOWS.reduce((t, f) => t + f.nodes.filter((n) => n.n).length, 0)
const count = (s) => FINDINGS.filter((x) => x.s === s).length

// ---------------------------------------------------------------- the part both pages share

const CSS = `
.fc{--fc-ground:light-dark(#ececef,#141415);--fc-panel:light-dark(#f5f5f7,#1c1c1e);--fc-inset:light-dark(#e2e2e7,#212124);--fc-raised:light-dark(#fbfbfc,#2a2a2e);
--fc-ink:light-dark(#1c1c1e,#e4e4ea);--fc-ink2:light-dark(#3c3c44,#adadb7);--fc-ink3:light-dark(#5c5c66,#8c8c96);--fc-line:light-dark(#c4c4cc,#2e2e33);--fc-line2:light-dark(#8c8c96,#4a4a52);
--fc-red:#ee3744;--fc-red-ink:light-dark(#c8202e,#ff737d);--fc-red-soft:light-dark(#ee37441a,#ee374429);
--fc-ok:light-dark(#006a38,#33d67e);--fc-ok-soft:light-dark(#026d3a1a,#33d67e1f);--fc-warn:light-dark(#9a6200,#ffb347);--fc-warn-soft:light-dark(#b8790b29,#ffb34724);
--fc-bad:light-dark(#b4400a,#f0a064);--fc-bad-soft:light-dark(#f9e4d6,#3a2414);--fc-auto:light-dark(#6010c0,#b48cff);--fc-auto-soft:light-dark(#6010c014,#b48cff1a);
--fc-sans:"IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif;--fc-head:"Archivo","IBM Plex Sans",system-ui,sans-serif;--fc-mono:"IBM Plex Mono",ui-monospace,Menlo,monospace;
font-family:var(--fc-sans);color:var(--fc-ink);display:grid;gap:16px;min-width:0}
.fc-sec{margin-top:clamp(20px,3vw,40px)}
#fc-flows{gap:clamp(44px,5vw,72px)}
.fc *{box-sizing:border-box;min-width:0}
.fc h3{font:700 clamp(1.5rem,2.6vw,2rem)/1.08 var(--fc-head);margin:0;letter-spacing:-.01em;text-wrap:balance}
.fc p{margin:0}
.fc a{color:var(--fc-red-ink)}
.fc :focus-visible{outline:2px solid var(--fc-red);outline-offset:2px}
.fc-figs{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:1px;background:var(--fc-line);border:1px solid var(--fc-line);border-radius:14px;overflow:hidden}
.fc-figs div{background:var(--fc-panel);padding:10px 16px;display:grid;gap:2px}
.fc-figs b{font:700 clamp(1.6rem,3vw,2.2rem)/1 var(--fc-head);font-variant-numeric:tabular-nums}
.fc-figs span{font-size:.88rem;color:var(--fc-ink2)}
.fc-figs .bad{background:var(--fc-bad-soft)}.fc-figs .bad b{color:var(--fc-bad)}.fc-figs a{color:inherit;text-decoration:none;display:grid;gap:2px}.fc-figs .warn b{color:var(--fc-warn)}.fc-figs .ok b{color:var(--fc-ok)}.fc-figs .new b{color:var(--fc-red-ink)}
.fc-tools{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;position:sticky;top:0;z-index:5;padding:10px 0;background:var(--fc-page,var(--fc-ground));box-shadow:0 1px 0 var(--fc-line),0 10px 16px -14px #0008}
.fc-who{display:flex;flex-wrap:wrap;gap:6px}
.fc-who button{font:600 .9rem var(--fc-sans);min-height:40px;padding:0 14px;border-radius:999px;border:1px solid var(--fc-line2);background:var(--fc-raised);color:var(--fc-ink);cursor:pointer}
.fc-who button[aria-pressed=true]{background:var(--fc-ink);color:var(--fc-ground);border-color:var(--fc-ink)}
.fc-find{flex:1 1 14rem;max-width:22rem;font:16px var(--fc-sans);min-height:42px;padding:0 14px;border-radius:10px;border:1px solid var(--fc-line2);background:var(--fc-inset);color:var(--fc-ink)}
.fc-found{font-size:.9rem;color:var(--fc-ink3)}
.fc-key{display:flex;flex-wrap:wrap;gap:6px 16px;font-size:.88rem;color:var(--fc-ink2)}
.fc-key span{display:inline-flex;gap:6px;align-items:center}
.fc-dot{width:10px;height:10px;border-radius:50%;background:var(--st,var(--fc-line2));flex:none;display:inline-block}
[data-s=ok]{--st:var(--fc-line2)}[data-s=live]{--st:var(--fc-ok);--st-soft:var(--fc-ok-soft)}[data-s=test]{--st:var(--fc-auto);--st-soft:var(--fc-auto-soft)}
[data-s=off],[data-s=paused]{--st:var(--fc-ink3);--st-soft:var(--fc-inset)}[data-s=untried],[data-s=wip]{--st:var(--fc-warn);--st-soft:var(--fc-warn-soft)}
[data-s=weak]{--st:var(--fc-warn);--st-soft:var(--fc-warn-soft)}[data-s=done]{--st:var(--fc-ok);--st-soft:var(--fc-ok-soft)}[data-s=broken]{--st:var(--fc-bad);--st-soft:var(--fc-bad-soft)}
.fc-flow{display:grid;gap:14px;scroll-margin-top:72px;padding-top:clamp(20px,3vw,36px);border-top:1px solid var(--fc-line)}
.fc-flow>header{display:grid;gap:8px;max-width:72ch;grid-template-columns:1fr auto;align-items:start}.fc-flow>header>*:not(.fc-fullbtn){grid-column:1}.fc-fullbtn{grid-column:2;grid-row:1 / span 3;font:600 .9rem var(--fc-sans);min-height:40px;padding:0 14px;border-radius:999px;border:1px solid var(--fc-line2);background:var(--fc-raised);color:var(--fc-ink);cursor:pointer;display:inline-flex;align-items:center;gap:8px;white-space:nowrap}.fc-fullbtn:hover{border-color:var(--fc-ink2)}.fc-fullbtn svg{width:16px;height:16px}
.fc-flow.fc-full{position:fixed;inset:0;z-index:2147483000;margin:0;background:var(--fc-ground);overflow:auto;padding:18px clamp(16px,2.5vw,36px) 36px;border-top:0;align-content:start}.fc-flow.fc-full>header{max-width:none;position:sticky;top:-18px;z-index:2;background:var(--fc-ground);padding:14px 0 10px;margin-top:-18px}.fc-flow.fc-full>header p{max-width:90ch}.fc-flow.fc-full .fc-scroll{overflow:visible}html.fc-locked,html.fc-locked body{overflow:hidden}
@media (max-width:760px){.fc-fullbtn{display:none}}
.fc-flow>header p{color:var(--fc-ink2);line-height:1.5}
.fc-num{font:600 .85rem var(--fc-mono);color:var(--fc-red-ink)}
.fc-scroll{overflow-x:auto;border:1px solid var(--fc-line);border-radius:16px;background:var(--fc-panel);overscroll-behavior-x:contain}
.fc-swim{position:relative;display:grid;column-gap:44px;padding:0 24px 0 0}
.fc-swim svg{position:absolute;inset:0;pointer-events:none;z-index:1;overflow:visible}
.fc-sh{grid-row:1;font:600 .8rem var(--fc-sans);letter-spacing:.03em;text-transform:uppercase;color:var(--fc-ink2);padding:16px 0 10px;border-bottom:1px solid var(--fc-line);display:flex;gap:6px;align-items:baseline;white-space:nowrap}
.fc-sh b{font:600 .78rem var(--fc-mono);color:var(--fc-red-ink)}
.fc-band{grid-column:1/-1;z-index:0;border-bottom:1px solid var(--fc-line);margin-right:-24px}
.fc-band.alt,.fc-lane.alt{background:var(--fc-inset)}
.fc-lane{grid-column:1;position:sticky;left:0;z-index:3;padding:18px 10px 18px 14px;font:700 .9rem var(--fc-head);display:flex;flex-direction:column;gap:2px;background:var(--fc-panel);border-bottom:1px solid var(--fc-line)}
.fc-lane small{font:400 .76rem var(--fc-sans);color:var(--fc-ink3)}
.fc-cell{position:relative;z-index:2;display:flex;flex-direction:column;gap:22px;padding:22px 0;justify-content:center}
.fc-node{position:relative;background:var(--fc-raised);border:1px solid var(--fc-line2);border-radius:10px;padding:9px 11px;font-size:.86rem;line-height:1.32;display:grid;gap:5px;box-shadow:0 1px 0 var(--fc-line);transition:opacity .2s,transform .2s,box-shadow .2s}
.fc-node[data-lane=A]{background:linear-gradient(var(--fc-auto-soft),var(--fc-auto-soft)),var(--fc-raised);border-color:color-mix(in srgb,var(--fc-auto) 45%,var(--fc-line2))}
.fc-node[data-s]:not([data-s=ok]){border-color:var(--st);background:linear-gradient(var(--st-soft),var(--st-soft)),var(--fc-raised)}
.fc-node[data-s=off],.fc-node[data-s=paused]{border-style:dashed}
.fc-node[data-s=broken],.fc-step[data-s=broken]{border-width:2px}
.fc-tag{display:flex;gap:6px;align-items:center;flex-wrap:wrap;font:600 .72rem var(--fc-sans);color:var(--fc-ink2)}
.fc-tag i{font-style:normal;display:inline-flex;align-items:center;gap:5px}
.fc-new{color:var(--fc-red-ink);background:var(--fc-red-soft);border-radius:999px;padding:1px 7px}
.fc-ref{font:600 .74rem var(--fc-mono);text-decoration:none;border-radius:999px;padding:1px 6px;background:var(--st-soft,var(--fc-inset));color:var(--fc-ink)!important;border:1px solid var(--st,var(--fc-line2))}
.fc-d{color:var(--fc-ink3);font-size:.8rem}
.fc-e path{fill:none;stroke:var(--fc-line2);stroke-width:1.6;transition:stroke .2s,opacity .2s}
.fc-e[data-k=main] path,.fc-e[data-k=or] path{opacity:.75}
.fc-swim.lit .fc-e:not(.on) text{opacity:0}
.fc-e.on path{opacity:1}
.fc-e[data-k=or] path{stroke-dasharray:5 5}
.fc-e[data-k=auto] path{stroke:var(--fc-auto);stroke-dasharray:2 4;stroke-linecap:round}
.fc-e[data-k=back] path{stroke:var(--fc-red);stroke-dasharray:6 4}
.fc-e text{font:600 10.5px var(--fc-sans);fill:var(--fc-ink3);paint-order:stroke;stroke:var(--fc-panel);stroke-width:5px;stroke-linejoin:round}
.fc-swim.lit .fc-node:not(.on){opacity:.35}
.fc-swim.lit .fc-e:not(.on){opacity:.15}
.fc-e.on path{stroke:var(--fc-red);stroke-width:2.2}
.fc-node.on{box-shadow:0 0 0 2px var(--fc-red)}
.fc.who .fc-node.out,.fc.who .fc-step.out{opacity:.22}
.fc.find .fc-node:not(.hit),.fc.find .fc-step:not(.hit){opacity:.22}
.fc-node.hit,.fc-step.hit{box-shadow:0 0 0 2px var(--fc-red)}
.fc-list{display:none;list-style:none;margin:0;padding:0;gap:0}
.fc-st{display:grid;gap:8px;padding:14px 0;border-top:1px solid var(--fc-line)}
.fc-st h4{margin:0;font:700 .95rem var(--fc-head);display:flex;gap:8px;align-items:center}
.fc-st h4 .fc-num{width:24px;height:24px;border-radius:50%;display:inline-grid;place-items:center;background:var(--fc-red-soft);color:var(--fc-red-ink);font-size:.78rem}
.fc-st ol{list-style:none;margin:0 0 0 11px;padding:0 0 0 14px;border-left:2px solid var(--fc-line2);display:grid;gap:8px}
.fc-step{background:var(--fc-raised);border:1px solid var(--fc-line2);border-radius:10px;padding:9px 11px;display:grid;gap:4px;font-size:.95rem;line-height:1.35}
.fc-step[data-s]:not([data-s=ok]){border-color:var(--st);background:linear-gradient(var(--st-soft),var(--st-soft)),var(--fc-raised)}
.fc-step .fc-tag b{font:700 .72rem var(--fc-sans);color:var(--fc-ink)}
@media (max-width:760px){.fc-figs div:last-child:nth-child(odd){grid-column:1/-1}.fc-scroll{display:none}.fc-list{display:grid}.fc-tools{position:static}}
.fc-people{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,16rem),1fr));gap:12px}
.fc-card{background:var(--fc-panel);border:1px solid var(--fc-line);border-radius:14px;padding:16px;display:grid;gap:8px;align-content:start}
.fc-card h4{margin:0;font:700 1.05rem var(--fc-head);display:flex;gap:8px;align-items:center}
.fc-card p{color:var(--fc-ink3);font-size:.88rem}
.fc-card ul{margin:0;padding-left:18px;display:grid;gap:4px;font-size:.93rem;line-height:1.35}
.fc-card.out{opacity:.3}
.fc-av{width:30px;height:30px;border-radius:50%;display:inline-grid;place-items:center;font:700 .8rem var(--fc-head);background:var(--fc-ink);color:var(--fc-ground);flex:none}
.fc-av[data-p=A]{background:var(--fc-auto);color:#fff}.fc-av[data-p=C]{background:var(--fc-red);color:#fff}
.fc-sw{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,24rem),1fr));gap:0 28px;margin:0;padding:0;list-style:none}
.fc-sw li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid var(--fc-line);font-size:.95rem}
.fc-sw em{font-style:normal;font-size:.8rem;font-weight:600;color:var(--st);display:inline-flex;gap:6px;align-items:center;text-align:right}
.fc-fx{list-style:none;margin:0;padding:0;display:grid;gap:10px}
.fc-fx li{background:var(--fc-panel);border:1px solid var(--fc-line);border-radius:14px;padding:16px 18px;display:grid;grid-template-columns:3.2rem minmax(0,1fr);gap:4px 14px;scroll-margin-top:80px}
.fc-fx li:target{box-shadow:0 0 0 2px var(--fc-red)}
.fc-fx .no{grid-row:1/span 7;font:700 1.9rem/1 var(--fc-head);color:var(--st)}
.fc-fx h4{margin:0;font:700 1.12rem/1.2 var(--fc-head);text-wrap:balance}
.fc-fx .wh{font-size:.88rem;font-weight:600;color:var(--fc-ink2)}
.fc-fx p{line-height:1.5;max-width:75ch}
.fc-fx .go{background:var(--st-soft,var(--fc-inset));border-radius:8px;padding:8px 10px;font-size:.94rem}
.fc-fx code{grid-column:2;font:.78rem var(--fc-mono);color:var(--fc-ink3);overflow-wrap:anywhere}
.fc-sec{display:grid;gap:16px}
.fc-sec>header{display:grid;gap:8px;max-width:72ch}
.fc-sec>header p{color:var(--fc-ink2);line-height:1.5}
.fc-review .fc-figs{order:-10}.fc-review #fc-fixes-sec{order:-9;margin-top:0}.fc-review #fc-live{order:-8}.fc-review #fc-each{order:-7}.fc-review .fc-tools,.fc-review .fc-key{order:1}.fc-review #fc-flows{order:2}
@media (prefers-reduced-motion:reduce){.fc *{transition:none!important}}
`

// The script draws the charts from the data; it is the same on both pages.
const JS = `{
const D=window.__fcFlows;
const root=document.getElementById('fc');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const P=D.PEOPLE,S=D.STATES,FX=D.FINDINGS;
const tag=n=>{const b=[];if(n.n)b.push('<i class="fc-new">New</i>');if(n.s&&n.s!=='ok')b.push('<i title="'+esc(S[n.s])+'"><span class="fc-dot"></span>'+esc(D.SHORT[n.s])+'</i>');if(n.f){const x=FX.find(y=>y.n===n.f);b.push('<a class="fc-ref" data-s="'+x.s+'" href="#fc-fix-'+n.f+'">#'+n.f+'</a>')}return b.length?'<span class="fc-tag">'+b.join('')+'</span>':''};
const nodeHtml=(f,n)=>'<div class="fc-node" id="fc-'+f.id+'-'+n.id+'" data-id="'+n.id+'" data-lane="'+n.l+'" data-who="'+n.l+(n.w||'')+'"'+(n.s?' data-s="'+n.s+'"':'')+' tabindex="0">'+tag(n)+'<span>'+esc(n.t)+'</span>'+(n.d?'<span class="fc-d">'+esc(n.d)+'</span>':'')+'</div>';
const swim=f=>{const cols=f.stages.length;let h='<div class="fc-scroll" tabindex="0" aria-label="'+esc(f.title)+', as a chart"><div class="fc-swim" style="grid-template-columns:8.5rem repeat('+cols+',minmax(7.8rem,1fr));min-width:calc(8.5rem + '+cols+' * 7.8rem + '+(cols*44+24)+'px)">';
h+='<div class="fc-sh" style="grid-column:1"></div>'+f.stages.map((s,i)=>'<div class="fc-sh" style="grid-column:'+(i+2)+'"><b>'+(i+1)+'</b>'+esc(s)+'</div>').join('');
f.lanes.forEach((l,r)=>{const row=r+2;const alt=r%2?' alt':'',nm=(f.names&&f.names[l])||P[l].name;h+='<div class="fc-band'+alt+'" style="grid-row:'+row+'"></div><div class="fc-lane'+alt+'" style="grid-row:'+row+'">'+esc(nm)+'<small>'+esc((f.hows&&f.hows[l])||P[l].how)+'</small></div>';
for(let c=0;c<cols;c++){const ns=f.nodes.filter(n=>n.l===l&&n.c===c);if(ns.length)h+='<div class="fc-cell" style="grid-row:'+row+';grid-column:'+(c+2)+'">'+ns.map(n=>nodeHtml(f,n)).join('')+'</div>'}});
h+='<svg aria-hidden="true"></svg></div></div>';return h};
const list=f=>'<ol class="fc-list">'+f.stages.map((s,i)=>{const ns=f.nodes.filter(n=>n.c===i).sort((a,b)=>f.lanes.indexOf(a.l)-f.lanes.indexOf(b.l));return '<li class="fc-st"><h4><span class="fc-num">'+(i+1)+'</span>'+esc(s)+'</h4><ol>'+ns.map(n=>'<li class="fc-step" data-lane="'+n.l+'" data-who="'+n.l+(n.w||'')+'"'+(n.s?' data-s="'+n.s+'"':'')+'><span class="fc-tag"><b>'+esc((f.names&&f.names[n.l])||P[n.l].name)+'</b>'+tag(n).replace(/^<span class="fc-tag">|<\\/span>$/g,'')+'</span><span>'+esc(n.t)+'</span>'+(n.d?'<span class="fc-d">'+esc(n.d)+'</span>':'')+'</li>').join('')+'</ol></li>'}).join('')+'</ol>';
let html='';
D.FLOWS.forEach((f,i)=>{html+='<div class="fc-flow" id="fc-f-'+f.id+'"><header><span class="fc-num">Flow '+(i+1)+' of '+D.FLOWS.length+'</span><h3>'+esc(f.title)+'</h3><p>'+esc(f.lede)+'</p><button type="button" class="fc-fullbtn" data-full="'+f.id+'" aria-pressed="false"><svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4"/></svg><span>Full screen</span></button></header>'+swim(f)+list(f)+'</div>'});
document.getElementById('fc-flows').innerHTML=html;
document.getElementById('fc-people').innerHTML=Object.entries(D.ROUTES).map(([k,r])=>'<div class="fc-card" data-p="'+k+'"><h4><span class="fc-av" data-p="'+k+'">'+k+'</span>'+esc(P[k].long)+'</h4><p>'+esc(P[k].how)+'</p><ul>'+r.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></div>').join('');
document.getElementById('fc-switches').innerHTML=D.SWITCHES.map(([t,s])=>'<li data-s="'+s+'"><span>'+esc(t)+'</span><em><span class="fc-dot"></span>'+esc(S[s])+'</em></li>').join('');
document.getElementById('fc-fixes').innerHTML=FX.map(x=>'<li id="fc-fix-'+x.n+'" data-s="'+x.s+'"><span class="no">'+x.n+'</span><span class="fc-tag"><i><span class="fc-dot"></span>'+esc(S[x.s])+'</i></span><h4>'+esc(x.t)+'</h4><span class="wh">'+esc(x.where)+'</span><p>'+esc(x.why)+'</p><p class="go"><b>'+(x.s==='done'?'Done:':'First move:')+'</b> '+esc(x.fix)+'</p>'+(x.code?'<code>'+esc(x.code)+'</code>':'')+'</li>').join('');
document.getElementById('fc-key').innerHTML=Object.entries(S).map(([k,v])=>'<span data-s="'+k+'"><span class="fc-dot"></span>'+esc(v)+'</span>').join('')+'<span><span class="fc-dot" style="background:var(--fc-red)"></span>New since '+esc(D.META.since.split(' (')[0])+'</span>';
const NS='http://www.w3.org/2000/svg';
const draw=f=>{const art=document.getElementById('fc-f-'+f.id),sw=art.querySelector('.fc-swim'),svg=sw.querySelector('svg');if(!sw.offsetParent)return;
const W=sw.scrollWidth,H=sw.scrollHeight;svg.setAttribute('viewBox','0 0 '+W+' '+H);svg.setAttribute('width',W);svg.setAttribute('height',H);
const o=sw.getBoundingClientRect(),R={};f.nodes.forEach(n=>{const r=document.getElementById('fc-'+f.id+'-'+n.id).getBoundingClientRect();R[n.id]={l:r.left-o.left,r:r.right-o.left,t:r.top-o.top,b:r.bottom-o.top,cx:(r.left+r.right)/2-o.left,cy:(r.top+r.bottom)/2-o.top,c:n.c,lane:n.l}});
const K={main:'var(--fc-line2)',or:'var(--fc-line2)',auto:'var(--fc-auto)',back:'var(--fc-red)'};
let g='<defs>'+Object.entries(K).map(([k,c])=>'<marker id="fc-m-'+f.id+'-'+k+'" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1 L10 5 L0 9 z" style="fill:'+c+'"/></marker><marker id="fc-m-'+f.id+'-'+k+'-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1 L10 5 L0 9 z" style="fill:var(--fc-red)"/></marker>').join('')+'</defs>';
f.edges.forEach(([a,b,x])=>{const A=R[a],B=R[b];let k='main',lab='';if(x){if(x.startsWith('k:'))k=x.slice(2);else lab=x}
let d,mx,my;const p=(sx,sy,c1x,c1y,c2x,c2y,ex,ey)=>{d='M'+sx+' '+sy+' C'+c1x+' '+c1y+' '+c2x+' '+c2y+' '+ex+' '+ey;mx=(sx+3*c1x+3*c2x+ex)/8;my=(sy+3*c1y+3*c2y+ey)/8};
if(k==='back'||B.c<A.c){const y=Math.max(A.b,B.b)+34;p(A.cx,A.b,A.cx,y,B.cx,y,B.cx,B.b+2)}
else if(B.c===A.c&&f.nodes.some(n=>n.c===A.c&&n.id!==a&&n.id!==b&&R[n.id].cy>Math.min(A.cy,B.cy)&&R[n.id].cy<Math.max(A.cy,B.cy))){const x=Math.max(A.r,B.r)+26;p(A.r,A.cy,x,A.cy,x,B.cy,B.r+2,B.cy)}
else if(B.c===A.c){if(B.t>=A.b)p(A.cx,A.b,A.cx,A.b+14,B.cx,B.t-14,B.cx,B.t-2);else p(A.cx,A.t,A.cx,A.t-14,B.cx,B.b+14,B.cx,B.b+2)}
else if(B.c-A.c>1&&A.lane===B.lane&&Math.abs(A.cy-B.cy)<40){const y=Math.min(A.t,B.t)-20;p(A.cx,A.t,A.cx,y,B.cx,y,B.cx,B.t-2)}
else{const sx=A.r,ex=B.l-2,dx=Math.max(26,(ex-sx)*.5);p(sx,A.cy,sx+dx,A.cy,ex-dx,B.cy,ex,B.cy)}
g+='<g class="fc-e" data-k="'+k+'" data-a="'+a+'" data-b="'+b+'"><path d="'+d+'" marker-end="url(#fc-m-'+f.id+'-'+k+')"/>'+(lab?'<text x="'+mx+'" y="'+(my-5)+'" text-anchor="middle">'+esc(lab)+'</text>':'')+'</g>'});
svg.innerHTML=g};
const drawAll=()=>D.FLOWS.forEach(draw);
let fullOn=null;const setFull=id=>{if(fullOn){const o=document.getElementById('fc-f-'+fullOn);o.classList.remove('fc-full');const b=o.querySelector('.fc-fullbtn');b.setAttribute('aria-pressed','false');b.querySelector('span').textContent='Full screen'}
fullOn=id||null;document.documentElement.classList.toggle('fc-locked',!!fullOn);
if(fullOn){const o=document.getElementById('fc-f-'+fullOn);o.classList.add('fc-full');o.scrollTop=0;const b=o.querySelector('.fc-fullbtn');b.setAttribute('aria-pressed','true');b.querySelector('span').textContent='Close full screen';b.focus()}
requestAnimationFrame(drawAll);if(!fullOn&&id===null&&last){last.scrollIntoView({block:'start'});last.querySelector('.fc-fullbtn').focus()}};let last=null;
root.addEventListener('click',e=>{const b=e.target.closest('.fc-fullbtn');if(!b)return;const id=b.dataset.full;if(fullOn===id){last=document.getElementById('fc-f-'+id);setFull(null)}else setFull(id)});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&fullOn){last=document.getElementById('fc-f-'+fullOn);setFull(null)}});
const fromHash=()=>{const m=/^#fc-full-([a-z]+)$/.exec(location.hash);if(m&&document.getElementById('fc-f-'+m[1]))setFull(m[1])};window.addEventListener('hashchange',fromHash);fromHash();
const ro=new ResizeObserver(()=>requestAnimationFrame(drawAll));ro.observe(root);
document.fonts&&document.fonts.ready.then(drawAll);drawAll();
root.querySelectorAll('.fc-swim').forEach(sw=>{const lit=id=>{sw.classList.toggle('lit',!!id);sw.querySelectorAll('.fc-node').forEach(n=>n.classList.remove('on'));sw.querySelectorAll('.fc-e').forEach(e=>{const on=id&&(e.dataset.a===id||e.dataset.b===id);e.classList.toggle('on',!!on);const m=e.querySelector('path');const u=m.getAttribute('marker-end').replace(/-on\\)$/,')');m.setAttribute('marker-end',on?u.replace(/\\)$/,'-on)'):u);if(on){sw.querySelector('[data-id="'+e.dataset.a+'"]').classList.add('on');sw.querySelector('[data-id="'+e.dataset.b+'"]').classList.add('on')}});if(id)sw.querySelector('[data-id="'+id+'"]').classList.add('on')};
sw.addEventListener('pointerover',e=>{const n=e.target.closest('.fc-node');lit(n&&n.dataset.id)});sw.addEventListener('pointerleave',()=>lit(null));sw.addEventListener('focusin',e=>{const n=e.target.closest('.fc-node');lit(n&&n.dataset.id)});sw.addEventListener('focusout',()=>lit(null))});
const whoBar=document.getElementById('fc-whobar');whoBar.innerHTML='<button type="button" data-p="" aria-pressed="true">Everyone</button>'+Object.keys(P).map(k=>'<button type="button" data-p="'+k+'" aria-pressed="false">'+esc(P[k].name)+'</button>').join('');
const setWho=k=>{whoBar.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.p===k)));root.classList.toggle('who',!!k);root.querySelectorAll('.fc-node,.fc-step').forEach(n=>n.classList.toggle('out',!!k&&!n.dataset.who.includes(k)));root.querySelectorAll('.fc-card').forEach(c=>c.classList.toggle('out',!!k&&c.dataset.p!==k))};
whoBar.addEventListener('click',e=>{const b=e.target.closest('button');if(b)setWho(b.dataset.p)});
const find=document.getElementById('fc-find'),found=document.getElementById('fc-found');
find.addEventListener('input',()=>{const q=find.value.trim().toLowerCase();root.classList.toggle('find',!!q);let c=0;root.querySelectorAll('.fc-node,.fc-step').forEach(n=>{const h=!!q&&n.textContent.toLowerCase().includes(q);n.classList.toggle('hit',h);if(h&&n.classList.contains('fc-node'))c++});found.textContent=q?(c?c+' step'+(c===1?'':'s')+' found':'Nothing found'):''});
}`

function component({ headTag, page = '', review = false }) {
  return `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@600;700;800&family=IBM+Plex+Mono:wght@500;600&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap">
<style>${CSS}</style>
<div class="fc${review ? ' fc-review' : ''}" id="fc"${page ? ` style="--fc-page:${page}"` : ''}>
  <div class="fc-figs">
    <div><b>${FLOWS.length}</b><span>processes, end to end</span></div>
    <div><b>${steps}</b><span>steps, each by who does it</span></div>
    <div class="new"><b>${fresh}</b><span>new since 13 November</span></div>
    <div class="${count('broken') ? 'bad' : 'ok'}"><a href="#fc-fix-1"><b>${count('broken')}</b><span>${count('broken') ? 'broken: checking kit back in' : 'broken, since checking kit back in was fixed'}</span></a></div>
    <div class="warn"><b>${count('weak')}</b><span>need work</span></div>
    <div class="ok"><b>${count('done')}</b><span>fixed since the review</span></div>
  </div>
  <div class="fc-tools">
    <div class="fc-who" id="fc-whobar" role="group" aria-label="Show whose steps"></div>
    <input class="fc-find" id="fc-find" type="search" placeholder="Find a step: pick list, PO, invite…" aria-label="Find a step">
    <span class="fc-found" id="fc-found" aria-live="polite"></span>
  </div>
  <div class="fc-key" id="fc-key" aria-label="What the colours mean"></div>
  <div id="fc-flows" class="fc-sec"></div>
  <div class="fc-sec" id="fc-each">
    <header><${headTag}>Where each person starts, and what they reach</${headTag}><p>The same routes, read by person. A button a role can’t use isn’t offered; Next says whose the step is instead.</p></header>
    <div class="fc-people" id="fc-people"></div>
  </div>
  <div class="fc-sec" id="fc-live">
    <header><${headTag}>What reaches people in live today</${headTag}><p>Read from the live database, read-only, on ${META.liveRead}. Most of what reaches someone outside is now on.</p></header>
    <ul class="fc-sw" id="fc-switches"></ul>
  </div>
  <div class="fc-sec" id="fc-fixes-sec">
    <header><${headTag}>Broken and weak flows, most important first</${headTag}><p>${count('broken')} broken, ${count('weak')} that need work, three that wait on something else, and ${count('done')} fixed or settled since the review, each saying what was done. Next are 1 and 2, the next steps of Track down missing kit.</p></header>
    <ol class="fc-fx" id="fc-fixes"></ol>
  </div>
</div>
<script>window.__fcFlows=${json};</script>
<script>${JS}</script>`
}

// ---------------------------------------------------------------- the page on its own

const pageOf = ({ title, h1, lede, review = false }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${title}</title>
<meta name="claude:search" content="Swimlane flow charts of every process in a rental and crew booking app, by who does each step: quoting, booking crew, kit and sub-hire, stock and labels, a shared to-do list and joining the crew. On a desk each process is a chart of boxes and arrows; on a phone the same steps run stage by stage. Filter by person, find a step, and read the ranked list of broken and weak flows.">
<style>
:root{color-scheme:light dark}:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html{scroll-padding-top:72px}
body{margin:0;background:light-dark(#ececef,#141415);color:light-dark(#1c1c1e,#e4e4ea);font:16px/1.55 "IBM Plex Sans",system-ui,sans-serif;overflow-x:clip}
.band{padding-block:clamp(22px,3vw,40px);padding-left:max(3vw,16px,env(safe-area-inset-left,0px));padding-right:max(3vw,16px,env(safe-area-inset-right,0px))}
.top{background:#141415;color:#f2f2f5;border-bottom:6px solid #ee3744;color-scheme:dark}
.top .in,.body .in{max-width:1480px;margin:0 auto}
.top .in{display:grid;gap:18px}
.mark{display:flex;gap:12px;align-items:center;font:600 .95rem "IBM Plex Sans",sans-serif;color:#adadb7}
.mark i{width:34px;height:34px;border-radius:8px;background:#ee3744;display:grid;place-items:center;font:800 1rem Archivo,sans-serif;color:#fff;font-style:normal}
h1{font:800 clamp(2rem,5vw,3.3rem)/1.04 Archivo,"IBM Plex Sans",sans-serif;margin:0;letter-spacing:-.02em;max-width:22ch;text-wrap:balance}
.lede{max-width:68ch;color:#c9c9d1;font-size:1.06rem;margin:0}
.lede b{color:#fff}
.nav{display:flex;flex-wrap:wrap;gap:8px 18px}
.nav a{color:#ff8a93;font-weight:600;text-decoration:none;border-bottom:1px solid currentColor}
.foot{color:light-dark(#5c5c66,#8c8c96);font-size:.88rem;max-width:1480px;margin:0 auto}
</style>
</head>
<body>
<header class="band top"><div class="in">
  <div class="mark"><i>S</i>Session Hire · app ${META.version} · ${META.date}</div>
  <h1>${h1}</h1>
  <p class="lede">${lede}</p>
  <nav class="nav" aria-label="Flows">${FLOWS.map((f) => `<a href="#fc-f-${f.id}">${f.title}</a>`).join('')}<a href="#fc-each">Each person</a><a href="#fc-live">On in live</a><a href="#fc-fixes-sec">What to fix</a></nav>
</div></header>
<main class="band body"><div class="in">
${component({ headTag: 'h3', review })}
</div></main>
<footer class="band"><p class="foot">Drawn from the app’s code on main at ${META.version} and what live held on ${META.liveRead}, read-only; nothing was sent, offered or written anywhere real. Built by scripts/build-flows.mjs from docs/flows/data.mjs.</p></footer>
</body>
</html>
`
writeFileSync(join(root, 'docs/flows/index.html'), pageOf({
  title: 'Session Hire flow charts',
  h1: 'Every route through Session Hire, as it stands today',
  lede: `Seven processes, from the first email to the job’s last box, drawn by who does each step. <b>Nothing is broken</b> since Coming back started checking the job’s whole kit; finishing that check is the first thing that needs work, and ${count('done')} of the weak spots the review found are fixed. Hover a box to light its arrows; filter by person or find a step.`,
}))
writeFileSync(join(root, 'docs/flows/review.html'), pageOf({
  title: 'Session Hire flows review',
  h1: 'Where the routes through Session Hire break, and what to do first',
  lede: `No broken routes and ${count('weak')} that need work, found by walking every process at app ${META.version} against what live holds today. <b>Start with finishing the check back</b>, the next step of the missing kit plan. ${count('done')} found here are fixed since, each marked with what was done. The charts the findings sit on follow below.`,
  review: true,
}))

// ---------------------------------------------------------------- the Blueprint's section

const section = `<!--FLOWS:START (built by scripts/build-flows.mjs from docs/flows/data.mjs; edit the data, not this) -->
    <section id="flows">
      <div class="eyebrow"><b>03</b>Flow charts</div>
      <h2>Every route through Session Hire, as it stands today</h2>
      <p class="small" style="max-width:70ch">Seven processes at app ${META.version} (${META.date}), drawn by who does each step: boxes and arrows on a desk, stage by stage on a phone. Press <b>Full screen</b> on any chart to give it the whole window (Esc to come back), or open them on <a href="https://claude.ai/artifact/2CSpTvVPUK8XCPCRax1pya" target="_blank" rel="noopener">their own page</a>. The map of 13 November and its review of 24 November are under Full documents, kept as the record.</p>
${component({ headTag: 'h3', page: 'var(--bg)' })}
    </section>
<!--FLOWS:END-->`
const tplPath = join(root, 'docs/hub/template.html')
const tpl = readFileSync(tplPath, 'utf8')
const m = tpl.match(/<!--FLOWS:START[\s\S]*?<!--FLOWS:END-->/)
if (!m) throw new Error('docs/hub/template.html is missing the FLOWS markers')
writeFileSync(tplPath, tpl.replace(m[0], () => section))

// ---------------------------------------------------------------- the same in words

const md = [
  `# User flows, ${META.date}: every process by who does it`,
  '',
  `Every common route through Session Hire at app ${META.version}, drawn as swimlane charts in the Blueprint's Flow charts section and on its own page (built from \`docs/flows/data.mjs\` by \`scripts/build-flows.mjs\`). It replaces the map of ${META.since}, all of whose gaps were fixed. What is on in live was read from the live database, read-only, on ${META.liveRead}.`,
  '',
  `Who: ${Object.entries(PEOPLE).map(([k, p]) => `**${k}** ${p.long}`).join(', ')}. A step marked *new* came in since the last map.`,
  '',
  ...FLOWS.flatMap((f, i) => [
    `## ${i + 1}. ${f.title}`,
    '',
    f.lede,
    '',
    ...f.stages.flatMap((s, c) => {
      const ns = f.nodes.filter((n) => n.c === c)
      return [`**${c + 1}. ${s}**`, '', ...ns.map((n) => `- ${PEOPLE[n.l].name}: ${n.t}${n.d ? ` (${n.d})` : ''}${n.s && n.s !== 'ok' ? ` — *${STATES[n.s]}*` : ''}${n.n ? ' — *new*' : ''}${n.f ? ` — see ${n.f}` : ''}`), '']
    }),
  ]),
  '## What reaches people in live',
  '',
  ...SWITCHES.map(([t, s]) => `- ${t}: ${STATES[s]}`),
  '',
  '## Broken and weak flows, most important first',
  '',
  'Nothing here has been changed.',
  '',
  ...FINDINGS.flatMap((x) => [`### ${x.n}. ${x.t} (${STATES[x.s]})`, '', `*${x.where}.* ${x.why}`, '', `${x.s === 'done' ? 'Done' : 'First move'}: ${x.fix}${x.code ? ` (\`${x.code}\`)` : ''}`, '']),
].join('\n')
writeFileSync(join(root, 'docs/user-flows-2026-12-14.md'), md)

console.log(`Drew ${FLOWS.length} flows, ${steps} steps (${fresh} new), ${FINDINGS.length} findings.`)
