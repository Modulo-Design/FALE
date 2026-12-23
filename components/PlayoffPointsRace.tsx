"use client";

import type { PlayoffPointsRow, PlayoffPointsTally } from "@/lib/types";

interface Props {
  tally: PlayoffPointsTally;
  /** True once the bracket is decided, so the leader has earned the pick rather than leads for it. */
  complete: boolean;
  /**
   * Whether this season's table names a 2.15 winner. Only the season in
   * progress does: the pick is not recorded for past seasons, so their tables
   * show the scoring alone.
   */
  awardsPick: boolean;
}

const fmt = (n: number) => n.toFixed(2);

function WeekCells({
  row,
  weeks,
  liveWeek,
  anyPlayed,
}: {
  row: PlayoffPointsRow;
  weeks: number[];
  liveWeek?: number;
  anyPlayed: boolean;
}) {
  return (
    <>
      {row.weekly.map((points, i) => (
        <td
          key={weeks[i]}
          className={`px-2 sm:px-3 py-2 text-right font-mono tabular-nums ${weeks[i] === liveWeek ? "italic" : ""}`}
        >
          {points == null ? "—" : fmt(points)}
        </td>
      ))}
      <td className="px-2 sm:px-3 py-2 text-right font-mono tabular-nums font-semibold">
        {anyPlayed ? fmt(row.total) : "—"}
      </td>
    </>
  );
}

/**
 * Every team's points across the playoff weeks. The league awards the
 * highest-scoring team outside the playoff field a compensatory 2.15 pick in
 * the rookie draft; playoff teams are listed for reference but not ranked.
 */
export default function PlayoffPointsRace({ tally, complete, awardsPick }: Props) {
  const { weeks, liveWeek, rows } = tally;
  const anyPlayed = rows.some((r) => r.weekly.some((p) => p != null));
  const contenders = rows.filter((r) => !r.inPlayoffs);
  // Teams that tanked the end of the regular season stay in the table, greyed
  // out, but cannot win the pick.
  const eligible = contenders.filter((r) => !r.tanking);
  const anyTanking = contenders.length > eligible.length;
  const leader = anyPlayed && awardsPick ? eligible[0] : undefined;
  const runnerUp = eligible[1];
  // A tie at the top is shared until someone separates.
  const leaders = leader ? eligible.filter((r) => r.total === leader.total) : [];
  const rankOf = new Map(eligible.map((r, i) => [r.rosterId, i + 1]));
  // Already sorted by total, like the contenders above them.
  const playoffTeams = rows.filter((r) => r.inPlayoffs);

  const firstWeek = weeks[0];
  const lastWeek = weeks[weeks.length - 1];

  return (
    <section className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-1">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">
          Playoff-weeks scoring
        </h3>
        <span className="text-xs text-gray-500 dark:text-gray-400">
          Weeks {firstWeek}–{lastWeek}
        </span>
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
        Total points over the playoff weeks. The highest-scoring team that missed the playoffs
        earns the compensatory <span className="font-semibold">2.15</span> pick in the rookie
        draft. Playoff teams are listed below for reference.
      </p>

      {leader && (
        <div className="mb-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20 px-4 py-3 text-sm">
          <span className="text-emerald-900 dark:text-emerald-100">
            <span className="font-semibold">{leaders.map((r) => r.governorName).join(" & ")}</span>{" "}
            {complete
              ? leaders.length > 1
                ? "tie for pick 2.15"
                : "earns pick 2.15"
              : leaders.length > 1
                ? "are tied for pick 2.15"
                : "leads the race for pick 2.15"}{" "}
            with {fmt(leader.total)} pts
          </span>
          {leaders.length === 1 && runnerUp && (
            <span className="text-emerald-700 dark:text-emerald-300">
              {" "}
              · {fmt(leader.total - runnerUp.total)} ahead of {runnerUp.governorName}
            </span>
          )}
          {anyTanking && (
            <span className="block text-xs text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
              Teams that tanked the end of the regular season are not eligible.
            </span>
          )}
          {liveWeek != null && (
            <span className="block text-xs text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">
              Includes week {liveWeek}, still being played.
            </span>
          )}
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 dark:bg-gray-800/60 text-xs text-gray-500 dark:text-gray-400">
            <tr>
              <th className="px-2 sm:px-3 py-2 text-left font-medium w-10">#</th>
              <th className="px-2 sm:px-3 py-2 text-left font-medium">Governor</th>
              {weeks.map((week) => (
                <th key={week} className="px-2 sm:px-3 py-2 text-right font-medium whitespace-nowrap">
                  Wk {week}
                  {week === liveWeek && (
                    <span className="ml-1 text-[10px] font-semibold uppercase text-amber-600 dark:text-amber-400">
                      live
                    </span>
                  )}
                </th>
              ))}
              <th className="px-2 sm:px-3 py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {contenders.map((row) => {
              const isLeader = leaders.some((l) => l.rosterId === row.rosterId);
              return (
                <tr
                  key={row.rosterId}
                  className={
                    isLeader
                      ? "bg-emerald-50/70 dark:bg-emerald-900/15"
                      : row.tanking
                        ? "text-gray-400 dark:text-gray-500"
                        : "text-gray-800 dark:text-gray-200"
                  }
                >
                  <td className="px-2 sm:px-3 py-2 tabular-nums text-gray-500 dark:text-gray-400">
                    {rankOf.get(row.rosterId)}
                  </td>
                  <td className="px-2 sm:px-3 py-2 whitespace-nowrap">
                    <span className={isLeader ? "font-semibold text-emerald-900 dark:text-emerald-100" : ""}>
                      {row.governorName}
                    </span>
                    {isLeader && (
                      <span className="ml-2 rounded bg-emerald-600 px-1.5 py-px text-[10px] font-bold text-white">
                        2.15
                      </span>
                    )}
                    {row.tanking && (
                      <span className="ml-2 rounded border border-gray-200 dark:border-gray-700 px-1.5 py-px text-[10px] uppercase tracking-wide">
                        Tanking · ineligible
                      </span>
                    )}
                  </td>
                  <WeekCells row={row} weeks={weeks} liveWeek={liveWeek} anyPlayed={anyPlayed} />
                </tr>
              );
            })}
          </tbody>
          {playoffTeams.length > 0 && (
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800 border-t-2 border-gray-200 dark:border-gray-700">
              <tr className="bg-gray-50 dark:bg-gray-800/60">
                <td
                  colSpan={weeks.length + 3}
                  className="px-2 sm:px-3 py-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400"
                >
                  Playoff teams · not eligible
                </td>
              </tr>
              {playoffTeams.map((row) => (
                <tr key={row.rosterId} className="text-gray-400 dark:text-gray-500">
                  <td className="px-2 sm:px-3 py-2" />
                  <td className="px-2 sm:px-3 py-2 whitespace-nowrap">
                    {row.governorName}
                    {row.seed != null && (
                      <span className="ml-2 text-[10px] uppercase tracking-wide">{row.seed} seed</span>
                    )}
                  </td>
                  <WeekCells row={row} weeks={weeks} liveWeek={liveWeek} anyPlayed={anyPlayed} />
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
      <p className="mt-2 text-[11px] text-gray-400 dark:text-gray-500">
        Counts the {weeks.length} bracket weeks only; the week Sleeper posts after the championship
        is not included.
      </p>
    </section>
  );
}
