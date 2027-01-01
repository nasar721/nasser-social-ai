import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSource, buildRecommendations, redactSnippet, summarizeScan } from '../src/lib/ai-engineer-analysis.js';

test('detects supported indicators with accurate line numbers', () => {
  const findings = analyzeSource('src/example.ts', [
    'const value = eval(input);',
    'element.innerHTML = content;',
    'console.debug("trace");',
    '// TODO: review this',
    'const safe = 1;'
  ].join(String.fromCharCode(10)));
  assert.deepEqual(findings.map(item => item.rule), [
    'dynamic-code', 'html-injection', 'debug-log', 'todo-marker'
  ]);
  assert.deepEqual(findings.map(item => item.line), [1, 2, 3, 4]);
});

test('returns no findings for source without supported indicators', () => {
  assert.deepEqual(analyzeSource('src/clean.ts', 'const total = 4;\nexport default total;'), []);
});

test('groups recommendation counts and orders priorities high to low', () => {
  const findings = [
    ...analyzeSource('a.ts', 'console.log("a");\neval(input);\neval(other);'),
    ...analyzeSource('b.ts', '/* TODO later */\nnode.innerHTML = value;')
  ];
  const recommendations = buildRecommendations(findings);
  assert.deepEqual(recommendations.map(item => [item.id, item.priority, item.count]), [
    ['dynamic-code', 'عالية', 2],
    ['html-injection', 'عالية', 1],
    ['debug-log', 'متوسطة', 1],
    ['todo-marker', 'منخفضة', 1]
  ]);
  assert.deepEqual(buildRecommendations([]), []);
});

test('redacts supported key-value credentials and common token prefixes', () => {
  const value = redactSnippet('api_key="abcd1234secret" ghp_1234567890abcdefghijkl');
  assert.equal(value.includes('abcd1234secret'), false);
  assert.equal(value.includes('ghp_1234567890abcdefghijkl'), false);
  assert.match(value, /\[مخفي\]/);
  assert.match(value, /محتوى حساس مخفي/);
});

test('bounds displayed snippets to 180 characters', () => {
  assert.equal(redactSnippet('x'.repeat(250)).length, 180);
});


test('reports complete scans distinctly from partial scans', () => {
  assert.equal(
    summarizeScan({ completed: 4, failed: 0, omitted: 0, truncated: false, findings: 2 }),
    'فُحص 4 ملفًا من مجلد src/؛ 2 مؤشرًا للمراجعة.'
  );
  const partial = summarizeScan({ completed: 3, failed: 2, omitted: 4, truncated: true, findings: 1 });
  assert.match(partial, /تعذّر جلب أو قراءة 2 ملفًا؛ النتائج جزئية/);
  assert.match(partial, /لم يُفحص 4 ملفًا بسبب حدود الحجم أو العدد/);
  assert.match(partial, /شجرة ملفات مقتطعة/);
});

test('does not imply a clean result when every source fetch failed', () => {
  const summary = summarizeScan({ completed: 0, failed: 5, omitted: 0, truncated: false, findings: 0 });
  assert.match(summary, /لم تكتمل قراءة أي ملف/);
  assert.match(summary, /لا تعتبر غياب المؤشرات نتيجة نظيفة/);
});


test('stores only stable finding identities and scan metadata', async () => {
  const { buildScanRecord } = await import('../src/lib/ai-engineer-analysis.js');
  const record = buildScanRecord({
    repository: 'owner/repo', branch: 'main', scannedAt: '2027-01-02T00:00:00.000Z',
    completed: 2, failed: 0, omitted: 0, truncated: false,
    findings: [
      { path: 'src/a.ts', rule: 'debug-log' },
      { path: 'src/a.ts', rule: 'debug-log' },
      { path: 'src/b.ts', rule: 'todo-marker' }
    ]
  });
  assert.equal(record.findings, 3);
  assert.equal(record.findingKeys.length, 2);
  assert.equal(JSON.stringify(record).includes('snippet'), false);
  assert.equal(record.complete, true);
});

