#!/usr/bin/env node
/* ============================================================
   Weekly dispatch generator  (runs on GitHub Actions)
   - Pulls each league live from Sleeper (GitHub runners CAN reach it)
   - REUSES lib/almanac-core.js so every number matches the site and the PDF
   - Asks the Claude API to write the story column in the Almanac voice
   - Writes dispatches/<leagueId>/wk<week>.html  (index.html swaps it into the
     Dispatch tab's story column; the headline, tiles and sidebar stay live)
   Requires env:  ANTHROPIC_API_KEY
   Config:        dispatch.config.json  { "model": "...", "leagues": [{id,name}] }; "dispatch": false on a
                  league skips its column (it still gets Season Wrapped roasts)
   Optional env:  ONLY_LEAGUE=<id>   FORCE=1 (overwrite an existing week)
   ============================================================ */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { Core, API, j, buildCUR, wrappedContext, playoffsNow } from "./sleeper-league.mjs";

const KEY = process.env.ANTHROPIC_API_KEY;
if (!KEY) { console.error("Missing ANTHROPIC_API_KEY"); process.exit(1); }
const cfg = JSON.parse(await readFile(new URL("../dispatch.config.json", import.meta.url), "utf8"));
const MODEL = cfg.model || "claude-sonnet-5-5";
const LEAGUES = cfg.leagues || [];
const ONLY = process.env.ONLY_LEAGUE || "";
const n1 = (x) => Math.round(x * 10) / 10;

function brief(CUR, tops) {
  const { lg } = CUR, T = CUR._T, P = CUR._power, comp = CUR._completed, wk = comp[comp.length - 1];
  const rec = (t) => Core.recstr(t);
  const byRec = [...T].sort(Core.byRec);
  const byLuck = [...T].sort((a, b) => Core.luckWins(b) - Core.luckWins(a));
  const { unbeaten, winless } = Core.unbeatenWinless(T);
  const { top, heart, blow, close } = Core.gameHighs(CUR._games);
  const lo = Core.weeklyLows(CUR).find(x => x.wk === wk), hi = Core.weeklyHighs(CUR).find(x => x.wk === wk);
  const L = [];
  L.push(`LEAGUE: ${lg.name} | ${lg.season} | ${lg.total_rosters} teams | through Week ${wk}`);
  L.push(`\nSTANDINGS (record, PF, PA, all-play W-L, luck = wins above/below what the scores earned):`);
  byRec.forEach((t, i) => L.push(`${i + 1}. ${t.name}: ${rec(t)}, PF ${n1(t.pf)}, PA ${n1(t.pa)}, all-play ${t.aw}-${t.al}, luck ${n1(Core.luckWins(t))}`));
  L.push(`\nPOWER (by all-play, true strength): ${P.map((t, i) => `${i + 1}.${t.name}`).join("  ")}`);
  const movers = Object.entries(CUR._move).filter(([, d]) => d !== 0).sort((a, b) => b[1] - a[1]);
  if (movers.length) L.push(`MOVERS vs last week: ${movers.map(([n, d]) => `${n} ${d > 0 ? "+" + d : d}`).join(", ")}`);
  const lk = byLuck[0], rb = byLuck[byLuck.length - 1];
  L.push(`\nLUCKIEST: ${lk.name} (${rec(lk)}, all-play ${lk.aw}-${lk.al}, ${n1(Core.luckWins(lk))} wins above earned)`);
  L.push(`MOST ROBBED: ${rb.name} (${rec(rb)}, all-play ${rb.aw}-${rb.al}, ${n1(Core.luckWins(rb))})`);
  if (unbeaten.length) L.push(`UNBEATEN: ${unbeaten.map(t => t.name + " " + rec(t)).join(", ")}`);
  if (winless.length) L.push(`WINLESS: ${winless.map(t => t.name + " " + rec(t)).join(", ")}`);
  if (top) L.push(`\nSEASON HIGH: ${top.hi} ${n1(top.hip)} (wk ${top.wk})`);
  if (blow) L.push(`BIGGEST BLOWOUT: ${blow.hi} ${n1(blow.hip)} over ${blow.lo} ${n1(blow.lop)} (wk ${blow.wk})`);
  if (heart) L.push(`WORST BAD BEAT: ${heart.lo} scored ${n1(heart.lop)} and still lost to ${heart.hi} (wk ${heart.wk})`);
  if (close) L.push(`CLOSEST GAME: ${close.hi} ${n1(close.hip)}-${n1(close.lop)} ${close.lo} (wk ${close.wk})`);
  if (hi) L.push(`WEEK ${wk} HIGH: ${hi.names.join(" & ")} ${n1(hi.p)}`);
  if (lo) L.push(`WEEK ${wk} LOW: ${lo.names.join(" & ")} ${n1(lo.p)}`);
  if (tops && tops.length) L.push(`\nTOP PERFORMERS (season, 30+ pt starts): ${tops.slice(0, 6).map(t => `${t.pl} (${t.tm}) ${n1(t.pts)} in wk${t.wk}`).join(" · ")}`);
  if (CUR.upcoming && CUR.upcoming.length) {
    const bm = {}; CUR.upcoming.forEach(x => { (bm[x.matchup_id] = bm[x.matchup_id] || []).push(x); });
    const pairs = []; for (const k in bm) { const [a, b] = bm[k]; if (a && b) pairs.push(`${CUR.rName[a.roster_id]} vs ${CUR.rName[b.roster_id]}`); }
    if (pairs.length) L.push(`\nUPCOMING Week ${CUR.upWeek}: ${pairs.join(" | ")}`);
  }
  return L.join("\n");
}

