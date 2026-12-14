import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { QueryExecutor } from '../src/infrastructure/db/db.ts';
import { PgAttemptRepository } from '../src/infrastructure/db/repositories/PgAttemptRepository.ts';
import { PgTestRepository } from '../src/infrastructure/db/repositories/PgTestRepository.ts';
import { PgTopicsRepository } from '../src/infrastructure/db/repositories/PgTopicsRepository.ts';
import { PgWordProgressRepository } from '../src/infrastructure/db/repositories/PgWordProgressRepository.ts';

/**
 * Row mapping only: a fake executor returns the rows Postgres would return.
 * The SQL itself needs a real database and is not covered here.
 */
const fakeDb = (rows: object[]) => {
  const queries: { text: string; params: unknown[] | undefined }[] = [];
  const db = {
    query: async (text: string, params?: unknown[]) => {
      queries.push({ text, params });
      return { rows };
    },
  } as unknown as QueryExecutor;
  return { db, queries };
};

const SETTINGS = {
  selection: { mode: 'random', count: 5, includeSubtopics: true },
  showAnswer: 'after_each',
  timeLimitSec: 300,
  shuffleQuestions: true,
  shuffleOptions: true,
};

test('PgTestRepository', async (t) => {
  const row = { id: 10, topic_id: 2, title: 'JS', description: null, settings: SETTINGS, fixed_count: 0 };

  await t.test('maps snake_case columns, only published tests are asked for', async () => {
    const { db, queries } = fakeDb([row]);
    assert.deepEqual(await new PgTestRepository(db).findPublishedById(7, 10), {
      id: 10,
      topicId: 2,
      title: 'JS',
      description: null,
      settings: SETTINGS,
      fixedCount: 0,
    });
    assert.deepEqual(queries[0]!.params, [7, 10]);
    assert.match(queries[0]!.text, /status = 'published'/);
    assert.match(queries[0]!.text, /visible_topics\(\$1\)/, 'only tests in topics the user can see');
  });

  await t.test('null when there is no row', async () => {
    const { db } = fakeDb([]);
    assert.equal(await new PgTestRepository(db).findPublishedById(7, 10), null);
  });

  await t.test('broken settings in the DB fail loudly instead of reaching the client', async () => {
    const { db } = fakeDb([{ ...row, settings: { selection: { mode: 'nope' } } }]);
    await assert.rejects(new PgTestRepository(db).findPublishedById(7, 10));
  });

  await t.test('listPublishedByTopic maps every row', async () => {
    const { db, queries } = fakeDb([row, { ...row, id: 11 }]);
    const list = await new PgTestRepository(db).listPublishedByTopic(7, 2);
    assert.deepEqual(
      list.map((x) => x.id),
      [10, 11],
    );
    assert.deepEqual(queries[0]!.params, [7, 2]);
    assert.match(queries[0]!.text, /visible_topics\(\$1\)/);
  });
});

test('PgAttemptRepository.summaryForTest', async (t) => {
  await t.test('maps the aggregate row, passes user and test', async () => {
    const { db, queries } = fakeDb([{ best_score: 4, last_score: 3, attempts_count: 2, open_attempt_id: 55 }]);
    assert.deepEqual(await new PgAttemptRepository(db).summaryForTest(7, 10), {
      bestScore: 4,
      lastScore: 3,
      attemptsCount: 2,
      openAttemptId: 55,
    });
    assert.deepEqual(queries[0]!.params, [7, 10]);
    assert.match(queries[0]!.text, /kind = 'test'/);
  });

  await t.test('no attempts: nulls and zero', async () => {
    const { db } = fakeDb([{ best_score: null, last_score: null, attempts_count: 0, open_attempt_id: null }]);
    assert.deepEqual(await new PgAttemptRepository(db).summaryForTest(7, 10), {
      bestScore: null,
      lastScore: null,
      attemptsCount: 0,
      openAttemptId: null,
    });
  });
});

