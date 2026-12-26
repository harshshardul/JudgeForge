import * as vscode from 'vscode';
import { randomBytes } from 'crypto';
import { panelProblems, publicResults } from './problems';
import { judgePractice, judgeSubmission, judgeCustom, outputsMatch } from './judge';
import { clearHistory, history, recordAttempt, report } from './report';
import { outputDiff } from './diff';
import { DEFAULT_MAX_OUTPUT_BYTES, DEFAULT_MEMORY_LIMIT_MB, defaultTimeLimit, runCustomInput } from './runner';
import { Language } from './types';
import type { Exam } from './exam';

const templates: Record<Language, string> = {
  python: '# Read from standard input and print your answer\n',
  cpp: '#include <iostream>\nusing namespace std;\nint main() {\n    return 0;\n}\n',
  c: '#include <stdio.h>\nint main(void) {\n    return 0;\n}\n',
  java: 'public class Main {\n    public static void main(String[] args) {\n    }\n}\n',
};

function limitsLine(problem: import('./problems').Problem): string {
  const seconds = (language: Language) => {
    const value = (problem.timeLimitMs ?? defaultTimeLimit(language)) / 1000;
    return Number.isInteger(value) ? value.toFixed(1) : String(value);
  };
  const bytes = problem.outputLimitBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const output = bytes % (1024 * 1024) === 0 ? bytes / (1024 * 1024) + ' MB'
    : bytes % 1024 === 0 ? bytes / 1024 + ' KB' : bytes + ' B';
  return `Limits: ${seconds('python')}s Python/Java · ${seconds('c')}s C/C++ · ${problem.memoryLimitMb ?? DEFAULT_MEMORY_LIMIT_MB} MB · ${output} output per stream · Isolated stdin/stdout · Memory cap applies to Java heap only`;
}

export function submissionLabel(type: unknown, sampleOnly?: boolean): string {
  return type === 'submit' && sampleOnly ? 'Sample-only (no hidden tests)' : '';
}

interface PracticeTimer {
  mode: number;
  elapsedMs: number;
  anchorTimestamp?: number;
}

export class ProblemPanel {
  private performance() {
    if (this.exam?.running) return undefined;
    return report(history(this.workspaceState));
  }

  private elapsedSeconds(id: string): number {
    const timer = this.practice?.id === id ? this.practice.timer :
      this.workspaceState.get<PracticeTimer>('judgeforge.timer.' + id);
    if (!timer) return 0;
    const elapsed = timer.elapsedMs + (timer.anchorTimestamp === undefined ? 0 :
      Math.max(0, Date.now() - timer.anchorTimestamp));
    return Math.floor(Math.min(elapsed, timer.mode ? timer.mode * 60000 : Infinity) / 1000);
  }
  private practice?: { id: string; timer: PracticeTimer & { anchorTimestamp: number } };

  private pausePractice(): void {
    if (!this.practice) return;
    const { id, timer } = this.practice;
    const elapsedMs = timer.elapsedMs + Math.max(0, Date.now() - timer.anchorTimestamp);
    this.practice = undefined;
    void this.workspaceState.update('judgeforge.timer.' + id, {
      mode: timer.mode, elapsedMs: timer.mode ? Math.min(elapsedMs, timer.mode * 60000) : elapsedMs,
    });
  }
  private readonly panel: vscode.WebviewPanel;
  private activeRun?: AbortController;
  private disposed = false;
  private initialized = false;
  private panelWaiter?: (active: boolean) => void;

  constructor(private readonly workspaceState: vscode.Memento, onDispose: () => void,
              private readonly exam?: Exam) {
    this.panel = vscode.window.createWebviewPanel(
      'judgeforge.practicePanel', 'JudgeForge Practice', vscode.ViewColumn.One,
      { enableScripts: true, localResourceRoots: [] }
    );
    this.panel.webview.onDidReceiveMessage((message: unknown) => {
      void this.handleMessage(message).catch((error: unknown) => {
        if (!this.disposed && (!this.exam?.view || this.exam.view.phase === 'active')) {
          void this.panel.webview.postMessage({ type: 'error', text: String(error) });
        }
      });
    });
    this.panel.onDidDispose(() => {
      this.pausePractice();
      this.disposed = true;
      this.panelWaiter?.(false);
      this.activeRun?.abort();
      onDispose();
    });
    this.panel.onDidChangeViewState(() => {
      if (this.initialized && this.panel.active) this.panelWaiter?.(true);
    });
    this.panel.webview.html = getHtml(this.panel.webview);
  }