const SYSTEM = `You write the main story column of "The League Almanac" front page — a weekly fantasy football dispatch read by the managers of a private league who have known each other for years. The page already shows the week's headline and the stat tiles ABOVE your column, so don't just re-announce the top score — dive into the storylines with a take. Your job is to ENTERTAIN and STIR THE POT: a column people screenshot into the group chat and argue about. Think Bill Simmons running a roast.

VOICE:
- Be genuinely funny. Bits, running gags, nicknames, callbacks, overblown metaphors, hot takes.
- Weave the numbers INTO jokes and storylines. Never recite a stat line like a box score. Every number should serve a jab, a bit, or an argument.
- Take sides. Declare frauds, anoint victims, pick fights. Call people out BY NAME and dare them to prove you wrong.
- Go for the jugular. This is a group of adults who love roasting each other — be savage, be merciless, let it fly. If one manager's week is a train wreck, spend the column on them. No need to be even-handed.
- Vary sentence length. Land jokes on short punchy lines. One devastating burn beats three mild ones.

HARD RULES:
- Return ONLY an HTML fragment for the story column: <h3> subheads (funny titles, not "Standings") and <p> paragraphs, <b> for emphasis. No <html>/<head>/<style>, no markdown, no code fences, no outer <article> wrapper.
- 6 to 9 paragraphs under 3-4 <h3> segments. Go in depth. ALWAYS finish cleanly; never stop mid-sentence. End with a forward look at next week and a dare or prediction.
- FRESH EVERY WEEK: build the column around what is genuinely new and notable in THIS week's results — the week's blowup, the week's bad beat, the week's collapse, a standings shakeup, a new frontrunner or free-faller. Do not retread the same evergreen storyline every week; a running gag is fine as a quick callback, never the week's headline twice.
- Use ONLY the REAL names and REAL numbers from the data. Never invent players, scores, injuries, trades, or history you weren't given.
- The luck gap (record vs all-play) is your best comedy material — lucky frauds with shiny records, unlucky victims getting robbed. Name the riser, the faller, and the cellar team.
- Trash talk: no holds barred on fantasy football — lineup decisions, draft reaches, bad beats, cowardly matchups. The ONE line you never cross: no slurs and no jokes built on someone's race, religion, sexuality, gender, or disability. Everything else is fair game.
- If a "LEAGUE LORE" section is provided, treat it as true real-world background you MAY use when it fits this week's story — a quick, well-placed reference, not a mandate. Never force it as the headline, and never make it the lead two weeks running; this week's actual results come first.

Output the HTML fragment and nothing else.`;

