/** Leitner progress of one user in one direction (forward or backward). */
export interface DirectionProgress {
  /** Published words never studied in this direction. */
  new: number;
  /** Studied words whose review is due now. */
  due: number;
  /** Words in Leitner boxes 1..5 (index 0 is box 1). */
  boxes: number[];
}

export interface VocabularyProgressRecord {
  forward: DirectionProgress;
  backward: DirectionProgress;
  /** The earliest review after now, in either direction; null when nothing is scheduled ahead. */
  nextReviewAt: Date | null;
}

/** A user's progress over a vocabulary, its vocabulary subtopics included. */
export interface VocabularyUserSummary extends VocabularyProgressRecord {
  /** Published words. */
  words: number;
}

export interface WordProgressRepository {
  /** Counts published words only; a topic that is not a vocabulary gives zeros. */
  summaryForVocabulary(userId: number, topicId: number): Promise<VocabularyUserSummary>;
}
