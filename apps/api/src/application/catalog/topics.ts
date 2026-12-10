import type { TestUserSummary } from '../attempts/ports.ts';
import type { TestRecord } from '../tests/ports.ts';

export type TopicType = 'quiz' | 'vocabulary';

/** A topic as the catalog shows it: only published content is counted. */
export interface TopicRecord {
  id: number;
  parentId: number | null;
  title: string;
  description: string | null;
  type: TopicType;
  /** BCP 47; set for vocabulary topics only. */
  sourceLang: string | null;
  targetLang: string | null;
  position: number;
  /** Published items directly in this topic (not in subtopics). */
  counts: {
    questions: number;
    words: number;
    tests: number;
  };
}

export interface VocabularyRecord {
  id: number;
  parentId: number | null;
  title: string;
  description: string | null;
  sourceLang: string;
  targetLang: string;
}

export interface DirectionProgress {
  new: number;
  due: number;
  boxes: number[];
}

export interface VocabularyProgressRecord {
  forward: DirectionProgress,
  backward: DirectionProgress,
  nextReviewAt: Date | null
}

/** One step of the path from the root to a topic. */
export interface TopicCrumb {
  id: number;
  title: string;
}

export interface VocabularyDetails {
  vocabulary: VocabularyRecord,
  words: number,
  progress: VocabularyProgressRecord
}

export interface TopicDetails {
  topic: TopicRecord;      // the topic itself, with counts
  path: TopicCrumb[];      // breadcrumbs from the root to this topic, itself included
  children: TopicRecord[]; // direct subtopics
  tests: TestRecord[];     // published tests directly in this topic
}

/** The test page: the test, how many items an attempt gets, and the user's history with it. */
export interface TestDetails extends TestRecord, TestUserSummary {
  questionCount: number;
}

export interface TopicsRepository {
  /** Every topic as a flat list, ordered by (parentId, position, title); the client builds the tree. */
  list(): Promise<TopicRecord[]>;

  /** null if there is no such topic. */
  findById(id: number): Promise<TopicRecord | null>;

  /** Direct children, ordered by (position, title). */
  listChildren(parentId: number): Promise<TopicRecord[]>;

  /** From the root down to the topic itself (inclusive); empty if the topic does not exist. */
  findPath(id: number): Promise<TopicCrumb[]>;

  /** A vocabulary topic, or null when there is none or the topic is a quiz. */
  findVocabulary(id: number): Promise<VocabularyRecord | null>;
}
