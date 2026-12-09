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

export interface TestRepository {
  /** null if the test does not exist or is not published. */
  findPublishedById(id: number): Promise<TestRecord | null>;
  /** Published tests directly in the topic, ordered by title. */
  listPublishedByTopic(topicId: number): Promise<TestRecord[]>;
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
