import { randomBytes } from "node:crypto";
import { resolveCname, resolveTxt } from "node:dns/promises";
import { and, eq, isNotNull } from "drizzle-orm";
import { MOCHI_SITE_URL } from "@/lib/brand";
import { db } from "@/lib/db";
import { botDomains, bots } from "@/lib/db/schema";
import { isCloud } from "@/lib/deployment";
import { getDomainProvider } from "@/lib/domain-provider";

/**
 * Custom domains for public status pages (cloud only).
 *
 * A claim hands the customer a per-claim random label under our edge domain:
 *
 *   status.mybot.com  CNAME  mochi-k7x9q2.status-pages.mochi.software
 *
 * The record itself is the ownership proof — nobody can claim a hostname they
 * cannot point at *their* label — with a TXT record as the fallback for
 * registrars that flatten or proxy CNAMEs. Only after the proof lands do we
 * ask the provider (Cloudflare for SaaS) for a certificate.
 *
 *   pending ──(dns proof)──► verified ──(ssl active)──► active
 *      │                                                 │
 *      └── expires after 48h        suspended ◄──(dns broken > 7 days)
 *
 * Serving is double-gated: a hostname resolves to a status page only while the
 * domain is `active` *and* the bot's public share link is enabled, so turning
 * sharing off instantly blanks every custom domain.
 */

export type DomainStatus = "pending" | "verified" | "active" | "suspended";
export type BotDomain = typeof botDomains.$inferSelect;

/** Unverified claims are cleaned up after this long. */
export const PENDING_TTL_MS = 48 * 60 * 60_000;
/** Grace period before a live domain whose DNS broke is taken down. */
export const SUSPEND_AFTER_MS = 7 * 24 * 60 * 60_000;
/** How often a live domain's DNS is re-checked. */
export const DNS_RECHECK_MS = 24 * 60 * 60_000;

export const TXT_PREFIX = "_mochi-verify";

/** Wildcard zone the per-claim labels live under, e.g. status-pages.mochi.software. */
export function edgeDomain(): string | null {
  const value = process.env.CUSTOM_DOMAIN_EDGE_DOMAIN?.trim().toLowerCase();
  return value ? value.replace(/\.$/, "") : null;
}

/** Hostnames the app itself answers on; never claimable, never host-routed. */
export function appHosts(): string[] {
  return (process.env.APP_DOMAINS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase().replace(/\.$/, ""))
    .filter(Boolean);
}

/** Custom domains are a cloud feature and need an edge domain to point at. */
export function customDomainsEnabled(): boolean {
  return isCloud() && edgeDomain() !== null;
}

/**
 * Lowercase, punycode, no scheme/path/port/trailing dot. Returns null when the
 * input is not a hostname at all.
 */
