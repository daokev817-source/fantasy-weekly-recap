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
import { Core, API, j, buildCUR, wrappedContext } from "./sleeper-league.mjs";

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

async function callModel(messages, system = SYSTEM) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 4096, system, messages })
  });
  if (!res.ok) throw new Error("Anthropic API " + res.status + ": " + (await res.text()).slice(0, 300));
  const d = await res.json();
  return { text: (d.content || []).map(c => c.text || "").join(""), stop: d.stop_reason };
}
async function writeDispatch(dataBrief, finale) {
  const system = finale ? SYSTEM_FINALE : SYSTEM;
  const messages = [{ role: "user", content: (finale ? "Write the season finale edition from this data:\n\n" : "Write this week's dispatch story column from this data:\n\n") + dataBrief }];
  let full = "";
  const stops = [];
  // keep going until the column ends on a finished paragraph: a reply can stop short for reasons other than length
  for (let i = 0; i < 4; i++) {
    const { text, stop } = await callModel(messages, system);
    full += text; stops.push(stop);
    const finished = /<\/(p|h3)>\s*$/.test(full.replace(/```\s*$/, "").trim());
    if (finished && stop !== "max_tokens") break;
    messages.push({ role: "assistant", content: text });
    messages.push({ role: "user", content: `Continue from exactly where you stopped. Do not repeat any text. Finish the piece cleanly with ${finale ? "your title pick and a bold prediction" : "a forward look at next week"}.` });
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
    const week = CUR._completed[CUR._completed.length - 1];
    const outPath = new URL(`../dispatches/${L.id}/wk${week}.html`, import.meta.url);
    if (existsSync(outPath) && !process.env.FORCE) { console.log(`${L.name}: wk${week} already exists, skipping (FORCE=1 to overwrite).`); continue; }
    const tops = Core.topPerformances(CUR.weeks).map(t => ({ pl: Core.nameOf(PLAYERS, t.p), tm: CUR.rName[t.rid], wk: t.wk, pts: t.pts }));
    // the week that just finished closed the regular season: the column becomes the season review and playoff preview
    const finale = week === CUR.pwk - 1;
    let dataBrief = brief(CUR, tops);
    if (finale) dataBrief += "\n\n" + await finaleBrief(CUR, L, PLAYERS);
    if (L.context) dataBrief += `\n\nLEAGUE LORE (real context — weave it in and lean into it):\n${L.context}`;
    const html = await writeDispatch(dataBrief, finale);
    if (!html) { console.log(`${L.name}: model returned empty, skipping.`); continue; }
    await mkdir(new URL(`../dispatches/${L.id}/`, import.meta.url), { recursive: true });
    await writeFile(outPath, html + "\n", "utf8");
    console.log(`${L.name}: wrote dispatches/${L.id}/wk${week}.html (${html.length} chars)${finale ? ", the season finale" : ""}`);
    wrote++;
  } catch (e) {
    console.error(`${L.name}: FAILED — ${e.message}`);
  }
}
console.log(`\nDone. Wrote ${wrote} dispatch file(s).`);
if (process.env.GITHUB_OUTPUT) await writeFile(process.env.GITHUB_OUTPUT, `wrote=${wrote}\n`, { flag: "a" });
