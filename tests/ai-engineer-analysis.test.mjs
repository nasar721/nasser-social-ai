import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSource, buildRecommendations, redactSnippet } from '../src/lib/ai-engineer-analysis.js';

test('detects each supported source indicator with accurate line numbers', () => {
  const findings = analyzeSource('src/example.ts', [
    'const value = eval(input);',
    'element.innerHTML = content;',
    'console.debug("trace");',
    '// TODO: review this',
    'const safe = 1;'
  ].join('\\n'));
  assert.deepEqual(findings.map(item => item.rule), [
    'dynamic-code', 'html-injection', 'debug-log', 'todo-marker'
  ]);
  assert.deepEqual(findings.map(item => item.line), [1, 2, 3, 4]);
});

test('returns no findings for source without supported indicators', () => {
  assert.deepEqual(analyzeSource('src/clean.ts', 'const total = 4;\\nexport default total;'), []);
});

test('groups recommendation counts and orders priorities high to low', () => {
  const findings = [
    ...analyzeSource('a.ts', 'console.log("a");\\neval(input);\\neval(other);'),
    ...analyzeSource('b.ts', '/* TODO later */\\nnode.innerHTML = value;')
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
  assert.match(value, /\\[مخفي\\]/);
  assert.match(value, /محتوى حساس مخفي/);
});

test('bounds displayed snippets to 180 characters', () => {
  assert.equal(redactSnippet('x'.repeat(250)).length, 180);
});
