import { test } from 'node:test';
import assert from 'node:assert/strict';
import type * as vscode from 'vscode';
import { Exam } from '../src/exam';
import type { judgeSubmission } from '../src/judge';

const exit = 'workbench.action.exitZenMode';
const entry = [exit, 'workbench.action.toggleZenMode'];

function host() {
  let time = 100000;
  let focused = true;
  let listener: ((state: { focused: boolean }) => void) | undefined;
  let zen = false;
  const warnings: string[] = [];
  const settings = new Map<string, unknown>([['editor.quickSuggestions', { other: 'on' }]]);
  const storage = new Map<string, unknown>();
  const calls: string[] = [];
  const commands: string[] = [];
  const api = {
    ConfigurationTarget: { Workspace: 2 },
    workspace: {
      workspaceFolders: [{}],
      getConfiguration: () => ({
        get: () => 15,
        inspect: (name: string) => ({ workspaceValue: settings.get(name) }),
        update: async (name: string, value: unknown, target: number) => {
          assert.equal(target, 2);
          if (value === undefined) settings.delete(name);
          else settings.set(name, value);
        },
      }),
    },
    commands: { executeCommand: async (name: string) => {
      commands.push(name);
      if (name === 'workbench.action.exitZenMode') zen = false;
      else {
        assert.equal(name, 'workbench.action.toggleZenMode');
        zen = !zen;
      }
    } },
    window: {
      get state() { return { focused }; },
      onDidChangeWindowState: (callback: typeof listener) => {
        listener = callback;
        return { dispose: () => { listener = undefined; } };
      },
      showWarningMessage: (message: string) => warnings.push(message),
    },
  };
  const state = {
    get: (key: string) => structuredClone(storage.get(key)),
    update: async (key: string, value: unknown) => {
      storage.set(key, JSON.parse(JSON.stringify(value)));
    },
  };
  const judge: typeof judgeSubmission = async (_, code) => {
    calls.push(code);
    return { verdict: 'Passed', score: 100, maxScore: 100, results: [],
      passedCount: 2, totalCount: 2, totalTimeMs: 1 };
  };
  const create = () => new Exam(api as unknown as typeof vscode, state as unknown as vscode.Memento,
    () => {}, () => time, judge);
  return {
    create, settings, warnings, calls, commands, storage, get zen() { return zen; },
    leaveZen: () => { zen = false; },
    advance: (ms: number) => { time += ms; },
    focus: (value: boolean) => { focused = value; listener?.({ focused }); },
  };
}

test('each fresh start waits for settings and panel activation before entering Zen once', async t => {
  const h = host();
  const exam = h.create();
  t.after(() => exam.dispose());
  for (let cycle = 0; cycle < 2; cycle++) {
    await exam.start(async fresh => {
      assert.equal(fresh, true);
      assert.equal(h.settings.get('zenMode.restore'), true);
      await Promise.resolve();
      assert.deepEqual(h.commands, []);
      return true;
    });
    assert.deepEqual(h.commands.splice(0), entry);
    assert.equal(h.zen, true);
    await exam.finish();
    assert.deepEqual(h.commands.splice(0), [exit]);
    assert.equal(h.zen, false);
  }
});

test('warnings fire once at each boundary and expiry rejects late edits', async t => {
  const h = host();
  const exam = h.create();
  t.after(() => exam.dispose());
  await exam.start();
  h.advance(299999);
  await exam.tick();
  assert.equal(h.warnings.length, 0);
  h.advance(1);
  await exam.tick();
  await exam.tick();
  assert.equal(h.warnings.length, 1);
  h.advance(300000);
  await exam.tick();
  assert.equal(h.warnings.length, 2);
  h.advance(300000);
  await exam.tick();
  assert.equal(await exam.answer('array-sum', 'python', 'late'), false);
  assert.equal(exam.view?.phase, 'finished');
  assert.deepEqual(h.commands, [...entry, exit]);
});

test('reload preserves deadline and consumes missed warnings silently', async t => {
  const h = host();
  const first = h.create();
  await first.start();
  const deadline = first.view?.deadline;
  first.dispose();
  h.advance(610000);
  const resumed = h.create();
  t.after(() => resumed.dispose());
  await resumed.resume();
  await resumed.tick();
  assert.equal(resumed.view?.deadline, deadline);
  assert.deepEqual(resumed.view?.warnings, [10, 5]);
  assert.equal(h.warnings.length, 0);
  assert.deepEqual(h.commands, entry);
  assert.equal(h.zen, true);
  await resumed.finish();
});

test('overdue reload submits saved answers once despite concurrent finish calls', async () => {
  const h = host();
  const first = h.create();
  await first.start();
  await first.answer('array-sum', 'python', 'one');
  await first.answer('reverse-text', 'cpp', 'two');
  first.dispose();
  h.advance(900001);
  const resumed = h.create();
  await Promise.all([resumed.resume(), resumed.finish(), resumed.tick()]);
  await resumed.finish();
  assert.deepEqual(h.calls, ['one', 'two']);
  const attempts = h.storage.get('judgeforge.attempts') as import('../src/report').Attempt[];
  assert.equal(attempts.length, resumed.problems.length);
  assert.equal(attempts.filter(a => a.verdict === 'Passed').length, 2);
  assert.ok(attempts.every(a => a.mode === 'exam' && a.timeSpentSeconds === 0 && !a.sampleOnly));
  assert.doesNotMatch(JSON.stringify(attempts), /"code"|"actualOutput"|"expectedOutput"/);
  assert.equal(resumed.view?.expired, true);
  assert.equal(resumed.view?.phase, 'finished');
  assert.equal(h.zen, false);
  assert.deepEqual(h.commands, [...entry, exit]);
});

test('focus losses count once each and manual finish restores workspace settings and layout', async t => {
  const h = host();
  const before = new Map(h.settings);
  const exam = h.create();
  t.after(() => exam.dispose());
  await exam.start();
  assert.equal(h.zen, true);
  assert.equal(h.settings.get('editor.inlineSuggest.enabled'), false);
  h.focus(false);
  h.focus(false);
  h.focus(true);
  h.focus(false);
  await exam.finish();
  h.focus(true);
  h.focus(false);
  assert.equal(exam.view?.focusSwitches, 2);
  assert.deepEqual(h.settings, before);
  assert.equal(h.zen, false);
  assert.deepEqual(h.commands, [...entry, exit]);
});

test('explicit resume restores Zen after manual exit without resetting the deadline', async t => {
  const h = host();
  const exam = h.create();
  t.after(() => exam.dispose());
  await Promise.all([exam.start(), exam.start()]);
  await exam.resume();
  assert.deepEqual(h.commands.splice(0), entry);
  const deadline = exam.view?.deadline;
  h.leaveZen();
  await exam.start(async fresh => {
    assert.equal(fresh, false);
    assert.deepEqual(h.commands, []);
    return true;
  });
  assert.equal(h.zen, true);
  assert.equal(exam.view?.deadline, deadline);
  assert.deepEqual(h.commands.splice(0), entry);
  h.leaveZen();
  await exam.finish();
  assert.equal(h.zen, false);
  assert.deepEqual(h.commands, [exit]);
});
