import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeCatalogUseCases } from '../src/application/catalog/catalogUseCases.ts';
import { questionCountOf } from '../src/application/tests/ports.ts';
import { TestNotFoundError, TopicNotFoundError, VocabularyNotFoundError } from '../src/domain/errors.ts';
import {
  EMPTY_SUMMARY,
  SAMPLE_TESTS,
  SAMPLE_TOPICS,
  emptyVocabularySummary,
  fakeCatalogRepos,
  settings,
  testRecord,
} from './catalogFixtures.ts';

const setup = (opts: Parameters<typeof fakeCatalogRepos>[0] = {}) => {
  const repos = fakeCatalogRepos({ topics: SAMPLE_TOPICS, tests: SAMPLE_TESTS, ...opts });
  return { catalog: makeCatalogUseCases(repos), calls: repos.calls };
};

test('questionCountOf', async (t) => {
  await t.test('fixed: the size of the fixed set', () => {
    assert.equal(questionCountOf(testRecord({ id: 1, topicId: 1, fixedCount: 7 })), 7);
  });

  await t.test('random: the sample size, the fixed set is ignored', () => {
    const s = settings({ selection: { mode: 'random', count: 15, includeSubtopics: true } });
    assert.equal(questionCountOf(testRecord({ id: 1, topicId: 1, settings: s, fixedCount: 4 })), 15);
  });

  await t.test('mixed: fixed set plus the random part', () => {
    const s = settings({ selection: { mode: 'mixed', randomCount: 5, includeSubtopics: false } });
    assert.equal(questionCountOf(testRecord({ id: 1, topicId: 1, settings: s, fixedCount: 3 })), 8);
  });
});

test('catalog: listTopics', async (t) => {
  await t.test('returns the flat list from the repository as is', async () => {
    const { catalog } = setup();
    assert.deepEqual(await catalog.listTopics(), SAMPLE_TOPICS);
  });

  await t.test('no topics: an empty list, not an error', async () => {
    const { catalog } = setup({ topics: [] });
    assert.deepEqual(await catalog.listTopics(), []);
  });
});

test('catalog: getTopic', async (t) => {
  await t.test('topic with path, children and published tests', async () => {
    const { catalog } = setup();
    const details = await catalog.getTopic(2);
    assert.equal(details.topic.id, 2);
    assert.deepEqual(details.path, [
      { id: 1, title: 'Programming' },
      { id: 2, title: 'JavaScript' },
    ]);
    assert.deepEqual(details.children, []);
    assert.deepEqual(
      details.tests.map((x) => x.id),
      [10],
    );
  });

  await t.test('a root topic: path is the topic itself, children are listed', async () => {
    const { catalog } = setup();
    const details = await catalog.getTopic(1);
    assert.deepEqual(details.path, [{ id: 1, title: 'Programming' }]);
    assert.deepEqual(
      details.children.map((c) => c.id),
      [2, 3],
    );
    assert.deepEqual(details.tests, []);
  });

  await t.test('unknown id: TopicNotFoundError, and nothing else is queried', async () => {
    const { catalog, calls } = setup();
    await assert.rejects(catalog.getTopic(999), TopicNotFoundError);
    assert.deepEqual(calls, ['topics.findById:999']);
  });
});

test('catalog: getTest', async (t) => {
  await t.test('a published test with the user summary and the question count', async () => {
    const summary = { bestScore: 4, lastScore: 3, attemptsCount: 2, openAttemptId: 55 };
    const { catalog, calls } = setup({ summaries: new Map([['7:10', summary]]) });

    const details = await catalog.getTest(10, 7);
    assert.equal(details.id, 10);
    assert.equal(details.title, 'JS basics');
    assert.equal(details.questionCount, 5); // mixed: 2 fixed + 3 random
    assert.equal(details.bestScore, 4);
    assert.equal(details.lastScore, 3);
    assert.equal(details.attemptsCount, 2);
    assert.equal(details.openAttemptId, 55);
    assert.ok(calls.includes('attempts.summaryForTest:7:10'), 'summary is asked for this user and test');
  });

  await t.test('no attempts yet: an empty summary', async () => {
    const { catalog } = setup();
    const details = await catalog.getTest(10, 8);
    assert.deepEqual(
      {
        bestScore: details.bestScore,
        lastScore: details.lastScore,
        attemptsCount: details.attemptsCount,
        openAttemptId: details.openAttemptId,
      },
      EMPTY_SUMMARY,
    );
  });

  await t.test('missing or unpublished test: TestNotFoundError, attempts are not queried', async () => {
    const { catalog, calls } = setup();
    await assert.rejects(catalog.getTest(999, 7), TestNotFoundError);
    assert.ok(!calls.some((c) => c.startsWith('attempts.')));
  });
});

test('catalog: getVocabulary', async (t) => {
  await t.test('the vocabulary, its word count and the progress of this user', async () => {
    const summary = {
      words: 3,
      forward: { new: 1, due: 1, boxes: [1, 1, 0, 0, 0] },
      backward: { new: 3, due: 0, boxes: [0, 0, 0, 0, 0] },
      nextReviewAt: new Date('2026-12-11T09:00:00Z'),
    };
    const { catalog, calls } = setup({ vocabularySummaries: new Map([['7:4', summary]]) });

    assert.deepEqual(await catalog.getVocabulary(4, 7), {
      vocabulary: { id: 4, parentId: null, title: 'English', description: null, sourceLang: 'en', targetLang: 'ru' },
      words: 3,
      progress: { forward: summary.forward, backward: summary.backward, nextReviewAt: summary.nextReviewAt },
    });
    assert.deepEqual(calls, ['topics.findVocabulary:4', 'wordProgress.summaryForVocabulary:7:4']);
  });

  await t.test('nothing studied yet: every word is new', async () => {
    const { catalog } = setup({ vocabularySummaries: new Map([['7:4', emptyVocabularySummary(5)]]) });
    const { words, progress } = await catalog.getVocabulary(4, 7);
    assert.equal(words, 5);
    assert.deepEqual(progress.forward, { new: 5, due: 0, boxes: [0, 0, 0, 0, 0] });
    assert.equal(progress.nextReviewAt, null);
  });

  for (const [what, id] of [
    ['a quiz topic', 2],
    ['an unknown id', 999],
  ] as const) {
    await t.test(`${what}: VocabularyNotFoundError, nothing else is queried`, async () => {
      const { catalog, calls } = setup();
      await assert.rejects(catalog.getVocabulary(id, 7), VocabularyNotFoundError);
      assert.deepEqual(calls, [`topics.findVocabulary:${id}`]);
    });
  }
});
