import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { performance } from 'perf_hooks';
import { ExecutionResult, Language, RunOptions, ToolCheckResult } from './types';

export const DEFAULT_TIME_LIMIT_MS = 2000;
export const DEFAULT_COMPILE_TIMEOUT_MS = 15000;
export const DEFAULT_MAX_OUTPUT_BYTES = 64 * 1024;
export const DEFAULT_MEMORY_LIMIT_MB = 256;

export function defaultTimeLimit(language: Language): number {
  return language === 'c' || language === 'cpp' ? 1000 : DEFAULT_TIME_LIMIT_MS;
}

export type RuntimeOptions = RunOptions & { memoryLimitMb?: number; outputLimitBytes?: number };

interface ResolvedToolchain {
  runCmd: string;
  runPrefixArgs: string[];
  compileCmd?: string;
}

const MISSING_TOOL_HELP: Record<Language, string> = {
  python:
    'Python 3 not found on PATH. Install Python from https://www.python.org/downloads/ (check "Add python.exe to PATH") or run: winget install Python.Python.3.12',
  cpp:
    'C++ compiler (g++) not found or failed to launch. Install MinGW-w64 via MSYS2 (https://www.msys2.org/ -> pacman -S mingw-w64-ucrt-x86_64-gcc) or winget install BrechtSanders.WinLibs.POSIX.UCRT and add its bin folder to PATH.',
  c:
    'C compiler (gcc) not found or failed to launch. Install MinGW-w64 via MSYS2 (https://www.msys2.org/ -> pacman -S mingw-w64-ucrt-x86_64-gcc) or winget install BrechtSanders.WinLibs.POSIX.UCRT and add its bin folder to PATH.',
  java:
    'Java JDK (javac and java) not found on PATH. Install JDK 17+ (https://adoptium.net/ or winget install EclipseAdoptium.Temurin.21.JDK) and ensure its bin folder is on PATH.',
};

export function getMissingToolHelp(language: Language): string {
  return MISSING_TOOL_HELP[language];
}

export function detectJavaClassName(code: string): string {
  const stripped = code.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  const pub = /\bpublic\s+class\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(stripped);
  if (pub) return pub[1];
  const cls = /\bclass\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(stripped);
  return cls ? cls[1] : 'Main';
}

function killProcessTree(child: ChildProcess): void {
  const pid = child.pid;
  if (!pid) return;
  if (process.platform === 'win32') {
    const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    });
    const stopChild = () => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Process already exited.
      }
    };
    killer.on('error', stopChild);
    killer.on('exit', code => {
      if (code !== 0) stopChild();
    });
    return;
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // Process already exited.
  }
}