  private async handleMessage(value: unknown): Promise<void> {
    if (!value || typeof value !== 'object') return;
    const message = value as Record<string, unknown>;
    if (message.type === 'clearHistory') {
      if (this.exam?.running || this.disposed) return;
      await clearHistory(this.workspaceState);
      await this.panel.webview.postMessage({ type: 'report', report: this.performance() });
      return;
    }
    if (message.type === 'ready') {
      this.pausePractice();
      const timers: Record<string, PracticeTimer> = {};
      const drafts: Record<string, string> = {};
      const available = this.exam?.view ? this.exam.problems : panelProblems;
      for (const problem of available) {
        if (!this.exam?.view) {
          const timer = this.workspaceState.get<PracticeTimer>('judgeforge.timer.' + problem.id);
          if (timer) timers[problem.id] = timer;
        }
        for (const language of Object.keys(templates)) {
          const key = problem.id + ':' + language;
          const code = this.exam?.view ? undefined : this.workspaceState.get<string>('judgeforge.draft.' + key);
          if (typeof code === 'string') drafts[key] = code;
        }
      }
      await this.panel.webview.postMessage({
        type: 'init',
        report: this.performance(),
        drafts,
        timers,
        solved: this.exam?.view ? {} : this.workspaceState.get<Record<string, boolean>>('judgeforge.solved') ?? {},
        exam: this.exam?.view,
        answers: this.exam?.answers,
        problems: available.map(problem => {
          const { id, title, statement, inputFormat, outputFormat, samples,
            tier, topic, difficulty, constraints, explanation, sampleOnly } = problem;
          return { id, title, statement, inputFormat, outputFormat, samples,
            tier, topic, difficulty, constraints, explanation, sampleOnly,
            limits: this.exam?.view ? '' : limitsLine(problem) };
        }),
        templates,
      });
      this.initialized = true;
      if (!this.disposed && this.panel.active) this.panelWaiter?.(true);
      return;
    }
    const available = this.exam?.view ? this.exam.problems : panelProblems;
    const problem = available.find(item => item.id === message.problemId);
    if (message.type === 'practiceTimer') {
      if (!problem || this.disposed || this.exam?.view || !message.timer || typeof message.timer !== 'object') return;
      const { mode, elapsedMs, anchorTimestamp } = message.timer as PracticeTimer;
      if (![0, 20, 30, 45, 60].includes(mode) || !Number.isFinite(elapsedMs) || elapsedMs < 0 ||
          (anchorTimestamp !== undefined && !Number.isFinite(anchorTimestamp))) return;
      if (this.practice?.id !== problem.id) this.pausePractice();
      const timer = { mode, elapsedMs, anchorTimestamp };
      this.practice = anchorTimestamp === undefined ? undefined : { id: problem.id, timer: { ...timer, anchorTimestamp } };
      await this.workspaceState.update('judgeforge.timer.' + problem.id, timer);
      return;
    }
    const language = message.language as Language;
    if (!problem || typeof language !== 'string' || !Object.hasOwn(templates, language) || typeof message.code !== 'string') return;
    if (this.exam?.view) {
      if (message.type === 'finish') {
        await this.exam.finish();
        return;
      }
      if (!await this.exam.answer(problem.id, language, message.code)) return;
      if (message.type === 'draft') return;
    } else if (message.type === 'draft') {
      await this.workspaceState.update('judgeforge.draft.' + problem.id + ':' + language, message.code);
      return;
    }
    if (!['samples', 'custom', 'submit'].includes(String(message.type)) || this.activeRun) return;
    const controller = new AbortController();
    this.activeRun = controller;
    try {
      let result: unknown;
      let diff: ReturnType<typeof outputDiff> = [];
      const seconds = this.exam?.view ? 0 : this.elapsedSeconds(problem.id);
      let solvedId: string | undefined;
      const options = { signal: controller.signal, timeLimitMs: problem.timeLimitMs,
        outputLimitBytes: problem.outputLimitBytes, memoryLimitMb: problem.memoryLimitMb };
      if (message.type === 'custom') {
        if (typeof message.input !== 'string') return;
        const run = this.exam?.view ? runCustomInput : judgeCustom;
        const custom = await run(language, message.code, message.input, options);
        result = custom;
        if (typeof message.expected === 'string' && !custom.compileError && !custom.timedOut &&
            !custom.outputLimitExceeded && !custom.error && custom.exitCode === 0) {
          const verdict = outputsMatch(custom.stdout, message.expected) ? 'AC' : 'WA';
          result = { ...custom, verdict, expectedOutput: message.expected };
          diff = outputDiff({ verdict, actualOutput: custom.stdout, expectedOutput: message.expected });
        }
      } else {
        const tests = message.type === 'samples' ? problem.samples : problem.tests;
        if (this.exam?.view) {
          const judged = await judgeSubmission(language, message.code, tests, options);
          result = judged;
          if (!controller.signal.aborted && this.exam.view?.phase === 'active') {
            await recordAttempt(this.workspaceState, message.type, problem, 'exam', language, judged);
          }
        } else {
          const practice = await judgePractice(language, message.code, tests, options);
          result = practice;
          if (!controller.signal.aborted && !this.exam?.view) {
            await recordAttempt(this.workspaceState, message.type, problem, 'practice', language, practice, seconds);
          }
          if (message.type === 'submit' && !controller.signal.aborted && !this.exam?.view &&
              practice.verdict === 'AC' && tests.length > 0 && practice.results.length === tests.length &&
              practice.results.every(test => test.verdict === 'AC')) {
            const solved = this.workspaceState.get<Record<string, boolean>>('judgeforge.solved') ?? {};
            if (!solved[problem.id]) {
              await this.workspaceState.update('judgeforge.solved', { ...solved, [problem.id]: true });
            }
            solvedId = problem.id;
          }
        }
      }
      if (!this.disposed && !controller.signal.aborted &&
          (!this.exam?.view || this.exam.view.phase === 'active')) {
        if (result && typeof result === 'object' && 'results' in result) {
          const judged = result as import('./types').JudgeResult;
          if (message.type === 'samples') {
            for (const test of judged.results) {
              if (diff.length >= 40) break;
              diff.push(...outputDiff(test).slice(0, 40 - diff.length));
            }
          }
          result = publicResults(judged);
        }
        const label = submissionLabel(message.type, problem.sampleOnly);
        await this.panel.webview.postMessage({ type: 'result', result, label, solvedId, diff,
          report: message.type === 'submit' ? this.performance() : undefined });
      }
    } finally {
      this.activeRun = undefined;
    }
  }

