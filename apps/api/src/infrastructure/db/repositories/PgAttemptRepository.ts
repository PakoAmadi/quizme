import type { AttemptRepository, TestUserSummary } from '../../../application/attempts/ports.ts';
import type { QueryExecutor } from '../db.ts';

interface SummaryRow {
  best_score: number | null;
  last_score: number | null;
  attempts_count: number;
  open_attempt_id: number | null;
}

export class PgAttemptRepository implements AttemptRepository {
  readonly #db: QueryExecutor;

  constructor(db: QueryExecutor) {
    this.#db = db;
  }

  async summaryForTest(userId: number, testId: number): Promise<TestUserSummary> {
    // An aggregate without GROUP BY always returns exactly one row
    const { rows } = await this.#db.query<SummaryRow>(
      `SELECT max(score) FILTER (WHERE finished_at IS NOT NULL)                              AS best_score,
              (array_agg(score ORDER BY finished_at DESC) FILTER (WHERE finished_at IS NOT NULL))[1] AS last_score,
              count(*) FILTER (WHERE finished_at IS NOT NULL)                                AS attempts_count,
              max(id) FILTER (WHERE finished_at IS NULL)                                     AS open_attempt_id
         FROM attempts
        WHERE user_id = $1 AND test_id = $2 AND kind = 'test'`,
      [userId, testId],
    );
    const row = rows[0]!;
    return {
      bestScore: row.best_score,
      lastScore: row.last_score,
      attemptsCount: row.attempts_count,
      openAttemptId: row.open_attempt_id,
    };
  }
}
