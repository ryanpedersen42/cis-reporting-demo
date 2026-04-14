export type Workspace = {
  id: number;
  name: string;
};

export type Requirement = {
  id: number;
  name: string; // code, e.g. "11.3"
  description: string; // title
  frameworkTag: string;
};

export type ControlFlags = {
  hasEvidence?: boolean;
  hasPolicy?: boolean;
  isReady?: boolean;
  hasTicket?: boolean;
  hasOwner?: boolean;
  isMonitored?: boolean;
};

export type ControlTestIds = {
  passing?: number[];
  failing?: number[];
  monitored?: number[];
};

export type ControlEvidenceIds = {
  validExternalEvidenceIds?: number[];
  invalidExternalEvidenceIds?: number[];
  validReportIds?: number[];
  invalidReportIds?: number[];
};

export type Control = {
  id: number;
  code: string;
  name: string;
  description?: string | null;
  requirements?: Requirement[];
  frameworkTags?: string[];
  flags?: ControlFlags;
  testIds?: ControlTestIds;
  evidenceIds?: ControlEvidenceIds;
};

export type Policy = {
  id: number;
  name: string;
  status: string;
  controls?: { id: number; code?: string; name?: string }[];
};

export type ScoredControl = {
  id: number;
  code: string;
  name: string;
  requirementIds: number[];

  isControlPassing: boolean;

  attachedPolicyCount: number;
  passingPolicyCount: number;

  attachedTestCount: number;
  passingTestCount: number;

  policyBucketScore: number | null; // 0..1 or null if no policies attached
  testBucketScore: number | null;   // 0..1 or null if no tests attached

  controlScore: number; // 0..100
};

export type RequirementRow = {
  requirementId: number;
  requirementName: string;
  frameworkTag: string;

  requirementScore: number;
  controlCount: number;
  passingControlCount: number;

  attachedPolicyCount: number;
  passingPolicyCount: number;

  attachedTestCount: number;
  passingTestCount: number;
};

export type BuildReportResult = {
  requirementRows: RequirementRow[];
  scoredControls: ScoredControl[];
};

export type ReportWeights = {
  policyBucket: number;
  testBucket: number;
};