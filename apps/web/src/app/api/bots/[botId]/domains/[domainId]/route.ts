import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireBotWrite } from "@/lib/api";
import {
  customDomainsEnabled,
  getDomainForBot,
  revokeDomain,
} from "@/lib/custom-domains";

type Params = { params: Promise<{ botId: string; domainId: string }> };

/** Releases a claim and removes the certificate at the provider. */
export async function DELETE(_req: Request, { params }: Params) {
  const { botId, domainId } = await params;
  const access = await requireBotWrite(botId);
  if ("response" in access) return access.response;
  if (!customDomainsEnabled()) return jsonError(404, "Not found");
  if (!z.string().uuid().safeParse(domainId).success) {
    return jsonError(404, "Domain not found");
  }

  const domain = await getDomainForBot(access.bot.id, domainId);
  if (!domain) return jsonError(404, "Domain not found");

  await revokeDomain(domain);
  return NextResponse.json({ ok: true });
}
