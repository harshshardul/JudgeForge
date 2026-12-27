# JudgeForge

Prepare for campus placements, coding rounds, and timed online assessments (OAs) in VS Code. Start with **12 original problems** across three difficulty tiers or bring your own question bank.

[![CI](https://github.com/harshshardul/JudgeForge/actions/workflows/ci.yml/badge.svg)](https://github.com/harshshardul/JudgeForge/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Version 1.0.0](https://img.shields.io/badge/version-1.0.0-137b65.svg)](CHANGELOG.md)

## Built for Placement Prep

- **Grade offline.** Run Python, C, C++ or Java on your own machine. The built-in problems include 72 hidden tests.
- **Practice raw stdin and stdout.** Read the input, print only the requested output and try your own edge cases without switching to a web editor.
- **Rehearse a timed round.** Mock Exam uses one shared countdown, tracks focus switches and keeps exam history separate from Practice results.
- **Decide what to practice next.** Check acceptance rates by topic in **Report / History**. Compare failed samples or custom output line by line, including trailing whitespace.
- **Keep hidden cases masked.** The panel and reports omit hidden inputs, expected output, stdout, stderr and diffs. The underlying files are readable on disk.

**[Build Your Own Question Bank](problems/README.md)** — Share a practice pack with your club and add a separate file of grading cases for a mock OA.

Download the [Campus Monk TCS NQT practice bank](question-banks/TCS-NQT-Campus-Monk-100.json) and select it with **JudgeForge: Load Problem Pack**. Skip the optional overlay to practise all 100 questions against their samples.

## 5-Minute Quick Setup

Use VS Code 1.85.0 or later in the 1.x series. Setup time depends on which language tools you already have.

### Students (no build)

1. Download `judgeforge-1.0.0.vsix` from [GitHub Releases](https://github.com/harshshardul/JudgeForge/releases).
2. Open the Command Palette, choose **Extensions: Install from VSIX...** and select the downloaded file.
3. Install the toolchain for your language from the table below. Make its executables available on `PATH` and restart VS Code if you changed `PATH`.
4. Run **JudgeForge: Check Compilers & Runtimes** from the Command Palette to confirm VS Code can find your tools.
5. Open a trusted workspace and run **JudgeForge: Open Practice**. Pick a problem and language, write your solution, then choose **Run samples** and **Submit**.

| Language | Local toolchain |
|---|---|
| Python | Python 3 |
| C | GCC (`gcc`) |
| C++ | G++ (`g++`) |
| Java | JDK with `javac` and `java` |

For a timed round, set `judgeforge.examDurationMinutes` in workspace settings before starting a new exam (default **90**, range **1–1440**). Run **JudgeForge: Start or Resume Exam**, then **JudgeForge: Finish Exam** to grade saved answers.

### Contributors (build from source)

With Node.js 22 and Python 3 installed, open the repository in VS Code. Run `npm install` and `npm run compile` from the repository root. Press **F5** to launch an Extension Development Host, then run **JudgeForge: Open Practice** there.

**Run only code you trust.** Submissions execute locally with your account permissions and can access files, the network and other processes. Timeouts, output caps and the Java heap limit provide resource controls. This release has no OS sandbox. See the [security policy](SECURITY.md).

## Practice and review

- **Choose a topic.** Filter numbered problems, track solved tasks and use a stopwatch or countdown. Drafts persist by problem and language.
- **Debug a mismatch.** For custom input, enable **Check custom output** and supply the expected text. Diffs mark blank lines and trailing whitespace across up to 40 lines. Visible failure messages show up to 240 characters of stderr.
- **Review a session.** The workspace retains the latest 200 attempts. Check best scores, timer readings and topics ranked by lowest acceptance rate. Sample-only scores have a separate summary. Clearing history preserves drafts and solved status.

## Screenshots

Planned screenshots cover the Practice timer and sample diff, plus a Report / History view using public sample data.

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

- Sandboxed execution for submissions.
- Distribution through extension registries.

[Changelog](CHANGELOG.md) · [MIT license](LICENSE)
