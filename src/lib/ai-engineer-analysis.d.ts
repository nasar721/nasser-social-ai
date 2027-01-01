export type Finding = {
  path: string;
  line: number;
  rule: string;
  severity: 'مراجعة' | 'معلومة';
  snippet: string;
  explanation: string;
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
export function analyzeSource(path: string, source: string): Finding[];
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