export function execProcess(
  command: string,
  args: string[],
  options: {
    cwd: string;
    stdin?: string;
    timeLimitMs?: number;
    maxOutputBytes?: number;
    signal?: AbortSignal;
  }
): Promise<ExecutionResult> {
  const timeLimitMs = options.timeLimitMs ?? DEFAULT_TIME_LIMIT_MS;
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const start = performance.now();

  return new Promise<ExecutionResult>((resolve) => {
    let settled = false;
    let timedOut = false;
    let outputLimitExceeded = false;
    let aborted = Boolean(options.signal?.aborted);
    let killIssued = false;
    let spawnError: string | undefined;

    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;

    const child = spawn(command, args, {
      cwd: options.cwd,
      env: { PATH: process.env.PATH, TEMP: options.cwd, TMP: options.cwd, TMPDIR: options.cwd },
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let timeoutTimer: NodeJS.Timeout | undefined;
    let killFallbackTimer: NodeJS.Timeout | undefined;

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (killFallbackTimer) clearTimeout(killFallbackTimer);
      options.signal?.removeEventListener('abort', onAbort);

      resolve({
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
        exitCode,
        timedOut,
        outputLimitExceeded,
        aborted,
        timeMs: Math.round(performance.now() - start),
        error: spawnError,
      });
    };

    const forceStop = () => {
      if (killIssued || settled) return;
      killIssued = true;
      if (timeoutTimer) clearTimeout(timeoutTimer);
      killProcessTree(child);
      // Guard against rare Windows handle leaks keeping stdio open after kill.
      killFallbackTimer = setTimeout(() => {
        child.kill('SIGKILL');
        child.stdin.destroy();
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();
        finish(null);
      }, 1500);
    };

    const onAbort = () => {
      aborted = true;
      forceStop();
    };

    if (aborted) {
      forceStop();
    } else {
      options.signal?.addEventListener('abort', onAbort, { once: true });
    }

    if (!killIssued) timeoutTimer = setTimeout(() => {
      timedOut = true;
      forceStop();
    }, timeLimitMs);

    child.stdin.on('error', () => {
      // Child may exit before consuming stdin (e.g. syntax/runtime error).
    });
    if (options.stdin !== undefined && options.stdin.length > 0) {
      child.stdin.write(options.stdin);
    }
    child.stdin.end();

    child.stdout.on('data', (chunk: Buffer) => {
      if (outputLimitExceeded) return;
      const remaining = maxOutputBytes - stdoutBytes;
      if (chunk.length > remaining) {
        if (remaining > 0) {
          stdoutChunks.push(chunk.subarray(0, remaining));
          stdoutBytes += remaining;
        }
        outputLimitExceeded = true;
        forceStop();
        return;
      }
      stdoutChunks.push(chunk);
      stdoutBytes += chunk.length;
    });

    child.stderr.on('data', (chunk: Buffer) => {
      if (outputLimitExceeded) return;
      const remaining = maxOutputBytes - stderrBytes;
      if (chunk.length > remaining) {
        if (remaining > 0) {
          stderrChunks.push(chunk.subarray(0, remaining));
          stderrBytes += remaining;
        }
        outputLimitExceeded = true;
        forceStop();
        return;
      }
      stderrChunks.push(chunk);
      stderrBytes += chunk.length;
    });

    child.on('error', (err: NodeJS.ErrnoException) => {
      spawnError = err.code === 'ENOENT' ? `Command not found: ${command}` : err.message;
      finish(null);
    });

    child.on('close', (code) => {
      finish(code);
    });
  });
}

async function probeBinary(cmd: string, args: string[]): Promise<{ ok: boolean; output: string }> {
  const res = await execProcess(cmd, args, {
    cwd: os.tmpdir(),
    timeLimitMs: 5000,
    maxOutputBytes: 4096,
  });
  const combined = (res.stdout + '\n' + res.stderr).trim();
  // Windows Store app execution alias exits non-zero with "Python was not found".
  const ok = !res.error && !res.timedOut && res.exitCode === 0;
  return { ok, output: combined || res.error || '' };
}

async function resolveToolchain(
  language: Language,
  overrides?: Partial<Record<Language, string>>
): Promise<{ ok: true; chain: ResolvedToolchain; version: string } | { ok: false; check: ToolCheckResult }> {
  const override = overrides?.[language];

  if (language === 'python') {
    const primary = override ?? 'python';
    const first = await probeBinary(primary, ['--version']);
    if (first.ok) {
      return {
        ok: true,
        chain: { runCmd: primary, runPrefixArgs: [] },
        version: first.output.split(/\r?\n/)[0],
      };
    }
    if (!override) {
      const fallback = await probeBinary('py', ['-3', '--version']);
      if (fallback.ok) {
        return {
          ok: true,
          chain: { runCmd: 'py', runPrefixArgs: ['-3'] },
          version: fallback.output.split(/\r?\n/)[0],
        };
      }
    }
    return {
      ok: false,
      check: {
        language,
        command: primary,
        available: false,
        help: `${getMissingToolHelp(language)}${first.output ? `\nDetails: ${first.output}` : ''}`,
      },
    };
  }

  if (language === 'c' || language === 'cpp') {
    const compiler = override ?? (language === 'cpp' ? 'g++' : 'gcc');
    const probe = await probeBinary(compiler, ['--version']);
    if (probe.ok) {
      return {
        ok: true,
        chain: { compileCmd: compiler, runCmd: '', runPrefixArgs: [] },
        version: probe.output.split(/\r?\n/)[0],
      };
    }
    return {
      ok: false,
      check: {
        language,
        command: compiler,
        available: false,
        help: `${getMissingToolHelp(language)}${probe.output ? `\nDetails: ${probe.output}` : ''}`,
      },
    };
  }

  // Java requires both javac (compile) and java (runtime).
  const javacCmd = override ?? 'javac';
  const javaCmd = override ? path.join(path.dirname(override), process.platform === 'win32' ? 'java.exe' : 'java') : 'java';
  const javacProbe = await probeBinary(javacCmd, ['-version']);
  const javaProbe = await probeBinary(javaCmd, ['-version']);
  if (javacProbe.ok && javaProbe.ok) {
    return {
      ok: true,
      chain: { compileCmd: javacCmd, runCmd: javaCmd, runPrefixArgs: [] },
      version: javacProbe.output.split(/\r?\n/)[0],
    };
  }
  const details = !javacProbe.ok ? javacProbe.output : javaProbe.output;
  return {
    ok: false,
    check: {
      language,
      command: !javacProbe.ok ? javacCmd : javaCmd,
      available: false,
      help: `${getMissingToolHelp('java')}${details ? `\nDetails: ${details}` : ''}`,
    },
  };
}

export async function checkLanguageTool(
  language: Language,
  overrides?: Partial<Record<Language, string>>
): Promise<ToolCheckResult> {
  const res = await resolveToolchain(language, overrides);
  if (res.ok) {
    return {
      language,
      command: res.chain.compileCmd ?? res.chain.runCmd,
      available: true,
      version: res.version,
    };
  }
  return res.check;
}

export async function checkAllTools(
  overrides?: Partial<Record<Language, string>>
): Promise<ToolCheckResult[]> {
  const langs: Language[] = ['python', 'cpp', 'java', 'c'];
  return Promise.all(langs.map((l) => checkLanguageTool(l, overrides)));
}

export interface PreparedProgram {
  ok: boolean;
  compileOutput?: string;
  missingToolHelp?: string;
  run: (stdin: string, runOptions?: RuntimeOptions) => Promise<ExecutionResult>;
  cleanup: () => void;
}

export async function prepareProgram(
  language: Language,
  code: string,
  options: RuntimeOptions = {}
): Promise<PreparedProgram> {
  const resolved = await resolveToolchain(language, options.toolOverrides);
  if (!resolved.ok) {
    return {
      ok: false,
      compileOutput: resolved.check.help,
      missingToolHelp: resolved.check.help,
      run: async () => ({
        stdout: '',
        stderr: resolved.check.help ?? '',
        exitCode: null,
        timedOut: false,
        outputLimitExceeded: false,
        aborted: false,
        timeMs: 0,
        error: resolved.check.help,
        missingTool: resolved.check,
      }),
      cleanup: () => {},
    };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'judgeforge-'));
  const cleanup = () => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    } catch {
      // Best-effort temp cleanup.
    }
  };

  let runCmd = resolved.chain.runCmd;
  let runPrefixArgs = resolved.chain.runPrefixArgs;

  try {
  if (language === 'python') {
    const srcPath = path.join(tmpDir, 'solution.py');
    fs.writeFileSync(srcPath, code, 'utf8');
    runPrefixArgs = [...runPrefixArgs, '-I', '-B', '-u', '-X', 'utf8'];
    const syntax = await execProcess(runCmd, [...runPrefixArgs, '-c',
      "compile(open('solution.py', 'rb').read(), 'solution.py', 'exec')"], {
      cwd: tmpDir, timeLimitMs: options.compileTimeoutMs ?? DEFAULT_COMPILE_TIMEOUT_MS, signal: options.signal,
    });
    if (syntax.exitCode !== 0 || syntax.error || syntax.timedOut || syntax.outputLimitExceeded) {
      cleanup();
      return { ok: false, compileOutput: syntax.stderr || syntax.error || 'Python compilation failed.',
        run: async () => syntax, cleanup };
    }
    runPrefixArgs.push(srcPath);
  } else if (language === 'c' || language === 'cpp') {
    const ext = language === 'cpp' ? 'cpp' : 'c';
    const stdFlag = language === 'cpp' ? '-std=c++17' : '-std=c11';
    const srcPath = path.join(tmpDir, `solution.${ext}`);
    const outPath = path.join(tmpDir, process.platform === 'win32' ? 'solution.exe' : 'solution');
    fs.writeFileSync(srcPath, code, 'utf8');

    const compileRes = await execProcess(
      resolved.chain.compileCmd!,
      ['-O2', stdFlag, srcPath, '-o', outPath],
      {
        cwd: tmpDir,
        timeLimitMs: options.compileTimeoutMs ?? DEFAULT_COMPILE_TIMEOUT_MS,
        maxOutputBytes: DEFAULT_MAX_OUTPUT_BYTES,
        signal: options.signal,
      }
    );

    if (compileRes.error || compileRes.timedOut || compileRes.exitCode !== 0) {
      cleanup();
      const output = compileRes.timedOut
        ? 'Compilation timed out.'
        : (compileRes.stderr || compileRes.stdout || compileRes.error || 'Compilation failed.').trim();
      return {
        ok: false,
        compileOutput: output,
        run: async () => compileRes,
        cleanup: () => {},
      };
    }
    runCmd = outPath;
    runPrefixArgs = [];
  } else if (language === 'java') {
    const className = detectJavaClassName(code);
    const srcPath = path.join(tmpDir, `${className}.java`);
    fs.writeFileSync(srcPath, code, 'utf8');

    const compileRes = await execProcess(
      resolved.chain.compileCmd!,
      ['-encoding', 'UTF-8', srcPath],
      {
        cwd: tmpDir,
        timeLimitMs: options.compileTimeoutMs ?? DEFAULT_COMPILE_TIMEOUT_MS,
        maxOutputBytes: DEFAULT_MAX_OUTPUT_BYTES,
        signal: options.signal,
      }
    );

    if (compileRes.error || compileRes.timedOut || compileRes.exitCode !== 0) {
      cleanup();
      const output = compileRes.timedOut
        ? 'Compilation timed out.'
        : (compileRes.stderr || compileRes.stdout || compileRes.error || 'Compilation failed.').trim();
      return {
        ok: false,
        compileOutput: output,
        run: async () => compileRes,
        cleanup: () => {},
      };
    }
    runPrefixArgs = ['-Xmx' + (options.memoryLimitMb ?? DEFAULT_MEMORY_LIMIT_MB) + 'm', '-cp', tmpDir, className];
  }
  } catch (error) {
    cleanup();
    throw error;
  }

  return {
    ok: true,
    run: async (stdin: string, runOptions: RuntimeOptions = {}) => {
      const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'judgeforge-case-'));
      try {
        fs.cpSync(tmpDir, cwd, { recursive: true });
        const command = runCmd.startsWith(tmpDir) ? path.join(cwd, path.basename(runCmd)) : runCmd;
        const args = runPrefixArgs.map(arg => arg.startsWith(tmpDir) ? cwd + arg.slice(tmpDir.length) : arg);
        return await execProcess(command, args, {
          cwd,
          stdin,
          timeLimitMs: runOptions.timeLimitMs ?? options.timeLimitMs ?? defaultTimeLimit(language),
          maxOutputBytes: runOptions.outputLimitBytes ?? runOptions.maxOutputBytes ??
            options.outputLimitBytes ?? options.maxOutputBytes,
          signal: runOptions.signal ?? options.signal,
        });
      } finally {
        fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      }
    },
    cleanup,
  };
}

export async function runCustomInput(
  language: Language,
  code: string,
  stdin: string,
  options: RuntimeOptions = {}
): Promise<ExecutionResult & { compileError?: boolean; missingToolHelp?: string }> {
  const program = await prepareProgram(language, code, options);
  try {
    if (!program.ok) {
      return {
        stdout: '',
        stderr: program.compileOutput ?? 'Compilation failed.',
        exitCode: null,
        timedOut: false,
        outputLimitExceeded: false,
        aborted: false,
        timeMs: 0,
        error: program.compileOutput,
        compileError: true,
        missingToolHelp: program.missingToolHelp,
      };
    }
    return await program.run(stdin, options);
  } finally {
    program.cleanup();
  }
}
