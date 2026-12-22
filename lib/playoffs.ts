import { PLAYOFF_FORMAT, regularSeasonWeeks } from "./config";
import { resolveGovernor } from "./governors";
import {
  getLeague,
  getMatchups,
  getRosters,
  getUsers,
  getWinnersBracket,
  LIVE_REVALIDATE,
  type SleeperBracketMatchup,
} from "./sleeper";
import type {
  PlayoffBracket,
  PlayoffMatchupResult,
  PlayoffPointsRow,
  PlayoffPointsTally,
  PlayoffTeamResult,
} from "./types";

export type {
  PlayoffBracket,
  PlayoffMatchupResult,
  PlayoffTeamResult,
  Podium,
} from "./types";

function resolveRosterId(
  id: number | null | undefined,
  from: { w?: number; l?: number } | null | undefined,
  winnerByMatch: Map<number, number>,
  loserByMatch: Map<number, number>
): number | null {
  if (id != null) return id;
  if (from?.w != null) return winnerByMatch.get(from.w) ?? null;
  if (from?.l != null) return loserByMatch.get(from.l) ?? null;
  return null;
}

export interface BuildBracketInput {
  season: string;
  playoffWeekStart: number;
  bracket: SleeperBracketMatchup[];
  rosterToGovernor: Map<number, string>;
  /** Points by roster id, one map per playoff round. */
  weekPointsMaps: Map<number, number>[];
  /** Playoff seed by roster id. Required to determine third place. */
  seedByRoster?: Map<number, number>;
  /**
   * The last week the NFL has finished, for a season in progress: games in it
   * that Sleeper has not decided yet are decided on the scores (`settleBracket`).
   * Left out for archived seasons, whose brackets Sleeper has long since settled.
   */
  completedThroughWeek?: number;
}

/**
 * Top-to-bottom slot order of a seeded eight-team bracket. A seed the field
 * does not have is a bye for the seed it would have met, so the same order
 * lays out both the 6-team (two byes) and 7-team (one bye) formats.
 */
const SEED_SLOT_ORDER = [1, 8, 4, 5, 3, 6, 2, 7];

function slotRank(matchup: PlayoffMatchupResult): number {
  const seeds = matchup.teams.map((t) => t.seed).filter((s): s is number => s != null);
  if (seeds.length === 0) return SEED_SLOT_ORDER.length;
  const idx = SEED_SLOT_ORDER.indexOf(Math.min(...seeds));
  return idx === -1 ? SEED_SLOT_ORDER.length : idx;
}

/**
 * Sleeper's winners bracket also carries the placement games -- 3rd, 5th --
 * fed by losers. They are not part of the championship line.
 */
function isPlacementGame(entry: SleeperBracketMatchup): boolean {
  return (
    (entry.p != null && entry.p !== 1) || entry.t1_from?.l != null || entry.t2_from?.l != null
  );
}

const weekPlayed = (points: Map<number, number> | undefined) =>
  points != null && [...points.values()].some((p) => p > 0);

export interface SettleBracketInput {
  playoffWeekStart: number;
  bracket: SleeperBracketMatchup[];
  /** Points by roster id, one map per playoff round. */
  weekPointsMaps: Map<number, number>[];
  seedByRoster?: Map<number, number>;
  /** Playoff byes in this season's format. */
  byes: number;
  /** The last week the NFL has finished. Rounds after it are left as Sleeper has them. */
  completedThroughWeek: number;
}

/**
 * Sleeper's bracket with every finished round decided, ahead of Sleeper.
 *
 * Sleeper only writes a playoff winner once it processes the week, which can
 * be a day or more after the last game -- until then the site would call a
 * finished round live and leave the next round empty. So a game in a week the
 * NFL has finished is decided here on the final scores (a dead heat goes to
 * the better seed), and once a round is fully decided the next championship
 * round is filled in by the league's re-seeding rule: the top surviving seed
 * draws the lowest. Anything Sleeper has already recorded is kept as it is.
 */