// ---- the season finale: the week that just finished was the last regular-season week, and the bracket is set ----
const ord = (n) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const pc = (x) => Math.round((x || 0) * 100) + "%";
export async function finaleBrief(CUR, L, PLAYERS) {
  const id = CUR.id, T = CUR._T, wk = CUR._completed[CUR._completed.length - 1], u = Core.unesc;
  const pname = (p) => Core.nameOf(PLAYERS, p);
  const [wb, lb] = await Promise.all([j(`${API}/league/${id}/winners_bracket`).catch(() => null), j(`${API}/league/${id}/losers_bracket`).catch(() => null)]);
  const byRec = [...T].sort(Core.byRec), seed = {};
  byRec.forEach((t, i) => seed[t.rid] = i + 1);
  const team = (rid) => T.find(t => String(t.rid) === String(rid));
  const name = (rid) => (team(rid) || {}).name || CUR.rName[rid] || "?";
  const tag = (rid) => `#${seed[rid]} ${name(rid)}`;
  const po = L.playoffs || {};
  // A manager who quit can hold a bracket slot without a lineup: his game is a walkover, and the lowest seed in
  // Sleeper's field, whose slot he takes, misses the playoffs.
  const ph = po.placeholder ? T.find(t => u(t.name).toLowerCase().includes(String(po.placeholder).toLowerCase())) : null;
  const B = Array.isArray(wb) ? wb.map(g => ({ ...g })) : [];
  let cut = null;
  if (ph && B.length && !B.some(g => String(g.t1) === String(ph.rid) || String(g.t2) === String(ph.rid))) {
    cut = B.flatMap(g => [g.t1, g.t2]).filter(x => x != null).sort((a, b) => seed[b] - seed[a])[0];
    B.forEach(g => { if (String(g.t1) === String(cut)) g.t1 = ph.rid; if (String(g.t2) === String(cut)) g.t2 = ph.rid; });
  }
  const walk = ph ? [ph.rid] : [];
  const inField = new Set(B.flatMap(g => [g.t1, g.t2]).filter(x => x != null).map(String));
  if (ph) inField.delete(String(ph.rid));
  const rounds = B.length ? Math.max(...B.map(g => g.r)) : 0;
  const odds = Core.bracketOdds(CUR, B, { walkover: walk, seed: CUR.lg.season + id });
  const chance = {}; Core.bracketChances(CUR, B).forEach(g => chance[g.m] = g.p);
  const form = (t) => { const g = t.log.slice(-4); return `last ${g.length}: ${g.map(x => x.res).join("")}, ${n1(g.reduce((a, x) => a + x.p, 0) / Math.max(1, g.length))} a week`; };
  const line = (t) => `${Core.recstr(t)}, PF ${n1(t.pf)}, all-play ${t.aw}-${t.al}, luck ${n1(Core.luckWins(t))}, ${form(t)}`;
  const O = [];
  O.push(`SPECIAL EDITION: SEASON FINALE. Week ${wk} was the last week of the regular season. The playoffs run Weeks ${CUR.pwk}-${CUR.pwk + rounds - 1} (${rounds} rounds) with ${inField.size} teams.`);
  if (po.note) O.push(`FORMAT NOTE (follow exactly): ${po.note}`);
  O.push(`\nFINAL REGULAR-SEASON STANDINGS (seed: record, PF, PA, all-play, luck):`);
  byRec.forEach((t, i) => O.push(`#${i + 1} ${t.name}: ${Core.recstr(t)}, PF ${n1(t.pf)}, PA ${n1(t.pa)}, all-play ${t.aw}-${t.al}, luck ${n1(Core.luckWins(t))} -> ${inField.has(String(t.rid)) ? "PLAYOFFS" : ph && String(t.rid) === String(ph.rid) ? "quit (holds a bracket slot, no lineup)" : "eliminated"}`));
  const inOrder = byRec.filter(t => inField.has(String(t.rid))), last = inOrder[inOrder.length - 1];
  const firstOut = byRec.find(t => !inField.has(String(t.rid)) && (!ph || String(t.rid) !== String(ph.rid)));
  if (last && firstOut) {
    const same = last.w === firstOut.w && last.l === firstOut.l;
    O.push(`BUBBLE: last team in ${tag(last.rid)} (${Core.recstr(last)}, PF ${n1(last.pf)}); first team out ${tag(firstOut.rid)} (${Core.recstr(firstOut)}, PF ${n1(firstOut.pf)})${same ? `: same record, decided on points by ${n1(last.pf - firstOut.pf)}` : ""}${cut && String(cut) === String(firstOut.rid) ? " (squeezed out by the format above)" : ""}`);
  }
  const fin = (CUR._games || []).filter(g => g.wk === wk);
  if (fin.length) O.push(`\nWEEK ${wk} (FINAL REGULAR-SEASON WEEK) RESULTS: ${fin.map(g => `${g.hi} ${n1(g.hip)}-${n1(g.lop)} ${g.lo}`).join(" | ")}`);
  O.push(`\nPLAYOFF ROUND 1 (Week ${CUR.pwk}):`);
  B.filter(g => g.r === 1).forEach(g => {
    const a = team(g.t1), b = team(g.t2);
    if (!a || !b) return;
    if (ph && (String(a.rid) === String(ph.rid) || String(b.rid) === String(ph.rid))) {
      const real = String(a.rid) === String(ph.rid) ? b : a;
      O.push(`- ${tag(real.rid)} (${line(real)}) vs ${ph.name}: ${ph.name} quit and sets no lineup, so this is a walkover, a bye in all but name.`);
      return;
    }
    const met = a.log.filter(x => x.opp === b.name).map(x => `wk ${x.wk}: ${a.name} ${n1(x.p)}-${n1(x.op)} ${b.name}`);
    const p = chance[g.m];
    O.push(`- ${tag(a.rid)} (${line(a)}) vs ${tag(b.rid)} (${line(b)}). ${met.length ? "Met this season: " + met.join("; ") + "." : "Didn't meet this season."}${p != null ? ` Model: ${a.name} ${pc(p)} to win.` : ""}`);
  });
  // a bye: in round 2 without playing in round 1
  const r1ids = (Bk) => new Set(Bk.filter(g => g.r === 1).flatMap(g => [g.t1, g.t2]).filter(x => x != null).map(String));
  const playR1 = r1ids(B);
  const byes = [...new Set(B.filter(g => g.r === 2).flatMap(g => [g.t1, g.t2]).filter(x => x != null && !playR1.has(String(x)) && (!ph || String(x) !== String(ph.rid))))];
  byes.forEach(rid => { const g = B.find(x => x.r === 2 && (String(x.t1) === String(rid) || String(x.t2) === String(rid))), f = g && (g.t1_from || g.t2_from), src = f && B.find(x => x.m === (f.w || f.l));
    O.push(`- BYE: ${tag(rid)} (${line(team(rid))}) sits out Week ${CUR.pwk} and plays the ${f && f.l ? "loser" : "winner"} of ${src ? `${tag(src.t1)} vs ${tag(src.t2)}` : "a first-round game"} in Week ${CUR.pwk + 1}.`); });
  const ranked = Object.entries(odds).filter(([rid]) => inField.has(String(rid))).sort((a, b) => b[1].title - a[1].title);
  if (ranked.length) O.push(`TITLE ODDS (the bracket simulated 20,000 times with season ratings): ${ranked.map(([rid, x]) => `${name(rid)} ${pc(x.title)} (final ${pc(x.final)})`).join(", ")}`);
  // the toilet bowl: losers move on when the worst teams start in round 2
  const out = byRec.filter(t => !inField.has(String(t.rid)) && (!ph || String(t.rid) !== String(ph.rid)));
  if (Array.isArray(lb) && lb.length && !ph) {
    const lr1 = r1ids(lb), r1 = lb.filter(g => g.r === 1 && g.t1 != null && g.t2 != null);
    const r2 = [...new Set(lb.filter(g => g.r === 2).flatMap(g => [g.t1, g.t2]).filter(x => x != null && !lr1.has(String(x))))];
    const toilet = r2.length && r1.length && Math.min(...r2.map(x => seed[x])) > Math.max(...r1.flatMap(g => [seed[g.t1], seed[g.t2]]));
    O.push(`\n${toilet ? "TOILET BOWL (the LOSER of each game moves on; the loser of the final finishes dead last)" : "CONSOLATION BRACKET"} Week ${CUR.pwk}: ${r1.map(g => `${tag(g.t1)} vs ${tag(g.t2)}`).join(" | ")}${r2.length ? `. ${r2.map(tag).join(" and ")} start in round 2.` : ""}`);
  } else if (out.length) O.push(`\nTOILET BOWL TEAMS (matchups not set yet): ${out.map(t => `${tag(t.rid)} ${Core.recstr(t)}`).join(", ")}`);
  // awards, from the same numbers as everyone's Season Wrapped
  const ctx = await wrappedContext(CUR, PLAYERS);
  if (ph) ctx.lows = Core.weeklyLows(CUR, new Set([String(ph.rid)]));
  const W = Core.seasonWrapped(CUR, ctx), M = Object.values(W.byRid), au = W.league.auction;
  const top = (f) => M.filter(o => f(o) != null).sort((a, b) => f(b) - f(a))[0];
  const cost = (d) => au && d.amt != null ? `$${d.amt}` : `round ${d.rd} (pick ${d.no})`;
  const A = [];
  let o = top(o => o.top[0] && o.top[0].pts); if (o) A.push(`Season MVP: ${pname(o.top[0].p)} for ${o.name}, ${n1(o.top[0].pts)} starting points (${pc(o.top[0].share)} of that team's)`);
  o = top(o => o.gem && o.gem.pts); if (o) A.push(`Pickup of the year: ${o.name} got ${pname(o.gem.p)} off ${o.gem.how === "waiver" ? "waivers" : "free agency"} in wk ${o.gem.w}${o.gem.bid ? ` for $${o.gem.bid}` : ""}: ${n1(o.gem.pts)} starting points`);
  o = top(o => o.bonfire && o.bonfire.bid); if (o) A.push(`FAAB bonfire: ${o.name} paid $${o.bonfire.bid} for ${pname(o.bonfire.p)}: ${o.bonfire.starts} starts, ${n1(o.bonfire.pts)} points${o.bonfire.cut != null ? `, cut in wk ${o.bonfire.cut}` : ""}`);
  o = top(o => o.gotAway && o.gotAway.pts); if (o) A.push(`The one that got away: ${o.name} dropped ${pname(o.gotAway.p)} in wk ${o.gotAway.w}; he scored ${n1(o.gotAway.pts)} after${o.gotAway.to ? `, ${n1(o.gotAway.toPts)} of them starting for ${name(o.gotAway.to)}` : ""}`);
  o = top(o => o.blunder && o.blunder.diff + (o.blunder.cost ? 1000 : 0)); if (o) A.push(`Worst start/sit call: ${o.name} started ${pname(o.blunder.started)} (${n1(o.blunder.sp)}) over ${pname(o.blunder.benched)} (${n1(o.blunder.bp)}) in wk ${o.blunder.wk}${o.blunder.cost ? ", which cost the game" : ""}`);
  const eff = M.filter(x => x.eff != null).sort((a, b) => b.eff - a.eff);
  if (eff.length) A.push(`Best lineup setter: ${eff[0].name} (${pc(eff[0].eff)} of the best possible); worst: ${eff[eff.length - 1].name} (${pc(eff[eff.length - 1].eff)}, ${n1(eff[eff.length - 1].left)} points left on the bench)`);
  const mv = [...M].sort((a, b) => b.moves - a.moves);
  A.push(`Most active: ${mv[0].name} (${mv[0].adds} pickups, ${mv[0].trades} trades, $${mv[0].faab} FAAB); least: ${mv[mv.length - 1].name} (${mv[mv.length - 1].moves} moves)`);
  o = top(o => o.draft && o.draft.steal && o.draft.steal.costRank - o.draft.steal.ptsRank); if (o) A.push(`Steal of the draft: ${o.name} took ${pname(o.draft.steal.p)} at ${cost(o.draft.steal)}; he finished ${ord(o.draft.steal.ptsRank)} in points among everyone drafted`);
  o = top(o => o.draft && o.draft.bust && o.draft.bust.ptsRank - o.draft.bust.costRank); if (o) A.push(`Bust of the draft: ${o.name} took ${pname(o.draft.bust.p)} at ${cost(o.draft.bust)}; he finished ${ord(o.draft.bust.ptsRank)} in points among everyone drafted`);
  o = top(o => o.draft && o.draft.regret && o.draft.regret.gap); if (o) { const g = o.draft.regret; A.push(`Draft regret: ${o.name} took ${pname(g.mine.p)} (${n1(g.mine.pts)} pts) at ${cost(g.mine)}; ${name(g.alt.rid)} got ${pname(g.alt.p)} (${n1(g.alt.pts)} pts) at ${cost(g.alt)}`); }
  o = top(o => o.torched && o.torched.pts); if (o) A.push(`Opposing player of the year: ${pname(o.torched.p)} scored ${n1(o.torched.pts)} for ${o.torched.opp} against ${o.name} in wk ${o.torched.wk}${o.torched.cost ? ", deciding the game" : ""}`);
  o = top(o => o.quit && o.quit.starts * (o.quit.slotAvg - o.quit.avg)); if (o) A.push(`The guy they couldn't quit: ${o.name} started ${pname(o.quit.p)} ${o.quit.starts} times at ${n1(o.quit.avg)} a start (their other starters averaged ${n1(o.quit.slotAvg)})`);
  o = top(o => o.wStreak); if (o) A.push(`Longest win streak: ${o.name}, ${o.wStreak} straight`);
  o = top(o => o.lStreak); if (o) A.push(`Longest losing streak: ${o.name}, ${o.lStreak} straight`);
  const lowMax = Math.max(...M.map(x => x.lows.length));
  if (lowMax > 0) A.push(`Most weeks with the league's lowest score: ${M.filter(x => x.lows.length === lowMax).map(x => x.name).join(", ")} (${lowMax})`);
  o = top(o => o.kryptonite && o.kryptonite.l); if (o) A.push(`Most one-sided all-play matchup: ${name(o.kryptonite.rid)} outscored ${o.name} in ${o.kryptonite.l} of ${o.weeks} weeks`);
  O.push(`\nAWARDS DATA (pick the funniest):\n${A.map(x => "- " + x).join("\n")}`);
  return O.join("\n");
}

