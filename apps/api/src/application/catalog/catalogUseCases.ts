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

/** What a signed-in user browses: the topic tree, a topic page, a test page, a vocabulary page. */
export const makeCatalogUseCases = ({ topics, tests, attempts, wordProgress }: Deps) => ({
  async listTopics(): Promise<TopicRecord[]> {
    return topics.list();
  },

  async getTopic(id: number): Promise<TopicDetails> {
    const topic = await topics.findById(id);
    if (!topic) throw new TopicNotFoundError();
    const [path, children, topicTests] = await Promise.all([
      topics.findPath(id),
      topics.listChildren(id),
      tests.listPublishedByTopic(id),
    ]);
    return { topic, path, children, tests: topicTests };
  },

  async getTest(id: number, userId: number): Promise<TestDetails> {
    const test = await tests.findPublishedById(id);
    if (!test) throw new TestNotFoundError();
    const summary = await attempts.summaryForTest(userId, id);
    return { ...test, ...summary, questionCount: questionCountOf(test) };
  },

  async getVocabulary(topicId: number, userId: number): Promise<VocabularyDetails> {
    const vocabulary = await topics.findVocabulary(topicId);
    if (!vocabulary) throw new VocabularyNotFoundError();
    const { words, ...progress } = await wordProgress.summaryForVocabulary(userId, topicId);
    return { vocabulary, words, progress };
  },
});

export type CatalogUseCases = ReturnType<typeof makeCatalogUseCases>;
