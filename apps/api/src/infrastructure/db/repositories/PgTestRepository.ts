import { TestSettings } from '@app/shared';
import type { TestRecord, TestRepository } from '../../../application/tests/ports.ts';
import type { QueryExecutor } from '../db.ts';

interface TestRow {
  id: number;
  topic_id: number;
  title: string;
  description: string | null;
  settings: unknown;
  fixed_count: number;
}

const SELECT_TESTS = `
  SELECT t.id,
         t.topic_id,
         t.title,
         t.description,
         t.settings,
         (SELECT count(*) FROM test_questions tq WHERE tq.test_id = t.id) AS fixed_count
    FROM tests t
    -- only tests in topics the user can see ($1 = user id); others are not found
    JOIN visible_topics($1) v ON v.topic_id = t.topic_id`;

// settings is jsonb: parse it, so broken data fails here with a clear error
const toRecord = (row: TestRow): TestRecord => ({
  id: row.id,
  topicId: row.topic_id,
  title: row.title,
  description: row.description,
  settings: TestSettings.parse(row.settings),
  fixedCount: row.fixed_count,
});

export class PgTestRepository implements TestRepository {
  readonly #db: QueryExecutor;

  constructor(db: QueryExecutor) {
    this.#db = db;
  }

  async findPublishedById(userId: number, id: number) {
    const { rows } = await this.#db.query<TestRow>(
      `${SELECT_TESTS} WHERE t.id = $2 AND t.status = 'published'`,
      [userId, id],
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async listPublishedByTopic(userId: number, topicId: number) {
    const { rows } = await this.#db.query<TestRow>(
      `${SELECT_TESTS} WHERE t.topic_id = $2 AND t.status = 'published' ORDER BY t.title`,
      [userId, topicId],
    );
    return rows.map(toRecord);
  }
}
