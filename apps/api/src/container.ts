// Composition Root: the only place where concrete implementations are wired
// to use cases that depend on abstractions (ports).

import { makeAuthUseCases } from './application/auth/authUseCases.ts';
import type { AppConfig } from './infrastructure/config/config.ts';
import type { Database } from './infrastructure/db/db.ts';
import { PgSessionStore } from './infrastructure/db/repositories/PgSessionStore.ts';
import { PgUserRepository } from './infrastructure/db/repositories/PgUserRepository.ts';
import { ScryptPasswordHasher } from './infrastructure/security/ScryptPasswordHasher.ts';
import { makeAuthController } from './interfaces/http/controllers/authController.ts';
import { createRoutes } from './interfaces/http/routes.ts';
import { makeAuthStage, sessionCookieStrategy } from './interfaces/http/stages/authStage.ts';
import {makeCatalogUseCases} from "./application/catalog/catalogUseCases.ts";
import {PgTopicsRepository} from "./infrastructure/db/repositories/PgTopicsRepository.ts";
import {PgTestRepository} from "./infrastructure/db/repositories/PgTestRepository.ts";
import {PgAttemptRepository} from "./infrastructure/db/repositories/PgAttemptRepository.ts";
import {makeTopicsController} from "./interfaces/http/controllers/topicsController.ts";
import {PgWordProgressRepository} from "./infrastructure/db/repositories/PgWordProgressRepository.ts";

export const createContainer = ({ db, config }: { db: Database; config: AppConfig }) => {
  // ---- infrastructure ----
  const users = new PgUserRepository(db);
  const sessions = new PgSessionStore(db, { ttlSeconds: config.session.ttlSeconds });
  const passwords = new ScryptPasswordHasher();
  const topics = new PgTopicsRepository(db);
  const tests = new PgTestRepository(db);
  const attempts = new PgAttemptRepository(db);
  const wordProgress = new PgWordProgressRepository(db);

  // ---- application ----
  const auth = makeAuthUseCases({ users, passwords, sessions, defaultRoles: config.defaultRoles });
  const catalog = makeCatalogUseCases({topics, tests, attempts, wordProgress});

  // ---- interfaces ----
  const { cookieName, secureCookies } = config.session;
  const authStage = makeAuthStage([
    sessionCookieStrategy({ sessions, cookieName }),
    // later: bearerTokenStrategy({ tokens: new HmacTokenService(...) })
  ]);
  const controllers = {
    auth: makeAuthController(auth, { cookieName, secure: secureCookies }),
    topic: makeTopicsController(catalog)
  };
  const router = createRoutes({ controllers, authStage });

  return { router, useCases: { auth } };
};
