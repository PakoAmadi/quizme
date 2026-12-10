import type {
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

const SELECT_TOPICS = `SELECT t.id, t.parent_id, t.title, t.description, t.type,
               t.source_lang, t.target_lang, t.position,
               coalesce(q.n, 0) AS question_count,
               coalesce(w.n, 0) AS word_count,
               coalesce(s.n, 0) AS test_count
          FROM topics t
          LEFT JOIN (SELECT topic_id, count(*) AS n FROM questions
                      WHERE status = 'published' GROUP BY topic_id) q ON q.topic_id = t.id
          LEFT JOIN (SELECT topic_id, count(*) AS n FROM words
                      WHERE status = 'published' GROUP BY topic_id) w ON w.topic_id = t.id
          LEFT JOIN (SELECT topic_id, count(*) AS n FROM tests
                      WHERE status = 'published' GROUP BY topic_id) s ON s.topic_id = t.id`;


export class PgTopicsRepository implements TopicsRepository {

    readonly #db: QueryExecutor;

    constructor(db: QueryExecutor) {
        this.#db = db;
    }

    async findById(id: number): Promise<TopicRecord | null> {
        const {rows} = await this.#db.query<TopicRow>( `${SELECT_TOPICS} 
          WHERE t.id = $1`, [id]);

        return rows[0] ? toRecord(rows[0]) : null;
    }

    async findPath(id: number): Promise<TopicCrumb[]> {
        const {rows} = await this.#db.query<TopicCrumb>(`
             WITH RECURSIVE path AS (
                   SELECT id, parent_id, title, 0 AS depth
                     FROM topics
                    WHERE id = $1
                   UNION ALL
                   SELECT t.id, t.parent_id, t.title, p.depth + 1
                     FROM topics t
                     JOIN path p ON t.id = p.parent_id
                 )
                 SELECT id, title FROM path ORDER BY depth DESC`, [id]);
        return rows;
    }

    async list(): Promise<TopicRecord[]> {
        const {rows} = await this.#db.query<TopicRow>( `${SELECT_TOPICS} ORDER BY t.parent_id NULLS FIRST, t.position, lower(t.title)`);

        return rows.map(toRecord);
    }

    async listChildren(parentId: number): Promise<TopicRecord[]> {
        const {rows} = await this.#db.query<TopicRow>(`${SELECT_TOPICS} 
          WHERE t.parent_id = $1
         ORDER BY t.parent_id NULLS FIRST, t.position, lower(t.title)`, [parentId]);

        return rows.map(toRecord);
    }

    async findVocabulary(id: number): Promise<VocabularyRecord | null> {
        const {rows} = await this.#db.query<VocabularyRow>(
          `SELECT id, parent_id, title, description, source_lang, target_lang
              FROM topics
             WHERE id = $1 AND type = 'vocabulary'`, [id]);

        return rows[0] ? toVocabularyRecord(rows[0]) : null;
    }

}

