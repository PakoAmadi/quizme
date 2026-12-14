import {TestNotFoundError, TopicNotFoundError, VocabularyNotFoundError} from '../../domain/errors.ts';
import type { AttemptRepository } from '../attempts/ports.ts';
import { questionCountOf, type TestRepository } from '../tests/ports.ts';
import type { WordProgressRepository } from '../vocabulary/ports.ts';
import type { TestDetails, TopicDetails, TopicRecord, TopicsRepository, VocabularyDetails } from './topics.ts';

interface Deps {
  topics: TopicsRepository;
  tests: TestRepository;
  attempts: AttemptRepository;
  wordProgress: WordProgressRepository;
}

/**
 * What a signed-in user browses: the topic tree, a topic page, a test page, a vocabulary page.
 * Only what the user can see (repositories filter by visibility); the rest is 404.
 */
export const makeCatalogUseCases = ({ topics, tests, attempts, wordProgress }: Deps) => ({
  async listTopics(userId: number): Promise<TopicRecord[]> {
    return topics.list(userId);
  },

  async getTopic(id: number, userId: number): Promise<TopicDetails> {
    const topic = await topics.findById(userId, id);
    if (!topic) throw new TopicNotFoundError();
    const [path, children, topicTests] = await Promise.all([
      topics.findPath(userId, id),
      topics.listChildren(userId, id),
      tests.listPublishedByTopic(userId, id),
    ]);
    return { topic, path, children, tests: topicTests };
  },

  async getTest(id: number, userId: number): Promise<TestDetails> {
    const test = await tests.findPublishedById(userId, id);
    if (!test) throw new TestNotFoundError();
    const summary = await attempts.summaryForTest(userId, id);
    return { ...test, ...summary, questionCount: questionCountOf(test) };
  },

  async getVocabulary(topicId: number, userId: number): Promise<VocabularyDetails> {
    const vocabulary = await topics.findVocabulary(userId, topicId);
    if (!vocabulary) throw new VocabularyNotFoundError();
    const { words, ...progress } = await wordProgress.summaryForVocabulary(userId, topicId);
    return { vocabulary, words, progress };
  },
});

export type CatalogUseCases = ReturnType<typeof makeCatalogUseCases>;
