// Season Wrapped: one manager's season as a full-screen story, Spotify Wrapped style. Opened from the Standings tab
// (any team name), from a team card, or from a link ending #wrapped=<name>. The numbers come from
// AlmanacCore.seasonWrapped (lib/almanac-core.js); this file only fetches what that needs and draws the slides.
// It runs inside index.html and reads its globals at call time: CUR, PLAYERS, Core, j, API, esc, n1, pname, ppos,
// ordinal, openCard, leagueQuery, playersP, txsP, draftP and the league settings (SHOTGUN_*, PARLAY_LEAGUES).
const Wrapped=(()=>{
// ---- moving backgrounds: every slide gets its own animated scene on a canvas behind the words. Shapes, speeds and
// positions are seeded by the manager and the slide, so no two people's Wrappeds look quite the same. ----
const TAU=Math.PI*2;
// slide → [scene, background top, background bottom, shape color, second shape color]
const LOOK={
  cover:["type","#1e0b4b","#5b1bd6","#ff4fd8","#ffd23f"],    intro:["sunburst","#ff5a1f","#ff9a1f","#ffe14d","#b3261e"],
  points:["bars","#064e3b","#0f9d6b","#a7f432","#04332a"],
  top:["orbit","#b0124a","#f0386b","#ffb3c8","#5c0626"],      mvp:["rings","#2a0f5c","#6a2bd9","#f3c55a","#ff6f91"],
  highs:["waves","#d61f45","#ff6b6b","#ffd166","#5e0b1d"],    close:["zigzag","#0d2b2b","#1f6f6f","#ff5d73","#9ae6e6"],
  luck:["dots","#3b0a8c","#7b2ff7","#36f1cd","#1b0547"],      race:["grid","#e65100","#ffa000","#fff176","#7a2900"],
  bench:["spiral","#12343b","#2d7a6e","#c7f464","#0b1f24"],   wire:["confetti","#1f1f24","#43434d","#ff3cac","#2bd2ff"],
  gotaway:["bubbles","#4a0d67","#a4508b","#ffc6ff","#2b0838"],trades:["blobs","#c2185b","#ff7043","#ffe082","#6a0034"],
  draft:["stripes","#004d40","#00897b","#ffeb3b","#00251e"],
  prev:["tunnel","#311b92","#00b8d4","#f8bbd0","#1a0e52"],    persona:["sunburst","#e91e63","#9c27b0","#ffd740","#4a0a3a"],
  twin:["twin","#00695c","#26a69a","#ff80ab","#003d33"],      movie:["spotlight","#0b0b0f","#2a2a36","#ffe082","#ff5252"],
  receipt:["type","#1b5e20","#43a047","#c5e1a5","#0b3d0e"],   summary:["blobs","#120a2e","#5b1bd6","#ff4fd8","#36f1cd"],
  heat:["waves","#023e8a","#0077b6","#90e0ef","#03045e"],
  shotgun:["bubbles","#92400e","#f59e0b","#fff7d6","#78350f"],torched:["rings","#7f1d1d","#dc2626","#fb923c","#450a0a"],
  quit:["stripes","#334155","#64748b","#fde68a","#0f172a"],   regret:["zigzag","#0f766e","#14b8a6","#fef08a","#042f2e"],
  verdict:["type","#111827","#3b0764","#f59e0b","#ef4444"],   compare:["stripes","#1e1b4b","#be185d","#22d3ee","#fbbf24"],
};
// Each scene: init(R) picks its seeded layout once; draw(c,w,h,t,P,S) paints one frame at t seconds in palette P.
const SCENES={
  blobs:{init:R=>({b:[0,1,2,3].map(i=>({x:R(),y:R(),r:.2+.2*R(),sp:.25+.3*R(),ph:R()*TAU,k:i%2}))}),
    draw(c,w,h,t,P,S){const m=Math.min(w,h);S.b.forEach(b=>{const cx=w*(b.x+.18*Math.sin(t*b.sp+b.ph)),cy=h*(b.y+.14*Math.cos(t*b.sp*1.3+b.ph)),r0=m*b.r;
      c.beginPath();for(let a=0;a<=72;a++){const th=a/72*TAU,rr=r0*(1+.13*Math.sin(3*th+t*b.sp*2+b.ph)+.07*Math.sin(5*th-t*1.1+b.ph)),x=cx+rr*Math.cos(th),y=cy+rr*Math.sin(th);a?c.lineTo(x,y):c.moveTo(x,y);}
      c.fillStyle=b.k?P.c2:P.c1;c.globalAlpha=.75;c.fill();});}},
  // ripples from a corner; with data (one flag per week) the rings for big weeks ride out thick and bright
  rings:{init:R=>({x:R()<.5?-.1:1.1,y:.15+.7*R(),sp:18+18*R()}),
    draw(c,w,h,t,P,S){const cx=w*S.x,cy=h*S.y,gap=Math.min(w,h)*.09,max=Math.hypot(w,h)*1.3,run=t*S.sp,D=P.data;
      for(let k=Math.floor(run/gap);k*gap>run-max;k--){const r=run-k*gap;if(r<=0)continue;
        const big=D&&D.length&&D[((k%D.length)+D.length)%D.length];
        c.beginPath();c.arc(cx,cy,r,0,TAU);c.lineWidth=gap*(big?.7:.42);c.strokeStyle=big?P.c1:(k%2?P.c2:P.c1);c.globalAlpha=D?(big?.9:.28):.5;c.stroke();}}},
  stripes:{init:R=>({a:(R()<.5?-1:1)*(.35+.5*R()),sp:24+24*R()}),
    draw(c,w,h,t,P,S){const d=Math.hypot(w,h),s=Math.min(w,h)*.11;c.translate(w/2,h/2);c.rotate(S.a);
      for(let x=-d-s*4+((t*S.sp)%(s*4)),i=0;x<d;x+=s*2,i++){c.fillStyle=i%2?P.c2:P.c1;c.globalAlpha=.45;c.fillRect(x,-d,s,2*d);}}},
  waves:{init:R=>({sp:.6+.6*R(),f:1.2+1.4*R(),ph:R()*TAU}),
    draw(c,w,h,t,P,S){for(let i=0;i<5;i++){const base=h*(.3+i*.15);c.beginPath();c.moveTo(0,h);
      for(let x=0;x<=w+8;x+=8)c.lineTo(x,base+Math.sin(x/w*S.f*TAU+t*S.sp*(1+i*.15)+S.ph+i)*h*.035);
      c.lineTo(w,h);c.closePath();c.fillStyle=i%2?P.c2:P.c1;c.globalAlpha=.28+i*.06;c.fill();}}},
  dots:{init:R=>({sp:1.4+R(),k:.03+.02*R(),ox:R(),oy:R()}),
    draw(c,w,h,t,P,S){const g=24,cx=w*(S.ox+.3*Math.sin(t*.3)),cy=h*(S.oy+.3*Math.cos(t*.23));c.fillStyle=P.c1;c.globalAlpha=.42;
      for(let y=g/2;y<h;y+=g)for(let x=g/2;x<w;x+=g){const r=g*.42*(.5+.5*Math.sin(Math.hypot(x-cx,y-cy)*S.k-t*S.sp));if(r>.6){c.beginPath();c.arc(x,y,r,0,TAU);c.fill();}}}},
  orbit:{init:R=>({cx:.25+.5*R(),cy:.25+.5*R(),m:[0,1,2,3,4].map(i=>({r:.16+i*.12,s:(R()<.5?-1:1)*(.15+.35*R()),sz:.03+.05*R(),ph:R()*TAU,k:i%2}))}),
    draw(c,w,h,t,P,S){const m=Math.min(w,h)*1.1,cx=w*S.cx,cy=h*S.cy;c.lineWidth=2;
      S.m.forEach(o=>{c.globalAlpha=.3;c.strokeStyle=P.c1;c.beginPath();c.arc(cx,cy,o.r*m,0,TAU);c.stroke();
        const a=o.ph+t*o.s;c.globalAlpha=.85;c.fillStyle=o.k?P.c2:P.c1;c.beginPath();c.arc(cx+Math.cos(a)*o.r*m,cy+Math.sin(a)*o.r*m,o.sz*m,0,TAU);c.fill();});}},
  sunburst:{init:R=>({x:.2+.6*R(),y:R()<.5?.08:.92,n:14+Math.floor(R()*10),sp:(R()<.5?-1:1)*(.08+.12*R())}),
    draw(c,w,h,t,P,S){const cx=w*S.x,cy=h*S.y,L=Math.hypot(w,h)*1.3,st=TAU/S.n;
      for(let i=0;i<S.n;i++){const a=i*st+t*S.sp;c.beginPath();c.moveTo(cx,cy);c.arc(cx,cy,L,a,a+st/2);c.closePath();c.fillStyle=i%2?P.c2:P.c1;c.globalAlpha=.35;c.fill();}
      c.globalAlpha=.9;c.fillStyle=P.c1;c.beginPath();c.arc(cx,cy,Math.min(w,h)*(.12+.02*Math.sin(t*2)),0,TAU);c.fill();}},
  // an equalizer; with data ({v,win} per week) each bar is one of your weeks, bouncing around its real score
  bars:{init:R=>({ph:[...Array(20)].map(()=>R()*TAU),sp:[...Array(20)].map(()=>1.2+2*R())}),
    draw(c,w,h,t,P,S){const D=P.data,n=D?D.length:16,bw=w/n;for(let i=0;i<n;i++){const wob=.5+.5*Math.sin(t*S.sp[i%20]+S.ph[i%20]);
      const v=D?Math.max(.04,D[i].v*.72+.05*wob):.2+.45*wob*(.6+.4*Math.sin(t*.7+i*.5));
      c.fillStyle=D?(D[i].win?P.c1:P.c2):(i%2?P.c2:P.c1);c.globalAlpha=D?.62:.5;c.fillRect(i*bw+bw*.12,h*(1-v),bw*.76,h*v);c.globalAlpha=.18;c.fillRect(i*bw+bw*.12,0,bw*.76,h*v*.35);}}},
  zigzag:{init:R=>({sp:30+40*R(),amp:.03+.02*R()}),
    draw(c,w,h,t,P,S){const s=w/6,A=h*S.amp;c.lineWidth=h*.028;c.lineJoin="miter";
      for(let row=0,y=h*.06;y<h*1.06;y+=h*.13,row++){const off=(((t*S.sp*(row%2?1:-1))%(s*2))+s*2)%(s*2);c.beginPath();
        for(let x=-s*2+off,k=0;x<w+s*2;x+=s,k++){const yy=y+(k%2?A:-A);k?c.lineTo(x,yy):c.moveTo(x,yy);}
        c.strokeStyle=row%2?P.c2:P.c1;c.globalAlpha=.45;c.stroke();}}},
  grid:{init:R=>({sp:1+R(),tilt:(R()-.5)*.6}),
    draw(c,w,h,t,P,S){const s=w/6;c.translate(w/2,h/2);c.rotate(S.tilt);c.translate(-w/2,-h/2);
      for(let y=-s*2;y<h+s*2;y+=s)for(let x=-s*2;x<w+s*2;x+=s){const k=Math.sin(t*S.sp+(x+y)*.012),z=s*(.3+.25*k);
        c.save();c.translate(x+s/2,y+s/2);c.rotate(t*.5+(x-y)*.004);c.fillStyle=k>0?P.c1:P.c2;c.globalAlpha=.42;c.fillRect(-z/2,-z/2,z,z);c.restore();}}},
  spiral:{init:R=>({x:.3+.4*R(),y:.3+.4*R(),sp:(R()<.5?-1:1)*(.3+.3*R())}),
    draw(c,w,h,t,P,S){const cx=w*S.x,cy=h*S.y,m=Math.hypot(w,h)*.7,n=140;
      for(let i=0;i<n;i++){const f=i/n,a=f*TAU*5+t*S.sp,r=f*m;c.fillStyle=i%2?P.c2:P.c1;c.globalAlpha=.6;c.beginPath();c.arc(cx+Math.cos(a)*r,cy+Math.sin(a)*r,2+f*14,0,TAU);c.fill();}}},
  confetti:{init:R=>({p:[...Array(46)].map(()=>({x:R(),y:R(),s:6+10*R(),v:.05+.08*R(),r:R()*TAU,vr:(R()-.5)*4,k:R()<.5,sh:R()<.6}))}),
    draw(c,w,h,t,P,S){S.p.forEach(q=>{const y=((q.y+t*q.v)%1.1-.05)*h,x=(q.x+.03*Math.sin(t+q.r))*w;c.save();c.translate(x,y);c.rotate(q.r+t*q.vr);
      c.fillStyle=q.k?P.c1:P.c2;c.globalAlpha=.85;if(q.sh)c.fillRect(-q.s/2,-q.s/4,q.s,q.s/2);else{c.beginPath();c.arc(0,0,q.s/2.5,0,TAU);c.fill();}c.restore();});}},
  bubbles:{init:R=>({p:[...Array(18)].map(()=>({x:R(),y:R(),r:.02+.07*R(),v:.03+.05*R(),ph:R()*TAU,k:R()<.5}))}),
    draw(c,w,h,t,P,S){const m=Math.min(w,h);c.lineWidth=3;S.p.forEach(q=>{const y=(1.1-((q.y+t*q.v)%1.2))*h,x=(q.x+.04*Math.sin(t*.8+q.ph))*w,col=q.k?P.c1:P.c2;
      c.beginPath();c.arc(x,y,q.r*m,0,TAU);c.globalAlpha=.5;c.strokeStyle=col;c.stroke();c.globalAlpha=.2;c.fillStyle=col;c.fill();});}},
  tunnel:{init:R=>({x:.35+.3*R(),y:.35+.3*R(),sp:.12+.1*R()}),
    draw(c,w,h,t,P,S){const cx=w*S.x,cy=h*S.y,n=14,L=Math.hypot(w,h)*1.1;c.lineWidth=6;
      for(let i=0;i<n;i++){const f=(i/n+t*S.sp)%1,z=Math.pow(f,2.2)*L;c.save();c.translate(cx,cy);c.rotate(f*1.2+t*.1);
        c.strokeStyle=i%2?P.c2:P.c1;c.globalAlpha=.2+.5*f;c.strokeRect(-z/2,-z/2,z,z);c.restore();}}},
  twin:{init:R=>({sp:.45+.3*R(),r:.15+.04*R(),y:R()<.5?.2:.8}),
    draw(c,w,h,t,P,S){const m=Math.min(w,h),cx=w*.5,cy=h*S.y,d=m*.24;c.globalAlpha=.25;c.strokeStyle=P.c1;c.lineWidth=2;c.beginPath();c.ellipse(cx,cy,d,d*.55,0,0,TAU);c.stroke();
      // with data ({a,b}: the two managers' points per week) each orb is sized by its manager
      const sz=P.data?[P.data.a,P.data.b].map(v=>v/Math.max(P.data.a,P.data.b)):[1,1];
      [0,1].forEach(k=>{const a=t*S.sp+k*Math.PI;c.globalAlpha=.75;c.fillStyle=k?P.c2:P.c1;c.beginPath();c.arc(cx+Math.cos(a)*d,cy+Math.sin(a)*d*.55,m*S.r*sz[k]*(1+.06*Math.sin(t*2+k)),0,TAU);c.fill();});}},
  spotlight:{init:R=>({sp:.45+.35*R()}),
    draw(c,w,h,t,P,S){const L=Math.hypot(w,h)*1.2;[[-.05,1.05,1],[1.05,1.05,-1]].forEach(([x,y,dir],k)=>{const a=-Math.PI/2+dir*(.35+.3*Math.sin(t*S.sp+k*2)),X=x*w,Y=y*h;
        const g=c.createRadialGradient(X,Y,0,X,Y,L);g.addColorStop(0,k?P.c2:P.c1);g.addColorStop(1,"rgba(0,0,0,0)");
        c.fillStyle=g;c.globalAlpha=.55;c.beginPath();c.moveTo(X,Y);c.arc(X,Y,L,a-.16,a+.16);c.closePath();c.fill();});
      for(let i=0;i<14;i++){c.globalAlpha=Math.sin(t*4-i*.9)>0?.9:.3;c.fillStyle=P.c1;c.beginPath();c.arc((i+.5)*w/14,h*.965,3.5,0,TAU);c.fill();}}},
  type:{init:R=>({sp:26+22*R(),ph:R()*1000}),
    draw(c,w,h,t,P,S){const fs=h/7.5;c.font=`800 ${fs}px "Avenir Next Condensed","Roboto Condensed","Arial Narrow",sans-serif`;c.textBaseline="middle";
      const word=(P.txt||"WRAPPED")+"  ·  ",ww=c.measureText(word).width||1;c.lineWidth=2;
      for(let row=0;row*fs*.95<h+fs;row++){const y=row*fs*.95,dir=row%2?1:-1,off=(((S.ph+t*S.sp*dir)%ww)+ww)%ww;
        for(let x=-off-ww;x<w+ww;x+=ww){if(row%3===1){c.globalAlpha=.15;c.fillStyle=P.c1;c.fillText(word,x,y);}else{c.globalAlpha=.28;c.strokeStyle=row%3?P.c2:P.c1;c.strokeText(word,x,y);}}}}},
};
const BG={cv:null,c:null,snap:null,raf:0,scene:null,fade:0,dpr:1,w:0,h:0,still:false,grain:null};
function bgMount(stage){BG.cv=document.createElement("canvas");BG.cv.className="wr-bg";BG.cv.setAttribute("aria-hidden","true");stage.prepend(BG.cv);
  BG.c=BG.cv.getContext("2d");BG.snap=document.createElement("canvas");
  if(window.ResizeObserver)new ResizeObserver(bgSize).observe(stage);else addEventListener("resize",bgSize);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&dlg&&dlg.open&&!BG.still&&!BG.raf)BG.raf=requestAnimationFrame(bgLoop);});}
