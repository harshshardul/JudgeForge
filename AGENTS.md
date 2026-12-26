# TCS NQT Practice IDE

Use [SPEC.md](SPEC.md) for requirements and [PROGRESS.md](PROGRESS.md) for milestone status. Check the implementation and test results before marking a milestone complete.

## Development

- Keep the VS Code extension offline-capable on Windows. Use strict TypeScript and keep dependencies minimal.
- Register commands in `src/extension.ts`. Keep compilation and process management in `src/runner.ts`, scoring in `src/judge.ts`, and shared interfaces in `src/types.ts`.
- Keep exam settings scoped to the current workspace. Restore the user's previous settings when the exam ends.
- Keep hidden inputs and expected outputs out of the webview, console, and reports. Generate large cases with seeded scripts and reference solutions. Cross-check greedy and dynamic programming solutions against brute force.

## Verification

- Run `npm.cmd run compile` to build and `npm.cmd test` to compile and run the Node.js tests on Windows.
- For runner changes, verify timeout and cancellation clean up the process tree. Check output limits and missing-tool diagnostics. Test C and C++ separately when changing compiler support.
- If sandbox restrictions affect process cleanup or compilation, report the failure and verify with normal Windows permissions when authorized.
- For UI changes, exercise the affected commands in a VS Code Extension Development Host and record any unverified behavior.

## Progress

Update `PROGRESS.md` after a milestone or a significant change in status. Record what works, what was verified, and what remains open.
