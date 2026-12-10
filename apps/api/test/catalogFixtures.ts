import type { TestSettings } from '@app/shared';
import type { AttemptRepository, TestUserSummary } from '../src/application/attempts/ports.ts';
import type { TopicCrumb, TopicRecord, TopicsRepository } from '../src/application/catalog/topics.ts';
import type { TestRecord, TestRepository } from '../src/application/tests/ports.ts';
import type { VocabularyUserSummary, WordProgressRepository } from '../src/application/vocabulary/ports.ts';

export const settings = (overrides: Partial<TestSettings> = {}): TestSettings => ({
  selection: { mode: 'fixed' },
  showAnswer: 'at_end',
  timeLimitSec: null,
  shuffleQuestions: false,
  shuffleOptions: false,
  ...overrides,
});

export const topic = (overrides: Partial<TopicRecord> & Pick<TopicRecord, 'id'>): TopicRecord => ({
  parentId: null,
  title: `Topic ${overrides.id}`,
  description: null,
  type: 'quiz',
  sourceLang: null,
  targetLang: null,
  position: 0,
  counts: { questions: 0, words: 0, tests: 0 },
  ...overrides,
});

export const testRecord = (overrides: Partial<TestRecord> & Pick<TestRecord, 'id' | 'topicId'>): TestRecord => ({
  title: `Test ${overrides.id}`,
  description: null,
  settings: settings(),
  fixedCount: 0,
  ...overrides,
});

export const EMPTY_SUMMARY: TestUserSummary = { bestScore: null, lastScore: null, attemptsCount: 0, openAttemptId: null };

/** Nothing studied yet; `words` published words. */
export const emptyVocabularySummary = (words = 0): VocabularyUserSummary => ({
  words,
  forward: { new: words, due: 0, boxes: [0, 0, 0, 0, 0] },
  backward: { new: words, due: 0, boxes: [0, 0, 0, 0, 0] },
  nextReviewAt: null,
});

/**
 * In-memory repositories for the catalog. Topics form a tree through parentId;
 * `tests` holds only published tests (what the Pg repository would return).
 * `calls` records every repository call, to check what the use cases query.
 */
export const fakeCatalogRepos = ({
  topics = [] as TopicRecord[],
  tests = [] as TestRecord[],
  summaries = new Map<string, TestUserSummary>(), // key: `${userId}:${testId}`
  vocabularySummaries = new Map<string, VocabularyUserSummary>(), // key: `${userId}:${topicId}`
} = {}) => {
  const calls: string[] = [];
  const byId = (id: number) => topics.find((t) => t.id === id) ?? null;

  const topicsRepo: TopicsRepository = {
    async list() {
      calls.push('topics.list');
      return topics;
    },
    async findById(id) {
      calls.push(`topics.findById:${id}`);
      return byId(id);
    },
    async listChildren(parentId) {
      calls.push(`topics.listChildren:${parentId}`);
      return topics.filter((t) => t.parentId === parentId);
    },
    async findPath(id) {
      calls.push(`topics.findPath:${id}`);
      const path: TopicCrumb[] = [];
      for (let t = byId(id); t; t = t.parentId === null ? null : byId(t.parentId)) {
        path.unshift({ id: t.id, title: t.title });
      }
      return path;
    },
    async findVocabulary(id) {
      calls.push(`topics.findVocabulary:${id}`);
      const t = byId(id);
      if (t?.type !== 'vocabulary' || t.sourceLang === null || t.targetLang === null) return null;
      const { parentId, title, description, sourceLang, targetLang } = t;
      return { id, parentId, title, description, sourceLang, targetLang };
    },
  };

  const testsRepo: TestRepository = {
    async findPublishedById(id) {
      calls.push(`tests.findPublishedById:${id}`);
      return tests.find((t) => t.id === id) ?? null;
    },
    async listPublishedByTopic(topicId) {
      calls.push(`tests.listPublishedByTopic:${topicId}`);
      return tests.filter((t) => t.topicId === topicId);
    },
  };

  const attemptsRepo: AttemptRepository = {
    async summaryForTest(userId, testId) {
      calls.push(`attempts.summaryForTest:${userId}:${testId}`);
      return summaries.get(`${userId}:${testId}`) ?? EMPTY_SUMMARY;
    },
  };

  const wordProgressRepo: WordProgressRepository = {
    async summaryForVocabulary(userId, topicId) {
      calls.push(`wordProgress.summaryForVocabulary:${userId}:${topicId}`);
      return vocabularySummaries.get(`${userId}:${topicId}`) ?? emptyVocabularySummary();
    },
  };

  return { topics: topicsRepo, tests: testsRepo, attempts: attemptsRepo, wordProgress: wordProgressRepo, calls };
};

/** A small tree: Programming > JavaScript, plus a vocabulary root. */
export const SAMPLE_TOPICS: TopicRecord[] = [
  topic({ id: 1, title: 'Programming' }),
  topic({ id: 2, parentId: 1, title: 'JavaScript', counts: { questions: 5, words: 0, tests: 1 } }),
  topic({ id: 3, parentId: 1, title: 'SQL', position: 1 }),
  topic({ id: 4, title: 'English', type: 'vocabulary', sourceLang: 'en', targetLang: 'ru' }),
];

export const SAMPLE_TESTS: TestRecord[] = [
  testRecord({
    id: 10,
    topicId: 2,
    title: 'JS basics',
    settings: settings({ selection: { mode: 'mixed', randomCount: 3, includeSubtopics: false } }),
    fixedCount: 2,
  }),
];