export function settleBracket(input: SettleBracketInput): SleeperBracketMatchup[] {
  const { playoffWeekStart, weekPointsMaps, seedByRoster, byes, completedThroughWeek } = input;
  const entries = input.bracket.map((e) => ({ ...e }));
  const maxRound = entries.reduce((max, m) => Math.max(max, m.r), 0);
  const seedOf = (id: number) => seedByRoster?.get(id) ?? Number.MAX_SAFE_INTEGER;

  const winnerByMatch = new Map<number, number>();
  const loserByMatch = new Map<number, number>();
  const resolve = (e: SleeperBracketMatchup) => {
    e.t1 = resolveRosterId(e.t1, e.t1_from, winnerByMatch, loserByMatch);
    e.t2 = resolveRosterId(e.t2, e.t2_from, winnerByMatch, loserByMatch);
  };
  const record = (e: SleeperBracketMatchup) => {
    if (e.w != null) winnerByMatch.set(e.m, e.w);
    if (e.l != null) loserByMatch.set(e.m, e.l);
  };

  const fedForward = new Set<number>();
  for (const e of entries) {
    if (isPlacementGame(e)) continue;
    if (e.t1_from?.w != null) fedForward.add(e.t1_from.w);
    if (e.t2_from?.w != null) fedForward.add(e.t2_from.w);
  }

  const round = (r: number) => entries.filter((e) => e.r === r).sort((a, b) => a.m - b.m);
  const round1Teams = new Set(round(1).flatMap((e) => [e.t1, e.t2]).filter((id): id is number => id != null));
  // Byes: the top seeds who are not playing round 1.
  let alive = new Set<number>(
    [...(seedByRoster ?? [])]
      .filter(([id, seed]) => seed <= byes && !round1Teams.has(id))
      .map(([id]) => id)
  );
  for (const e of round(2)) {
    for (const id of [e.t1, e.t2]) if (id != null && !round1Teams.has(id)) alive.add(id);
  }

  for (let r = 1; r <= maxRound; r++) {
    const games = round(r);
    games.forEach(resolve);
    games.forEach(record);

    const week = playoffWeekStart + r - 1;
    const points = weekPointsMaps[r - 1];
    if (week > completedThroughWeek || !weekPlayed(points)) break;

    for (const e of games) {
      if (e.w != null || e.t1 == null || e.t2 == null) continue;
      const p1 = points!.get(e.t1) ?? 0;
      const p2 = points!.get(e.t2) ?? 0;
      const t1Wins = p1 !== p2 ? p1 > p2 : seedOf(e.t1) <= seedOf(e.t2);
      e.w = t1Wins ? e.t1 : e.t2;
      e.l = t1Wins ? e.t2 : e.t1;
      record(e);
    }

    // The championship line this round: round 1 entire, then games between survivors.
    const line =
      r === 1
        ? games
        : games.filter(
            (e) => !isPlacementGame(e) && e.t1 != null && e.t2 != null && alive.has(e.t1) && alive.has(e.t2)
          );
    if (line.length === 0 || line.some((e) => e.w == null)) break;
    const survivors = new Set(line.map((e) => e.w!));
    if (r === 1) for (const id of alive) survivors.add(id);
    alive = survivors;

    // Fill the next round by re-seeding, where Sleeper has not.
    const next = round(r + 1).filter((e) => !isPlacementGame(e) || e.p === 1);
    if (!seedByRoster || survivors.size < 2 || next.length === 0) continue;
    next.forEach(resolve);
    const ordered = [...survivors].sort((a, b) => seedOf(a) - seedOf(b));
    const pairings: [number, number][] = [];
    for (let lo = 0, hi = ordered.length - 1; lo < hi; lo++, hi--) pairings.push([ordered[lo], ordered[hi]]);

    const used = new Set<SleeperBracketMatchup>();
    const open = next
      .filter((e) => e.t1 == null && e.t2 == null)
      .sort((a, b) => Number(fedForward.has(b.m)) - Number(fedForward.has(a.m)) || a.m - b.m);
    for (const [high, low] of pairings) {
      const slot =
        next.find((e) => !used.has(e) && [e.t1, e.t2].some((id) => id === high || id === low)) ??
        open.find((e) => !used.has(e));
      if (!slot) break;
      used.add(slot);
      if (slot.w != null) continue;
      slot.t1 = high;
      slot.t2 = low;
      slot.t1_from = null;
      slot.t2_from = null;
    }
  }

  return entries;
}

