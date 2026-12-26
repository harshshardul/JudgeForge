# Contributing

Install VS Code, Node.js 22 and Python 3. Run `npm ci` and `npm run compile`.
Open the project in VS Code and press F5 to launch an Extension Development Host.
Use the JudgeForge commands in the Command Palette to check your local tools
and open Practice Mode.

Before opening a pull request, run the targeted tests used by CI.

```sh
python scripts/generate-problems.py --check
node --test --test-skip-pattern="cleans up child process tree|gracefully handles C/C[+][+]" out/test/exam.test.js out/test/judge.test.js out/test/panel.test.js out/test/strict-judge.test.js out/test/problems.test.js out/test/report.test.js
```

Describe the change, platforms tested, results and any gaps in the PR.
Exercise affected commands in the development host for UI changes. For runner
changes, verify timeouts, cancellation, process cleanup, output limits and
missing-tool diagnostics. Test C and C++ separately for compiler changes.

Submit only original problem statements. **Never submit copyrighted third-party
problem statements.** Keep private packs, hidden inputs and expected outputs
out of PRs, logs and screenshots. Local practice files belong in
`problems/local-pack.json` and `problems/local-overlay.json`.
