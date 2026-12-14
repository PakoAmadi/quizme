// Usage: npm run seed -w @app/api            fill an empty database
//        npm run seed -w @app/api -- --reset  replace existing learning data
//
// Fills the database with a small development data set (see seed-data.ts).
// Uses a fixed random seed, so every run produces the same data.
import { loadConfig } from '../src/infrastructure/config/config.ts';
import { Database, type QueryExecutor } from '../src/infrastructure/db/db.ts';
import { hash } from '../src/infrastructure/security/hash.ts';
import {
  ATTEMPTS,
  LEITNER_INTERVAL_DAYS,
  QUESTIONS,
  SEED_USERS,
  TESTS,
  TOPIC_SHARES,
  TOPICS,
  WORDS,
  type SeedTest,
  type UserKey,
} from './seed-data.ts';

// Child tables first is not required (CASCADE), but keeps the intent readable
const LEARNING_TABLES = [
  'topic_shares',
  'word_progress',
  'attempt_answers',
  'attempts',
  'test_questions',
  'tests',
  'answer_options',
  'questions',
  'words',
  'generation_jobs',
  'llm_providers',
  'topics',
];

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Deterministic randomness (mulberry32)
// ---------------------------------------------------------------------------
const rng = (() => {
  let a = 20_261_129;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
})();

const randomInt = (min: number, max: number) => min + Math.floor(rng() * (max - min + 1));

const shuffle = <T>(items: readonly T[]): T[] => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = randomInt(0, i);
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
};

const sample = <T>(items: readonly T[], n: number): T[] => shuffle(items).slice(0, n);

const required = <K, V>(map: Map<K, V>, key: K): V => {
  const value = map.get(key);
  if (value === undefined) throw new Error(`Seed data refers to unknown key "${String(key)}"`);
  return value;
};

// ---------------------------------------------------------------------------
// SQL helpers. Table and column names come from this file only, values always
// go through parameters.
// ---------------------------------------------------------------------------
const insertSql = (table: string, row: Record<string, unknown>, returning = '') => {
  const columns = Object.keys(row);
  const placeholders = columns.map((_, i) => `$${i + 1}`);
  return `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders.join(', ')}) ${returning}`;
};

const insertRow = async (tx: QueryExecutor, table: string, row: Record<string, unknown>) => {
  await tx.query(insertSql(table, row), Object.values(row));
};

const insertWithId = async (tx: QueryExecutor, table: string, row: Record<string, unknown>) => {
  const { rows } = await tx.query<{ id: number }>(insertSql(table, row, 'RETURNING id'), Object.values(row));
  return rows[0]!.id;
};

// ---------------------------------------------------------------------------
// In-memory view of what was inserted, used to build attempts
// ---------------------------------------------------------------------------
interface OptionRow {
  id: number;
  position: number;
  text: string;
  isCorrect: boolean;
}
interface QuestionRow {
  id: number;
  topic: string;
  text: string;
  explanation: string;
  published: boolean;
  options: OptionRow[];
}
interface WordRow {
  id: number;
  topic: string;
  term: string;
  translation: string;
  transcription: string | null;
}

type Direction = 'forward' | 'backward';
type Item = { kind: 'question'; question: QuestionRow } | { kind: 'word'; word: WordRow; direction: Direction };

/** The topic and all its descendants. */
const subtreeOf = (topic: string): string[] => [
  topic,
  ...TOPICS.filter((t) => t.parent === topic).flatMap((t) => subtreeOf(t.key)),
];

const config = loadConfig();
if (config.nodeEnv === 'production') {
  console.error('Refusing to seed a production database.');
  process.exit(1);
}
const reset = process.argv.includes('--reset');

