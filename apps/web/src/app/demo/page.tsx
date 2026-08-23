import type { Metadata } from "next";
import Link from "next/link";
import { DemoDashboard } from "@/components/demo-dashboard";
import { MochiLogo } from "@/components/mochi-logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { parseRange } from "@/lib/queries";

export const metadata: Metadata = {
  title: "Live demo | Mochi Analytics for Discord Bots",
  description: "Explore a realistic, read-only Mochi Analytics dashboard with Discord bot command usage, growth, reliability, and latency data.",
};

export default async function DemoPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  const range = parseRange((await searchParams).range);

  return (
    <div className="min-h-screen">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2">
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
            <MochiLogo className="h-6 w-6" /> Mochi Analytics
          </Link>
          <span className="flex items-center gap-3">
            <a href="https://mochi.software/introduction" className="text-sm text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white">Documentation</a>
            <Link href="/signup" className="rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900">Start tracking</Link>
            <ThemeToggle />
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <div className="mb-2 inline-flex rounded-full bg-pink-100 px-2.5 py-1 text-xs font-medium text-pink-800 dark:bg-pink-950 dark:text-pink-200">Public demo · sample data</div>
            <h1 className="text-3xl font-semibold tracking-tight">Melody Bot analytics</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-600 dark:text-zinc-400">See what Mochi Analytics reveals before connecting a bot. This read-only dashboard uses realistic sample data and stores no visitor information.</p>
          </div>
        </div>
        <DemoDashboard range={range} />
        <section className="mt-8 rounded-xl bg-zinc-900 px-6 py-7 text-white dark:bg-zinc-100 dark:text-zinc-900 sm:flex sm:items-center sm:justify-between">
          <div><h2 className="text-lg font-semibold">Get your first event in under five minutes</h2><p className="mt-1 text-sm text-zinc-300 dark:text-zinc-600">Connect discord.js, discord.py, or any bot through the HTTP API.</p></div>
          <Link href="/signup" className="mt-4 inline-flex rounded-md bg-white px-4 py-2 text-sm font-medium text-zinc-900 dark:bg-zinc-900 dark:text-white sm:mt-0">Create a free account</Link>
        </section>
      </main>
    </div>
  );
}
