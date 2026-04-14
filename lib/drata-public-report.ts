import {
  listAllControlsV2,
  listAllPoliciesV2,
  getPolicyWithControlsV2,
} from "./drata-client";
import type {
  BuildReportResult,
  Control,
  Policy,
  RequirementRow,
  ScoredControl,
} from "./types";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

async function buildPolicyMap(): Promise<{
  attachedPolicyIdsByControlId: Map<number, number[]>;
  activePolicyIdsByControlId: Map<number, number[]>;
}> {
  const policySummaries = await listAllPoliciesV2();

  const attachedPolicyIdsByControlId = new Map<number, number[]>();
  const activePolicyIdsByControlId = new Map<number, number[]>();

  const listHasControls =
    policySummaries.length > 0 &&
    Array.isArray(policySummaries[0]?.controls);

  const policies: Policy[] = [];

  if (listHasControls) {
    for (const p of policySummaries) {
      policies.push(p as Policy);
    }
  } else {
    // Fallback: hydrate every policy with controls
    for (const p of policySummaries) {
      if (p?.id == null) continue;
      const full = await getPolicyWithControlsV2(Number(p.id));
      policies.push(full);
    }
  }

  for (const policy of policies) {
    const isActive = (policy.status ?? "").toUpperCase() === "ACTIVE";

    for (const c of policy.controls ?? []) {
      const controlId = Number(c.id);

      if (!attachedPolicyIdsByControlId.has(controlId)) {
        attachedPolicyIdsByControlId.set(controlId, []);
      }
      attachedPolicyIdsByControlId.get(controlId)!.push(policy.id);

      if (isActive) {
        if (!activePolicyIdsByControlId.has(controlId)) {
          activePolicyIdsByControlId.set(controlId, []);
        }
        activePolicyIdsByControlId.get(controlId)!.push(policy.id);
      }
    }
  }

  return { attachedPolicyIdsByControlId, activePolicyIdsByControlId };
}

function getRequirementLabel(controls: Control[], frameworkTag: string): Map<number, string> {
  const map = new Map<number, string>();

  for (const c of controls) {
    for (const r of c.requirements ?? []) {
      if (r.frameworkTag !== frameworkTag) continue;
      const title = (r.description ?? "").trim() || `Requirement ${r.id}`;
      const code = (r.name ?? "").trim() || String(r.id);
      map.set(r.id, `${title} (${code})`);
    }
  }

  return map;
}

export async function buildPublicApiReport(args: {
  workspaceId: number;
  frameworkTag: string;
}): Promise<BuildReportResult> {
  const [controls, policyMap] = await Promise.all([
    listAllControlsV2(args.workspaceId),
    buildPolicyMap(),
  ]);

  const scoredControls: ScoredControl[] = [];

  for (const c of controls) {
    const relevantReqs = (c.requirements ?? []).filter(
      (r) => r.frameworkTag === args.frameworkTag
    );
    if (!relevantReqs.length) continue;

    const requirementIds = relevantReqs.map((r) => r.id);

    // 1) Control readiness flag
    const isControlPassing = Boolean(c.flags?.isReady);

    // 2) Policy bucket
    //    A policy only counts as passing if it is ACTIVE.
    //    Score = activePolicies / attachedPolicies
    //    Worth 0.5 of total score when tests also exist, 1.0 when no tests.
    const attachedPolicyIds = policyMap.attachedPolicyIdsByControlId.get(c.id) ?? [];
    const activePolicyIds   = policyMap.activePolicyIdsByControlId.get(c.id) ?? [];
    const attachedPolicyCount = attachedPolicyIds.length;
    const passingPolicyCount  = activePolicyIds.length;
    const hasPolicies = attachedPolicyCount > 0;
    const policyBucketScore = hasPolicies
      ? passingPolicyCount / attachedPolicyCount
      : null;

    // 3) Test bucket
    //    Score = passingTests / attachedTests (monitored set)
    //    Worth 0.5 of total score when policies also exist, 1.0 when no policies.
    const attachedTestCount = c.testIds?.monitored?.length ?? 0;
    const passingTestCount  = c.testIds?.passing?.length ?? 0;
    const hasTests = attachedTestCount > 0;
    const testBucketScore = hasTests
      ? passingTestCount / attachedTestCount
      : null;

    // 4) Final control score (0–100)
    //    Both present  → each bucket worth 0.5
    //    One present   → that bucket worth 1.0 (expands to fill)
    //    Neither       → 0
    let controlScore = 0;
    if (policyBucketScore != null && testBucketScore != null) {
      controlScore = (policyBucketScore * 0.5 + testBucketScore * 0.5) * 100;
    } else if (policyBucketScore != null) {
      controlScore = policyBucketScore * 100;
    } else if (testBucketScore != null) {
      controlScore = testBucketScore * 100;
    }

    scoredControls.push({
      id: c.id,
      code: c.code,
      name: c.name,
      requirementIds,
      isControlPassing,
      attachedPolicyCount,
      passingPolicyCount,
      attachedTestCount,
      passingTestCount,
      policyBucketScore,
      testBucketScore,
      controlScore: round2(controlScore),
    });
  }

  // Roll up to requirement level — average of all control scores
  const requirementLabels = getRequirementLabel(controls, args.frameworkTag);
  const requirementRows: RequirementRow[] = [];

  for (const [requirementId, requirementName] of requirementLabels.entries()) {
    const controlsForReq = scoredControls.filter((c) =>
      c.requirementIds.includes(requirementId)
    );
    if (!controlsForReq.length) continue;

    const requirementScore =
      controlsForReq.reduce((sum, c) => sum + c.controlScore, 0) /
      controlsForReq.length;

    requirementRows.push({
      requirementId,
      requirementName,
      frameworkTag: args.frameworkTag,

      requirementScore: round2(requirementScore),
      controlCount: controlsForReq.length,
      passingControlCount: controlsForReq.filter((c) => c.isControlPassing).length,

      attachedPolicyCount: controlsForReq.reduce((s, c) => s + c.attachedPolicyCount, 0),
      passingPolicyCount:  controlsForReq.reduce((s, c) => s + c.passingPolicyCount, 0),

      attachedTestCount: controlsForReq.reduce((s, c) => s + c.attachedTestCount, 0),
      passingTestCount:  controlsForReq.reduce((s, c) => s + c.passingTestCount, 0),
    });
  }

  requirementRows.sort((a, b) => b.requirementScore - a.requirementScore);

  return { requirementRows, scoredControls };
}