// Moves to @app/shared (with a Zod schema) at the "Zod schemas" step.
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

/** One step of the path from the root to a topic. */
export interface TopicCrumb {
  id: number;
  title: string;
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
}
