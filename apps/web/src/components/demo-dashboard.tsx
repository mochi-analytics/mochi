import { JoinsLeavesChart } from "@/components/charts/joins-leaves-chart";
import { TimeSeriesChart } from "@/components/charts/time-series-chart";
import { RangePicker } from "@/components/range-picker";
import { StatTile } from "@/components/stat-tile";
import { DEMO_COMMANDS, getDemoData, getDemoStats } from "@/lib/demo-data";
import { formatCompact, formatMs, formatPercent } from "@/lib/format";
import type { Range } from "@/lib/queries";

export function DemoDashboard({ range }: { range: Range }) {
  const data = getDemoData(range);
  const stats = getDemoStats(range);

  return (
    <div className="space-y-6">
      <RangePicker current={range} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <StatTile label="Servers" value={formatCompact(stats.guildCount)} delta={{ value: 146, upIsGood: true }} />
        <StatTile label="Commands" value={formatCompact(stats.commands)} delta={{ value: 18.4, upIsGood: true, suffix: "%", note: "vs prev." }} />
        <StatTile label="Unique users" value={formatCompact(stats.uniqueUsers)} delta={{ value: 12.7, upIsGood: true, suffix: "%", note: "vs prev." }} />
        <StatTile label="Error rate" value={formatPercent(stats.errorRate)} delta={{ value: -0.2, upIsGood: false, suffix: "pp", note: "vs prev." }} />
        <StatTile label="p95 latency" value={formatMs(stats.p95Ms)} delta={{ value: -8.1, upIsGood: false, suffix: "%", note: "vs prev." }} />
        <StatTile label="Joins / leaves" value={`${stats.joins} / ${stats.leaves}`} />
      </div>

      <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="mb-4 text-sm font-semibold">Servers over time</h2>
        <TimeSeriesChart data={data.guilds} bucket={data.bucket} label="Servers" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-4 text-sm font-semibold">Commands</h2>
          <TimeSeriesChart data={data.commands} previous={data.previous} bucket={data.bucket} label="Commands" />
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-4 text-sm font-semibold">Server joins &amp; leaves</h2>
          <JoinsLeavesChart data={data.growth} bucket={data.bucket} />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <h2 className="text-sm font-semibold">Top commands</h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">Usage, reach, reliability, and tail latency in one view.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="text-xs text-zinc-500 dark:text-zinc-400">
              <tr>{["Command", "Uses", "Unique users", "Success rate", "p95 latency"].map((label) => <th key={label} className="px-5 py-3 font-medium">{label}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {DEMO_COMMANDS.map((command) => (
                <tr key={command.name}>
                  <td className="px-5 py-3 font-mono font-medium">{command.name}</td>
                  <td className="px-5 py-3">{command.uses.toLocaleString()}</td>
                  <td className="px-5 py-3">{command.users.toLocaleString()}</td>
                  <td className="px-5 py-3">{command.successRate}%</td>
                  <td className="px-5 py-3">{command.p95} ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
