"use client";

import Podium from "./Podium";
import { playoffRoundLabel } from "@/lib/rounds";
import type { PlayoffBracket, PlayoffMatchupResult, PlayoffTeamResult } from "@/lib/types";

interface Props {
  bracket: PlayoffBracket;
}

// Every card is the same height -- byes included -- so a card's centre is a
// pure function of its slot, and the connectors can be drawn in pixels rather
// than guessed at in percentages.
const COL_WIDTH = 208;
const GAP_WIDTH = 36;
const ROW_HEIGHT = 34;
const CARD_HEIGHT = ROW_HEIGHT * 2 + 2; // two rows plus the 1px borders
const SLOT_GAP = 16;
const SLOT_HEIGHT = CARD_HEIGHT + SLOT_GAP;

/** Vertical centre, in px, of match `idx` of `count` in a bracket `height` tall. */
function centerY(idx: number, count: number, height: number) {
  return ((2 * idx + 1) / (2 * count)) * height;
}

function Seed({ seed }: { seed?: number }) {
  return (
    <span className="w-4 shrink-0 text-right text-[11px] tabular-nums text-gray-400 dark:text-gray-500">
      {seed ?? ""}
    </span>
  );
}

function TeamRow({
  team,
  matchup,
  decided,
}: {
  team: PlayoffTeamResult;
  matchup: PlayoffMatchupResult;
  decided: boolean;
}) {
  const winner = decided && team.won;
  const loser = decided && !team.won;
  // A projected bracket has no scores, and an unplayed game has none yet.
  const showPoints = !matchup.projected && matchup.status !== "upcoming";

  return (
    <div
      className={`flex items-center gap-2 px-2.5 text-sm ${
        winner
          ? "bg-green-50 dark:bg-green-900/25 font-semibold text-green-900 dark:text-green-100"
          : loser
            ? "text-gray-400 dark:text-gray-500"
            : "text-gray-800 dark:text-gray-200"
      }`}
      style={{ height: ROW_HEIGHT }}
    >
      <Seed seed={team.seed} />
      <span className="flex-1 truncate">{team.governorName}</span>
      <span className="font-mono tabular-nums text-[13px]">
        {showPoints ? team.points.toFixed(2) : matchup.projected ? "" : "—"}
      </span>
    </div>
  );
}

function PlaceholderRow({ label }: { label: string }) {
  return (
    <div
      className="flex items-center gap-2 px-2.5 text-xs italic text-gray-400 dark:text-gray-500"
      style={{ height: ROW_HEIGHT }}
    >
      <Seed />
      <span>{label}</span>
    </div>
  );
}

function MatchupCard({ matchup }: { matchup: PlayoffMatchupResult }) {
  const live = matchup.status === "live";
  const decided = matchup.projected ? true : matchup.status === "final" || matchup.status === undefined;
  const border = live
    ? "border-amber-300 dark:border-amber-700"
    : "border-gray-200 dark:border-gray-700";

  return (
    <div
      className={`rounded-lg border ${border} overflow-hidden bg-white dark:bg-gray-900 shadow-sm divide-y divide-gray-100 dark:divide-gray-800 ${
        matchup.isBye ? "border-dashed" : ""
      }`}
      style={{ height: CARD_HEIGHT }}
    >
      {matchup.isBye ? (
        <>
          <div
            className="flex items-center gap-2 px-2.5 text-sm font-medium text-gray-800 dark:text-gray-200"
            style={{ height: ROW_HEIGHT }}
          >
            <Seed seed={matchup.teams[0]?.seed} />
            <span className="flex-1 truncate">{matchup.teams[0]?.governorName}</span>
          </div>
          <PlaceholderRow label="First-round bye" />
        </>
      ) : (
        [0, 1].map((i) => {
          const team = matchup.teams[i];
          return team ? (
            <TeamRow key={team.rosterId} team={team} matchup={matchup} decided={decided} />
          ) : (
            <PlaceholderRow key={`tbd-${i}`} label="TBD" />
          );
        })
      )}
    </div>
  );
}

