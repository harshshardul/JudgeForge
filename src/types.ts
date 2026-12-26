export type Language = 'python' | 'cpp' | 'java' | 'c';

export type Verdict =
  | 'Passed'
  | 'Wrong Answer'
  | 'Runtime Error'
  | 'Compile Error'
  | 'Time Limit Exceeded';

export interface TestCase {
  input: string;
  expectedOutput: string;
  isHidden?: boolean;
  weight?: number;
}

export interface ToolCheckResult {
  language: Language;
  command: string;
  available: boolean;
  version?: string;
  help?: string;
}

export interface RunOptions {
  timeLimitMs?: number;
  compileTimeoutMs?: number;
  maxOutputBytes?: number;
  signal?: AbortSignal;
  toolOverrides?: Partial<Record<Language, string>>;
}

export interface ExecutionResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
  outputLimitExceeded: boolean;
  aborted: boolean;
  timeMs: number;
  error?: string;
  missingTool?: ToolCheckResult;
}

export interface TestResult {
  index: number;
  isHidden: boolean;
  verdict: Verdict;
  timeMs: number;
  weight: number;
  earnedWeight: number;
  input?: string;
  expectedOutput?: string;
  actualOutput?: string;
  stderr?: string;
  message?: string;
}

export interface JudgeOptions extends RunOptions {
  maxScore?: number;
}

export interface JudgeResult {
  verdict: Verdict;
  score: number;
  maxScore: number;
  passedCount: number;
  totalCount: number;
  totalTimeMs: number;
  compileOutput?: string;
  missingToolHelp?: string;
  results: TestResult[];
}