test('PgTopicsRepository', async (t) => {
  const row = {
    id: 4,
    parent_id: null,
    title: 'English',
    description: 'Words',
    type: 'vocabulary',
    access: 'shared',
    hidden: false,
    source_lang: 'en',
    target_lang: 'ru',
    position: 2,
    question_count: 0,
    word_count: 12,
    test_count: 1,
  };

  await t.test('findById maps columns, access and counts; visibility for this user', async () => {
    const { db, queries } = fakeDb([row]);
    assert.deepEqual(await new PgTopicsRepository(db).findById(7, 4), {
      id: 4,
      parentId: null,
      title: 'English',
      description: 'Words',
      type: 'vocabulary',
      access: 'shared',
      hidden: false,
      sourceLang: 'en',
      targetLang: 'ru',
      position: 2,
      counts: { questions: 0, words: 12, tests: 1 },
    });
    assert.deepEqual(queries[0]!.params, [7, 4]);
    assert.match(queries[0]!.text, /JOIN visible_topics\(\$1\)/);
  });

  await t.test('hidden is passed through for the author', async () => {
    const { db } = fakeDb([{ ...row, access: 'own', hidden: true }]);
    const topic = await new PgTopicsRepository(db).findById(8, 4);
    assert.equal(topic?.access, 'own');
    assert.equal(topic?.hidden, true);
  });

  await t.test('list, listChildren and findPath filter by the user', async () => {
    const { db, queries } = fakeDb([]);
    const repo = new PgTopicsRepository(db);
    await repo.list(7);
    await repo.listChildren(7, 2);
    await repo.findPath(7, 2);
    assert.deepEqual(
      queries.map((q) => q.params),
      [[7], [7, 2], [7, 2]],
    );
    for (const q of queries) assert.match(q.text, /visible_topics\(\$1\)/);
  });

  await t.test('findById: null when there is no row', async () => {
    const { db } = fakeDb([]);
    assert.equal(await new PgTopicsRepository(db).findById(7, 4), null);
  });

  await t.test('counts only published content', async () => {
    const { db, queries } = fakeDb([]);
    await new PgTopicsRepository(db).list(7);
    assert.equal(queries[0]!.text.match(/status = 'published'/g)?.length, 3); // questions, words, tests
  });

  await t.test('findVocabulary maps the language pair, asks for vocabulary topics only', async () => {
    const { db, queries } = fakeDb([
      { id: 4, parent_id: null, title: 'English', description: 'Words', source_lang: 'en', target_lang: 'ru' },
    ]);
    assert.deepEqual(await new PgTopicsRepository(db).findVocabulary(7, 4), {
      id: 4,
      parentId: null,
      title: 'English',
      description: 'Words',
      sourceLang: 'en',
      targetLang: 'ru',
    });
    assert.deepEqual(queries[0]!.params, [7, 4]);
    assert.match(queries[0]!.text, /type = 'vocabulary'/);
    assert.match(queries[0]!.text, /visible_topics\(\$1\)/);
  });

  await t.test('findVocabulary: null when there is no row (missing or a quiz topic)', async () => {
    const { db } = fakeDb([]);
    assert.equal(await new PgTopicsRepository(db).findVocabulary(7, 2), null);
  });
});

test('PgWordProgressRepository.summaryForVocabulary', async (t) => {
  const dirRow = (direction: string, extra: object) => ({
    direction,
    words: 10,
    studied: 0,
    due: 0,
    boxes: [0, 0, 0, 0, 0],
    next_review_at: null,
    ...extra,
  });

  await t.test('one row per direction becomes one object; new = words - studied', async () => {
    const { db, queries } = fakeDb([
      dirRow('backward', { studied: 2, boxes: [2, 0, 0, 0, 0], next_review_at: new Date('2026-12-12T00:00:00Z') }),
      dirRow('forward', { studied: 4, due: 1, boxes: [1, 2, 1, 0, 0], next_review_at: new Date('2026-12-11T00:00:00Z') }),
    ]);
    assert.deepEqual(await new PgWordProgressRepository(db).summaryForVocabulary(7, 4), {
      words: 10,
      forward: { new: 6, due: 1, boxes: [1, 2, 1, 0, 0] },
      backward: { new: 8, due: 0, boxes: [2, 0, 0, 0, 0] },
      nextReviewAt: new Date('2026-12-11T00:00:00Z'), // the earlier of the two directions
    });
    assert.deepEqual(queries[0]!.params, [7, 4]);
    assert.match(queries[0]!.text, /type = 'vocabulary'/);
    assert.match(queries[0]!.text, /status = 'published'/);
    assert.match(queries[0]!.text, /visible_topics\(\$1\)/, 'hidden subvocabularies of a shared tree are not counted');
  });

  await t.test('nextReviewAt: one direction scheduled, the other not', async () => {
    const at = new Date('2026-12-20T00:00:00Z');
    const { db } = fakeDb([dirRow('forward', {}), dirRow('backward', { studied: 1, next_review_at: at })]);
    assert.equal((await new PgWordProgressRepository(db).summaryForVocabulary(7, 4)).nextReviewAt, at);
  });

  await t.test('nothing studied: every word is new, nextReviewAt is null', async () => {
    const { db } = fakeDb([dirRow('forward', {}), dirRow('backward', {})]);
    const summary = await new PgWordProgressRepository(db).summaryForVocabulary(7, 4);
    assert.equal(summary.forward.new, 10);
    assert.equal(summary.backward.new, 10);
    assert.equal(summary.nextReviewAt, null);
  });
});
