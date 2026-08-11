/**
 * The structured output of a completed research mission (directive §20). A report
 * is a human/Sable-readable summary; the durable knowledge lives as Claims in the
 * Vault. Reports are what get surfaced to Sable and the owner.
 */
export interface ReportSourceRef {
  id: string;
  title: string;
  url?: string;
  type: string;
  quality: number;
}

export interface ResearchReport {
  id: string;
  missionId: string;
  question: string;
  conclusion: string;
  /** The methodology used (academic / technical / current events / general). */
  method?: string;
  keyFindings: string[];
  sources: ReportSourceRef[];
  claimIds: string[];
  uncertainty?: string;
  confidence: number; // 0..1, overall
  openQuestions?: string[];
  recommendedNext?: string[];
  stoppedReason: string;
  createdAt: number;
}
