import type * as vscode from 'vscode';
import { examEligible, panelProblems } from './problems';
import { judgeSubmission } from './judge';
import { Language } from './types';
import { recordAttempt } from './report';

const key = 'judgeforge.exam';
const restrictions = {
  'editor.quickSuggestions': false,
  'editor.suggestOnTriggerCharacters': false,
  'editor.wordBasedSuggestions': 'off',
  'editor.tabCompletion': 'off',
  'editor.inlineSuggest.enabled': false,
  'chat.disableAIFeatures': true,
  'github.copilot.enable': { '*': false },
  'zenMode.restore': true,
};

interface Answer { language: Language; code: string }
interface Session {
  deadline: number;
  warnings: number[];
  focusSwitches: number;
  previous: Record<string, unknown>;
  answers: Record<string, Answer>;
  results: Record<string, string>;
  phase: 'active' | 'finishing' | 'finished';
  expired?: boolean;
}

export class Exam {
  private session?: Session;
  private roster = panelProblems.filter(examEligible);
  private timer?: NodeJS.Timeout;
  private focus?: vscode.Disposable;
  private controller = new AbortController();
  private finishing?: Promise<void>;
  private starting?: Promise<void>;
  private disposed = false;

  constructor(private readonly api: typeof vscode, private readonly storage: vscode.Memento,
              private readonly changed: () => void, private readonly now = Date.now,
              private readonly judge = judgeSubmission) {
    this.session = storage.get<Session>(key);
  }

  get running(): boolean {
    return !!this.session && this.session.phase !== 'finished';
  }

  get view() {
    const s = this.session;
    if (!s) return undefined;
    return {
      phase: s.phase, deadline: s.deadline, focusSwitches: s.focusSwitches,
      warnings: s.warnings, results: s.results, expired: s.expired,
    };
  }

  get answers() { return this.session?.answers; }
  get problems() { return this.roster; }

  start(showPanel?: (fresh: boolean) => Promise<boolean>): Promise<void> {
    if (this.starting) return this.starting;
    const start = this.startFromCommand(!this.running, showPanel);
    this.starting = start.finally(() => { this.starting = undefined; });
    return this.starting;
  }

  private async startFromCommand(fresh: boolean, showPanel?: (fresh: boolean) => Promise<boolean>): Promise<void> {
    if (fresh) {
      this.roster = panelProblems.filter(examEligible);
      await this.begin();
    }
    try {
      await this.resume();
      if (showPanel && !await showPanel(fresh)) return;
      await this.enterZenMode(fresh ? 'start' : 'resume');
    } catch (error) {
      if (fresh && this.session?.phase === 'active') await this.rollbackStart();
      throw error;
    }
  }

  private async enterZenMode(caller: 'start' | 'resume'): Promise<void> {
    if (this.session?.phase !== 'active' || this.disposed) return;
    await this.zenCommand(caller, 'workbench.action.exitZenMode');
    if (this.session.phase === 'active' && !this.disposed) {
      await this.zenCommand(caller, 'workbench.action.toggleZenMode');
    }
  }

  private async zenCommand(caller: string, command: string): Promise<void> {
    let error: unknown;
    try {
      await this.api.commands.executeCommand(command);
    } catch (reason) {
      error = reason;
      throw reason;
    } finally {
      console.log('[JudgeForge Exam]', { caller, command, ts: Date.now(), error });
    }
  }

  private async begin(): Promise<void> {
    const { workspace } = this.api;
    if (!workspace.workspaceFolders?.length) {
      throw new Error('Open a workspace before starting an exam.');
    }
    const config = workspace.getConfiguration();
    const minutes = config.get<number>('judgeforge.examDurationMinutes', 90);
    const previous: Record<string, unknown> = {};
    for (const name of Object.keys(restrictions)) {
      previous[name] = config.inspect(name)?.workspaceValue;
    }
    this.controller = new AbortController();
    this.session = {
      deadline: this.now() + minutes * 60000, warnings: [], focusSwitches: 0,
      previous, answers: {}, results: {}, phase: 'active',
    };
    await this.save();
    try {
      for (const [name, value] of Object.entries(restrictions)) {
        await config.update(name, value, this.api.ConfigurationTarget.Workspace);
      }
    } catch (error) {
      await this.rollbackStart();
      throw error;
    }
  }

  private async rollbackStart(): Promise<void> {
    this.stop();
    await this.restoreSettings();
    this.session = undefined;
    await this.save();
  }

