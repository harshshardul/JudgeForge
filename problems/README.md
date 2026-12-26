# JudgeForge problem packs

The 12 original starters are MIT-licensed. Run `python scripts/generate-problems.py` from the repository root to regenerate them. Use `python scripts/generate-problems.py --check` to compare exact bytes, verify samples and run seeded brute-force checks without writing files.

## Pack format

Save UTF-8 JSON as an array of problems, an object with a `problems` array, or a single problem object.

- Required strings are `id`, `title`, `statement`, `inputFormat` and `outputFormat`. Use unique IDs with letters, digits, hyphens and underscores, starting with a letter or digit. Avoid JavaScript object property names.
- `samples` is a nonempty array of objects with string `input` and `output` fields. Include the exact stdin and expected stdout, using escaped newlines.
- Use the same format for `hiddenTests`. At least one is required across the pack and overlay for each problem unless `sampleOnly` is true. Sample-only base entries are Practice-only and must omit inline hidden tests.
- An overlay with valid `hiddenTests` upgrades a `sampleOnly: true` base entry to graded (`sampleOnly: false`).
- Optional text fields include `tier`, `topic`, `difficulty`, `constraints` and `explanation`.
- Optional `timeLimitMs`, `outputLimitBytes` and `memoryLimitMb` accept integers from 1 through 2147483647. The memory limit applies to Java heap.
- An overlay is an object keyed by problem ID. Each value may override limits and replace the entire `hiddenTests` array. Keep private cases in a separate overlay when distributing a sample pack.

## Using and contributing packs

Choose **JudgeForge: Load Problem Pack** and select the pack and optional overlay. The workspace settings `judgeforge.problemPackPath` and `judgeforge.problemPackOverlayPath` accept absolute paths or paths relative to the first workspace folder. **JudgeForge: Reset to Built-in Problems** clears the custom paths.

The optional `local-pack.json` and `local-overlay.json` in this directory remain available. Legacy local entries without hidden tests default to Practice-only.

Teachers can share a pack and overlay separately. For a contribution, submit a pull request with original MIT-licensed tasks, reference solvers, seeded cases and sample checks. Include brute-force comparisons for greedy, DP and graph tasks. Run the generator check before submitting. Keep private classroom data out of the repository.
