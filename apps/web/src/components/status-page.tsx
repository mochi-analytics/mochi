import { MochiLogo } from "@/components/mochi-logo";
import { OverviewDashboard } from "@/components/overview-dashboard";
import { ThemeToggle } from "@/components/theme-toggle";
import { mochiAttributionUrl } from "@/lib/brand";
import type { Range } from "@/lib/queries";

/**
 * The public read-only stats page, served both at `/share/<shareId>` and from
 * a bot's own custom domain.
 */
export function StatusPage({
  botId,
  botName,
  range,
  source,
}: {
  botId: string;
  botName: string;
  range: Range;
  /** Attribution ref, so we can tell shared links from custom domains. */
  source: string;
}) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <span className="text-lg font-semibold tracking-tight">{botName}</span>
          <span className="flex items-center gap-3">
            <a
              href={mochiAttributionUrl(source)}
              target="_blank"
              rel="noopener"
              className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-600 dark:text-zinc-500 dark:hover:text-zinc-300"
            >
              stats by <MochiLogo className="h-3.5 w-3.5" /> Mochi
            </a>
            <ThemeToggle />
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">
        <OverviewDashboard
          botId={botId}
          range={range}
          emptyState={
            <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">
              No data yet.
            </p>
          }
        />
      </main>
    </div>
  );
}
