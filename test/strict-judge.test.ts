import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { judgeCustom, judgePractice, outputsMatch } from '../src/judge';
import { mergeOverlay, panelProblems } from '../src/problems';

const sample = { input: '', expectedOutput: 'ok' };

test('strict output comparison preserves case, spacing and line boundaries', () => {
  assert.ok(outputsMatch('a  \r\nb\t\n\n', 'a\nb'));
  for (const actual of ['A\nb', 'a  b', 'a', 'a\nb\nc', ' a\nb', 'a\rb']) {
    assert.equal(outputsMatch(actual, 'a\nb'), false);
  }
  assert.equal(outputsMatch('a  b', 'a b'), false);
});

test('Python isolates imports and cleans each test directory', async () => {
  const code = `import os, importlib.util
assert not os.path.exists('helper.py')
open('helper.py', 'w').write('value = 1')
assert importlib.util.find_spec('helper') is None
print(os.getcwd())`;
  const result = await judgePractice('python', code, [sample, sample]);
  const paths = result.results.map(test => 'actualOutput' in test && typeof test.actualOutput === 'string'
    ? test.actualOutput.trim() : undefined);
  assert.equal(paths.length, 2);
  assert.notEqual(paths[0], paths[1]);
  for (const path of paths) assert.ok(path && !existsSync(path));
});

test('Python verdicts and elapsed time', async () => {
  for (const [code, verdict] of [
    ['print("ok")', 'AC'], ['print("OK")', 'WA'], ['raise ValueError()', 'RE'], ['if:', 'CE'],
  ]) {
    const result = await judgePractice('python', code, [sample]);
    assert.equal(result.verdict, verdict);
    if (verdict !== 'CE') assert.ok(result.results[0].elapsedMs >= 0);
  }
});

test('runaway stdout and stderr stop at the per-stream cap', { timeout: 10000 }, async () => {
  const hidden = await judgePractice('python', 'print("x" * 2000)', [{ ...sample, isHidden: true }],
    { outputLimitBytes: 1024 });
  assert.equal(hidden.verdict, 'OLE');
  assert.equal(hidden.results[0].verdict, 'OLE');
  for (const stream of ['stdout', 'stderr']) {
    const result = await judgeCustom('python', `import sys
while True: sys.${stream}.write("x" * 8192)`, '', { outputLimitBytes: 1024 });
    assert.equal(result.verdict, 'OLE');
    assert.ok(Buffer.byteLength(result[stream as 'stdout' | 'stderr']) <= 1024);
  }
});

test('timeout stops the process', { timeout: 6000 }, async () => {
  const result = await judgePractice('python', 'while True: pass', [sample], { timeLimitMs: 200 });
  assert.equal(result.verdict, 'TLE');
});

test('overlay rejects invalid limits and preserves a valid Java heap limit', () => {
  const base = panelProblems[0];
  for (const field of ['outputLimitBytes', 'timeLimitMs', 'memoryLimitMb']) {
    for (const value of [-1, 0, 1.5, Infinity, NaN, '5000', null]) {
      assert.throws(() => mergeOverlay(base, { [field]: value }), new RegExp(field));
    }
  }
  assert.equal(mergeOverlay(base, { memoryLimitMb: 512 }).memoryLimitMb, 512);
});

test('sample and hidden runs honor the 4 MiB overlay and default 64 KiB cap', async () => {
  const problem = mergeOverlay(panelProblems[0], { outputLimitBytes: 4194304 });
  assert.equal(problem?.outputLimitBytes, 4194304);
  const code = 'print("x" * 4194304, end="")';
  const large = { input: '', expectedOutput: 'x'.repeat(4194304) };
  const options = { outputLimitBytes: problem.outputLimitBytes };
  assert.equal((await judgePractice('python', code, [large], options)).verdict, 'AC');
  const hidden = await judgePractice('python', code, [{ ...large, isHidden: true }], options);
  assert.equal(hidden.verdict, 'AC');
  assert.equal('actualOutput' in hidden.results[0], false);
  const overflow = await judgePractice('python', 'print("x" * 65536)', [sample]);
  assert.equal(overflow.verdict, 'OLE');
});

test('the 5000 ms overlay permits a Python run beyond the default timeout', async () => {
  const problem = mergeOverlay(panelProblems[0], { timeLimitMs: 5000 });
  assert.equal(problem?.timeLimitMs, 5000);
  const result = await judgePractice('python', 'import time; time.sleep(2.2); print("ok")',
    [sample], { timeLimitMs: problem.timeLimitMs });
  assert.equal(result.verdict, 'AC');
});

test('overlay validates entries and practice payload masks hidden data', async () => {
  const problem = mergeOverlay(panelProblems[0], {
    timeLimitMs: 1500,
    hiddenTests: [{ input: 'secret', output: 'private' }, { input: 1, output: 'bad' }, null],
  });
  assert.equal(problem.sampleOnly, false);
  assert.equal(problem.timeLimitMs, 1500);
  const hidden = problem.tests.filter(test => test.isHidden);
  assert.equal(hidden.length, 1);
  const result = await judgePractice('python', 'import sys; print(input(), "actual"); print("stderr", file=sys.stderr)', hidden);
  assert.equal(result.verdict, 'WA');
  assert.deepEqual(Object.keys(result.results[0]).sort(), ['elapsedMs', 'index', 'isHidden', 'verdict']);
  assert.doesNotMatch(JSON.stringify(result), /secret|private|actual|stderr/);
});
