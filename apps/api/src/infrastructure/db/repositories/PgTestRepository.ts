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
    FROM tests t`;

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

  async findPublishedById(id: number) {
    const { rows } = await this.#db.query<TestRow>(
      `${SELECT_TESTS} WHERE t.id = $1 AND t.status = 'published'`,
      [id],
    );
    return rows[0] ? toRecord(rows[0]) : null;
  }

  async listPublishedByTopic(topicId: number) {
    const { rows } = await this.#db.query<TestRow>(
      `${SELECT_TESTS} WHERE t.topic_id = $1 AND t.status = 'published' ORDER BY t.title`,
      [topicId],
    );
    return rows.map(toRecord);
  }
}
