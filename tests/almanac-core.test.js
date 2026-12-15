import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";

// the module is a plain script (so index.html can load it with <script src>), so load it the CommonJS way
const Core = createRequire(import.meta.url)("../lib/almanac-core.js");

// Four teams, three finished weeks, two scheduled. Every expected number below is worked out by hand:
//   wk1  A 120 - B 100   C  90 - D 110
//   wk2  A 130 - C  95   B 105 - D 105 (tie)
//   wk3  A 140 - D  80   B  99 - C 101
// Records A 3-0, B 0-2-1, C 1-2, D 1-1-1. All-play A 9-0, B 3-5, C 2-7, D 3-5.
const m = (roster_id, matchup_id, points) => ({ roster_id, matchup_id, points });
const WEEKS = [
  [m(1, 1, 120), m(2, 1, 100), m(3, 2, 90), m(4, 2, 110)],
  [m(1, 1, 130), m(3, 1, 95), m(2, 2, 105), m(4, 2, 105)],
  [m(1, 1, 140), m(4, 1, 80), m(2, 2, 99), m(3, 2, 101)],
  [m(1, 1, 0), m(2, 1, 0), m(3, 2, 0), m(4, 2, 0)],
  [m(1, 1, 0), m(3, 1, 0), m(2, 2, 0), m(4, 2, 0)],
];
const users = ["A", "B", "C", "D"].map((n, i) => ({ user_id: `u${i + 1}`, display_name: n }));
const rosters = [1, 2, 3, 4].map(r => ({ roster_id: r, owner_id: `u${r}`, settings: {} }));

function league() {
  const lg = { league_id: "123", season: "2026", settings: { playoff_week_start: 6, playoff_teams: 2 }, roster_positions: ["QB", "RB", "WR", "FLEX", "BN"] };
  const state = { season: "2026", season_type: "regular", week: 4 };
  const CUR = { lg, rName: Core.teamNames(users, rosters), rosters, ...Core.splitWeeks(lg, state, WEEKS), pwk: 6, id: lg.league_id };
  const { T, games, completed } = Core.compute(CUR);
  Object.assign(CUR, { _T: T, _games: games, _completed: completed });
  return CUR;
}
const team = (CUR, name) => CUR._T.find(t => t.name === name);

describe("names", () => {
  it("escapes once and unescapes back", () => {
    expect(Core.esc('A&B <"x">')).toBe("A&amp;B &lt;&quot;x&quot;&gt;");
    expect(Core.unesc(Core.esc('A&B <"x">'))).toBe('A&B <"x">');
  });
  it("names rosters by display name, then username, then roster number", () => {
    const names = Core.teamNames(
      [{ user_id: "a", display_name: "Tom & Jerry" }, { user_id: "b", username: "bob" }],
      [{ roster_id: 1, owner_id: "a" }, { roster_id: 2, owner_id: "b" }, { roster_id: 3, owner_id: null }]);
    expect(names).toEqual({ 1: "Tom &amp; Jerry", 2: "bob", 3: "Team 3" });
  });
});

describe("weeks", () => {
  it("treats weeks before Sleeper's current week as final", () => {
    const lg = { season: "2026" }, state = { season: "2026", season_type: "regular", week: 5 };
    expect(Core.isFinal(lg, state, 4)).toBe(true);
    expect(Core.isFinal(lg, state, 5)).toBe(false);
    expect(Core.isFinal({ season: "2025" }, state, 12)).toBe(true);
  });
  it("splits finished weeks from the schedule at the first unfinished week", () => {
    const CUR = league();
    expect(Object.keys(CUR.weeks).map(Number)).toEqual([1, 2, 3]);
    expect(CUR.upWeek).toBe(4);
    expect(Object.keys(CUR.sched).map(Number)).toEqual([4, 5]);
  });
  it("keeps a final week with no points yet in the schedule", () => {
    const { weeks, upWeek } = Core.splitWeeks({ season: "2026" }, { season: "2026", season_type: "regular", week: 9 }, [WEEKS[0], WEEKS[3]]);
    expect(Object.keys(weeks)).toEqual(["1"]);
    expect(upWeek).toBe(2);
  });
});

describe("compute", () => {
  const CUR = league();
  it("builds records, points and all-play", () => {
    expect(["A", "B", "C", "D"].map(n => Core.recstr(team(CUR, n)))).toEqual(["3-0", "0-2-1", "1-2", "1-1-1"]);
    expect(team(CUR, "A")).toMatchObject({ pf: 390, pa: 275, aw: 9, al: 0, appct: 1 });
    expect(team(CUR, "B")).toMatchObject({ pf: 304, pa: 326, aw: 3, al: 5, appct: 0.375 });
    expect(team(CUR, "C")).toMatchObject({ aw: 2, al: 7 });
  });
  it("measures luck as wins minus the wins the scores earned", () => {
    expect(Core.luckWins(team(CUR, "A"))).toBe(0);
    expect(Core.luckWins(team(CUR, "B"))).toBeCloseTo(0.5 - 0.375 * 3);
    expect(Core.luckWins(team(CUR, "C"))).toBeCloseTo(1 - (2 / 9) * 3);
  });
  it("lists every game winner first", () => {
    expect(CUR._games).toHaveLength(6);
    expect(CUR._games[0]).toEqual({ wk: 1, hi: "A", lo: "B", hip: 120, lop: 100 });
  });
});

describe("power board and standings", () => {
  const CUR = league();
  const power = [...CUR._T].sort(Core.byPower);
  it("orders power by all-play, then points", () => {
    expect(power.map(t => t.name)).toEqual(["A", "B", "D", "C"]);
  });
  it("orders standings by win %, then points", () => {
    expect([...CUR._T].sort(Core.byRec).map(t => t.name)).toEqual(["A", "D", "C", "B"]);
  });
  it("moves teams against the board one week earlier", () => {
    // after week 2 the board was A, D (3-1 all-play), B, C
    expect(Core.powerMoves(CUR, power, CUR._completed)).toEqual({ A: 0, B: 1, D: -1, C: 0 });
  });
});

describe("the model", () => {
  const CUR = league();
  it("gives an even game 50% and the stronger team more", () => {
    expect(Core.CONF(0)).toBeCloseTo(0.5);
    const { rate } = Core.strengthThrough(CUR, 3);
    expect(rate[1]).toBeGreaterThan(rate[3]);
  });
  it("picks the matchup of the week by combined all-play and closeness", () => {
    const pairs = Core.matchupPairs(CUR);
    expect(pairs.map(p => [p.a, p.b])).toEqual([["A", "B"], ["C", "D"]]);
    expect(pairs[0].pa).toBeGreaterThan(0.5);
    expect(Core.spotlight(CUR._T, pairs)).toMatchObject({ a: "A", b: "B" });
  });
  it("grades its own past picks, skipping week 1", () => {
    // week 2: A over C (hit), B-D tie (not graded); week 3: A over D (hit), B over C (miss, C won 101-99)
    expect(Core.pickRecord(CUR)).toMatchObject({ correct: 2, total: 3 });
  });
  it("posts next week's picks favorite first", () => {
    const up = Core.upcomingPicks(CUR);
    expect(up.week).toBe(4);
    expect(up.picks[0]).toMatchObject({ fav: "A", dog: "B" });
  });
});

