import assert from 'node:assert/strict';
import { test } from 'node:test';
import { outputDiff } from '../src/diff';
import { panelProblems } from '../src/problems';
import { attemptsKey, clearHistory, history, recordAttempt, report } from '../src/report';

function workspace() {
  const values = new Map<string, unknown>();
  return {
    values,
    get: <T>(key: string) => values.get(key) as T | undefined,
    update: async (key: string, value: unknown) => {
      if (value === undefined) values.delete(key);
      else values.set(key, value);
    },
  };
}

const problem = panelProblems[0];
const accepted = { verdict: 'AC', score: 100, passedCount: 7, totalCount: 7 };
const failed = { verdict: 'WA', score: 20, passedCount: 1, totalCount: 7 };

test('record submissions only, retaining metadata after a pack is unloaded', async () => {
  const state = workspace();
  const custom = { ...problem, id: 'removed-pack', title: 'Former task' };
  for (const action of ['samples', 'custom', 'draft']) {
    await recordAttempt(state, action, custom, 'practice', 'python', failed);
  }
  assert.deepEqual(history(state), []);
  await recordAttempt(state, 'submit', custom, 'practice', 'python', accepted, 42);
  await recordAttempt(state, 'finish', problem, 'exam', 'java', { ...failed, verdict: 'Wrong Answer' });
  const data = report(history(state));
  assert.equal(data.graded.practice.accepted, 1);
  assert.equal(data.graded.exam.count, 1);
  assert.equal(data.recent[0].timeSpentSeconds, 0);
  assert.equal(data.recent[1].timeSpentSeconds, 42);
  assert.equal(data.recent[1].problemId, 'removed-pack');
  assert.equal(data.recent[1].title, 'Former task');
  assert.equal(new Date(data.recent[1].timestamp).toISOString(), data.recent[1].timestamp);
  assert.equal(history(workspace()).length, 0);
});

test('sample-only and graded scores stay separate even after overlay promotion', async () => {
  const state = workspace();
  const practice = { ...problem, tests: problem.samples, sampleOnly: true };
  await recordAttempt(state, 'submit', practice, 'practice', 'python', accepted);
  await recordAttempt(state, 'submit', problem, 'practice', 'python', failed);
  await recordAttempt(state, 'submit', { ...problem, id: 'other', topic: 'Strong' },
    'exam', 'cpp', { ...accepted, verdict: 'Passed' });
  const data = report(history(state));
  assert.equal(data.graded.overall.averageScore, 60);
  assert.equal(data.sampleOnly.overall.averageScore, 100);
  assert.equal(data.graded.questions[0].bestScore, 20);
  assert.equal(data.sampleOnly.questions[0].bestScore, 100);
  assert.deepEqual(data.graded.topics.map(t => t.accuracy), [0, 1]);
  assert.equal(data.graded.topics[0].topic, problem.topic);
});

test('concurrent submissions retain the latest 200 and clear only history', async () => {
  const state = workspace();
  await state.update('judgeforge.solved', { a: true });
  await state.update('judgeforge.draft.a:python', 'code');
  await Promise.all(Array.from({ length: 203 }, (_, i) =>
    recordAttempt(state, 'submit', problem, 'practice', 'python', accepted, i)));
  const data = report(history(state));
  assert.equal(data.recent.length, 200);
  assert.equal(data.recent[0].timeSpentSeconds, 202);
  assert.equal(data.recent.at(-1)?.timeSpentSeconds, 3);
  assert.equal(data.graded.questions[0].attempts, 200);
  await clearHistory(state);
  assert.equal(state.values.has(attemptsKey), false);
  assert.deepEqual(state.values.get('judgeforge.solved'), { a: true });
  assert.equal(state.values.get('judgeforge.draft.a:python'), 'code');
});

test('hidden comparisons and raw judge fields never enter history or diffs', async () => {
  const state = workspace();
  const hidden = { isHidden: true, verdict: 'WA', input: 'secret-in',
    expectedOutput: 'secret-expected', actualOutput: 'secret-stdout', diff: 'secret-diff' };
  assert.deepEqual(outputDiff(hidden), []);
  const result = { ...failed, results: [hidden], stdout: 'secret-stdout' };
  await recordAttempt(state, 'submit', problem, 'practice', 'python', result);
  const saved = history(state);
  assert.doesNotMatch(JSON.stringify(state.values.get(attemptsKey)), /secret/);
  await state.update(attemptsKey, [{ ...saved[0], ...hidden }]);
  assert.doesNotMatch(JSON.stringify(report(history(state))), /secret/);
});

test('diff marks whitespace and missing or extra blank lines, respecting CRLF', () => {
  const compare = (expectedOutput: string, actualOutput: string) =>
    outputDiff({ verdict: 'Wrong Answer', expectedOutput, actualOutput })
      .map(line => line.side + ' ' + line.text);
  assert.deepEqual(compare('same\r\nfoo  \n\nend\n', 'same\nbar\t\nend'),
    ['- foo··', '+ bar→', '- [blank line]']);
  assert.deepEqual(compare('one\ntwo', 'one\n\ntwo'), ['+ [blank line]']);
  assert.deepEqual(compare('a\nb', 'a'), ['- b']);
  assert.deepEqual(outputDiff({ verdict: 'AC', expectedOutput: 'a', actualOutput: 'a ' }), []);
});

test('diff caps long comparisons and keeps markup as literal text for textContent', () => {
  const lines = outputDiff({ verdict: 'WA', expectedOutput: '<script>&"\n' + 'a\n'.repeat(10000),
    actualOutput: '<img src=x>\n' + 'b\n'.repeat(10000) });
  assert.equal(lines.length, 40);
  assert.equal(lines[0].text, '<script>&"');
  assert.equal(lines[1].text, '<img src=x>');
  assert.ok(outputDiff({ verdict: 'WA', actualOutput: 'x'.repeat(100000), expectedOutput: '' })[0].text.length <= 501);
});
