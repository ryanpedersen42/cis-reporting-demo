/**
 * Drata CIS scoring + scope reporting (MVP core)
 *
 * What this module does:
 * 1) Fetch all controls (v2) with requirements/customFields/flags/frameworkTags (cursor pagination)
 * 2) Fetch all monitoring tests (v2) with controls (cursor pagination)
 * 3) Build passedControlIds set where any monitor has checkResultStatus === "PASSED"
 * 4) Score controls using 4 custom-field dropdowns + global weights (sum=100) with NA exclusion
 *    - If monitor PASSED, treat Automated/Reported as max(current, 1.0) (unless NA => remains NA)
 * 5) Requirement rollups: requirementScore = average(controlScore) across mapped controls (even distribution)
 * 6) CIS scope lists (v1):
 *    - Pull CIS requirements in-scope and out-of-scope via /public/v1/frameworks/requirements
 *    - Produce outOfScopeRequirements list
 *    - Produce outOfScopeControls list (controls mapped only to out-of-scope requirements)
 *
 * You can plug the returned arrays into an on-screen table and CSV export.
 */

export type DrataRegion = "na" | "eu" | "apac";

export type DrataClientConfig = {
  baseUrl: string; // e.g. "https://api.drata.com"
  apiKey: string;  // bearer token
  timeoutMs?: number;
};

export type Weights100 = {
  policy: number;
  implemented: number;
  automated: number;
  reported: number;
};

export type ControlCustomField = {
  customFieldId: number;
  name: string;
  value?: string | null;
};

export type Requirement = {
  id: number;
  name: string;
  description?: string | null;
  frameworkTag?: string | null;
  frameworkSlug?: string | null;
  frameworkName?: string | null;
};

export type Control = {
  id: number;
  code?: string | null;
  name: string;
  description?: string | null;
  requirements?: Requirement[];
  customFields?: ControlCustomField[];
  flags?: { hasPolicy?: boolean };
  frameworkTags?: string[];
};

export type Monitor = {
  id: number;
  name: string;
  description?: string | null;
  checkResultStatus: string; // "PASSED" | "FAILED" | "READY" | etc
  controls?: Array<{
    id: number;
    code?: string | null;
    name?: string | null;
  }>;
};

export type ScoredControl = {
  id: number;
  code: string;
  name: string;

  // mapping to requirements (filtered to selected frameworkTag during grouping)
  requirementIds: number[];

  hasPassedTest: boolean;
  hasPolicy: boolean;

  policyDefinedLabel: string | null;
  implementedLabel: string | null;
  automatedLabel: string | null;
  reportedLabel: string | null;

  policyDefinedVal: number | null;
  implementedVal: number | null;
  automatedVal: number | null;
  reportedVal: number | null;

  automatedEffectiveVal: number | null;
  reportedEffectiveVal: number | null;

  controlScore: number; // 0..100
};

export type RequirementRow = {
  requirementId: number;
  requirementName: string;
  frameworkTag: string;
  requirementScore: number; // 0..100
  controlCount: number;
  passingControlCount: number;
  hasPolicyControlCount: number;
};

export type V1Framework = {
  id: number;
  name: string;
  slug: string;
  tag: string;
};

export type V1Requirement = {
  id: number;
  name: string;
  description?: string | null;
  frameworkName?: string | null;
  frameworkSlug?: string | null;
  frameworkTag?: string | null;
  isInScope?: boolean;
  controls?: Array<{
    id: number;
    code?: string | null;
    name?: string | null;
  }>;
};

export type CisScopeResult = {
  inScopeRequirements: V1Requirement[];
  outOfScopeRequirements: V1Requirement[];
  inScopeControlIds: Set<number>;
  outOfScopeControlIds: Set<number>;
  outOfScopeOnlyControlIds: Set<number>;
};

export type BuildReportParams = {
  workspaceId: string | number;
  // CIS framework selection:
  cisFrameworkSlug: string; // from v1 /workspaces/{id}/frameworks
  cisFrameworkTag: string;  // typically "CIS8" (but take from v1 frameworks response)
  weights: Weights100;      // must sum to 100 (we’ll normalize defensively)
  // custom field names (defaults match what you said)
  fieldNames?: {
    policyDefined?: string;       // default "Policy Defined"
    controlImplemented?: string;  // default "Control Implemented"
    controlAutomated?: string;    // default "Control Automated"
    controlReported?: string;     // default "Control Reported"
  };
};