function bgSize(){const r=BG.cv.getBoundingClientRect();if(!r.width)return;BG.dpr=Math.min(2,devicePixelRatio||1);BG.w=r.width;BG.h=r.height;
  BG.cv.width=Math.round(r.width*BG.dpr);BG.cv.height=Math.round(r.height*BG.dpr);bgDraw(performance.now());}
function bgSet(key,seed,txt,data){
  const L=LOOK[key]||LOOK.summary,S=SCENES[L[0]],R=Core.rng(seed+"|"+key);
  if(!BG.w)bgSize();
  // freeze what's on screen and fade it out over the new scene
  if(BG.scene&&BG.cv.width){BG.snap.width=BG.cv.width;BG.snap.height=BG.cv.height;BG.snap.getContext("2d").drawImage(BG.cv,0,0);BG.fade=performance.now();}
  // a seeded swap of the two shape colors, and a seeded start time, so the same slide differs from manager to manager
  const swap=R()<.5;
  // stat-driven scenes keep their colors fixed so they read the same for everyone (bright = a win or a big week)
  BG.scene={S,st:S.init(R),P:{a:L[1],b:L[2],c1:swap&&!data?L[4]:L[3],c2:swap&&!data?L[3]:L[4],txt,data},t0:performance.now()-R()*20000};
  BG.still=matchMedia("(prefers-reduced-motion: reduce)").matches;
  if(BG.still){BG.fade=0;bgDraw(performance.now());}else if(!BG.raf)BG.raf=requestAnimationFrame(bgLoop);
}
function grainOn(c,w,h){
  if(!BG.grain){const g=document.createElement("canvas");g.width=g.height=128;const x=g.getContext("2d"),d=x.createImageData(128,128);
    for(let i=0;i<d.data.length;i+=4){const v=Math.random()*255;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=46;}x.putImageData(d,0,0);BG.grain=c.createPattern(g,"repeat");}
  c.globalCompositeOperation="overlay";c.globalAlpha=.55;c.fillStyle=BG.grain;c.fillRect(0,0,w,h);c.globalCompositeOperation="source-over";}
