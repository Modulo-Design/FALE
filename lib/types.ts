// Shared types for the whole app.
//
// This module must stay free of runtime imports and side effects: client
// components import from it with `import type`, which is fully erased under
// isolatedModules, so nothing server-side is pulled into the browser bundle.
//
// NEVER redeclare these shapes inside a component. Six components used to keep
// structural copies, which meant adding one field here silently broke the build
// somewhere else.

import type { PlayoffFormat } from "./config";

// ---------------------------------------------------------------------------
// Victory Points
// ---------------------------------------------------------------------------

export interface WeeklyResult {
  rosterId: number;
  week: number;
  points: number;
  opponentRosterId: number | null;
  opponentPoints: number | null;
  won: boolean;
  /** True when the matchup finished exactly level. */
  tied: boolean;
  /** True when the team had no opponent that week. */
  bye: boolean;
  /**
   * True in a scoring-only finale week. Finale weeks award no head-to-head VP
   * and, critically, contribute no win or loss to the season record -- which is
   * why a 14-week season still shows 13 games played.
   */
  isFinale: boolean;
  /** 2 for a win, TIE_VP for a tie, 0 for a loss. Always 0 in a finale week. */
  vpMatchup: number;
  /** 1 for a top-half score, or FINALE_SCORING_VP in a finale week. */
  vpScoring: number;
  /** Commissioner adjustment applied on top of the computed VPs. */
  vpAdjustment: number;
  vp: number;
  /**
   * The week's all-play record: how this score compares against every other
   * team's that week, as if the team had played the whole league. Decided on
   * the scores alone, so finale weeks, byes and commissioner overrides do not
   * touch it.
   */
  allPlayWins: number;
  allPlayLosses: number;
  allPlayTies: number;
  /**
   * True while the week is still being played, so these figures can still
   * change. Only ever set for the season in progress; archived seasons never
   * carry it, which is what keeps the offline audit byte-identical.
   */
  pending?: boolean;
  /**
   * True when these figures were computed from projected player points rather
   * than the live scoreboard. Only ever set on a pending week.
   */
  projected?: boolean;
}

export interface TeamStanding {
  rosterId: number;
  userId?: string;
  governorName: string;
  displayName: string;
  avatar: string | null;
  totalVP: number;
  totalPoints: number;
  totalPointsAgainst: number;
  wins: number;
  losses: number;
  ties: number;
  /** The hypothetical record from playing every other team every week. */
  allPlayWins: number;
  allPlayLosses: number;
  allPlayTies: number;
  weeklyResults: WeeklyResult[];
}

export interface SeasonStandings {
  season: string;
  leagueId: string;
  leagueName: string;
  weeksCompleted: number;
  regularSeasonWeeks: number;
  teams: TeamStanding[];
  playoffs?: PlayoffBracket;
  projections?: ProjectionOutput;
  /** Included weeks whose results are not settled yet. Empty for a past season. */
  pendingWeeks?: number[];
  liveStatus?: LiveStatus;
  /** The same table with the week in progress projected, when that is possible. */
  projectedLive?: ProjectedLiveStandings;
}

/**
 * The standings as the week in progress is projected to leave them.
 *
 * A complete second `teams` array rather than a diff: every figure in the table
 * is per-week additive, so the settled weeks in here are identical to the ones
 * in `teams`, and the client can swap one array for the other without knowing
 * anything about how a VP is earned.
 */
export interface ProjectedLiveStandings {
  /** The pending weeks these figures project. */
  weeks: number[];
  teams: TeamStanding[];
  /** Starters whose game has finished, counted at their real score. */
  finalStarters: number;
  /** Starters still to play or mid-game, counted at their projection. */
  projectedStarters: number;
  fetchedAt: string;
}

/** How the live week was identified, so the UI can say how sure it is. */
export interface LiveStatus {
  source: "nfl-state" | "heuristic";
  /** The week Sleeper's /state/nfl reports, when that call succeeded. */
  nflWeek?: number;
  seasonType?: string;
  fetchedAt: string;
}

// ---------------------------------------------------------------------------
// Playoffs
// ---------------------------------------------------------------------------

export interface PlayoffTeamResult {
  rosterId: number;
  governorName: string;
  points: number;
  won: boolean;
  /** Playoff seed, where the seeding is known. */
  seed?: number;
}

/**
 * Where a real bracket game stands: decided, scored but not yet decided (the
 * week is being played), or not started. Projected brackets leave it unset.
 */
export type PlayoffMatchupStatus = "final" | "live" | "upcoming";

