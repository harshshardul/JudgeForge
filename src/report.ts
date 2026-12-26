import type { Problem } from './problems';

export const attemptsKey = 'judgeforge.attempts';

interface Storage {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): PromiseLike<void>;
}

export interface Attempt {
  problemId: string;
  title: string;
  topic: string;
  tier: string;
  mode: 'practice' | 'exam';
  language: string;
  verdict: string;
  passed: number;
  total: number;
  score: number;
  sampleOnly: boolean;
  timeSpentSeconds: number;
  timestamp: string;
}

interface Outcome {
  verdict: string;
  passedCount: number;
  totalCount: number;
  score: number;
}

export function history(storage: Storage): Attempt[] {
  const saved = storage.get<Attempt[]>(attemptsKey);
  if (!Array.isArray(saved)) return [];
  return saved.slice(-200).filter(a => a && typeof a.problemId === 'string' &&
    typeof a.title === 'string' && typeof a.topic === 'string' && typeof a.tier === 'string' &&
    (a.mode === 'practice' || a.mode === 'exam') && typeof a.language === 'string' &&
    typeof a.verdict === 'string' && typeof a.sampleOnly === 'boolean' &&
    typeof a.timestamp === 'string' &&
    [a.passed, a.total, a.score, a.timeSpentSeconds].every(Number.isFinite)
  ).map(a => ({
    problemId: a.problemId, title: a.title, topic: a.topic, tier: a.tier, mode: a.mode,
    language: a.language, verdict: a.verdict, passed: a.passed, total: a.total,
    score: a.score, sampleOnly: a.sampleOnly, timeSpentSeconds: a.timeSpentSeconds,
    timestamp: a.timestamp,
  }));
}

// Serialize read-modify-write operations across the panel and exam in this workspace.
const writes = new WeakMap<Storage, Promise<void>>();

function update(storage: Storage, change: () => Attempt[] | undefined): Promise<void> {
  const previous = writes.get(storage) ?? Promise.resolve();
  const next = previous.then(async () => {
    await storage.update(attemptsKey, change());
  });
  writes.set(storage, next.catch(() => {}));
  return next;
}

export function clearHistory(storage: Storage): Promise<void> {
  return update(storage, () => undefined);
}

export function recordAttempt(storage: Storage, action: unknown, problem: Problem,
  mode: Attempt['mode'], language: string, result: Outcome, timeSpentSeconds = 0): Promise<void> {
  if (action !== 'submit' && action !== 'finish') return Promise.resolve();
  const attempt: Attempt = {
    problemId: problem.id, title: problem.title, topic: problem.topic || 'Uncategorized',
    tier: problem.tier || 'Starter', mode, language, verdict: result.verdict,
    passed: result.passedCount, total: result.totalCount, score: result.score,
    sampleOnly: !!problem.sampleOnly || !problem.tests.some(test => test.isHidden),
    timeSpentSeconds, timestamp: new Date().toISOString(),
  };
  return update(storage, () => [...history(storage).slice(-199), attempt]);
}

function stats(attempts: Attempt[]) {
  const count = attempts.length;
  const accepted = attempts.filter(a => a.verdict === 'AC' || a.verdict === 'Passed').length;
  const total = attempts.reduce((sum, a) => sum + a.total, 0);
  const passed = attempts.reduce((sum, a) => sum + a.passed, 0);
  return { count, accepted, total, passed, accuracy: count ? accepted / count : 0,
    averageScore: count ? attempts.reduce((sum, a) => sum + a.score, 0) / count : 0 };
}

function summarize(attempts: Attempt[]) {
  const topics = new Map<string, Attempt[]>();
  const questions = new Map<string, Attempt[]>();
  for (const a of attempts) {
    if (!topics.has(a.topic)) topics.set(a.topic, []);
    if (!questions.has(a.problemId)) questions.set(a.problemId, []);
    topics.get(a.topic)!.push(a);
    questions.get(a.problemId)!.push(a);
  }
  return {
    overall: stats(attempts),
    practice: stats(attempts.filter(a => a.mode === 'practice')),
    exam: stats(attempts.filter(a => a.mode === 'exam')),
    topics: Array.from(topics, ([topic, rows]) => ({ topic, ...stats(rows) }))
      .sort((a, b) => a.accuracy - b.accuracy || a.averageScore - b.averageScore ||
        a.topic.localeCompare(b.topic)),
    questions: Array.from(questions, ([id, rows]) => ({
      id, title: rows.at(-1)!.title, attempts: rows.length,
      bestScore: Math.max(...rows.map(a => a.score)),
      // Practice timers are cumulative snapshots. Adding them would count earlier time twice.
      timeSpentSeconds: Math.max(...rows.map(a => a.timeSpentSeconds)),
    })),
  };
}

export function report(attempts: Attempt[]) {
  return {
    graded: summarize(attempts.filter(a => !a.sampleOnly)),
    sampleOnly: summarize(attempts.filter(a => a.sampleOnly)),
    recent: attempts.slice().reverse(),
  };
}
