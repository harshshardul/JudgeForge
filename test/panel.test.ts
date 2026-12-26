import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import type { ExtensionContext } from 'vscode';

function host() {
  const state = new Map<string, unknown>();
  let open!: () => void;
  let receive!: (message: unknown) => void;
  let deliver!: (event: { data: unknown }) => void;
  let close!: () => void;
  let html = '';
  let created = 0;
  let revealed = 0;
  const vscode = {
    workspace: {
      getConfiguration: () => ({ get: (_key: string, fallback: string) => fallback }),
      onDidChangeConfiguration: () => ({ dispose() {} }),
    },
    ViewColumn: { One: 1 },
    commands: { registerCommand(id: string, command: () => void) {
      if (id === 'judgeforge.openPractice') open = command;
    } },
    window: { createWebviewPanel(viewType: string, title: string) {
      assert.equal(viewType, 'judgeforge.practicePanel');
      assert.equal(title, 'JudgeForge Practice');
      created++;
      return {
        active: true,
        webview: {
          set html(value: string) { html = value; },
          onDidReceiveMessage(listener: typeof receive) { receive = listener; },
          postMessage(data: unknown) { deliver({ data }); return true; },
        },
        onDidDispose(listener: typeof close) { close = listener; },
        onDidChangeViewState() { return { dispose() {} }; },
        reveal() { revealed++; },
        dispose() { close(); },
      };
    } },
  };
  const modules = require('node:module');
  const original = modules._load;
  try {
    delete require.cache[require.resolve('../src/extension')];
    delete require.cache[require.resolve('../src/panel')];
    modules._load = (id: string, ...args: unknown[]) =>
      id === 'vscode' ? vscode : original.call(modules, id, ...args);
    const { activate } = require('../src/extension') as typeof import('../src/extension');
    activate({
      subscriptions: [],
      workspaceState: { get: state.get.bind(state), update: state.set.bind(state) },
    } as unknown as ExtensionContext);
  } finally {
    modules._load = original;
  }
  function loadWebview(phase?: 'active' | 'finished') {
    const elements = new Map<string, { value: string; textContent: string; hidden: boolean;
      checked: boolean; disabled: boolean; events: Record<string, () => void> }>();
    const options = new Map<string, { textContent: string }>();
    let completeRun: (() => void) | undefined;
    let now = Date.now();
    const ticks = new Set<() => void>();
    const sent: string[] = [];
    const exam = {
      phase, deadline: Date.now() + 60000, warnings: [], focusSwitches: 1,
      results: { 'array-sum': 'Passed', 'reverse-text': 'Unanswered' },
    };
    const answers = { 'array-sum': { language: 'python', code: 'print(42)' } };
    function element(id: string) {
      const existing = elements.get(id);
      if (existing) return existing;
      const item = {
        value: id === 'language' ? 'python' : '',
        textContent: '',
        hidden: false,
        checked: false,
        disabled: false,
        events: {} as Record<string, () => void>,
        addEventListener(name: string, listener: () => void) { this.events[name] = listener; },
        setAttribute() {},
        appendChild(option: { value: string; textContent?: string }) {
          this.value ||= option.value;
          if (id === 'diff') this.textContent += option.textContent + '\n';
        },
      };
      elements.set(id, item);
      return item;
    }
    runInNewContext(html.match(/<script[^>]*>([\s\S]*?)<\/script>/)![1], {
      document: { getElementById: element, createElement: () => ({
        childElementCount: 0, value: '',
        appendChild(option: { value: string; textContent: string }) {
          options.set(option.value, option);
          this.childElementCount++;
          this.value ||= option.value;
        },
      }) },
      Date: { now: () => now },
      setInterval(callback: () => void) { ticks.add(callback); return callback; },
      clearInterval(callback: () => void) { ticks.delete(callback); },
      window: { addEventListener(name: string, listener: typeof deliver) {
        if (name !== 'message') return;
        deliver = event => {
          if (phase && (event.data as { type: string }).type === 'init') {
            listener({ data: { type: 'exam', exam, answers } });
            listener({ data: { ...event.data as object, exam, answers } });
            return;
          }
          listener(event);
          if (['result', 'error'].includes((event.data as { type: string }).type)) completeRun?.();
        };
      } },
      acquireVsCodeApi: () => ({ postMessage(message: { type: string }) {
        sent.push(message.type);
        receive(message);
      } }),
    });
    return {
      code: element('code'), language: element('language'), problem: element('problem'), element,
      sent, options,
      async run(action: 'samples' | 'custom' | 'submit') {
        await new Promise<void>(resolve => {
          completeRun = resolve;
          element(action).events.click();
        });
      },
      result(result: unknown) { deliver({ data: { type: 'result', result } }); },
      advance(ms: number) {
        now += ms;
        for (const tick of ticks) tick();
      },
      get intervals() { return ticks.size; },
      enterExam() { deliver({ data: { type: 'exam', exam: { ...exam, phase: 'active' } } }); },
      update() {
        for (const tick of ticks) tick();
        deliver({ data: { type: 'exam', exam: { ...exam, focusSwitches: 2 } } });
      },
    };
  }
  return {
    open: () => open(), close: () => close(), loadWebview, state,
    get created() { return created; }, get revealed() { return revealed; },
  };
}

