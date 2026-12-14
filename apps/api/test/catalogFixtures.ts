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
  access: 'catalog',
  hidden: false,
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
 * `visibleTo` plays visible_topics(): a topic it rejects is "not found" for that
 * user, like in SQL; by default everything is visible.
 * `calls` records every repository call, to check what the use cases query.
 */
export const fakeCatalogRepos = ({
  topics = [] as TopicRecord[],
  tests = [] as TestRecord[],
  summaries = new Map<string, TestUserSummary>(), // key: `${userId}:${testId}`
  vocabularySummaries = new Map<string, VocabularyUserSummary>(), // key: `${userId}:${topicId}`
  visibleTo = (_userId: number, _topicId: number): boolean => true,
} = {}) => {
  const calls: string[] = [];
  const byId = (userId: number, id: number) =>
    topics.find((t) => t.id === id && visibleTo(userId, t.id)) ?? null;

  const topicsRepo: TopicsRepository = {
    async list(userId) {
      calls.push(`topics.list:${userId}`);
      return topics.filter((t) => visibleTo(userId, t.id));
    },
    async findById(userId, id) {
      calls.push(`topics.findById:${userId}:${id}`);
      return byId(userId, id);
    },
    async listChildren(userId, parentId) {
      calls.push(`topics.listChildren:${userId}:${parentId}`);
      return topics.filter((t) => t.parentId === parentId && visibleTo(userId, t.id));
    },
    async findPath(userId, id) {
      calls.push(`topics.findPath:${userId}:${id}`);
      // Walks up until the first ancestor the user cannot see, like the SQL
      const path: TopicCrumb[] = [];
      for (let t = byId(userId, id); t; t = t.parentId === null ? null : byId(userId, t.parentId)) {
        path.unshift({ id: t.id, title: t.title });
      }
      return path;
    },
    async findVocabulary(userId, id) {
      calls.push(`topics.findVocabulary:${userId}:${id}`);
      const t = byId(userId, id);
      if (t?.type !== 'vocabulary' || t.sourceLang === null || t.targetLang === null) return null;
      const { parentId, title, description, sourceLang, targetLang } = t;
      return { id, parentId, title, description, sourceLang, targetLang };
    },
  };

  const testsRepo: TestRepository = {
    async findPublishedById(userId, id) {
      calls.push(`tests.findPublishedById:${userId}:${id}`);
      return tests.find((t) => t.id === id && visibleTo(userId, t.topicId)) ?? null;
    },
    async listPublishedByTopic(userId, topicId) {
      calls.push(`tests.listPublishedByTopic:${userId}:${topicId}`);
      return tests.filter((t) => t.topicId === topicId && visibleTo(userId, t.topicId));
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

/**
 * Author 8's private tree: 20 > 21 > 22 (hidden by an admin), plus a vocabulary
 * root 23. Topic 21 is shared with user 7. See `privateVisibility`.
 */
export const PRIVATE_TOPICS: TopicRecord[] = [
  topic({ id: 20, title: 'My notes', access: 'own' }),
  topic({ id: 21, parentId: 20, title: 'Algorithms', access: 'own', counts: { questions: 3, words: 0, tests: 1 } }),
  topic({ id: 22, parentId: 21, title: 'Draft', access: 'own', hidden: true }),
  topic({ id: 23, title: 'My words', access: 'own', type: 'vocabulary', sourceLang: 'en', targetLang: 'ka' }),
];

export const PRIVATE_TESTS: TestRecord[] = [testRecord({ id: 30, topicId: 21, title: 'Sorting', fixedCount: 3 })];

/**
 * visible_topics() for SAMPLE_TOPICS + PRIVATE_TOPICS: everyone sees the catalog
 * (ids below 20), author 8 the whole private tree, user 7 the subtree shared with
 * them without the hidden topic 22. Anyone else sees nothing private.
 */
export const privateVisibility = (userId: number, topicId: number): boolean =>
  topicId < 20 || userId === 8 || (userId === 7 && topicId === 21);
