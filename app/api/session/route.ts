import { NextRequest } from "next/server";
import crypto from "crypto";

type SessionData = { baseUrl: string; apiKey: string; createdAt: number };

declare global {
  // eslint-disable-next-line no-var
  var __drataSessions: Map<string, SessionData> | undefined;
}
global.__drataSessions = global.__drataSessions ?? new Map<string, SessionData>();

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const baseUrl = (body?.baseUrl ?? "").toString().trim().replace(/\/$/, "");
  const apiKey = (body?.apiKey ?? "").toString().trim();

  if (!baseUrl || !apiKey) {
    return new Response(JSON.stringify({ error: "Missing baseUrl or apiKey" }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const sid = crypto.randomBytes(16).toString("hex");
  global.__drataSessions!.set(sid, { baseUrl, apiKey, createdAt: Date.now() });

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": `drata_sid=${sid}; Path=/; HttpOnly; SameSite=Lax`,
    },
  });
}

export async function DELETE(req: NextRequest) {
  const sid = req.cookies.get("drata_sid")?.value;
  if (sid) global.__drataSessions!.delete(sid);

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": `drata_sid=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax`,
    },
  });
}