# Build Your Own Question Bank

Start with one JSON file for Practice. Add a second file, called an **overlay**, when you want to grade against hidden cases. A club can share the same questions and samples all week, then load the overlay on lab machines for a timed mock OA.

Keep personal packs and grading files outside this repository. Use a separate, trusted practice workspace for the steps below.

## Try one problem

Save this base pack as `practice.json`. With `sampleOnly` set to `true`, students can submit against the sample in Practice. The problem stays out of Mock Exam until it has hidden tests.

```json
[
  {
    "id": "club-spare-seats",
    "title": "Spare Seats",
    "statement": "A lab has C seats and S students. Find the number of empty seats.",
    "inputFormat": "One line with two integers C and S, where 0 <= S <= C <= 1000.",
    "outputFormat": "Print the number of empty seats.",
    "samples": [{ "input": "30 24\n", "output": "6\n" }],
    "sampleOnly": true
  }
]
```

Save this matching overlay as `grading.json`. These illustrative cases check a full lab and an empty lab. Use fresh cases for a club assessment.

```json
{
  "club-spare-seats": {
    "hiddenTests": [
      { "input": "30 30\n", "output": "0\n" },
      { "input": "1000 0\n", "output": "1000\n" }
    ]
  }
}
```

## Load, grade and reset

1. Run **JudgeForge: Load Problem Pack** and select `practice.json` alone. Run **JudgeForge: Open Practice** and find **Spare Seats** alongside the built-in problems.
2. Load `practice.json` again and select `grading.json` as its overlay. JudgeForge matches the ID and sets `sampleOnly` to `false` in memory. Submissions now use the sample and both hidden cases. To include the problem in a new Mock Exam, run **JudgeForge: Start or Resume Exam**.
3. To clear both custom paths, run **JudgeForge: Reset to Built-in Problems** (`judgeforge.clearProblemPack`).

You can also set the paths in the practice workspace's `.vscode/settings.json`. Both settings accept absolute paths or paths relative to the first workspace folder. They default to empty strings. Omit the overlay setting or leave it empty for the base pack alone.

```json
{
  "judgeforge.problemPackPath": "practice.json",
  "judgeforge.problemPackOverlayPath": "grading.json"
}
```

**For clubs and instructors** — Keep the overlay with the organizer until grading time. You can reuse the handout and rotate the grading cases without editing the questions. JudgeForge masks hidden case details in the panel and reports. Anyone with access to the overlay file can still read it.

## Custom pack reference

Save UTF-8 JSON. A leading byte order mark is accepted. The base file can be a nonempty array of problem objects, an object with a nonempty `problems` array, or a single problem object with an `id`. A `problems` array takes precedence over a top-level `id`.

| Problem field | Type | Required | Rules |
|---|---|---|---|
| `id` | string | Yes | Match `^[a-zA-Z0-9][a-zA-Z0-9_-]*$`. IDs are case-sensitive and must be unique across built-in, local and custom problems. Names owned by `Object.prototype`, such as `constructor` and `toString`, are reserved. |
| `title`, `statement`, `inputFormat`, `outputFormat` | string each | Yes, all four | Each must contain at least one non-whitespace character. |
| `samples` | array of case objects | Yes | Include at least one case, even for graded problems. |
| `sampleOnly` | boolean | Conditional | Set to `true` to allow a problem without hidden tests. If omitted or `false`, hidden tests must come from the base or overlay. |
| `hiddenTests` | array of case objects | Conditional | If present, the array must be nonempty. Omit it from a `sampleOnly: true` base entry. |
| `tier`, `topic`, `difficulty`, `constraints`, `explanation` | string each | No | Each is optional and may be empty. |
| `timeLimitMs`, `outputLimitBytes`, `memoryLimitMb` | integer each | No | Each must be between 1 and 2147483647 inclusive. They limit runtime in milliseconds, output in bytes and Java heap in MB, respectively. |

Every case in `samples` or `hiddenTests` must be an object with two required strings, `input` (stdin) and `output` (expected stdout). Empty strings are valid. Use `\n` for a newline inside a JSON string. Quote numeric outputs too. The loader ignores unrecognized fields, so check spelling carefully.

### Choosing how to grade