const VOICE = SYSTEM.slice(SYSTEM.indexOf("VOICE:"), SYSTEM.indexOf("HARD RULES:")).trim();
const SYSTEM_FINALE = `You write the SEASON FINALE edition of "The League Almanac" front page, a fantasy football dispatch read by the managers of a private league who have known each other for years. The regular season just ended and the playoff bracket is set. Stat tiles sit above your column. This is the biggest column of the year: crown the regular season, hand out the awards, convict the frauds, and set the table for the playoffs.

${VOICE}

STRUCTURE (<h3> subheads with funny titles, in this order):
1. THE REGULAR SEASON IN REVIEW (2 or 3 paragraphs): the story of the whole season, not just the last week. Who ran the league, who faked it (the luck numbers), who collapsed, who got robbed, and how the bubble was decided.
2. THE AWARDS (one short <p> per award, 6 to 9 of them, each opening with the award's name in <b>): pick the funniest from the AWARDS DATA and land a joke on each.
3. THE PLAYOFF PICTURE (one paragraph per first-round matchup, plus one for the teams on a bye): who has the edge and why, the odds, a pick, a dare. Name the team that just missed.
4. THE TOILET BOWL (1 or 2 paragraphs): roast the eliminated teams and what's at stake down there.
5. Close with your title pick (you may disagree with the odds) and one bold prediction.

HARD RULES:
- Return ONLY an HTML fragment: <h3> subheads and <p> paragraphs, <b> for emphasis. No <html>/<head>/<style>, no lists, no markdown, no code fences, no outer wrapper.
- 14 to 20 paragraphs. Go in depth and ALWAYS finish cleanly; never stop mid-sentence.
- Use ONLY the REAL names, numbers, matchups and odds in the data. Never invent players, scores, injuries, trades, history, prizes or punishments you weren't given. If a FORMAT NOTE explains a special playoff arrangement, follow it exactly.
- The luck gap (record vs all-play) is your best comedy material.
- Trash talk: no holds barred on fantasy football. The ONE line you never cross: no slurs and no jokes built on someone's race, religion, sexuality, gender, or disability. Everything else is fair game.
- If a "LEAGUE LORE" section is provided, treat it as true background you MAY use where it fits.

Output the HTML fragment and nothing else.`;