function bgDraw(now){const {c,w,h,dpr,scene}=BG;if(!scene||!w)return;const t=(now-scene.t0)/1000,P=scene.P;
  c.setTransform(dpr,0,0,dpr,0,0);c.globalAlpha=1;c.globalCompositeOperation="source-over";
  const g=c.createLinearGradient(0,0,w*.45,h);g.addColorStop(0,P.a);g.addColorStop(1,P.b);c.fillStyle=g;c.fillRect(0,0,w,h);
  c.save();scene.S.draw(c,w,h,t,P,scene.st);c.restore();
  grainOn(c,w,h);
  if(BG.fade){const k=(now-BG.fade)/480;if(k>=1)BG.fade=0;else{c.setTransform(1,0,0,1,0,0);c.globalAlpha=(1-k)*(1-k);c.drawImage(BG.snap,0,0);c.globalAlpha=1;}}
}
function bgLoop(now){BG.raf=0;if(!dlg||!dlg.open||document.hidden)return;bgDraw(now);if(!BG.still)BG.raf=requestAnimationFrame(bgLoop);}

const PERSONA={
  juggernaut:{e:"🚂",t:"The Juggernaut",d:o=>`${o.pfRank===1?"Most points in the league.":`${ordinal(o.pfRank)} in the league in points.`} ${n1(o.pfg)} a week. You didn't need luck, you needed a bigger trophy shelf.`},
  tinkerer:{e:"🔧",t:"The Tinkerer",d:o=>`${o.adds} pickups and ${o.trades} trade${o.trades===1?"":"s"}, ${ordinal(o.movesRank)} most in the league. The waiver wire has you saved as a favorite contact.`},
  couch:{e:"🛋️",t:"Set It & Forget It",d:o=>`${o.moves} move${o.moves===1?"":"s"} all season. You drafted, you logged off, you trusted the process.`},
  dealer:{e:"🤝",t:"The Wheeler-Dealer",d:o=>`${o.trades} trades. Nobody's roster was safe when your name popped up in their DMs.`},
  whisperer:{e:"🔮",t:"The Lineup Whisperer",d:o=>`You started ${pc(o.eff)}% of your best possible lineup, ${ordinal(o.effRank)} in the league. Start/sit savant.`},
  benchwarmer:{e:"🪑",t:"Bench Royalty",d:o=>`${Math.round(o.left)} points left on the bench, ${ordinal(o.effRank)} of ${o.n} in lineup efficiency. Your bench had a better season than some teams.`},
  horseshoe:{e:"🍀",t:"Horseshoe Merchant",d:o=>`${sg(o.luck)} wins more than your scores earned. The schedule mailed you a gift basket every week.`},
  snakebit:{e:"🐍",t:"Snakebitten",d:o=>`${sg(o.luck)} wins against what your scores earned, with ${Math.round(o.pa)} points against. Somebody check this team for a curse.`},
  rollercoaster:{e:"🎢",t:"Boom or Bust",d:o=>`Your weekly scores swung ±${n1(o.sd)}, ${ordinal(o.sdRank)} wildest in the league. Every Sunday was a parade or a funeral.`},
  metronome:{e:"📏",t:"Mr. Reliable",d:o=>`Your weekly scores only swung ±${n1(o.sd)}, one of the steadiest in the league. Boring? Maybe. Dependable? Absolutely.`},
  spender:{e:"💸",t:"The Big Spender",d:o=>`$${o.faab} of FAAB, ${ordinal(o.faabRank)} most in the league. Money can't buy happiness, but it can buy a backup tight end.`},
};
const pc=x=>Math.round(x*1000)/10;
const sg=v=>(v>0?"+":v<0?"−":"")+n1(Math.abs(v));
const P=p=>esc(pname(p));
const POS=p=>ppos(p)||"";
const A=(html,d,cls="")=>`<div class="a ${cls}" style="--d:${d}">${html}</div>`;
// long text (a player's name) wraps in a smaller size; numbers stay on one line
const tile=(k,v,s,d)=>`<div class="wr-tile a" style="--d:${d}"><div class="k">${k}</div><div class="v${String(v).replace(/<[^>]+>|&[a-z]+;/g,"").length>9?" w":""}">${v}</div>${s?`<div class="s">${s}</div>`:""}</div>`;
const count=(v,dec)=>`<span data-count="${v}" data-dec="${dec||0}">${dec?n1(v):Math.round(v)}</span>`;
function howLabel(h,auction){if(!h)return "";
  if(h.how==="keeper")return "Keeper";
  if(h.how==="draft")return auction&&h.amt!=null?`Drafted · $${h.amt}`:`Drafted · Rd ${h.rd}`;
  if(h.how==="waiver")return `Waivers · Wk ${h.w}${h.bid?` · $${h.bid}`:""}`;
  if(h.how==="fa")return `Free agent · Wk ${h.w}`;
  return `Trade · Wk ${h.w}`;}
// what a big waiver bid actually bought: starts, points and how long he lasted
function bonfireStory(b){
  const wk=n=>`${n} week${n===1?"":"s"}`,later=b.cut!=null?b.cut-b.w:null;
  const cut=later==null?"":later<=0?" Cut him the same week.":later===1?" Cut him a week later.":` Cut him ${wk(later)} later.`;
  const head=`$${b.bid} in Week ${b.w}.`;
  if(!b.starts)return b.cut!=null?`${head} Never started him.${cut}`:`${head} ${wk(b.held)} on your bench, still waiting on his first start.`;
  if(b.pts<0)return `${head} Started him and he scored ${n1(b.pts)}. Negative.${cut}`;
  return `${head} ${b.starts===1?"One start":`${b.starts} starts`}, ${n1(b.pts)} points in your lineup.${cut}`;}
const cost=(d,auction)=>auction&&d.amt!=null?`$${d.amt}`:`Rd ${d.rd}, pick ${d.no}`;

// ---- the movie poster: a title, tagline and rating that fit the season, picked the same way every time ----
function movie(o,W){
  const r=Core.rng(o.name+W.league.season),pick=a=>a[Math.floor(r()*a.length)];
  const n=o.n,set=o.place===1?["The Godfather","Gladiator","There Will Be Blood","Top Gun: Maverick"]
    :o.luck>=2?["Catch Me If You Can","Ocean's Eleven","Slumdog Millionaire"]
    :o.luck<=-2?["Uncut Gems","Cast Away","Groundhog Day"]
    :o.place===n?["Dumb and Dumber","Titanic","The Last of Us"]
    :o.lStreak>=5?["Final Destination","The Long Goodbye"]
    :{tinkerer:["Fast & Furious: Waiver Drift","Mission: Impossible"],benchwarmer:["The Benchwarmers","Honey, I Shrunk the Starters"],
      whisperer:["A Beautiful Mind","Moneyball"],juggernaut:["Mad Max: Fury Road","Terminator 2"],couch:["The Big Lebowski","Weekend at Bernie's"],
      dealer:["The Wolf of Wall Street","Trading Places"],rollercoaster:["Inside Out","Everything Everywhere All at Once"],
      spender:["Brewster's Millions","The Wolf of Wall Street"]}[o.persona]
    ||(o.w>o.l?["Rocky","Remember the Titans","Any Given Sunday"]:["The Replacements","Any Given Sunday","The Waterboy"]);
  const title=pick(set);
  const tag=o.place===1?"One throne. Everyone else gets a folding chair."
    :o.luck>=2?"The scores said one thing. The record said another."
    :o.luck<=-2?"Every week, the other guy had the game of his life."
    :o.place===n?"Somebody had to finish last. Somebody did."
    :o.w>o.l?"They doubted. They were wrong. Mostly.":"It's not about the record. (It's about the record.)";
  const why={benchwarmer:"Repeated Benching",snakebit:"Graphic Losses",tinkerer:"Excessive Waiver Claims",rollercoaster:"Violent Mood Swings",
    horseshoe:"Unearned Wins",spender:"Reckless Spending",couch:"Prolonged Inactivity",dealer:"Suggestive Trade Offers"}[o.persona]||"Strong Language in the Group Chat";
  return {title,tag,why};
}

// rank 1 is hot orange, last place is cold violet, through pink; dark enough for white numbers at every step
const heat=f=>`hsl(${Math.round((374-114*f)%360)},${Math.round(92-30*f)}%,${Math.round(52-24*f)}%)`;
// a can that fills and gets shotgunned, over and over; i staggers the cans
const can=(i,closed)=>`<svg class="wr-can${closed?" closed":""}" viewBox="0 0 40 70" style="--i:${i}" aria-hidden="true"><defs><clipPath id="wr-cc-${i}"><rect x="4" y="8" width="32" height="58" rx="6"/></clipPath></defs>
  <rect x="4" y="8" width="32" height="58" rx="6" fill="rgba(255,255,255,.16)" stroke="#fff" stroke-width="2"/>
  <g clip-path="url(#wr-cc-${i})"><rect class="lq" x="0" y="8" width="40" height="58" fill="#ffd166"/></g><rect x="9" y="3" width="22" height="6" rx="2" fill="#fff"/></svg>`;
