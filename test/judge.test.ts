import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execProcess, checkLanguageTool, detectJavaClassName, runCustomInput } from '../src/runner';
import { judgeSubmission, normalizeOutput, outputsMatch } from '../src/judge';

describe('output normalization', () => {
  it('normalizes CRLF, trailing spaces, and trailing newlines', () => {
    assert.equal(normalizeOutput('1 2 \r\n3 4\t\r\n\n'), '1 2\n3 4');
    assert.equal(outputsMatch('42 \r\n', '42\n'), true);
    assert.equal(outputsMatch('1  2\n', '1 2\n'), false);
  });
});

describe('Java class name detection', () => {
  it('detects public class or fallback class name ignoring comments', () => {
    assert.equal(
      detectJavaClassName('// public class Fake\npublic class Solution { public static void main(String[] a){} }'),
      'Solution'
    );
    assert.equal(detectJavaClassName('class Helper {}'), 'Helper');
    assert.equal(detectJavaClassName('int x = 1;'), 'Main');
  });
});

describe('Python runner & judge', () => {
  it('passes sample and hidden tests with full score', async () => {
    const code = `import sys\na, b = map(int, sys.stdin.read().split())\nprint(a + b)\n`;
    const res = await judgeSubmission(
      'python',
      code,
      [
        { input: '2 3\n', expectedOutput: '5\n', isHidden: false },
        { input: '10 20\n', expectedOutput: '30\n', isHidden: true },
      ],
      { maxScore: 100 }
    );
    assert.equal(res.verdict, 'Passed');
    assert.equal(res.score, 100);
    assert.equal(res.passedCount, 2);
    assert.equal(res.results[0].actualOutput?.trim(), '5');
    assert.equal(res.results[1].actualOutput, undefined);
  });

  it('computes weighted partial score and hides hidden I/O details', async () => {
    const code = `n = int(input())\nprint(n * 2 if n != 3 else 999)\n`;
    const res = await judgeSubmission(
      'python',
      code,
      [
        { input: '2\n', expectedOutput: '4\n', isHidden: true, weight: 1 },
        { input: '3\n', expectedOutput: '6\n', isHidden: true, weight: 2 },
        { input: '5\n', expectedOutput: '10\n', isHidden: true, weight: 1 },
      ],
      { maxScore: 100 }
    );
    assert.equal(res.verdict, 'Wrong Answer');
    assert.equal(res.passedCount, 2);
    assert.equal(res.score, 50);
    assert.equal(res.results[1].verdict, 'Wrong Answer');
    assert.equal(res.results[1].input, undefined);
    assert.equal(res.results[1].expectedOutput, undefined);
  });

  it('handles runtime error and EPIPE when child ignores large stdin', async () => {
    const code = `raise ValueError("boom")\n`;
    const bigStdin = '1234567890\n'.repeat(20000);
    const res = await judgeSubmission(
      'python',
      code,
      [{ input: bigStdin, expectedOutput: '0\n', isHidden: false }],
      {}
    );
    assert.equal(res.verdict, 'Runtime Error');
    assert.equal(res.score, 0);
    assert.match(res.results[0].stderr ?? '', /ValueError: boom/);
  });

  it('enforces TLE and cleans up child process tree', async () => {
    const pidFile = path.join(os.tmpdir(), `judgeforge-grandchild-${Date.now()}.pid`);
    const code = [
      'import subprocess, sys, time',
      `p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])`,
      `open(${JSON.stringify(pidFile)}, "w").write(str(p.pid))`,
      'while True: time.sleep(0.05)',
    ].join('\n');

    try {
      const res = await judgeSubmission(
        'python',
        code,
        [{ input: '', expectedOutput: '', isHidden: true }],
        { timeLimitMs: 300 }
      );
      assert.equal(res.verdict, 'Time Limit Exceeded');
      assert.ok(res.results[0].timeMs < 2500);

      // Verify grandchild was also killed by process tree cleanup.
      if (fs.existsSync(pidFile)) {
        const grandchildPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
        await new Promise((r) => setTimeout(r, 150));
        let alive = true;
        try {
          process.kill(grandchildPid, 0);
        } catch {
          alive = false;
        }
        assert.equal(alive, false, 'grandchild process should be terminated');
      }
    } finally {
      fs.rmSync(pidFile, { force: true });
    }
  });

  it('enforces stdout output limit and terminates runaway output', async () => {
    const code = `while True:\n    print("X" * 512)\n`;
    const res = await judgeSubmission(
      'python',
      code,
      [{ input: '', expectedOutput: 'X', isHidden: false }],
      { maxOutputBytes: 4096, timeLimitMs: 3000 }
    );
    assert.equal(res.verdict, 'Runtime Error');
    assert.match(res.results[0].message ?? '', /Output limit exceeded/);
    assert.ok((res.results[0].actualOutput?.length ?? 0) <= 4096);
  });

  it('supports runCustomInput and AbortSignal cancellation', async () => {
    const okRun = await runCustomInput('python', 'print(input().upper())', 'hello\n');
    assert.equal(normalizeOutput(okRun.stdout), 'HELLO');

    const controller = new AbortController();
    setTimeout(() => controller.abort(), 150);
    const abortedRun = await runCustomInput('python', 'import time\ntime.sleep(10)', '', {
      timeLimitMs: 5000,
      signal: controller.signal,
    });
    assert.equal(abortedRun.aborted, true);
    assert.ok(abortedRun.timeMs < 2000);
  });
});

