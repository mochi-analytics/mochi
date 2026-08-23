import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, parseBody, requireBotAccess, requireBotWrite } from "@/lib/api";
import {
  customDomainSlots,
  customDomainsEnabled,
  generateEdgeLabel,
  generateVerifyToken,
  listDomainsForBot,
  normalizeHostname,
  reservedHosts,
  toDomainView,
  validateHostname,
} from "@/lib/custom-domains";
import { db } from "@/lib/db";
import { botDomains } from "@/lib/db/schema";
import {
  CLOUD_CUSTOM_DOMAIN_SLOTS,
  customDomainQuotaFor,
} from "@/lib/deployment";
import { rateLimitResponse } from "@/lib/rate-limit";

type Params = { params: Promise<{ botId: string }> };

const bodySchema = z.object({ hostname: z.string().min(1).max(255) });

/** DNS lookups are slow and claims are cheap to spam. */
const CLAIM_RULE = { limit: 10, windowMs: 60 * 60_000 };

const SLOTS_EXHAUSTED =
  `During launch, custom domains are limited to the first ${CLOUD_CUSTOM_DOMAIN_SLOTS} users — ` +
  "all slots are taken right now. More availability is coming soon.";

/** Custom domains this bot has claimed, with their DNS instructions. */
export async function GET(_req: Request, { params }: Params) {
  const { botId } = await params;
  const access = await requireBotAccess(botId);
  if ("response" in access) return access.response;
  if (!customDomainsEnabled()) return jsonError(404, "Not found");

  const domains = await listDomainsForBot(access.bot.id);
  return NextResponse.json({ domains: domains.map(toDomainView) });
}

/** Claims a hostname. Verification happens later, against DNS. */
export async function POST(req: Request, { params }: Params) {
  const { botId } = await params;
  const access = await requireBotWrite(botId);
  if ("response" in access) return access.response;
  if (!customDomainsEnabled()) return jsonError(404, "Not found");

  const limited = await rateLimitResponse(req, "domain-claim", CLAIM_RULE);
  if (limited) return limited;

  const parsed = await parseBody(req, bodySchema);
  if ("response" in parsed) return parsed.response;

  const hostname = normalizeHostname(parsed.data.hostname);
  if (!hostname) return jsonError(400, "That does not look like a hostname.");

  const invalid = validateHostname(hostname, reservedHosts());
  if (invalid) return jsonError(400, invalid);

  const quota = customDomainQuotaFor(access.user.role);
  if (quota !== null) {
    if (quota === 0) return jsonError(403, "Custom domains are not available.");
    const existing = await listDomainsForBot(access.bot.id);
    if (existing.length >= quota) {
      return jsonError(
        409,
        quota === 1
          ? "This bot already has a custom domain — remove it first."
          : `This bot is limited to ${quota} custom domains.`,
      );
    }

    const slots = await customDomainSlots(access.user.id);
    if (!slots.held && slots.used >= CLOUD_CUSTOM_DOMAIN_SLOTS) {
      return jsonError(403, SLOTS_EXHAUSTED);
    }
  }

  try {
    const [created] = await db
      .insert(botDomains)
      .values({
        botId: access.bot.id,
        hostname,
        edgeLabel: generateEdgeLabel(),
        verifyToken: generateVerifyToken(),
      })
      .returning();
    return NextResponse.json({ domain: toDomainView(created) }, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err, "bot_domains_hostname_unique")) {
      return jsonError(409, "That hostname is already claimed.");
    }
    throw err;
  }
}

type PostgresError = { code?: string; constraint_name?: string };

/**
 * The hostname is unique across every tenant, so two people claiming the same
 * one is a normal conflict rather than a server error. Drizzle wraps the driver
 * error, so the real one is one `cause` down.
 */
function isUniqueViolation(err: unknown, constraint: string): boolean {
  const candidates = [err, err instanceof Error ? err.cause : undefined];
  return candidates.some((candidate) => {
    const pg = candidate as PostgresError | undefined;
    return pg?.code === "23505" && pg.constraint_name === constraint;
  });
}
