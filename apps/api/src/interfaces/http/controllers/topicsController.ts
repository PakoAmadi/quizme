import type { AuthUser } from '../../../application/auth/ports.ts';
import type { CatalogUseCases } from '../../../application/catalog/catalogUseCases.ts';
import { sendJson } from '../respond.ts';
import type { Stage } from '../types.ts';

export const makeTopicsController = (catalog: CatalogUseCases) => {
  /**
   * GET /api/topics: every visible topic as a flat list, with access (catalog / own / shared)
   * and hidden; the client builds the trees from parentId.
   */
  const list: Stage<{ user: AuthUser }> = async (_req, res, _route, { user }) => {
    sendJson(res, 200, { topics: await catalog.listTopics(user.id) });
  };

  /** GET /api/topics/:id: the topic, breadcrumbs, subtopics and published tests. 404 if there is no such topic or it is not visible. */
  const topicById: Stage<{ user: AuthUser, params: {id: number} }> = async (_req, res, _route, { params, user }) => {
    sendJson(res, 200, await catalog.getTopic(params.id, user.id));
  };

  const testById: Stage<{ user: AuthUser, params: {id: number} }> = async (_req, res, _route, { params, user}) => {
    sendJson(res, 200, await catalog.getTest(params.id, user.id));
  };

  /** GET /api/vocabularies/:id: the vocabulary, its word count and the user's progress. 404 for a quiz topic. */
  const vocabularyById: Stage<{ user: AuthUser, params: {id: number} }> = async (_req, res, _route, { params, user}) => {
    sendJson(res, 200, await catalog.getVocabulary(params.id, user.id));
  };

  return { list, topicById, testById, vocabularyById };
};

export type TopicsController = ReturnType<typeof makeTopicsController>;