test('compares complete scans and detects added, persistent, and removed indicators', async () => {
  const { buildScanRecord, compareScanRecords } = await import('../src/lib/ai-engineer-analysis.js');
  const previous = buildScanRecord({
    repository: 'owner/repo', branch: 'main', scannedAt: '2027-01-01T00:00:00.000Z',
    completed: 2, failed: 0, omitted: 0, truncated: false,
    findings: [{ path: 'src/a.ts', rule: 'debug-log' }, { path: 'src/b.ts', rule: 'todo-marker' }]
  });
  const current = buildScanRecord({
    repository: 'owner/repo', branch: 'main', scannedAt: '2027-01-02T00:00:00.000Z',
    completed: 2, failed: 0, omitted: 0, truncated: false,
    findings: [{ path: 'src/a.ts', rule: 'debug-log' }, { path: 'src/c.ts', rule: 'dynamic-code' }]
  });
  assert.deepEqual(compareScanRecords(current, previous), {
    comparable: true, reason: '', added: 1, persistent: 1, removed: 1
  });
});

test('withholds comparison when either scan is partial or repository/branch differs', async () => {
  const { buildScanRecord, compareScanRecords } = await import('../src/lib/ai-engineer-analysis.js');
  const complete = buildScanRecord({
    repository: 'owner/repo', branch: 'main', scannedAt: '2027-01-01T00:00:00.000Z',
    completed: 2, failed: 0, omitted: 0, truncated: false, findings: []
  });
  const partial = buildScanRecord({
    repository: 'owner/repo', branch: 'main', scannedAt: '2027-01-02T00:00:00.000Z',
    completed: 1, failed: 1, omitted: 0, truncated: false, findings: []
  });
  assert.equal(compareScanRecords(partial, complete).comparable, false);
  assert.match(compareScanRecords(partial, complete).reason, /جزئي/);
  const otherBranch = { ...complete, branch: 'develop' };
  assert.equal(compareScanRecords(otherBranch, complete).comparable, false);
});


test('builds Markdown and JSON evidence reports without source snippets or secret-like fields', async () => {
  const { buildEvidenceReport, buildScanRecord, analyzeSource, buildRecommendations } = await import('../src/lib/ai-engineer-analysis.js');
  const findings = analyzeSource('src/example.ts', "console.log('review me');");
  const record = buildScanRecord({
    repository: 'owner/repo', branch: 'main', scannedAt: '2027-01-02T00:00:00.000Z',
    completed: 1, failed: 0, omitted: 0, truncated: false,
    findings: findings.map(item => ({ path: item.path, rule: item.rule }))
  });
  const report = buildEvidenceReport({
    record, findings, recommendations: buildRecommendations(findings),
    comparison: { comparable: true, reason: '', added: 1, persistent: 0, removed: 0 },
    summary: 'One file scanned.'
  });
  const data = JSON.parse(report.json);
  assert.match(report.markdown, /NASSER AI/);
  assert.equal(data.findings.length, 1);
  assert.equal('snippet' in data.findings[0], false);
  assert.equal(report.json.includes('review me'), false);
  assert.equal(data.comparison.added, 1);
  assert.match(report.markdown, /does not mean confirmed fixed/);
});

test('evidence report handles partial scans without claiming a clean result', async () => {
  const { buildEvidenceReport, buildScanRecord } = await import('../src/lib/ai-engineer-analysis.js');
  const record = buildScanRecord({
    repository: 'owner/repo', branch: 'main', scannedAt: '2027-01-02T00:00:00.000Z',
    completed: 0, failed: 1, omitted: 2, truncated: true, findings: []
  });
  const report = JSON.parse(buildEvidenceReport({
    record, findings: [], recommendations: [], summary: 'Partial scan; not a clean result.',
    comparison: { comparable: false, reason: 'Partial scan.', added: 0, persistent: 0, removed: 0 }
  }).json);
  assert.equal(report.scan.complete, false);
  assert.equal(report.scan.failedFiles, 1);
  assert.equal(report.comparison.comparable, false);
});