  async resume(): Promise<void> {
    const s = this.session;
    if (!s || s.phase === 'finished' || this.disposed) return;
    if (this.timer) return this.tick();
    if (s.phase === 'finishing' || this.now() >= s.deadline) return this.finish();
    const remaining = s.deadline - this.now();
    for (const minutes of [10, 5]) {
      if (remaining <= minutes * 60000 && !s.warnings.includes(minutes)) s.warnings.push(minutes);
    }
    let focused = this.api.window.state.focused;
    this.focus = this.api.window.onDidChangeWindowState(state => {
      if (state.focused === focused || s.phase !== 'active') return;
      focused = state.focused;
      if (!focused) {
        s.focusSwitches++;
        void this.save();
        this.changed();
      }
    });
    this.timer = setInterval(() => void this.tick().catch(error => {
      void this.api.window.showErrorMessage(String(error));
    }), 1000);
    await this.save();
    this.changed();
  }

  async tick(): Promise<void> {
    const s = this.session;
    if (!s || s.phase !== 'active' || this.disposed) return;
    const remaining = s.deadline - this.now();
    if (remaining <= 0) return this.finish();
    const crossed = [10, 5].filter(m => remaining <= m * 60000 && !s.warnings.includes(m));
    if (crossed.length) {
      s.warnings.push(...crossed);
      await this.save();
      if (s.phase === 'active') {
        void this.api.window.showWarningMessage(`Exam time remaining: ${crossed.at(-1)} minutes or less.`);
        this.changed();
      }
    }
  }

  async answer(id: string, language: Language, code: string): Promise<boolean> {
    const s = this.session;
    if (!s || s.phase !== 'active') return false;
    if (this.now() >= s.deadline) {
      await this.finish();
      return false;
    }
    if (!this.roster.some(problem => problem.id === id)) return false;
    s.answers[id] = { language, code };
    await this.save();
    return s.phase === 'active';
  }

  finish(): Promise<void> {
    if (this.finishing) return this.finishing;
    const s = this.session;
    if (!s || s.phase === 'finished') return Promise.resolve();
    if (s.phase === 'active') {
      s.expired = this.now() >= s.deadline;
      if (s.expired) s.warnings = [10, 5];
    }
    s.phase = 'finishing';
    this.stop();
    this.finishing = this.submit(s).finally(() => { this.finishing = undefined; });
    this.changed();
    return this.finishing;
  }

  private async submit(s: Session): Promise<void> {
    await this.save();
    for (const problem of this.roster) {
      if (this.disposed) return;
      if (s.results[problem.id]) continue;
      const answer = s.answers[problem.id];
      let outcome = { verdict: 'Unanswered', score: 0, passedCount: 0, totalCount: problem.tests.length };
      if (!answer?.code.trim()) {
        s.results[problem.id] = 'Unanswered · 0/100';
      } else {
        try {
          const result = await this.judge(answer.language, answer.code, problem.tests,
            { signal: this.controller.signal, timeLimitMs: problem.timeLimitMs,
              memoryLimitMb: problem.memoryLimitMb, outputLimitBytes: problem.outputLimitBytes });
          if (this.disposed) return;
          outcome = result;
          s.results[problem.id] = `${result.verdict} · ${result.score}/${result.maxScore}`;
        } catch {
          if (this.disposed) return;
          s.results[problem.id] = 'Submission failed';
          outcome.verdict = 'Submission failed';
        }
      }
      await recordAttempt(this.storage, 'finish', problem, 'exam', answer?.language ?? '—', outcome);
      await this.save();
    }
    if (this.disposed) return;
    await this.restoreSettings();
    try {
      await this.zenCommand(s.expired ? 'expiry' : 'finish', 'workbench.action.exitZenMode');
    } catch (error) {
      void this.api.window.showErrorMessage('Could not exit Zen Mode: ' + String(error));
    }
    s.phase = 'finished';
    await this.save();
    this.changed();
  }

  private async restoreSettings(): Promise<void> {
    const config = this.api.workspace.getConfiguration();
    const previous = this.session!.previous;
    const updates = await Promise.allSettled(Object.keys(restrictions).map(name =>
      config.update(name, previous[name], this.api.ConfigurationTarget.Workspace)));
    const failed = updates.find(result => result.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
  }

  private save() { return this.storage.update(key, this.session); }

  private stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.focus?.dispose();
    this.focus = undefined;
  }

  dispose() {
    this.disposed = true;
    this.stop();
    this.controller.abort();
  }
}
