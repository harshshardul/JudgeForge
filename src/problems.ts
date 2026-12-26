import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestCase } from './types';

export interface Problem {
  id: string;
  title: string;
  statement: string;
  inputFormat: string;
  outputFormat: string;
  samples: TestCase[];
  tests: TestCase[];
  tier?: string;
  topic?: string;
  difficulty?: string;
  constraints?: string;
  explanation?: string;
  sampleOnly?: boolean;
  source?: string;
  timeLimitMs?: number;
  memoryLimitMb?: number;
  outputLimitBytes?: number;
}

type ImportedProblem = Omit<Problem, 'samples' | 'tests'> & {
  samples: { input: string; output: string }[];
};

export function mergeOverlay(problem: Problem, entry: unknown): Problem {
  if (!entry || typeof entry !== 'object') return problem;
  const overlay = entry as Record<string, unknown>;
  const hidden: TestCase[] = [];
  if (Array.isArray(overlay.hiddenTests)) {
    for (const test of overlay.hiddenTests) {
      if (typeof test?.input === 'string' && typeof test.output === 'string') {
        hidden.push({ input: test.input, expectedOutput: test.output, isHidden: true });
      }
    }
  }
  const merged = { ...problem, tests: [...problem.samples, ...hidden], sampleOnly: !hidden.length };
  for (const field of ['timeLimitMs', 'memoryLimitMb', 'outputLimitBytes'] as const) {
    if (!(field in overlay)) continue;
    const value = overlay[field];
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 2147483647) {
      throw new RangeError(`${problem.id} overlay ${field} must be a positive integer between 1 and 2147483647`);
    }
    merged[field] = value;
  }
  return merged;
}

function loadLocalPack(): Problem[] {
  const directory = join(__dirname, '..', '..', 'problems');
  const path = join(directory, 'local-pack.json');
  if (!existsSync(path)) return [];
  const imported: ImportedProblem[] = JSON.parse(readFileSync(path, 'utf8'));
  const overlayPath = join(directory, 'local-overlay.json');
  const overlay = existsSync(overlayPath) ? JSON.parse(readFileSync(overlayPath, 'utf8')) : {};
  return imported.map(problem => {
    const samples = problem.samples.map(({ input, output }) => ({ input, expectedOutput: output }));
    return mergeOverlay({ ...problem, source: 'local', samples, tests: samples, sampleOnly: true }, overlay?.[problem.id]);
  });
}

export function examEligible(problem: Problem): boolean {
  return problem.source !== 'local' && !problem.sampleOnly && problem.tests.some(test => test.isHidden);
}

export const panelProblems: Problem[] = [
  {
    id: 'array-sum',
    title: 'Array Sum',
    statement: 'Given N integers, print their sum.',
    inputFormat: 'The first line contains N. The second line contains N integers.',
    outputFormat: 'Print the sum of the integers.',
    samples: [{ input: '4\n2 5 -1 3\n', expectedOutput: '9\n' }],
    tests: [
      { input: '4\n2 5 -1 3\n', expectedOutput: '9\n' },
      { input: '3\n-5 0 2\n', expectedOutput: '-3\n', isHidden: true },
    ],
  },
  {
    id: 'reverse-text',
    title: 'Reverse Text',
    statement: 'Given a line of lowercase English letters, print it in reverse order.',
    inputFormat: 'A single line of lowercase letters.',
    outputFormat: 'Print the reversed string.',
    samples: [{ input: 'hello\n', expectedOutput: 'olleh\n' }],
    tests: [
      { input: 'hello\n', expectedOutput: 'olleh\n' },
      { input: 'level\n', expectedOutput: 'level\n', isHidden: true },
    ],
  },
  ...loadLocalPack(),
];
