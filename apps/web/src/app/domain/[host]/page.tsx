import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { StatusPage } from "@/components/status-page";
import {
  appHosts,
  customDomainsEnabled,
  normalizeHostname,
  resolveCustomHost,
} from "@/lib/custom-domains";
import { parseRange } from "@/lib/queries";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ host: string }>;
  searchParams: Promise<{ range?: string }>;
};

/**
 * Rewrite target for customer domains (see middleware.ts). Reachable only
 * through that rewrite: asking for it on one of our own hostnames 404s, so the
 * status page has exactly one URL per domain.
 */
const findHost = cache(async (rawHost: string) => {
  if (!customDomainsEnabled()) return null;

  const requestHost = normalizeHostname((await headers()).get("host") ?? "");
  if (!requestHost || appHosts().includes(requestHost)) return null;

  const hostname = normalizeHostname(rawHost);
  if (!hostname || hostname !== requestHost) return null;

  return resolveCustomHost(hostname);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host } = await params;
  const bot = await findHost(host);
  if (!bot) return {};
  return {
    title: `${bot.botName} status`,
    description: `Live command volume, server count, and uptime for ${bot.botName}.`,
    alternates: { canonical: `https://${host}/` },
  };
}

export default async function CustomDomainPage({
  params,
  searchParams,
}: Props) {
  const bot = await findHost((await params).host);
  if (!bot) notFound();

  return (
    <StatusPage
      botId={bot.botId}
      botName={bot.botName}
      range={parseRange((await searchParams).range)}
      source="custom-domain"
    />
  );
}
