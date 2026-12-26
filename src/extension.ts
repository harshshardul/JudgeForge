import * as vscode from 'vscode';
import { checkAllTools } from './runner';
import { ProblemPanel } from './panel';
import { Exam } from './exam';

export function activate(context: vscode.ExtensionContext): void {
  let problemPanel: ProblemPanel | undefined;
  const exam = new Exam(vscode, context.workspaceState, () => problemPanel?.refreshExam());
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