export interface PlayoffMatchupResult {
  round: number;
  week: number;
  /** Sleeper placement marker: 1 = championship game, 3 = third-place game. */
  placement?: number;
  isBye?: boolean;
  status?: PlayoffMatchupStatus;
  /** True for a simulated matchup that has not been played yet. */
  projected?: boolean;
  teams: PlayoffTeamResult[];
}

export interface Podium {
  first: string;
  second: string;
  third?: string;
}

export interface PlayoffBracket {
  season: string;
  playoffWeekStart: number;
  /** Championship-line matchups only, ordered so the UI can draw connectors. */
  rounds: PlayoffMatchupResult[];
  champion?: string;
  runnerUp?: string;
  thirdPlace?: string;
  /** The p===3 placement game, kept out of `rounds` so bracket layout is unaffected. */
  thirdPlaceGame?: PlayoffMatchupResult;
  podium?: Podium;
  playoffTeams: number;
  byeCount: number;
  /** False for a bracket that is still in progress or purely projected. */
  complete: boolean;
  projected?: boolean;
  /** Every team's points across the playoff weeks. Absent for projected brackets. */
  pointsTally?: PlayoffPointsTally;
}

export interface PlayoffPointsRow {
  rosterId: number;
  governorName: string;
  /** In the playoff field. Everyone else is in the race for the compensatory pick. */
  inPlayoffs: boolean;
  /**
   * Tanking at the end of the regular season (`detectTanking`), which rules a
   * team out of the compensatory pick. Only set for `CURRENT_SEASON`.
   */
  tanking?: boolean;
  seed?: number;
  /** Points per playoff week, in `PlayoffPointsTally.weeks` order; null until the week is played. */
  weekly: (number | null)[];
  total: number;
}

/**
 * Points scored over the playoff weeks by every team, bracket or not. The
 * highest-scoring team outside the playoff field earns the compensatory 2.15
 * pick in the rookie draft.
 */
export interface PlayoffPointsTally {
  /** The playoff weeks -- one per bracket round, so Sleeper's post-bracket week is not counted. */
  weeks: number[];
  /** The week being played right now, if one is. Its figures are provisional. */
  liveWeek?: number;
  /** Sorted by total, highest first. */
  rows: PlayoffPointsRow[];
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export interface GovernorStats {
  governorName: string;
  seasonsPlayed: number;
  weekCount: number;
  totalPoints: number;
  avgPoints: number;
  highScore: number;
  lowScore: number;
  totalPointsAgainst: number;
  allPlayWins: number;
  allPlayLosses: number;
}

// ---------------------------------------------------------------------------
// Projections
// ---------------------------------------------------------------------------

export interface ProjectedTeam {
  rosterId: number;
  governorName: string;
  currentVP: number;
  meanFinalVP: number;
  p10VP: number;
  p90VP: number;
  /** seedProbs[0] is the probability of finishing as the 1 seed. */
  seedProbs: number[];
  playoffOdds: number;
  byeOdds: number;
  titleOdds?: number;
  /** Judged to be tanking: every opponent is credited with the head-to-head win. */
  tanking?: boolean;
}

export interface ProjectionTeamInput {
  rosterId: number;
  governorName: string;
  currentVP: number;
  currentPoints: number;
  /** Scores from completed weeks, used to estimate this team's distribution. */
  weeklyScores: number[];
}

/**
 * One week of the playoff machine: results decided by hand rather than drawn.
 *
 * A pick settles the VP outright. Anything left unpicked -- a game with no
 * winner named, a top-half place nobody was given -- is still simulated.
 */
export interface ProjectionWeekPicks {
  week: number;
  /** Rosters picked to win their head-to-head. Means nothing in the finale. */
  winners: number[];
  /** Rosters picked to finish in the top half. Never more than there are places. */
  topHalf: number[];
}

export interface ProjectionInput {
  season: string;
  regularSeasonWeeks: number;
  weeksCompleted: number;
  playoffWeekStart: number;
  teams: ProjectionTeamInput[];
  /** Remaining regular-season weeks and who plays whom. */
  remainingSchedule: { week: number; pairs: [number, number][] }[];
  playoffFormat: PlayoffFormat;
  sims?: number;
  seed?: number;
  /** Scales every team's spread. `pace` uses 0 to make the run deterministic. */
  varianceScale?: number;
  /** The playoff machine's picks. Absent or empty, the run is the plain projection. */
  picks?: ProjectionWeekPicks[];
}

export interface ProjectionOutput {
  strategy: "monte-carlo" | "pace";
  sims: number;
  weeksRemaining: number;
  teams: ProjectedTeam[];
  projectedBracket?: PlayoffBracket;
  /**
   * What the simulation was run on, so the playoff machine can run it again in
   * the browser with picks added. The same input and no picks reproduces these
   * figures exactly.
   */
  input?: ProjectionInput;
}