for (const phase of ['active', 'finished'] as const) {
  test(`${phase} exam renders on first open even when status precedes init`, () => {
    const app = host();
    app.open();
    const view = app.loadWebview(phase);
    assert.equal(view.element('practiceTimer').hidden, true);
    assert.equal(view.element('solvedStatus').hidden, true);
    assert.equal(view.options.get('array-sum')?.textContent, 'Array Sum');
    assert.equal(view.intervals, phase === 'active' ? 1 : 0);
    const checkFields = () => {
      assert.equal(view.element('title').textContent, 'Array Sum');
      for (const id of ['statement', 'inputFormat', 'outputFormat', 'examples']) {
        assert.ok(view.element(id).textContent.trim(), id);
      }
      assert.equal(view.code.value, 'print(42)');
    };
    checkFields();
    if (phase === 'finished') assert.equal(view.element('timer').textContent, 'Exam ended');
    view.update();
    assert.equal(view.element('focus').textContent, 'Focus switches: 2');
    checkFields();
  });
}

test('practice numbers follow starter positions without a local pack', () => {
  const app = host();
  app.open();
  const view = app.loadWebview();
  assert.match(view.options.get('array-sum')!.textContent, /#1 · Array Sum$/);
  for (const [id, number] of [['array-sum', 1], ['reverse-text', 2]]) {
    view.problem.value = String(id);
    view.problem.events.change();
    const title = view.element('title').textContent;
    assert.ok(title.startsWith('#' + number + ' · '));
    assert.equal(view.options.get(String(id))?.textContent, '☐ ' + title);
  }
});

test('only an accepted Submit marks a problem solved and reload restores it', async () => {
  const app = host();
  app.open();
  const view = app.loadWebview();
  const id = view.problem.value;
  view.code.value = 'import sys; print(sum(map(int, sys.stdin.read().split()[1:])))';
  view.code.events.input();
  view.element('practiceToggle').events.click();
  await view.run('samples');
  assert.match(view.element('console').textContent, /AC/);
  assert.equal(view.element('solved').checked, false);
  view.element('stdin').value = '2\n1 2';
  await view.run('custom');
  assert.equal(view.element('solved').checked, false);
  assert.equal(app.state.has('judgeforge.attempts'), false);
  await view.run('submit');
  assert.equal(view.element('solved').checked, true);
  assert.match(view.options.get(id)!.textContent, /^☑ /);
  view.advance(1000);
  assert.equal(view.element('practiceTime').textContent, '00:01');
  view.code.value = 'print("wrong")';
  view.code.events.input();
  await view.run('submit');
  assert.match(view.element('console').textContent, /WA/);
  assert.equal(view.element('solved').checked, true);
  const restored = app.loadWebview();
  assert.equal(restored.element('solved').checked, true);
  assert.match(restored.options.get(id)!.textContent, /^☑ /);
  restored.element('reportToggle').events.click();
  assert.match(restored.element('reportText').textContent, /Practice · 2 attempts · 1 accepted/);
  assert.doesNotMatch(restored.element('reportText').textContent, /print|wrong/);
  restored.element('clearHistory').events.click();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(restored.element('reportText').textContent, /Practice · 0 attempts/);
  assert.equal(restored.element('solved').checked, true);
  assert.equal(restored.code.value, 'print("wrong")');
  restored.enterExam();
  assert.equal(restored.element('report').hidden, true);
  assert.equal(restored.element('topicFilter').hidden, true);
  assert.equal(restored.element('solvedStatus').hidden, true);
  assert.equal(restored.options.get(id)!.textContent, 'Array Sum');
});

test('topic filtering preserves numbering and sample and custom diffs render literal text', async () => {
  const app = host();
  app.open();
  const view = app.loadWebview();
  view.element('topic').value = 'Strings';
  view.element('topic').events.change();
  assert.equal(view.problem.value, 'reverse-text');
  assert.match(view.element('title').textContent, /^#2 /);
  view.code.value = 'print("<b>wrong</b>")';
  await view.run('samples');
  assert.match(view.element('diff').textContent, /- olleh\n\+ <b>wrong<\/b>/);
  assert.match(view.element('console').textContent, /Actual:\n<b>wrong<\/b>\r?\n/);
  view.element('compare').checked = true;
  view.element('compare').events.change();
  view.element('expected').value = 'right';
  await view.run('custom');
  assert.match(view.element('diff').textContent, /- right\n\+ <b>wrong<\/b>/);
  assert.equal(app.state.has('judgeforge.attempts'), false);
});

test('visible failures show capped literal stderr after the exit code and hide private diagnostics', () => {
  const app = host();
  app.open();
  const view = app.loadWebview();
  const stderr = '<b>error</b>' + 'x'.repeat(300) + 'cutoff';
  view.result({ verdict: 'RE', elapsedMs: 3, score: 0, results: [
    { index: 0, verdict: 'RE', message: 'Exited with code 1', stderr },
    { index: 1, verdict: 'RE', isHidden: true, stderr: 'private' },
  ] });
  const output = view.element('console');
  assert.match(output.textContent, /Exited with code 1\nstderr: <b>error<\/b>x+…/);
  assert.doesNotMatch(output.textContent, /private|cutoff/);
  view.result({ verdict: 'CE', elapsedMs: 1, exitCode: 2, stderr });
  assert.match(output.textContent, /Exit code: 2\nstderr: <b>error<\/b>x+…/);
  assert.doesNotMatch(output.textContent, /cutoff/);
});

test('practice limits and sample formatting keep hidden tests masked', () => {
  const app = host();
  app.open();
  const view = app.loadWebview();
  assert.match(view.element('practiceLimits').textContent, /2\.0s Python\/Java · 1\.0s C\/C\+\+ · 256 MB · 64 KB/);
  view.result({ verdict: 'AC', score: 100, maxScore: 100, totalCount: 2, passedCount: 2, elapsedMs: 20,
    results: [
      { index: 0, verdict: 'AC', elapsedMs: 6, input: 'a', actualOutput: 'b', expectedOutput: 'b' },
      { index: 1, isHidden: true, verdict: 'AC', elapsedMs: 14, input: 'secret', actualOutput: 'secret', expectedOutput: 'secret' },
    ] });
  const output = view.element('console').textContent;
  assert.match(output, /Input:\na\nActual:\nb\nExpected:\nb/);
  assert.match(output, /Hidden Test 1: AC \(14 ms\)/);
  assert.doesNotMatch(output, /secret/);
});

test('practice stopwatch starts idle, pauses, resumes and resets', () => {
  const app = host();
  app.open();
  const view = app.loadWebview();
  const time = view.element('practiceTime');
  const toggle = view.element('practiceToggle');
  assert.equal(view.element('practiceTimer').hidden, false);
  assert.equal(view.intervals, 0);
  assert.equal(time.textContent, '00:00');
  toggle.events.click();
  assert.equal(toggle.textContent, 'Pause');
  view.advance(3601000);
  assert.equal(time.textContent, '01:00:01');
  toggle.events.click();
  assert.equal(toggle.textContent, 'Start');
  assert.equal(view.intervals, 0);
  toggle.events.click();
  view.advance(1000);
  assert.equal(time.textContent, '01:00:02');
  view.element('practiceReset').events.click();
  assert.equal(time.textContent, '00:00');
  assert.equal(view.intervals, 0);
});

test('countdown expires without submission or editor lock', () => {
  const app = host();
  app.open();
  const view = app.loadWebview();
  const mode = view.element('practiceMode');
  mode.value = '20';
  mode.events.change();
  assert.equal(view.element('practiceTime').textContent, '20:00');
  view.element('practiceToggle').events.click();
  view.advance(1200000);
  assert.equal(view.element('practiceTime').textContent, '00:00');
  assert.equal(view.element('timeUp').textContent, 'Time up');
  assert.equal(view.intervals, 0);
  assert.equal(view.sent.includes('submit'), false);
  assert.equal(view.code.disabled, false);
  view.element('practiceReset').events.click();
  assert.equal(view.element('timeUp').textContent, '');
  assert.equal(view.element('practiceTime').textContent, '20:00');
});

test('switching pauses each timer and reload restores both without starting', () => {
  const app = host();
  app.open();
  const view = app.loadWebview();
  view.element('practiceToggle').events.click();
  view.advance(5000);
  view.problem.value = 'reverse-text';
  view.problem.events.change();
  assert.equal(view.intervals, 0);
  assert.equal(view.element('practiceTime').textContent, '00:00');
  view.element('practiceMode').value = '30';
  view.element('practiceMode').events.change();
  view.element('practiceToggle').events.click();
  view.advance(3000);
  view.problem.value = 'array-sum';
  view.problem.events.change();
  assert.equal(view.element('practiceTime').textContent, '00:05');
  const restored = app.loadWebview();
  assert.equal(restored.intervals, 0);
  assert.equal(restored.element('practiceTime').textContent, '00:05');
  restored.problem.value = 'reverse-text';
  restored.problem.events.change();
  assert.equal(restored.element('practiceTime').textContent, '29:57');
  assert.equal(restored.intervals, 0);
});

test('entering exam pauses practice and leaves only the exam clock', () => {
  const app = host();
  app.open();
  const view = app.loadWebview();
  view.element('practiceToggle').events.click();
  view.advance(2000);
  view.enterExam();
  assert.equal(view.element('practiceTimer').hidden, true);
  view.element('practiceToggle').events.click();
  assert.equal(view.intervals, 1);
  assert.equal(app.loadWebview().element('practiceTime').textContent, '00:02');
});

test('opening twice reveals the existing panel and preserves its draft', () => {
  const app = host();
  app.open();
  const { code } = app.loadWebview();
  code.value = 'print(42)';
  code.events.input();
  app.open();
  assert.equal(app.created, 1);
  assert.equal(app.revealed, 1);
  assert.equal(code.value, 'print(42)');
});

test('reload and recreation restore separate problem and language drafts, including empty text', () => {
  const app = host();
  app.open();
  const view = app.loadWebview();
  view.code.value = 'first';
  view.code.events.input();
  view.language.value = 'cpp';
  view.language.events.change();
  view.code.value = '';
  view.code.events.input();
  view.problem.value = 'reverse-text';
  view.problem.events.change();
  view.code.value = 'second';
  view.code.events.input();
  assert.equal(app.loadWebview().code.value, 'first');
  app.close();
  app.open();
  assert.equal(app.created, 2);
  const restored = app.loadWebview();
  assert.equal(restored.code.value, 'first');
  restored.language.value = 'cpp';
  restored.language.events.change();
  assert.equal(restored.code.value, '');
  restored.problem.value = 'reverse-text';
  restored.problem.events.change();
  assert.equal(restored.code.value, 'second');
});
