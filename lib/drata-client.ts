import type { Workspace, Control, Policy, EvidenceLibraryItem } from "./types";

type CursorPage<T> = {
  data: T[];
  pagination?: { cursor?: string | null; totalCount?: number };
};

function qs(params: Record<string, any>): string {
  const sp = new URLSearchParams();

  for (const [k, v] of Object.entries(params)) {
    if (v == null) continue;
    if (Array.isArray(v)) {
      for (const item of v) sp.append(k, String(item));
    } else {
      sp.append(k, String(v));
    }
  }

  const s = sp.toString();
  return s ? `?${s}` : "";
}

async function fetchJson<T>(pathWithQuery: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/drata${pathWithQuery}`, init);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return (await res.json()) as T;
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
    {
      expand: ["flags", "requirements", "frameworkTags", "testIds", "evidenceIds"],
    },
    500
  );
}

export async function listFrameworkTagsForWorkspace(workspaceId: number): Promise<string[]> {
  const controls = await listAllControlsV2(workspaceId);
  const tags = new Set<string>();

  for (const c of controls) {
    for (const tag of c.frameworkTags ?? []) tags.add(tag);
    for (const r of c.requirements ?? []) {
      if (r.frameworkTag) tags.add(r.frameworkTag);
    }
  }

  return Array.from(tags).sort();
}

export async function listAllPoliciesV2(): Promise<any[]> {
  // List Policies supports statuses[] filtering; list responses may or may not already include controls in some tenants.
  return listAllCursorPaged<any>(`/public/v2/policies`, {}, 500);
}

export async function getPolicyWithControlsV2(policyId: number): Promise<Policy> {
  return fetchJson<Policy>(`/public/v2/policies/${policyId}${qs({ expand: ["controls"] })}`);
}

export async function listAllEvidenceLibraryItemsV2(workspaceId: number): Promise<EvidenceLibraryItem[]> {
  return listAllCursorPaged<EvidenceLibraryItem>(
    `/public/v2/workspaces/${workspaceId}/evidence-library`,
    {
      expand: ["controls", "renewalSchemaAndVersions"],
    },
    500
  );
}