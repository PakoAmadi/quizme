import type { TestSettings } from '@app/shared';

export interface TestRecord {
  id: number;
  topicId: number;
  title: string;
  description: string | null;
  settings: TestSettings;
  /** Rows in test_questions: the fixed part of the test. */
  fixedCount: number;
}

/** Only tests in topics visible to `userId` (visible_topics). */
export interface TestRepository {
  /** null if the test does not exist, is not published or its topic is not visible. */
  findPublishedById(userId: number, id: number): Promise<TestRecord | null>;
  /** Published tests directly in the topic, ordered by title. */
  listPublishedByTopic(userId: number, topicId: number): Promise<TestRecord[]>;
}

/** How many items an attempt at this test will have. */
export const questionCountOf = ({ settings: { selection }, fixedCount }: TestRecord): number => {
  switch (selection.mode) {
    case 'fixed':
      return fixedCount;
    case 'random':
      return selection.count;
    case 'mixed':
      return fixedCount + selection.randomCount;
  }
};
