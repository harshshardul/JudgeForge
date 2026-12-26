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

type Entry = Record<string, unknown>;

function object(value: unknown, field: string): Entry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(field + ' must be an object');
  }
  return value as Entry;
}

function read(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    const reason = error instanceof SyntaxError ? 'invalid JSON' : 'cannot read file';
    throw new Error(path + ': ' + reason);
  }
}

function entries(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const pack = object(value, 'pack');
  if (Array.isArray(pack.problems)) return pack.problems;
  if ('id' in pack) return [pack];
  throw new Error('pack.problems must be an array');
}

function validateTests(value: unknown, field: string): TestCase[] {
  if (!Array.isArray(value) || !value.length) throw new Error(field + ' must be a nonempty array');
  return value.map((item, index) => {
    const name = field + '[' + index + ']';
    const test = object(item, name);
    if (typeof test.input !== 'string') throw new Error(name + '.input must be a string');
    if (typeof test.output !== 'string') throw new Error(name + '.output must be a string');
    return { input: test.input, expectedOutput: test.output };
  });
}

function parseProblem(value: unknown, overlay: Entry, source: string): Problem {
  const entry = object(value, 'problem');
  const id = entry.id;
  if (typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id) ||
      Object.hasOwn(Object.prototype, id)) {
    throw new Error('id must be a safe identifier using letters, digits, underscores or hyphens');
  }
  for (const field of ['title', 'statement', 'inputFormat', 'outputFormat']) {
    const text = entry[field];
    if (typeof text !== 'string' || !text.trim()) throw new Error(field + ' must be nonempty text');
  }
  for (const field of ['tier', 'topic', 'difficulty', 'constraints', 'explanation']) {
    if (field in entry && typeof entry[field] !== 'string') throw new Error(field + ' must be text');
  }
  if ('sampleOnly' in entry && typeof entry.sampleOnly !== 'boolean') {
    throw new Error('sampleOnly must be boolean');
  }
  const samples = validateTests(entry.samples, 'samples');
  const base: Problem = {
    id, source, samples, tests: samples,
    title: entry.title as string, statement: entry.statement as string,
    inputFormat: entry.inputFormat as string, outputFormat: entry.outputFormat as string,
    tier: entry.tier as string | undefined, topic: entry.topic as string | undefined,
    difficulty: entry.difficulty as string | undefined, constraints: entry.constraints as string | undefined,
    explanation: entry.explanation as string | undefined,
  };
  if ('hiddenTests' in entry) validateTests(entry.hiddenTests, 'hiddenTests');
  let problem = mergeOverlay(base, entry);
  if (Object.hasOwn(overlay, id)) {
    const extra = object(overlay[id], 'overlay');
    if ('hiddenTests' in extra) validateTests(extra.hiddenTests, 'overlay.hiddenTests');
    problem = mergeOverlay(problem, { hiddenTests: entry.hiddenTests, ...extra });
  }
  if (entry.sampleOnly && !problem.sampleOnly && source !== 'local') {
    throw new Error('sampleOnly conflicts with hiddenTests');
  }
  if (problem.sampleOnly && !entry.sampleOnly && source !== 'local') {
    throw new Error('hiddenTests required unless sampleOnly is true');
  }
  return problem;
}

export interface Bank {
  problems: Problem[];
  errors: string[];
  loaded: number;
  skipped: number;
}

const directory = join(__dirname, '..', '..', 'problems');
const starters = [
  'array-sum', 'reverse-text', 'double-echo', 'tile-step', 'warm-pairs', 'clear-streak',
  'roof-lines', 'lantern-row', 'river-hop', 'dock-shifts', 'signal-rounds', 'relay-map',
];

export function loadProblems(path = '', overlayPath = ''): Bank {
  const bank: Bank = { problems: [], errors: [], loaded: 0, skipped: 0 };
  const ids = new Set<string>();
  function add(file: string, source: string, extra = '') {
    try {
      const items = entries(read(file));
      if (!items.length) throw new Error('pack is empty');
      const overlay = extra ? object(read(extra), 'overlay') : {};
      const pending: Problem[] = [];
      const initialErrors = bank.errors.length;
      for (const [index, item] of items.entries()) {
        const label = typeof item === 'object' && item && 'id' in item && typeof item.id === 'string'
          ? item.id : 'problem[' + index + ']';
        try {
          const problem = parseProblem(item, overlay, source);
          if (ids.has(problem.id)) throw new Error('duplicate id');
          ids.add(problem.id);
          pending.push(problem);
        } catch (error) {
          bank.errors.push(label + ': ' + (error as Error).message);
        }
      }
      for (const id of Object.keys(overlay)) {
        if (!items.some(item => (item as Entry | null)?.id === id)) {
          bank.errors.push(id + ': overlay id missing from pack');
        }
      }
      if (source === 'custom') {
        if (bank.errors.length > initialErrors) pending.length = 0;
        bank.loaded = pending.length;
        bank.skipped = items.length - pending.length;
      }
      bank.problems.push(...pending);
    } catch (error) {
      bank.errors.push((error as Error).message);
    }
  }
  for (const id of starters) add(join(directory, id + '.json'), 'builtin');
  const local = join(directory, 'local-pack.json');
  const overlay = join(directory, 'local-overlay.json');
  if (existsSync(local)) add(local, 'local', existsSync(overlay) ? overlay : '');
  if (path) add(path, 'custom', overlayPath);
  else if (overlayPath) bank.errors.push('problemPackOverlayPath requires problemPackPath');
  return bank;
}

export function examEligible(problem: Problem): boolean {
  return !problem.sampleOnly && problem.tests.some(test => test.isHidden);
}

export const panelProblems = loadProblems().problems;

export function setProblems(bank: Bank): void {
  panelProblems.splice(0, panelProblems.length, ...bank.problems);
}

export function publicResults(result: { results: object[] }) {
  return {
    ...result,
    results: result.results.map(item => {
      const test = item as Entry;
      if (!test.isHidden) return item;
      const { index, verdict, timeMs, elapsedMs, weight, earnedWeight } = test;
      return { index, verdict, isHidden: true, timeMs, elapsedMs, weight, earnedWeight };
    }),
  };
}