// ---- the playoffs: a recap of each finished playoff week, and a championship edition once the title is decided ----
export function playoffBrief(CUR, L, PLAYERS, PO, week, lastColumn) {
  const T = CUR._T, S = String, n = (x) => x == null ? "?" : n1(x);
  const byRec = [...T].sort(Core.byRec), seed = {};
  byRec.forEach((t, i) => seed[S(t.rid)] = i + 1);
  const team = (rid) => T.find(t => S(t.rid) === S(rid));
  const name = (rid) => (team(rid) || {}).name || CUR.rName[rid] || "?";
  const tag = (rid) => `#${seed[S(rid)]} ${name(rid)}`;
  const ph = PO.ph;   // the manager who quit and holds a slot, if any
  const po = L.playoffs || {}, rate = Core.ratingsNow(CUR), R = PO.rounds, champMode = PO.champ != null && week === PO.doneWeek;
  const ppos = (p) => Core.positionOf(PLAYERS, p), pname = (p) => Core.nameOf(PLAYERS, p);
  // a team's lineup over a game's weeks: starters and bench by points, what it scored, and its best possible score
  const lineup = (rid, wks) => {
    const pts = {}, st = new Set();
    let act = 0, opt = 0;
    for (const w of wks) {
      const x = (CUR.poWeeks[w] || []).find(y => S(y.roster_id) === S(rid)); if (!x) continue;
      const pp = x.players_points || {};
      (x.starters || []).forEach(p => { if (p && p !== "0") st.add(p); });
      for (const p in pp) pts[p] = (pts[p] || 0) + (pp[p] || 0);
      act += x.points || 0;
      opt += Math.max(x.points || 0, PLAYERS && CUR.lg.roster_positions ? Core.bestLineup(CUR.lg.roster_positions, pp, ppos) : 0);
    }
    const rows = Object.keys(pts).map(p => ({ p, pts: pts[p], st: st.has(p) })).sort((a, b) => b.pts - a.pts);
    return { act, opt, starters: rows.filter(r => r.st), bench: rows.filter(r => !r.st) };
  };
  const label = (g, losers) => {
    if (!losers) {
      if (g.p === 1) return "CHAMPIONSHIP";
      if (g.p) return `${ord(g.p)}-PLACE GAME`;
      return R - g.r === 1 ? "SEMIFINAL" : R - g.r === 2 ? "QUARTERFINAL" : `ROUND ${g.r}`;
    }
    if (!CUR.toilet) return g.p ? `consolation ${ord((CUR.lg.settings.playoff_teams || 6) + g.p)}-place game` : `consolation round ${g.r}`;
    return g.p === 1 ? "TOILET BOWL FINAL (the team that loses it finishes dead last)" : g.p ? "toilet bowl placement game" : `toilet bowl round ${g.r}`;
  };
  const star = (u) => u.starters.slice(0, 2).map(r => `${pname(r.p)} ${n(r.pts)}`).join(", ");
  const benchNote = (u) => { const b = u.bench.find(r => r.pts > 0); return b ? `best bench player ${pname(b.p)} ${n(b.pts)}; best possible lineup ${n(u.opt)}` : `best possible lineup ${n(u.opt)}`; };
  const runOf = (rid) => PO.wb.filter(g => g.done && g.wk <= week && (S(g.t1) === S(rid) || S(g.t2) === S(rid)))
    .map(g => g.wo ? `wk ${g.wk} walkover` : `wk ${g.wk} ${S(g.win) === S(rid) ? "W" : "L"} ${n(S(g.t1) === S(rid) ? g.s1 : g.s2)}-${n(S(g.t1) === S(rid) ? g.s2 : g.s1)} vs ${name(S(g.t1) === S(rid) ? g.t2 : g.t1)}`).join("; ");
  const met = (a, b) => { const ta = team(a); return ta ? ta.log.filter(x => x.opp === name(b)).map(x => `wk ${x.wk}: ${name(a)} ${n(x.p)}-${n(x.op)} ${name(b)}`) : []; };
  const gameLine = (g, losers) => {
    const lab = label(g, losers);
    if (g.wo) {
      const real = ph != null && S(g.t1) === S(ph) ? g.t2 : g.t1, sc = S(g.t1) === S(real) ? g.s1 : g.s2;
      return `- ${lab}: ${tag(real)} advanced on a walkover: ${name(ph)} quit and set no lineup, so this was no win over anybody.${sc != null ? ` (${name(real)} scored ${n(sc)} anyway.)` : ""}`;
    }
    const W = g.win, Lo = S(W) === S(g.t1) ? g.t2 : g.t1, ws = S(W) === S(g.t1) ? g.s1 : g.s2, ls = S(W) === S(g.t1) ? g.s2 : g.s1;
    const uw = lineup(W, g.wks), ul = lineup(Lo, g.wks), pre = rate ? Core.CONF((rate[W] || 0) - (rate[Lo] || 0)) : null;
    let t = `- ${lab}: ${tag(W)} ${n(ws)} beat ${tag(Lo)} ${n(ls)} (margin ${n(ws - ls)}).`;
    if (pre != null) t += ` Pre-game model: ${name(W)} ${pc(pre)}${pre < 0.45 ? " (an UPSET)" : ""}.`;
    t += ` ${name(W)} stars: ${star(uw)}. ${name(Lo)} stars: ${star(ul)}. ${name(Lo)}: ${benchNote(ul)}${ul.opt > ws ? " (that lineup would have WON)" : ""}.`;
    if (losers && CUR.toilet && !g.p) t += ` ${name(g.w)} lost, so ${name(g.w)} moves on toward last place; ${name(g.l)} escapes.`;
    const h = met(W, Lo); if (h.length) t += ` Regular season: ${h.join("; ")}.`;
    return t;
  };
  const O = [];
  const thisWb = PO.wb.filter(g => g.wk === week && g.done), thisLb = PO.lb.filter(g => g.wk === week && g.done);
  const roundOf = Math.max(...thisWb.map(g => g.r));
  O.push(champMode
    ? `SPECIAL EDITION: THE CHAMPIONSHIP. Week ${week} was the last week of the playoffs. The season is over.`
    : `PLAYOFF EDITION: Week ${week} was playoff round ${roundOf} of ${R}${R - roundOf === 1 ? " (the semifinals)" : R - roundOf === 2 ? " (the quarterfinals)" : ""}. ${PO.alive.length} teams can still win the title.`);
  if (po.note) O.push(`FORMAT NOTE (follow exactly): ${po.note}`);
  O.push(`\nSEEDS (regular-season finish, record, PF, all-play, luck): ${byRec.map((t, i) => `#${i + 1} ${t.name} ${Core.recstr(t)}, PF ${n1(t.pf)}, all-play ${t.aw}-${t.al}, luck ${n1(Core.luckWins(t))}`).join(" | ")}`);
  O.push(`\nTHIS WEEK IN THE WINNERS BRACKET (Week ${week}):`);
  [...thisWb].sort((a, b) => (PO.path.has(b.m) ? 1 : 0) - (PO.path.has(a.m) ? 1 : 0) || (a.p || 0) - (b.p || 0) || a.m - b.m).forEach(g => O.push(gameLine(g, false)));
  const out = thisWb.filter(g => PO.path.has(g.m) && g.l != null && (ph == null || S(g.l) !== S(ph)));
  if (out.length && !champMode) O.push(`KNOCKED OUT OF TITLE CONTENTION THIS WEEK: ${out.map(g => `${tag(g.l)} (playoff run: ${runOf(g.l)})`).join(" | ")}`);
  const ran = [...PO.wb, ...PO.lb].filter(g => g.done && g.wk === week && !g.wo).flatMap(g => [{ rid: g.t1, p: g.s1 }, { rid: g.t2, p: g.s2 }]).filter(x => x.p != null);
  if (ran.length) {
    const hi = ran.reduce((a, b) => b.p > a.p ? b : a), lo = ran.reduce((a, b) => b.p < a.p ? b : a);
    O.push(`WEEK ${week} HIGH among teams that played: ${name(hi.rid)} ${n(hi.p)}. LOW: ${name(lo.rid)} ${n(lo.p)}.`);
  }
  if (champMode) {
    const fin = PO.wb.find(g => g.p === 1), u = lineup(PO.champ, fin.wks);
    O.push(`\nCHAMPION: ${tag(PO.champ)} (${Core.recstr(team(PO.champ))} in the regular season, luck ${n1(Core.luckWins(team(PO.champ)))}). Playoff run: ${runOf(PO.champ)}. Title-game stars: ${star(u)}.`);
    O.push(`RUNNER-UP: ${tag(PO.runnerUp)}. Playoff run: ${runOf(PO.runnerUp)}.`);
    const place = {}; PO.wb.filter(g => g.p && g.done).forEach(g => { place[g.p] = g.w; place[g.p + 1] = g.l; });
    const podium = Object.keys(place).map(Number).sort((a, b) => a - b).filter(k => ph == null || S(place[k]) !== S(ph));
    if (podium.length) O.push(`FINAL PLACES (winners bracket): ${podium.map(k => `${ord(k)} ${name(place[k])}`).join(", ")}`);
    const one = byRec[0];
    O.push(`THE REGULAR-SEASON 1 SEED: ${one.name} (${Core.recstr(one)}) finished ${S(PO.champ) === S(one.rid) ? "as champion" : Object.keys(place).find(k => S(place[k]) === S(one.rid)) ? ord(+Object.keys(place).find(k => S(place[k]) === S(one.rid))) : "outside the top places"}.`);
  } else {
    const next = PO.wb.filter(g => !g.done && PO.path.has(g.m) && g.t1 != null && g.t2 != null);
    if (next.length) {
      const ch = {}; Core.bracketChances(CUR, PO.wb).forEach(g => ch[g.m] = g);
      O.push(`\nNEXT UP IN THE TITLE HUNT (Week ${week + 1}):`);
      next.forEach(g => {
        if (g.wo) { const real = S(g.t1) === S(ph) ? g.t2 : g.t1; O.push(`- ${label(g)}: ${tag(real)} vs ${name(ph)}, who quit: a walkover.`); return; }
        const c = ch[g.m], h = met(g.t1, g.t2);
        O.push(`- ${label(g)}: ${tag(g.t1)} (playoff run: ${runOf(g.t1) || "bye"}) vs ${tag(g.t2)} (playoff run: ${runOf(g.t2) || "bye"}).${c ? ` Model: ${name(g.t1)} ${pc(c.p)} to win.` : ""}${h.length ? ` Regular season: ${h.join("; ")}.` : " Didn't meet in the regular season."}`);
      });
      const odds = Core.bracketOdds(CUR, PO.wb, { walkover: ph != null ? [ph] : [], seed: CUR.lg.season + CUR.id + week });
      const ranked = Object.entries(odds).filter(([t, o]) => o.title > 0 && (ph == null || S(t) !== S(ph))).sort((a, b) => b[1].title - a[1].title);
      if (ranked.length) O.push(`TITLE ODDS NOW (the rest of the bracket simulated 20,000 times with season ratings): ${ranked.map(([t, o]) => `${name(t)} ${pc(o.title)}`).join(", ")}`);
    }
    const place = PO.wb.filter(g => !g.done && g.p && g.p !== 1 && g.t1 != null && g.t2 != null);
    if (place.length) O.push(`NEXT WEEK'S PLACEMENT GAMES: ${place.map(g => g.wo ? `${label(g)}: ${name(S(g.t1) === S(ph) ? g.t2 : g.t1)} wins by walkover over ${name(ph)}` : `${label(g)}: ${name(g.t1)} vs ${name(g.t2)}`).join(" | ")}`);
  }
  if (thisLb.length) {
    O.push(`\n${CUR.toilet ? "TOILET BOWL" : "CONSOLATION BRACKET"} THIS WEEK:`);
    thisLb.forEach(g => O.push(gameLine(g, true)));
  }
  if (PO.last != null) O.push(`LAST PLACE (lost the toilet bowl final): ${tag(PO.last)}.`);
  else if (CUR.toilet) {
    const nx = PO.lb.filter(g => !g.done && g.t1 != null && g.t2 != null);
    if (nx.length) O.push(`NEXT IN THE TOILET BOWL: ${nx.map(g => `${label(g, true)}: ${name(g.t1)} vs ${name(g.t2)}`).join(" | ")}`);
  }
  if (lastColumn) O.push(`\nLAST WEEK'S COLUMN (you wrote it; its picks and predictions are on the record):\n${lastColumn}`);
  return O.join("\n");
}

const PLAYOFF_RULES = `HARD RULES:
- Return ONLY an HTML fragment: <h3> subheads and <p> paragraphs, <b> for emphasis. No <html>/<head>/<style>, no lists, no markdown, no code fences, no outer wrapper.
- 9 to 14 paragraphs. Go in depth and ALWAYS finish cleanly; never stop mid-sentence.
- Use ONLY the REAL names, numbers, matchups and odds in the data. Never invent players, scores, injuries, trades, history, prizes or punishments you weren't given. If a FORMAT NOTE explains a special playoff arrangement, follow it exactly.
- A team that advanced on a walkover beat nobody: never credit it with a win over the manager who quit.
- House rules in LEAGUE LORE (a punishment for the week's low score, say) describe the regular season. Joke about one if you like, but never say someone owes it for a playoff week unless the lore says the rule runs through the playoffs.
- Trash talk: no holds barred on fantasy football. The ONE line you never cross: no slurs and no jokes built on someone's race, religion, sexuality, gender, or disability. Everything else is fair game.

Output the HTML fragment and nothing else.`;
const SYSTEM_PLAYOFF = `You write the PLAYOFF edition of "The League Almanac" front page, a fantasy football dispatch read by the managers of a private league who have known each other for years. A playoff round just finished. Stat tiles and the bracket sit beside your column. Write it like the morning after a playoff game: the winners get the parade, the knocked-out get the eulogy.

${VOICE}

STRUCTURE (<h3> subheads with funny titles, in this order):
1. THE ROUND (one paragraph per winners-bracket game, title games first; placement games can share one paragraph): what happened and why, from the scores, the stars, the benches and the pre-game odds. Upsets and lineups that would have won get the loudest treatment. Give every team knocked out of title contention a send-off.
2. THE RECEIPTS (1 paragraph): hold last week's column to its picks and predictions. Gloat where it was right and eat crow where it was wrong, naming the pick. Skip this section if no last week's column is given.
3. WHAT'S NEXT (one paragraph per next-round title game): the edge, the odds, the head-to-head, a pick, a dare.
4. THE TOILET BOWL (1 or 2 paragraphs): this week's results down there and who is closest to finishing last.
5. Close with your updated title pick and one bold prediction for next week.

${PLAYOFF_RULES}`;
const SYSTEM_CHAMPION = `You write the CHAMPIONSHIP edition of "The League Almanac" front page, a fantasy football dispatch read by the managers of a private league who have known each other for years. The title game just finished and the season is over. Stat tiles and the bracket sit beside your column. This is the last word on the season.

${VOICE}

STRUCTURE (<h3> subheads with funny titles, in this order):
1. THE CHAMPION (2 or 3 paragraphs): the title game, the run that got them here and the players who did it. Give them their flowers, then one parting shot.
2. THE REST OF THE PODIUM (1 or 2 paragraphs): the runner-up's heartbreak and the other placement games.
3. THE RECEIPTS (1 paragraph): last week's column's picks and predictions against what happened. Gloat or eat crow. Skip this section if no last week's column is given.
4. DEAD LAST (1 or 2 paragraphs): the toilet bowl and whoever finished last. If no last place is given, roast the bottom of the seeds instead.
5. THE EPITAPH (1 or 2 paragraphs): the whole season in a few lines, then send the league into the offseason with a dare for next year.

${PLAYOFF_RULES}`;
const EDITIONS = {
  weekly: { system: SYSTEM, ask: "Write this week's dispatch story column from this data:", end: "a forward look at next week" },
  finale: { system: SYSTEM_FINALE, ask: "Write the season finale edition from this data:", end: "your title pick and a bold prediction" },
  playoff: { system: SYSTEM_PLAYOFF, ask: "Write this week's playoff edition from this data:", end: "your updated title pick and a bold prediction" },
  champion: { system: SYSTEM_CHAMPION, ask: "Write the championship edition from this data:", end: "the season's epitaph" }
};
// last week's column as plain text, so this week's can hold it to its picks
export function columnText(html) {
  return String(html || "").replace(/<h3>/g, "\n").replace(/<\/h3>/g, ":").replace(/<\/p>/g, "\n").replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{2,}/g, "\n").trim();
}

