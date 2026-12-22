import assert from "node:assert/strict";
import { test } from "node:test";
import { PLAYOFF_FORMAT } from "./config";
import { buildPlayoffBracket } from "./playoffs";
import { archivedSeasonStandings, completedNflWeek } from "./season";
import type { SleeperBracketMatchup } from "./sleeper";
import type { PlayoffBracket, PlayoffMatchupResult } from "./types";

const ARCHIVED = ["2020", "2021", "2022", "2023", "2024", "2025"] as const;

function byRound(bracket: PlayoffBracket): PlayoffMatchupResult[][] {
  const rounds: PlayoffMatchupResult[][] = [];
  for (const m of bracket.rounds) (rounds[m.round - 1] ??= []).push(m);
  return rounds;
}

/** Round r+1's match i must be fed by round r's matches 2i and 2i+1 -- what the connectors draw. */
function assertConnectorsLineUp(bracket: PlayoffBracket, label: string) {
  const rounds = byRound(bracket);
  for (let r = 1; r < rounds.length; r++) {
    rounds[r].forEach((match, i) => {
      const feeders = [rounds[r - 1][2 * i], rounds[r - 1][2 * i + 1]];
      const feederWinners = new Set(
        feeders.flatMap((f) => f?.teams.filter((t) => t.won).map((t) => t.rosterId) ?? [])
      );
      for (const team of match.teams) {
        assert.ok(
          feederWinners.has(team.rosterId),
          `${label}: round ${r + 1} match ${i} has ${team.governorName}, who did not come from slots ${2 * i}/${2 * i + 1}`
        );
      }
    });
  }
}

for (const season of ARCHIVED) {
  test(`${season}: the bracket is 4/2/1 slots, all decided, connectors line up`, async () => {
    const standings = await archivedSeasonStandings(season);
    const bracket = standings!.playoffs!;
    assert.deepEqual(
      byRound(bracket).map((r) => r.length),
      [4, 2, 1]
    );
    assert.ok(bracket.rounds.every((m) => m.status === "final"));
    assert.ok(bracket.rounds.filter((m) => !m.isBye).every((m) => m.teams.every((t) => t.seed != null)));
    assertConnectorsLineUp(bracket, season);
  });

  test(`${season}: the points tally counts every team over the three bracket weeks`, async () => {
    const standings = await archivedSeasonStandings(season);
    const tally = standings!.playoffs!.pointsTally!;
    assert.equal(tally.weeks.length, 3);
    assert.equal(tally.liveWeek, undefined);
    assert.equal(tally.rows.length, standings!.teams.length);
    assert.equal(tally.rows.filter((r) => r.inPlayoffs).length, PLAYOFF_FORMAT[season].teams);
    for (const row of tally.rows) {
      assert.ok(row.weekly.every((p) => p != null));
      const sum = row.weekly.reduce<number>((s, p) => s + (p ?? 0), 0);
      assert.ok(Math.abs(sum - row.total) < 0.01);
    }
    for (let i = 1; i < tally.rows.length; i++) {
      assert.ok(tally.rows[i - 1].total >= tally.rows[i].total);
    }
  });
}

test("2025: Knute is the top non-playoff scorer over the playoff weeks", async () => {
  const standings = await archivedSeasonStandings("2025");
  const leader = standings!.playoffs!.pointsTally!.rows.find((r) => !r.inPlayoffs)!;
  assert.equal(leader.governorName, "Knute");
  assert.equal(leader.total, 422.85);
});

// Sleeper's winners bracket mid-way through round 1: no winners yet, the bye
// team already placed in round 2, and the 5th-place game (m6) sharing round 2
// with the semi-finals. Shape taken from the 2026 league.
const LIVE_BRACKET: SleeperBracketMatchup[] = [
  { m: 1, r: 1, l: null, w: null, t1: 4, t2: 12 },
  { m: 2, r: 1, l: null, w: null, t1: 2, t2: 1 },
  { m: 3, r: 1, l: null, w: null, t1: 14, t2: 11 },
  { m: 4, r: 2, l: null, w: null, t1: 9, t2: null },
  { m: 5, r: 2, l: null, w: null, t1: null, t2: null },
  { m: 6, r: 2, l: null, w: null, t1: null, t2: null },
  { p: 1, m: 7, r: 3, l: null, w: null, t1: null, t2: null, t1_from: { w: 4 }, t2_from: { w: 5 } },
  { p: 3, m: 8, r: 3, l: null, w: null, t1: null, t2: null, t1_from: { l: 4 }, t2_from: { l: 5 } },
  { p: 5, m: 9, r: 3, l: null, w: null, t1: null, t2: null, t1_from: { l: 1 }, t2_from: { w: 6 } },
];

const SEEDS = new Map([
  [9, 1],
  [14, 2],
  [2, 3],
  [4, 4],
  [12, 5],
  [1, 6],
  [11, 7],
]);
const ROSTERS = new Map(Array.from({ length: 14 }, (_, i) => [i + 1, `Gov${i + 1}`] as const));