  get examFinished(): boolean {
    return this.exam?.view?.phase === 'finished';
  }

  refreshProblems(): void {
    if (!this.initialized || this.exam?.view) return;
    this.activeRun?.abort();
    this.pausePractice();
    this.initialized = false;
    this.panel.webview.html = getHtml(this.panel.webview);
  }

  refreshExam(): void {
    const exam = this.exam?.view;
    if (exam) this.pausePractice();
    if (exam?.phase !== 'active') this.activeRun?.abort();
    void this.panel.webview.postMessage({ type: 'exam', exam,
      report: exam?.phase === 'finished' ? this.performance() : undefined });
  }

  reveal(): void {
    this.panel.reveal();
  }

  async whenActive(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.initialized && this.panel.active) return true;
    // Still enter Zen if the host never acknowledges the reveal.
    const timeout = setTimeout(() => this.panelWaiter?.(!this.disposed), 10000);
    try {
      return await new Promise<boolean>(resolve => { this.panelWaiter = resolve; });
    } finally {
      clearTimeout(timeout);
      this.panelWaiter = undefined;
    }
  }

  dispose(): void {
    this.panel.dispose();
  }
}

function getHtml(webview: vscode.Webview): string {
  const nonce = randomBytes(18).toString('base64');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style nonce="${nonce}">
body { color: var(--vscode-foreground); background: var(--vscode-editor-background); font-family: var(--vscode-font-family); padding: 16px; }
header, nav { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
main { display: grid; grid-template-columns: minmax(200px, 1fr) minmax(260px, 1.4fr); gap: 20px; }
section { min-width: 0; }
h1 { font-size: 1.5em; margin: 0; } h2 { font-size: 1.15em; }
textarea, pre { box-sizing: border-box; width: 100%; font-family: var(--vscode-editor-font-family, monospace); font-size: var(--vscode-editor-font-size, 13px); color: var(--vscode-editor-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-panel-border, #777); padding: 10px; }
#code { min-height: 320px; resize: vertical; tab-size: 4; }
header label { display: flex; align-items: center; gap: 6px; min-width: 0; }
header select { min-width: 0; max-width: 100%; }
.historyControls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; min-width: 0; }
#report { margin: 0 0 20px; padding: 10px; border: 1px solid var(--vscode-panel-border, #777); }
#reportText { max-height: clamp(140px, 38vh, 420px); margin: 0; }
#diff span { display: block; }
#diff .removed { background: var(--vscode-diffEditor-removedLineBackground, #ff000022); }
#diff .added { background: var(--vscode-diffEditor-insertedLineBackground, #00ff0022); }
#practiceTimer { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
#practiceTimer[hidden] { display: none; }
#practiceTime { font-variant-numeric: tabular-nums; }
#timeUp { color: var(--vscode-descriptionForeground); }
#practiceLimits { color: var(--vscode-descriptionForeground); font-size: .9em; }
.problemHeading { display: flex; align-items: center; gap: 8px; }
#solvedStatus { color: var(--vscode-descriptionForeground); font-size: .85em; white-space: nowrap; }
#inputFormat, #outputFormat { white-space: pre-line; }
button, select { padding: 6px 10px; color: var(--vscode-button-foreground); background: var(--vscode-button-background); border: 0; }
.vscode-dark nav button {
  background: var(--vscode-button-secondaryBackground, #374151);
  color: var(--vscode-button-secondaryForeground, #f3f4f6);
}
.vscode-dark nav button:hover:enabled { background: var(--vscode-button-secondaryHoverBackground, #475569); }
button:disabled { opacity: .5; }
pre { font-size: clamp(11px, .85em, 12px); line-height: 1.35; padding: 8px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
#diff { line-height: 1.3; }
header label[hidden] { display: none; }
@media(max-width: 720px) { main { grid-template-columns: 1fr; } }
</style></head><body>
<header><h1>JudgeForge Practice</h1><label>Problem <select id="problem"></select></label>
<div class="historyControls"><label id="topicFilter">Topic <select id="topic"><option value="">All topics</option></select></label>
<button id="reportToggle" aria-controls="report" aria-expanded="false">Report / History</button>
<button id="clearHistory" hidden>Clear History</button></div></header>
<section id="report" hidden>
<pre id="reportText"></pre></section>
<div id="exam" hidden><strong id="timer"></strong> <span aria-hidden="true"> · </span> <span id="focus"></span>
<button id="finish">Finish exam</button><p id="warning" role="status"></p></div>
<div id="practiceTimer" hidden>
<select id="practiceMode" aria-label="Practice timer mode"><option value="0">Stopwatch</option>
<option value="20">20m</option><option value="30">30m</option><option value="45">45m</option><option value="60">60m</option></select>
<strong id="practiceTime">00:00</strong><button id="practiceToggle">Start</button>
<button id="practiceReset">Reset</button><span id="timeUp" role="status"></span>
</div>
<main><section><div class="problemHeading"><h2 id="title"></h2>
<label id="solvedStatus" hidden><input id="solved" type="checkbox" disabled aria-label="Solved"><span id="solvedLabel">Solved</span></label>
</div><p id="metadata"></p><p id="practiceLimits" hidden></p><p id="statement"></p>
<div id="limits" hidden><h2>Constraints</h2><pre id="constraints"></pre></div>
<h2>Input format</h2><p id="inputFormat"></p><h2>Output format</h2><p id="outputFormat"></p>
<h2>Samples</h2><pre id="examples"></pre><p id="explanation"></p></section>
<section><nav><label>Language <select id="language"><option value="python">Python</option><option value="cpp">C++</option><option value="java">Java</option><option value="c">C</option></select></label></nav>
<label for="code">Code editor</label><textarea id="code" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off"></textarea>
<nav><button id="samples">Run samples</button><button id="custom">Run custom input</button><button id="submit">Submit</button></nav>
<label for="stdin">Custom input</label><textarea id="stdin" rows="3"></textarea>
<label><input type="checkbox" id="compare">Check custom output</label>
<textarea id="expected" aria-label="Expected custom output" rows="2" hidden></textarea>
<h2>Console</h2><pre id="console" aria-live="polite">Ready.</pre>
<pre id="diff" hidden></pre></section></main>
<script nonce="${nonce}">
const api = acquireVsCodeApi();
const el = id => document.getElementById(id);
let problems = [], templates = {}, currentKey = '', busy = false;
const localDrafts = new Map();
let exam, clock;
let solved = {};
const options = new Map();
const groups = new Map();
let performanceReport;
function renderReport() {
  const panel = el('report');
  const available = !!performanceReport && (!exam || exam.phase === 'finished');
  el('reportToggle').hidden = !available;
  el('clearHistory').hidden = !available || panel.hidden;
  if (!available) {
    panel.hidden = true;
    el('reportText').textContent = '';
    return;
  }
  if (panel.hidden) return;
  const lines = [];
  const pct = value => Math.round(value * 100) + '%';
  for (const [name, data] of [['Graded', performanceReport.graded],
                              ['Sample-only', performanceReport.sampleOnly]]) {
    lines.push(name);
    for (const [mode, stats] of [['Overall', data.overall], ['Practice', data.practice], ['Exam', data.exam]]) {
      lines.push(mode + ' · ' + stats.count + ' attempts · ' + stats.accepted + ' accepted · ' +
        stats.passed + '/' + stats.total + ' tests · mean ' + stats.averageScore.toFixed(1) + '/100');
    }
    if (data.topics.length) lines.push('Topics · lowest acceptance first');
    for (const item of data.topics) {
      lines.push(item.topic + ' · ' + pct(item.accuracy) + ' accepted · ' + item.count + ' attempts');
    }
    for (const q of data.questions) {
      lines.push(q.title + ' (' + q.id + ') · best ' + q.bestScore + '/100 · ' +
        q.attempts + ' attempts · longest timer ' + q.timeSpentSeconds + 's');
    }
    lines.push('');
  }
  const recent = performanceReport.recent;
  for (const [heading, rows] of [['Selected problem', recent.filter(a => a.problemId === el('problem').value)],
                                 ['Workspace', recent]]) {
    lines.push(heading + ' · recent submissions');
    for (const a of rows.slice(0, 10)) {
      lines.push(a.timestamp + ' · ' + a.title + ' · ' + (a.sampleOnly ? 'Sample-only' : 'Graded') +
        ' · ' + a.mode + ' · ' + a.language + ' · ' + a.verdict + ' · ' + a.score + '/100 · ' +
        a.timeSpentSeconds + 's');
    }
  }
  el('reportText').textContent = lines.join('\\n');
}
el('reportToggle').addEventListener('click', () => {
  el('report').hidden = !el('report').hidden;
  el('clearHistory').hidden = el('report').hidden;
  el('reportToggle').setAttribute('aria-expanded', String(!el('report').hidden));
  renderReport();
});
el('clearHistory').addEventListener('click', () => api.postMessage({ type: 'clearHistory' }));
el('compare').addEventListener('change', () => { el('expected').hidden = !el('compare').checked; });
function renderDiff(changes = []) {
  const diff = el('diff');
  diff.textContent = '';
  diff.hidden = !changes.length;
  if (diff.hidden) return;
  diff.textContent = '- expected / + actual · trailing space “·” / tab “→”\\n';
  for (const change of changes) {
    const line = document.createElement('span');
    line.className = change.side === '-' ? 'removed' : 'added';
    line.textContent = change.side + ' ' + change.text;
    diff.appendChild(line);
  }
}
function diagnostic(result) {
  if (result.isHidden || !result.stderr) return '';
  const failure = ['RE', 'CE', 'Runtime Error', 'Compile Error'].includes(result.verdict) ||
    result.compileError || (result.exitCode != null && result.exitCode !== 0);
  if (!failure) return result.stderr;
  const snippet = result.stderr.slice(0, 240).replace(/[\\x00-\\x09\\x0b-\\x1f\\x7f-\\x9f]/g, ' ');
  return 'stderr: ' + snippet + (result.stderr.length > 240 ? '…' : '');
}
el('topic').addEventListener('change', () => {
  if (exam || busy) return;
  const topic = el('topic').value;
  const visible = problems.filter(p => !topic || (p.topic || 'Uncategorized') === topic);
  const ids = new Set(visible.map(p => p.id));
  for (const [id, option] of options) option.hidden = !ids.has(id);
  for (const [tier, group] of groups) group.hidden = !visible.some(p => (p.tier || 'Starter') === tier);
  if (!ids.has(el('problem').value) && visible.length) {
    el('problem').value = visible[0].id;
    selectTimer();
    renderProblem();
  }
});
const languages = new Map();
let timers = {}, practiceId, practiceClock;
function saveTimer() {
  api.postMessage({ type: 'practiceTimer', problemId: practiceId, timer: timers[practiceId] });
}
function pauseTimer() {
  clearInterval(practiceClock);
  const timer = timers[practiceId];
  if (timer?.anchorTimestamp === undefined) return;
  timer.elapsedMs += Math.max(0, Date.now() - timer.anchorTimestamp);
  if (timer.mode) timer.elapsedMs = Math.min(timer.elapsedMs, timer.mode * 60000);
  delete timer.anchorTimestamp;
  saveTimer();
}
function renderTimer() {
  const timer = timers[practiceId];
  const running = timer.anchorTimestamp !== undefined;
  const elapsed = timer.elapsedMs + (running ? Math.max(0, Date.now() - timer.anchorTimestamp) : 0);
  const remaining = timer.mode * 60000 - elapsed;
  const expired = timer.mode > 0 && remaining <= 0;
  if (expired && running) pauseTimer();
  const seconds = timer.mode ? Math.max(0, Math.ceil(remaining / 1000)) : Math.floor(elapsed / 1000);
  const pad = n => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  el('practiceTime').textContent = (hours ? pad(hours) + ':' : '') +
    pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60);
  el('practiceToggle').textContent = running && !expired ? 'Pause' : 'Start';
  el('practiceToggle').disabled = expired;
  el('timeUp').textContent = expired ? 'Time up' : '';
}
function selectTimer() {
  pauseTimer();
  practiceId = el('problem').value;
  const timer = timers[practiceId] ??= { mode: 0, elapsedMs: 0 };
  if (timer.anchorTimestamp !== undefined) pauseTimer();
  el('practiceMode').value = String(timer.mode);
  el('practiceTimer').hidden = false;
  renderTimer();
}
function resetTimer() {
  if (exam || !practiceId) return;
  clearInterval(practiceClock);
  timers[practiceId] = { mode: Number(el('practiceMode').value), elapsedMs: 0 };
  saveTimer();
  renderTimer();
}
el('practiceMode').addEventListener('change', resetTimer);
el('practiceReset').addEventListener('click', resetTimer);
el('practiceToggle').addEventListener('click', () => {
  if (exam || !practiceId || el('practiceToggle').disabled) return;
  const timer = timers[practiceId];
  if (timer.anchorTimestamp !== undefined) pauseTimer();
  else {
    timer.anchorTimestamp = Date.now();
    saveTimer();
    practiceClock = setInterval(renderTimer, 250);
  }
  renderTimer();
});
window.addEventListener('pagehide', pauseTimer);
function updateOption(problem) {
  const prefix = solved[problem.id] ? '☑ ' : '☐ ';
  options.get(problem.id).textContent = exam ? problem.title : prefix + problem.numberedTitle;
}
function updateHeading(problem) {
  el('title').textContent = exam ? problem.title : problem.numberedTitle;
  el('solvedStatus').hidden = !!exam;
  el('solved').checked = !exam && !!solved[problem.id];
  el('solvedLabel').hidden = !el('solved').checked;
}
function showExam(next) {
  if (!next || !problems.length) return;
  pauseTimer();
  el('practiceTimer').hidden = true;
  el('practiceLimits').hidden = true;
  const entering = !exam;
  exam = next;
  if (entering) {
    for (const group of groups.values()) group.hidden = false;
    for (const option of options.values()) option.hidden = false;
    renderDiff();
  }
  el('topicFilter').hidden = true;
  renderReport();
  if (entering) {
    for (const problem of problems) {
      updateOption(problem);
      if (problem.id === el('problem').value) updateHeading(problem);
    }
  }
  el('exam').hidden = false;
  el('focus').textContent = 'Focus switches: ' + exam.focusSwitches;
  el('warning').textContent = exam.warnings.length && exam.phase === 'active'
    ? exam.warnings.at(-1) + ' minutes or less remaining' : '';
  clearInterval(clock);
  el('finish').disabled = exam.phase !== 'active';
  if (exam.phase !== 'active') {
    setBusy(true);
    el('timer').textContent = exam.expired ? 'Time expired' : 'Exam ended';
    el('console').textContent = exam.phase === 'finishing' ? 'Submitting…' :
      problems.map(p => p.title + ' — ' + exam.results[p.id]).join('\\n');
    return;
  }
  const update = () => {
    const seconds = Math.max(0, Math.ceil((exam.deadline - Date.now()) / 1000));
    el('timer').textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    if (!seconds) setBusy(true);
  };
  update();
  clock = setInterval(update, 1000);
}
el('finish').addEventListener('click', () => api.postMessage({ type: 'finish', ...selection() }));
function selection() { return { problemId: el('problem').value, language: el('language').value, code: el('code').value }; }
function renderProblem() {
  const problem = problems.find(p => p.id === el('problem').value);
  if (!problem) return;
  el('practiceLimits').hidden = !!exam || !problem.limits;
  el('practiceLimits').textContent = problem.limits || '';
  el('metadata').textContent = [problem.tier, problem.topic, problem.difficulty].filter(Boolean).join(' · ');
  el('limits').hidden = !problem.constraints;
  el('constraints').textContent = problem.constraints || '';
  el('explanation').textContent = problem.explanation || '';
  updateHeading(problem);
  for (const id of ['statement','inputFormat','outputFormat']) el(id).textContent = problem[id];
  el('examples').textContent = problem.samples.map(s => 'Input\\n' + s.input + '\\nOutput\\n' + s.expectedOutput).join('\\n');
  currentKey = problem.id + ':' + el('language').value;
  el('code').value = localDrafts.get(currentKey) ?? templates[el('language').value] ?? '';
  el('console').textContent = 'Ready.';
  renderDiff();
  renderReport();
}
function setBusy(value) {
  busy = value;
  for (const id of ['samples','custom','submit','problem','language','code','stdin','topic','compare','expected']) el(id).disabled = value;
}
el('problem').addEventListener('change', () => {
  if (exam) el('language').value = languages.get(el('problem').value) || 'python';
  else selectTimer();
  renderProblem();
});
el('language').addEventListener('change', () => {
  renderProblem();
  if (exam) {
    languages.set(el('problem').value, el('language').value);
    api.postMessage({ type: 'draft', ...selection() });
  }
});
el('code').addEventListener('input', () => {
  localDrafts.set(currentKey, el('code').value);
  api.postMessage({ type: 'draft', ...selection() });
});
el('code').addEventListener('keydown', event => {
  if (event.key === 'Tab') {
    event.preventDefault();
    const editor = el('code');
    editor.setRangeText('    ', editor.selectionStart, editor.selectionEnd, 'end');
    editor.dispatchEvent(new Event('input'));
  }
});
for (const id of ['samples','custom','submit']) el(id).addEventListener('click', () => {
  if (busy) return;
  setBusy(true);
  el('console').textContent = 'Running…';
  renderDiff();
  api.postMessage({ type: id, ...selection(), input: el('stdin').value,
    expected: id === 'custom' && el('compare').checked ? el('expected').value : undefined });
});
window.addEventListener('message', event => {
  const message = event.data;
  if (message.report) {
    performanceReport = message.report;
    renderReport();
  }
  if (message.type === 'init') {
    timers = message.timers;
    solved = message.solved;
    exam = message.exam;
    problems = message.problems; templates = message.templates;
    el('topicFilter').hidden = !!exam;
    if (!exam) {
      for (const topic of new Set(problems.map(p => p.topic || 'Uncategorized'))) {
        const option = document.createElement('option');
        option.value = option.textContent = topic;
        el('topic').appendChild(option);
      }
      el('topic').value = '';
    }
    for (const [key, code] of Object.entries(message.drafts)) localDrafts.set(key, code);
    for (const tier of new Set(problems.map(p => p.tier || 'Starter'))) {
      const group = document.createElement('optgroup');
      group.label = tier;
      groups.set(tier, group);
      for (const p of problems) {
        if ((p.tier || 'Starter') !== tier) continue;
        const number = group.childElementCount + 1;
        p.numberedTitle = '#' + number + ' · ' + p.title;
        const option = document.createElement('option'); option.value = p.id;
        options.set(p.id, option);
        updateOption(p);
        group.appendChild(option);
      }
      if (group.childElementCount) el('problem').appendChild(group);
    }
    if (message.exam) {
      for (const [id, answer] of Object.entries(message.answers)) {
        languages.set(id, answer.language);
        localDrafts.set(id + ':' + answer.language, answer.code);
      }
      el('language').value = languages.get(el('problem').value) || 'python';
    }
    renderProblem();
    if (!message.exam) selectTimer();
    showExam(message.exam);
  } else if (message.type === 'exam') {
    showExam(message.exam);
  } else if (message.type === 'error') {
    setBusy(false); el('console').textContent = message.text;
  } else if (message.type === 'result') {
    setBusy(false);
    const r = message.result;
    renderDiff(message.diff);
    if (r.isHidden) {
      el('console').textContent = r.verdict;
      return;
    }
    if (r.expectedOutput !== undefined && !r.isHidden && !('score' in r)) {
      el('console').textContent = r.verdict + '\\nActual:\\n' + r.stdout + '\\nExpected:\\n' + r.expectedOutput;
      return;
    }
    if (!exam && message.solvedId) {
      solved[message.solvedId] = true;
      const problem = problems.find(p => p.id === message.solvedId);
      updateOption(problem);
      if (problem.id === el('problem').value) updateHeading(problem);
    }
    if (!exam && 'score' in r) {
      let hidden = 0;
      el('console').textContent = [
        message.label,
        r.verdict + ' · ' + r.score + '/' + r.maxScore + ' · ' + r.passedCount + '/' + r.totalCount + ' passed · ' + r.elapsedMs + ' ms',
        r.missingToolHelp || r.compileOutput || '', diagnostic(r),
        ...r.results.map(t => {
          const status = t.verdict + ' (' + t.elapsedMs + ' ms)';
          if (t.isHidden) return 'Hidden Test ' + (++hidden) + ': ' + status;
          return ['Sample Test ' + (t.index + 1) + ': ' + status, t.message, diagnostic(t),
            'Input:\\n' + t.input, 'Actual:\\n' + t.actualOutput, 'Expected:\\n' + t.expectedOutput]
            .filter(Boolean).join('\\n');
        })
      ].filter(Boolean).join('\\n');
      return;
    }
    if (!exam) {
      el('console').textContent = [r.verdict + ' (' + r.elapsedMs + ' ms)',
        ['RE', 'CE'].includes(r.verdict) && r.exitCode != null ? 'Exit code: ' + r.exitCode : '',
        diagnostic(r), r.stdout, r.missingToolHelp]
        .filter(Boolean).join('\\n');
      return;
    }
    if ('score' in r) {
      el('console').textContent = [
        message.label,
        r.verdict + ' · ' + r.score + '/' + r.maxScore + ' · ' + r.passedCount + '/' + r.totalCount + ' passed',
        r.missingToolHelp || r.compileOutput || '', diagnostic(r),
        ...r.results.map(t => 'Test ' + (t.index + 1) + (t.isHidden ? ' (hidden)' : '') + ': ' + t.verdict +
          (t.message ? ' — ' + t.message : '') +
          (!t.isHidden && t.stderr ? '\\n' + diagnostic(t) : '') +
          (!t.isHidden && t.actualOutput !== undefined ? '\\nActual: ' + t.actualOutput + '\\nExpected: ' + t.expectedOutput : ''))
      ].filter(Boolean).join('\\n');
    } else {
      el('console').textContent = [
        r.compileError ? 'Compile Error' : r.timedOut ? 'Time Limit Exceeded' :
        r.outputLimitExceeded ? 'Output limit exceeded' : 'Exit code: ' + r.exitCode,
        diagnostic(r), r.stdout, r.missingToolHelp
      ].filter(Boolean).join('\\n');
    }
  }
});
api.postMessage({ type: 'ready' });
</script></body></html>`;
}