export type BuildReportResult = {
  // Main scoring tables (in-scope requirements only)
  requirementRows: RequirementRow[];
  scoredControls: ScoredControl[]; // includes all controls, you can filter by requirement drilldown

  // CIS scope tables
  cisScope: CisScopeResult;

  // Convenience: out-of-scope lists with richer objects
  outOfScopeRequirements: V1Requirement[];
  outOfScopeControls: Control[]; // full v2 controls matching outOfScopeOnlyControlIds
};

/* ----------------------------- HTTP helpers ----------------------------- */

async function fetchJson<T>(
  cfg: DrataClientConfig,
  pathWithQuery: string,
  init?: RequestInit
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), cfg.timeoutMs ?? 30000);

  try {
    const res = await fetch(`${cfg.baseUrl}${pathWithQuery}`, {
      ...init,
      signal: controller.signal,
      headers: {
        "Authorization": `Bearer ${cfg.apiKey}`,
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`HTTP ${res.status} ${res.statusText}: ${text}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

function qs(params: Record<string, string | number | boolean | undefined | null | (string | number)[]>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) {
      for (const item of v) sp.append(k, String(item));
    } else {
      sp.append(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

/* ----------------------------- API: v2 lists ---------------------------- */

type CursorPage<T> = { data: T[]; pagination?: { cursor?: string | null } };

async function listAllCursorPaged<T>(
  cfg: DrataClientConfig,
  path: string,
  params: Record<string, any>,
  pageSize = 500
): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;

  for (;;) {
    const q = qs({ ...params, size: pageSize, ...(cursor ? { cursor } : {}) });
    const page = await fetchJson<CursorPage<T>>(cfg, `${path}${q}`);
    out.push(...(page.data ?? []));
    cursor = page.pagination?.cursor ?? undefined;
    if (!cursor) break;
  }

  return out;
}

export async function fetchAllControlsV2(
  cfg: DrataClientConfig,
  workspaceId: string | number
): Promise<Control[]> {
  return listAllCursorPaged<Control>(
    cfg,
    `/public/v2/workspaces/${workspaceId}/controls`,
    {
      // IMPORTANT: use "expand", not "expand[]"
      expand: ["requirements", "customFields", "flags", "frameworkTags"],
    },
    500
  );
}

export async function fetchAllMonitoringTestsV2(
  cfg: DrataClientConfig,
  workspaceId: string | number
): Promise<Monitor[]> {
  return listAllCursorPaged<Monitor>(
    cfg,
    `/public/v2/workspaces/${workspaceId}/monitoring-tests`,
    {
      expand: ["controls"],
    },
    500
  );
}

/* ----------------------------- API: v1 scope ---------------------------- */

type V1Page<T> = { data: T[]; page?: number; totalPages?: number; totalCount?: number };

export async function fetchWorkspaceFrameworksV1(
  cfg: DrataClientConfig,
  workspaceId: string | number
): Promise<V1Framework[]> {
  // You referenced this earlier; v1 frameworks list is under workspace.
  return fetchJson<{ data: V1Framework[] }>(
    cfg,
    `/public/v1/workspaces/${workspaceId}/frameworks${qs({ isReady: true })}`
  ).then(r => r.data ?? []);
}

export async function fetchAllFrameworkRequirementsV1(
  cfg: DrataClientConfig,
  frameworkSlug: string,
  isInScope: boolean
): Promise<V1Requirement[]> {
  const out: V1Requirement[] = [];
  let page = 1;
  const limit = 50;

  for (;;) {
    const resp = await fetchJson<V1Page<V1Requirement>>(
      cfg,
      `/public/v1/frameworks/requirements${qs({
        frameworkSlug,
        isInScope,
        page,
        limit,
      })}`
    );

    out.push(...(resp.data ?? []));
    const totalPages = resp.totalPages ?? 1;
    if (page >= totalPages) break;
    page += 1;
  }

  return out;
}

/* ----------------------------- Scoring logic ---------------------------- */

const POLICY_MAP: Record<string, number> = {
  "No Policy": 0,
  "Informal Policy": 0.25,
  "Partially Written Policy": 0.5,
  "Written Policy": 0.75,
  "Approved Written Policy": 1,
};

const IMPLEMENTED_MAP: Record<string, number> = {
  "Not Implemented": 0,
  "Parts Implemented": 0.25,
  "Some Systems": 0.5,
  "Most Systems": 0.75,
  "All Systems": 1,
};

const AUTOMATED_MAP: Record<string, number> = {
  "Not Automated": 0,
  "Parts Automated": 0.25,
  "Automated on Some Systems": 0.5,
  "Automated on Most Systems": 0.75,
  "Automated on All Systems": 1,
};

const REPORTED_MAP: Record<string, number> = {
  "Not Reported": 0,
  "Parts Reported": 0.25,
  "Reported on Some Systems": 0.5,
  "Reported on Most Systems": 0.75,
  "Reported on All Systems": 1,
};

function isNA(label: string | null | undefined): boolean {
  if (!label) return false;
  return /not applicable/i.test(label.trim());
}

function toVal(label: string | null, kind: "policy" | "implemented" | "automated" | "reported"): number | null {
  if (!label) return null;
  if (isNA(label)) return null;

  switch (kind) {
    case "policy": return POLICY_MAP[label] ?? null;
    case "implemented": return IMPLEMENTED_MAP[label] ?? null;
    case "automated": return AUTOMATED_MAP[label] ?? null;
    case "reported": return REPORTED_MAP[label] ?? null;
  }
}

function normalizeWeights100(w: Weights100): Weights100 {
  const sum = w.policy + w.implemented + w.automated + w.reported;
  if (sum <= 0) return { policy: 25, implemented: 25, automated: 25, reported: 25 };
  if (Math.abs(sum - 100) < 1e-6) return w;
  return {
    policy: (w.policy / sum) * 100,
    implemented: (w.implemented / sum) * 100,
    automated: (w.automated / sum) * 100,
    reported: (w.reported / sum) * 100,
  };
}

function getCustomFieldValue(control: Control, fieldName: string): string | null {
  const cf = (control.customFields ?? []).find(x => x.name === fieldName);
  const v = cf?.value;
  return v == null ? null : String(v);
}

export function buildPassedControlIdSet(monitors: Monitor[]): Set<number> {
  const passed = new Set<number>();
  for (const m of monitors) {
    if (m.checkResultStatus === "PASSED") {
      for (const c of m.controls ?? []) {
        if (typeof c.id === "number") passed.add(c.id);
      }
    }
  }
  return passed;
}

function computeControlScore(
  weights: Weights100,
  vals: { policy: number | null; implemented: number | null; automated: number | null; reported: number | null }
): number {
  const active: Array<{ k: keyof Weights100; v: number }> = [];
  if (vals.policy != null) active.push({ k: "policy", v: vals.policy });
  if (vals.implemented != null) active.push({ k: "implemented", v: vals.implemented });
  if (vals.automated != null) active.push({ k: "automated", v: vals.automated });
  if (vals.reported != null) active.push({ k: "reported", v: vals.reported });

  if (active.length === 0) return 0;

  const weightSum = active.reduce((acc, d) => acc + (weights[d.k] ?? 0), 0);
  if (weightSum <= 0) return 0;

  let score = 0;
  for (const d of active) {
    const wAdj = (weights[d.k] / weightSum) * 100;
    score += wAdj * d.v; // v is 0..1 => score accumulates as 0..100
  }
  // clamp
  if (score < 0) return 0;
  if (score > 100) return 100;
  return score;
}

export function scoreControls(
  controls: Control[],
  passedControlIds: Set<number>,
  weightsIn: Weights100,
  fieldNames?: BuildReportParams["fieldNames"]
): ScoredControl[] {
  const weights = normalizeWeights100(weightsIn);

  const fn = {
    policyDefined: fieldNames?.policyDefined ?? "Policy Defined",
    implemented: fieldNames?.controlImplemented ?? "Control Implemented",
    automated: fieldNames?.controlAutomated ?? "Control Automated",
    reported: fieldNames?.controlReported ?? "Control Reported",
  };

  return controls.map((c): ScoredControl => {
    const hasPassedTest = passedControlIds.has(c.id);
    const hasPolicy = Boolean(c.flags?.hasPolicy);

    const policyLabel = getCustomFieldValue(c, fn.policyDefined);
    const implLabel = getCustomFieldValue(c, fn.implemented);
    const autoLabel = getCustomFieldValue(c, fn.automated);
    const reportLabel = getCustomFieldValue(c, fn.reported);

    const policyVal = toVal(policyLabel, "policy");
    const implVal = toVal(implLabel, "implemented");
    const autoVal = toVal(autoLabel, "automated");
    const reportVal = toVal(reportLabel, "reported");

    // Passing test => automated+reported, but NA stays excluded (null)
    const autoEff = autoVal == null ? null : Math.max(autoVal, hasPassedTest ? 1 : 0);
    const reportEff = reportVal == null ? null : Math.max(reportVal, hasPassedTest ? 1 : 0);

    const controlScore = computeControlScore(weights, {
      policy: policyVal,
      implemented: implVal,
      automated: autoEff,
      reported: reportEff,
    });

    const requirementIds = (c.requirements ?? []).map(r => r.id);

    return {
      id: c.id,
      code: c.code ?? "",
      name: c.name,
      requirementIds,
      hasPassedTest,
      hasPolicy,
      policyDefinedLabel: policyLabel,
      implementedLabel: implLabel,
      automatedLabel: autoLabel,
      reportedLabel: reportLabel,
      policyDefinedVal: policyVal,
      implementedVal: implVal,
      automatedVal: autoVal,
      reportedVal: reportVal,
      automatedEffectiveVal: autoEff,
      reportedEffectiveVal: reportEff,
      controlScore,
    };
  });
}

/* ----------------------- Requirement grouping + rollup ------------------- */

export function buildRequirementRows(
  scoredControls: ScoredControl[],
  allControls: Control[],
  frameworkTag: string,
  // Optional: restrict to a set of requirement IDs (e.g., CIS in-scope only from v1)
  allowRequirementIds?: Set<number>
): RequirementRow[] {
  // Map requirementId -> { meta, controlScores[] }
  const reqMap = new Map<number, { name: string; frameworkTag: string; scores: number[]; passing: number; hasPolicy: number; controlCount: number }>();

  // Build a quick controlId -> Control to access requirement objects (names, tags)
  const controlById = new Map<number, Control>();
  for (const c of allControls) controlById.set(c.id, c);

  for (const sc of scoredControls) {
    const c = controlById.get(sc.id);
    if (!c) continue;

    const reqs = (c.requirements ?? []).filter(r => r.frameworkTag === frameworkTag);
    for (const r of reqs) {
      if (allowRequirementIds && !allowRequirementIds.has(r.id)) continue;

      const entry = reqMap.get(r.id) ?? {
        name: r.name ?? String(r.id),
        frameworkTag: r.frameworkTag ?? frameworkTag,
        scores: [],
        passing: 0,
        hasPolicy: 0,
        controlCount: 0,
      };

      entry.scores.push(sc.controlScore);
      entry.controlCount += 1;
      if (sc.hasPassedTest) entry.passing += 1;
      if (sc.hasPolicy) entry.hasPolicy += 1;

      reqMap.set(r.id, entry);
    }
  }

  const rows: RequirementRow[] = [];
  for (const [requirementId, v] of reqMap.entries()) {
    const avg = v.scores.length ? (v.scores.reduce((a, b) => a + b, 0) / v.scores.length) : 0;
    rows.push({
      requirementId,
      requirementName: v.name,
      frameworkTag: v.frameworkTag,
      requirementScore: Math.round(avg * 100) / 100,
      controlCount: v.controlCount,
      passingControlCount: v.passing,
      hasPolicyControlCount: v.hasPolicy,
    });
  }

  // Sort descending score, then by name
  rows.sort((a, b) => (b.requirementScore - a.requirementScore) || a.requirementName.localeCompare(b.requirementName));
  return rows;
}

/* ------------------------------ CIS Scope -------------------------------- */

export async function computeCisScope(
  cfg: DrataClientConfig,
  cisFrameworkSlug: string
): Promise<CisScopeResult> {
  const [inScopeRequirements, outOfScopeRequirements] = await Promise.all([
    fetchAllFrameworkRequirementsV1(cfg, cisFrameworkSlug, true),
    fetchAllFrameworkRequirementsV1(cfg, cisFrameworkSlug, false),
  ]);

  const inScopeControlIds = new Set<number>();
  const outOfScopeControlIds = new Set<number>();

  for (const r of inScopeRequirements) {
    for (const c of r.controls ?? []) inScopeControlIds.add(c.id);
  }
  for (const r of outOfScopeRequirements) {
    for (const c of r.controls ?? []) outOfScopeControlIds.add(c.id);
  }

  // "Out-of-scope controls" = mapped to out-of-scope reqs, but not mapped to any in-scope req
  const outOfScopeOnlyControlIds = new Set<number>();
  for (const id of outOfScopeControlIds) {
    if (!inScopeControlIds.has(id)) outOfScopeOnlyControlIds.add(id);
  }

  return {
    inScopeRequirements,
    outOfScopeRequirements,
    inScopeControlIds,
    outOfScopeControlIds,
    outOfScopeOnlyControlIds,
  };
}

/* ---------------------------- Report builder ----------------------------- */

export async function buildCisReport(
  cfg: DrataClientConfig,
  params: BuildReportParams
): Promise<BuildReportResult> {
  const [controls, monitors, cisScope] = await Promise.all([
    fetchAllControlsV2(cfg, params.workspaceId),
    fetchAllMonitoringTestsV2(cfg, params.workspaceId),
    computeCisScope(cfg, params.cisFrameworkSlug),
  ]);

  const passedControlIds = buildPassedControlIdSet(monitors);
  const scoredControls = scoreControls(controls, passedControlIds, params.weights, params.fieldNames);

  // In-scope requirement IDs set for restricting main table
  const inScopeRequirementIds = new Set<number>(cisScope.inScopeRequirements.map(r => r.id));

  // Requirement rows restricted to CIS tag AND in-scope reqs
  const requirementRows = buildRequirementRows(
    scoredControls,
    controls,
    params.cisFrameworkTag,
    inScopeRequirementIds
  );

  // Out-of-scope controls as full v2 control objects for your “scope tab”
  const outOfScopeControls = controls.filter(c => cisScope.outOfScopeOnlyControlIds.has(c.id));

  return {
    requirementRows,
    scoredControls,
    cisScope,
    outOfScopeRequirements: cisScope.outOfScopeRequirements,
    outOfScopeControls,
  };
}

/* ------------------------------- CSV export ------------------------------ */

function csvEscape(v: any): string {
  const s = v == null ? "" : String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(rows: Record<string, any>[]): string {
  if (!rows.length) return "";
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.map(csvEscape).join(","),
    ...rows.map(r => headers.map(h => csvEscape(r[h])).join(",")),
  ];
  return lines.join("\n");
}

export function buildRequirementsCsvRows(requirementRows: RequirementRow[]): Record<string, any>[] {
  return requirementRows.map(r => ({
    requirement_id: r.requirementId,
    requirement_name: r.requirementName,
    framework_tag: r.frameworkTag,
    requirement_score: r.requirementScore,
    control_count: r.controlCount,
    passing_monitor_control_count: r.passingControlCount,
    has_policy_control_count: r.hasPolicyControlCount,
  }));
}

export function buildControlsCsvRows(
  scoredControls: ScoredControl[],
  // optionally filter to CIS controls only for export:
  opts?: { frameworkTag?: string; allControls?: Control[] }
): Record<string, any>[] {
  let rows = scoredControls;

  if (opts?.frameworkTag && opts?.allControls) {
    const byId = new Map<number, Control>();
    for (const c of opts.allControls) byId.set(c.id, c);

    rows = rows.filter(sc => {
      const c = byId.get(sc.id);
      return (c?.requirements ?? []).some(r => r.frameworkTag === opts.frameworkTag);
    });
  }

  return rows.map(sc => ({
    control_id: sc.id,
    control_code: sc.code,
    control_name: sc.name,
    requirement_ids: sc.requirementIds.join("|"),
    control_score: Math.round(sc.controlScore * 100) / 100,

    policy_defined_label: sc.policyDefinedLabel ?? "",
    policy_defined_value: sc.policyDefinedVal ?? "",

    implemented_label: sc.implementedLabel ?? "",
    implemented_value: sc.implementedVal ?? "",

    automated_label: sc.automatedLabel ?? "",
    automated_value: sc.automatedVal ?? "",
    automated_effective_value: sc.automatedEffectiveVal ?? "",

    reported_label: sc.reportedLabel ?? "",
    reported_value: sc.reportedVal ?? "",
    reported_effective_value: sc.reportedEffectiveVal ?? "",

    has_passing_monitor: sc.hasPassedTest,
    has_policy: sc.hasPolicy,
  }));
}

/* ----------------------------- Example usage ----------------------------- */
/*
import {
  buildCisReport,
  toCsv,
  buildRequirementsCsvRows,
  buildControlsCsvRows
} from "./drata-cis-report";

const cfg = { baseUrl: "https://api.drata.com", apiKey: "<KEY>" };

const result = await buildCisReport(cfg, {
  workspaceId: 123,
  cisFrameworkSlug: "cis-controls-v8-1", // from v1 frameworks list
  cisFrameworkTag: "CIS8",               // from v1 frameworks list "tag"
  weights: { policy: 25, implemented: 35, automated: 20, reported: 20 },
  fieldNames: {
    policyDefined: "Policy Defined",
    controlImplemented: "Control Implemented",
    controlAutomated: "Control Automated",
    controlReported: "Control Reported",
  },
});

const reqCsv = toCsv(buildRequirementsCsvRows(result.requirementRows));
const ctlCsv = toCsv(buildControlsCsvRows(result.scoredControls, { frameworkTag: "CIS8", allControls: /* v2 controls *\/ [] }));
*/