function liveBracket(week15: Map<number, number>) {
  return buildPlayoffBracket({
    season: "2026",
    playoffWeekStart: 15,
    bracket: LIVE_BRACKET,
    rosterToGovernor: ROSTERS,
    weekPointsMaps: [week15, new Map(), new Map()],
    seedByRoster: SEEDS,
  });
}

test("in progress: placement games stay out, so the rounds are still 4/2/1", () => {
  const bracket = liveBracket(new Map([...ROSTERS.keys()].map((id) => [id, 50 + id])));
  const rounds = byRound(bracket);
  assert.deepEqual(
    rounds.map((r) => r.length),
    [4, 2, 1]
  );
  assert.ok(bracket.rounds.every((m) => m.placement == null || m.placement === 1));
  // Seeded bracket order: 1 (bye), 4v5, 3v6, 2v7.
  assert.deepEqual(
    rounds[0].map((m) => m.teams.map((t) => t.seed)),
    [[1], [4, 5], [3, 6], [2, 7]]
  );
  assert.ok(rounds[0][0].isBye);
  assert.deepEqual(
    rounds[0].slice(1).map((m) => m.status),
    ["live", "live", "live"]
  );
  assert.ok(bracket.rounds.every((m) => m.teams.every((t) => !t.won) || m.isBye));
  assert.equal(bracket.complete, false);
  assert.equal(bracket.podium, undefined);
  assert.equal(bracket.thirdPlace, undefined);
  assert.equal(bracket.playoffTeams, 7);
  assert.equal(bracket.byeCount, 1);
});

test("in progress: the tally marks the live week and leaves later weeks blank", () => {
  const points = new Map([...ROSTERS.keys()].map((id) => [id, 100 + id]));
  const tally = liveBracket(points).pointsTally!;
  assert.deepEqual(tally.weeks, [15, 16, 17]);
  assert.equal(tally.liveWeek, 15);
  const contenders = tally.rows.filter((r) => !r.inPlayoffs);
  assert.equal(contenders.length, 7);
  assert.equal(contenders[0].rosterId, 13);
  assert.deepEqual(contenders[0].weekly, [113, null, null]);
});

test("before kickoff: nothing is live and no week counts", () => {
  const bracket = liveBracket(new Map([...ROSTERS.keys()].map((id) => [id, 0])));
  assert.ok(bracket.rounds.filter((m) => !m.isBye).every((m) => m.status === "upcoming"));
  assert.equal(bracket.pointsTally!.liveWeek, undefined);
  assert.ok(bracket.pointsTally!.rows.every((r) => r.weekly.every((p) => p == null)));
});

test("finished week Sleeper has not processed: decided on the scores, semis re-seeded", () => {
  // 4v5: 12 wins. 3v6: 1 (the 6 seed) wins. 2v7: 14 wins.
  const week15 = new Map([...ROSTERS.keys()].map((id) => [id, 100]));
  week15.set(4, 106.35).set(12, 164.25).set(2, 141.05).set(1, 164).set(14, 160.9).set(11, 93.85);
  const bracket = buildPlayoffBracket({
    season: "2026",
    playoffWeekStart: 15,
    bracket: LIVE_BRACKET,
    rosterToGovernor: ROSTERS,
    weekPointsMaps: [week15, new Map(), new Map()],
    seedByRoster: SEEDS,
    completedThroughWeek: 15,
  });
  const rounds = byRound(bracket);
  assert.ok(rounds[0].every((m) => m.status === "final"));
  // Survivors 1, 2, 5, 6: the 1 seed draws the 6, the 2 draws the 5.
  assert.deepEqual(
    rounds[1].map((m) => m.teams.map((t) => t.seed)),
    [
      [1, 6],
      [2, 5],
    ]
  );
  assert.ok(rounds[1].every((m) => m.status === "upcoming"));
  assert.equal(rounds[2].length, 1);
  assert.equal(bracket.pointsTally!.liveWeek, undefined);
  assertConnectorsLineUp(bracket, "settled 2026");
});

test("a week still being played is not decided early", () => {
  const week15 = new Map([...ROSTERS.keys()].map((id) => [id, 50 + id]));
  const bracket = buildPlayoffBracket({
    season: "2026",
    playoffWeekStart: 15,
    bracket: LIVE_BRACKET,
    rosterToGovernor: ROSTERS,
    weekPointsMaps: [week15, new Map(), new Map()],
    seedByRoster: SEEDS,
    completedThroughWeek: 14,
  });
  assert.ok(byRound(bracket)[0].filter((m) => !m.isBye).every((m) => m.status === "live"));
});

test("completedNflWeek reads Sleeper's NFL state", () => {
  const state = (week: number, season_type = "regular", season = "2026") => ({
    season,
    week,
    season_type,
    display_week: week,
  });
  assert.equal(completedNflWeek("2026", state(16)), 15);
  assert.equal(completedNflWeek("2026", state(1, "post")), Number.MAX_SAFE_INTEGER);
  assert.equal(completedNflWeek("2026", state(16, "regular", "2027")), undefined);
  assert.equal(completedNflWeek("2026", null), undefined);
});