describe("playoff odds", () => {
  it("is seeded, so the same week always gives the same odds", () => {
    expect(Core.rng("1389331035040260096:4")()).toBe(0.39919281634502113);
    expect(Core.playoffOdds(league())).toEqual(Core.playoffOdds(league()));
  });
  it("adds up: two playoff spots, one 1 seed, one champion per simulated season", () => {
    const odds = Core.playoffOdds(league());
    const sum = k => odds.reduce((a, o) => a + o[k], 0);
    expect(sum("playoff")).toBeCloseTo(2);
    expect(sum("top")).toBeCloseTo(1);
    expect(sum("title")).toBeCloseTo(1);
    expect(odds.find(o => o.name === "A").title).toBe(Math.max(...odds.map(o => o.title)));
  });
  it("spots override changes how many teams make it", () => {
    const odds = Core.playoffOdds(league(), { spots: 3 });
    expect(odds.reduce((a, o) => a + o.playoff, 0)).toBeCloseTo(3);
  });
  it("eliminates a team: forced out of contention, zero playoff/1-seed/title odds, spots still fill", () => {
    const L = league();
    const aIdx = L._T.findIndex(t => t.name === "A"); // A is the strongest team
    const odds = Core.playoffOdds(L, { elim: new Set([aIdx]) });
    const A = odds.find(o => o.name === "A");
    expect(A.playoff).toBe(0);
    expect(A.top).toBe(0);
    expect(A.title).toBe(0);
    expect(odds.reduce((a, o) => a + o.playoff, 0)).toBeCloseTo(2); // the two spots still get filled
    expect(odds.reduce((a, o) => a + o.title, 0)).toBeCloseTo(1);
  });
});

describe("coach ratings", () => {
  const ppos = p => ({ q: "QB", r: "RB", w: "WR" })[p[0]];
  it("fills strict slots before the flex", () => {
    const pp = { q1: 20, q2: 25, r1: 10, r2: 8, w1: 15, w2: 12 };
    expect(Core.bestLineup(["QB", "RB", "WR", "FLEX", "BN"], pp, ppos)).toBe(25 + 10 + 15 + 12);
  });
  it("uses Sleeper's own best-lineup points when every roster has them", () => {
    const CUR = league();
    CUR.rosters = rosters.map(r => ({ ...r, settings: { fpts: 300, fpts_decimal: 50, ppts: 350, ppts_decimal: 0 } }));
    expect(Core.coachRows(CUR, null)[0]).toEqual({ name: "A", act: 300.5, opt: 350 });
  });
  it("needs player positions to rebuild lineups otherwise", () => {
    expect(Core.coachRows(league(), null)).toBeNull();
  });
  it("rates efficiency, benched points, best first", () => {
    const rows = Core.rateCoaches([{ name: "x", act: 90, opt: 100 }, { name: "y", act: 95, opt: 100 }]);
    expect(rows.map(r => [r.name, r.eff, r.left])).toEqual([["y", 0.95, 5], ["x", 0.9, 10]]);
  });
});

describe("players and moves", () => {
  const box = (roster_id, starters, players_points) => ({ roster_id, matchup_id: 1, points: 0, starters, players_points });
  const weeks = {
    1: [box(1, ["q", "r"], { q: 31, r: 12, w: 40 }), box(2, ["x"], { x: 30 })],
    2: [box(1, ["q", "w"], { q: 18, r: 2, w: 9 }), box(2, ["x"], { x: 29.5 })],
  };
  it("totals each player's points whether started or not", () => {
    expect(Core.playerPoints(weeks)).toEqual({ q: 49, r: 14, w: 49, x: 59.5 });
  });
  it("names each roster's top scorer", () => {
    const mvps = Core.seasonMvps({ weeks, rName: { 1: "A", 2: "B", 3: "C" } });
    expect(mvps[1]).toEqual({ p: "q", pts: 49 });
    expect(mvps[3]).toBeNull();
  });
  it("lists started games of 30+ only, best first", () => {
    // w's 40 came off the bench, x's 29.5 is under the bar
    expect(Core.topPerformances(weeks).map(t => [t.p, t.wk, t.pts])).toEqual([["q", 1, 31], ["x", 1, 30]]);
  });
  it("counts completed moves only, biggest bid first, FAAB by first spender", () => {
    const txs = [
      [{ status: "complete", type: "waiver", adds: { a: 2 }, settings: { waiver_bid: 5 } },
       { status: "failed", type: "waiver", adds: { b: 1 }, settings: { waiver_bid: 99 } }],
      [{ status: "complete", type: "free_agent", adds: { c: 1 } },
       { status: "complete", type: "waiver", adds: { d: 1 }, settings: { waiver_bid: 12 } },
       { status: "complete", type: "trade", roster_ids: [1, 2], adds: { e: 1, f: 2 } }],
    ];
    const m = Core.rosterMoves(txs);
    expect(m.adds.map(a => [a.p, a.bid, a.w])).toEqual([["d", 12, 2], ["a", 5, 1], ["c", 0, 2]]);
    expect(m.spent).toEqual([{ rid: 2, spent: 5 }, { rid: 1, spent: 12 }]);
    expect(m.trades).toEqual([{ w: 2, rosters: [1, 2], adds: { e: 1, f: 2 } }]);
  });
  it("counts Out and IR as injured but not Questionable", () => {
    expect(Core.INJURED).toContain("IR");
    expect(Core.INJURED).not.toContain("Questionable");
  });
});

describe("head-to-head", () => {
  const csv = [
    "season,week,is_playoffs,is_consolation,manager,team,points,opponent_manager,opponent_team,opponent_points,result",
    "2024,3,False,False,A,\"Team, A\",110,B,Bees,100,W",
    "2025,15,True,False,A,\"Team, A\",90,B,Bees,95,L",
    "2025,16,False,True,A,\"Team, A\",80,B,Bees,70,W",
    "2026,1,False,False,A,\"Team, A\",120,B,Bees,100,W",
  ].join("\n");
  const managers = { g1: { nicknames: ["Ann", "A"], real_name: "" }, g2: { nicknames: ["B"], real_name: "" } };
  it("parses quoted fields and numbers", () => {
    const rows = Core.parseCSV(csv);
    expect(rows[0]).toMatchObject({ season: 2024, team: "Team, A", points: 110, result: "W" });
  });
  it("maps every old name to one label and drops consolation games and the current season", () => {
    const raw = Core.h2hRawFrom(Core.parseCSV(csv), managers, "2026");
    expect(raw.alias).toMatchObject({ Ann: "A", A: "A", B: "B" });
    expect(raw.rows).toHaveLength(2);
  });
  it("joins saved history to this season's games", () => {
    const CUR = league();
    CUR._h2hRaw = Core.h2hRawFrom(Core.parseCSV(csv), managers, "2026");
    const h = Core.h2h(CUR, "A", "B");
    expect(h).toMatchObject({ w: 2, l: 1, pw: 0, pl: 1, n: 3, streak: "W1" });
    expect(Core.seriesLine(CUR, "A", "B")).toBe("A leads 2-1 all-time; B 1-0 in playoffs");
    expect(Core.rivalryChips(CUR, "A", "B")).toEqual([]);
  });
});

