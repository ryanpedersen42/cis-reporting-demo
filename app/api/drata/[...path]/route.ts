import { NextRequest } from "next/server";

type SessionData = { baseUrl: string; apiKey: string; createdAt: number };

declare global {
  // eslint-disable-next-line no-var
  var __drataSessions: Map<string, SessionData> | undefined;
}

function getSession(req: NextRequest): SessionData | null {
  const sid = req.cookies.get("drata_sid")?.value;
  if (!sid) return null;
  const map = global.__drataSessions;
  if (!map) return null;
  return map.get(sid) ?? null;
}

export async function GET(req: NextRequest, { params }: { params: { path: string[] } }) {
  return proxy(req, params.path);
}
export async function POST(req: NextRequest, { params }: { params: { path: string[] } }) {
  return proxy(req, params.path);
}

async function proxy(req: NextRequest, pathParts: string[]) {
  const session = getSession(req);
  if (!session) {
    return new Response(JSON.stringify({ error: "Not connected. Set session first." }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const url = new URL(req.url);
  const targetUrl = `${session.baseUrl}/${pathParts.join("/")}${url.search}`;

  const res = await fetch(targetUrl, {
    method: req.method,
    headers: {
      Authorization: `Bearer ${session.apiKey}`,
      "Content-Type": "application/json",
    },
    body: req.method === "GET" ? undefined : await req.text(),
  });

  const contentType = res.headers.get("content-type") ?? "application/json";
  const body = await res.text();

  return new Response(body, {
    status: res.status,
    headers: { "Content-Type": contentType },
  });
}