// you against one other manager, category by category
function compareSlide(o,x,W){
  const pick=(a,b,hi=true)=>a===b?0:(hi?a>b:a<b)?-1:1;
  const rows=[["Place",ordinal(o.place),ordinal(x.place),pick(o.place,x.place,false)],["Record",o.rec,x.rec,null],
    ["Points",n1(o.pf),n1(x.pf),pick(o.pf,x.pf)],["All-play",`${o.aw}-${o.al}`,`${x.aw}-${x.al}`,pick(o.appct,x.appct)],
    ["Best week",o.best?n1(o.best.p):"—",x.best?n1(x.best.p):"—",pick(o.best?o.best.p:0,x.best?x.best.p:0)],
    ["MVP",o.top[0]?`${P(o.top[0].p)} <small>${n1(o.top[0].pts)}</small>`:"—",x.top[0]?`${P(x.top[0].p)} <small>${n1(x.top[0].pts)}</small>`:"—",pick(o.top[0]?o.top[0].pts:0,x.top[0]?x.top[0].pts:0)],
    ["Lineups set",o.eff!=null?pc(o.eff)+"%":"—",x.eff!=null?pc(x.eff)+"%":"—",o.eff!=null&&x.eff!=null?pick(o.eff,x.eff):null],
    ["Luck",`${sg(o.luck)} W`,`${sg(x.luck)} W`,null],["Moves",o.moves,x.moves,null],["FAAB",`$${o.faab}`,`$${x.faab}`,null],
    ["Type",(PERSONA[o.persona]||{}).e||"",(PERSONA[x.persona]||{}).e||"",null]];
  const scored=rows.filter(r=>r[3]!=null),mine=scored.filter(r=>r[3]<0).length,theirs=scored.filter(r=>r[3]>0).length;
  const met=(o.weekly||[]).filter(g=>g.opp===x.name),mw=met.filter(g=>g.res==="W").length,ml=met.filter(g=>g.res==="L").length;
  const H=Core.h2h(CUR,o.name,x.name),all=H.n>met.length?` · ${Core.recH(H)} all-time`:"";
  return {key:"compare",dur:null,cls:"top",html:`${A(`<div class="wr-k">Head to head</div>`,0)}
    <h2 class="wr-h sm a" style="--d:1">${o.name} <span style="opacity:.6">vs</span> ${x.name}</h2>
    ${A(`<p class="wr-p dim">${met.length?`This season: ${mw}-${ml}${met.length>mw+ml?"-"+(met.length-mw-ml):""} against them`:"You haven't played them this season"}${all}.</p>`,2)}
    ${A(`<table class="wr-cmp"><tbody>${rows.map(r=>`<tr><th>${r[0]}</th><td class="${r[3]<0?"win":""}">${r[1]}</td><td class="${r[3]>0?"win":""}">${r[2]}</td></tr>`).join("")}</tbody></table>`,3)}
    ${A(`<div class="wr-quip">${mine>theirs?`You win ${mine} of ${scored.length} categories. Screenshot it before they see it.`:theirs>mine?`They win ${theirs} of ${scored.length} categories. Maybe don't send this one.`:"Dead even. Settle it on the field."}</div>`,4)}
    <div class="wr-acts a" style="--d:5" data-html2canvas-ignore><button type="button" class="alt" data-act="compare">Someone else</button><button type="button" class="alt" data-act="summary">Back</button></div>`};
}