describe("canary model", () => {
  const Live = Core, Can = Core.canary;
  it("counts g/(g+14) of the all-play edge, in points", () => {
    // through week 3: league average 106.25 PPG, three games each, A all-play 1.000, B 0.375; 23.30 × √(2π) = 58.40
    const { rate } = Can.strengthThrough(league(), 3);
    expect(rate[1]).toBeCloseTo(106.25 + 58.4044 * 0.5 * 3 / 17, 3);
    expect(rate[1]).toBeCloseTo(111.4033, 3);
    expect(rate[2]).toBeCloseTo(104.9617, 3);
    expect(rate[4]).toBe(rate[2]);
  });
  it("ranks teams in power-board order", () => {
    const CUR = league(), { rate } = Can.strengthThrough(CUR, 3);
    const byRate = [...CUR._T].sort((a, b) => (rate[b.rid] - rate[a.rid]) || (b.pf - a.pf)).map(t => t.name);
    expect(byRate).toEqual([...CUR._T].sort(Core.byPower).map(t => t.name));
  });
  it("uses a 23.30-point weekly spread", () => {
    expect(Can.CONF(0)).toBeCloseTo(0.5);
    expect(Can.CONF(10)).toBeCloseTo(0.6192, 4);
  });
  it("picks the same favorites as the live model, less sure of them", () => {
    const live = Live.upcomingPicks(league()).picks, can = Can.upcomingPicks(league()).picks;
    expect(can.map(p => [p.fav, p.dog])).toEqual(live.map(p => [p.fav, p.dog]));
    expect(can[0].conf).toBeCloseTo(0.5775, 3);
    expect(live[0].conf).toBeGreaterThan(0.75);
  });
  it("adds up and is seeded, like the live odds", () => {
    const odds = Can.playoffOdds(league());
    expect(odds).toEqual(Can.playoffOdds(league()));
    expect(odds.reduce((a, o) => a + o.title, 0)).toBeCloseTo(1);
    expect(odds.reduce((a, o) => a + o.playoff, 0)).toBeCloseTo(2);
  });
});

