import type {
  DirectionProgress,
  VocabularyUserSummary,
  WordProgressRepository,
} from '../../../application/vocabulary/ports.ts';
import type { QueryExecutor } from '../db.ts';

type Direction = 'forward' | 'backward';

interface DirectionRow {
  direction: Direction;
  words: number; // the same in both rows
  studied: number;
  due: number;
  boxes: number[]; // int[] is parsed to numbers; bigint[] would come back as strings
  next_review_at: Date | null;
}

const toProgress = (row: DirectionRow): DirectionProgress => ({
  new: row.words - row.studied,
  due: row.due,
  boxes: row.boxes,
});

const earliest = (a: Date | null, b: Date | null): Date | null => (a && b ? (a < b ? a : b) : (a ?? b));

export class PgWordProgressRepository implements WordProgressRepository {
  readonly #db: QueryExecutor;

  constructor(db: QueryExecutor) {
    this.#db = db;
  }

  async summaryForVocabulary(userId: number, topicId: number): Promise<VocabularyUserSummary> {
    // The subtree follows vocabulary children the user can see: a hidden
    // subvocabulary in a tree shared with them is not counted (its author still
    // sees it). Progress of archived or draft words is left out, so it never
    // shows up as "due".
    // One row per direction, even with no progress at all (LEFT JOIN from VALUES).
    const { rows } = await this.#db.query<DirectionRow>(
      `WITH RECURSIVE vis AS MATERIALIZED (
              SELECT topic_id FROM visible_topics($1)
            ),
            sub AS (
              SELECT t.id FROM topics t JOIN vis ON vis.topic_id = t.id
               WHERE t.id = $2 AND t.type = 'vocabulary'
              UNION ALL
              SELECT t.id FROM topics t
                JOIN sub ON t.parent_id = sub.id AND t.type = 'vocabulary'
                JOIN vis ON vis.topic_id = t.id
            ),
            w AS (
              SELECT w.id FROM words w JOIN sub ON w.topic_id = sub.id WHERE w.status = 'published'
            ),
            p AS (
              SELECT p.direction, p.box, p.next_review_at
                FROM word_progress p JOIN w ON w.id = p.word_id
               WHERE p.user_id = $1
            )
       SELECT d.direction,
              (SELECT count(*) FROM w)::int                                  AS words,
              count(p.box)::int                                              AS studied,
              count(*) FILTER (WHERE p.next_review_at <= now())::int          AS due,
              ARRAY[count(*) FILTER (WHERE p.box = 1),
                    count(*) FILTER (WHERE p.box = 2),
                    count(*) FILTER (WHERE p.box = 3),
                    count(*) FILTER (WHERE p.box = 4),
                    count(*) FILTER (WHERE p.box = 5)]::int[]                AS boxes,
              min(p.next_review_at) FILTER (WHERE p.next_review_at > now())   AS next_review_at
         FROM (VALUES ('forward'), ('backward')) AS d (direction)
         LEFT JOIN p ON p.direction = d.direction
        GROUP BY d.direction`,
      [userId, topicId],
    );
    const forward = rows.find((r) => r.direction === 'forward')!;
    const backward = rows.find((r) => r.direction === 'backward')!;
    return {
      words: forward.words,
      forward: toProgress(forward),
      backward: toProgress(backward),
      nextReviewAt: earliest(forward.next_review_at, backward.next_review_at),
    };
  }
}