test('creates human-reviewed fix plans for supported indicators without copying source snippets', async () => {
  const { analyzeSource, buildFixPlans } = await import('../src/lib/ai-engineer-analysis.js');
  const findings = analyzeSource('src/example.ts', [
    'const result = eval(input);',
    'node.innerHTML = value;',
    'console.debug("trace");',
    '// TODO: finish this'
  ].join(String.fromCharCode(10)));
  const plans = buildFixPlans(findings);
  assert.equal(plans.length, 4);
  assert.equal(plans[0].rule, 'dynamic-code');
  assert.equal(plans[0].requiresHumanReview, true);
  assert.equal(plans[0].canAutoApply, false);
  assert.match(plans[0].after, /تحليل البيانات/);
  assert.match(plans[1].after, /textContent/);
  assert.match(plans[2].after, /logger/);
  assert.match(plans[3].after, /معيار قبول/);
  assert.equal(JSON.stringify(plans).includes('secret'), false);
  assert.equal(JSON.stringify(plans).includes('snippet'), false);
});

test('returns no fix plan for unsupported finding rules', async () => {
  const { buildFixPlans } = await import('../src/lib/ai-engineer-analysis.js');
  assert.deepEqual(buildFixPlans([{
    path: 'src/a.ts', line: 1, rule: 'unknown-rule', severity: 'معلومة',
    snippet: 'private data', explanation: 'unknown'
  }]), []);
});

test('creates review identities scoped to repository branch commit and finding', async () => {
  const { buildFixReviewId } = await import('../src/lib/ai-engineer-analysis.js');
  const plan = { path: 'src/a.ts', line: 12, rule: 'debug-log' };
  const id = buildFixReviewId({ repository: 'owner/repo', branch: 'main', commitSha: 'abc123', plan });
  assert.equal(id, 'owner/repo|main|abc123|src/a.ts|12|debug-log');
  assert.notEqual(buildFixReviewId({ repository: 'owner/repo', branch: 'main', commitSha: 'def456', plan }), id);
  assert.notEqual(buildFixReviewId({ repository: 'owner/repo', branch: 'develop', commitSha: 'abc123', plan }), id);
});

test('summarizes only review marks that match current proposal identities', async () => {
  const { buildFixReviewSummary } = await import('../src/lib/ai-engineer-analysis.js');
  assert.deepEqual(buildFixReviewSummary(['a', 'b', 'c'], ['a', 'old', 'a']), {
    total: 3, reviewed: 1, pending: 2
  });
  assert.deepEqual(buildFixReviewSummary([], ['stale']), { total: 0, reviewed: 0, pending: 0 });
});


test('builds a review-only deletion diff for a simple standalone debug log', async () => {
  const { buildSafeDiffProposal } = await import('../src/lib/ai-engineer-analysis.js');
  const proposal = buildSafeDiffProposal({
    path: 'src/example.ts', line: 8, rule: 'debug-log', severity: 'معلومة',
    snippet: 'console.debug("trace");', sourceLine: '  console.debug("trace");', sourceSha: 'a'.repeat(40), explanation: 'debug log'
  });
  assert.ok(proposal);
  assert.match(proposal.diff, /diff --git a\/src\/example\.ts b\/src\/example\.ts/);
  assert.match(proposal.diff, /@@ -8,1 \+7,0 @@/);
  assert.match(proposal.diff, /-  console\.debug/);
  assert.equal(proposal.sourceSha, 'a'.repeat(40));
  assert.equal(proposal.requiresHumanReview, true);
  assert.equal(proposal.canAutoApply, false);
});