function Connectors({
  from,
  to,
  height,
}: {
  from: number;
  to: number;
  height: number;
}) {
  const mid = GAP_WIDTH / 2;
  const paths: string[] = [];
  for (let j = 0; j < to; j++) {
    const yOut = centerY(j, to, height);
    const feeders = [2 * j, 2 * j + 1].filter((i) => i < from).map((i) => centerY(i, from, height));
    for (const y of feeders) paths.push(`M0 ${y} H${mid}`);
    if (feeders.length > 0) {
      const ys = [...feeders, yOut];
      paths.push(`M${mid} ${Math.min(...ys)} V${Math.max(...ys)}`);
    }
    paths.push(`M${mid} ${yOut} H${GAP_WIDTH}`);
  }
  return (
    <svg
      width={GAP_WIDTH}
      height={height}
      className="shrink-0 text-gray-300 dark:text-gray-600"
      aria-hidden="true"
    >
      <path d={paths.join(" ")} fill="none" stroke="currentColor" strokeWidth={1.5} />
    </svg>
  );
}

export default function PlayoffBracket({ bracket }: Props) {
  const { rounds, podium, season, complete } = bracket;

  if (rounds.length === 0) {
    return (
      <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-6 text-center text-sm text-gray-500 dark:text-gray-400">
        No playoff data available for this season.
      </div>
    );
  }

  const maxRound = rounds.reduce((max, r) => Math.max(max, r.round), 0);
  const byRound = new Map<number, PlayoffMatchupResult[]>();
  for (const r of rounds) {
    if (!byRound.has(r.round)) byRound.set(r.round, []);
    byRound.get(r.round)!.push(r);
  }
  const roundNumbers = Array.from(byRound.keys()).sort((a, b) => a - b);
  const slotCount = Math.max(...roundNumbers.map((r) => byRound.get(r)!.length));
  const height = slotCount * SLOT_HEIGHT;

  return (
    // The podium sits outside the bracket subtree on purpose, so the bracket
    // owns its own width and scrolls inside itself on a phone instead of
    // widening the page.
    <div className="flex flex-col lg:flex-row-reverse gap-6 lg:items-start">
      {complete && podium && (
        <Podium podium={podium} season={season} className="w-full lg:w-56 shrink-0" />
      )}

      <div className="w-full lg:flex-1 min-w-0 overflow-x-auto pb-2">
        <div style={{ width: "max-content" }}>
          <div className="flex mb-3">
            {roundNumbers.map((round, roundIdx) => {
              const matchups = byRound.get(round)!;
              const live = matchups.some((m) => m.status === "live");
              return (
                <div
                  key={round}
                  className="text-center"
                  style={{
                    width: COL_WIDTH,
                    marginRight: roundIdx < roundNumbers.length - 1 ? GAP_WIDTH : 0,
                  }}
                >
                  <h3 className="text-xs font-semibold text-gray-600 dark:text-gray-300 uppercase tracking-wide">
                    {playoffRoundLabel(round, maxRound)}
                  </h3>
                  <p className="mt-0.5 text-[11px] text-gray-400 dark:text-gray-500">
                    Week {matchups[0].week}
                    {live && (
                      <span className="ml-1.5 inline-flex items-center gap-1 rounded-full bg-amber-100 dark:bg-amber-900/40 px-1.5 py-px font-semibold uppercase tracking-wide text-[10px] text-amber-800 dark:text-amber-200">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                        Live
                      </span>
                    )}
                  </p>
                </div>
              );
            })}
          </div>

          <div className="flex">
            {roundNumbers.map((round, roundIdx) => {
              const matchups = byRound.get(round)!;
              const next = roundNumbers[roundIdx + 1];
              return (
                <div key={round} className="flex">
                  <div className="relative shrink-0" style={{ width: COL_WIDTH, height }}>
                    {matchups.map((matchup, idx) => (
                      <div
                        key={idx}
                        className="absolute left-0 right-0"
                        style={{ top: centerY(idx, matchups.length, height) - CARD_HEIGHT / 2 }}
                      >
                        <MatchupCard matchup={matchup} />
                      </div>
                    ))}
                  </div>
                  {next !== undefined && (
                    <Connectors from={matchups.length} to={byRound.get(next)!.length} height={height} />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