export function buildPlayoffBracket(input: BuildBracketInput): PlayoffBracket {
  const { season, playoffWeekStart, rosterToGovernor, weekPointsMaps, seedByRoster, completedThroughWeek } =
    input;
  const format = PLAYOFF_FORMAT[season];
  const bracket =
    completedThroughWeek != null
      ? settleBracket({
          playoffWeekStart,
          bracket: input.bracket,
          weekPointsMaps,
          seedByRoster,
          byes: format?.byes ?? 0,
          completedThroughWeek,
        })
      : input.bracket;

  if (bracket.length === 0) {
    return {
      season,
      playoffWeekStart,
      rounds: [],
      playoffTeams: format?.teams ?? 0,
      byeCount: format?.byes ?? 0,
      complete: false,
    };
  }

  const sortedBracket = [...bracket].sort((a, b) => a.r - b.r || a.m - b.m);
  const maxRound = sortedBracket.reduce((max, m) => Math.max(max, m.r), 0);

  const teamResult = (rosterId: number, points: number, won: boolean): PlayoffTeamResult => ({
    rosterId,
    governorName: rosterToGovernor.get(rosterId) ?? `Team ${rosterId}`,
    points,
    won,
    ...(seedByRoster?.has(rosterId) ? { seed: seedByRoster.get(rosterId) } : {}),
  });

  const winnerByMatch = new Map<number, number>();
  const loserByMatch = new Map<number, number>();
  // Teams that actually took the field in round 1 (used to detect real byes below),
  // since Sleeper fills in t1/t2 directly on every round once played -- t1_from/t2_from
  // aren't reliably present once a bracket is complete, so they can't be used to tell
  // "won a real game" apart from "had a bye" for past seasons.
  const round1RosterIds = new Set<number>();
  const byeTeamIds = new Set<number>();
  const byRoundRaw = new Map<number, { entry: SleeperBracketMatchup; matchup: PlayoffMatchupResult }[]>();

  for (const entry of sortedBracket) {
    const t1 = resolveRosterId(entry.t1, entry.t1_from, winnerByMatch, loserByMatch);
    const t2 = resolveRosterId(entry.t2, entry.t2_from, winnerByMatch, loserByMatch);
    const week = playoffWeekStart + (entry.r - 1);
    const pointsMap = weekPointsMaps[entry.r - 1];

    if (entry.r === 1) {
      if (t1 != null) round1RosterIds.add(t1);
      if (t2 != null) round1RosterIds.add(t2);
    } else {
      if (t1 != null && !round1RosterIds.has(t1)) byeTeamIds.add(t1);
      if (t2 != null && !round1RosterIds.has(t2)) byeTeamIds.add(t2);
    }

    const decided = entry.w != null;
    const teams = [t1, t2]
      .filter((id): id is number => id != null)
      .map((rosterId) => teamResult(rosterId, pointsMap?.get(rosterId) ?? 0, decided && entry.w === rosterId));

    if (entry.w != null) winnerByMatch.set(entry.m, entry.w);
    if (entry.l != null) loserByMatch.set(entry.m, entry.l);

    // A week counts as being played the moment anyone scores; Sleeper only
    // names the winner once the week is processed.
    const status = decided ? "final" : teams.length === 2 && weekPlayed(pointsMap) ? "live" : "upcoming";

    if (!byRoundRaw.has(entry.r)) byRoundRaw.set(entry.r, []);
    byRoundRaw.get(entry.r)!.push({
      entry,
      matchup: { round: entry.r, week, placement: entry.p, status, teams },
    });
  }

  // Before round 2 is populated, the byes are the top seeds who are not playing.
  if (seedByRoster && format && round1RosterIds.size > 0) {
    for (const [rosterId, seed] of seedByRoster) {
      if (seed <= format.byes && !round1RosterIds.has(rosterId)) byeTeamIds.add(rosterId);
    }
  }

  // Sleeper generates a third-place game, but the league treats it as an
  // exhibition: third place is the better-seeded of the two losing semi-
  // finalists, whoever wins that game. Both differ in 2020 (Eli won the game,
  // Sam was the higher seed and is third) and 2022 (Chris won, DanK is third).
  // Capture the game anyway so it can be shown, but keep it out of `rounds` so
  // the bracket's connector geometry is unaffected.
  let thirdPlaceGame: PlayoffMatchupResult | undefined;
  for (const entries of byRoundRaw.values()) {
    const found = entries.find((m) => m.matchup.placement === 3);
    if (found) {
      thirdPlaceGame = found.matchup;
      break;
    }
  }

  // Matches that a later championship-line match draws its winner from.
  const fedForward = new Set<number>();
  for (const entry of sortedBracket) {
    if (isPlacementGame(entry)) continue;
    if (entry.t1_from?.w != null) fedForward.add(entry.t1_from.w);
    if (entry.t2_from?.w != null) fedForward.add(entry.t2_from.w);
  }

  // Each round of the championship line holds half the slots of the one before
  // it: four in round 1 (games plus byes), then two, then the final.
  const round1Slots = (byRoundRaw.get(1)?.length ?? 0) + byeTeamIds.size;
  const slotsInRound = (r: number) => Math.max(1, Math.ceil(round1Slots / 2 ** (r - 1)));

  // Sleeper's bracket also carries consolation/placement games tagged with the
  // same round numbers as the real championship lineage. Only keep matches
  // between teams still alive in the winner's-bracket line: winners of the
  // previous round (plus bye teams, who enter alive at round 2). A match whose
  // teams are not known yet is kept only if Sleeper does not mark it as a
  // placement game, and only as many as the round has slots.
  const filteredByRound = new Map<number, PlayoffMatchupResult[]>();
  let alive: Set<number> | null = null;
  for (let r = 1; r <= maxRound; r++) {
    const entries = (byRoundRaw.get(r) ?? []).filter(({ entry }) => r === 1 || !isPlacementGame(entry));
    const candidates = alive
      ? entries.filter(({ matchup }) => matchup.teams.every((t) => alive!.has(t.rosterId)))
      : entries;
    const kept =
      r === 1
        ? candidates
        : [...candidates]
            .sort(
              (a, b) =>
                Number(b.matchup.teams.length > 0) - Number(a.matchup.teams.length > 0) ||
                Number(fedForward.has(b.entry.m)) - Number(fedForward.has(a.entry.m)) ||
                a.entry.m - b.entry.m
            )
            .slice(0, slotsInRound(r))
            .sort((a, b) => a.entry.m - b.entry.m);
    filteredByRound.set(
      r,
      kept.map(({ matchup }) => matchup)
    );

    const survivors = new Set<number>();
    for (const { matchup } of kept) {
      const winner = matchup.teams.find((t) => t.won);
      if (winner) survivors.add(winner.rosterId);
    }
    if (r === 1) {
      for (const id of byeTeamIds) survivors.add(id);
    }
    alive = survivors;
  }

  const byeMatchup = (rosterId: number): PlayoffMatchupResult => ({
    round: 1,
    week: playoffWeekStart,
    isBye: true,
    status: "final",
    teams: [teamResult(rosterId, 0, true)],
  });

  // Reorder each round (working backward from the championship, joining on winner
  // roster id) so round r+1's match i always follows round r's matches 2i and 2i+1 --
  // this is what lets the UI draw correct bracket connector lines. A slot whose
  // feeder is not decided yet is filled from the leftover matches in seeded
  // bracket order, so an unplayed round 1 reads 1 / 4v5 / 3v6 / 2v7.
  const orderedByRound = new Map<number, PlayoffMatchupResult[]>();
  orderedByRound.set(maxRound, filteredByRound.get(maxRound) ?? []);
  for (let r = maxRound; r > 1; r--) {
    const thisRound = orderedByRound.get(r)!;
    const prevMatches = [...(filteredByRound.get(r - 1) ?? [])];
    if (r - 1 === 1) {
      for (const id of byeTeamIds) prevMatches.push(byeMatchup(id));
    }
    const winnerToMatch = new Map<number, PlayoffMatchupResult>();
    for (const m of prevMatches) {
      const winner = m.teams.find((t) => t.won);
      if (winner) winnerToMatch.set(winner.rosterId, m);
    }

    const slots: (PlayoffMatchupResult | null)[] = [];
    const used = new Set<PlayoffMatchupResult>();
    for (const match of thisRound) {
      for (let i = 0; i < 2; i++) {
        const team = match.teams[i];
        const feeder = team ? winnerToMatch.get(team.rosterId) : undefined;
        if (feeder && !used.has(feeder)) {
          slots.push(feeder);
          used.add(feeder);
        } else {
          slots.push(null);
        }
      }
    }
    const leftover = prevMatches
      .filter((m) => !used.has(m))
      .sort((a, b) => slotRank(a) - slotRank(b));
    const prevOrdered: PlayoffMatchupResult[] = [];
    for (const slot of slots) {
      if (slot) prevOrdered.push(slot);
      else if (leftover.length > 0) prevOrdered.push(leftover.shift()!);
    }
    prevOrdered.push(...leftover);
    orderedByRound.set(r - 1, prevOrdered);
  }

  const rounds: PlayoffMatchupResult[] = [];
  for (let r = 1; r <= maxRound; r++) {
    rounds.push(...(orderedByRound.get(r) ?? []));
  }

  const championshipGame =
    filteredByRound.get(maxRound)?.find((m) => m.placement === 1) ?? filteredByRound.get(maxRound)?.[0];
  const champion = championshipGame?.teams.find((t) => t.won)?.governorName;
  const runnerUp = champion ? championshipGame?.teams.find((t) => !t.won)?.governorName : undefined;

  // The two teams knocked out in the semi-finals, ranked by seed.
  const semiFinalLosers = (filteredByRound.get(maxRound - 1) ?? []).flatMap((m) =>
    m.teams.length === 2 && m.status === "final" ? m.teams.filter((t) => !t.won) : []
  );
  const thirdPlace = seedByRoster
    ? [...semiFinalLosers]
        .sort(
          (a, b) =>
            (seedByRoster.get(a.rosterId) ?? Number.MAX_SAFE_INTEGER) -
            (seedByRoster.get(b.rosterId) ?? Number.MAX_SAFE_INTEGER)
        )[0]?.governorName
    : thirdPlaceGame?.teams.find((t) => t.won)?.governorName;

  const podium = champion && runnerUp ? { first: champion, second: runnerUp, third: thirdPlace } : undefined;

  const playoffRosterIds = new Set([...round1RosterIds, ...byeTeamIds]);
  const liveRound = rounds.find((m) => m.status === "live")?.round;

  return {
    season,
    playoffWeekStart,
    rounds,
    champion,
    runnerUp,
    thirdPlace,
    thirdPlaceGame,
    podium,
    playoffTeams: playoffRosterIds.size,
    byeCount: byeTeamIds.size,
    complete: Boolean(champion),
    pointsTally: buildPointsTally({
      playoffWeekStart,
      maxRound,
      weekPointsMaps,
      rosterToGovernor,
      playoffRosterIds,
      seedByRoster,
      liveWeek: liveRound != null ? playoffWeekStart + liveRound - 1 : undefined,
    }),
  };
}

