import type {
    TopicAccess,
    TopicCrumb,
    TopicRecord,
    TopicsRepository,
    TopicType,
    VocabularyRecord
} from "../../../application/catalog/topics.js";
import type {QueryExecutor} from "../db.js";

interface TopicRow {
    id: number;
    parent_id: number | null;
    title: string;
    description: string | null;
    type: TopicType;
    access: TopicAccess;
    hidden: boolean;
    source_lang: string | null;
    target_lang: string | null;
    position: number;
    question_count: number; // count() is bigint -> number (parser in db.ts)
    word_count: number;
    test_count: number;
}

interface VocabularyRow {
    id: number;
    parent_id: number | null;
    title: string;
    description: string | null;
    source_lang: string; // NOT NULL for vocabulary topics (CHECK topics_langs_match_type)
    target_lang: string;
}


const toRecord = (row: TopicRow): TopicRecord => ({
    id: row.id,
    parentId: row.parent_id,
    title: row.title,
    description: row.description,
    type: row.type,
    access: row.access,
    hidden: row.hidden,
    sourceLang: row.source_lang,
    targetLang: row.target_lang,
    position: row.position,
    counts: { questions: row.question_count, words: row.word_count, tests: row.test_count },
});

const toVocabularyRecord = (row: VocabularyRow): VocabularyRecord => ({
    id: row.id,
    parentId: row.parent_id,
    title: row.title,
    description: row.description,
    sourceLang: row.source_lang,
    targetLang: row.target_lang,
});

// Visibility: only topics from visible_topics($1) (catalog, own, shared with the
// user), so $1 is always the user id. Anything else is simply not found (404).
const SELECT_TOPICS = `SELECT t.id, t.parent_id, t.title, t.description, t.type,
               v.access, v.hidden,
               t.source_lang, t.target_lang, t.position,
               coalesce(q.n, 0) AS question_count,
               coalesce(w.n, 0) AS word_count,
               coalesce(s.n, 0) AS test_count
          FROM topics t
          JOIN visible_topics($1) v ON v.topic_id = t.id
          LEFT JOIN (SELECT topic_id, count(*) AS n FROM questions
                      WHERE status = 'published' GROUP BY topic_id) q ON q.topic_id = t.id
          LEFT JOIN (SELECT topic_id, count(*) AS n FROM words
                      WHERE status = 'published' GROUP BY topic_id) w ON w.topic_id = t.id
          LEFT JOIN (SELECT topic_id, count(*) AS n FROM tests
                      WHERE status = 'published' GROUP BY topic_id) s ON s.topic_id = t.id`;

const ORDER_TOPICS = 'ORDER BY t.parent_id NULLS FIRST, t.position, lower(t.title)';


export class PgTopicsRepository implements TopicsRepository {

    readonly #db: QueryExecutor;

    constructor(db: QueryExecutor) {
        this.#db = db;
    }

    async findById(userId: number, id: number): Promise<TopicRecord | null> {
        const {rows} = await this.#db.query<TopicRow>(`${SELECT_TOPICS}
          WHERE t.id = $2`, [userId, id]);

        return rows[0] ? toRecord(rows[0]) : null;
    }

    async findPath(userId: number, id: number): Promise<TopicCrumb[]> {
        // The visible set is computed once (not per recursion step). The walk up
        // stops at the first ancestor the user cannot see: for a subtree shared
        // with them, the path starts at the shared topic, not at the author's root.
        const {rows} = await this.#db.query<TopicCrumb>(`
             WITH RECURSIVE vis AS MATERIALIZED (
                   SELECT topic_id FROM visible_topics($1)
                 ),
                 path AS (
                   SELECT t.id, t.parent_id, t.title, 0 AS depth
                     FROM topics t
                     JOIN vis ON vis.topic_id = t.id
                    WHERE t.id = $2
                   UNION ALL
                   SELECT t.id, t.parent_id, t.title, p.depth + 1
                     FROM topics t
                     JOIN path p ON t.id = p.parent_id
                     JOIN vis ON vis.topic_id = t.id
                 )
                 SELECT id, title FROM path ORDER BY depth DESC`, [userId, id]);
        return rows;
    }

    async list(userId: number): Promise<TopicRecord[]> {
        const {rows} = await this.#db.query<TopicRow>(`${SELECT_TOPICS} ${ORDER_TOPICS}`, [userId]);

        return rows.map(toRecord);
    }

    async listChildren(userId: number, parentId: number): Promise<TopicRecord[]> {
        const {rows} = await this.#db.query<TopicRow>(`${SELECT_TOPICS}
          WHERE t.parent_id = $2
         ${ORDER_TOPICS}`, [userId, parentId]);

        return rows.map(toRecord);
    }

    async findVocabulary(userId: number, id: number): Promise<VocabularyRecord | null> {
        const {rows} = await this.#db.query<VocabularyRow>(
          `SELECT t.id, t.parent_id, t.title, t.description, t.source_lang, t.target_lang
              FROM topics t
              JOIN visible_topics($1) v ON v.topic_id = t.id
             WHERE t.id = $2 AND t.type = 'vocabulary'`, [userId, id]);

        return rows[0] ? toVocabularyRecord(rows[0]) : null;
    }

}
