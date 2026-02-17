export type Workspace = {
    id: number;
    name: string;
  };
  
  export type Requirement = {
    id: number;
    name: string; // requirement code (ex: "11.3")
    description: string; // requirement title
    frameworkTag: string;
  };
  
  export type ControlCustomField = {
    customFieldId: number;
    name: string;
    value?: string;
  };
  
  export type ControlFlags = {
    hasEvidence?: boolean;
    hasPolicy?: boolean;
    hasTicket?: boolean;
    isReady?: boolean;
    isMonitored?: boolean;
    hasOwner?: boolean;
  };
  
  export type Control = {
    id: number;
    code: string;
    name: string;
    description?: string | null;
    requirements?: Requirement[];
    customFields?: ControlCustomField[];
    flags?: ControlFlags;
    frameworkTags?: string[];
  };
  
  export type Monitor = {
    id: number;
    name: string;
    checkResultStatus: string; // ex: READY, PASS, FAIL, NOT_READY, etc.
    controls?: { id: number }[];
  };
  
  export type Policy = {
    id: number;
    name: string;
    status: string;
    controls?: { id: number }[];
  };
  
  export type Weights100 = {
    policy: number;
    implemented: number;
    automated: number;
    reported: number;
  };
  
  export type ScoredControl = {
    id: number;
    code: string;
    name: string;
    requirementIds: number[];
  
    // what the dropdowns said (if present)
    policyDefinedValue: string | null;
    implementationStatusValue: string | null;
    controlAutomatedValue: string | null;
  
    // score
    controlScore: number;
  
    // readiness/policy
    isReady: boolean;
    hasActivePolicy: boolean;
  
    // monitors (reported)
    hasPassingMonitor: boolean; // PASS or READY
    monitorCount: number;
    passingMonitorCount: number; // PASS or READY
    strictPassMonitorCount: number; // PASS only
  };
  
  export type RequirementRow = {
    requirementId: number;
    requirementName: string;
    frameworkTag: string;
  
    requirementScore: number;
    controlCount: number;
  
    readyControlsCount: number;
    notReadyControlsCount: number;
  
    activePolicyControlCount: number;
  
    // informational monitor rollups
    associatedMonitorCount: number;
    passingMonitorCount: number; // PASS or READY
    strictPassMonitorCount: number; // PASS only
    passingControlCount: number; // controls with ≥1 PASS/READY monitor
  };
  
  export type BuildReportResult = {
    requirementRows: RequirementRow[];
    scoredControls: ScoredControl[];
  
    cisScope: any | null;
    outOfScopeRequirements: any[];
    outOfScopeControls: any[];
  };