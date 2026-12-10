import { Id, IdParams } from '@app/shared';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { ValidationError } from '../src/interfaces/http/errors.ts';
import { validateParams } from '../src/interfaces/http/stages/validateParams.ts';
import { validateQuery } from '../src/interfaces/http/stages/validateQuery.ts';
import type { RouteInfo } from '../src/interfaces/http/types.ts';
import { mockReq, mockRes } from './helpers.ts';

const routeWith = ({ params = {}, query = '' }: { params?: Record<string, string>; query?: string }): RouteInfo => ({
  params,
  query: new URLSearchParams(query),
});

// async: a stage that throws synchronously becomes a rejected promise
const run = async (stage: (...a: any[]) => unknown, route: RouteInfo) => stage(mockReq(), mockRes().res, route, {});

const detailsOf = (err: unknown) => {
  assert.ok(err instanceof ValidationError);
  return err.details as Record<string, string>;
};

test('Id schema', async (t) => {
  await t.test('accepts positive integers and returns numbers', () => {
    assert.equal(Id.parse('1'), 1);
    assert.equal(Id.parse('42'), 42);
    assert.equal(Id.parse(String(Number.MAX_SAFE_INTEGER)), Number.MAX_SAFE_INTEGER);
  });

  for (const bad of ['0', '05', '-1', '+1', '1e3', '1.0', '0x1', ' 5', '5 ', '', 'abc', '1_000']) {
    await t.test(`rejects ${JSON.stringify(bad)}`, () => {
      assert.equal(Id.safeParse(bad).success, false);
    });
  }

  await t.test('rejects values above MAX_SAFE_INTEGER (they would lose precision)', () => {
    assert.equal(Id.safeParse(String(Number.MAX_SAFE_INTEGER + 1)).success, false);
    assert.equal(Id.safeParse('12345678901234567').success, false); // 17 digits
  });

  await t.test('rejects non-strings: params and query values are always strings', () => {
    assert.equal(Id.safeParse(5).success, false);
  });

  await t.test('IdParams', () => {
    assert.deepEqual(IdParams.parse({ id: '7' }), { id: 7 });
    assert.equal(IdParams.safeParse({}).success, false);
  });
});

test('validateParams', async (t) => {
  const stage = validateParams(IdParams);

  await t.test('puts parsed params into ctx', async () => {
    assert.deepEqual(await run(stage, routeWith({ params: { id: '12' } })), { params: { id: 12 } });
  });

  await t.test('400 with the field in details', async () => {
    await assert.rejects(run(stage, routeWith({ params: { id: 'abc' } })), (err: unknown) => {
      assert.deepEqual(Object.keys(detailsOf(err)), ['id']);
      return true;
    });
  });
});

test('validateQuery', async (t) => {
  const schema = z.object({ topicId: Id.optional(), status: z.enum(['draft', 'published']).optional() });
  const stage = validateQuery(schema);

  await t.test('parses known keys and drops unknown ones', async () => {
    assert.deepEqual(await run(stage, routeWith({ query: 'topicId=3&status=draft&extra=1' })), {
      query: { topicId: 3, status: 'draft' },
    });
  });

  await t.test('empty query string gives an empty object', async () => {
    assert.deepEqual(await run(stage, routeWith({})), { query: {} });
  });

  await t.test('a repeated key: the first value wins', async () => {
    assert.deepEqual(await run(stage, routeWith({ query: 'topicId=3&topicId=abc' })), { query: { topicId: 3 } });
  });

  await t.test('400 per field', async () => {
    await assert.rejects(run(stage, routeWith({ query: 'topicId=0&status=nope' })), (err: unknown) => {
      assert.deepEqual(Object.keys(detailsOf(err)).sort(), ['status', 'topicId']);
      return true;
    });
  });
});