/** Every team's points across the playoff weeks, one week per bracket round. */
export function buildPointsTally(input: {
  playoffWeekStart: number;
  maxRound: number;
  weekPointsMaps: Map<number, number>[];
  rosterToGovernor: Map<number, string>;
  playoffRosterIds: Set<number>;
  seedByRoster?: Map<number, number>;
  liveWeek?: number;
}): PlayoffPointsTally {
  const { playoffWeekStart, maxRound, weekPointsMaps, rosterToGovernor, playoffRosterIds, seedByRoster, liveWeek } =
    input;
  const weeks = Array.from({ length: maxRound }, (_, i) => playoffWeekStart + i);
  const played = weeks.map((_, i) => weekPlayed(weekPointsMaps[i]));

  const rows: PlayoffPointsRow[] = [...rosterToGovernor].map(([rosterId, governorName]) => {
    const weekly = weeks.map((_, i) => (played[i] ? weekPointsMaps[i]?.get(rosterId) ?? 0 : null));
    const total = weekly.reduce<number>((sum, p) => sum + (p ?? 0), 0);
    return {
      rosterId,
      governorName,
      inPlayoffs: playoffRosterIds.has(rosterId),
      ...(seedByRoster?.has(rosterId) && playoffRosterIds.has(rosterId)
        ? { seed: seedByRoster.get(rosterId) }
        : {}),
      weekly,
      total: Math.round(total * 100) / 100,
    };
  });
  rows.sort((a, b) => b.total - a.total || a.governorName.localeCompare(b.governorName));

  return { weeks, ...(liveWeek != null ? { liveWeek } : {}), rows };
}