async function callModel(messages, system = SYSTEM) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 8000, system, messages })
  });
  if (!res.ok) throw new Error("Anthropic API " + res.status + ": " + (await res.text()).slice(0, 300));
  const d = await res.json();
  return { text: (d.content || []).map(c => c.text || "").join(""), stop: d.stop_reason };
}
async function writeDispatch(dataBrief, edition) {
  const E = EDITIONS[edition] || EDITIONS.weekly, system = E.system;
  const messages = [{ role: "user", content: E.ask + "\n\n" + dataBrief }];
  let full = "";
  const stops = [];
  // keep going until the column ends on a finished paragraph: a reply can stop short for reasons other than length
  for (let i = 0; i < 4; i++) {
    const { text, stop } = await callModel(messages, system);
    full += text; stops.push(stop);
    const finished = /<\/(p|h3)>\s*$/.test(full.replace(/```\s*$/, "").trim());
    if (finished && stop !== "max_tokens") break;
    messages.push({ role: "assistant", content: text });
    messages.push({ role: "user", content: `Continue from exactly where you stopped. Do not repeat any text. Finish the piece cleanly with ${E.end}.` });
  }
  console.log(`  model stop reasons: ${stops.join(", ")}`);
  const html = full.replace(/^```html\s*/i, "").replace(/```\s*$/, "").trim();
  if (!/<\/(p|h3)>$/.test(html)) throw new Error(`column still unfinished after ${stops.length} tries (${stops.join(", ")}); not saving it`);
  return html;
}

let wrote = 0, PLAYERS = null;
try { PLAYERS = await j(`${API}/players/nfl`); } catch (e) { /* flavor only: names fall back to ids */ }
for (const L of LEAGUES) {
  if (ONLY && L.id !== ONLY) continue;
  if (L.dispatch === false) continue; // a roast-only league: Season Wrapped roasts, no weekly column
  try {
    const CUR = await buildCUR(L.id);
    if (!CUR._completed.length) { console.log(`${L.name}: no completed weeks yet, skipping.`); continue; }
    // the newest finished week: a playoff week once one is done, otherwise the last regular-season week
    const PO = playoffsNow(CUR, L);
    let week = CUR._completed[CUR._completed.length - 1], edition = week === CUR.pwk - 1 ? "finale" : "weekly";
    if (PO.doneWeek != null) { week = PO.doneWeek; edition = PO.champ != null ? "champion" : "playoff"; }
    const outPath = new URL(`../dispatches/${L.id}/wk${week}.html`, import.meta.url);
    if (existsSync(outPath) && !process.env.FORCE) { console.log(`${L.name}: wk${week} already exists, skipping (FORCE=1 to overwrite).`); continue; }
    let dataBrief;
    if (edition === "playoff" || edition === "champion") {
      const prev = new URL(`../dispatches/${L.id}/wk${week - 1}.html`, import.meta.url);
      const last = existsSync(prev) ? columnText(await readFile(prev, "utf8")) : "";
      dataBrief = playoffBrief(CUR, L, PLAYERS, PO, week, last);
    } else {
      const tops = Core.topPerformances(CUR.weeks).map(t => ({ pl: Core.nameOf(PLAYERS, t.p), tm: CUR.rName[t.rid], wk: t.wk, pts: t.pts }));
      dataBrief = brief(CUR, tops);
      // the week that just finished closed the regular season: the column becomes the season review and playoff preview
      if (edition === "finale") dataBrief += "\n\n" + await finaleBrief(CUR, L, PLAYERS);
    }
    if (L.context) dataBrief += `\n\nLEAGUE LORE (real context — weave it in and lean into it):\n${L.context}`;
    const html = await writeDispatch(dataBrief, edition);
    if (!html) { console.log(`${L.name}: model returned empty, skipping.`); continue; }
    await mkdir(new URL(`../dispatches/${L.id}/`, import.meta.url), { recursive: true });
    await writeFile(outPath, html + "\n", "utf8");
    console.log(`${L.name}: wrote dispatches/${L.id}/wk${week}.html (${html.length} chars), ${edition} edition`);
    wrote++;
  } catch (e) {
    console.error(`${L.name}: FAILED — ${e.message}`);
  }
}
console.log(`\nDone. Wrote ${wrote} dispatch file(s).`);
if (process.env.GITHUB_OUTPUT) await writeFile(process.env.GITHUB_OUTPUT, `wrote=${wrote}\n`, { flag: "a" });
