import { ROLES, isRole, type Role } from '@app/shared';
import type { DbConfig } from '../db/db.ts';

export interface AppConfig {
  nodeEnv: string;
  port: number;
  /** Roles every new user gets on registration. Never admin. */
  defaultRoles: readonly Role[];
  db: DbConfig;
  session: {
    cookieName: string;
    ttlSeconds: number;
    /** Secure cookies need HTTPS: on in production only. */
    secureCookies: boolean;
  };
}

const DAY = 24 * 60 * 60;

/**
 * A positive integer from env. Not set (or empty) gives the fallback; a value
 * that is set but malformed stops the server at startup instead of being
 * silently replaced, so a typo in .env does not go unnoticed.
 */
const int = (name: string, value: string | undefined, fallback: number, max = Number.MAX_SAFE_INTEGER) => {
  if (value === undefined || value === '') return fallback;
  const n = /^\d+$/.test(value) ? Number(value) : NaN;
  if (!(n >= 1 && n <= max)) throw new Error(`${name} must be an integer from 1 to ${max}, got "${value}"`);
  return n;
};

const MAX_PORT = 65535;

/**
 * DEFAULT_ROLES: comma-separated, e.g. "quiz_creator,exam_organizer".
 * Not set gives quiz_creator; set to an empty value gives no roles.
 * An unknown role or admin stops the server at startup: a typo would leave every
 * new user without roles, and admin would make every new user an admin.
 */
const defaultRoles = (value: string | undefined): readonly Role[] => {
  if (value === undefined) return ['quiz_creator'];
  const names = [...new Set(value.split(',').map((s) => s.trim()).filter(Boolean))];
  const unknown = names.filter((name) => !isRole(name));
  if (unknown.length) {
    throw new Error(`DEFAULT_ROLES: unknown role "${unknown.join('", "')}" (allowed: ${ROLES.filter((r) => r !== 'admin').join(', ')})`);
  }
  const roles = names.filter(isRole);
  if (roles.includes('admin')) throw new Error('DEFAULT_ROLES must not contain admin');
  return roles;
};

/**
 * Builds an immutable config from environment variables.
 * The only module that reads process.env (.env is loaded by `node --env-file`).
 */
export const loadConfig = (env: NodeJS.ProcessEnv = process.env): AppConfig => {
  const nodeEnv = env.NODE_ENV || 'development';
  const production = nodeEnv === 'production';

  if (production && !env.PG_PASSWORD) {
    throw new Error('PG_PASSWORD must be set in production');
  }

  return Object.freeze({
    nodeEnv,
    port: int('PORT', env.PORT, 3000, MAX_PORT),
    defaultRoles: Object.freeze(defaultRoles(env.DEFAULT_ROLES)),
    db: Object.freeze({
      host: env.PG_HOST || 'localhost',
      port: int('PG_PORT', env.PG_PORT, 5432, MAX_PORT),
      user: env.PG_USER || 'app',
      password: env.PG_PASSWORD || 'app',
      database: env.PG_DB_NAME || 'quizme',
    }),
    session: Object.freeze({
      cookieName: 'sid',
      ttlSeconds: int('SESSION_TTL_SECONDS', env.SESSION_TTL_SECONDS, 30 * DAY),
      secureCookies: production,
    }),
  });
};
