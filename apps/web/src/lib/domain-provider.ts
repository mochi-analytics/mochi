/**
 * TLS provisioning for customer-owned hostnames.
 *
 * Mochi Cloud runs behind Cloudflare for SaaS: a custom hostname is registered
 * on our zone, Cloudflare issues and renews its certificate, and traffic
 * arrives at the existing origin with the original `Host` header intact. The
 * provider sits behind this interface so switching to a vendor (cnames.dev,
 * Approximated, …) or to a self-managed Caddy edge only touches this file.
 *
 * Unconfigured (self-hosted, or cloud before the zone exists) resolves to
 * `null`: claims still verify by DNS, they just stop at `verified` until a
 * provider can issue the certificate.
 */

export type ProviderHostname = {
  /** Opaque provider id, stored in `bot_domains.provider_ref`. */
  ref: string;
  /** Provider-reported hostname state: pending | active | … */
  status: string;
  /** Provider-reported certificate state: pending_validation | active | … */
  sslStatus: string;
};

export interface DomainProvider {
  readonly name: string;
  create(hostname: string): Promise<ProviderHostname>;
  /** Current state, or null if the provider no longer knows this ref. */
  get(ref: string): Promise<ProviderHostname | null>;
  remove(ref: string): Promise<void>;
}

const CF_API = "https://api.cloudflare.com/client/v4";

type CloudflareResult = {
  id: string;
  status?: string;
  ssl?: { status?: string };
};

type CloudflareResponse = {
  success: boolean;
  errors?: { code: number; message: string }[];
  result?: CloudflareResult;
};

function toHostname(result: CloudflareResult): ProviderHostname {
  return {
    ref: result.id,
    status: result.status ?? "pending",
    sslStatus: result.ssl?.status ?? "pending",
  };
}

class CloudflareProvider implements DomainProvider {
  readonly name = "cloudflare";

  constructor(
    private readonly zoneId: string,
    private readonly token: string,
  ) {}

  private async call(
    path: string,
    init?: RequestInit,
  ): Promise<CloudflareResponse | null> {
    const res = await fetch(`${CF_API}/zones/${this.zoneId}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });
    if (res.status === 404) return null;

    const body = (await res.json().catch(() => null)) as CloudflareResponse | null;
    if (!res.ok || !body?.success) {
      const detail =
        body?.errors?.map((e) => `${e.code}: ${e.message}`).join("; ") ??
        `HTTP ${res.status}`;
      throw new Error(`Cloudflare custom hostname request failed — ${detail}`);
    }
    return body;
  }

  async create(hostname: string): Promise<ProviderHostname> {
    // HTTP validation: the customer's CNAME already points at our wildcard, so
    // Cloudflare can serve the token itself — no extra record for the customer.
    const body = await this.call("/custom_hostnames", {
      method: "POST",
      body: JSON.stringify({
        hostname,
        ssl: {
          method: "http",
          type: "dv",
          settings: { min_tls_version: "1.2" },
        },
      }),
    });
    if (!body?.result) throw new Error("Cloudflare returned no custom hostname");
    return toHostname(body.result);
  }

  async get(ref: string): Promise<ProviderHostname | null> {
    const body = await this.call(`/custom_hostnames/${ref}`);
    if (!body?.result) return null;
    return toHostname(body.result);
  }

  async remove(ref: string): Promise<void> {
    await this.call(`/custom_hostnames/${ref}`, { method: "DELETE" });
  }
}

/** The configured provider, or null when TLS provisioning isn't set up. */
export function getDomainProvider(): DomainProvider | null {
  const zoneId = process.env.CLOUDFLARE_ZONE_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!zoneId || !token) return null;
  return new CloudflareProvider(zoneId, token);
}