describe("playoff bracket", () => {
  // seeds are 1-6; 6 upsets 3 and then 1, everything else goes to the better seed
  const upsets = { "3-6": 6, "1-6": 6, "2-6": 2 };
  const play = reseed => { const games = [];
    const champ = Core.playBracket([1, 2, 3, 4, 5, 6], 6, reseed, (a, b) => { games.push([a, b]); return upsets[`${Math.min(a, b)}-${Math.max(a, b)}`] ?? Math.min(a, b); });
    return { champ, games }; };
  it("lays out the standard slots", () => {
    expect(Core.bracketSlots(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
  });
  it("keeps a fixed bracket: the 1 seed meets the 4/5 winner, the 2 seed the 3/6 winner", () => {
    const { champ, games } = play(false);
    expect(games).toEqual([[4, 5], [3, 6], [1, 4], [2, 6], [1, 2]]);
    expect(champ).toBe(1);
  });
  it("reseeds when asked: the 1 seed meets the lowest seed left", () => {
    const { champ, games } = play(true);
    expect(games).toEqual([[3, 6], [4, 5], [1, 6], [2, 4], [2, 6]]);
    expect(champ).toBe(2);
  });
  it("follows the league's seeding setting in the canary, always reseeds in the live model", () => {
    expect(Core.canary.model.reseed({ playoff_seed_type: 1 })).toBe(true);
    expect(Core.canary.model.reseed({ playoff_seed_type: 0 })).toBe(false);
    expect(Core.model.reseed({ playoff_seed_type: 0 })).toBe(true);
  });
});

describe("matchup of the week repeats", () => {
  const T = [["A", 0.9], ["B", 0.8], ["C", 0.85], ["D", 0.8], ["E", 0.2], ["F", 0.1]].map(([name, appct]) => ({ name, appct }));
  const AB = { a: "A", b: "B" }, CD = { a: "C", b: "D" }, EF = { a: "E", b: "F" };
  it("skips last week's team when a game within 0.5 has neither", () => {
    // A-B scores 3.30, C-D 3.25
    expect(Core.canary.spotlight(T, [AB, CD, EF], ["A", "X"])).toBe(CD);
    expect(Core.canary.spotlight(T, [AB, EF], ["A", "X"])).toBe(AB);
    expect(Core.spotlight(T, [AB, CD, EF], ["A", "X"])).toBe(AB);
  });
  it("replays last week's pick from the box scores", () => {
    // wk1 A-B (no data yet, so the first game), wk2 B-D, wk3 A-D: each week the only other game repeats a team too
    expect(Core.canary.spotlightLast(league())).toEqual(["A", "D"]);
    expect(Core.spotlightLast(league())).toBeNull();
  });
});

describe("history", () => {
  const NAMES = { 1: "A", 2: "B", 3: "C", 4: "D" };
  const rowsFrom = (season, weeks, is_playoffs = "False") => weeks.flatMap((m, i) => m.map(x => {
    const o = m.find(y => y.matchup_id === x.matchup_id && y !== x);
    return { season, week: i + 1, is_playoffs, manager: NAMES[x.roster_id], opponent_manager: NAMES[o.roster_id], points: x.points,
      opponent_points: o.points, result: x.points > o.points ? "W" : x.points < o.points ? "L" : "T" };
  }));
  it("replays saved seasons' picks the way pickRecord grades this one", () => {
    const rows = [...rowsFrom(2025, WEEKS.slice(0, 3)), ...rowsFrom(2025, [WEEKS[0]], "True")];
    const bt = Core.pickBacktest(rows), pr = Core.pickRecord(league());
    expect(bt).toMatchObject({ correct: 2, total: 3, seasons: [{ season: 2025, correct: 2, total: 3 }] });
    expect(bt.brier).toBeCloseTo(pr.brier, 10);
  });
  it("beats a coin flip and the live model over every saved season", () => {
    for (const lg of ["aggtown", "sobergang"]) {
      const rows = Core.parseCSV(readFileSync(new URL(`../data/combined/${lg}/all_weekly_scores.csv`, import.meta.url), "utf8"))
        .filter(r => r.is_consolation !== "True");
      const can = Core.canary.pickBacktest(rows).brier;
      expect(can).toBeLessThan(0.25);
      expect(can).toBeLessThan(Core.pickBacktest(rows).brier);
    }
  });
  it("compares starts only with seasons in the same format", () => {
    const rows = [...rowsFrom(2021, WEEKS.slice(0, 3)), ...rowsFrom(2025, WEEKS.slice(0, 3))];
    const rec = (season, manager, made, rank) => ({ season, manager, made_playoffs: made ? "True" : "False", final_rank: rank, regular_season_record: "x", playoff_seed: "" });
    const recs = [rec(2021, "A", 1, 2), rec(2021, "B", 1, 1), rec(2021, "C", 0, 4), rec(2021, "D", 1, 3),
                  rec(2025, "A", 1, 1), rec(2025, "B", 0, 3), rec(2025, "C", 0, 4), rec(2025, "D", 1, 2)];
    const starts = Core.historyStarts(rows, recs, 2);
    // through week 2: A 2-0 with a 6-0 all-play, C 0-2 and 0-6
    expect(starts).toHaveLength(8);
    expect(starts.find(s => s.season === 2025 && s.mgr === "A")).toMatchObject({ rec: "2-0", aw: 6, al: 0, playoffs: true, final_rank: 1, n_teams: 4, spots: 2 });
    expect(Core.startsLikeThese(starts, { n_teams: 4, spots: 2 })["2-0"]).toMatchObject({ n: 1, made_playoffs: 1, titles: 1, last: 0 });
    expect(Core.startsLikeThese(starts, { n_teams: 4, spots: 3 })["2-0"]).toMatchObject({ n: 1, made_playoffs: 1, titles: 0 });
    expect(Core.startsLikeThese(starts, { n_teams: 4, spots: 2 })["0-2"]).toMatchObject({ n: 1, made_playoffs: 0, last: 1 });
  });
});

// A league from weeks of [roster a, roster b, a's points, b's points] games, every listed week finished.
function leagueOf(Model, games, names = ["A", "B", "C", "D"]) {
  const us = names.map((n, i) => ({ user_id: `u${i + 1}`, display_name: n }));
  const rs = names.map((n, i) => ({ roster_id: i + 1, owner_id: `u${i + 1}`, settings: {} }));
  const all = games.map(g => g.flatMap(([a, b, ap, bp], i) => [m(a, i + 1, ap), m(b, i + 1, bp)]));
  const lg = { league_id: "9", season: "2026", settings: { playoff_week_start: 15, playoff_teams: 2 } };
  const state = { season: "2026", season_type: "regular", week: games.length + 1 };
  const CUR = { lg, rName: Model.teamNames(us, rs), rosters: rs, ...Model.splitWeeks(lg, state, all), pwk: 15, id: "9" };
  const { T, games: G, completed } = Model.compute(CUR);
  return Object.assign(CUR, { _T: T, _games: G, _completed: completed });
}

describe("weekly numbers", () => {
  const CUR = league();
  it("takes each week's median over every team", () => {
    expect(Core.weekMedians(CUR)).toEqual({ 1: 105, 2: 105, 3: 100 });
  });
  it("ranks a score in its week, ties sharing a place", () => {
    expect(Core.rankIn(CUR, 2, 130)).toBe(1);
    expect(Core.rankIn(CUR, 2, 105)).toBe(2);
    expect(Core.rankIn(CUR, 2, 95)).toBe(4);
  });
  it("lists every week's low score over every team that played, ties and byes included", () => {
    expect(Core.weeklyLows(CUR).map(x => [x.wk, x.p, x.names])).toEqual([[1, 90, ["C"]], [2, 95, ["C"]], [3, 80, ["D"]]]);
    // B and C tie for the low; C had no opponent, as in a bye week
    const bye = { rName: { 1: "A", 2: "B", 3: "C" }, weeks: { 1: [m(1, 1, 100), m(2, 1, 80), m(3, null, 80)] } };
    expect(Core.weeklyLows(bye)).toEqual([{ wk: 1, p: 80, rids: [2, 3], names: ["B", "C"] }]);
  });
  it("rolls the low past exempt teams (inactive managers sit out the shotgun)", () => {
    const cId = Object.keys(CUR.rName).find(r => CUR.rName[r] === "C");
    // C owns wk1 (90) and wk2 (95) lows; exempt C and the low rolls to the next-lowest active team.
    const got = Core.weeklyLows(CUR, new Set([cId])).map(x => [x.wk, x.p, [...x.names].sort()]);
    expect(got).toEqual([[1, 100, ["B"]], [2, 105, ["B", "D"]], [3, 80, ["D"]]]);
  });
  it("lists every week's high score the same way, ties included", () => {
    expect(Core.weeklyHighs(CUR).map(x => [x.wk, x.p, x.names])).toEqual([[1, 120, ["A"]], [2, 130, ["A"]], [3, 140, ["A"]]]);
    const tie = { rName: { 1: "A", 2: "B", 3: "C" }, weeks: { 1: [m(1, 1, 100), m(2, 1, 80), m(3, null, 100)] } };
    expect(Core.weeklyHighs(tie)).toEqual([{ wk: 1, p: 100, rids: [1, 3], names: ["A", "C"] }]);
  });
  it("picks the standout games, and a tie is never the heartbreak loss", () => {
    const h = Core.gameHighs(CUR._games);
    expect([h.top.hi, h.top.hip, h.blow.hi, h.blow.lo, h.close.wk]).toEqual(["A", 140, "A", "D", 2]);
    // the 105-105 tie has the highest losing-side score, but nobody lost it
    expect(h.heart).toMatchObject({ wk: 1, lo: "B", lop: 100 });
    expect(Core.gameHighs([])).toEqual({ top: null, blow: null, close: null, heart: null });
  });
});

describe("rank history and schedule", () => {
  const CUR = league();
  it("traces standings and power places week by week", () => {
    const st = Core.rankHistory(CUR, Core.byRec);
    expect(st.A.map(p => p.rank)).toEqual([1, 1, 1]);
    expect(st.B).toEqual([{ wk: 1, rank: 3, rec: "0-1" }, { wk: 2, rank: 3, rec: "0-1-1" }, { wk: 3, rank: 4, rec: "0-2-1" }]);
    const pw = Core.rankHistory(CUR, Core.byPower);
    expect(["A", "B", "D", "C"].map(n => pw[n][2].rank)).toEqual([1, 2, 3, 4]);
  });
  it("lists the games a team still has to play", () => {
    expect(Core.remainingSchedule(CUR, 1)).toEqual([{ wk: 4, rid: 2, name: "B" }, { wk: 5, rid: 3, name: "C" }]);
    expect(Core.remainingSchedule(CUR, "4").map(o => o.name)).toEqual(["C", "B"]);
  });
});

describe("luck labels and bold calls", () => {
  it("calls a full win either way lucky or robbed", () => {
    expect([1, 0.99, 0, -0.99, -1].map(Core.luckLabel)).toEqual(["lucky", "fair", "fair", "fair", "robbed"]);
  });
  // A wins low-scoring games and C loses high-scoring ones for two weeks, then they meet
  const games = [[[1, 2, 90, 85], [3, 4, 120, 130]], [[1, 2, 88, 86], [3, 4, 125, 130]], [[1, 3, 90, 120], [2, 4, 80, 110]]];
  it("grades each week's calls, made from the weeks before it", () => {
    const r = Core.boldReplay(leagueOf(Core, games));
    expect(r.rows.map(x => [x.wk, x.type, x.name, x.ok])).toEqual([[3, "lucky", "A", true], [3, "robbed", "C", true]]);
    expect([r.hit, r.tot]).toEqual([2, 2]);
  });
  it("makes next week's calls from every finished week", () => {
    const CUR = leagueOf(Core, games);
    CUR.upcoming = [m(1, 1, 0), m(4, 1, 0), m(2, 2, 0), m(3, 2, 0)];
    CUR.upWeek = 4;
    expect(Core.boldUpcoming(CUR)).toEqual({ week: 4, calls: [{ type: "lucky", rid: "1", name: "A" }, { type: "robbed", rid: "3", name: "C" }] });
  });
});

describe("the Dispatch", () => {
  it("orders unbeaten and winless teams by wins, then all-play, then points", () => {
    const t = (name, w, l, appct, pf) => ({ name, w, l, appct, pf });
    const T = [t("x", 1, 0, 0.3, 100), t("y", 1, 0, 0.9, 90), t("z", 1, 0, 0.9, 95), t("q", 2, 0, 0.5, 50),
      t("p", 0, 1, 0.2, 80), t("r", 0, 1, 0.6, 70), t("s", 0, 1, 0.6, 75), t("n", 0, 0, 0, 0)];
    const { unbeaten, winless } = Core.unbeatenWinless(T);
    expect(unbeaten.map(x => x.name)).toEqual(["q", "z", "y", "x"]);
    expect(winless.map(x => x.name)).toEqual(["s", "r", "p"]);
  });
  it("reads the upset bar from the model", () => {
    expect(Core.model.upsetConf).toBe(0.7);
    expect(Core.canary.model.upsetConf).toBe(0.56);
  });
  it("leads with an upset only the live model was sure of", () => {
    // after one week the live model is near certain A beats B; the canary has barely moved off even
    const games = [[[1, 3, 150, 100], [2, 4, 60, 110]], [[1, 2, 95, 100], [3, 4, 101, 99]]];
    const live = Core.dispatchHeadline(leagueOf(Core, games)), can = Core.canary.dispatchHeadline(leagueOf(Core.canary, games));
    expect(live.upset.conf).toBeGreaterThanOrEqual(0.7);
    expect(live.head).toMatchObject({ type: "upset", a: "B", b: "A" });
    expect(can.upset.conf).toBeLessThan(0.56);
    expect(can.head.type).toBe("power");
  });
  it("leads with an upset only the canary was sure of", () => {
    // A scores 101 every week, B swings 135 / 70: about the same points, but A wins far more of the all-play
    const wk = i => [[1, 2, 101, i % 2 ? 135 : 70], [3, 4, i % 2 ? 100 : 99, i % 2 ? 99 : 100]];
    const games = [...Array.from({ length: 10 }, (_, i) => wk(i)), [[1, 2, 100, 105], [3, 4, 100, 99]]];
    const live = Core.dispatchHeadline(leagueOf(Core, games)), can = Core.canary.dispatchHeadline(leagueOf(Core.canary, games));
    expect(live.upset).toMatchObject({ fav: "A", dog: "B" });
    expect(live.upset.conf).toBeLessThan(0.7);
    expect(live.head.type).toBe("power");
    expect(can.upset.conf).toBeGreaterThanOrEqual(0.56);
    expect(can.head).toMatchObject({ type: "upset", a: "B", b: "A" });
  });
  it("falls back to a big score when no upset qualifies", () => {
    const CUR = league();
    // week 3: A 140 is 40 over the 100 median
    expect(Core.dispatchHeadline(CUR).head).toEqual({ type: "top", a: "A", p: 140 });
    expect(Core.dispatchHeadline({ _completed: [] })).toBeNull();
  });
});

describe("brackets", () => {
  it("gives each model's chance for unplayed games with both teams set", () => {
    const B = [{ m: 1, r: 1, t1: 1, t2: 4, w: null }, { m: 2, r: 1, t1: 2, t2: 3, w: 2, l: 3 }, { m: 3, r: 2, t1: null, t2: null, w: null }];
    for (const Model of [Core, Core.canary]) {
      const CUR = league(), rate = Model.ratingsNow(CUR), g = Model.bracketChances(CUR, B);
      expect(g.map(x => x.m)).toEqual([1]);
      expect(g[0].p).toBeCloseTo(Model.CONF(rate[1] - rate[4]), 12);
      expect(g[0].p).toBeGreaterThan(0.5);
    }
    expect(Core.bracketChances({ ...league(), _completed: [] }, B)).toEqual([]);
  });
});

describe("coach bars", () => {
  it("start at the nearest 5% below the worst, never above 95%", () => {
    expect(Core.coachFloor([{ eff: 0.97 }, { eff: 0.83 }])).toBe(0.8);
    expect(Core.coachFloor([{ eff: 1 }, { eff: 1 }])).toBe(0.95);
    expect(Core.coachFloor([])).toBe(0.95);
  });
});

describe("FAAB", () => {
  it("takes each roster's total from Sleeper when it has one", () => {
    const txs = [[{ status: "complete", type: "waiver", adds: { a: 2 }, settings: { waiver_bid: 5 } },
      { status: "complete", type: "waiver", adds: { d: 1 }, settings: { waiver_bid: 12 } }]];
    // roster 1 sent $30 of FAAB to roster 3 in a trade; roster 2's total isn't reported
    const rs = [{ roster_id: 1, settings: { waiver_budget_used: 42 } }, { roster_id: 2, settings: {} },
      { roster_id: 3, settings: { waiver_budget_used: 0 } }, { roster_id: 4, settings: { waiver_budget_used: 7 } }];
    expect(Core.rosterMoves(txs, rs).spent).toEqual([{ rid: 2, spent: 5 }, { rid: 1, spent: 42 }, { rid: 4, spent: 7 }]);
    expect(Core.rosterMoves(txs).spent).toEqual([{ rid: 2, spent: 5 }, { rid: 1, spent: 12 }]);
  });
});

describe("record book", () => {
  const csv = [
    "season,week,is_playoffs,is_consolation,manager,team,points,opponent_manager,opponent_team,opponent_points,result",
    "2025,1,False,False,Z,Zed,100,A,Ay,90,W", "2025,1,False,False,A,Ay,90,Z,Zed,100,L",
    "2025,2,False,False,Z,Zed,110,A,Ay,95,W", "2025,2,False,False,A,Ay,95,Z,Zed,110,L",
  ].join("\n");
  const mg = { a: { nicknames: ["A"] }, z: { nicknames: ["Z"] } };
  const season = (manager, points_for, rw, rl, pw, pl) => ({ season: 2025, manager, team: "t", points_for, regular_wins: rw, regular_losses: rl,
    regular_ties: 0, total_wins: rw + pw, total_losses: rl + pl, total_ties: 0, regular_season_record: `${rw}-${rl}`, final_rank: 1 });
  it("divides regular-season points by regular-season games", () => {
    const CUR = league();
    CUR._h2hRaw = Core.h2hRawFrom(Core.parseCSV(csv), mg, "2026");
    // P's points cover 14 regular-season games; its 3 playoff games don't count against them
    const R = Core.recordBook(CUR, [season("P", 1680, 10, 4, 2, 1), season("Q", 1610, 7, 7, 0, 0)]);
    expect(R.ppg.map(r => [r.manager, r.ppg])).toEqual([["P", 120], ["Q", 115]]);
  });
  it("calls a streak still going only for managers in this season", () => {
    const CUR = league();
    CUR._h2hRaw = Core.h2hRawFrom(Core.parseCSV(csv), mg, "2026");
    const R = Core.recordBook(CUR, []);
    // Z left after a 2-0 finish; A won all three games this season
    expect(R.winStreaks.find(r => r.lab === "Z")).toMatchObject({ len: 2 });
    expect(R.winStreaks.find(r => r.lab === "Z").ongoing).toBeUndefined();
    expect(R.winStreaks.find(r => r.lab === "A")).toMatchObject({ len: 3, ongoing: true });
  });
  it("finds runs in one person's games", () => {
    const g = ["W", "W", "L", "T", "W", "W", "W"].map((res, wk) => ({ res, wk }));
    expect(Core.streaks(g, "W", true).map(r => [r.len, !!r.ongoing])).toEqual([[2, false], [3, true]]);
    expect(Core.streaks(g, "W", false).map(r => [r.len, !!r.ongoing])).toEqual([[2, false], [3, false]]);
    expect(Core.streaks(g, "L", true).map(r => r.len)).toEqual([1]);
  });
});

describe("PDF issues", () => {
  it("links the newest issue for the league's season, or nothing", () => {
    const issues = { aggtown: { 2025: [17], 2026: [5, 7, 6] } };
    expect(Core.latestIssue(issues, "aggtown", "2026")).toBe(7);
    expect(Core.latestIssue(issues, "aggtown", 2025)).toBe(17);
    expect(Core.latestIssue(issues, "sobergang", "2026")).toBeNull();
    expect(Core.latestIssue({}, "aggtown", "2026")).toBeNull();
  });
});

describe("season wrapped", () => {
  // Four teams, three weeks, lineup QB/RB/WR/FLEX. Every expected number is worked out by hand:
  //   wk1  A 50 - B 40    C 70 - D 35     A benches ba (25) for ra (10) and fa (5)
  //   wk2  A 45 - C 60    D 50 - B 40     A benches ba (30) for ra (5): lost by 15, the benching cost 25
  //   wk3  A 69 - D 39    B 65 - C 40     A picked up wx (week 2, $7) and dropped dz, who scores 30 for B;
  //                                       A traded ra to D for rd in week 3 (rd 12 for A, ra 9 for D)
  const POS = { qa: "QB", ra: "RB", wa: "WR", fa: "WR", ba: "RB", dz: "WR", wx: "WR", rd: "RB",
    qb: "QB", rb: "RB", wb: "WR", xb: "WR", qc: "QB", rc: "RB", wc: "WR", xc: "WR", qd: "QB", wd: "WR", xd: "WR" };
  const team = (roster_id, matchup_id, st, bn = []) => {
    const players_points = Object.fromEntries([...st, ...bn]);
    return { roster_id, matchup_id, points: st.reduce((a, [, p]) => a + p, 0), starters: st.map(([p]) => p),
      starters_points: st.map(([, p]) => p), players: Object.keys(players_points), players_points };
  };
  const WK = [
    [team(1, 1, [["qa", 20], ["ra", 10], ["wa", 15], ["fa", 5]], [["ba", 25], ["dz", 3]]), team(2, 1, [["qb", 18], ["rb", 12], ["wb", 6], ["xb", 4]]),
     team(3, 2, [["qc", 30], ["rc", 20], ["wc", 10], ["xc", 10]]), team(4, 2, [["qd", 10], ["rd", 10], ["wd", 10], ["xd", 5]])],
    [team(1, 1, [["qa", 15], ["ra", 5], ["wa", 15], ["fa", 10]], [["ba", 30], ["dz", 2]]), team(3, 1, [["qc", 20], ["rc", 20], ["wc", 10], ["xc", 10]]),
     team(4, 2, [["qd", 20], ["rd", 10], ["wd", 10], ["xd", 10]]), team(2, 2, [["qb", 10], ["rb", 10], ["wb", 10], ["xb", 10]])],
    [team(1, 1, [["qa", 25], ["rd", 12], ["wa", 10], ["wx", 22]], [["ba", 0], ["fa", 8]]), team(4, 1, [["qd", 10], ["ra", 9], ["wd", 10], ["xd", 10]]),
     team(2, 2, [["qb", 20], ["rb", 10], ["wb", 5], ["dz", 30]]), team(3, 2, [["qc", 10], ["rc", 10], ["wc", 10], ["xc", 10]])],
  ];
  const txs = [[],
    [{ status: "complete", type: "waiver", created: 1, settings: { waiver_bid: 7 }, roster_ids: [1], adds: { wx: 1 }, drops: { dz: 1 } }],
    [{ status: "complete", type: "waiver", created: 2, settings: { waiver_bid: 0 }, roster_ids: [2], adds: { dz: 2 }, drops: { xb: 2 } },
     { status: "complete", type: "trade", created: 3, roster_ids: [1, 4], adds: { ra: 4, rd: 1 }, drops: { ra: 1, rd: 4 } }]];
  const pk = (pick_no, round, roster_id, player_id) => ({ pick_no, round, roster_id, player_id, metadata: {} });
  const picks = [pk(1, 1, 1, "qa"), pk(2, 1, 2, "qb"), pk(3, 1, 1, "ra"), pk(4, 1, 2, "rb"), pk(5, 2, 1, "fa"), pk(6, 2, 3, "qc"), pk(7, 2, 1, "ba"), pk(8, 2, 3, "rc")];
  function wrapped(extra = {}) {
    const users = ["A", "B", "C", "D"].map((n, i) => ({ user_id: `u${i + 1}`, display_name: n }));
    const rosters = [1, 2, 3, 4].map(r => ({ roster_id: r, owner_id: `u${r}`, settings: {}, players: r === 1 ? ["qa", "rd", "wa", "wx", "ba", "fa"] : [] }));
    const lg = { league_id: "9", season: "2026", settings: { playoff_week_start: 4 }, roster_positions: ["QB", "RB", "WR", "FLEX", "BN", "BN"] };
    const CUR = { lg, rName: Core.teamNames(users, rosters), rosters, ...Core.splitWeeks(lg, null, WK), pwk: 4, id: "9" };
    const { T, games, completed } = Core.compute(CUR);
    Object.assign(CUR, { _T: T, _games: games, _completed: completed });
    return Core.seasonWrapped(CUR, { txs, picks, draftType: "snake", ppos: p => POS[p] || null, ...extra });
  }
  const A = () => wrapped().byRid["1"];

  it("sums the season and finds the best, worst and closest weeks", () => {
    const a = A();
    expect([a.rec, a.pf, a.pa, a.place]).toEqual(["2-1", 164, 139, 2]); // C is 2-1 too, with more points
    expect([a.best.wk, a.worst.wk, a.heartbreak.margin, a.blowout.margin]).toEqual([3, 2, -15, 30]);
    expect(a.intro).toMatchObject({ wk: 1, res: "W", star: { p: "qa", pts: 20 } });
    expect([a.highs, a.lows]).toEqual([[3], []]);
  });
  it("ranks starters by points while starting, by position and by how they arrived", () => {
    const a = A();
    expect(a.top.slice(0, 3).map(x => [x.p, x.pts])).toEqual([["qa", 60], ["wa", 40], ["wx", 22]]);
    expect(a.top.slice(3).map(x => [x.p, x.pts]).sort()).toEqual([["fa", 15], ["ra", 15]]); // tied
    expect(a.top[2].how).toMatchObject({ how: "waiver", w: 2, bid: 7 });
    expect(a.posShare.map(x => [x.pos, x.pts])).toEqual([["WR", 77], ["QB", 60], ["RB", 27]]);
    expect(Object.fromEntries(a.sources.map(x => [x.k, x.pts]))).toEqual({ draft: 130, waiver: 22, trade: 12 });
  });
  it("finds bench points, the coaching gap and the benching that cost a game", () => {
    const a = A();
    expect(a.bench).toBe(68);
    expect(a.left).toBe(45);
    expect(a.eff).toBeCloseTo(164 / 209);
    expect(a.blunder).toMatchObject({ wk: 2, benched: "ba", started: "ra", diff: 25, cost: true });
    expect(a.worstLeft).toMatchObject({ wk: 2, left: 25, cost: true });
  });
  it("credits pickups, the one that got away and trades from the week they happened", () => {
    const a = A();
    expect([a.adds, a.drops, a.trades, a.faab]).toEqual([1, 1, 1, 7]);
    expect(a.gem).toMatchObject({ p: "wx", pts: 22, bid: 7 });
    expect(a.gotAway).toMatchObject({ p: "dz", w: 2, pts: 30, to: "2", toPts: 30 });
    expect(a.tradeList).toEqual([{ w: 3, with: ["4"], got: [{ p: "rd", pts: 12 }], sent: [{ p: "ra", to: "4", pts: 9 }], net: 3 }]);
  });
  it("grades the draft against where each pick finished in points", () => {
    const d = A().draft;
    expect([d.count, d.kept]).toEqual([4, 3]);
    expect(d.steal).toMatchObject({ p: "ba", costRank: 7, ptsRank: 3 });
    expect(d.bust).toMatchObject({ p: "ra", costRank: 3, ptsRank: 7 });
  });
  it("finds the opposing starter who did the most damage, and whether he cost the game", () => {
    const a = A();
    expect(a.torched).toMatchObject({ wk: 2, p: "qc", pts: 20, oppRid: "3", res: "L", cost: true });
    expect(a.weekly.map(g => [g.wk, g.res, g.rank])).toEqual([[1, "W", 2], [2, "L", 3], [3, "W", 1]]);
  });
  it("only calls a draft regret for the same position, 30+ points better, within six picks", () => {
    expect(A().draft.regret).toBeNull(); // rb (+8) and rc (+26) went right after ra, but not by 30
    expect(A().quit).toBeNull();         // nobody started four times in three weeks
  });
  it("counts all-play wins against each manager for the punching bag and kryptonite", () => {
    const a = A();
    expect(a.punchingBag).toEqual({ rid: "2", w: 3, l: 0 });
    expect(a.kryptonite).toEqual({ rid: "3", w: 1, l: 2 });
  });
  it("gives four managers four different personas, and each a twin", () => {
    const W = wrapped();
    const list = Object.values(W.byRid);
    expect(new Set(list.map(o => o.persona)).size).toBe(4);
    list.forEach(o => { expect(o.twin.rid).not.toBe(o.rid); expect(Core.PERSONAS.some(P => P.k === o.persona)).toBe(true); });
  });
  it("matches last season by owner and marks the champion", () => {
    const prev = { rosters: [{ roster_id: 7, owner_id: "u1", settings: { wins: 9, losses: 5, fpts: 1500, fpts_decimal: 50 } },
      { roster_id: 8, owner_id: "u2", settings: { wins: 10, losses: 4, fpts: 1400 } }], champ: 7 };
    expect(wrapped({ prev }).byRid["1"].prev).toMatchObject({ w: 9, l: 5, pf: 1500.5, place: 2, n: 2, champ: true });
    expect(wrapped().byRid["1"].prev).toBeUndefined();
  });
});

describe("season wrapped: FAAB bonfire", () => {
  // Same league as above with one more claim each time: A pays $30 for zz in week 2.
  const base = () => JSON.parse(JSON.stringify(freshTxs()));
  function freshTxs() {
    return [[],
      [{ status: "complete", type: "waiver", created: 1, settings: { waiver_bid: 7 }, roster_ids: [1], adds: { wx: 1 }, drops: { dz: 1 } }],
      [{ status: "complete", type: "waiver", created: 2, settings: { waiver_bid: 0 }, roster_ids: [2], adds: { dz: 2 }, drops: { xb: 2 } },
       { status: "complete", type: "trade", created: 3, roster_ids: [1, 4], adds: { ra: 4, rd: 1 }, drops: { ra: 1, rd: 4 } }]];
  }
  const users = ["A", "B", "C", "D"].map((n, i) => ({ user_id: `u${i + 1}`, display_name: n }));
  const rosters = [1, 2, 3, 4].map(r => ({ roster_id: r, owner_id: `u${r}`, settings: {} }));
  const m = (roster_id, matchup_id, points) => ({ roster_id, matchup_id, points, starters: [], starters_points: [], players: [], players_points: {} });
  const WK = [[m(1, 1, 50), m(2, 1, 40), m(3, 2, 70), m(4, 2, 35)], [m(1, 1, 45), m(3, 1, 60), m(4, 2, 50), m(2, 2, 40)],
    [m(1, 1, 69), m(4, 1, 39), m(2, 2, 65), m(3, 2, 40)]];
  function bonfire(txs) {
    const lg = { league_id: "9", season: "2026", settings: { playoff_week_start: 4, waiver_budget: 100 }, roster_positions: ["QB", "BN"] };
    const CUR = { lg, rName: Core.teamNames(users, rosters), rosters, ...Core.splitWeeks(lg, null, WK), pwk: 4, id: "9" };
    Object.assign(CUR, (({ T, games, completed }) => ({ _T: T, _games: games, _completed: completed }))(Core.compute(CUR)));
    return Core.seasonWrapped(CUR, { txs, picks: [], ppos: () => "WR" }).byRid["1"].bonfire;
  }
  const claim = (w, p, bid) => ({ status: "complete", type: "waiver", created: 10 + w, settings: { waiver_bid: bid }, roster_ids: [1], adds: { [p]: 1 } });
  const cut = (w, p) => ({ status: "complete", type: "free_agent", created: 20 + w, roster_ids: [1], drops: { [p]: 1 } });

  it("burns a big claim that was cut without a start, and tells the story", () => {
    const t = base(); t[1].push(claim(2, "zz", 30)); t[2].push(cut(3, "zz"));
    expect(bonfire(t)).toMatchObject({ p: "zz", bid: 30, pts: 0, starts: 0, cut: 3, judged: true });
  });
  it("waits on a claim that hasn't had two weeks yet", () => {
    const t = base(); t[2].push(claim(3, "zy", 40));
    expect(bonfire(t)).toBeNull();
  });
  it("skips a big claim that paid off", () => {
    const t = base(); t[0] = [claim(1, "zq", 12)];
    WK.forEach(wk => { const a = wk.find(x => x.roster_id === 1); a.players = ["zq"]; a.starters = ["zq"]; a.starters_points = [35]; a.players_points = { zq: 35 }; });
    expect(bonfire(t)).toBeNull();
  });
});

describe("season wrapped roasts", async () => {
  const { parseRoasts } = await import("../scripts/generate-roasts.mjs");
  it("reads the model's JSON even inside a code fence, and keeps only this league's managers", () => {
    const reply = 'Sure!\n```json\n{"A": "  You  benched a 30-point game. ", "Z": "not in the league", "B": 7}\n```';
    expect(parseRoasts(reply, ["A", "B", "C"])).toEqual({ A: "You benched a 30-point game." });
  });
  it("keeps the complete roasts from a reply that was cut off", () => {
    const cut = '{"A": "You drafted a kicker in round 4.", "B": "Your \\"strategy\\" was vibes.", "C": "You also';
    expect(parseRoasts(cut, ["A", "B", "C"])).toEqual({ A: "You drafted a kicker in round 4.", B: 'Your "strategy" was vibes.' });
  });
  it("refuses a reply with no roasts", () => {
    expect(() => parseRoasts("no idea", ["A"])).toThrow();
  });
});

describe("bracket odds", () => {
  // Four teams: 1 v 4 and 2 v 3 in week 1, then a final and a 3rd-place game. Team 1 has scored by far the most.
  const users = [1, 2, 3, 4].map(i => ({ user_id: `u${i}`, display_name: "T" + i }));
  const rosters = [1, 2, 3, 4].map(r => ({ roster_id: r, owner_id: `u${r}`, settings: {} }));
  const wk = (a, b, c, d) => [{ roster_id: 1, matchup_id: 1, points: a }, { roster_id: 4, matchup_id: 1, points: d }, { roster_id: 2, matchup_id: 2, points: b }, { roster_id: 3, matchup_id: 2, points: c }];
  const lg = { league_id: "7", season: "2026", settings: { playoff_week_start: 4 } };
  const CUR = { lg, rName: Core.teamNames(users, rosters), rosters, ...Core.splitWeeks(lg, null, [wk(160, 110, 105, 80), wk(150, 115, 100, 85), wk(155, 108, 112, 90)]), pwk: 4, id: "7" };
  Object.assign(CUR, (({ T, games, completed }) => ({ _T: T, _games: games, _completed: completed }))(Core.compute(CUR)));
  const B = [{ r: 1, m: 1, t1: 1, t2: 4 }, { r: 1, m: 2, t1: 2, t2: 3 },
    { r: 2, m: 3, t1_from: { w: 1 }, t2_from: { w: 2 }, p: 1 }, { r: 2, m: 4, t1_from: { l: 1 }, t2_from: { l: 2 }, p: 3 }];
  it("gives every team a title chance that adds up to one, favoring the strongest", () => {
    const o = Core.bracketOdds(CUR, B, { n: 4000 });
    const sum = Object.values(o).reduce((a, x) => a + x.title, 0);
    expect(sum).toBeCloseTo(1, 5);
    expect(o[1].title).toBeGreaterThan(o[2].title);
    expect(o[1].final).toBeGreaterThan(.9);
  });
  it("sends a walkover's opponent straight through", () => {
    const o = Core.bracketOdds(CUR, B, { n: 2000, walkover: [1] });
    expect(o[4].final).toBe(1);
    expect(o[1]).toBeUndefined();
  });
});

describe("the playoffs as played", () => {
  // Every saved real season: with no house rules, settling Sleeper's brackets from the scores must reproduce
  // exactly who Sleeper says played and advanced, in both brackets.
  const seasons = ["aggtown/raw/sleeper_api/2023", "aggtown/raw/sleeper_api/2024", "aggtown/raw/sleeper_api/2025",
    "sobergang/raw/sleeper_api/2024", "sobergang/raw/sleeper_api/2025"];
  const rd = (dir, f) => JSON.parse(readFileSync(new URL(`../data/sleeper/${dir}/${f}`, import.meta.url), "utf8"));
  for (const dir of seasons) it(`replays Sleeper's ${dir.split("/")[0]} ${dir.slice(-4)} brackets`, () => {
    const lg = rd(dir, "league.json"), pwk = lg.settings.playoff_week_start, weeks = {};
    for (let w = pwk; w <= 17; w++) weeks[w] = rd(dir, `matchups/week-${w}.json`);
    const same = (B, R) => R.forEach(g => {
      const s = B.find(x => x.m === g.m);
      expect([g.t1, g.t2].map(String).sort()).toEqual([s.t1, s.t2].map(String).sort());
      expect([g.w, g.l].map(String)).toEqual([s.w, s.l].map(String));
      expect(g.done).toBe(true);
    });
    const wb = rd(dir, "winners_bracket.json"), lb = rd(dir, "losers_bracket.json");
    const toilet = Core.advancesLoser(lb, weeks, lg, pwk);
    expect(toilet).not.toBeNull();
    const o = { weeks, lg, pwk, final: () => true };
    same(wb, Core.resolveBracket(wb, { ...o, loser: false }));
    same(lb, Core.resolveBracket(lb, { ...o, loser: true, toilet }));
  });

  // Six teams: seeds 1-4 in the winners bracket (1 v 4, 2 v 3, then a final and a 3rd-place game), 5 v 6 in a
  // toilet bowl. Team 6 quit: he takes 4's slot as a walkover and 4 drops to the toilet bowl.
  const users = [1, 2, 3, 4, 5, 6].map(i => ({ user_id: `u${i}`, display_name: i === 6 ? "kenzcole" : "T" + i }));
  const rosters = [1, 2, 3, 4, 5, 6].map(r => ({ roster_id: r, owner_id: `u${r}`, settings: {} }));
  const pts = (...p) => p.map((x, i) => ({ roster_id: i + 1, matchup_id: null, points: x }));
  // regular season: records 1 best ... 6 worst
  const reg = [pts(150, 140, 130, 120, 110, 100), pts(151, 141, 131, 121, 111, 101), pts(152, 142, 132, 122, 112, 102)]
    .map(w => w.map((x, i) => ({ ...x, matchup_id: [1, 2, 3, 3, 2, 1][i] })));
  const lg = { league_id: "9", season: "2026", settings: { playoff_week_start: 4 } };
  const mk = (state, po) => {
    const CUR = { lg, rName: Core.teamNames(users, rosters), rosters, ...Core.splitWeeks(lg, null, reg), pwk: 4, id: "9", state,
      wb: [{ r: 1, m: 1, t1: 1, t2: 4 }, { r: 1, m: 2, t1: 2, t2: 3 },
        { r: 2, m: 3, t1_from: { w: 1 }, t2_from: { w: 2 }, p: 1 }, { r: 2, m: 4, t1_from: { l: 1 }, t2_from: { l: 2 }, p: 3 }],
      lb: [{ r: 1, m: 1, t1: 5, t2: 6, p: 1 }], poWeeks: po };
    Object.assign(CUR, (({ T, games, completed }) => ({ _T: T, _games: games, _completed: completed }))(Core.compute(CUR)));
    return CUR;
  };
  // week 4: 1 scores 90, 4 scores 120 (4 would have won, but 6 holds that slot); 2 beats 3; 4 beats 5 in the toilet bowl
  const wk4 = pts(90, 130, 100, 120, 80, 0), wk5 = pts(110, 105, 140, 95, 70, 0);
  it("puts the quitter in the lowest seed's slot and swaps that team into the toilet bowl", () => {
    const CUR = mk(null, {}), sw = Core.playoffSwap(CUR, CUR.wb, "kenz");
    expect(sw).toEqual({ ph: 6, out: 4 });
  });
  it("treats the quitter's game as a walkover, whatever the scores", () => {
    const CUR = mk(null, { 4: wk4 }), final = w => w <= 4;
    const P = Core.playoffPicture(CUR, { final, toilet: true, swap: Core.playoffSwap(CUR, CUR.wb, "kenz") });
    const g1 = P.wb.find(g => g.m === 1);
    expect([g1.t1, g1.t2]).toEqual([1, 6]);
    expect(g1).toMatchObject({ wo: true, done: true, w: 1, l: 6 });
    const t = P.lb.find(g => g.m === 1);
    expect([t.t1, t.t2]).toEqual([5, 4]);
    expect(t).toMatchObject({ done: true, win: 4, w: 5 });   // toilet bowl: 5 lost, so 5 advances to last place
    expect(P.last).toBe(5);
    expect(P.doneWeek).toBe(4);
    expect(P.alive.sort()).toEqual(["1", "2"]);
    expect(P.champ).toBeNull();
    const f = P.wb.find(g => g.m === 3);
    expect([f.t1, f.t2, f.done]).toEqual([1, 2, false]);
  });
  it("crowns the champion once the final week is in", () => {
    const CUR = mk(null, { 4: wk4, 5: wk5 });
    const P = Core.playoffPicture(CUR, { final: () => true, toilet: true, swap: Core.playoffSwap(CUR, CUR.wb, "kenz") });
    expect(P).toMatchObject({ doneWeek: 5, champ: 1, runnerUp: 2, third: 3 });   // the quitter forfeits the 3rd-place game too
    expect(P.alive).toEqual(["1"]);
  });
  it("waits for a week to be final before deciding its games", () => {
    const CUR = mk(null, { 4: wk4 });
    const P = Core.playoffPicture(CUR, { final: () => false, toilet: true, swap: null });
    expect(P.doneWeek).toBeNull();
    expect(P.wb.every(g => !g.done && g.w == null)).toBe(true);
  });
});
