import * as vscode from 'vscode';
import { checkAllTools } from './runner';
import { ProblemPanel } from './panel';
import { Exam } from './exam';
import { resolve } from 'node:path';
import { loadProblems, setProblems } from './problems';

export function activate(context: vscode.ExtensionContext): void {
  let problemPanel: ProblemPanel | undefined;
  const packKey = 'problemPackPath';
  const overlayKey = 'problemPackOverlayPath';
  const config = () => vscode.workspace.getConfiguration('judgeforge');
  const path = (key: string) => {
    const value = config().get<string>(key, '');
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    return value && root ? resolve(root, value) : value;
  };
  const formatErrors = (errors: string[]) => {
    const remaining = errors.length - 5;
    return errors.slice(0, 5).join('; ') + (remaining > 0 ? ` (+${remaining} more)` : '');
  };
  const reload = () => {
    const bank = loadProblems(path(packKey), path(overlayKey));
    setProblems(bank);
    problemPanel?.refreshProblems();
    if (bank.errors.length) void vscode.window.showErrorMessage(formatErrors(bank.errors));
  };
  reload();
  const exam = new Exam(vscode, context.workspaceState, () => problemPanel?.refreshExam());
  let updating = false;
  const change = async (clear: boolean) => {
    if (exam.running || updating) {
      void vscode.window.showWarningMessage('Finish the exam or pending pack update first.');
      return;
    }
    updating = true;
    try {
      const pick = async (title: string) => (await vscode.window.showOpenDialog({
        title, filters: { JSON: ['json'] }, canSelectMany: false,
      }))?.[0]?.fsPath;
      const pack = clear ? undefined : await pick('Select problem pack');
      if (!clear && !pack) return;
      let overlay: string | undefined;
      if (pack) {
        const choice = await vscode.window.showQuickPick(['Use overlay', 'No overlay'], {
          title: 'Hidden-test overlay',
          placeHolder: 'Attach a separate hidden-test overlay JSON file?',
        });
        if (!choice) return;
        if (choice === 'Use overlay') {
          overlay = await pick('Select hidden-test overlay');
          if (!overlay) return;
        }
      }
      const bank = loadProblems(pack, overlay);
      const summary = `Loaded ${bank.loaded}, skipped ${bank.skipped} custom problems.`;
      if (pack && !bank.loaded) {
        void vscode.window.showErrorMessage(summary + ' ' + formatErrors(bank.errors));
        return;
      }
      if (bank.errors.length) void vscode.window.showWarningMessage(formatErrors(bank.errors));
      if (exam.running) return;
      const target = vscode.ConfigurationTarget.Workspace;
      await config().update(packKey, pack, target);
      await config().update(overlayKey, overlay, target);
      setProblems(bank);
      problemPanel?.refreshProblems();
      void vscode.window.showInformationMessage(clear ? 'Restored built-in problems.' : summary);
    } catch (error) {
      void vscode.window.showErrorMessage(String(error));
    } finally {
      updating = false;
    }
  };
  context.subscriptions.push(
    vscode.commands.registerCommand('judgeforge.loadProblemPack', () => change(false)),
    vscode.commands.registerCommand('judgeforge.clearProblemPack', () => change(true)),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (!updating && !exam.running && (event.affectsConfiguration('judgeforge.' + packKey) ||
          event.affectsConfiguration('judgeforge.' + overlayKey))) reload();
    }),
  );
  const open = () => {
    if (problemPanel && !exam.running && problemPanel.examFinished) problemPanel.dispose();
    if (problemPanel) {
      problemPanel.reveal();
      return;
    }
    problemPanel = new ProblemPanel(context.workspaceState, () => {
      problemPanel = undefined;
    }, exam.running ? exam : undefined);
  };
  const openCmd = vscode.commands.registerCommand('judgeforge.openPractice', open);
  const start = vscode.commands.registerCommand('judgeforge.startExam', async () => {
    if (updating) return;
    if (!exam.running) reload();
    let created: ProblemPanel | undefined;
    try {
      await exam.start(async fresh => {
        if (fresh) problemPanel?.dispose();
        open();
        if (fresh) created = problemPanel;
        return problemPanel?.whenActive() ?? false;
      });
    } catch (error) {
      if (!exam.view) created?.dispose();
      void vscode.window.showErrorMessage(String(error));
    }
  });
  const finish = vscode.commands.registerCommand('judgeforge.finishExam', async () => {
    if (!exam.running) return;
    open();
    await exam.finish();
  });
  if (exam.running) {
    const recovery = exam.resume();
    open();
    void recovery.catch(error => vscode.window.showErrorMessage(String(error)));
  }
  const checkCmd = vscode.commands.registerCommand('judgeforge.checkTools', async () => {
    const tools = await checkAllTools();
    const summary = tools
      .map((t) => `${t.language}: ${t.available ? t.version ?? 'OK' : 'MISSING'}`)
      .join(' | ');
    vscode.window.showInformationMessage(`JudgeForge Tools — ${summary}`);
  });

  context.subscriptions.push(checkCmd, openCmd, start, finish, exam, {
    dispose: () => problemPanel?.dispose(),
  });
}

export function deactivate(): void {}
