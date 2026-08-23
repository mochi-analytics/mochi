import { afterEach, describe, expect, it, vi } from "vitest";
import { getDomainProvider } from "@/lib/domain-provider";

function cloudflare() {
  vi.stubEnv("CLOUDFLARE_ZONE_ID", "zone1");
  vi.stubEnv("CLOUDFLARE_API_TOKEN", "token1");
  const provider = getDomainProvider();
  if (!provider) throw new Error("expected a configured provider");
  return provider;
}

function respond(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("getDomainProvider", () => {
  it("is null until both credentials are set", () => {
    vi.stubEnv("CLOUDFLARE_ZONE_ID", "zone1");
    vi.stubEnv("CLOUDFLARE_API_TOKEN", "");
    expect(getDomainProvider()).toBeNull();
  });
});

describe("cloudflare provider", () => {
  it("creates a DV custom hostname with HTTP validation", async () => {
    const fetchMock = respond(200, {
      success: true,
      result: { id: "cf1", status: "pending", ssl: { status: "pending_validation" } },
    });

    await expect(cloudflare().create("status.mybot.com")).resolves.toEqual({
      ref: "cf1",
      status: "pending",
      sslStatus: "pending_validation",
    });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://api.cloudflare.com/client/v4/zones/zone1/custom_hostnames",
    );
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      hostname: "status.mybot.com",
      ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } },
    });
  });

  it("reports both the hostname and certificate state", async () => {
    respond(200, {
      success: true,
      result: { id: "cf1", status: "active", ssl: { status: "active" } },
    });
    await expect(cloudflare().get("cf1")).resolves.toEqual({
      ref: "cf1",
      status: "active",
      sslStatus: "active",
    });
  });

  it("treats a missing hostname as gone rather than an error", async () => {
    respond(404, { success: false, errors: [{ code: 1436, message: "not found" }] });
    await expect(cloudflare().get("cf1")).resolves.toBeNull();
  });

  it("surfaces API errors with Cloudflare's own message", async () => {
    respond(400, {
      success: false,
      errors: [{ code: 1406, message: "hostname already exists" }],
    });
    await expect(cloudflare().create("status.mybot.com")).rejects.toThrow(
      /1406: hostname already exists/,
    );
  });
});