| Base entry | Matching overlay | Result |
|---|---|---|
| `sampleOnly: true`, no inline tests beyond samples | None or limits only | Sample-only Practice |
| `sampleOnly: true`, no inline tests beyond samples | Valid `hiddenTests` | Graded Practice and Mock Exam eligibility |
| `sampleOnly` omitted or `false`, inline `hiddenTests` | Optional | Graded Practice and Mock Exam eligibility |
| `sampleOnly` omitted or `false`, no inline `hiddenTests` | Valid `hiddenTests` required | Graded Practice and Mock Exam eligibility |

In a custom base entry, `sampleOnly: true` declares a samples-only handout. Inline `hiddenTests` contradict that declaration, so the loader rejects the entry before applying an overlay. For a self-contained graded pack, remove the flag or set it to `false` and include the cases inline.

An overlay must be an object keyed by exact IDs from its base file. It can cover a subset of problems. Each value must be an object. All four supported fields are optional.

- `hiddenTests` replaces the **entire** inline hidden array. If omitted, the inline cases stay in effect. Samples always come from the base.
- `timeLimitMs`, `outputLimitBytes` and `memoryLimitMb` override only the limits supplied, using the same integer bounds as the base. A limits-only overlay cannot promote a sample-only problem.

The loader checks inline cases and limits before applying overrides. Fix invalid values in the base file even when the overlay replaces them.

## Troubleshooting

If any custom entry or overlay key fails validation, JudgeForge skips the whole custom pack. Fix the reported ID or zero-based index and reload both files.

| Message or symptom | Quick fix |
|---|---|
| `cannot read file` or `invalid JSON` | Check the path and file access. Use UTF-8, double quotes and escaped newlines. Remove comments and trailing commas. |
| `pack is empty`, `pack.problems must be an array` or `must be an object` | Check the outer format. Include at least one problem. Use objects for problems, cases, the overlay and each overlay entry. |
| `id must be a safe identifier` or `duplicate id` | Start with an ASCII letter or digit, use a unique prefix such as `club-` and update the overlay key too. |
| `must be nonempty text`, `must be text` or `sampleOnly must be boolean` | Fill all required text fields, quote optional text and use the JSON literals `true` or `false`. |
| `must be a nonempty array` or `must be a string` | Supply at least one case per declared array. Check both `input` and `output` at the reported index. |
| `sampleOnly conflicts with hiddenTests` | Move hidden cases to an overlay or remove the samples-only flag. |
| `hiddenTests required unless sampleOnly is true` | Supply hidden cases in either file or mark the base entry sample-only. |
| `overlay id missing from pack` or `problemPackOverlayPath requires problemPackPath` | Select the matching base pack and check each ID, including capitalization. |
| A limit fails validation | Use an unquoted integer from 1 through 2147483647 in each file that sets it. |

## AI prompt for drafting original questions

Only use problems you have the rights to share.

```text
Create [count] original JudgeForge questions about [topic] at [difficulty].
Return two separate JSON blocks. The first is an array of objects with a
unique id starting with club- followed by lowercase letters and digits,
nonempty strings title, statement, inputFormat and outputFormat, a topic
string, sampleOnly set to true, and a nonempty samples array. Omit hiddenTests.
The second is an object keyed by those exact IDs. Each value is an object
with a nonempty hiddenTests array covering boundaries and typical inputs.
Each case in either file must have string fields input and output with
escaped newlines. Specify all bounds and check every expected output.
```

Run a reference solution against every case before sharing the pack.

## Maintaining the built-in problems

The 12 original starters are MIT-licensed. Run `python scripts/generate-problems.py` from the repository root to regenerate them. Use `python scripts/generate-problems.py --check` to compare exact bytes, verify samples and run seeded brute-force checks without writing files.

The loader also recognizes optional `problems/local-pack.json` and `problems/local-overlay.json` before loading a custom pack. This local mode infers sample-only status from the absence of hidden tests and accepts inline hidden cases even if the flag is true. The stricter custom pack rules above apply to files selected through the command or settings.

For contributions, include original MIT-licensed tasks, reference solvers, seeded cases and sample checks. Cross-check greedy, dynamic programming and graph solutions against brute force. Run the generator check before submitting and keep private classroom data outside the repository.