test('rejects unsafe, complex, redacted, or unsupported diff candidates', async () => {
  const { buildSafeDiffProposal } = await import('../src/lib/ai-engineer-analysis.js');
  const base = { path: 'src/example.ts', line: 4, rule: 'debug-log', severity: 'معلومة', explanation: 'log' };
  for (const snippet of [
    'console.log(increment());',
    'console.log(secret);',
    'console.log("x", value);',
    'console.log([محتوى حساس مخفي]);',
    'console.log("' + 'x'.repeat(190) + '");'
  ]) assert.equal(buildSafeDiffProposal({ ...base, snippet }), null);
  assert.equal(buildSafeDiffProposal({ ...base, path: 'outside/example.ts', snippet: 'console.log("x");' }), null);
  assert.equal(buildSafeDiffProposal({ ...base, path: 'src/../secrets.txt', snippet: 'console.log("x");' }), null);
  assert.equal(buildSafeDiffProposal({ ...base, rule: 'dynamic-code', snippet: 'console.log("x");' }), null);
});


test('diff proposals require exact unredacted source line and a full commit SHA', async () => {
  const { buildSafeDiffProposal } = await import('../src/lib/ai-engineer-analysis.js');
  const base = {
    path: 'src/example.ts', line: 3, rule: 'debug-log', severity: 'معلومة',
    snippet: 'console.log("trace");', sourceLine: 'console.log("trace");',
    sourceSha: 'b'.repeat(40), explanation: 'log'
  };
  assert.ok(buildSafeDiffProposal(base));
  assert.equal(buildSafeDiffProposal({ ...base, sourceSha: 'main' }), null);
  assert.equal(buildSafeDiffProposal({ ...base, sourceLine: "console.log('password=sensitive-value');", snippet: "console.log('password=[مخفي]');" }), null);
  assert.equal(buildSafeDiffProposal({ ...base, snippet: 'console.log("different");' }), null);

});


test('validates only the exact single-line review diff structure', async () => {
  const { buildSafeDiffProposal, validateSafeDiffProposal } = await import('../src/lib/ai-engineer-analysis.js');
  const finding = {
    path: 'src/example.ts', line: 3, rule: 'debug-log', severity: 'معلومة',
    snippet: 'console.log("trace");', sourceLine: '  console.log("trace");',
    sourceSha: 'c'.repeat(40), explanation: 'log'
  };
  const proposal = buildSafeDiffProposal(finding);
  assert.ok(proposal);
  assert.deepEqual(validateSafeDiffProposal(finding, proposal), { valid: true, reason: '' });
  assert.equal(validateSafeDiffProposal({ ...finding, path: 'src/../secrets.ts' }, proposal).valid, false);
  assert.equal(validateSafeDiffProposal({ ...finding, path: '/src/example.ts' }, proposal).valid, false);
  assert.equal(validateSafeDiffProposal({ ...finding, line: 4 }, proposal).valid, false);
  assert.equal(validateSafeDiffProposal({ ...finding, sourceSha: 'main' }, proposal).valid, false);
  assert.equal(validateSafeDiffProposal(finding, { ...proposal, sourceSha: 'd'.repeat(40) }).valid, false);
  assert.equal(validateSafeDiffProposal(finding, { ...proposal, diff: proposal.diff.replace('@@ -3,1 +2,0 @@', '@@ -4,1 +3,0 @@') }).valid, false);
  assert.equal(validateSafeDiffProposal(finding, { ...proposal, diff: proposal.diff.replace('-  console.log', '+  console.log') }).valid, false);
  assert.equal(validateSafeDiffProposal(finding, { ...proposal, diff: proposal.diff.replace('--- a/', 'index 123..456 100644\n--- a/') }).valid, false);
  assert.equal(validateSafeDiffProposal(finding, { ...proposal, diff: proposal.diff.slice(0, -1) + '\n@@ -9,1 +8,0 @@\n-evil();\n' }).valid, false);
  assert.equal(validateSafeDiffProposal({ ...finding, sourceLine: 'console.log("changed");' }, proposal).valid, false);
});


