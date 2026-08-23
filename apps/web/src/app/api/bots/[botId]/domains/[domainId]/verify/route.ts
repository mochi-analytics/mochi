import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireBotWrite } from "@/lib/api";
import {
  customDomainsEnabled,
  getDomainForBot,
  toDomainView,
  verifyDomain,
} from "@/lib/custom-domains";
import { rateLimitResponse } from "@/lib/rate-limit";

type Params = { params: Promise<{ botId: string; domainId: string }> };

/** Each check is a live DNS resolution plus, on success, a provider call. */
const VERIFY_RULE = { limit: 12, windowMs: 5 * 60_000 };

/**
 * On-demand version of the sweep's verify step, so the settings page can say
 * "check now" instead of making people wait for the next pass.
 */
export async function POST(req: Request, { params }: Params) {
  const { botId, domainId } = await params;
  const access = await requireBotWrite(botId);
  if ("response" in access) return access.response;
  if (!customDomainsEnabled()) return jsonError(404, "Not found");
  if (!z.string().uuid().safeParse(domainId).success) {
    return jsonError(404, "Domain not found");
  }

  const limited = await rateLimitResponse(req, "domain-verify", VERIFY_RULE);
  if (limited) return limited;

  const domain = await getDomainForBot(access.bot.id, domainId);
  if (!domain) return jsonError(404, "Domain not found");

  const updated = await verifyDomain(domain);
  return NextResponse.json({ domain: toDomainView(updated) });
}