export interface FetchBracketOptions {
  /** Playoff seed by roster id, for the seed labels, byes and third place. */
  seedByRoster?: Map<number, number>;
  /** The NFL week in progress: it and every later week are fetched at the live cache. */
  liveFromWeek?: number;
  /** The last week the NFL has finished; see `BuildBracketInput.completedThroughWeek`. */
  completedThroughWeek?: number;
}

export async function fetchPlayoffBracket(
  leagueId: string,
  season: string,
  options: FetchBracketOptions = {}
): Promise<PlayoffBracket> {
  const { seedByRoster, liveFromWeek, completedThroughWeek } = options;
  const [league, rosters, users, bracket] = await Promise.all([
    getLeague(leagueId),
    getRosters(leagueId),
    getUsers(leagueId),
    getWinnersBracket(leagueId),
  ]);

  const userMap = new Map(users.map((u) => [u.user_id, u]));
  const rosterToGovernor = new Map(
    rosters.map((r) => {
      const user = r.owner_id ? userMap.get(r.owner_id) : undefined;
      return [
        r.roster_id,
        resolveGovernor(season, {
          rosterId: r.roster_id,
          username: user?.username,
          displayName: user?.display_name,
          teamName: user?.metadata?.team_name,
        }).name,
      ] as const;
    })
  );

  const playoffWeekStart =
    league.settings?.playoff_week_start ?? regularSeasonWeeks(season) + 1;

  if (bracket.length === 0) {
    return buildPlayoffBracket({
      season,
      playoffWeekStart,
      bracket,
      rosterToGovernor: new Map(rosterToGovernor),
      weekPointsMaps: [],
      seedByRoster,
    });
  }

  const maxRound = bracket.reduce((max, m) => Math.max(max, m.r), 0);
  const weekPointsMaps = await Promise.all(
    Array.from({ length: maxRound }, (_, i) =>
      getMatchups(
        leagueId,
        playoffWeekStart + i,
        liveFromWeek != null && playoffWeekStart + i >= liveFromWeek
          ? { revalidate: LIVE_REVALIDATE }
          : undefined
      )
        .then((matchups) => new Map(matchups.map((m) => [m.roster_id, m.points])))
        .catch(() => new Map<number, number>())
    )
  );

  return buildPlayoffBracket({
    season,
    playoffWeekStart,
    bracket,
    rosterToGovernor: new Map(rosterToGovernor),
    weekPointsMaps,
    seedByRoster,
    completedThroughWeek,
  });
}
