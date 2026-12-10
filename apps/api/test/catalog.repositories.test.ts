import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { QueryExecutor } from '../src/infrastructure/db/db.ts';
import { PgAttemptRepository } from '../src/infrastructure/db/repositories/PgAttemptRepository.ts';
import { PgTestRepository } from '../src/infrastructure/db/repositories/PgTestRepository.ts';
import { PgTopicsRepository } from '../src/infrastructure/db/repositories/PgTopicsRepository.ts';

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
    assert.deepEqual(await new PgTestRepository(db).findPublishedById(10), {
      id: 10,
      topicId: 2,
      title: 'JS',
      description: null,
      settings: SETTINGS,
      fixedCount: 0,
    });
    assert.deepEqual(queries[0]!.params, [10]);
    assert.match(queries[0]!.text, /status = 'published'/);
  });

  await t.test('null when there is no row', async () => {
    const { db } = fakeDb([]);
    assert.equal(await new PgTestRepository(db).findPublishedById(10), null);
  });

  await t.test('broken settings in the DB fail loudly instead of reaching the client', async () => {
    const { db } = fakeDb([{ ...row, settings: { selection: { mode: 'nope' } } }]);
    await assert.rejects(new PgTestRepository(db).findPublishedById(10));
  });

  await t.test('listPublishedByTopic maps every row', async () => {
    const { db, queries } = fakeDb([row, { ...row, id: 11 }]);
    const list = await new PgTestRepository(db).listPublishedByTopic(2);
    assert.deepEqual(
      list.map((x) => x.id),
      [10, 11],
    );
    assert.deepEqual(queries[0]!.params, [2]);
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
    source_lang: 'en',
    target_lang: 'ru',
    position: 2,
    question_count: 0,
    word_count: 12,
    test_count: 1,
  };

  await t.test('findById maps columns and counts', async () => {
    const { db, queries } = fakeDb([row]);
    assert.deepEqual(await new PgTopicsRepository(db).findById(4), {
      id: 4,
      parentId: null,
      title: 'English',
      description: 'Words',
      type: 'vocabulary',
      sourceLang: 'en',
      targetLang: 'ru',
      position: 2,
      counts: { questions: 0, words: 12, tests: 1 },
    });
    assert.deepEqual(queries[0]!.params, [4]);
  });

  await t.test('findById: null when there is no row', async () => {
    const { db } = fakeDb([]);
    assert.equal(await new PgTopicsRepository(db).findById(4), null);
  });

  await t.test('counts only published content', async () => {
    const { db, queries } = fakeDb([]);
    await new PgTopicsRepository(db).list();
    assert.equal(queries[0]!.text.match(/status = 'published'/g)?.length, 3); // questions, words, tests
  });
});