const db = new Database(config.db);
try {
  await db.connect();
  await db.transaction(async (tx) => {
    // -- Start from a clean state ------------------------------------------------
    if (reset) {
      await tx.query(`TRUNCATE ${LEARNING_TABLES.join(', ')} RESTART IDENTITY CASCADE`);
      await tx.query('DELETE FROM users WHERE lower(email) = ANY ($1)', [SEED_USERS.map((u) => u.email)]);
    } else {
      const { rows } = await tx.query<{ has: boolean }>('SELECT EXISTS (SELECT 1 FROM topics) AS has');
      if (rows[0]!.has) {
        throw new Error('The database already has learning data. Run with --reset to replace it.');
      }
    }

    // -- Users ---------------------------------------------------------------------
    const userIds = new Map<UserKey, number>();
    for (const u of SEED_USERS) {
      const { rows } = await tx.query<{ id: number }>(
        `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
         ON CONFLICT ((lower(email))) DO UPDATE
           SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash
         RETURNING id`,
        [u.name, u.email, await hash(u.password)],
      );
      const userId = rows[0]!.id;
      // An existing account gets exactly the seed roles
      await tx.query('DELETE FROM user_roles WHERE user_id = $1', [userId]);
      await tx.query('INSERT INTO user_roles (user_id, role) SELECT $1, unnest($2::text[])', [userId, u.roles]);
      userIds.set(u.key, userId);
    }
    const adminId = required(userIds, 'admin');

    // -- Topics (parents come first in TOPICS) ---------------------------------------
    const topicIds = new Map<string, number>();
    const topicOwners = new Map<string, number | null>(); // null: the public catalog
    for (const [position, t] of TOPICS.entries()) {
      const ownerId = t.parent ? required(topicOwners, t.parent) : t.owner ? required(userIds, t.owner) : null;
      const id = await insertWithId(tx, 'topics', {
        parent_id: t.parent ? required(topicIds, t.parent) : null,
        owner_id: ownerId,
        hidden_at: t.hiddenReason ? new Date() : null,
        hidden_by: t.hiddenReason ? adminId : null,
        hidden_reason: t.hiddenReason ?? null,
        title: t.title,
        description: t.description ?? null,
        type: t.type,
        source_lang: t.sourceLang ?? null,
        target_lang: t.targetLang ?? null,
        position,
      });
      topicIds.set(t.key, id);
      topicOwners.set(t.key, ownerId);
    }
    for (const share of TOPIC_SHARES) {
      await insertRow(tx, 'topic_shares', {
        topic_id: required(topicIds, share.topic),
        owner_id: required(topicOwners, share.topic),
        user_id: required(userIds, share.user),
      });
    }

    // -- LLM provider and one finished generation job --------------------------------
    const providerId = await insertWithId(tx, 'llm_providers', {
      name: 'Local Ollama',
      adapter: 'openai-compatible',
      base_url: 'http://localhost:11434/v1',
      model: 'llama3.1:8b',
      params: { temperature: 0.7 },
      is_default: true,
    });
    const jobStarted = new Date(Date.now() - 5 * DAY_MS);
    const jobId = await insertWithId(tx, 'generation_jobs', {
      created_by: adminId,
      provider_id: providerId,
      topic_id: required(topicIds, 'sql'),
      kind: 'quiz',
      request: { count: 1, difficulty: 'medium', language: 'ru' },
      status: 'done',
      tries: 1,
      input_tokens: 850,
      output_tokens: 210,
      created_at: jobStarted,
      started_at: jobStarted,
      finished_at: new Date(jobStarted.getTime() + 14_000),
    });

    // -- Questions with options stored in random positions ----------------------------
    const questions = new Map<string, QuestionRow>();
    for (const q of QUESTIONS) {
      const id = await insertWithId(tx, 'questions', {
        topic_id: required(topicIds, q.topic),
        text: q.text,
        explanation: q.explanation,
        source: q.draftFromLlm ? 'llm' : 'manual',
        status: q.draftFromLlm ? 'draft' : 'published',
        generation_job_id: q.draftFromLlm ? jobId : null,
        created_by: adminId,
      });
      const options: OptionRow[] = [];
      for (const [i, original] of shuffle([0, 1, 2, 3]).entries()) {
        const option = { position: i + 1, text: q.options[original]!, isCorrect: original === 0 };
        const optionId = await insertWithId(tx, 'answer_options', {
          question_id: id,
          position: option.position,
          text: option.text,
          is_correct: option.isCorrect,
        });
        options.push({ id: optionId, ...option });
      }
      questions.set(q.key, {
        id,
        topic: q.topic,
        text: q.text,
        explanation: q.explanation,
        published: !q.draftFromLlm,
        options,
      });
    }

    // -- Words ---------------------------------------------------------------------------
    const words: WordRow[] = [];
    for (const w of WORDS) {
      const id = await insertWithId(tx, 'words', {
        topic_id: required(topicIds, w.topic),
        term: w.term,
        translation: w.translation,
        transcription: w.transcription ?? null,
        example: w.example ?? null,
        status: 'published',
        created_by: adminId,
      });
      words.push({ id, topic: w.topic, term: w.term, translation: w.translation, transcription: w.transcription ?? null });
    }

    // -- Tests ---------------------------------------------------------------------------
    const tests = new Map<string, { id: number; test: SeedTest }>();
    for (const t of TESTS) {
      const id = await insertWithId(tx, 'tests', {
        topic_id: required(topicIds, t.topic),
        title: t.title,
        settings: t.settings,
        status: 'published',
        created_by: adminId,
      });
      for (const [i, key] of (t.questions ?? []).entries()) {
        await insertRow(tx, 'test_questions', {
          test_id: id,
          question_id: required(questions, key).id,
          position: i + 1,
        });
      }
      tests.set(t.key, { id, test: t });
    }

    // -- Attempts: what the quiz engine would choose and record ------------------------
    const pickItems = (t: SeedTest): Item[] => {
      const { selection, direction, shuffleQuestions } = t.settings;
      const topics = selection.mode !== 'fixed' && selection.includeSubtopics ? subtreeOf(t.topic) : [t.topic];
      const randomCount = selection.mode === 'random' ? selection.count : selection.mode === 'mixed' ? selection.randomCount : 0;

      let items: Item[];
      if (direction) {
        const pool = words.filter((w) => topics.includes(w.topic));
        items = sample(pool, randomCount).map((word) => ({
          kind: 'word',
          word,
          direction: direction === 'both' ? (rng() < 0.5 ? 'forward' : 'backward') : direction,
        }));
      } else {
        const fixed = (t.questions ?? []).map((key) => required(questions, key));
        const pool = [...questions.values()].filter(
          (q) => q.published && topics.includes(q.topic) && !fixed.includes(q),
        );
        items = [...fixed, ...sample(pool, randomCount)].map((question) => ({ kind: 'question', question }));
      }
      return shuffleQuestions ? shuffle(items) : items;
    };

    /** The item exactly as the user sees it, plus the correct position (server-only). */
    const snapshotOf = (item: Item, shuffleOptions: boolean) => {
      if (item.kind === 'question') {
        const { question: q } = item;
        const shown = shuffleOptions ? shuffle(q.options) : q.options;
        return {
          snapshot: {
            kind: 'question',
            text: q.text,
            explanation: q.explanation,
            options: shown.map((o) => ({ id: o.id, text: o.text })),
          },
          correct: shown.findIndex((o) => o.isCorrect) + 1,
        };
      }
      const { word, direction } = item;
      const distractors = sample(
        words.filter((w) => w.topic === word.topic && w.id !== word.id),
        3,
      );
      const shown = shuffle([word, ...distractors]);
      const forward = direction === 'forward';
      return {
        snapshot: {
          kind: 'word',
          direction,
          prompt: forward ? word.term : word.translation,
          transcription: forward ? word.transcription : null,
          options: shown.map((w) => ({ wordId: w.id, text: forward ? w.translation : w.term })),
        },
        correct: shown.indexOf(word) + 1,
      };
    };

    interface Progress {
      box: number;
      correct: number;
      wrong: number;
      last: Date;
    }
    const progress = new Map<string, { userId: number; wordId: number; direction: Direction; p: Progress }>();
    const now = Date.now();

    // Oldest first, so spaced-repetition boxes evolve in the right order
    const chronological = [...ATTEMPTS].sort((a, b) => b.daysAgo - a.daysAgo);
    for (const a of chronological) {
      const userId = required(userIds, a.user);
      const { id: testId, test } = required(tests, a.test);
      const items = pickItems(test);
      const answeredCount = a.answered ?? items.length;

      const startedAt = new Date(now - a.daysAgo * DAY_MS - randomInt(2 * 60, 6 * 60) * 60_000);
      const { timeLimitSec, shuffleOptions } = test.settings;
      const rows: Record<string, unknown>[] = [];
      let clock = startedAt.getTime();
      let score = 0;

      for (const [i, item] of items.entries()) {
        const { snapshot, correct } = snapshotOf(item, shuffleOptions);
        const row: Record<string, unknown> = {
          position: i + 1,
          question_id: item.kind === 'question' ? item.question.id : null,
          word_id: item.kind === 'word' ? item.word.id : null,
          direction: item.kind === 'word' ? item.direction : null,
          snapshot,
        };
        if (i < answeredCount) {
          const isCorrect = rng() < a.skill;
          const wrong = [1, 2, 3, 4].filter((p) => p !== correct);
          const timeMs = randomInt(3_000, 15_000);
          clock += timeMs;
          const answeredAt = new Date(clock);
          Object.assign(row, {
            selected: isCorrect ? correct : wrong[randomInt(0, 2)],
            is_correct: isCorrect,
            time_ms: timeMs,
            answered_at: answeredAt,
          });
          if (isCorrect) score++;

          if (item.kind === 'word') {
            const key = `${userId}:${item.word.id}:${item.direction}`;
            const entry = progress.get(key) ?? {
              userId,
              wordId: item.word.id,
              direction: item.direction,
              p: { box: 1, correct: 0, wrong: 0, last: answeredAt },
            };
            entry.p.box = isCorrect ? Math.min(entry.p.box + 1, 5) : 1;
            entry.p[isCorrect ? 'correct' : 'wrong']++;
            entry.p.last = answeredAt;
            progress.set(key, entry);
          }
        }
        rows.push(row);
      }

      const finished = answeredCount === items.length;
      const attemptId = await insertWithId(tx, 'attempts', {
        user_id: userId,
        test_id: testId,
        settings: test.settings,
        started_at: startedAt,
        deadline_at: timeLimitSec ? new Date(startedAt.getTime() + timeLimitSec * 1000) : null,
        finished_at: finished ? new Date(clock + 1_000) : null,
        total: items.length,
        score: finished ? score : null,
      });
      for (const row of rows) await insertRow(tx, 'attempt_answers', { attempt_id: attemptId, ...row });
    }

    for (const { userId, wordId, direction, p } of progress.values()) {
      const intervalDays = LEITNER_INTERVAL_DAYS[p.box - 1]!;
      await insertRow(tx, 'word_progress', {
        user_id: userId,
        word_id: wordId,
        direction,
        box: p.box,
        next_review_at: new Date(p.last.getTime() + intervalDays * DAY_MS),
        last_reviewed_at: p.last,
        correct_count: p.correct,
        wrong_count: p.wrong,
      });
    }
  });

  // -- Summary --------------------------------------------------------------------------
  console.log('Seed complete:');
  for (const table of ['users', 'user_roles', ...[...LEARNING_TABLES].reverse()]) {
    const { rows } = await db.query<{ count: number }>(`SELECT count(*)::int AS count FROM ${table}`);
    console.log(`  ${table.padEnd(16)} ${rows[0]!.count}`);
  }
  console.log(`Accounts: ${SEED_USERS.map((u) => `${u.email} (${u.roles.join(', ')})`).join('; ')}. Passwords are in scripts/seed-data.ts`);
} catch (error) {
  console.error('Seed failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.disconnect();
}
