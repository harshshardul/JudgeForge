import { defaultTimeLimit, prepareProgram, RuntimeOptions, runCustomInput } from './runner';
import { JudgeOptions, JudgeResult, TestCase, TestResult, Verdict } from './types';

export function normalizeOutput(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n+$/g, '');
}

export function outputsMatch(actual: string, expected: string): boolean {
  return normalizeOutput(actual) === normalizeOutput(expected);
}

export async function judgeSubmission(
  language: Parameters<typeof prepareProgram>[0],
  code: string,
  tests: TestCase[],
  options: JudgeOptions & RuntimeOptions = {}
): Promise<JudgeResult> {
  const maxScore = options.maxScore ?? 100;
  const program = await prepareProgram(language, code, options);

  try {
    if (!program.ok) {
      return {
        verdict: 'Compile Error',
        score: 0,
        maxScore,
        passedCount: 0,
        totalCount: tests.length,
        totalTimeMs: 0,
        compileOutput: program.compileOutput,
        missingToolHelp: program.missingToolHelp,
        results: [],
      };
    }

    const results: TestResult[] = [];
    let totalTimeMs = 0;

    for (let i = 0; i < tests.length; i++) {
      if (options.signal?.aborted) break;

      const tc = tests[i];
      const weight = tc.weight ?? 1;
      const isHidden = Boolean(tc.isHidden);
      const exec = await program.run(tc.input, options);
      totalTimeMs += exec.timeMs;

      let verdict: Verdict;
      let message: string | undefined;

      if (exec.timedOut) {
        verdict = 'Time Limit Exceeded';
        message = `Time limit exceeded (${options.timeLimitMs ?? defaultTimeLimit(language)} ms)`;
      } else if (exec.outputLimitExceeded) {
        verdict = 'Runtime Error';
        message = 'Output limit exceeded';
      } else if (exec.aborted) {
        verdict = 'Runtime Error';
        message = 'Execution aborted';
      } else if (exec.error || exec.exitCode !== 0) {
        verdict = 'Runtime Error';
        message = exec.error ?? `Exited with code ${exec.exitCode}`;
      } else if (outputsMatch(exec.stdout, tc.expectedOutput)) {
        verdict = 'Passed';
      } else {
        verdict = 'Wrong Answer';
      }

      const earnedWeight = verdict === 'Passed' ? weight : 0;
      const result: TestResult & { elapsedMs: number } = {
        index: i,
        isHidden,
        verdict,
        timeMs: exec.timeMs,
        elapsedMs: exec.timeMs,
        weight,
        earnedWeight,
        ...(message ? { message } : {}),
      };

      if (!isHidden) {
        result.input = tc.input;
        result.expectedOutput = tc.expectedOutput;
        result.actualOutput = exec.stdout;
        if (exec.stderr) result.stderr = sanitizeStderr(exec.stderr);
      } else if (!exec.outputLimitExceeded) {
        delete result.message;
      }

      results.push(result);
    }

    const totalWeight = tests.reduce((sum, tc) => sum + (tc.weight ?? 1), 0);
    const earnedWeight = results.reduce((sum, r) => sum + r.earnedWeight, 0);
    const passedCount = results.filter((r) => r.verdict === 'Passed').length;
    const score =
      totalWeight > 0 ? Math.round((earnedWeight / totalWeight) * maxScore * 100) / 100 : 0;

    const firstFailure = results.find((r) => r.verdict !== 'Passed');
    const incomplete = results.length < tests.length;
    const overallVerdict: Verdict = firstFailure
      ? firstFailure.verdict
      : incomplete
        ? 'Runtime Error'
        : 'Passed';

    return {
      verdict: overallVerdict,
      score,
      maxScore,
      passedCount,
      totalCount: tests.length,
      totalTimeMs,
      results,
    };
  } finally {
    program.cleanup();
  }
}

function sanitizeStderr(text: string): string {
  return text.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, ' ').slice(0, 500);
}

function practiceVerdict(verdict: Verdict, message?: string) {
  switch (verdict) {
    case 'Passed': return 'AC';
    case 'Wrong Answer': return 'WA';
    case 'Time Limit Exceeded': return 'TLE';
    case 'Compile Error': return 'CE';
    default: return message === 'Output limit exceeded' ? 'OLE' : 'RE';
  }
}

export async function judgePractice(...args: Parameters<typeof judgeSubmission>) {
  const result = await judgeSubmission(...args);
  const results = result.results.map(test => {
    const verdict = practiceVerdict(test.verdict, test.message);
    const summary = { index: test.index, isHidden: test.isHidden, verdict, elapsedMs: test.timeMs };
    return test.isHidden ? summary : { ...test, ...summary };
  });
  const failure = results.find(test => test.verdict !== 'AC');
  return { ...result, results, elapsedMs: result.totalTimeMs,
    verdict: failure?.verdict ?? practiceVerdict(result.verdict) };
}

export async function judgeCustom(...args: Parameters<typeof runCustomInput>) {
  const result = await runCustomInput(...args);
  const verdict = result.compileError ? 'CE' : result.outputLimitExceeded ? 'OLE' :
    result.timedOut ? 'TLE' : result.error || result.exitCode !== 0 ? 'RE' : 'AC';
  return { ...result, verdict, elapsedMs: result.timeMs,
    stderr: result.compileError ? result.stderr : sanitizeStderr(result.stderr) };
}
