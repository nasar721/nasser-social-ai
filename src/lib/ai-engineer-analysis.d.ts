export type Finding = {
  path: string;
  line: number;
  rule: string;
  severity: 'مراجعة' | 'معلومة';
  snippet: string;
  explanation: string;
  sourceLine?: string;
  sourceSha?: string;
};
export type Recommendation = {
  id: string;
  priority: 'عالية' | 'متوسطة' | 'منخفضة';
  title: string;
  reason: string;
  action: string;
  count: number;
};
export function redactSnippet(line: string): string;
export function analyzeSource(path: string, source: string, sourceSha?: string): Finding[];
export function buildRecommendations(findings: Finding[]): Recommendation[];

export function summarizeScan(result: { completed: number; failed: number; omitted: number; truncated: boolean; findings: number }): string;

export type ScanRecord = {
  repository: string; branch: string; scannedAt: string; completed: number;
  failed: number; omitted: number; truncated: boolean; findings: number;
  findingKeys: string[]; complete: boolean;
};
export function buildScanRecord(input: {
  repository: string; branch: string; scannedAt: string; completed: number;
  failed: number; omitted: number; truncated: boolean;
  findings: Array<{ path: string; rule: string }>;
}): ScanRecord;
export function compareScanRecords(current: ScanRecord, previous: ScanRecord): {
  comparable: boolean; reason: string; added: number; persistent: number; removed: number;
};

export function buildEvidenceReport(input: {
  record: ScanRecord;
  findings: Finding[];
  recommendations: Recommendation[];
  comparison?: { comparable: boolean; reason: string; added: number; persistent: number; removed: number } | null;
  summary: string;
}): { json: string; markdown: string };

export type FixPlan = {
  id: string; path: string; line: number; rule: string;
  severity: Finding['severity']; title: string; before: string; after: string;
  rationale: string; steps: string[]; requiresHumanReview: true; canAutoApply: false;
};
export function buildFixPlans(findings: Finding[]): FixPlan[];

export function buildFixReviewId(input: {
  repository: string; branch: string; commitSha: string;
  plan: Pick<FixPlan, 'path' | 'line' | 'rule'>;
}): string;
export function buildFixReviewSummary(planIds: string[], reviewedIds: string[]): {
  total: number; reviewed: number; pending: number;
};

export type SafeDiffProposal = {
  path: string; line: number; sourceSha: string; diff: string; removedLine: string;
  requiresHumanReview: true; canAutoApply: false;
};
export function buildSafeDiffProposal(finding: Finding): SafeDiffProposal | null;

export function validateSafeDiffProposal(finding: Finding, proposal: SafeDiffProposal | null): {
  valid: boolean; reason: string;
};

export function validateSafeDiffSourceSnapshot(
  finding: Finding,
  proposal: SafeDiffProposal | null,
  sourceText: string
): { valid: boolean; reason: string };
