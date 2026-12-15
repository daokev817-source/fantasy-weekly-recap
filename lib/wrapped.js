// Season Wrapped: one manager's season as a full-screen story, Spotify Wrapped style. Opened from the Standings tab
// (any team name), from a team card, or from a link ending #wrapped=<name>. The numbers come from
// AlmanacCore.seasonWrapped (lib/almanac-core.js); this file only fetches what that needs and draws the slides.
// It runs inside index.html and reads its globals at call time: CUR, PLAYERS, Core, j, API, esc, n1, pname, ppos,
// ordinal, openCard, leagueQuery, playersP, txsP, draftP and the league settings (SHOTGUN_*, PARLAY_LEAGUES).
const Wrapped=(()=>{
const PAL=[["#7b2ff7","#f107a3"],["#ff5f1f","#f7b733"],["#0b8f6a","#38ef7d"],["#1f4fff","#00c6ff"],["#e0115f","#ff6a6a"],
  ["#3a1c71","#d76d77"],["#ff2d55","#ffb199"],["#0f2027","#2c7a7b"],["#8e2de2","#4a00e0"],["#f12711","#f5af19"],["#134e5e","#71b280"],["#232526","#5b5f66"]];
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

// ---- the slides ----
function build(o,W,ctx){
  const L=W.league,au=L.auction,S=[],done=!CUR.upWeek,by=W.byRid,nm=o.name;
  const nameOf=rid=>(by[rid]||{}).name||CUR.rName[rid]||"?";
  const add=(html,cls)=>S.push({html,cls});

  add(`${A(`<div class="wr-k">${esc(L.name)} · ${L.season}</div>`,0)}
    <h1 class="wr-h a" style="--d:1">${nm}'s<br>Season Wrapped</h1>
    ${A(`<p class="wr-p">${done?`The ${L.season} regular season, told by the box scores.`:`Weeks 1–${L.thru} of the ${L.season} season, told by the box scores. The rest of the season isn't in here yet.`}</p>`,2)}
    ${A(`<p class="wr-p dim">Tap the right side to go forward, the left side to go back.</p>`,3)}<div class="wr-hint" aria-hidden="true">Tap →</div>`);

  const g=o.intro;
  if(g){const won=g.res==="W",up=o.w>o.l;
    add(`${A(`<div class="wr-k">Week ${g.wk}</div>`,0)}
      <h2 class="wr-h a" style="--d:1">It all started with ${won?"a W":g.res==="L"?"an L":"a tie"}.</h2>
      ${A(`<p class="wr-p">${won?"You beat":g.res==="L"?"You lost to":"You tied"} <b>${g.opp}</b>, ${n1(g.p)}–${n1(g.op)}.</p>`,2)}
      ${g.star?A(`<p class="wr-p"><b>${P(g.star.p)}</b> set the tone with ${n1(g.star.pts)}.</p>`,3):""}
      ${A(`<div class="wr-quip">${won&&up?"A sign of things to come.":won?"Enjoy it. It doesn't last.":up?"Didn't matter. You figured it out.":"Foreshadowing."}</div>`,4)}`);}

  const avg=L.avgPfg,top=Math.max(1,Math.round(o.pfRank/o.n*100));
  add(`${A(`<div class="wr-k">This season you scored</div>`,0)}
    ${A(`<div class="wr-big">${count(o.pf,1)}<small>pts</small></div>`,1,"pop")}
    <div class="wr-row">${tile("League rank",`${ordinal(o.pfRank)}`,`of ${o.n} teams`,2)}${tile("Per week",n1(o.pfg),`${sg(o.pfg-avg)} vs. league avg`,3)}${tile("Top",`${top}%`,"of scorers",4)}</div>
    ${A(`<div class="wr-quip">${o.pfRank===1?"Nobody put up more. Not one person.":o.pfRank<=3?"Top-three offense. The group chat noticed.":o.pfRank>=o.n-1?"The scoreboard was not your friend this year.":"Middle of the pack, and the pack was loud."}</div>`,5)}`);

  const ps=(o.posShare||[]).filter(x=>x.pos!=="?").slice(0,6);
  if(ps.length){const max=ps[0].share,k=ps.find(x=>x.pos==="K"),d=ps.find(x=>x.pos==="DEF");
    const quip=k&&k.share>=.09?`Your kicker scored ${pc(k.share)}% of your points. Let that sink in.`
      :d&&d.share>=.1?"Your defense showed up more than some of your starters."
      :{RB:"Running backs did the heavy lifting. Old-school football.",WR:"Wide receivers ran this offense. Air raid.",
        QB:"Your quarterback carried this team on his back.",TE:"A tight end led your scoring. Embrace the weird."}[ps[0].pos]||"";
    add(`${A(`<div class="wr-k">Your top positions</div>`,0)}<h2 class="wr-h a" style="--d:1">Where your points came from</h2>
      <div style="display:flex;flex-direction:column;gap:9px;margin-top:6px">${ps.map((x,i)=>`<div class="wr-bar a" style="--d:${i+2}"><span>${x.pos}</span><span class="t"><i style="--w:${Math.max(4,x.share/max*100)}%;--d:${i+2}"></i></span><span class="v">${Math.round(x.share*100)}%</span></div>`).join("")}</div>
      ${quip?A(`<div class="wr-quip">${quip}</div>`,ps.length+2):""}`);}

  if(o.top.length){
    add(`${A(`<div class="wr-k">Your top players</div>`,0)}<h2 class="wr-h a" style="--d:1">The guys who showed up</h2>
      <ol class="wr-list">${o.top.map((x,i)=>`<li class="a" style="--d:${o.top.length-i+1}"><span class="n">${i+1}</span>
        <div><div class="nm">${P(x.p)}</div><div class="sb"><span class="wr-chip">${POS(x.p)||"—"}</span>${howLabel(x.how,au)}</div></div>
        <div class="pt">${n1(x.pts)}<small>${x.starts} start${x.starts===1?"":"s"}</small></div></li>`).join("")}</ol>
      ${A(`<p class="wr-p dim">Points while in your starting lineup.</p>`,o.top.length+2)}`);
    const m=o.top[0],line=o.mvpLine||[],mx=Math.max(1,...line.map(x=>x.pts||0));
    const rar=m.share>=.17?"Legendary":m.share>=.12?"Epic":"Rare";
    add(`${A(`<div class="wr-k">Your MVP</div>`,0)}
      ${A(`<div class="wr-card"><div class="rar">★ ${rar} · ${L.season}</div><div class="nm">${P(m.p)}</div><span class="ps">${POS(m.p)||"—"}</span>
        <div class="st"><div><div class="k">Points for you</div><div class="v">${n1(m.pts)}</div></div><div><div class="k">Share of your points</div><div class="v">${pc(m.share)}%</div></div>
        <div><div class="k">Starts</div><div class="v">${m.starts}</div></div><div><div class="k">Best game</div><div class="v">${m.best?`${n1(m.best.pts)} <span style="font-size:12px">Wk ${m.best.wk}</span>`:"—"}</div></div></div>
        <div class="wr-spark" aria-label="His points each week">${line.map((x,i)=>`<i class="${x.pts==null?"off":x.started?"":"bn"}" style="height:${x.pts==null?2:Math.max(4,x.pts/mx*100)}%;--d:${i}"></i>`).join("")}</div>
        <div style="font:700 10px/1.3 var(--head);letter-spacing:.12em;text-transform:uppercase;margin-top:6px;opacity:.75">${howLabel(m.how,au)||"How he got here: unknown"} · faded bars = benched</div></div>`,1,"pop")}
      ${A(`<div class="wr-quip">${m.share>=.17?`${pc(m.share)}% of your points came from one guy. Buy him dinner.`:m.how&&m.how.how!=="draft"&&m.how.how!=="keeper"?"Not even a draft pick. Somebody check the waiver-wire Hall of Fame.":"Your best player, your best decision."}</div>`,2)}`);}

  if(o.best&&o.worst){const shot=ctx.lowLabel,ln=o.lows.length,hn=o.highs.length;
    add(`${A(`<div class="wr-k">The highs and lows</div>`,0)}<h2 class="wr-h a" style="--d:1">Your best week and your worst</h2>
      <div class="wr-row">${tile("Peak",n1(o.best.p),`Week ${o.best.wk} vs ${o.best.opp} · ${ordinal(o.best.rank)} of ${o.n} that week`,2)}${tile("Rock bottom",n1(o.worst.p),`Week ${o.worst.wk} vs ${o.worst.opp} · ${o.worst.res==="W"?"won anyway":"lost"}`,3)}</div>
      <div class="wr-row">${tile("Week's top score",`${hn}×`,hn?`Weeks ${o.highs.join(", ")}`:"Not once",4)}${tile(shot||"Week's low score",`${ln}×`,ln?`Weeks ${o.lows.join(", ")}`:"Never",5)}</div>
      ${A(`<div class="wr-quip">${hn>=3?"When you were on, you were ON.":shot&&ln===0?`Stone-cold sober all season.`:ln>=3?"The basement knew you by name.":hn===0?"Never the week's best. Never forget it.":"A little bit of everything."}</div>`,6)}`);}

  if(o.heartbreak||o.blowout){
    const rob=o.robbed&&o.robbed.rank<=3?o.robbed:null,stole=o.stole&&o.stole.rank>=o.n-2?o.stole:null;
    add(`${A(`<div class="wr-k">Closest calls</div>`,0)}<h2 class="wr-h a" style="--d:1">Heartbreak and bullying</h2>
      <div class="wr-row">${o.heartbreak?tile("Heartbreak",`−${n1(-o.heartbreak.margin)}`,`Week ${o.heartbreak.wk} to ${o.heartbreak.opp}, ${n1(o.heartbreak.p)}–${n1(o.heartbreak.op)}`,2):""}
        ${o.blowout?tile("Biggest beatdown",`+${n1(o.blowout.margin)}`,`Week ${o.blowout.wk} over ${o.blowout.opp}, ${n1(o.blowout.p)}–${n1(o.blowout.op)}`,3):""}</div>
      ${rob?A(`<p class="wr-p">Week ${rob.wk}: the ${ordinal(rob.rank)}-best score in the league (${n1(rob.p)}) and you <b>still lost</b>.</p>`,4):""}
      ${stole?A(`<p class="wr-p">Week ${stole.wk}: the ${ordinal(stole.rank)}-best score of ${o.n} (${n1(stole.p)}) and you <b>won anyway</b>.</p>`,5):""}
      ${A(`<div class="wr-quip">${o.heartbreak&&-o.heartbreak.margin<3?"Lost by less than a field goal. Still thinking about it?":o.blowout&&o.blowout.margin>=50?"That wasn't a game. That was a crime scene.":"Some weeks you're the hammer."}</div>`,6)}`);}

  {const lab=Core.luckLabel(o.luck),K=o.kryptonite,B=o.punchingBag;
    add(`${A(`<div class="wr-k">Luck check</div>`,0)}<h2 class="wr-h a" style="--d:1">${lab==="lucky"?"The schedule loved you.":lab==="robbed"?"You got robbed.":"You got what you earned."}</h2>
      <div class="wr-row">${tile("Record",o.rec,`${ordinal(o.place)} place`,2)}${tile("All-play",`${o.aw}-${o.al}`,"vs everyone, every week",3)}${tile("Luck",`${sg(o.luck)} W`,`${ordinal(o.luckRank)} luckiest`,4)}</div>
      ${K&&K.l>K.w?A(`<p class="wr-p"><b>${nameOf(K.rid)}</b> outscored you in ${K.l} of ${o.weeks} weeks. Your kryptonite.</p>`,5):K?A(`<p class="wr-p">Nobody had your number. Your toughest matchup, <b>${nameOf(K.rid)}</b>, outscored you just ${K.l} time${K.l===1?"":"s"}.</p>`,5):""}
      ${B&&B.w?A(`<p class="wr-p">You outscored <b>${nameOf(B.rid)}</b> in ${B.w} of ${o.weeks} weeks. Pick on someone your own size.</p>`,6):""}
      ${A(`<div class="wr-quip">${lab==="lucky"?"Your record is better than your scores. Send the schedule-maker a thank-you card.":lab==="robbed"?`${Math.round(o.pa)} points against. The league saved its best games for you.`:"Your record is exactly what your scores earned. No excuses, no gifts."}</div>`,7)}`);}

  if(o.path&&o.path.length>1){const pts=o.path,w=300,h=120,n=o.n,X=i=>10+i*(w-20)/(pts.length-1),Y=r=>10+(r-1)*(h-20)/Math.max(1,n-1);
    const d=pts.map((p,i)=>`${i?"L":"M"}${X(i).toFixed(1)},${Y(p.rank).toFixed(1)}`).join(" "),first=pts[0].rank,last=pts[pts.length-1].rank;
    const weeksFirst=pts.filter(p=>p.rank===1).length;
    add(`${A(`<div class="wr-k">The race</div>`,0)}<h2 class="wr-h a" style="--d:1">${first===last?`${ordinal(first)} from start to finish`:`From ${ordinal(first)} to ${ordinal(last)}`}</h2>
      ${A(`<svg class="wr-race" viewBox="0 0 ${w} ${h+16}" role="img" aria-label="Standings place after each week">
        <line x1="10" x2="${w-10}" y1="${Y(1)}" y2="${Y(1)}"/><line x1="10" x2="${w-10}" y1="${Y(n)}" y2="${Y(n)}"/>
        <text x="${w-10}" y="${Y(1)-3}" text-anchor="end">1st</text><text x="${w-10}" y="${Y(n)+12}" text-anchor="end">${ordinal(n)}</text>
        <path d="${d}"/>${pts.map((p,i)=>`<text x="${X(i)}" y="${h+14}" text-anchor="middle">${p.wk}</text>`).join("")}</svg>`,2)}
      <div class="wr-row">${tile("Peak",ordinal(o.peak.rank),`after Week ${o.peak.wk}`,3)}${tile("Win streak",o.wStreak,"in a row",4)}${tile("Skid",o.lStreak,"in a row",5)}</div>
      ${A(`<div class="wr-quip">${weeksFirst>=3?`You sat in 1st place for ${weeksFirst} weeks. Get used to the view.`:first>=n/2&&last<=3?"Slow start, strong finish. Nobody saw it coming.":first<=3&&last>n/2?"Started hot. Then… this.":o.lStreak>=4?`${o.lStreak} straight losses at one point. We don't talk about it.`:o.wStreak>=4?`${o.wStreak} straight wins at one point. Unbearable in the group chat.`:"A season of small moves."}</div>`,6)}`);}

  if(o.left!=null||o.bench){const B=o.blunder;
    add(`${A(`<div class="wr-k">The bench</div>`,0)}
      ${A(`<div class="wr-big">${count(o.left!=null?o.left:o.bench,1)}<small>pts</small></div>`,1,"pop")}
      ${A(`<p class="wr-p">${o.left!=null?"left on your bench, compared with your best possible lineup each week.":"scored on your bench."}</p>`,2)}
      ${o.eff!=null?A(`<p class="wr-p">You started <b>${pc(o.eff)}%</b> of your best possible lineup, ${ordinal(o.effRank)} of ${o.n} in the league.</p>`,3):""}
      ${B?A(`<div class="wr-tile"><div class="k">Worst call · Week ${B.wk}</div><div class="s" style="font-size:15px;margin-top:6px">You started <b>${P(B.started)}</b> (${n1(B.sp)}) over <b>${P(B.benched)}</b> (${n1(B.bp)}).${B.cost?` That one cost you the game against ${B.opp}.`:""}</div></div>`,4):""}
      ${A(`<div class="wr-quip">${o.effRank===1?"Best lineup-setter in the league. Start/sit savant.":o.effRank===o.n?"Your bench outscored some people's starters. Allegedly.":B&&B.cost?"Ouch.":"Could've been worse. Could've been better."}</div>`,5)}`);}

  {const gem=o.gem,bon=o.bonfire;
    add(`${A(`<div class="wr-k">The waiver wire</div>`,0)}<h2 class="wr-h a" style="--d:1">${o.moves===0?"Zero moves. Zero regrets?":o.movesRank===1?`${o.moves} moves. Most in the league.`:`${o.moves} moves, ${ordinal(o.movesRank)} most active`}</h2>
      <div class="wr-row">${tile("Pickups",o.adds,"",2)}${tile("Trades",o.trades,"",3)}${tile("FAAB spent",`$${o.faab}`,o.faabRank===1?"most in the league":o.faabRank?`${ordinal(o.faabRank)} most`:"",4)}</div>
      ${gem?A(`<div class="wr-tile"><div class="k">Best pickup</div><div class="v" style="font-size:22px">${P(gem.p)}</div><div class="s">${gem.how==="waiver"?`Waivers, Week ${gem.w}${gem.bid?` for $${gem.bid}`:" for free"}`:`Free agent, Week ${gem.w}`} → ${n1(gem.pts)} starting points</div></div>`,5):""}
      ${bon&&(!gem||bon.p!==gem.p)?A(`<div class="wr-tile"><div class="k">FAAB bonfire 🔥</div><div class="v" style="font-size:22px">${P(bon.p)}</div><div class="s">$${bon.bid} for ${n1(bon.pts)} starting points${bon.pts>0?` ($${n1(bon.bid/bon.pts)} a point)`:""}</div></div>`,6):""}
      ${A(`<div class="wr-quip">${o.moves===0?"Drafted it, locked it, walked away.":o.movesRank===1?"The waiver wire has you on speed dial.":o.moves<=5?"A light touch. Very zen.":"Busy hands."}</div>`,7)}`);}

  if(o.gotAway){const G=o.gotAway;
    add(`${A(`<div class="wr-k">The one that got away</div>`,0)}<h2 class="wr-h a" style="--d:1">${P(G.p)}</h2>
      ${A(`<p class="wr-p">You dropped him in Week ${G.w}. Since then he's scored <b>${n1(G.pts)}</b> points${G.to&&G.toPts>0?`, ${n1(G.toPts)} of them in <b>${nameOf(G.to)}</b>'s starting lineup`:""}.</p>`,2)}
      ${A(`<div class="wr-quip">${G.toPts>=60?"He sends his regards.":G.pts>=60?"Somewhere, he's thriving without you.":"Honestly? Not the end of the world."}</div>`,3)}`);}

  {const T=o.tradeList;
    add(T.length?`${A(`<div class="wr-k">Trade desk</div>`,0)}<h2 class="wr-h a" style="--d:1">${o.tradeNet>0?"You won the trade market.":o.tradeNet<0?"The trade market won.":"Trades: a wash."}</h2>
      ${T.slice(0,3).map((t,i)=>A(`<div class="wr-tile"><div class="k">Week ${t.w} with ${t.with.map(nameOf).join(" & ")}</div>
        <div class="s" style="font-size:14px;margin-top:6px">Got ${t.got.map(x=>`<b>${P(x.p)}</b> (${n1(x.pts)})`).join(", ")||"nothing"}<br>Sent ${t.sent.map(x=>`<b>${P(x.p)}</b> (${n1(x.pts)})`).join(", ")||"nothing"}</div>
        <div class="v" style="font-size:18px">${sg(t.net)} pts</div></div>`,i+2)).join("")}
      ${A(`<p class="wr-p dim">Starting points each side got from the players it took, from the trade on.</p>`,5)}`
    :`${A(`<div class="wr-k">Trade desk</div>`,0)}<h2 class="wr-h a" style="--d:1">Zero trades.</h2>
      ${A(`<p class="wr-p">Commitment issues? Or just loyal? Either way, nobody fleeced you.</p>`,2)}`);}

  if(o.draft){const D=o.draft,F=D.first,st=D.steal,bu=D.bust;
    add(`${A(`<div class="wr-k">Draft day, revisited</div>`,0)}<h2 class="wr-h a" style="--d:1">${D.kept} of your ${D.count} picks are still on your roster</h2>
      ${F?A(`<p class="wr-p">First pick: <b>${P(F.p)}</b> (${cost(F,au)}), now ${ordinal(F.ptsRank)} in points among everyone drafted.</p>`,2):""}
      <div class="wr-row">${st?tile("Steal",P(st.p),`${cost(st,au)} → ${ordinal(st.ptsRank)} in points`,3):""}${bu?tile("Bust",P(bu.p),`${cost(bu,au)} → ${ordinal(bu.ptsRank)} in points`,4):""}</div>
      ${au&&D.spent?A(`<p class="wr-p dim">$${D.spent} spent at the auction.</p>`,5):""}
      ${A(`<div class="wr-quip">${D.kept/D.count<.4?"You basically drafted a new team by October.":D.kept/D.count>=.75?"Loyal to your draft. Your draft was loyal back… mostly.":"Half the draft board, half the waiver wire."}</div>`,6)}`);}

  if(o.age){add(`${A(`<div class="wr-k">Lineup age</div>`,0)}<h2 class="wr-h sm a" style="--d:1">Your starters played like they were</h2>
      ${A(`<div class="wr-big">${count(o.age,1)}<small>yrs old</small></div>`,2,"pop")}
      ${A(`<p class="wr-p">Points-weighted age of your starting lineup, ${ordinal(o.ageRank)} oldest in the league.</p>`,3)}
      ${A(`<div class="wr-quip">${o.ageRank===1?"Retirement-home energy. Respect your elders.":o.ageRank===o.n?"Daycare. Somebody check their IDs.":o.age>=28?"Seasoned veterans. Lots of knee braces.":"Young legs, fresh hamstrings."}</div>`,4)}`);}

  if(o.prev){const p=o.prev,ps=String(+L.season-1),was=p.games?(p.w+p.t/2)/p.games:0,now=o.games?(o.w+o.t/2)/o.games:0;
    add(`${A(`<div class="wr-k">Time machine</div>`,0)}<h2 class="wr-h a" style="--d:1">${p.champ?"Last year's champ.":now>was+.1?"Glow-up season.":now<was-.1?"Not quite last year.":"Same you, new season."}</h2>
      <div class="wr-row">${tile(ps,`${p.w}-${p.l}${p.t?"-"+p.t:""}`,`${p.champ?"🏆 Champion · ":""}${ordinal(p.place)} in the regular season · ${Math.round(p.pf)} pts`,2)}${tile(L.season,o.rec,`${ordinal(o.place)}${done?"":" so far"} · ${Math.round(o.pf)} pts`,3)}</div>
      ${A(`<div class="wr-quip">${p.champ&&o.place===1?"Back-to-back? Don't get comfortable.":p.champ?"Defending champ. The crown's getting heavy.":p.place>=p.n-1&&o.place<=3?"Worst to first(ish). The redemption arc is real.":now>was+.1?"Whatever you changed, keep doing it.":now<was-.1?"Last year called. It wants its wins back.":"Consistency is a skill. Allegedly."}</div>`,4)}`);}

  {const Pp=PERSONA[o.persona]||PERSONA.metronome;
    add(`${A(`<div class="wr-k">Your manager type</div>`,0)}${A(`<div class="wr-emoji">${Pp.e}</div>`,1,"pop")}
      <h2 class="wr-h a" style="--d:2">${Pp.t}</h2>${A(`<p class="wr-p">${Pp.d(o)}</p>`,3)}
      ${o.traits.length?A(`<div class="wr-traits">${o.traits.map(t=>`<span>${PERSONA[t].e} ${PERSONA[t].t}</span>`).join("")}</div>`,4):""}`);}

  if(o.twin){const t=o.twin,x=by[t.rid],sds=Object.values(by).map(v=>v.sd),msd=sds.reduce((a,b)=>a+b,0)/sds.length;
    const say=s=>({pfg:`averaged ${n1(s.a)} and ${n1(s.b)} a week`,sd:s.a>msd?"rode the boom-or-bust roller coaster":"stayed steady week to week",
      eff:`started ${pc(s.a)}% and ${pc(s.b)}% of your best lineups`,moves:`made ${s.a} and ${s.b} moves`,trades:`made ${s.a} and ${s.b} trades`,
      rb:`leaned on running backs (${Math.round(s.a*100)}% and ${Math.round(s.b*100)}% of your points)`,wr:`leaned on receivers (${Math.round(s.a*100)}% and ${Math.round(s.b*100)}% of your points)`}[s.k]);
    add(`${A(`<div class="wr-k">Your fantasy twin</div>`,0)}<h2 class="wr-h a" style="--d:1">${x?x.name:"?"}</h2>
      ${A(`<div class="wr-big" style="font-size:72px">${t.match}%<small>match</small></div>`,2,"pop")}
      ${A(`<p class="wr-p">Same habits, different team. You both ${t.shared.map(say).join(", and ")}.</p>`,3)}
      ${A(`<div class="wr-quip">${x&&x.place<o.place?`Same playbook, and they're ${ordinal(x.place)}. Just saying.`:x?`Same playbook, and you finished ahead. Bragging rights secured.`:""}</div>`,4)}`);}

  {const M=movie(o,W),mvp=o.top[0],two=o.top[1];
    add(`${A(`<div class="wr-k">Your season, the movie</div>`,0)}
      ${A(`<div class="wr-poster"><div class="pre">${nm} presents</div><div class="ttl">${esc(M.title)}</div><div class="tag">“${M.tag}”</div>
        <div class="cr">${mvp?`Starring ${P(mvp.p)}`:""}${two?` · ${P(two.p)}`:""}${o.gotAway?`<br>and ${P(o.gotAway.p)} as the one that got away`:""}</div>
        <div class="rt">Rated R for ${M.why}</div></div>`,1,"pop")}`);}

  {const ln=(k,v)=>`<div class="ln"><span>${k}</span><span>${v}</span></div>`;
    add(`${A(`<div class="wr-k">Your season receipt</div>`,0)}
      ${A(`<div class="wr-receipt"><div class="c"><b>THE ALMANAC MARKET</b><br>${esc(L.name)}<br>${L.season} · WEEKS 1–${L.thru}</div><div class="hr"></div>
        ${ln("MANAGER",nm)}<div class="hr"></div>
        ${ln("POINTS SCORED",n1(o.pf).toLocaleString())}${ln("POINTS AGAINST",n1(o.pa).toLocaleString())}
        ${o.left!=null?ln("LEFT ON BENCH",n1(o.left)):""}${ln("PICKUPS",o.adds)}${ln("TRADES",o.trades)}${ln("FAAB",`$${o.faab}`)}
        ${ln("LUCK",`${sg(o.luck)} W`)}${ln("WEEK'S TOP SCORE",`${o.highs.length}×`)}${ln(ctx.lowLabel?ctx.lowLabel.toUpperCase():"WEEK'S LOW SCORE",`${o.lows.length}×`)}
        <div class="hr"></div><div class="ln tot"><span>TOTAL</span><span>${o.rec}</span></div>${ln("PLACE",`${ordinal(o.place)} OF ${o.n}`)}
        <div class="hr"></div><div class="c">NO REFUNDS ON BAD BENCHINGS<br>THANK YOU FOR PLAYING</div><div class="bc"></div></div>`,1,"pop")}`);}

  {const Pp=PERSONA[o.persona]||PERSONA.metronome,M=movie(o,W);
    add(`<div class="wr-sum a" id="wr-sum" style="--d:0"><div class="hd"><div><div class="wr-k">${esc(L.name)} · ${L.season} Wrapped</div><div class="nm" style="margin-top:6px">${nm}</div></div><div style="font-size:40px">${Pp.e}</div></div>
      <div class="g"><div><div class="k">Record</div><div class="v">${o.rec} · ${ordinal(o.place)}</div></div><div><div class="k">Points</div><div class="v">${n1(o.pf)}</div></div>
        <div><div class="k">Manager type</div><div class="v">${Pp.t}</div></div><div><div class="k">Luck</div><div class="v">${sg(o.luck)} W</div></div>
        <div><div class="k">Top players</div><ol>${o.top.slice(0,3).map(x=>`<li>${P(x.p)}</li>`).join("")}</ol></div>
        <div><div class="k">Best week</div><div class="v">${o.best?`${n1(o.best.p)} · Wk ${o.best.wk}`:"—"}</div><div class="k" style="margin-top:12px">The movie</div><div class="v">${esc(M.title)}</div></div></div>
      <div class="wr-k" style="margin-top:14px;opacity:.7">${esc(location.host+location.pathname.replace(/index\.html$/,""))}</div></div>
      <div class="wr-acts a" style="--d:2" data-html2canvas-ignore><button type="button" data-act="save">Save image</button><button type="button" data-act="link">Copy link</button>
        <button type="button" class="alt" data-act="again">Watch again</button><button type="button" class="alt" data-act="card">Team card</button></div>`,"top");}
  return S;
}

// ---- data: the players file, transactions, the draft and last season, each fetched once per league ----
function prevP(cur){return cur._prevP=cur._prevP||(async()=>{const id=cur.lg.previous_league_id;if(!id||id==="0")return null;
  const [rosters,wb]=await Promise.all([j(`${API}/league/${id}/rosters`),j(`${API}/league/${id}/winners_bracket`).catch(()=>null)]);
  const fin=(wb||[]).find(g=>g.p===1);return {rosters,champ:fin&&fin.w!=null?fin.w:null};})().catch(()=>null);}
async function data(cur){
  const [, txs, draft, prev]=await Promise.all([playersP().catch(()=>null),txsP(cur).catch(()=>[]),draftP(cur).catch(()=>({type:null,picks:[]})),prevP(cur)]);
  const shot=SHOTGUN_LEAGUES.includes(cur.id),parlay=PARLAY_LEAGUES.includes(cur.id);
  const ctx={txs,picks:draft.picks||[],draftType:draft.type,prev,ppos:PLAYERS?ppos:null,age:p=>PLAYERS&&PLAYERS[p]&&PLAYERS[p].age||null,
    lows:shot?shotgunData().log:undefined,lowLabel:shot?"Shotguns owed":parlay?"Parlays owed":null};
  if(!PLAYERS)ctx.ppos=null;
  return ctx;
}

// ---- the player ----
let dlg=null,deck=[],at=0,who=null,moved=false;
function frame(){
  if(dlg)return dlg;
  dlg=document.createElement("dialog");dlg.id="wrapped";dlg.setAttribute("aria-label","Season Wrapped");
  dlg.innerHTML=`<div class="wr-stage" id="wr-stage"><div class="wr-bars" data-html2canvas-ignore></div>
    <div class="wr-top" data-html2canvas-ignore><span class="wr-ttl"></span><button type="button" class="wr-x" aria-label="Close">✕</button></div>
    <button type="button" class="wr-tap prev" aria-label="Previous"></button><button type="button" class="wr-tap next" aria-label="Next"></button>
    <div class="wr-slide" aria-live="polite"></div></div>`;
  document.body.append(dlg);
  dlg.querySelector(".wr-x").onclick=()=>dlg.close();
  dlg.querySelector(".wr-tap.prev").onclick=()=>{if(!moved)go(at-1);};
  dlg.querySelector(".wr-tap.next").onclick=()=>{if(!moved)go(at+1);};
  dlg.addEventListener("keydown",e=>{if(e.key==="ArrowRight"){e.preventDefault();go(at+1);}else if(e.key==="ArrowLeft"){e.preventDefault();go(at-1);}});
  // swipes: a horizontal drag of 40px or more turns the page, and doesn't also count as a tap
  let x0=null,y0=null;
  dlg.addEventListener("pointerdown",e=>{x0=e.clientX;y0=e.clientY;moved=false;});
  dlg.addEventListener("pointerup",e=>{if(x0==null)return;const dx=e.clientX-x0,dy=e.clientY-y0;x0=null;
    if(Math.abs(dx)>40&&Math.abs(dx)>Math.abs(dy)){moved=true;go(at+(dx<0?1:-1));setTimeout(()=>moved=false,0);}});
  dlg.addEventListener("click",e=>{const b=e.target.closest("[data-act]");if(b)act(b.dataset.act,b);});
  return dlg;
}
function go(i){
  if(!deck.length)return;
  if(i>=deck.length){if(at===deck.length-1)return;i=deck.length-1;}
  at=Math.max(0,i);const s=deck[at],c=PAL[at%PAL.length],st=dlg.querySelector("#wr-stage");
  st.style.setProperty("--a",c[0]);st.style.setProperty("--b",c[1]);
  dlg.querySelector(".wr-bars").innerHTML=deck.map((_,k)=>`<i class="${k<at?"done":k===at?"now":""}"></i>`).join("");
  const el=dlg.querySelector(".wr-slide");el.className="wr-slide "+(s.cls||"");el.innerHTML=s.html;
  dlg.querySelector(".wr-tap.next").hidden=at===deck.length-1;dlg.querySelector(".wr-tap.prev").hidden=at===0;
  countUp(el);
}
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
  frame();who=name;deck=[];at=0;const cur=CUR;
  dlg.querySelector(".wr-ttl").textContent=`${Core.unesc(name)} · ${cur.lg.season} Wrapped`;
  dlg.querySelector(".wr-bars").innerHTML="";dlg.querySelector(".wr-tap.next").hidden=true;dlg.querySelector(".wr-tap.prev").hidden=true;
  const el=dlg.querySelector(".wr-slide");el.className="wr-slide";el.innerHTML=`<div class="wr-load"><span class="spin"></span>Wrapping up ${name}'s season…</div>`;
  if(!dlg.open)dlg.showModal();
  if(!cur._completed.length){el.innerHTML=`<div class="wr-load">No finished weeks yet. Check back after Week 1.</div>`;return;}
  try{
    if(!cur._wrapped){const ctx=await data(cur);cur._wrapped={W:Core.seasonWrapped(cur,ctx),ctx};}
    if(cur!==CUR||who!==name||!dlg.open)return;
    const {W,ctx}=cur._wrapped,rid=Object.keys(W.byRid).find(r=>W.byRid[r].name===name);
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