export function normalizeHostname(input: string): string | null {
  const trimmed = input
    .trim()
    .replace(/^[a-z]+:\/\//i, "")
    .replace(/\/.*$/, "");
  if (!trimmed) return null;
  try {
    // URL lowercases and punycodes the hostname, and drops any port.
    const { hostname } = new URL(`http://${trimmed}`);
    return hostname.replace(/\.$/, "") || null;
  } catch {
    return null;
  }
}

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Rejects everything we cannot or will not serve. Subdomains only: apex
 * domains need CNAME flattening plus enterprise-only proxying, and a flattened
 * record cannot prove ownership.
 *
 * The "at least three labels" rule treats `example.co.uk` as a subdomain. It is
 * not — but claiming it still requires control of its DNS, so the worst case is
 * a claim that never provisions.
 */
export function validateHostname(
  hostname: string,
  reserved: string[],
): string | null {
  if (hostname.length > 253) return "That hostname is too long.";
  if (hostname.startsWith("[") || /^\d+(\.\d+)*$/.test(hostname)) {
    return "IP addresses cannot be used.";
  }

  const labels = hostname.split(".");
  if (labels.length < 3) {
    return "Use a subdomain like status.yourbot.com — apex domains are not supported.";
  }
  if (!labels.every((label) => LABEL.test(label))) {
    return "That does not look like a valid hostname.";
  }
  for (const own of reserved) {
    if (hostname === own || hostname.endsWith(`.${own}`)) {
      return "That domain belongs to Mochi.";
    }
  }
  return null;
}

/** App hostnames, the edge zone, and the project site — all off-limits. */
export function reservedHosts(): string[] {
  const edge = edgeDomain();
  return [
    ...appHosts(),
    new URL(MOCHI_SITE_URL).hostname,
    ...(edge ? [edge] : []),
  ];
}

// No vowels (so labels never spell anything) and no 0/1/l lookalikes.
const LABEL_ALPHABET = "23456789bcdfghjkmnpqrstvwxz";

/** Per-claim label; the customer CNAMEs to `<label>.<edgeDomain>`. */
export function generateEdgeLabel(): string {
  let suffix = "";
  for (const byte of randomBytes(6)) {
    suffix += LABEL_ALPHABET[byte % LABEL_ALPHABET.length];
  }
  return `mochi-${suffix}`;
}

export function generateVerifyToken(): string {
  return randomBytes(16).toString("hex");
}

export function edgeTarget(edgeLabel: string): string {
  const edge = edgeDomain();
  return edge ? `${edgeLabel}.${edge}` : edgeLabel;
}

export function txtRecordName(hostname: string): string {
  return `${TXT_PREFIX}.${hostname}`;
}

/** True when either proof is present. Pure, so the matching rules are testable. */
export function dnsProofMatches(input: {
  cnames: string[];
  txts: string[][];
  target: string;
  token: string;
}): boolean {
  const target = input.target.toLowerCase().replace(/\.$/, "");
  const pointsAtUs = input.cnames.some(
    (cname) => cname.trim().toLowerCase().replace(/\.$/, "") === target,
  );
  if (pointsAtUs) return true;
  // Long TXT values arrive split into 255-byte chunks.
  return input.txts.some((chunks) => chunks.join("").trim() === input.token);
}

async function lookup<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch {
    // NXDOMAIN/NODATA are the normal "not set up yet" answer, not a failure.
    return fallback;
  }
}

/** Resolves both proofs for a claim. Never throws — missing DNS is an answer. */
export async function checkDomainProof(domain: {
  hostname: string;
  edgeLabel: string;
  verifyToken: string;
}): Promise<boolean> {
  const [cnames, txts] = await Promise.all([
    lookup(() => resolveCname(domain.hostname), [] as string[]),
    lookup(() => resolveTxt(txtRecordName(domain.hostname)), [] as string[][]),
  ]);
  return dnsProofMatches({
    cnames,
    txts,
    target: edgeTarget(domain.edgeLabel),
    token: domain.verifyToken,
  });
}

export type DomainAction =
  | "expire"
  | "verify"
  | "provision"
  | "poll"
  | "recheck"
  | "skip";

/** What the sweep should do with a row right now. */
export function nextDomainAction(
  domain: Pick<
    BotDomain,
    "status" | "createdAt" | "providerRef" | "lastCheckedAt"
  >,
  now: number,
): DomainAction {
  switch (domain.status) {
    case "pending":
      return now - domain.createdAt.getTime() >= PENDING_TTL_MS
        ? "expire"
        : "verify";
    case "verified":
      return domain.providerRef ? "poll" : "provision";
    default: {
      const last = domain.lastCheckedAt?.getTime() ?? 0;
      return now - last >= DNS_RECHECK_MS ? "recheck" : "skip";
    }
  }
}

/**
 * Status after a periodic DNS re-check. Re-pointing a broken record resumes a
 * suspended domain on its own — the certificate was never revoked.
 */
