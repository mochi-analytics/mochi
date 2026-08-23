"use client";

import { ExternalLink, RefreshCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { inputClass } from "@/components/auth-card";
import type { DomainStatus, DomainView } from "@/lib/custom-domains";

const STATUS_COPY: Record<DomainStatus, { label: string; detail: string }> = {
  pending: {
    label: "Waiting for DNS",
    detail:
      "Add the record below at your DNS provider. We re-check every few minutes, and unclaimed domains are released after 48 hours.",
  },
  verified: {
    label: "Issuing certificate",
    detail:
      "DNS looks right. The TLS certificate usually takes 1–15 minutes; the page goes live on its own once it is issued.",
  },
  active: {
    label: "Live",
    detail: "Your status page is being served from this domain.",
  },
  suspended: {
    label: "Offline",
    detail:
      "The DNS record stopped pointing at us for more than a week, so the domain was taken down. Restore the record and it resumes automatically.",
  },
};

const STATUS_DOT: Record<DomainStatus, string> = {
  pending: "bg-amber-500",
  verified: "bg-blue-500",
  active: "bg-emerald-500",
  suspended: "bg-red-500",
};

function Record({
  type,
  name,
  value,
}: {
  type: string;
  name: string;
  value: string;
}) {
  return (
    <div className="grid grid-cols-[4rem_1fr] gap-x-3 gap-y-1 text-xs sm:grid-cols-[4rem_10rem_1fr]">
      <span className="text-zinc-500 dark:text-zinc-400">Type</span>
      <span className="font-mono sm:col-span-2">{type}</span>
      <span className="text-zinc-500 dark:text-zinc-400">Name</span>
      <span className="break-all font-mono sm:col-span-2">{name}</span>
      <span className="text-zinc-500 dark:text-zinc-400">Value</span>
      <span className="break-all font-mono sm:col-span-2">{value}</span>
    </div>
  );
}

export function CustomDomainPanel({
  botId,
  domain,
  sharingEnabled,
  slotsAvailable,
}: {
  botId: string;
  domain: DomainView | null;
  sharingEnabled: boolean;
  /** False once the launch allocation is gone and this user holds no slot. */
  slotsAvailable: boolean;
}) {
  const router = useRouter();
  const [hostname, setHostname] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function call(url: string, method: string, body?: unknown) {
    setBusy(true);
    setError(null);
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    setBusy(false);
    if (res.ok) {
      router.refresh();
      return true;
    }
    const data = await res.json().catch(() => null);
    setError(data?.error ?? "Something went wrong");
    return false;
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!hostname.trim()) return;
    if (await call(`/api/bots/${botId}/domains`, "POST", { hostname }))
      setHostname("");
  }

  if (!domain) {
    return (
      <div className="space-y-3">
        {!slotsAvailable && (
          <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
            During launch, custom domains are limited to the first 100 users and
            every slot is taken. More availability is coming soon.
          </p>
        )}
        {error && (
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
        )}
        <form onSubmit={add} className="flex gap-2">
          <input
            className={`${inputClass} min-w-0 flex-1 py-1.5 text-sm`}
            value={hostname}
            onChange={(e) => setHostname(e.target.value)}
            placeholder="status.yourbot.com"
            aria-label="Custom domain"
            disabled={busy || !slotsAvailable}
          />
          <button
            className="shrink-0 rounded-md bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
            disabled={busy || !slotsAvailable}
          >
            Add domain
          </button>
        </form>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          A subdomain you control, like <code>status.yourbot.com</code>. Apex
          domains (<code>yourbot.com</code>) are not supported.
        </p>
      </div>
    );
  }

  const copy = STATUS_COPY[domain.status];
  const showRecords = domain.status !== "active";

  return (
    <div className="space-y-3">
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[domain.status]}`}
            aria-hidden
          />
          <span className="truncate font-mono text-sm">{domain.hostname}</span>
          <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">
            {copy.label}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1">
          {domain.status === "active" && (
            <a
              href={`https://${domain.hostname}/`}
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              Open <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          )}
          {domain.status !== "active" && (
            <button
              onClick={() =>
                call(`/api/bots/${botId}/domains/${domain.id}/verify`, "POST")
              }
              disabled={busy}
              className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2.5 py-1.5 text-xs font-medium hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              <RefreshCw className="h-3 w-3" aria-hidden />
              Check now
            </button>
          )}
          <button
            onClick={() => call(`/api/bots/${botId}/domains/${domain.id}`, "DELETE")}
            disabled={busy}
            aria-label={`Remove ${domain.hostname}`}
            title={`Remove ${domain.hostname}`}
            className="inline-flex items-center justify-center rounded p-1.5 text-zinc-400 hover:bg-zinc-200 hover:text-red-600 disabled:opacity-40 dark:text-zinc-500 dark:hover:bg-zinc-700 dark:hover:text-red-400"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        </span>
      </div>

      <p className="text-xs text-zinc-500 dark:text-zinc-400">{copy.detail}</p>

      {domain.status === "active" && !sharingEnabled && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
          Public sharing is off, so the domain currently serves nothing. Enable
          the public share link above to bring it back.
        </p>
      )}

      {showRecords && (
        <div className="space-y-3 rounded-md bg-zinc-50 p-3 dark:bg-zinc-800/50">
          <Record type="CNAME" name={domain.hostname} value={domain.cnameTarget} />
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Some registrars want only the subdomain part (
            <code>{domain.hostname.split(".")[0]}</code>) in the name field. If
            your DNS is on Cloudflare, set the record to <em>DNS only</em> (grey
            cloud).
          </p>
          <details className="text-xs">
            <summary className="cursor-pointer text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200">
              Can&apos;t use a CNAME? Verify with TXT instead
            </summary>
            <div className="mt-2 space-y-2">
              <Record type="TXT" name={domain.txtName} value={domain.txtValue} />
              <p className="text-zinc-500 dark:text-zinc-400">
                The TXT record proves ownership, but traffic still has to reach
                us — keep pointing the hostname at{" "}
                <code>{domain.cnameTarget}</code>.
              </p>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
