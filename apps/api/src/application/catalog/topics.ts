import type { TestUserSummary } from '../attempts/ports.ts';
import type { TestRecord } from '../tests/ports.ts';
import type { VocabularyProgressRecord } from '../vocabulary/ports.ts';

export type TopicType = 'quiz' | 'vocabulary';
/** How the user sees a topic: the public catalog, their own tree, or a subtree shared with them. */
export type TopicAccess = 'catalog' | 'own' | 'shared';

/** A topic as the catalog shows it: only published content is counted. */
export interface TopicRecord {
  id: number;
  parentId: number | null;
  title: string;
  description: string | null;
  type: TopicType;
  access: TopicAccess;
  /** Hidden by an admin (or under a hidden ancestor). Only the author sees such topics. */
  hidden: boolean;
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

/** One step of the path from the root to a topic. */
export interface TopicCrumb {
  id: number;
  title: string;
}

/** The vocabulary page: the topic, its published word count and the user's progress. */
export interface VocabularyDetails {
  vocabulary: VocabularyRecord;
  words: number;
  progress: VocabularyProgressRecord;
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

/**
 * Every method sees only the topics visible to `userId` (visible_topics):
 * a topic the user cannot see is "not found", never an error of its own.
 */
export interface TopicsRepository {
  /** Every visible topic as a flat list, ordered by (parentId, position, title); the client builds the tree. */
  list(userId: number): Promise<TopicRecord[]>;

  /** null if there is no such topic or the user cannot see it. */
  findById(userId: number, id: number): Promise<TopicRecord | null>;

  /** Visible direct children, ordered by (position, title). */
  listChildren(userId: number, parentId: number): Promise<TopicRecord[]>;

  /**
   * From the first visible ancestor down to the topic itself (inclusive): for a
   * subtree shared with the user, the path starts at the shared topic. Empty if
   * the topic does not exist or is not visible.
   */
  findPath(userId: number, id: number): Promise<TopicCrumb[]>;

  /** A visible vocabulary topic, or null when there is none, it is not visible or the topic is a quiz. */
  findVocabulary(userId: number, id: number): Promise<VocabularyRecord | null>;
}