export function decideRecheck(input: {
  status: DomainStatus;
  dnsOk: boolean;
  lastOkAt: Date;
  now: number;
}): DomainStatus {
  if (input.dnsOk) return input.status === "suspended" ? "active" : input.status;
  if (input.status !== "active") return input.status;
  return input.now - input.lastOkAt.getTime() >= SUSPEND_AFTER_MS
    ? "suspended"
    : "active";
}

/** The bot a live custom hostname serves, or null. Both gates apply here. */
export async function resolveCustomHost(hostname: string): Promise<{
  botId: string;
  botName: string;
  shareId: string;
} | null> {
  const [row] = await db
    .select({ botId: bots.id, botName: bots.name, shareId: bots.shareId })
    .from(botDomains)
    .innerJoin(bots, eq(bots.id, botDomains.botId))
    .where(
      and(
        eq(botDomains.hostname, hostname),
        eq(botDomains.status, "active"),
        isNotNull(bots.shareId),
      ),
    )
    .limit(1);
  if (!row?.shareId) return null;
  return { botId: row.botId, botName: row.botName, shareId: row.shareId };
}

/** The live custom hostname for a bot, used for canonical links. */
export async function activeHostnameFor(botId: string): Promise<string | null> {
  const [row] = await db
    .select({ hostname: botDomains.hostname })
    .from(botDomains)
    .where(and(eq(botDomains.botId, botId), eq(botDomains.status, "active")))
    .limit(1);
  return row?.hostname ?? null;
}

/** A claim plus the DNS records its owner has to create. */
export type DomainView = {
  id: string;
  hostname: string;
  status: DomainStatus;
  sslStatus: string | null;
  cnameTarget: string;
  txtName: string;
  txtValue: string;
  dnsVerifiedAt: string | null;
  lastCheckedAt: string | null;
  createdAt: string;
};

export function toDomainView(domain: BotDomain): DomainView {
  return {
    id: domain.id,
    hostname: domain.hostname,
    status: domain.status as DomainStatus,
    sslStatus: domain.sslStatus,
    cnameTarget: edgeTarget(domain.edgeLabel),
    txtName: txtRecordName(domain.hostname),
    txtValue: domain.verifyToken,
    dnsVerifiedAt: domain.dnsVerifiedAt?.toISOString() ?? null,
    lastCheckedAt: domain.lastCheckedAt?.toISOString() ?? null,
    createdAt: domain.createdAt.toISOString(),
  };
}

export async function listDomainsForBot(botId: string): Promise<BotDomain[]> {
  return db
    .select()
    .from(botDomains)
    .where(eq(botDomains.botId, botId))
    .orderBy(botDomains.createdAt);
}

export async function getDomainForBot(
  botId: string,
  domainId: string,
): Promise<BotDomain | null> {
  const [row] = await db
    .select()
    .from(botDomains)
    .where(and(eq(botDomains.id, domainId), eq(botDomains.botId, botId)))
    .limit(1);
  return row ?? null;
}

/**
 * Launch capacity. Provider hostnames cost us money past the first hundred, so
 * slots are first-come-first-served and counted per *user*, not per domain —
 * whoever already holds one keeps it once the cap is reached.
 */
export async function customDomainSlots(userId: string): Promise<{
  used: number;
  held: boolean;
}> {
  const owners = await db
    .selectDistinct({ ownerUserId: bots.ownerUserId })
    .from(botDomains)
    .innerJoin(bots, eq(bots.id, botDomains.botId));
  return {
    used: owners.length,
    held: owners.some((owner) => owner.ownerUserId === userId),
  };
}

async function update(
  id: string,
  values: Partial<BotDomain>,
): Promise<BotDomain> {
  const [row] = await db
    .update(botDomains)
    .set(values)
    .where(eq(botDomains.id, id))
    .returning();
  return row;
}

/**
 * Asks the provider for a certificate. With no provider configured the claim
 * stays `verified` — an operator can provision by hand and flip it.
 */
