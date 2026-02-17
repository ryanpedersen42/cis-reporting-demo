import {
    listAllControlsV2,
    listAllMonitoringTestsV2,
    listActivePoliciesV2,
    getPolicyWithControlsV2,
  } from "./drata-client";
  import type { BuildReportResult, RequirementRow, ScoredControl, Weights100 } from "./types";
  
  function round2(n: number) {
    return Math.round(n * 100) / 100;
  }
  
  function isNA(label?: string | null) {
    const s = (label ?? "").trim().toLowerCase();
    return s === "not applicable" || s === "n/a";
  }
  
  // Implementation Status mapping (adjust if your labels differ)
  function scoreImplementationStatus(value: string | null): number | null {
    if (value == null) return 0; // missing -> 0 (change to null if you prefer exclude-when-missing)
    if (isNA(value)) return null;
  
    const v = value.trim().toLowerCase();
    if (v.includes("implemented on all") || v.includes("implemented on most") || v === "implemented") return 1;
    if (v.includes("implemented on some")) return 0.75;
    if (v.includes("parts") || v.includes("partial") || v.includes("in progress")) return 0.5;
    if (v.includes("not implemented") || v.includes("not started") || v.includes("no")) return 0;
    return 0;
  }
  
  // Policy Defined: exclude if N/A, otherwise rely on ACTIVE linked policy
  function scorePolicyDefined(value: string | null, hasActivePolicy: boolean): number | null {
    if (value == null) return 0; // missing -> 0
    if (isNA(value)) return null;
    return hasActivePolicy ? 1 : 0;
  }
  
  // Control Automated dropdown mapping (optional field)
  // If N/A => exclude. Missing => null (so we can fall back if you ever want).
  function scoreControlAutomated(value: string | null): number | null {
    if (value == null) return null; // missing -> not used
    if (isNA(value)) return null;
  
    const v = value.trim().toLowerCase();
    if (v.includes("automated on all")) return 1;
    if (v.includes("automated on most")) return 0.9;
    if (v.includes("automated on some")) return 0.75;
    if (v.includes("parts") || v.includes("partial")) return 0.5;
    if (v.includes("not automated") || v.includes("no")) return 0;
    return 0;
  }
  
  export async function buildCisReport(args: {
    workspaceId: number;
    cisFrameworkTag: string;
    weights: Weights100;
  }): Promise<BuildReportResult> {
    const { workspaceId, cisFrameworkTag, weights } = args;
  
    const [controls, monitors, activePoliciesRaw] = await Promise.all([
      listAllControlsV2(workspaceId),
      listAllMonitoringTestsV2(workspaceId),
      listActivePoliciesV2(),
    ]);
  
    // -----------------------------
    // Monitor Maps (for REPORTED)
    // PASS-like = PASS or READY
    // -----------------------------
    const PASS_LIKE = new Set(["PASS", "READY"]);
  
    const controlToMonitorCount = new Map<number, number>();
    const controlToPassingMonitorCount = new Map<number, number>(); // PASS_LIKE
    const controlToStrictPassMonitorCount = new Map<number, number>(); // PASS only
    const passingControlIds = new Set<number>(); // controls with ≥1 PASS_LIKE monitor
  
    for (const m of monitors) {
      const status = (m.checkResultStatus ?? "").toUpperCase();
      const isPassLike = PASS_LIKE.has(status);
      const isStrictPass = status === "PASS";
  
      for (const c of m.controls ?? []) {
        controlToMonitorCount.set(c.id, (controlToMonitorCount.get(c.id) ?? 0) + 1);
  
        if (isPassLike) {
          controlToPassingMonitorCount.set(c.id, (controlToPassingMonitorCount.get(c.id) ?? 0) + 1);
          passingControlIds.add(c.id);
        }
        if (isStrictPass) {
          controlToStrictPassMonitorCount.set(c.id, (controlToStrictPassMonitorCount.get(c.id) ?? 0) + 1);
        }
      }
    }
  
    // -----------------------------
    // ACTIVE Policy -> Control Map
    // -----------------------------
    const activePolicyControlIds = new Set<number>();
    const listHasControls =
      activePoliciesRaw.length > 0 &&
      Array.isArray(activePoliciesRaw[0]?.controls);
  
    if (listHasControls) {
      for (const p of activePoliciesRaw) {
        if ((p.status ?? "").toUpperCase() !== "ACTIVE") continue;
        for (const c of p.controls ?? []) {
          if (c?.id != null) activePolicyControlIds.add(Number(c.id));
        }
      }
    } else {
      const MAX_POLICIES = 500;
      const activeIds = activePoliciesRaw
        .filter((p) => (p.status ?? "").toUpperCase() === "ACTIVE")
        .slice(0, MAX_POLICIES)
        .map((p) => Number(p.id));
  
      for (const id of activeIds) {
        const p = await getPolicyWithControlsV2(id);
        if ((p.status ?? "").toUpperCase() !== "ACTIVE") continue;
        for (const c of p.controls ?? []) activePolicyControlIds.add(c.id);
      }
    }
  
    const scoredControls: ScoredControl[] = [];
  
    for (const c of controls) {
      const reqs = (c.requirements ?? []).filter((r) => r.frameworkTag === cisFrameworkTag);
      if (!reqs.length) continue;
  
      const requirementIds = reqs.map((r) => r.id);
  
      // custom fields -> name/value map
      const cf = (c.customFields ?? []).reduce<Record<string, string>>((acc, f: any) => {
        if (f?.name && typeof f.value === "string") acc[f.name] = f.value;
        return acc;
      }, {});
  
      const policyDefinedValue = (cf["Policy Defined"] ?? null) as string | null;
      const implementationStatusValue = (cf["Implementation Status"] ?? null) as string | null;
      const controlAutomatedValue = (cf["Control Automated"] ?? null) as string | null;
  
      const isReady = c.flags?.isReady ?? false;
      const hasActivePolicy = activePolicyControlIds.has(c.id);
  
      const monitorCount = controlToMonitorCount.get(c.id) ?? 0;
      const passingMonitorCount = controlToPassingMonitorCount.get(c.id) ?? 0;
      const strictPassMonitorCount = controlToStrictPassMonitorCount.get(c.id) ?? 0;
  
      // REPORTED stays driven by monitor PASS/READY
      const hasPassingMonitor = passingControlIds.has(c.id);
  
      // -----------------------------
      // Component scores with N/A exclusion
      // -----------------------------
      const policyScore = scorePolicyDefined(policyDefinedValue, hasActivePolicy);
      const implementedScore = scoreImplementationStatus(implementationStatusValue);
  
      // Automated: use dropdown if present, else 0 (since you said “picker potentially”)
      const automatedFromDropdown = scoreControlAutomated(controlAutomatedValue);
      const automatedScore = automatedFromDropdown !== null ? automatedFromDropdown : 0;
  
      // Reported: still PASS/READY
      const reportedScore = hasPassingMonitor ? 1 : 0;
  
      // Normalize weights excluding N/A components
      const components: { score: number; weight: number }[] = [];
  
      if (policyScore !== null) components.push({ score: policyScore, weight: weights.policy });
      if (implementedScore !== null) components.push({ score: implementedScore, weight: weights.implemented });
  
      // For Automated:
      // - if dropdown missing or N/A, we still include it (score 0) by default.
      // If you want “missing dropdown” to exclude weight, tell me and I’ll change it.
      components.push({ score: automatedScore, weight: weights.automated });
  
      // Reported always included (until we have “reported N/A”)
      components.push({ score: reportedScore, weight: weights.reported });
  
      const totalWeight = components.reduce((s, x) => s + x.weight, 0);
      const controlScore =
        totalWeight === 0
          ? 0
          : round2((components.reduce((s, x) => s + x.score * x.weight, 0) / totalWeight) * 100);
  
      scoredControls.push({
        id: c.id,
        code: c.code,
        name: c.name,
        requirementIds,
  
        policyDefinedValue,
        implementationStatusValue,
        controlAutomatedValue,
  
        controlScore,
  
        isReady,
        hasActivePolicy,
  
        hasPassingMonitor,
  
        monitorCount,
        passingMonitorCount,
        strictPassMonitorCount,
      });
    }
  
    // -----------------------------
    // Requirement name map: "Title (Code)"
    // -----------------------------
    const reqMap = new Map<number, string>();
    for (const c of controls) {
      for (const r of c.requirements ?? []) {
        if (r.frameworkTag !== cisFrameworkTag) continue;
        const title = (r.description ?? "").trim() || `Requirement ${r.id}`;
        const code = (r.name ?? "").trim() || String(r.id);
        if (!reqMap.has(r.id)) reqMap.set(r.id, `${title} (${code})`);
      }
    }
  
    // -----------------------------
    // Requirement rollups
    // -----------------------------
    const requirementRows: RequirementRow[] = [];
  
    for (const [reqId, reqName] of reqMap.entries()) {
      const controlsForReq = scoredControls.filter((c) => c.requirementIds.includes(reqId));
      if (!controlsForReq.length) continue;
  
      const requirementScore = round2(
        controlsForReq.reduce((s, c) => s + c.controlScore, 0) / controlsForReq.length
      );
  
      const readyControlsCount = controlsForReq.filter((c) => c.isReady).length;
      const notReadyControlsCount = controlsForReq.length - readyControlsCount;
  
      const activePolicyControlCount = controlsForReq.filter((c) => c.hasActivePolicy).length;
  
      const associatedMonitorCount = controlsForReq.reduce((s, c) => s + c.monitorCount, 0);
      const passingMonitorCount = controlsForReq.reduce((s, c) => s + c.passingMonitorCount, 0);
      const strictPassMonitorCount = controlsForReq.reduce((s, c) => s + c.strictPassMonitorCount, 0);
  
      const passingControlCount = controlsForReq.filter((c) => c.hasPassingMonitor).length;
  
      requirementRows.push({
        requirementId: reqId,
        requirementName: reqName,
        frameworkTag: cisFrameworkTag,
  
        requirementScore,
        controlCount: controlsForReq.length,
  
        readyControlsCount,
        notReadyControlsCount,
  
        activePolicyControlCount,
  
        associatedMonitorCount,
        passingMonitorCount,
        strictPassMonitorCount,
        passingControlCount,
      });
    }
  
    requirementRows.sort((a, b) => b.requirementScore - a.requirementScore);
  
    return {
      requirementRows,
      scoredControls,
      cisScope: null,
      outOfScopeRequirements: [],
      outOfScopeControls: [],
    };
  }