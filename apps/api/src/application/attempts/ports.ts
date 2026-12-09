/** A user's history with one test. */
export interface TestUserSummary {
  /** null if no attempt was finished. */
  bestScore: number | null;
  /** Score of the most recently finished attempt. */
  lastScore: number | null;
  /** Finished attempts. */
  attemptsCount: number;
  /** Unfinished attempt, so the client shows "Resume" instead of "Start". */
  openAttemptId: number | null;
}

export interface AttemptRepository {
  summaryForTest(userId: number, testId: number): Promise<TestUserSummary>;
}
