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
export function analyzeSource(path, source, sourceSha = '') {
  const findings = [];
  source.split(/\r?\n/).forEach((line, index) => {
    for (const rule of rules) {
      if (rule.pattern.test(line)) findings.push({ path, line: index + 1, rule: rule.rule, severity: rule.severity, snippet: redactSnippet(line.trim()), explanation: rule.explanation, sourceLine: line, sourceSha });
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


/**
 * Build an exportable evidence report without source snippets, credentials, or raw finding keys.
 * @param {{record:ScanRecord,findings:Finding[],recommendations:Recommendation[],comparison?:{comparable:boolean,reason:string,added:number,persistent:number,removed:number}|null,summary:string}} input
 */
export function buildEvidenceReport(input) {
  const safeFindings = input.findings.map(item => ({
    path: item.path,
    line: item.line,
    rule: item.rule,
    severity: item.severity,
    explanation: item.explanation
  }));
  const data = {
    reportType: 'NASSER AI Software Engineer Evidence Report',
    generatedAt: new Date().toISOString(),
    repository: input.record.repository,
    branch: input.record.branch,
    scannedAt: input.record.scannedAt,
    scan: {
      completedFiles: input.record.completed,
      failedFiles: input.record.failed,
      omittedFiles: input.record.omitted,
      treeTruncated: input.record.truncated,
      complete: input.record.complete,
      findingCount: input.record.findings
    },
    summary: input.summary,
    findings: safeFindings,
    recommendations: input.recommendations.map(item => ({
      priority: item.priority, title: item.title, reason: item.reason,
      action: item.action, count: item.count
    })),
    comparison: input.comparison ? {
      comparable: input.comparison.comparable,
      reason: input.comparison.reason,
      added: input.comparison.added,
      persistent: input.comparison.persistent,
      noLongerObserved: input.comparison.removed
    } : null,
    limitations: [
      'Static heuristic indicators only; not a security audit or proof of a vulnerability.',
      'A finding no longer observed is not a confirmed fix.',
      'The report excludes source snippets, credentials, tokens, and raw finding identities.'
    ]
  };
  const safe = value => String(value ?? '').replace(/[\\`*_{}\[\]()#+.!|>~-]/g, '\\$&');
  const lines = [
    '# NASSER AI — Evidence Report',
    '',
    '- Repository: ' + safe(data.repository),
    '- Branch: ' + safe(data.branch),
    '- Scanned at: ' + safe(data.scannedAt),
    '- Report generated: ' + safe(data.generatedAt),
    '',
    '## Scan summary',
    '',
    safe(input.summary),
    '',
    '- Files read: ' + data.scan.completedFiles,
    '- Files failed: ' + data.scan.failedFiles,
    '- Files omitted: ' + data.scan.omittedFiles,
    '- Tree truncated: ' + data.scan.treeTruncated,
    '- Scan complete: ' + data.scan.complete,
    '- Findings: ' + data.scan.findingCount,
    '',
    '## Findings',
    ''
  ];
  if (safeFindings.length) {
    for (const item of safeFindings) {
      lines.push('- **' + safe(item.rule) + '** — ' + safe(item.severity) + ' — ' + safe(item.path) + ':' + item.line);
      lines.push('  ' + safe(item.explanation));
    }
  } else lines.push('No indicators were reported by the configured rules.');
  lines.push('', '## Recommendations', '');
  if (data.recommendations.length) {
    for (const item of data.recommendations) {
      lines.push('- **' + safe(item.priority) + ': ' + safe(item.title) + '** (' + item.count + ')');
      lines.push('  Reason: ' + safe(item.reason));
      lines.push('  Suggested review: ' + safe(item.action));
    }
  } else lines.push('No recommendations were generated.');
  lines.push('', '## Previous scan comparison', '');
  if (data.comparison) {
    if (data.comparison.comparable) {
      lines.push('- New indicators: ' + data.comparison.added);
      lines.push('- Persistent indicators: ' + data.comparison.persistent);
      lines.push('- No longer observed: ' + data.comparison.noLongerObserved);
      lines.push('- Note: no longer observed does not mean confirmed fixed.');
    } else lines.push('Comparison unavailable: ' + safe(data.comparison.reason));
  } else lines.push('No previous comparable scan was available.');
  lines.push('', '## Limitations', '', ...data.limitations.map(item => '- ' + safe(item)), '');
  return { json: JSON.stringify(data, null, 2), markdown: lines.join('\n') };
}


const fixPlanTemplates = {
  'dynamic-code': {
    title: 'استبدال تنفيذ النصوص الديناميكية',
    before: 'تنفيذ نص باعتباره شيفرة باستخدام eval(...)',
    after: 'تحليل البيانات بصيغة محددة أو استدعاء دالة معروفة دون تنفيذ نص اعتباطي',
    rationale: 'تنفيذ النصوص قد يحوّل مدخلًا غير موثوق إلى شيفرة قابلة للتشغيل.',
    steps: ['تتبّع مصدر القيمة التي تصل إلى eval.', 'حدّد صيغة البيانات المطلوبة ونفّذ تحققًا صريحًا لها.', 'استبدل التنفيذ بمحلل بيانات أو منطق محدد واختبر المدخلات غير الصالحة.']
  },
  'html-injection': {
    title: 'عرض المحتوى دون إدخال HTML غير موثوق',
    before: 'إسناد محتوى إلى innerHTML أو dangerouslySetInnerHTML',
    after: 'عرض النص عبر textContent أو JSX interpolation؛ وإن كان HTML مطلوبًا فتنقيته بسياسة سماح ضيقة',
    rationale: 'إدخال HTML مباشرة قد يسمح بتفسير محتوى غير موثوق كعلامات أو تعليمات.',
    steps: ['حدّد هل المحتوى نص عادي أم HTML مطلوب فعلًا.', 'فضّل textContent أو عرض النص في React.', 'إذا كان HTML ضرورة، استخدم منقّيًا موثوقًا واختبر حالات الإدخال الضارة.']
  },
  'debug-log': {
    title: 'تنظيف سجلات التصحيح',
    before: 'استدعاء console.log أو console.debug في مسار التطبيق',
    after: 'إزالة السجل أو استخدام logger مضبوط لا يطبع بيانات حساسة',
    rationale: 'قد تكشف سجلات التصحيح بيانات خاصة أو تفاصيل تشغيلية عند الإصدار.',
    steps: ['راجع القيم التي تُمرّر إلى السجل.', 'احذف سجل التصحيح غير الضروري.', 'استخدم logging مضبوطًا مع تنقيح البيانات الحساسة عند الحاجة.']
  },
  'todo-marker': {
    title: 'تحويل علامة العمل المؤجل إلى مهمة واضحة',
    before: 'تعليق TODO أو FIXME بلا سياق إغلاق واضح',
    after: 'مهمة محددة بمالك وأولوية ومعيار قبول، ثم إزالة التعليق بعد الإنجاز',
    rationale: 'علامات العمل المؤجل وحدها لا توضح المسؤولية أو معيار إتمام المهمة.',
    steps: ['تحقق من أن العمل ما زال مطلوبًا.', 'اكتب مهمة تصف النتيجة المطلوبة ومعيار قبولها.', 'أزل العلامة بعد إتمام العمل ومراجعته.']
  }
};

/**
 * Human-review-only proposals. No source text is copied into the plan and no patch is generated.
 * @param {Finding[]} findings
 */
export function buildFixPlans(findings) {
  return findings.map((finding, index) => {
    const template = fixPlanTemplates[finding.rule];
    if (!template) return null;
    return {
      id: finding.path + ':' + finding.line + ':' + finding.rule + ':' + index,
      path: finding.path,
      line: finding.line,
      rule: finding.rule,
      severity: finding.severity,
      ...template,
      requiresHumanReview: true,
      canAutoApply: false
    };
  }).filter(Boolean);
}


/** Stable, source-free identity for a human review decision. */
export function buildFixReviewId(input) {
  const plan = input.plan;
  return [input.repository, input.branch, input.commitSha, plan.path, plan.line, plan.rule].join('|');
}

/** Summarize review marks without treating them as approval or a verified fix. */
export function buildFixReviewSummary(planIds, reviewedIds) {
  const known = new Set(planIds);
  const reviewed = new Set(reviewedIds.filter(id => known.has(id))).size;
  return { total: planIds.length, reviewed, pending: Math.max(0, planIds.length - reviewed) };
}


/**
 * Create a downloadable, review-only deletion diff for a standalone, side-effect-free
 * console statement. The function never edits files or applies the returned diff.
 * @param {Finding} finding
 */
export function buildSafeDiffProposal(finding) {
  if (finding.rule !== 'debug-log' || !finding.path.startsWith('src/')) return null;
  if (finding.path.split('/').includes('..') || /[\r\n\0]/.test(finding.path)) return null;
  if (!/^[a-f0-9]{40}$/i.test(finding.sourceSha || '')) return null;
  if (typeof finding.sourceLine !== 'string' || !finding.sourceLine || finding.sourceLine.length >= 180) return null;
  const line = finding.sourceLine;
  const trimmed = line.trim();
  if (!trimmed || redactSnippet(trimmed) !== trimmed || finding.snippet !== trimmed) return null;
  const statement = /^\s*console\.(?:log|debug)\(\s*(?:(?:'(?:[^'\\\r\n]|\\.)*'|"(?:[^"\\\r\n]|\\.)*"|true|false|null|undefined|\d+(?:\.\d+)?)\s*)?\)\s*;?\s*$/;
  if (!statement.test(line)) return null;
  const oldStart = finding.line;
  const newStart = Math.max(0, oldStart - 1);
  const diff = [
    'diff --git a/' + finding.path + ' b/' + finding.path,
    '--- a/' + finding.path,
    '+++ b/' + finding.path,
    '@@ -' + oldStart + ',1 +' + newStart + ',0 @@',
    '-' + line,
    ''
  ].join('\n');
  return {
    path: finding.path,
    line: finding.line,
    sourceSha: finding.sourceSha,
    diff,
    removedLine: line,
    requiresHumanReview: true,
    canAutoApply: false
  };
}


/** Validate a review-only diff: exactly one deletion from the inspected source line. */
export function validateSafeDiffProposal(finding, proposal) {
  const reject = reason => ({ valid: false, reason });
  if (!finding || !proposal) return reject('بيانات المقترح غير مكتملة.');
  const path = finding.path;
  if (typeof path !== 'string' || !path.startsWith('src/') || path.startsWith('/') ||
      path.includes('\\') || /[\r\n\0]/.test(path)) return reject('مسار الملف غير آمن.');
  const segments = path.split('/');
  if (segments.length < 2 || segments.some(part =>
    !part || part === '.' || part === '..' || !/^[A-Za-z0-9._-]+$/.test(part)
  )) return reject('المسار يجب أن يكون نسبيًا داخل src/ دون مقاطع غير مسموحة.');
  if (proposal.path !== path) return reject('مسار المقترح لا يطابق مسار نتيجة الفحص.');
  if (!Number.isSafeInteger(finding.line) || finding.line < 1 || proposal.line !== finding.line) {
    return reject('رقم السطر غير صالح أو لا يطابق نتيجة الفحص.');
  }
  if (!/^[a-f0-9]{40}$/i.test(finding.sourceSha || '') || proposal.sourceSha !== finding.sourceSha) {
    return reject('تعذر التحقق من نسخة المصدر المحددة.');
  }
  if (finding.rule !== 'debug-log' || typeof finding.sourceLine !== 'string' ||
      !finding.sourceLine || finding.sourceLine.length >= 180 || /[\r\n\0]/.test(finding.sourceLine)) {
    return reject('السطر الأصلي غير صالح لهذا النوع من المقترحات.');
  }
  const trimmed = finding.sourceLine.trim();
  if (!trimmed || redactSnippet(trimmed) !== trimmed || finding.snippet !== trimmed ||
      proposal.removedLine !== finding.sourceLine) {
    return reject('السطر لا يطابق النص المفحوص أو يحتوي محتوى منقحًا.');
  }
  const statement = /^\s*console\.(?:log|debug)\(\s*(?:(?:'(?:[^'\\\r\n]|\\.)*'|"(?:[^"\\\r\n]|\\.)*"|true|false|null|undefined|\d+(?:\.\d+)?)\s*)?\)\s*;?\s*$/;
  if (!statement.test(finding.sourceLine)) return reject('نوع التعليمة خارج نطاق Diff المحدود.');
  if (typeof proposal.diff !== 'string' || proposal.diff.length > 1200 ||
      !proposal.diff.endsWith('\n') || /[\r\0]/.test(proposal.diff)) {
    return reject('بنية ملف Diff غير صالحة.');
  }
  const expectedHunk = '@@ -' + finding.line + ',1 +' + Math.max(0, finding.line - 1) + ',0 @@';
  const expectedLines = [
    'diff --git a/' + path + ' b/' + path,
    '--- a/' + path,
    '+++ b/' + path,
    expectedHunk,
    '-' + finding.sourceLine,
    ''
  ];
  const actualLines = proposal.diff.split('\n');
  if (actualLines.length !== expectedLines.length ||
      actualLines.some((line, index) => line !== expectedLines[index])) {
    return reject('يجب أن يحتوي Diff على حذف سطر واحد فقط وبالرؤوس ورقم السطر المتوقعين.');
  }
  if (proposal.requiresHumanReview !== true || proposal.canAutoApply !== false) {
    return reject('يجب أن يبقى المقترح للمراجعة البشرية فقط.');
  }
  return { valid: true, reason: '' };
}


/**
 * Re-check the inspected line against a freshly fetched immutable commit snapshot.
 * The caller must fetch the file by proposal.sourceSha; this helper never stores source text.
 */
export function validateSafeDiffSourceSnapshot(finding, proposal, sourceText) {
  const structural = validateSafeDiffProposal(finding, proposal);
  if (!structural.valid) return structural;
  if (typeof sourceText !== 'string' || sourceText.length > 120000) {
    return { valid: false, reason: 'تعذر قراءة نسخة المصدر المحددة بأمان.' };
  }
  const lines = sourceText.split(/\r?\n/);
  const actualLine = lines[finding.line - 1];
  if (typeof actualLine !== 'string' || actualLine !== finding.sourceLine) {
    return { valid: false, reason: 'تغيّر السطر الأصلي أو لم يعد يطابق نسخة الفحص؛ أعد فحص المستودع.' };
  }
  return { valid: true, reason: '' };
}


/**
 * Build a source-free provenance manifest for a validated, review-only diff.
 * The timestamp records local package creation time; it is not a cryptographic attestation.
 */
export function buildSafeDiffProvenanceManifest(input) {
  if (!input || typeof input.repository !== 'string' ||
      !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input.repository) ||
      !input.finding || !input.proposal) return null;
  const structural = validateSafeDiffProposal(input.finding, input.proposal);
  if (!structural.valid) return null;
  const generatedAt = input.generatedAt || new Date().toISOString();
  if (typeof generatedAt !== 'string' || !Number.isFinite(Date.parse(generatedAt)) ||
      new Date(generatedAt).toISOString() !== generatedAt) return null;
  return {
    schemaVersion: 1,
    validatorVersion: 'safe-diff-validator-v1',
    repository: input.repository,
    commitSha: input.proposal.sourceSha,
    path: input.proposal.path,
    line: input.proposal.line,
    rule: input.finding.rule,
    generatedAt,
    validation: { structure: 'passed', sourceSnapshot: 'passed' },
    timestampNote: 'Package creation timestamp only; not a cryptographic proof of source authenticity.'
  };
}

/** Reject altered, incomplete, or source-bearing provenance metadata. */
export function validateSafeDiffProvenanceManifest(finding, proposal, manifest, expectedRepository) {
  const reject = reason => ({ valid: false, reason });
  if (!finding || !proposal || !manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return reject('بيانات حزمة الإثبات غير مكتملة.');
  }
  const expectedKeys = [
    'schemaVersion','validatorVersion','repository','commitSha','path','line','rule',
    'generatedAt','validation','timestampNote'
  ].sort();
  if (Object.keys(manifest).sort().join('|') !== expectedKeys.join('|')) {
    return reject('تحتوي حزمة الإثبات حقولًا غير معتمدة أو حقولًا ناقصة.');
  }
  if (manifest.schemaVersion !== 1 || manifest.validatorVersion !== 'safe-diff-validator-v1' ||
      (expectedRepository !== undefined && manifest.repository !== expectedRepository) ||
      typeof manifest.repository !== 'string' ||
      !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(manifest.repository) ||
      manifest.commitSha !== proposal.sourceSha || manifest.path !== proposal.path ||
      manifest.line !== proposal.line || manifest.rule !== finding.rule ||
      typeof manifest.generatedAt !== 'string' || !Number.isFinite(Date.parse(manifest.generatedAt)) ||
      new Date(manifest.generatedAt).toISOString() !== manifest.generatedAt ||
      !manifest.validation || Object.keys(manifest.validation).sort().join('|') !== 'sourceSnapshot|structure' ||
      manifest.validation.structure !== 'passed' || manifest.validation.sourceSnapshot !== 'passed' ||
      manifest.timestampNote !== 'Package creation timestamp only; not a cryptographic proof of source authenticity.') {
    return reject('بيانات حزمة الإثبات لا تطابق المقترح أو نتيجة التحقق.');
  }
  const structural = validateSafeDiffProposal(finding, proposal);
  if (!structural.valid) return structural;
  return { valid: true, reason: '' };
}
