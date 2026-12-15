// Loading a league from Sleeper the way index.html's load() does, shared by the GitHub Actions scripts
// (generate-dispatch.mjs, generate-roasts.mjs) so every number matches the site.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
export const Core = require("../lib/almanac-core.js");
export const API = "https://api.sleeper.app/v1";
export const j = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(u + " -> " + r.status); return r.json(); };

// The same CUR object index.html builds in load(), after compute().
export async function buildCUR(id) {
  const [lg, users, rosters, state] = await Promise.all([
    j(`${API}/league/${id}`), j(`${API}/league/${id}/users`),
    j(`${API}/league/${id}/rosters`), j(`${API}/state/nfl`).catch(() => null)]);
  const rName = Core.teamNames(users, rosters);
  const pwk = (lg.settings && lg.settings.playoff_week_start) || 15;
  const all = await Promise.all(Array.from({ length: pwk - 1 }, (_, i) => j(`${API}/league/${id}/matchups/${i + 1}`).catch(() => null)));
  const { weeks, sched, upcoming, upWeek } = Core.splitWeeks(lg, state, all);
  // the brackets and the playoff weeks, for the playoff recaps
  const [wb, lb, po] = await Promise.all([
    j(`${API}/league/${id}/winners_bracket`).catch(() => null), j(`${API}/league/${id}/losers_bracket`).catch(() => null),
    Promise.all(Core.playoffWeekList(lg).map(w => j(`${API}/league/${id}/matchups/${w}`).catch(() => null)))]);
  const poWeeks = {};
  Core.playoffWeekList(lg).forEach((w, i) => { if (po[i] && po[i].length) poWeeks[w] = po[i]; });
  const CUR = { lg, rName, rosters, weeks, sched, upcoming, upWeek, pwk, id, state, wb, lb, poWeeks };
  const { T, games, completed } = Core.compute(CUR);
  CUR._T = T; CUR._games = games; CUR._completed = completed;
  CUR._power = [...T].sort(Core.byPower);
  CUR._move = Core.powerMoves(CUR, CUR._power, completed);
  CUR.toilet = await toiletBowl(lg, lb, poWeeks);
  return CUR;
}

// Does the losers bracket send its losers on (a toilet bowl)? This season's results tell; before any are in,
// last season's do; with neither, assume it does. The same rule index.html uses.
export async function toiletBowl(lg, lb, poWeeks) {
  const pwk = lg.settings.playoff_week_start || 15;
  const now = Core.advancesLoser(lb, poWeeks, lg, pwk); if (now !== null) return now;
  const prev = lg.previous_league_id; if (!prev || prev === "0") return true;
  try {
    const [plg, plb] = await Promise.all([j(`${API}/league/${prev}`), j(`${API}/league/${prev}/losers_bracket`)]);
    const ws = Core.playoffWeekList(plg), wk = {};
    (await Promise.all(ws.map(w => j(`${API}/league/${prev}/matchups/${w}`).catch(() => null)))).forEach((m, i) => { if (m) wk[ws[i]] = m; });
    const v = Core.advancesLoser(plb, wk, plg, plg.settings.playoff_week_start || 15); return v === null ? true : v;
  } catch (e) { return true; }
}

// The playoffs as they stand, with a league's house format (dispatch.config.json "playoffs.placeholder") applied.
export function playoffsNow(CUR, L) {
  const swap = Core.playoffSwap(CUR, CUR.wb, L && L.playoffs && L.playoffs.placeholder);
  return Core.playoffPicture(CUR, { final: (w) => Core.isFinal(CUR.lg, CUR.state, w), toilet: CUR.toilet, swap });
}

// Everything Core.seasonWrapped reads besides CUR: the player file, transactions, the draft and last season.
export async function wrappedContext(CUR, PLAYERS) {
  const id = CUR.id;
  const txs = await Promise.all(Array.from({ length: 18 }, (_, i) => j(`${API}/league/${id}/transactions/${i + 1}`).catch(() => [])));
  let picks = [], draftType = null;
  try { const d = (await j(`${API}/league/${id}/drafts`))[0]; if (d) { draftType = d.type; picks = await j(`${API}/draft/${d.draft_id}/picks`); } } catch (e) { /* no draft */ }
  let prev = null;
  const pid = CUR.lg.previous_league_id;
  if (pid && pid !== "0") try {
    const [rosters, wb] = await Promise.all([j(`${API}/league/${pid}/rosters`), j(`${API}/league/${pid}/winners_bracket`).catch(() => null)]);
    const fin = (wb || []).find(g => g.p === 1);
    prev = { rosters, champ: fin && fin.w != null ? fin.w : null };
  } catch (e) { /* no last season */ }
  return { txs, picks, draftType, prev, ppos: PLAYERS ? (p => Core.positionOf(PLAYERS, p)) : null };
}
