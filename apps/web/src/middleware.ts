import { NextResponse, type NextRequest } from "next/server";

/**
 * Host routing for customer status-page domains (cloud only).
 *
 * Requests that arrive on one of our own hostnames pass straight through.
 * Anything else is a customer domain pointed at us: its root is rewritten to
 * `/domain/<host>`, which looks the hostname up and renders the bot's public
 * status page, and every other path 404s so the app's own surfaces (login,
 * API, dashboards) never answer on a domain we do not control.
 *
 * This runs in the edge runtime, so the lookup itself happens in the rewritten
 * page, not here — no database, no `node:` imports.
 */

const IP_LITERAL = /^\[|^\d+(\.\d+)*$/;

function hostOf(req: NextRequest): string {
  return (req.headers.get("host") ?? "")
    .split(":")[0]
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
}

/**
 * Health checks, container-to-container calls, and local development address
 * the app by IP or by a single-label name. None of those can be a customer
 * domain, so they are always the app.
 */
function isInternalHost(host: string): boolean {
  return (
    !host ||
    !host.includes(".") ||
    IP_LITERAL.test(host) ||
    host === "localhost" ||
    host.endsWith(".localhost")
  );
}

export function middleware(req: NextRequest) {
  if (process.env.MOCHI_CLOUD !== "1") return NextResponse.next();

  const appHosts = (process.env.APP_DOMAINS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (appHosts.length === 0) return NextResponse.next();

  const host = hostOf(req);
  if (isInternalHost(host) || appHosts.includes(host)) return NextResponse.next();

  if (req.nextUrl.pathname !== "/") {
    return new NextResponse(null, { status: 404 });
  }
  const url = req.nextUrl.clone();
  url.pathname = `/domain/${host}`;
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/((?!_next/|favicon\\.ico|icon\\.svg).*)"],
};