test('revalidates the exact inspected source line from the immutable commit snapshot', async () => {
  const { buildSafeDiffProposal, validateSafeDiffSourceSnapshot } = await import('../src/lib/ai-engineer-analysis.js');
  const finding = {
    path: 'src/example.ts', line: 3, rule: 'debug-log', severity: 'معلومة',
    snippet: 'console.log("trace");', sourceLine: '  console.log("trace");',
    sourceSha: 'e'.repeat(40), explanation: 'log'
  };
  const proposal = buildSafeDiffProposal(finding);
  assert.ok(proposal);
  assert.deepEqual(
    validateSafeDiffSourceSnapshot(finding, proposal, 'const a = 1;\nconst b = 2;\n  console.log("trace");\n'),
    { valid: true, reason: '' }
  );
  assert.equal(validateSafeDiffSourceSnapshot(finding, proposal, 'const a = 1;\nconst b = 2;\n  console.log("changed");\n').valid, false);
  assert.equal(validateSafeDiffSourceSnapshot(finding, proposal, 'const a = 1;\n').valid, false);
  assert.equal(validateSafeDiffSourceSnapshot(finding, proposal, 'x'.repeat(120001)).valid, false);
  assert.equal(validateSafeDiffSourceSnapshot({ ...finding, line: 4 }, proposal, 'const a = 1;\nconst b = 2;\n  console.log("trace");\n').valid, false);
  assert.equal(validateSafeDiffSourceSnapshot(finding, { ...proposal, diff: proposal.diff + '+unexpected\n' }, 'const a = 1;\nconst b = 2;\n  console.log("trace");\n').valid, false);
});


test('creates a source-free provenance manifest for a validated diff', async () => {
  const { buildSafeDiffProposal, buildSafeDiffProvenanceManifest, validateSafeDiffProvenanceManifest } = await import('../src/lib/ai-engineer-analysis.js');
  const finding = {
    path: 'src/example.ts', line: 5, rule: 'debug-log', severity: 'معلومة',
    snippet: 'console.log("trace");', sourceLine: 'console.log("trace");',
    sourceSha: 'f'.repeat(40), explanation: 'debug log'
  };
  const proposal = buildSafeDiffProposal(finding);
  const manifest = buildSafeDiffProvenanceManifest({
    repository: 'nasar721/nasser-social-ai', finding, proposal,
    generatedAt: '2027-01-02T12:00:00.000Z'
  });
  assert.ok(manifest);
  assert.deepEqual(validateSafeDiffProvenanceManifest(finding, proposal, manifest), { valid: true, reason: '' });
  assert.equal(JSON.stringify(manifest).includes('sourceLine'), false);
  assert.equal(JSON.stringify(manifest).includes('console.log'), false);
  assert.equal(manifest.timestampNote.includes('not a cryptographic proof'), true);
});

test('rejects provenance manifests with mismatched metadata or injected source fields', async () => {
  const { buildSafeDiffProposal, buildSafeDiffProvenanceManifest, validateSafeDiffProvenanceManifest } = await import('../src/lib/ai-engineer-analysis.js');
  const finding = {
    path: 'src/example.ts', line: 2, rule: 'debug-log', severity: 'معلومة',
    snippet: 'console.debug("x");', sourceLine: 'console.debug("x");',
    sourceSha: '1'.repeat(40), explanation: 'debug log'
  };
  const proposal = buildSafeDiffProposal(finding);
  const manifest = buildSafeDiffProvenanceManifest({ repository: 'owner/repo', finding, proposal });
  assert.ok(manifest);
  assert.equal(validateSafeDiffProvenanceManifest(finding, proposal, { ...manifest, line: 3 }).valid, false);
  assert.equal(validateSafeDiffProvenanceManifest(finding, proposal, { ...manifest, repository: 'owner/other' }, 'owner/repo').valid, false);
  assert.equal(validateSafeDiffProvenanceManifest(finding, proposal, { ...manifest, sourceLine: finding.sourceLine }).valid, false);
  assert.equal(buildSafeDiffProvenanceManifest({ repository: '../repo', finding, proposal }), null);
  assert.equal(buildSafeDiffProvenanceManifest({ repository: 'owner/repo', finding, proposal, generatedAt: 'invalid' }), null);
});
