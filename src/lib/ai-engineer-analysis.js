/** @typedef {'مراجعة' | 'معلومة'} Severity */
/** @typedef {{path:string,line:number,rule:string,severity:Severity,snippet:string,explanation:string}} Finding */
/** @typedef {{id:string,priority:'عالية'|'متوسطة'|'منخفضة',title:string,reason:string,action:string,count:number}} Recommendation */
const rules = [
  { rule: 'dynamic-code', pattern: /\beval\s*\(/, severity: 'مراجعة', explanation: 'استخدام eval قد ينفذ نصًا كشيفرة؛ تحقق من مصدر المدخلات وضرورة الاستخدام.' },
  { rule: 'html-injection', pattern: /dangerouslySetInnerHTML|\.innerHTML\s*=/, severity: 'مراجعة', explanation: 'تعامل مباشر مع HTML قد يسبب XSS إذا لم يكن المحتوى موثوقًا أو معقمًا.' },
  { rule: 'debug-log', pattern: /\bconsole\.(?:log|debug)\s*\(/, severity: 'معلومة', explanation: 'راجع سجل التصحيح قبل الإصدار، وتأكد من عدم طباعة بيانات خاصة.' },
  { rule: 'todo-marker', pattern: /\bTODO\b|\bFIXME\b/, severity: 'معلومة', explanation: 'يوجد عنصر عمل مؤجل يحتاج إلى مراجعة بشرية.' }
];
const recommendationDefinitions = [
  { id: 'dynamic-code', priority: 'عالية', title: 'مراجعة تنفيذ النصوص الديناميكية', reason: 'رُصد استخدام eval؛ قد يؤدي إلى تنفيذ نص غير موثوق إذا وصل إليه مدخل خارجي.', action: 'تتبّع مصدر النص، وأزل eval إن لم تكن هناك ضرورة موثقة، واستخدم تحليلًا أو تحويلًا آمنًا للبيانات.' },
  { id: 'html-injection', priority: 'عالية', title: 'مراجعة نقاط إدخال HTML', reason: 'رُصد تعامل مباشر مع HTML؛ مستوى الخطر يعتمد على مصدر المحتوى وآلية تنقيته.', action: 'فضّل عرض النص كنص عادي، أو استخدم مكتبة تنقية موثوقة مع سياسة سماح محددة واختبارات.' },
  { id: 'debug-log', priority: 'متوسطة', title: 'مراجعة سجلات التصحيح', reason: 'رُصدت استدعاءات console.log أو console.debug.', action: 'تأكد من عدم طباعة رموز أو بيانات مستخدمين، واستخدم نظام logging مضبوطًا لبيئة الإنتاج.' },
  { id: 'todo-marker', priority: 'منخفضة', title: 'فرز عناصر العمل المؤجلة', reason: 'رُصدت علامات TODO أو FIXME في الشيفرة.', action: 'حوّل العناصر المهمة إلى مهام واضحة بمالك وأولوية ومعيار إغلاق.' }
];
/** @param {string} line */
export function redactSnippet(line) {
  return line
    .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|authorization)\s*[:=]\s*)(['"])[^'"]{4,}\2/gi, '$1$2[مخفي]$2')
    .replace(/\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,})\b/g, '[محتوى حساس مخفي]')
    .slice(0, 180);
}
/** @param {string} path @param {string} source @returns {Finding[]} */
export function analyzeSource(path, source) {
  const findings = [];
  source.split(/\r?\n/).forEach((line, index) => {
    for (const rule of rules) {
      if (rule.pattern.test(line)) findings.push({ path, line: index + 1, rule: rule.rule, severity: rule.severity, snippet: redactSnippet(line.trim()), explanation: rule.explanation });
    }
  });
  return findings;
}
/** @param {Finding[]} findings @returns {Recommendation[]} */
export function buildRecommendations(findings) {
  const priorityOrder = { 'عالية': 0, 'متوسطة': 1, 'منخفضة': 2 };
  return recommendationDefinitions
    .map(item => ({ ...item, count: findings.filter(finding => finding.rule === item.id).length }))
    .filter(item => item.count > 0)
    .sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);
}

/** @param {{completed:number,failed:number,omitted:number,truncated:boolean,findings:number}} result */
export function summarizeScan(result) {
  const parts = [
    'فُحص ' + result.completed + ' ملفًا من مجلد src/؛ ' + result.findings + ' مؤشرًا للمراجعة.'
  ];
  if (result.failed > 0) parts.push('تعذّر جلب أو قراءة ' + result.failed + ' ملفًا؛ النتائج جزئية.');
  if (result.omitted > 0) parts.push('لم يُفحص ' + result.omitted + ' ملفًا بسبب حدود الحجم أو العدد.');
  if (result.truncated) parts.push('أعادت GitHub شجرة ملفات مقتطعة؛ النتائج جزئية.');
  if (result.completed === 0 && result.failed > 0) parts.push('لم تكتمل قراءة أي ملف؛ لا تعتبر غياب المؤشرات نتيجة نظيفة.');
  return parts.join(' ');
}


/**
 * A deliberately small, secret-free scan snapshot. Finding identities omit snippets and line
 * numbers so harmless line shifts do not look like a new issue.
 * @typedef {{repository:string,branch:string,scannedAt:string,completed:number,failed:number,omitted:number,truncated:boolean,findings:number,findingKeys:string[],complete:boolean}} ScanRecord
 */
/** @param {{repository:string,branch:string,scannedAt:string,completed:number,failed:number,omitted:number,truncated:boolean,findings:Array<{path:string,rule:string}>}} input @returns {ScanRecord} */
export function buildScanRecord(input) {
  const findingKeys = [...new Set(input.findings.map(item => input.repository + '|' + input.branch + '|' + item.path + '|' + item.rule))].sort();
  return {
    repository: input.repository,
    branch: input.branch,
    scannedAt: input.scannedAt,
    completed: input.completed,
    failed: input.failed,
    omitted: input.omitted,
    truncated: input.truncated,
    findings: input.findings.length,
    findingKeys,
    complete: input.failed === 0 && input.omitted === 0 && !input.truncated
  };
}

/**
 * Only complete scans of the same repository and branch can establish additions/removals.
 * @param {ScanRecord} current
 * @param {ScanRecord} previous
 */
export function compareScanRecords(current, previous) {
  if (current.repository !== previous.repository || current.branch !== previous.branch) {
    return { comparable: false, reason: 'يجب أن يكون الفحصان للمستودع والفرع نفسيهما.', added: 0, persistent: 0, removed: 0 };
  }
  if (!current.complete || !previous.complete) {
    return { comparable: false, reason: 'أحد الفحصين جزئي؛ أُوقفت مقارنة الاختفاء والإضافة لتجنب اعتبار الملفات غير المقروءة إصلاحًا.', added: 0, persistent: 0, removed: 0 };
  }
  const currentKeys = new Set(current.findingKeys);
  const previousKeys = new Set(previous.findingKeys);
  return {
    comparable: true,
    reason: '',
    added: [...currentKeys].filter(key => !previousKeys.has(key)).length,
    persistent: [...currentKeys].filter(key => previousKeys.has(key)).length,
    removed: [...previousKeys].filter(key => !currentKeys.has(key)).length
  };
}
