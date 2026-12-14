import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig } from '../src/infrastructure/config/config.ts';

test('loadConfig', async (t) => {
  await t.test('development defaults', () => {
    const c = loadConfig({});
    assert.equal(c.port, 3000);
    assert.equal(c.db.database, 'quizme');
    assert.equal(c.session.secureCookies, false);
    assert.equal(c.session.ttlSeconds, 30 * 24 * 3600);
    assert.ok(Object.isFrozen(c) && Object.isFrozen(c.db));
  });

  await t.test('reads numbers from env', () => {
    const c = loadConfig({ PORT: '8080', PG_PORT: '55432', SESSION_TTL_SECONDS: '60' });
    assert.equal(c.port, 8080);
    assert.equal(c.db.port, 55432);
    assert.equal(c.session.ttlSeconds, 60);
  });

  await t.test('an empty value counts as not set', () => {
    assert.equal(loadConfig({ PORT: '' }).port, 3000);
  });

  for (const bad of ['abc', '30o1', '0', '-1', '1.5', '1e3', ' 80', '0x10', '65536']) {
    await t.test(`PORT=${JSON.stringify(bad)} stops startup with the variable name`, () => {
      assert.throws(() => loadConfig({ PORT: bad }), /PORT/);
    });
  }

  await t.test('PG_PORT and SESSION_TTL_SECONDS are checked too', () => {
    assert.throws(() => loadConfig({ PG_PORT: 'abc' }), /PG_PORT/);
    assert.throws(() => loadConfig({ SESSION_TTL_SECONDS: '30d' }), /SESSION_TTL_SECONDS/);
  });

  await t.test('DEFAULT_ROLES: quiz_creator when not set', () => {
    assert.deepEqual(loadConfig({}).defaultRoles, ['quiz_creator']);
  });

  await t.test('DEFAULT_ROLES: a comma-separated list, spaces and repeats ignored', () => {
    assert.deepEqual(loadConfig({ DEFAULT_ROLES: ' quiz_creator , exam_organizer,quiz_creator' }).defaultRoles, [
      'quiz_creator',
      'exam_organizer',
    ]);
  });

  await t.test('DEFAULT_ROLES: an empty value means no roles', () => {
    assert.deepEqual(loadConfig({ DEFAULT_ROLES: '' }).defaultRoles, []);
  });

  await t.test('DEFAULT_ROLES: an unknown role stops startup and names it', () => {
    assert.throws(() => loadConfig({ DEFAULT_ROLES: 'quiz_creater' }), /DEFAULT_ROLES.*quiz_creater/);
    assert.throws(() => loadConfig({ DEFAULT_ROLES: 'user' }), /DEFAULT_ROLES/);
  });

  await t.test('DEFAULT_ROLES: admin is refused', () => {
    assert.throws(() => loadConfig({ DEFAULT_ROLES: 'quiz_creator,admin' }), /must not contain admin/);
  });

  await t.test('production: secure cookies, password required', () => {
    assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /PG_PASSWORD/);
    assert.equal(loadConfig({ NODE_ENV: 'production', PG_PASSWORD: 'x' }).session.secureCookies, true);
  });
});
