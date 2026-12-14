import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AuthUseCases } from '../src/application/auth/authUseCases.ts';
import type { AuthUser } from '../src/application/auth/ports.ts';
import { makeCatalogUseCases } from '../src/application/catalog/catalogUseCases.ts';
import { makeAuthController } from '../src/interfaces/http/controllers/authController.ts';
import { makeTopicsController } from '../src/interfaces/http/controllers/topicsController.ts';
import { RouterDispatcher } from '../src/interfaces/http/router/RouterDispatcher.ts';
import { createRoutes } from '../src/interfaces/http/routes.ts';
import { makeAuthStage, sessionCookieStrategy } from '../src/interfaces/http/stages/authStage.ts';
import {
  PRIVATE_TESTS,
  PRIVATE_TOPICS,
  SAMPLE_TESTS,
  SAMPLE_TOPICS,
  emptyVocabularySummary,
  fakeCatalogRepos,
  privateVisibility,
} from './catalogFixtures.ts';
import { mockReq, mockRes } from './helpers.ts';

/**
 * The real route table, stages and controllers; only the repositories and the
 * session store are fakes. Checks what a client actually gets over HTTP.
 * The session user is 7: they see the catalog and topic 21, shared with them
 * from author 8's private tree (see privateVisibility).
 */
const setup = () => {
  const user: AuthUser = { id: 7, roles: ['quiz_creator'] };
  const sessions = { findUser: async (token: string) => (token === 'good' ? user : null) };
  const authStage = makeAuthStage([sessionCookieStrategy({ sessions, cookieName: 'sid' })]);

  const repos = fakeCatalogRepos({
    topics: [...SAMPLE_TOPICS, ...PRIVATE_TOPICS],
    tests: [...SAMPLE_TESTS, ...PRIVATE_TESTS],
    visibleTo: privateVisibility,
    vocabularySummaries: new Map([['7:4', emptyVocabularySummary(3)]]),
  });
  const controllers = {
    // auth handlers are not called in these tests
    auth: makeAuthController({} as AuthUseCases, { cookieName: 'sid', secure: false }),
    topic: makeTopicsController(makeCatalogUseCases(repos)),
  };
  const dispatcher = new RouterDispatcher(createRoutes({ controllers, authStage }));

  const request = async (method: string, url: string, { signedIn = true } = {}) => {
    const { res, state } = mockRes();
    await dispatcher.dispatch(mockReq({ method, url, headers: signedIn ? { cookie: 'sid=good' } : {} }), res);
    return state;
  };
  return { request, calls: repos.calls };
};

test('GET /api/topics', async (t) => {
  await t.test('200 with the flat list of what the user can see, with access and hidden', async () => {
    const { request, calls } = setup();
    const res = await request('GET', '/api/topics');
    assert.equal(res.statusCode, 200);
    assert.deepEqual(
      res.body.topics.map((x: { id: number }) => x.id),
      [1, 2, 3, 4, 21],
    );
    assert.deepEqual(res.body.topics[1].counts, { questions: 5, words: 0, tests: 1 });
    assert.equal(res.body.topics[0].access, 'catalog');
    assert.equal(res.body.topics[0].hidden, false);
    assert.deepEqual(calls, ['topics.list:7'], 'for the session user');
  });

  await t.test('401 without a session, the repository is not touched', async () => {
    const { request, calls } = setup();
    const res = await request('GET', '/api/topics', { signedIn: false });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.code, 'UNAUTHORIZED');
    assert.deepEqual(calls, []);
  });

  await t.test('405 with Allow for other methods', async () => {
    const { request } = setup();
    const res = await request('POST', '/api/topics');
    assert.equal(res.statusCode, 405);
    assert.equal(res.headers['allow'], 'GET');
  });
});