export async function provisionDomain(domain: BotDomain): Promise<BotDomain> {
  const provider = getDomainProvider();
  if (!provider) return domain;

  const created = await provider.create(domain.hostname);
  const live = created.status === "active" && created.sslStatus === "active";
  return update(domain.id, {
    providerRef: created.ref,
    sslStatus: created.sslStatus,
    status: live ? "active" : "verified",
  });
}

/** Re-reads provider state; flips to `active` once the certificate is issued. */
export async function pollDomain(domain: BotDomain): Promise<BotDomain> {
  const provider = getDomainProvider();
  if (!provider || !domain.providerRef) return domain;

  const current = await provider.get(domain.providerRef);
  if (!current) {
    // Gone at the provider — drop the ref so the next sweep re-creates it.
    return update(domain.id, { providerRef: null, sslStatus: null });
  }
  const live = current.status === "active" && current.sslStatus === "active";
  return update(domain.id, {
    sslStatus: current.sslStatus,
    status: live ? "active" : domain.status,
  });
}

/**
 * Status once the DNS proof lands: a new claim becomes `verified`, and a
 * suspended domain goes straight back to `active` if its certificate outlived
 * the outage.
 */
export function statusAfterProof(
  status: DomainStatus,
  sslStatus: string | null,
): DomainStatus {
  if (status === "pending") return "verified";
  if (status === "suspended") {
    return sslStatus === "active" ? "active" : "verified";
  }
  return status;
}

/** Runs the DNS proof and, on success, moves the claim towards `active`. */
export async function verifyDomain(domain: BotDomain): Promise<BotDomain> {
  const now = new Date();
  if (!(await checkDomainProof(domain))) {
    return update(domain.id, { lastCheckedAt: now });
  }

  const verified = await update(domain.id, {
    status: statusAfterProof(domain.status as DomainStatus, domain.sslStatus),
    dnsVerifiedAt: now,
    lastCheckedAt: now,
  });
  return verified.providerRef ? pollDomain(verified) : provisionDomain(verified);
}

/** Removes the claim and, best-effort, the provider's custom hostname. */
export async function revokeDomain(domain: BotDomain): Promise<void> {
  const provider = getDomainProvider();
  if (provider && domain.providerRef) {
    try {
      await provider.remove(domain.providerRef);
    } catch (err) {
      // Dropping the row matters more than an orphaned provider hostname, which
      // a later claim of the same hostname reuses anyway.
      console.error(
        `[mochi] failed to remove ${domain.hostname} at the domain provider`,
        err,
      );
    }
  }
  await db.delete(botDomains).where(eq(botDomains.id, domain.id));
}

async function sweepDomain(domain: BotDomain, now: number): Promise<void> {
  switch (nextDomainAction(domain, now)) {
    case "expire":
      await revokeDomain(domain);
      return;
    case "verify":
      await verifyDomain(domain);
      return;
    case "provision":
      await provisionDomain(domain);
      return;
    case "poll":
      await pollDomain(domain);
      return;
    case "recheck": {
      const dnsOk = await checkDomainProof(domain);
      const status = decideRecheck({
        status: domain.status as DomainStatus,
        dnsOk,
        lastOkAt: domain.dnsVerifiedAt ?? domain.createdAt,
        now,
      });
      await update(domain.id, {
        status,
        lastCheckedAt: new Date(now),
        ...(dnsOk ? { dnsVerifiedAt: new Date(now) } : {}),
      });
      return;
    }
    case "skip":
      return;
  }
}

/**
 * Advances every claim one step: expiring stale ones, verifying DNS, polling
 * certificates, and suspending domains whose DNS has been broken for a week.
 * Runs every few minutes (instrumentation-node, CUSTOM_DOMAINS=1).
 */
export async function runCustomDomainSweep(): Promise<void> {
  if (!customDomainsEnabled()) return;

  const now = Date.now();
  const rows = await db.select().from(botDomains);
  for (const domain of rows) {
    try {
      await sweepDomain(domain, now);
    } catch (err) {
      console.error(`[mochi] domain sweep failed for ${domain.hostname}`, err);
    }
  }
}