// ---- the slides ----
function build(o,W,ctx){
  const L=W.league,au=L.auction,S=[],done=!CUR.upWeek,by=W.byRid,nm=o.name;
  const nameOf=rid=>(by[rid]||{}).name||CUR.rName[rid]||"?";
  const add=(key,html,cls)=>S.push({key,html,cls});

  add("cover",`${A(`<div class="wr-k">${esc(L.name)} · ${L.season}</div>`,0)}
    <h1 class="wr-h a" style="--d:1">${nm}'s<br>Season Wrapped</h1>
    ${A(`<p class="wr-p">${done?`The ${L.season} regular season, told by the box scores.`:`Weeks 1–${L.thru} of the ${L.season} season, told by the box scores. The rest of the season isn't in here yet.`}</p>`,2)}
    ${A(`<p class="wr-p dim">Tap the right side to go forward, the left side to go back.</p>`,3)}<div class="wr-hint" aria-hidden="true">Tap →</div>`);

  const g=o.intro;
  if(g){const won=g.res==="W",up=o.w>o.l;
    add("intro",`${A(`<div class="wr-k">Week ${g.wk}</div>`,0)}
      <h2 class="wr-h a" style="--d:1">It all started with ${won?"a W":g.res==="L"?"an L":"a tie"}.</h2>
      ${A(`<p class="wr-p">${won?"You beat":g.res==="L"?"You lost to":"You tied"} <b>${g.opp}</b>, ${n1(g.p)}–${n1(g.op)}.</p>`,2)}
      ${g.star?A(`<p class="wr-p"><b>${P(g.star.p)}</b> set the tone with ${n1(g.star.pts)}.</p>`,3):""}
      ${A(`<div class="wr-quip">${won&&up?"A sign of things to come.":won?"Enjoy it. It doesn't last.":up?"Didn't matter. You figured it out.":"Foreshadowing."}</div>`,4)}`);}

  const avg=L.avgPfg,top=Math.max(1,Math.round(o.pfRank/o.n*100));
  add("points",`${A(`<div class="wr-k">This season you scored</div>`,0)}
    ${A(`<div class="wr-big">${count(o.pf,1)}<small>pts</small></div>`,1,"pop")}
    <div class="wr-row">${tile("League rank",`${ordinal(o.pfRank)}`,`of ${o.n} teams`,2)}${tile("Per week",n1(o.pfg),`${sg(o.pfg-avg)} vs. league avg`,3)}${tile("Top",`${top}%`,"of scorers",4)}</div>
    ${A(`<div class="wr-quip">${o.pfRank===1?"Nobody put up more. Not one person.":o.pfRank<=3?"Top-three offense. The group chat noticed.":o.pfRank>=o.n-1?"The scoreboard was not your friend this year.":"Middle of the pack, and the pack was loud."}</div>`,5)}`);

  if(o.top.length){
    add("top",`${A(`<div class="wr-k">Your top players</div>`,0)}<h2 class="wr-h a" style="--d:1">The guys who showed up</h2>
      <ol class="wr-list">${o.top.map((x,i)=>`<li class="a" style="--d:${o.top.length-i+1}"><span class="n">${i+1}</span>
        <div><div class="nm">${P(x.p)}</div><div class="sb"><span class="wr-chip">${POS(x.p)||"—"}</span>${howLabel(x.how,au)}</div></div>
        <div class="pt">${n1(x.pts)}<small>${x.starts} start${x.starts===1?"":"s"}</small></div></li>`).join("")}</ol>
      ${A(`<p class="wr-p dim">Points while in your starting lineup.</p>`,o.top.length+2)}`);
    const m=o.top[0],line=o.mvpLine||[],mx=Math.max(1,...line.map(x=>x.pts||0));
    const rar=m.share>=.17?"Legendary":m.share>=.12?"Epic":"Rare";
    add("mvp",`${A(`<div class="wr-k">Your MVP</div>`,0)}
      ${A(`<div class="wr-card"><div class="rar">★ ${rar} · ${L.season}</div><div class="nm">${P(m.p)}</div><span class="ps">${POS(m.p)||"—"}</span>
        <div class="st"><div><div class="k">Points for you</div><div class="v">${n1(m.pts)}</div></div><div><div class="k">Share of your points</div><div class="v">${pc(m.share)}%</div></div>
        <div><div class="k">Starts</div><div class="v">${m.starts}</div></div><div><div class="k">Best game</div><div class="v">${m.best?`${n1(m.best.pts)} <span style="font-size:12px">Wk ${m.best.wk}</span>`:"—"}</div></div></div>
        <div class="wr-spark" aria-label="His points each week">${line.map((x,i)=>`<i class="${x.pts==null?"off":x.started?"":"bn"}" style="height:${x.pts==null?2:Math.max(4,x.pts/mx*100)}%;--d:${i}"></i>`).join("")}</div>
        <div style="font:700 10px/1.3 var(--head);letter-spacing:.12em;text-transform:uppercase;margin-top:6px;opacity:.75">${howLabel(m.how,au)||"How he got here: unknown"} · faded bars = benched</div></div>`,1,"pop")}
      ${A(`<div class="wr-quip">${m.share>=.17?`${pc(m.share)}% of your points came from one guy. Buy him dinner.`:m.how&&m.how.how!=="draft"&&m.how.how!=="keeper"?"Not even a draft pick. Somebody check the waiver-wire Hall of Fame.":"Your best player, your best decision."}</div>`,2)}`);}

  if(o.weekly&&o.weekly.length>1){const W7=o.weekly,n=o.n,top3=W7.filter(g=>g.rank<=3).length,bot3=W7.filter(g=>g.rank>n-3).length,
      avg=W7.reduce((a,g)=>a+g.rank,0)/W7.length;
    add("heat",`${A(`<div class="wr-k">Week by week</div>`,0)}<h2 class="wr-h a" style="--d:1">Every week, ranked</h2>
      ${A(`<p class="wr-p dim">Where your score landed among all ${n} teams each week.</p>`,2)}
      <div class="wr-heat">${W7.map((g,i)=>`<div class="wr-hc a pop" style="--hc:${heat((g.rank-1)/Math.max(1,n-1))};--d:${3+i*.35}"><span class="w">Wk ${g.wk}</span><b>${g.rank}</b><span class="r ${g.res==="W"?"win":""}">${g.res}</span></div>`).join("")}</div>
      <div class="wr-row">${tile("Top-3 weeks",top3,"",8)}${tile("Bottom-3 weeks",bot3,"",9)}${tile("Average",ordinal(Math.round(avg)),"of "+n,10)}</div>
      ${A(`<div class="wr-quip">${top3>=W7.length/2?"Half your weeks were podium weeks. Show-off.":bot3>=W7.length/2?"A lot of navy blue in there. Cold, cold season.":top3>=3&&bot3>=3?"Fire one week, ice the next. Nobody knew which team was showing up, including you.":"Mostly lukewarm. The league's room-temperature team."}</div>`,11)}`);}

  if(o.best&&o.worst){const shot=ctx.lowLabel,ln=o.lows.length,hn=o.highs.length;
    add("highs",`${A(`<div class="wr-k">The highs and lows</div>`,0)}<h2 class="wr-h a" style="--d:1">Your best week and your worst</h2>
      <div class="wr-row">${tile("Peak",n1(o.best.p),`Week ${o.best.wk} vs ${o.best.opp} · ${ordinal(o.best.rank)} of ${o.n} that week`,2)}${tile("Rock bottom",n1(o.worst.p),`Week ${o.worst.wk} vs ${o.worst.opp} · ${o.worst.res==="W"?"won anyway":"lost"}`,3)}</div>
      <div class="wr-row">${tile("Week's top score",`${hn}×`,hn?`Weeks ${o.highs.join(", ")}`:"Not once",4)}${tile(shot||"Week's low score",`${ln}×`,ln?`Weeks ${o.lows.join(", ")}`:"Never",5)}</div>
      ${A(`<div class="wr-quip">${hn>=3?"When you were on, you were ON.":shot&&ln===0?`Stone-cold sober all season.`:ln>=3?"The basement knew you by name.":hn===0?"Never the week's best. Never forget it.":"A little bit of everything."}</div>`,6)}`);}

  if(ctx.lowLabel==="Shotguns owed"){const k=o.lows.length,ex=(ctx.exempt||[]).includes(nm);
    add("shotgun",`${A(`<div class="wr-k">Shotgun counter</div>`,0)}
      ${A(`<div class="wr-big">${ex?"—":k}<small>${ex?"exempt":k===1?"shotgun owed":"shotguns owed"}</small></div>`,1,"pop")}
      ${A(`<div class="wr-cans">${k&&!ex?Array.from({length:Math.min(k,8)},(_,i)=>can(i)).join(""):can(0,true)}</div>`,2)}
      ${A(`<p class="wr-p">${ex?"Inactive, so the week's low rolled right past you.":k?`The week's lowest score: ${o.lows.map(w=>"Week "+w).join(", ")}.`:"Never the week's lowest score. Not once."}</p>`,3)}
      ${A(`<div class="wr-quip">${ex?"Can't shotgun if you don't show up. Galaxy brain.":k>=3?"Your liver filed a formal complaint.":k===2?"Two cans. A tradition is forming.":k===1?"Just the one. Respectable.":"Stone-cold sober all season. Suspicious."}</div>`,4)}`);}

  if(o.heartbreak||o.blowout){
    const rob=o.robbed&&o.robbed.rank<=3?o.robbed:null,stole=o.stole&&o.stole.rank>=o.n-2?o.stole:null;
    add("close",`${A(`<div class="wr-k">Closest calls</div>`,0)}<h2 class="wr-h a" style="--d:1">Heartbreak and bullying</h2>
      <div class="wr-row">${o.heartbreak?tile("Heartbreak",`−${n1(-o.heartbreak.margin)}`,`Week ${o.heartbreak.wk} to ${o.heartbreak.opp}, ${n1(o.heartbreak.p)}–${n1(o.heartbreak.op)}`,2):""}
        ${o.blowout?tile("Biggest beatdown",`+${n1(o.blowout.margin)}`,`Week ${o.blowout.wk} over ${o.blowout.opp}, ${n1(o.blowout.p)}–${n1(o.blowout.op)}`,3):""}</div>
      ${rob?A(`<p class="wr-p">Week ${rob.wk}: the ${ordinal(rob.rank)}-best score in the league (${n1(rob.p)}) and you <b>still lost</b>.</p>`,4):""}
      ${stole?A(`<p class="wr-p">Week ${stole.wk}: the ${ordinal(stole.rank)}-best score of ${o.n} (${n1(stole.p)}) and you <b>won anyway</b>.</p>`,5):""}
      ${A(`<div class="wr-quip">${o.heartbreak&&-o.heartbreak.margin<3?"Lost by less than a field goal. Still thinking about it?":o.blowout&&o.blowout.margin>=50?"That wasn't a game. That was a crime scene.":"Some weeks you're the hammer."}</div>`,6)}`);}

  if(o.torched&&o.torched.pts>=25){const t=o.torched;
    add("torched",`${A(`<div class="wr-k">Torched by</div>`,0)}<h2 class="wr-h a" style="--d:1">${P(t.p)}</h2>
      ${A(`<div class="wr-big">${count(t.pts,1)}<small>pts on you</small></div>`,2,"pop")}
      ${A(`<p class="wr-p">Week ${t.wk}, starting for <b>${t.opp}</b>. ${t.cost?`You lost by ${n1(-t.margin)}. Without him, you win.`:t.res==="W"?"You won anyway, so he can keep it.":"You'd have lost without him too, if that helps."}</p>`,3)}
      ${A(`<div class="wr-quip">${t.cost?"He knows what he did.":t.pts>=45?"Somebody call the fire department.":"Respect the opponent. Fear the opponent."}</div>`,4)}`);}

  {const lab=Core.luckLabel(o.luck),K=o.kryptonite,B=o.punchingBag;
    add("luck",`${A(`<div class="wr-k">Luck check</div>`,0)}<h2 class="wr-h a" style="--d:1">${lab==="lucky"?"The schedule loved you.":lab==="robbed"?"You got robbed.":"You got what you earned."}</h2>
      <div class="wr-row">${tile("Record",o.rec,`${ordinal(o.place)} place`,2)}${tile("All-play",`${o.aw}-${o.al}`,"vs everyone, every week",3)}${tile("Luck",`${sg(o.luck)} W`,`${ordinal(o.luckRank)} luckiest`,4)}</div>
      ${K&&K.l>K.w?A(`<p class="wr-p"><b>${nameOf(K.rid)}</b> outscored you in ${K.l} of ${o.weeks} weeks. Your kryptonite.</p>`,5):K?A(`<p class="wr-p">Nobody had your number. Your toughest matchup, <b>${nameOf(K.rid)}</b>, outscored you just ${K.l} time${K.l===1?"":"s"}.</p>`,5):""}
      ${B&&B.w?A(`<p class="wr-p">You outscored <b>${nameOf(B.rid)}</b> in ${B.w} of ${o.weeks} weeks. Pick on someone your own size.</p>`,6):""}
      ${A(`<div class="wr-quip">${lab==="lucky"?"Your record is better than your scores. Send the schedule-maker a thank-you card.":lab==="robbed"?`${Math.round(o.pa)} points against. The league saved its best games for you.`:"Your record is exactly what your scores earned. No excuses, no gifts."}</div>`,7)}`);}

  if(o.path&&o.path.length>1){const pts=o.path,w=300,h=120,n=o.n,X=i=>10+i*(w-20)/(pts.length-1),Y=r=>10+(r-1)*(h-20)/Math.max(1,n-1);
    const d=pts.map((p,i)=>`${i?"L":"M"}${X(i).toFixed(1)},${Y(p.rank).toFixed(1)}`).join(" "),first=pts[0].rank,last=pts[pts.length-1].rank;
    const weeksFirst=pts.filter(p=>p.rank===1).length;
    add("race",`${A(`<div class="wr-k">The race</div>`,0)}<h2 class="wr-h a" style="--d:1">${first===last?`${ordinal(first)} from start to finish`:`From ${ordinal(first)} to ${ordinal(last)}`}</h2>
      ${A(`<svg class="wr-race" viewBox="0 0 ${w} ${h+16}" role="img" aria-label="Standings place after each week">
        <line x1="10" x2="${w-10}" y1="${Y(1)}" y2="${Y(1)}"/><line x1="10" x2="${w-10}" y1="${Y(n)}" y2="${Y(n)}"/>
        <text x="${w-10}" y="${Y(1)-3}" text-anchor="end">1st</text><text x="${w-10}" y="${Y(n)+12}" text-anchor="end">${ordinal(n)}</text>
        <path d="${d}"/>${pts.map((p,i)=>`<text x="${X(i)}" y="${h+14}" text-anchor="middle">${p.wk}</text>`).join("")}</svg>`,2)}
      <div class="wr-row">${tile("Peak",ordinal(o.peak.rank),`after Week ${o.peak.wk}`,3)}${tile("Win streak",o.wStreak,"in a row",4)}${tile("Skid",o.lStreak,"in a row",5)}</div>
      ${A(`<div class="wr-quip">${weeksFirst>=3?`You sat in 1st place for ${weeksFirst} weeks. Get used to the view.`:first>=n/2&&last<=3?"Slow start, strong finish. Nobody saw it coming.":first<=3&&last>n/2?"Started hot. Then… this.":o.lStreak>=4?`${o.lStreak} straight losses at one point. We don't talk about it.`:o.wStreak>=4?`${o.wStreak} straight wins at one point. Unbearable in the group chat.`:"A season of small moves."}</div>`,6)}`);}

  if(o.left!=null||o.bench){const B=o.blunder;
    add("bench",`${A(`<div class="wr-k">The bench</div>`,0)}
      ${A(`<div class="wr-big">${count(o.left!=null?o.left:o.bench,1)}<small>pts</small></div>`,1,"pop")}
      ${A(`<p class="wr-p">${o.left!=null?"left on your bench, compared with your best possible lineup each week.":"scored on your bench."}</p>`,2)}
      ${o.eff!=null?A(`<p class="wr-p">You started <b>${pc(o.eff)}%</b> of your best possible lineup, ${ordinal(o.effRank)} of ${o.n} in the league.</p>`,3):""}
      ${B?A(`<div class="wr-tile"><div class="k">Worst call · Week ${B.wk}</div><div class="s" style="font-size:15px;margin-top:6px">You started <b>${P(B.started)}</b> (${n1(B.sp)}) over <b>${P(B.benched)}</b> (${n1(B.bp)}).${B.cost?` That one cost you the game against ${B.opp}.`:""}</div></div>`,4):""}
      ${A(`<div class="wr-quip">${o.effRank===1?"Best lineup-setter in the league. Start/sit savant.":o.effRank===o.n?"Your bench outscored some people's starters. Allegedly.":B&&B.cost?"Ouch.":"Could've been worse. Could've been better."}</div>`,5)}`);}

  if(o.quit){const q=o.quit;
    add("quit",`${A(`<div class="wr-k">The guy you couldn't quit</div>`,0)}<h2 class="wr-h a" style="--d:1">${P(q.p)}</h2>
      <div class="wr-row">${tile("Starts",q.starts,"in your lineup",2)}${tile("Per start",n1(q.avg),`your other starters: ${n1(q.slotAvg)}`,3)}</div>
      ${A(`<p class="wr-p">You kept putting him in. He kept giving you ${n1(q.avg)}.</p>`,4)}
      ${A(`<div class="wr-quip">${q.starts>=8?"At some point it stops being loyalty and becomes a lifestyle.":"Believing in people is a beautiful thing. Usually."}</div>`,5)}`);}

  {const gem=o.gem,bon=o.bonfire;
    add("wire",`${A(`<div class="wr-k">The waiver wire</div>`,0)}<h2 class="wr-h a" style="--d:1">${o.moves===0?"Zero moves. Zero regrets?":o.movesRank===1?`${o.moves} moves. Most in the league.`:`${o.moves} moves, ${ordinal(o.movesRank)} most active`}</h2>
      <div class="wr-row">${tile("Pickups",o.adds,"",2)}${tile("Trades",o.trades,"",3)}${tile("FAAB spent",`$${o.faab}`,o.faabRank===1?"most in the league":o.faabRank?`${ordinal(o.faabRank)} most`:"",4)}</div>
      ${gem?A(`<div class="wr-tile"><div class="k">Best pickup</div><div class="v" style="font-size:22px">${P(gem.p)}</div><div class="s">${gem.how==="waiver"?`Waivers, Week ${gem.w}${gem.bid?` for $${gem.bid}`:" for free"}`:`Free agent, Week ${gem.w}`} → ${n1(gem.pts)} starting points</div></div>`,5):""}
      ${bon&&(!gem||bon.p!==gem.p)?A(`<div class="wr-tile"><div class="k">FAAB bonfire 🔥</div><div class="v" style="font-size:22px">${P(bon.p)}</div><div class="s">${bonfireStory(bon)}</div></div>`,6):""}
      ${A(`<div class="wr-quip">${o.moves===0?"Drafted it, locked it, walked away.":o.movesRank===1?"The waiver wire has you on speed dial.":o.moves<=5?"A light touch. Very zen.":"Busy hands."}</div>`,7)}`);}

  if(o.gotAway){const G=o.gotAway;
    add("gotaway",`${A(`<div class="wr-k">The one that got away</div>`,0)}<h2 class="wr-h a" style="--d:1">${P(G.p)}</h2>
      ${A(`<p class="wr-p">You dropped him in Week ${G.w}. Since then he's scored <b>${n1(G.pts)}</b> points${G.to&&G.toPts>0?`, ${n1(G.toPts)} of them in <b>${nameOf(G.to)}</b>'s starting lineup`:""}.</p>`,2)}
      ${A(`<div class="wr-quip">${G.toPts>=60?"He sends his regards.":G.pts>=60?"Somewhere, he's thriving without you.":"Honestly? Not the end of the world."}</div>`,3)}`);}

  {const T=o.tradeList;
    add("trades",T.length?`${A(`<div class="wr-k">Trade desk</div>`,0)}<h2 class="wr-h a" style="--d:1">${o.tradeNet>0?"You won the trade market.":o.tradeNet<0?"The trade market won.":"Trades: a wash."}</h2>
      ${T.slice(0,3).map((t,i)=>A(`<div class="wr-tile"><div class="k">Week ${t.w} with ${t.with.map(nameOf).join(" & ")}</div>
        <div class="s" style="font-size:14px;margin-top:6px">Got ${t.got.map(x=>`<b>${P(x.p)}</b> (${n1(x.pts)})`).join(", ")||"nothing"}<br>Sent ${t.sent.map(x=>`<b>${P(x.p)}</b> (${n1(x.pts)})`).join(", ")||"nothing"}</div>
        <div class="v" style="font-size:18px">${sg(t.net)} pts</div></div>`,i+2)).join("")}
      ${A(`<p class="wr-p dim">Starting points each side got from the players it took, from the trade on.</p>`,5)}`
    :`${A(`<div class="wr-k">Trade desk</div>`,0)}<h2 class="wr-h a" style="--d:1">Zero trades.</h2>
      ${A(`<p class="wr-p">Commitment issues? Or just loyal? Either way, nobody fleeced you.</p>`,2)}`);}

  if(o.draft){const D=o.draft,F=D.first,st=D.steal,bu=D.bust;
    add("draft",`${A(`<div class="wr-k">Draft day, revisited</div>`,0)}<h2 class="wr-h a" style="--d:1">${D.kept} of your ${D.count} picks are still on your roster</h2>
      ${F?A(`<p class="wr-p">First pick: <b>${P(F.p)}</b> (${cost(F,au)}), now ${ordinal(F.ptsRank)} in points among everyone drafted.</p>`,2):""}
      <div class="wr-row">${st?tile("Steal",P(st.p),`${cost(st,au)} → ${ordinal(st.ptsRank)} in points`,3):""}${bu?tile("Bust",P(bu.p),`${cost(bu,au)} → ${ordinal(bu.ptsRank)} in points`,4):""}</div>
      ${au&&D.spent?A(`<p class="wr-p dim">$${D.spent} spent at the auction.</p>`,5):""}
      ${A(`<div class="wr-quip">${D.kept/D.count<.4?"You basically drafted a new team by October.":D.kept/D.count>=.75?"Loyal to your draft. Your draft was loyal back… mostly.":"Half the draft board, half the waiver wire."}</div>`,6)}`);}

  if(o.draft&&o.draft.regret){const g=o.draft.regret,m=g.mine,x=g.alt,gap=x.no-m.no;
    add("regret",`${A(`<div class="wr-k">Draft regret</div>`,0)}
      <h2 class="wr-h sm a" style="--d:1">${au?`You paid $${m.amt} for ${P(m.p)}`:`You took ${P(m.p)} at pick ${m.no}`}</h2>
      ${A(`<p class="wr-p">${au?`<b>${nameOf(x.rid)}</b> got <b>${P(x.p)}</b> for $${x.amt}.`:`${gap===1?"The very next pick":`${gap} picks later`}, <b>${nameOf(x.rid)}</b> took <b>${P(x.p)}</b>.`}</p>`,2)}
      <div class="wr-row">${tile("Your guy",n1(m.pts),`${P(m.p)} · season pts`,3)}${tile("Their guy",n1(x.pts),`${P(x.p)} · season pts`,4)}</div>
      ${A(`<div class="wr-quip">${g.gap>=150?"Hindsight is 20/20. This one's 20/200.":"It's fine. You're fine. Everything is fine."}</div>`,5)}`);}

  if(o.prev){const p=o.prev,ps=String(+L.season-1),was=p.games?(p.w+p.t/2)/p.games:0,now=o.games?(o.w+o.t/2)/o.games:0;
    add("prev",`${A(`<div class="wr-k">Time machine</div>`,0)}<h2 class="wr-h a" style="--d:1">${p.champ?"Last year's champ.":now>was+.1?"Glow-up season.":now<was-.1?"Not quite last year.":"Same you, new season."}</h2>
      <div class="wr-row">${tile(ps,`${p.w}-${p.l}${p.t?"-"+p.t:""}`,`${p.champ?"🏆 Champion · ":""}${ordinal(p.place)} in the regular season · ${Math.round(p.pf)} pts`,2)}${tile(L.season,o.rec,`${ordinal(o.place)}${done?"":" so far"} · ${Math.round(o.pf)} pts`,3)}</div>
      ${A(`<div class="wr-quip">${p.champ&&o.place===1?"Back-to-back? Don't get comfortable.":p.champ?"Defending champ. The crown's getting heavy.":p.place>=p.n-1&&o.place<=3?"Worst to first(ish). The redemption arc is real.":now>was+.1?"Whatever you changed, keep doing it.":now<was-.1?"Last year called. It wants its wins back.":"Consistency is a skill. Allegedly."}</div>`,4)}`);}

  {const Pp=PERSONA[o.persona]||PERSONA.metronome;
    add("persona",`${A(`<div class="wr-k">Your manager type</div>`,0)}${A(`<div class="wr-emoji">${Pp.e}</div>`,1,"pop")}
      <h2 class="wr-h a" style="--d:2">${Pp.t}</h2>${A(`<p class="wr-p">${Pp.d(o)}</p>`,3)}
      ${o.traits.length?A(`<div class="wr-traits">${o.traits.map(t=>`<span>${PERSONA[t].e} ${PERSONA[t].t}</span>`).join("")}</div>`,4):""}`);}

  if(o.twin){const t=o.twin,x=by[t.rid],sds=Object.values(by).map(v=>v.sd),msd=sds.reduce((a,b)=>a+b,0)/sds.length;
    const say=s=>({pfg:`averaged ${n1(s.a)} and ${n1(s.b)} a week`,sd:s.a>msd?"rode the boom-or-bust roller coaster":"stayed steady week to week",
      eff:`started ${pc(s.a)}% and ${pc(s.b)}% of your best lineups`,moves:`made ${s.a} and ${s.b} moves`,trades:`made ${s.a} and ${s.b} trades`,
      rb:`leaned on running backs (${Math.round(s.a*100)}% and ${Math.round(s.b*100)}% of your points)`,wr:`leaned on receivers (${Math.round(s.a*100)}% and ${Math.round(s.b*100)}% of your points)`}[s.k]);
    add("twin",`${A(`<div class="wr-k">Your fantasy twin</div>`,0)}<h2 class="wr-h a" style="--d:1">${x?x.name:"?"}</h2>
      ${A(`<div class="wr-big" style="font-size:72px">${t.match}%<small>match</small></div>`,2,"pop")}
      ${A(`<p class="wr-p">Same habits, different team. You both ${t.shared.map(say).join(", and ")}.</p>`,3)}
      ${A(`<div class="wr-quip">${x&&x.place<o.place?`Same playbook, and they're ${ordinal(x.place)}. Just saying.`:x?`Same playbook, and you finished ahead. Bragging rights secured.`:""}</div>`,4)}`);}

  {const M=movie(o,W),mvp=o.top[0],two=o.top[1];
    add("movie",`${A(`<div class="wr-k">Your season, the movie</div>`,0)}
      ${A(`<div class="wr-poster"><div class="pre">${nm} presents</div><div class="ttl">${esc(M.title)}</div><div class="tag">“${M.tag}”</div>
        <div class="cr">${mvp?`Starring ${P(mvp.p)}`:""}${two?` · ${P(two.p)}`:""}${o.gotAway?`<br>and ${P(o.gotAway.p)} as the one that got away`:""}</div>
        <div class="rt">Rated R for ${M.why}</div></div>`,1,"pop")}`);}

  {const R=ctx.roasts,roast=R&&R.roasts&&R.roasts[Core.unesc(nm)];
    if(roast)add("verdict",`${A(`<div class="wr-k">The Almanac's verdict</div>`,0)}${A(`<blockquote class="wr-roast">${esc(roast)}</blockquote>`,1)}
      ${A(`<p class="wr-p dim">— The Almanac, after Week ${R.week}</p>`,2)}`);}

  {const ln=(k,v)=>`<div class="ln"><span>${k}</span><span>${v}</span></div>`;
    add("receipt",`${A(`<div class="wr-k">Your season receipt</div>`,0)}
      ${A(`<div class="wr-receipt"><div class="c"><b>THE ALMANAC MARKET</b><br>${esc(L.name)}<br>${L.season} · WEEKS 1–${L.thru}</div><div class="hr"></div>
        ${ln("MANAGER",nm)}<div class="hr"></div>
        ${ln("POINTS SCORED",n1(o.pf).toLocaleString())}${ln("POINTS AGAINST",n1(o.pa).toLocaleString())}
        ${o.left!=null?ln("LEFT ON BENCH",n1(o.left)):""}${ln("PICKUPS",o.adds)}${ln("TRADES",o.trades)}${ln("FAAB",`$${o.faab}`)}
        ${ln("LUCK",`${sg(o.luck)} W`)}${ln("WEEK'S TOP SCORE",`${o.highs.length}×`)}${ln(ctx.lowLabel?ctx.lowLabel.toUpperCase():"WEEK'S LOW SCORE",`${o.lows.length}×`)}
        <div class="hr"></div><div class="ln tot"><span>TOTAL</span><span>${o.rec}</span></div>${ln("PLACE",`${ordinal(o.place)} OF ${o.n}`)}
        <div class="hr"></div><div class="c">NO REFUNDS ON BAD BENCHINGS<br>THANK YOU FOR PLAYING</div><div class="bc"></div></div>`,1,"pop")}`);}

  {const Pp=PERSONA[o.persona]||PERSONA.metronome,M=movie(o,W);
    add("summary",`<div class="wr-sum a" id="wr-sum" style="--d:0"><div class="hd"><div><div class="wr-k">${esc(L.name)} · ${L.season} Wrapped</div><div class="nm" style="margin-top:6px">${nm}</div></div><div style="font-size:40px">${Pp.e}</div></div>
      <div class="g"><div><div class="k">Record</div><div class="v">${o.rec} · ${ordinal(o.place)}</div></div><div><div class="k">Points</div><div class="v">${n1(o.pf)}</div></div>
        <div><div class="k">Manager type</div><div class="v">${Pp.t}</div></div><div><div class="k">Luck</div><div class="v">${sg(o.luck)} W</div></div>
        <div><div class="k">Top players</div><ol>${o.top.slice(0,3).map(x=>`<li>${P(x.p)}</li>`).join("")}</ol></div>
        <div><div class="k">Best week</div><div class="v">${o.best?`${n1(o.best.p)} · Wk ${o.best.wk}`:"—"}</div><div class="k" style="margin-top:12px">The movie</div><div class="v">${esc(M.title)}</div></div></div>
      <div class="wr-k" style="margin-top:14px;opacity:.7">${esc(location.host+location.pathname.replace(/index\.html$/,""))}</div></div>
      <div class="wr-acts a" style="--d:2" data-html2canvas-ignore><button type="button" data-act="save">Save image</button><button type="button" data-act="link">Copy link</button>
        <button type="button" class="alt" data-act="compare">Compare</button><button type="button" class="alt" data-act="again">Watch again</button>
        <button type="button" class="alt" data-act="card">Team card</button></div>`,"top");}
  const one=k=>S.find(x=>x.key===k)||{};
  const peak=Math.max(1,...Object.values(by).flatMap(v=>(v.weekly||[]).map(g=>g.p)));
  one("points").bg=(o.weekly||[]).map(g=>({v:g.p/peak,win:g.res==="W"}));         // the bars are your weeks
  if(o.mvpLine)one("mvp").bg=o.mvpLine.map(x=>x.started&&x.pts>=20);              // thick rings are his 20-point games
  if(o.twin&&by[o.twin.rid])one("twin").bg={a:o.pfg,b:by[o.twin.rid].pfg};        // each orb sized by points per week
  ["points","mvp","torched","shotgun","verdict"].forEach(k=>one(k).buzz=true);
  S[S.length-1].dur=null;
  return S;
}

// ---- data: the players file, transactions, the draft and last season, each fetched once per league ----
function prevP(cur){return cur._prevP=cur._prevP||(async()=>{const id=cur.lg.previous_league_id;if(!id||id==="0")return null;
  const [rosters,wb]=await Promise.all([j(`${API}/league/${id}/rosters`),j(`${API}/league/${id}/winners_bracket`).catch(()=>null)]);
  const fin=(wb||[]).find(g=>g.p===1);return {rosters,champ:fin&&fin.w!=null?fin.w:null};})().catch(()=>null);}
async function data(cur){
  // the weekly roasts come from the dispatch workflow (scripts/generate-roasts.mjs); none yet is fine
  const roastsP=fetch(`dispatches/${cur.id}/roasts.json`,{cache:"no-store"}).then(r=>r.ok?r.json():null).then(r=>r&&String(r.season)===String(cur.lg.season)?r:null).catch(()=>null);
  const [, txs, draft, prev, roasts]=await Promise.all([playersP().catch(()=>null),txsP(cur).catch(()=>[]),draftP(cur).catch(()=>({type:null,picks:[]})),prevP(cur),roastsP]);
  const shot=SHOTGUN_LEAGUES.includes(cur.id),parlay=PARLAY_LEAGUES.includes(cur.id);
  const sd=shot?shotgunData():null;
  const ctx={txs,picks:draft.picks||[],draftType:draft.type,prev,ppos:PLAYERS?ppos:null,roasts,
    lows:sd?sd.log:undefined,exempt:sd?sd.exempt:[],lowLabel:shot?"Shotguns owed":parlay?"Parlays owed":null};
  if(!PLAYERS)ctx.ppos=null;
  return ctx;
}

// ---- the player ----
let dlg=null,deck=[],at=0,who=null,swallow=false,wv=null;
// autoplay: each slide gets a timer sized to its words, like Spotify's; holding a finger down pauses it
const play={auto:true,timer:0,left:0,t0:0,held:false,hold:0};
try{play.auto=localStorage.getItem("wr_auto")!=="0";}catch(e){}
// a short buzz on the big reveals, on phones that support it (Android; iPhones ignore it)
const buzz=p=>{try{if(navigator.vibrate)navigator.vibrate(p);}catch(e){}};
function slideMs(s){if(s.dur===null)return null;
  const words=s.html.replace(/<[^>]+>/g," ").split(/\s+/).filter(Boolean).length;return Math.min(14000,Math.max(5500,3500+words*190));}
function stopTimer(){clearTimeout(play.timer);play.timer=0;}
function startTimer(ms){stopTimer();play.left=ms;play.t0=performance.now();play.timer=setTimeout(()=>go(at+1),ms);}
function pause(){dlg.querySelector("#wr-stage").classList.add("paused");if(!play.timer)return;stopTimer();play.left-=performance.now()-play.t0;}
function resume(){dlg.querySelector("#wr-stage").classList.remove("paused");if(!play.auto||play.timer||!(play.left>0)||!dlg.open)return;
  play.t0=performance.now();play.timer=setTimeout(()=>go(at+1),play.left);}
function setAuto(on){play.auto=on;try{localStorage.setItem("wr_auto",on?"1":"0");}catch(e){}ppButton();go(at);}
const ICON={pause:'<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3" y="2" width="3.6" height="12" rx="1" fill="currentColor"/><rect x="9.4" y="2" width="3.6" height="12" rx="1" fill="currentColor"/></svg>',
  play:'<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 2.2v11.6c0 .7.8 1.1 1.4.7l8.6-5.8c.5-.3.5-1.1 0-1.4L5.4 1.5C4.8 1.1 4 1.5 4 2.2z" fill="currentColor"/></svg>'};
function ppButton(){const b=dlg.querySelector(".wr-pp");b.innerHTML=play.auto?ICON.pause:ICON.play;
  b.setAttribute("aria-label",play.auto?"Stop autoplay":"Autoplay");b.title=play.auto?"Autoplay is on (hold anywhere to pause)":"Autoplay is off";}
function frame(){
  if(dlg)return dlg;
  dlg=document.createElement("dialog");dlg.id="wrapped";dlg.setAttribute("aria-label","Season Wrapped");
  dlg.innerHTML=`<div class="wr-stage" id="wr-stage"><div class="wr-bars" data-html2canvas-ignore></div>
    <div class="wr-top" data-html2canvas-ignore><span class="wr-ttl"></span><span class="wr-btns"><button type="button" class="wr-pp"></button><button type="button" class="wr-x" aria-label="Close">✕</button></span></div>
    <button type="button" class="wr-tap prev" aria-label="Previous"></button><button type="button" class="wr-tap next" aria-label="Next"></button>
    <div class="wr-slide" aria-live="polite"></div></div>`;
  document.body.append(dlg);
  bgMount(dlg.querySelector("#wr-stage"));ppButton();
  dlg.querySelector(".wr-x").onclick=()=>dlg.close();
  dlg.querySelector(".wr-pp").onclick=()=>setAuto(!play.auto);
  dlg.querySelector(".wr-tap.prev").onclick=()=>{if(!swallow)go(at-1);};
  dlg.querySelector(".wr-tap.next").onclick=()=>{if(!swallow)go(at+1);};
  dlg.addEventListener("keydown",e=>{if(e.target.closest("select,input"))return;
    if(e.key==="ArrowRight"){e.preventDefault();go(at+1);}else if(e.key==="ArrowLeft"){e.preventDefault();go(at-1);}
    else if(e.key===" "&&!e.target.closest("button")){e.preventDefault();if(play.timer)pause();else resume();}});
  // a hold pauses; a horizontal drag of 40px or more turns the page; neither also counts as a tap
  let x0=null,y0=null;
  dlg.addEventListener("pointerdown",e=>{if(e.target.closest(".act,select,input,a,.wr-acts,.wr-top")){x0=null;return;}
    x0=e.clientX;y0=e.clientY;swallow=false;clearTimeout(play.hold);play.hold=setTimeout(()=>{play.held=true;pause();},220);});
  dlg.addEventListener("pointerup",e=>{clearTimeout(play.hold);
    if(play.held){play.held=false;x0=null;swallow=true;resume();setTimeout(()=>swallow=false,0);return;}
    if(x0==null)return;const dx=e.clientX-x0,dy=e.clientY-y0;x0=null;
    if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)){swallow=true;go(at+(dx<0?1:-1));setTimeout(()=>swallow=false,0);}});
  dlg.addEventListener("pointercancel",()=>{clearTimeout(play.hold);x0=null;if(play.held){play.held=false;resume();}});
  dlg.addEventListener("close",stopTimer);
  document.addEventListener("visibilitychange",()=>{if(!dlg.open)return;if(document.hidden)pause();else if(!play.held)resume();});
  dlg.addEventListener("click",e=>{const b=e.target.closest("[data-act]");if(b)act(b.dataset.act,b);});
  dlg.addEventListener("change",e=>{const c=e.target.closest("[data-compare]");if(c&&c.value)compareWith(c.value);});
  return dlg;
}
function go(i){
  if(!deck.length)return;
  if(i>=deck.length){if(at===deck.length-1){stopTimer();return;}i=deck.length-1;}
  at=Math.max(0,i);const s=deck[at],L=LOOK[s.key]||LOOK.summary,st=dlg.querySelector("#wr-stage");
  st.style.setProperty("--a",L[1]);st.style.setProperty("--b",L[2]);st.classList.remove("paused");
  bgSet(s.key,who,s.key==="cover"?Core.unesc(who).toUpperCase():s.key==="receipt"?"THANK YOU FOR PLAYING":s.key==="verdict"?"THE ALMANAC'S VERDICT":"",s.bg);
  const ms=play.auto?slideMs(s):null;
  dlg.querySelector(".wr-bars").innerHTML=deck.map((_,k)=>k<at?`<i class="done"></i>`:k===at?`<i class="now${ms?"":" static"}"><b style="--dur:${ms||0}ms"></b></i>`:"<i></i>").join("");
  const el=dlg.querySelector(".wr-slide");el.className="wr-slide "+(s.cls||"");el.innerHTML=s.html;
  dlg.querySelector(".wr-tap.next").hidden=at===deck.length-1;dlg.querySelector(".wr-tap.prev").hidden=at===0;
  countUp(el);
  if(ms)startTimer(ms);else stopTimer();
  if(s.buzz)buzz(25);
}
function compareWith(rid){const o=Object.values(wv.byRid).find(x=>x.name===who),x=wv.byRid[rid];if(!o||!x)return;
  deck=deck.filter(s=>s.key!=="compare");deck.push(compareSlide(o,x,wv));go(deck.length-1);buzz(25);}
function countUp(el){
  const still=matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.querySelectorAll("[data-count]").forEach(n=>{const v=+n.dataset.count,dec=+n.dataset.dec,t0=performance.now(),dur=1100;
    const f=x=>dec?n1(x).toLocaleString(undefined,{minimumFractionDigits:1,maximumFractionDigits:1}):Math.round(x).toLocaleString();
    if(still){n.textContent=f(v);return;}
    const step=t=>{const k=Math.min(1,(t-t0)/dur),e=1-Math.pow(1-k,3);n.textContent=f(v*e);if(k<1&&n.isConnected)requestAnimationFrame(step);};
    requestAnimationFrame(step);});
}
function link(name){return location.origin+location.pathname+leagueQuery(CUR.id)+"#wrapped="+encodeURIComponent(Core.unesc(name));}
async function act(a,b){
  if(a==="again")return go(0);
  if(a==="summary")return go(deck.findIndex(s=>s.key==="summary"));
  // compare: swap the buttons for a list of everyone else; picking one adds a head-to-head slide
  if(a==="compare"){const box=b.closest(".wr-acts"),others=Object.values(wv.byRid).filter(x=>x.name!==who).sort((x,y)=>x.place-y.place);
    box.innerHTML=`<select class="wr-sel act" data-compare aria-label="Compare with"><option value="">Compare with…</option>${others.map(x=>`<option value="${x.rid}">${ordinal(x.place)} · ${x.name} (${x.rec})</option>`).join("")}</select>`;
    box.querySelector("select").focus();return;}
  if(a==="card"){dlg.close();return openCard(who);}
  if(a==="link"){const url=link(who),done=()=>{b.textContent="Copied!";setTimeout(()=>b.textContent="Copy link",1500);};
    if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(url).then(done,()=>prompt("Copy this link:",url));else prompt("Copy this link:",url);return;}
  if(a==="save"){b.textContent="Saving…";
    try{if(!window.html2canvas)await new Promise((ok,no)=>{const s=document.createElement("script");
        s.src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js";s.onload=ok;s.onerror=no;document.head.append(s);});
      const st=dlg.querySelector("#wr-stage"),cv=await html2canvas(st,{backgroundColor:null,scale:2,useCORS:true});
      const file=`${Core.unesc(who).replace(/[^\w\- ]+/g,"").trim()||"team"} ${CUR.lg.season} Wrapped.png`;
      const blob=await new Promise(r=>cv.toBlob(r,"image/png"));
      const f=new File([blob],file,{type:"image/png"});
      if(navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f],title:file}).catch(()=>{});}
      else{const u=URL.createObjectURL(blob),l=document.createElement("a");l.href=u;l.download=file;document.body.append(l);l.click();l.remove();setTimeout(()=>URL.revokeObjectURL(u),2000);}
      b.textContent="Saved";}catch(e){b.textContent="Couldn't save";console.warn(e);}
    setTimeout(()=>b.textContent="Save image",1800);}
}
async function open(name){
  if(!CUR||!CUR._T||!CUR._T.some(t=>t.name===name))return;
  const card=document.querySelector("#card");if(card&&card.open)card.close();
  frame();stopTimer();who=name;deck=[];at=0;const cur=CUR;
  // start clean: no leftover background from the last person's Wrapped while this one loads
  BG.scene=null;BG.fade=0;if(BG.cv.width)BG.c.clearRect(0,0,BG.cv.width,BG.cv.height);
  const st0=dlg.querySelector("#wr-stage");st0.style.setProperty("--a",LOOK.cover[1]);st0.style.setProperty("--b",LOOK.cover[2]);
  dlg.querySelector(".wr-ttl").textContent=`${Core.unesc(name)} · ${cur.lg.season} Wrapped`;
  dlg.querySelector(".wr-bars").innerHTML="";dlg.querySelector(".wr-tap.next").hidden=true;dlg.querySelector(".wr-tap.prev").hidden=true;
  const el=dlg.querySelector(".wr-slide");el.className="wr-slide";el.innerHTML=`<div class="wr-load"><span class="spin"></span>Wrapping up ${name}'s season…</div>`;
  if(!dlg.open)dlg.showModal();
  if(!cur._completed.length){el.innerHTML=`<div class="wr-load">No finished weeks yet. Check back after Week 1.</div>`;return;}
  try{
    if(!cur._wrapped){const ctx=await data(cur);cur._wrapped={W:Core.seasonWrapped(cur,ctx),ctx};}
    if(cur!==CUR||who!==name||!dlg.open)return;
    const {W,ctx}=cur._wrapped,rid=Object.keys(W.byRid).find(r=>W.byRid[r].name===name);wv=W;
    deck=build(W.byRid[rid],W,ctx);go(0);dlg.querySelector(".wr-tap.next").focus();
  }catch(e){console.error(e);el.innerHTML=`<div class="wr-load">Couldn't wrap this season: ${esc(e.message)}</div>`;}
}
// A link ending #wrapped=<name> opens that Wrapped once the league has loaded, over the Standings tab.
function fromHash(){const m=/^#wrapped=(.+)$/.exec(location.hash);if(!m||!CUR)return;
  let raw;try{raw=decodeURIComponent(m[1]);}catch(e){return;}
  const t=CUR._T.find(x=>Core.unesc(x.name).toLowerCase()===raw.toLowerCase());
  const tab=document.querySelector('#tabs [data-t="standings"]');if(tab)tab.click();
  if(t)open(t.name);}
return {open,fromHash,build,movie,PERSONA};
})();
