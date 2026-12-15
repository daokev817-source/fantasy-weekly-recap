#!/usr/bin/env node
/* ============================================================
   Season Wrapped roasts  (runs on GitHub Actions, right after the weekly dispatch)
   - Loads each league from Sleeper and computes every manager's Season Wrapped with the
     same lib/almanac-core.js the site uses
   - Asks the Claude API for one short roast per manager, built only on those numbers
   - Writes dispatches/<leagueId>/roasts.json, which the site shows as "The Almanac's verdict"
   Requires env:  ANTHROPIC_API_KEY
   Config:        dispatch.config.json (same model and leagues as the dispatch)
   Optional env:  ONLY_LEAGUE=<id>   FORCE=1 (rewrite this week's roasts)
   ============================================================ */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { Core, API, j, buildCUR, wrappedContext } from "./sleeper-league.mjs";

const KEY = process.env.ANTHROPIC_API_KEY;
const cfg = JSON.parse(await readFile(new URL("../dispatch.config.json", import.meta.url), "utf8"));
const MODEL = cfg.model || "claude-sonnet-5-5";
const ONLY = process.env.ONLY_LEAGUE || "";
const n1 = (x) => Math.round(x * 10) / 10;
const ord = (n) => { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
// the persona titles the site shows (lib/wrapped.js)
const TYPE = { juggernaut: "The Juggernaut", tinkerer: "The Tinkerer", couch: "Set It & Forget It", dealer: "The Wheeler-Dealer",
  whisperer: "The Lineup Whisperer", benchwarmer: "Bench Royalty", horseshoe: "Horseshoe Merchant", snakebit: "Snakebitten",
  rollercoaster: "Boom or Bust", metronome: "Mr. Reliable", spender: "The Big Spender" };

// One line of facts per manager, from the same numbers their Wrapped shows.
export function roastBrief(W, CUR, pname) {
  const name = (rid) => Core.unesc((W.byRid[rid] || {}).name || CUR.rName[rid] || "?");
  return Object.values(W.byRid).sort((a, b) => a.place - b.place).map(o => {
    const f = [`${o.rec}, ${ord(o.place)} of ${o.n}`, `${n1(o.pf)} pts (${ord(o.pfRank)} most)`, `luck ${o.luck >= 0 ? "+" : ""}${n1(o.luck)} wins`,
      `type: ${TYPE[o.persona] || o.persona}`];
    if (o.top[0]) f.push(`MVP ${pname(o.top[0].p)} ${n1(o.top[0].pts)}`);
    if (o.best) f.push(`best week ${n1(o.best.p)} (wk ${o.best.wk})`);
    if (o.worst) f.push(`worst week ${n1(o.worst.p)} (wk ${o.worst.wk})`);
    if (o.heartbreak) f.push(`lost by ${n1(-o.heartbreak.margin)} to ${o.heartbreak.opp} in wk ${o.heartbreak.wk}`);
    if (o.left != null) f.push(`${n1(o.left)} pts left on bench, ${ord(o.effRank)} of ${o.n} at setting lineups`);
    if (o.blunder) f.push(`worst call: started ${pname(o.blunder.started)} (${n1(o.blunder.sp)}) over ${pname(o.blunder.benched)} (${n1(o.blunder.bp)}) in wk ${o.blunder.wk}${o.blunder.cost ? ", cost the game" : ""}`);
    f.push(`${o.adds} pickups, ${o.trades} trades, $${o.faab} FAAB`);
    if (o.gem) f.push(`best pickup ${pname(o.gem.p)} (${n1(o.gem.pts)} starting pts)`);
    if (o.bonfire) f.push(`FAAB bonfire: $${o.bonfire.bid} on ${pname(o.bonfire.p)}, ${o.bonfire.starts} starts, ${n1(o.bonfire.pts)} pts${o.bonfire.cut != null ? `, cut wk ${o.bonfire.cut}` : ""}`);
    if (o.gotAway) f.push(`dropped ${pname(o.gotAway.p)} wk ${o.gotAway.w}, he scored ${n1(o.gotAway.pts)} after${o.gotAway.to ? ` (${n1(o.gotAway.toPts)} for ${name(o.gotAway.to)})` : ""}`);
    if (o.torched && o.torched.pts >= 25) f.push(`torched by ${pname(o.torched.p)} for ${n1(o.torched.pts)} in wk ${o.torched.wk}${o.torched.cost ? ", cost the game" : ""}`);
    if (o.quit) f.push(`kept starting ${pname(o.quit.p)}: ${o.quit.starts} starts, ${n1(o.quit.avg)} a start`);
    if (o.tradeList.length) f.push(`trades net ${o.tradeNet >= 0 ? "+" : ""}${n1(o.tradeNet)} starting pts`);
    const D = o.draft;
    if (D && D.bust) f.push(`draft bust ${pname(D.bust.p)} (${ord(D.bust.ptsRank)} in pts among drafted)`);
    if (D && D.regret) f.push(`drafted ${pname(D.regret.mine.p)} (${n1(D.regret.mine.pts)}) right before ${name(D.regret.alt.rid)} took ${pname(D.regret.alt.p)} (${n1(D.regret.alt.pts)})`);
    if (o.lows.length) f.push(`week's lowest score ${o.lows.length}x`);
    if (o.prev) f.push(`last season ${o.prev.w}-${o.prev.l}${o.prev.champ ? ", won the title" : `, ${ord(o.prev.place)}`}`);
    if (o.kryptonite && o.kryptonite.l > o.kryptonite.w) f.push(`${name(o.kryptonite.rid)} outscored them ${o.kryptonite.l} of ${o.weeks} weeks`);
    return `- ${Core.unesc(o.name)}: ${f.join("; ")}`;
  }).join("\n");
}

const SYSTEM = `You write "The Almanac's verdict": a short roast of one manager, the last card of their Season Wrapped (a Spotify Wrapped-style recap of their fantasy football season). The readers are a private league of friends who have known each other for years and love roasting each other.

RULES:
- One roast per manager: 2 or 3 sentences, at most 50 words. Speak to them as "you".
- Build each roast on that manager's own numbers. Pick the one or two most damning or funniest facts and land a punchline. Don't recite stats.
- Be savage and genuinely funny: hot takes, nicknames, overblown comparisons. A winning season still gets roasted, just from a different angle.
- Use ONLY the names and numbers given. Never invent players, scores, trades or history.
- The one line you never cross: no slurs and no jokes about anyone's race, religion, sexuality, gender, disability, or real life outside fantasy football.
- Return ONLY a JSON object mapping each manager's exact name to their roast. No markdown, no code fences, nothing else.`;

async function callModel(content) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 6000, system: SYSTEM, messages: [{ role: "user", content }] })
  });
  if (!res.ok) throw new Error("Anthropic API " + res.status + ": " + (await res.text()).slice(0, 300));
  const d = await res.json();
  return { text: (d.content || []).map(c => c.text || "").join(""), stop: d.stop_reason };
}
// The model's JSON, kept only for managers in the league and only as plain text. A reply that isn't clean JSON
// (cut off, or with stray text) still gives up every complete "name": "roast" pair in it.
export function parseRoasts(text, names) {
  const a = text.indexOf("{"), b = text.lastIndexOf("}");
  let raw = null;
  if (a >= 0 && b > a) try { raw = JSON.parse(text.slice(a, b + 1)); } catch (e) { /* fall back to pairs */ }
  if (!raw) { raw = {}; for (const m of text.matchAll(/"((?:[^"\\]|\\.)+)"\s*:\s*"((?:[^"\\]|\\.)*)"/g)) { try { raw[JSON.parse(`"${m[1]}"`)] = JSON.parse(`"${m[2]}"`); } catch (e) { /* skip */ } } }
  if (!Object.keys(raw).length) throw new Error("no roasts in the reply");
  const out = {};
  names.forEach(nm => { const v = raw[nm]; if (typeof v === "string" && v.trim()) out[nm] = v.trim().replace(/\s+/g, " ").slice(0, 400); });
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!KEY) { console.error("Missing ANTHROPIC_API_KEY"); process.exit(1); }
  let PLAYERS = null;
  try { PLAYERS = await j(`${API}/players/nfl`); } catch (e) { console.warn("players file unavailable; using ids"); }
  const pname = (p) => Core.nameOf(PLAYERS, p);
  let wrote = 0;
  for (const L of cfg.leagues || []) {
    if (ONLY && L.id !== ONLY) continue;
    try {
      const CUR = await buildCUR(L.id);
      if (!CUR._completed.length) { console.log(`${L.name}: no completed weeks yet, skipping.`); continue; }
      const week = CUR._completed[CUR._completed.length - 1], season = String(CUR.lg.season);
      const outPath = new URL(`../dispatches/${L.id}/roasts.json`, import.meta.url);
      if (existsSync(outPath) && !process.env.FORCE) {
        const old = JSON.parse(await readFile(outPath, "utf8"));
        if (String(old.season) === season && old.week === week) { console.log(`${L.name}: week ${week} roasts already written, skipping (FORCE=1 to redo).`); continue; }
      }
      const W = Core.seasonWrapped(CUR, await wrappedContext(CUR, PLAYERS));
      const names = Object.values(W.byRid).map(o => Core.unesc(o.name));
      let brief = `LEAGUE: ${CUR.lg.name} | ${season} | through Week ${week}\n\nMANAGERS:\n${roastBrief(W, CUR, pname)}`;
      if (L.context) brief += `\n\nLEAGUE LORE (real context you may use):\n${L.context}`;
      const ask = `Write the verdict for every manager below. Exact names as JSON keys:\n${JSON.stringify(names)}\n\n${brief}`;
      let roasts = {};
      for (let attempt = 1; attempt <= 2 && !Object.keys(roasts).length; attempt++) {
        const reply = await callModel(attempt === 1 ? ask : ask + "\n\nReply with the JSON object only, nothing before or after it.");
        try { roasts = parseRoasts(reply.text, names); }
        catch (e) { console.warn(`${L.name}: attempt ${attempt} unusable (${e.message}, stop: ${reply.stop}). Reply began: ${reply.text.slice(0, 300).replace(/\s+/g, " ")}`); }
      }
      if (!Object.keys(roasts).length) { console.log(`${L.name}: model returned no usable roasts, skipping.`); continue; }
      await mkdir(new URL(`../dispatches/${L.id}/`, import.meta.url), { recursive: true });
      await writeFile(outPath, JSON.stringify({ season, week, model: MODEL, generated: new Date().toISOString(), roasts }, null, 1) + "\n", "utf8");
      console.log(`${L.name}: wrote ${Object.keys(roasts).length} roasts for week ${week}`);
      wrote++;
    } catch (e) {
      console.error(`${L.name}: FAILED — ${e.message}`);
    }
  }
  console.log(`\nDone. Wrote roasts for ${wrote} league(s).`);
  if (process.env.GITHUB_OUTPUT) await writeFile(process.env.GITHUB_OUTPUT, `roasts=${wrote}\n`, { flag: "a" });
}
