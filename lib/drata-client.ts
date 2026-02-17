import type { Workspace, Control, Monitor, Policy } from "./types";

type CursorPage<T> = { data: T[]; pagination?: { cursor?: string | null } };

function qs(params: Record<string, any>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v == null) continue;
    if (Array.isArray(v)) for (const item of v) sp.append(k, String(item));
    else sp.append(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

async function fetchJson<T>(pathWithQuery: string): Promise<T> {
  const res = await fetch(`/api/drata${pathWithQuery}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return res.json();
}

async function listAllCursorPaged<T>(
  path: string,
  params: Record<string, any>,
  size = 500
): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;

  for (;;) {
    const page = await fetchJson<CursorPage<T>>(
      `${path}${qs({ ...params, size, ...(cursor ? { cursor } : {}) })}`
    );

    out.push(...(page.data ?? []));
    cursor = page.pagination?.cursor ?? undefined;
    if (!cursor) break;
  }

  return out;
}

export async function listWorkspaces(): Promise<Workspace[]> {
  const resp = await fetchJson<{ data: Workspace[] }>(`/public/v2/workspaces`);
  return resp.data ?? [];
}

export async function listAllControlsV2(workspaceId: number): Promise<Control[]> {
  return listAllCursorPaged<Control>(
    `/public/v2/workspaces/${workspaceId}/controls`,
    { expand: ["requirements", "customFields", "flags", "frameworkTags"] },
    500
  );
}

export async function listAllMonitoringTestsV2(workspaceId: number): Promise<Monitor[]> {
  return listAllCursorPaged<Monitor>(
    `/public/v2/workspaces/${workspaceId}/monitoring-tests`,
    { expand: ["controls"] },
    500
  );
}

export async function listActivePoliciesV2(): Promise<any[]> {
  return listAllCursorPaged<any>(
    `/public/v2/policies`,
    { statuses: ["ACTIVE"] },
    500
  );
}

export async function getPolicyWithControlsV2(policyId: number): Promise<Policy> {
  return fetchJson<Policy>(
    `/public/v2/policies/${policyId}${qs({ expand: ["controls"] })}`
  );
}