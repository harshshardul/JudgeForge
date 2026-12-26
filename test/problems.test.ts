import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { examEligible, loadProblems, publicResults } from '../src/problems';

const sample = { input: '1', output: '2' };
const base = {
  id: 'teacher', title: 'Task', statement: 'Double the number',
  inputFormat: 'Integer', outputFormat: 'Integer', samples: [sample],
};
const hidden = { input: 'private-input', output: 'private-answer' };

function fixture(t: import('node:test').TestContext) {
  const dir = join(process.cwd(), 'test', 'pack-' + crypto.randomUUID());
  mkdirSync(dir);
  t.after(() => rmSync(dir, { recursive: true }));
  const pack = join(dir, 'pack.json');
  const overlay = join(dir, 'overlay.json');
  return (value: unknown, extra?: unknown) => {
    writeFileSync(pack, typeof value === 'string' ? value : JSON.stringify(value));
    if (extra) writeFileSync(overlay, JSON.stringify(extra));
    return loadProblems(pack, extra ? overlay : '');
  };
}

test('twelve unique starters with six hidden cases each', () => {
  const starters = loadProblems().problems.filter(p => p.source === 'builtin');
  assert.equal(starters.length, 12);
  assert.equal(new Set(starters.map(p => p.id)).size, 12);
  for (const p of starters) {
    assert.equal(p.tests.filter(t => t.isHidden).length, 6);
    assert.ok(examEligible(p));
  }
});

test('bad JSON and malformed entries preserve starters and identify the field', t => {
  const load = fixture(t);
  const original = loadProblems().problems;
  const valid = { ...base, hiddenTests: [hidden] };
  for (const [value, error] of [
    ['{', /invalid JSON/],
    [[{ ...valid, id: 'array-sum' }], /array-sum: duplicate id/],
    [[base], /teacher: hiddenTests/],
    [[{ ...valid, timeLimitMs: 0 }], /teacher.*timeLimitMs/],
    [[{ ...valid, hiddenTests: [{ input: 3 }] }], /teacher.*input/],
  ] as const) {
    const bank = load(value);
    assert.match(bank.errors.join(), error);
    assert.deepEqual(bank.problems, original);
  }
  assert.match(load(valid, { teacher: { memoryLimitMb: -1 } }).errors.join(), /teacher.*memoryLimitMb/);
  const duplicate = load([valid, valid]);
  assert.match(duplicate.errors.join(), /teacher: duplicate id/);
  assert.equal(duplicate.skipped, 2);
  assert.deepEqual(duplicate.problems, original);
});

test('external array and wrapped pack with overlay, exam eligibility and reset', t => {
  const load = fixture(t);
  const original = loadProblems().problems;
  const practice = { ...base, id: 'practice', sampleOnly: true };
  const inline = load([{ ...base, hiddenTests: [hidden] }, practice]);
  assert.equal(inline.loaded, 2);
  const bank = load({ problems: [base, practice] }, { teacher: { hiddenTests: [hidden], timeLimitMs: 500 } });
  assert.deepEqual(bank.errors, []);
  const custom = bank.problems.filter(p => p.source === 'custom');
  assert.deepEqual(custom.filter(examEligible).map(p => p.id), ['teacher']);
  assert.equal(custom[0].timeLimitMs, 500);
  assert.equal(custom[0].tests[1].expectedOutput, hidden.output);
  assert.deepEqual(loadProblems().problems, original);
});

test('sample-only entries are promoted only by overlay hidden tests', t => {
  const load = fixture(t);
  const practice = { ...base, sampleOnly: true };
  const promoted = load(practice, { teacher: { hiddenTests: [hidden] } });
  assert.deepEqual(promoted.errors, []);
  const graded = promoted.problems.find(p => p.id === 'teacher')!;
  assert.equal(graded.sampleOnly, false);
  assert.equal(examEligible(graded), true);

  const conflict = load({ ...practice, hiddenTests: [hidden] });
  assert.match(conflict.errors.join(), /teacher: sampleOnly conflicts with hiddenTests/);
  assert.equal(conflict.loaded, 0);

  const unchanged = load(practice, {});
  assert.deepEqual(unchanged.errors, []);
  const sampleOnly = unchanged.problems.find(p => p.id === 'teacher')!;
  assert.equal(sampleOnly.sampleOnly, true);
  assert.equal(examEligible(sampleOnly), false);
});

test('webview results strip hidden inputs, outputs and diagnostics', () => {
  const visible = { actualOutput: 'public' };
  const result = publicResults({ results: [visible, {
    isHidden: true, index: 1, verdict: 'WA', input: hidden.input,
    expectedOutput: hidden.output, actualOutput: 'private-stdout', stderr: 'private-log',
  }] });
  assert.doesNotMatch(JSON.stringify(result), /private/);
  assert.deepEqual(result.results[0], visible);
});
