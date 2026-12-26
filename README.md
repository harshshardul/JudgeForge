# JudgeForge

Practice coding problems and take timed mock exams offline in VS Code.

[![CI](https://github.com/harshshardul/JudgeForge/actions/workflows/ci.yml/badge.svg)](https://github.com/harshshardul/JudgeForge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Version 1.0.0](https://img.shields.io/badge/version-1.0.0-137b65.svg)](CHANGELOG.md)

JudgeForge is an independent, MIT-licensed open-source project. It ships with **12 original problems and 72 verified hidden tests** across three difficulty tiers. The seeded generator checks sample answers, compares generated files byte for byte and cross-checks selected reference solvers against brute force.

## Quick start

1. Use VS Code 1.85 or later within the 1.x series. For a local build, install Node.js 22 and Python 3, run `npm install` and `npm run compile`, then press F5 to launch an Extension Development Host.
2. Install the toolchain for your language and make its executables available on PATH. Run **JudgeForge: Check Compilers & Runtimes** from the Command Palette.
3. Open a trusted workspace and choose **JudgeForge: Open Practice**. Select a problem and language, write a solution and run the samples.
4. Choose **Submit** to grade the solution and record the attempt. Open **Report / History** to review results.

| Language | Local toolchain |
|---|---|
| Python | Python 3 |
| C | GCC (`gcc`) |
| C++ | G++ (`g++`) |
| Java | JDK with `javac` and `java` |

**Run only code you trust.** Submissions execute locally with your account permissions and can access files, the network and other processes. Timeouts, output caps and the Java heap limit provide resource controls. This release has no OS sandbox. See the [security policy](SECURITY.md).

## Features

- **Practice** — Filter by topic, navigate numbered `#N` problems and track solved checkboxes. Drafts persist by problem and language. Use a stopwatch or countdown.
- **Output comparisons** — Inspect line-level differences for failed samples or provide expected output for a custom run. The panel marks blank lines and trailing whitespace, limits diffs to 40 lines and caps visible failure stderr snippets at 240 characters.
- **Local judge** — Compile or run Python, C, C++ and Java with strict timeouts, per-stream byte caps and a configurable Java heap cap. Practice verdicts include AC, WA, TLE, OLE, RE and CE.
- **Hidden tests** — The panel and reports mask hidden inputs, expected outputs, raw stdout, stderr and diffs. Local JSON files remain readable on disk.
- **Mock Exam** — Work against a shared deadline with a fixed roster of graded problems. Resume saved answers and review results after finishing.
- **Reports** — Keep the latest 200 attempts per workspace. Review best scores, timer readings and topics ranked by lowest acceptance rate. Sample-only scores have their own summary. Clearing history preserves drafts and solved status.
- **Custom packs** — Load JSON problems and an optional hidden-test overlay. An overlay can promote a sample-only problem to graded Practice and Mock Exam eligibility. See the [pack authoring guide](problems/README.md).

## Screenshots

- TODO `docs/screenshots/practice.png` showing the topic filter, timer and sample diff.
- TODO `docs/screenshots/history.png` showing Report / History with public sample data.

## Commands and workspace settings

| Command ID | Command Palette | Action |
|---|---|
| `judgeforge.openPractice` | JudgeForge: Open Practice | Open the problem panel. |
| `judgeforge.checkTools` | JudgeForge: Check Compilers & Runtimes | Check local tool availability. |
| `judgeforge.startExam` | JudgeForge: Start or Resume Exam | Start a timed session or resume one. |
| `judgeforge.finishExam` | JudgeForge: Finish Exam | Grade saved answers and end the session. |
| `judgeforge.loadProblemPack` | JudgeForge: Load Problem Pack | Choose a JSON pack and optional overlay. |
| `judgeforge.clearProblemPack` | JudgeForge: Reset to Built-in Problems | Clear the external pack settings. |

| Setting | Default | Purpose |
|---|---|---|
| `judgeforge.examDurationMinutes` | `90` | Shared exam duration from 1 to 1440 minutes. |
| `judgeforge.problemPackPath` | Empty | Absolute or workspace-relative JSON pack path. |
| `judgeforge.problemPackOverlayPath` | Empty | Optional JSON overlay path. |

## Workflow

```mermaid
flowchart LR
    A[Choose a pack] --> B[Open Practice]
    B --> C[Run samples or custom input]
    C --> D[Submit]
    A --> E[Start or resume exam]
    E --> F[Save answers]
    F --> G[Finish exam]
    D --> H[Report / History]
    G --> H
```

## Local packaging

Run `npm run package` to compile and build a VSIX. Use **Extensions: Install from VSIX...** to install it. See the [contribution guide](CONTRIBUTING.md) for verification steps.

## Roadmap

Planned for **v1.x**

- Docker sandboxed execution.
- Publication on VS Code Marketplace and Open VSX.

[Changelog](CHANGELOG.md) · [MIT license](LICENSE)
