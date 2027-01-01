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
