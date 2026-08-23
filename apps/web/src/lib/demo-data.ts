import type { Range } from "@/lib/queries";

const DAY = 86_400_000;

export type DemoPoint = { t: number; value: number };
export type DemoGrowthPoint = { t: number; joins: number; leaves: number };

const THIRTY_DAY_STATS = {
  guildCount: 2_847,
  commands: 186_429,
  uniqueUsers: 41_862,
  errorRate: 0.7,
  p95Ms: 284,
  joins: 193,
  leaves: 47,
};

export function getDemoStats(range: Range) {
  const factor = range === "24h" ? 1 / 30 : range === "7d" ? 7 / 30 : range === "90d" ? 2.82 : 1;
  return {
    ...THIRTY_DAY_STATS,
    commands: Math.round(THIRTY_DAY_STATS.commands * factor),
    uniqueUsers: Math.round(THIRTY_DAY_STATS.uniqueUsers * Math.pow(factor, 0.72)),
    joins: Math.round(THIRTY_DAY_STATS.joins * factor),
    leaves: Math.round(THIRTY_DAY_STATS.leaves * factor),
  };
}

export const DEMO_COMMANDS = [
  { name: "/play", uses: 61_204, users: 18_923, successRate: 99.6, p95: 241 },
  { name: "/queue", uses: 39_887, users: 14_205, successRate: 99.8, p95: 118 },
  { name: "/skip", uses: 31_460, users: 12_718, successRate: 99.9, p95: 96 },
  { name: "/playlist", uses: 22_091, users: 8_442, successRate: 98.9, p95: 391 },
  { name: "/lyrics", uses: 17_503, users: 7_104, successRate: 98.2, p95: 612 },
  { name: "/help", uses: 14_284, users: 9_836, successRate: 100, p95: 54 },
];

function noise(index: number, seed: number) {
  const x = Math.sin((index + 1) * (seed + 3) * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function pointTime(daysAgo: number) {
  const now = new Date();
  now.setUTCHours(0, 0, 0, 0);
  return now.getTime() - daysAgo * DAY;
}

export function getDemoData(range: Range) {
  const days = range === "24h" ? 1 : range === "7d" ? 7 : range === "90d" ? 90 : 30;
  const points = range === "24h" ? 24 : days;
  const step = range === "24h" ? DAY / 24 : DAY;
  const end = pointTime(0);

  const commands: DemoPoint[] = [];
  const previous: DemoPoint[] = [];
  const guilds: DemoPoint[] = [];
  const growth: DemoGrowthPoint[] = [];

  for (let i = 0; i <= points; i += 1) {
    const t = end - (points - i) * step;
    const weekday = new Date(t).getUTCDay();
    const weekend = weekday === 0 || weekday === 6 ? 1.16 : 1;
    const scale = range === "24h" ? 250 : 5_750;
    const daily = scale * weekend * (0.86 + noise(i, 2) * 0.28);
    commands.push({ t, value: Math.round(daily) });
    previous.push({ t, value: Math.round(daily * (0.84 + noise(i, 7) * 0.08)) });

    const progress = i / points;
    guilds.push({
      t,
      value: Math.round(2_701 + progress * 146 + (noise(i, 5) - 0.5) * 8),
    });
    growth.push({
      t,
      joins: Math.max(0, Math.round((days > 30 ? 3 : 6) + noise(i, 11) * 5)),
      leaves: Math.max(0, Math.round((days > 30 ? 1 : 1.4) + noise(i, 17) * 2)),
    });
  }

  return { commands, previous, guilds, growth, bucket: range === "24h" ? "hour" as const : "day" as const };
}
