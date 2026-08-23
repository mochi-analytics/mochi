import { describe, expect, it } from "vitest";
import {
  type DomainStatus,
  DNS_RECHECK_MS,
  PENDING_TTL_MS,
  SUSPEND_AFTER_MS,
  decideRecheck,
  dnsProofMatches,
  generateEdgeLabel,
  nextDomainAction,
  normalizeHostname,
  statusAfterProof,
  validateHostname,
} from "@/lib/custom-domains";

const NOW = Date.UTC(2026, 6, 8, 12, 0, 0);
const RESERVED = ["app.mochi.software", "mochi.software", "status-pages.mochi.software"];

describe("normalizeHostname", () => {
  it("strips scheme, path, port, trailing dot, and case", () => {
    expect(normalizeHostname("  HTTPS://Status.MyBot.com:8443/foo?a=b  ")).toBe(
      "status.mybot.com",
    );
    expect(normalizeHostname("status.mybot.com.")).toBe("status.mybot.com");
  });

  it("punycodes unicode hostnames", () => {
    expect(normalizeHostname("status.mübot.com")).toBe("status.xn--mbot-0ra.com");
  });

  it("rejects input that is not a hostname", () => {
    expect(normalizeHostname("")).toBeNull();
    expect(normalizeHostname("   ")).toBeNull();
    expect(normalizeHostname("not a host")).toBeNull();
  });
});

describe("validateHostname", () => {
  it("accepts a subdomain the customer controls", () => {
    expect(validateHostname("status.mybot.com", RESERVED)).toBeNull();
    expect(validateHostname("bot-stats.eu.example.org", RESERVED)).toBeNull();
  });

  it("rejects apex domains", () => {
    expect(validateHostname("mybot.com", RESERVED)).toMatch(/subdomain/);
  });

  it("rejects IPs, wildcards, and malformed labels", () => {
    expect(validateHostname("127.0.0.1", RESERVED)).toMatch(/IP/);
    expect(validateHostname("*.mybot.com", RESERVED)).toMatch(/valid hostname/);
    expect(validateHostname("_dmarc.a.mybot.com", RESERVED)).toMatch(
      /valid hostname/,
    );
    expect(validateHostname("a..mybot.com", RESERVED)).toMatch(/valid hostname/);
  });

  it("rejects our own hostnames so nobody can shadow the app", () => {
    expect(validateHostname("app.mochi.software", RESERVED)).toMatch(/Mochi/);
    expect(validateHostname("x.status-pages.mochi.software", RESERVED)).toMatch(
      /Mochi/,
    );
  });
});

describe("dnsProofMatches", () => {
  const target = "mochi-k7x9q2.status-pages.mochi.software";
  const token = "0123456789abcdef";

  it("accepts a CNAME to the assigned label regardless of case or trailing dot", () => {
    expect(
      dnsProofMatches({
        cnames: [`MOCHI-K7X9Q2.status-pages.mochi.software.`],
        txts: [],
        target,
        token,
      }),
    ).toBe(true);
  });

  it("rejects a CNAME to somebody else's label", () => {
    expect(
      dnsProofMatches({
        cnames: ["mochi-aaaaaa.status-pages.mochi.software"],
        txts: [],
        target,
        token,
      }),
    ).toBe(false);
  });

  it("accepts the TXT fallback, including chunked values", () => {
    expect(
      dnsProofMatches({ cnames: [], txts: [["0123456789", "abcdef"]], target, token }),
    ).toBe(true);
    expect(
      dnsProofMatches({ cnames: [], txts: [["nope"]], target, token }),
    ).toBe(false);
  });

  it("rejects a hostname with no proof at all", () => {
    expect(dnsProofMatches({ cnames: [], txts: [], target, token })).toBe(false);
  });
});

describe("nextDomainAction", () => {
  const base = {
    status: "pending" as DomainStatus,
    createdAt: new Date(NOW - 60_000),
    providerRef: null,
    lastCheckedAt: null,
  };

  it("verifies fresh claims and expires stale ones", () => {
    expect(nextDomainAction(base, NOW)).toBe("verify");
    expect(
      nextDomainAction(
        { ...base, createdAt: new Date(NOW - PENDING_TTL_MS - 1) },
        NOW,
      ),
    ).toBe("expire");
  });

  it("provisions once verified, then polls the provider", () => {
    expect(nextDomainAction({ ...base, status: "verified" as const }, NOW)).toBe(
      "provision",
    );
    expect(
      nextDomainAction(
        { ...base, status: "verified" as const, providerRef: "cf1" },
        NOW,
      ),
    ).toBe("poll");
  });

  it("re-checks live domains once a day", () => {
    const active = { ...base, status: "active" as const, providerRef: "cf1" };
    expect(
      nextDomainAction(
        { ...active, lastCheckedAt: new Date(NOW - 60_000) },
        NOW,
      ),
    ).toBe("skip");
    expect(
      nextDomainAction(
        { ...active, lastCheckedAt: new Date(NOW - DNS_RECHECK_MS) },
        NOW,
      ),
    ).toBe("recheck");
  });
});

describe("decideRecheck", () => {
  it("keeps a live domain up during the grace period", () => {
    expect(
      decideRecheck({
        status: "active",
        dnsOk: false,
        lastOkAt: new Date(NOW - SUSPEND_AFTER_MS + 60_000),
        now: NOW,
      }),
    ).toBe("active");
  });

  it("suspends once DNS has been broken for the whole grace period", () => {
    expect(
      decideRecheck({
        status: "active",
        dnsOk: false,
        lastOkAt: new Date(NOW - SUSPEND_AFTER_MS),
        now: NOW,
      }),
    ).toBe("suspended");
  });

  it("resumes a suspended domain as soon as DNS is fixed", () => {
    expect(
      decideRecheck({
        status: "suspended",
        dnsOk: true,
        lastOkAt: new Date(NOW - SUSPEND_AFTER_MS * 2),
        now: NOW,
      }),
    ).toBe("active");
  });
});

describe("statusAfterProof", () => {
  it("moves a new claim to verified", () => {
    expect(statusAfterProof("pending", null)).toBe("verified");
  });

  it("only restores a suspended domain that still has a certificate", () => {
    expect(statusAfterProof("suspended", "active")).toBe("active");
    expect(statusAfterProof("suspended", "pending_validation")).toBe("verified");
  });

  it("leaves other states alone", () => {
    expect(statusAfterProof("active", "active")).toBe("active");
    expect(statusAfterProof("verified", "pending_validation")).toBe("verified");
  });
});

describe("generateEdgeLabel", () => {
  it("is a valid, unambiguous DNS label", () => {
    for (let i = 0; i < 50; i++) {
      expect(generateEdgeLabel()).toMatch(/^mochi-[23456789bcdfghjkmnpqrstvwxz]{6}$/);
    }
  });
});
