import { eq } from "drizzle-orm";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { StatusPage } from "@/components/status-page";
import { activeHostnameFor } from "@/lib/custom-domains";
import { db } from "@/lib/db";
import { bots } from "@/lib/db/schema";
import { parseRange } from "@/lib/queries";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ shareId: string }>;
  searchParams: Promise<{ range?: string }>;
};

const findBot = cache(async (shareId: string) => {
  if (!z.string().uuid().safeParse(shareId).success) return null;
  const [bot] = await db
    .select({ id: bots.id, name: bots.name })
    .from(bots)
    .where(eq(bots.shareId, shareId))
    .limit(1);
  return bot ?? null;
});

/**
 * When the bot serves this page from its own domain too, that domain is the
 * canonical copy — the owner gets the search traffic, and the two URLs stop
 * competing with each other.
 */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const bot = await findBot((await params).shareId);
  if (!bot) return {};
  const hostname = await activeHostnameFor(bot.id);
  return hostname ? { alternates: { canonical: `https://${hostname}/` } } : {};
}

/** Public read-only stats page — no auth, addressed by unguessable share id. */
export default async function SharePage({ params, searchParams }: Props) {
  const bot = await findBot((await params).shareId);
  if (!bot) notFound();

  return (
    <StatusPage
      botId={bot.id}
      botName={bot.name}
      range={parseRange((await searchParams).range)}
      source="share"
    />
  );
}