describe('Java runner & judge', () => {
  it('compiles and runs Java with custom public class name, and catches compile errors', async () => {
    const javaCheck = await checkLanguageTool('java');
    if (!javaCheck.available) return;

    const okCode = `
import java.util.*;
public class Solution {
  public static void main(String[] args) {
    Scanner sc = new Scanner(System.in);
    int a = sc.nextInt(), b = sc.nextInt();
    System.out.println(a * b);
  }
}`;
    const passRes = await judgeSubmission('java', okCode, [
      { input: '6 7\n', expectedOutput: '42\n', isHidden: false },
    ], { timeLimitMs: 4000 });
    assert.equal(passRes.verdict, 'Passed');
    assert.equal(passRes.score, 100);

    const badCode = `public class Solution { broken syntax }`;
    const errRes = await judgeSubmission('java', badCode, [
      { input: '1\n', expectedOutput: '1\n', isHidden: false },
    ]);
    assert.equal(errRes.verdict, 'Compile Error');
    assert.equal(errRes.score, 0);
    assert.ok((errRes.compileOutput?.length ?? 0) > 0);
  });
});

describe('Missing compiler help & C/C++ check', () => {
  it('returns actionable Windows help when compiler/runtime is missing', async () => {
    for (const lang of ['python', 'cpp', 'c', 'java'] as const) {
      const missingRes = await judgeSubmission(
        lang,
        'print(1)',
        [{ input: '', expectedOutput: '1', isHidden: false }],
        { toolOverrides: { [lang]: 'nonexistent-tool-xyz-999' } }
      );
      assert.equal(missingRes.verdict, 'Compile Error');
      assert.equal(missingRes.score, 0);
      assert.ok(missingRes.missingToolHelp && missingRes.missingToolHelp.length > 20);
    }
  });

  it('gracefully handles C/C++ availability check and runs if compiler works', async () => {
    const cppCheck = await checkLanguageTool('cpp');
    if (!cppCheck.available) {
      assert.ok(cppCheck.help && cppCheck.help.includes('MinGW-w64'));
      return;
    }
    const cppCode = `#include <iostream>\nint main(){ int a,b; std::cin>>a>>b; std::cout<<(a+b)<<"\\n"; }`;
    const res = await judgeSubmission('cpp', cppCode, [
      { input: '11 31\n', expectedOutput: '42\n', isHidden: false },
    ]);
    assert.equal(res.verdict, 'Passed');
    assert.equal(res.score, 100);
  });
});

describe('temp dir cleanup', () => {
  it('execProcess handles nonexistent executable cleanly', async () => {
    const res = await execProcess('definitely-missing-exe-12345', [], { cwd: os.tmpdir() });
    assert.ok(res.error);
    assert.equal(res.exitCode, null);
  });
});