test('GET /api/topics/:id', async (t) => {
  await t.test('200: topic, path, children, tests', async () => {
    const { request } = setup();
    const res = await request('GET', '/api/topics/2');
    assert.equal(res.statusCode, 200);
    assert.deepEqual(Object.keys(res.body).sort(), ['children', 'path', 'tests', 'topic']);
    assert.equal(res.body.topic.title, 'JavaScript');
    assert.deepEqual(res.body.path, [
      { id: 1, title: 'Programming' },
      { id: 2, title: 'JavaScript' },
    ]);
    assert.equal(res.body.tests[0].id, 10);
  });

  for (const [what, id] of [
    ['an unknown id', 999],
    ["someone else's private topic", 20],
    ['a hidden topic in a shared subtree', 22],
  ] as const) {
    await t.test(`404 TOPIC_NOT_FOUND for ${what}`, async () => {
      const { request } = setup();
      const res = await request('GET', `/api/topics/${id}`);
      assert.equal(res.statusCode, 404);
      assert.equal(res.body.code, 'TOPIC_NOT_FOUND');
    });
  }

  await t.test('200 for a shared topic: the path starts at it', async () => {
    const { request } = setup();
    const res = await request('GET', '/api/topics/21');
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body.path, [{ id: 21, title: 'Algorithms' }]);
    assert.deepEqual(res.body.children, []);
  });

  for (const bad of ['abc', '0', '05', '1.5', '-1', '99999999999999999']) {
    await t.test(`400 VALIDATION_ERROR for id ${JSON.stringify(bad)}, before any DB query`, async () => {
      const { request, calls } = setup();
      const res = await request('GET', `/api/topics/${bad}`);
      assert.equal(res.statusCode, 400);
      assert.equal(res.body.code, 'VALIDATION_ERROR');
      assert.ok(res.body.details.id);
      assert.deepEqual(calls, []);
    });
  }

  await t.test('auth runs before params validation: 401, not 400, without a session', async () => {
    const { request } = setup();
    const res = await request('GET', '/api/topics/abc', { signedIn: false });
    assert.equal(res.statusCode, 401);
  });
});

// Block A, not implemented yet. Turn each into a real test together with the code.
test.todo('GET /api/tests/:id: 200 with the test, questionCount and the user summary (bestScore, lastScore, attemptsCount, openAttemptId)');
test.todo('GET /api/tests/:id: 404 TEST_NOT_FOUND for a missing, draft or archived test');
test.todo('GET /api/tests/:id: 400 for a malformed id, 401 without a session');
test.todo('GET /api/tests/:id: the summary is for the signed-in user only, not for others');
test.todo('GET /api/vocabularies/:id/words: published words only, progress in both directions, null when not studied');
test.todo('GET /api/vocabularies/:id/words: an empty vocabulary gives 200 with an empty list');

test('GET /api/vocabularies/:id', async (t) => {
  await t.test('200: the vocabulary, the word count and the progress of the signed-in user', async () => {
    const { request, calls } = setup();
    const res = await request('GET', '/api/vocabularies/4');
    assert.equal(res.statusCode, 200);
    assert.deepEqual(Object.keys(res.body).sort(), ['progress', 'vocabulary', 'words']);
    assert.deepEqual(res.body.vocabulary, {
      id: 4,
      parentId: null,
      title: 'English',
      description: null,
      sourceLang: 'en',
      targetLang: 'ru',
    });
    assert.equal(res.body.words, 3);
    assert.deepEqual(res.body.progress.forward, { new: 3, due: 0, boxes: [0, 0, 0, 0, 0] });
    assert.equal(res.body.progress.nextReviewAt, null);
    assert.ok(calls.includes('wordProgress.summaryForVocabulary:7:4'), 'progress of the session user');
  });

  for (const [what, id] of [
    ['a quiz topic', 2],
    ['a missing id', 999],
    ["someone else's private vocabulary", 23],
  ] as const) {
    await t.test(`404 VOCABULARY_NOT_FOUND for ${what}`, async () => {
      const { request } = setup();
      const res = await request('GET', `/api/vocabularies/${id}`);
      assert.equal(res.statusCode, 404);
      assert.equal(res.body.code, 'VOCABULARY_NOT_FOUND');
    });
  }

  await t.test('400 for a malformed id, 401 without a session', async () => {
    const { request, calls } = setup();
    assert.equal((await request('GET', '/api/vocabularies/abc')).statusCode, 400);
    assert.equal((await request('GET', '/api/vocabularies/4', { signedIn: false })).statusCode, 401);
    assert.deepEqual(calls, []);
  });
});
