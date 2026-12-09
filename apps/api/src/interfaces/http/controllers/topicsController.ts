import type { AuthUser } from '../../../application/auth/ports.ts';
import type { CatalogUseCases } from '../../../application/catalog/catalogUseCases.ts';
import { sendJson } from '../respond.ts';
import type { Stage } from '../types.ts';

export const makeTopicsController = (catalog: CatalogUseCases) => {
  /** GET /api/topics: every topic as a flat list; the client builds the tree from parentId. */
  const list: Stage<{ user: AuthUser }> = async (_req, res) => {
    sendJson(res, 200, { topics: await catalog.listTopics() });
  };

  /** GET /api/topics/:id: the topic, breadcrumbs, subtopics and published tests. 404 if there is no such topic. */
  const topicById: Stage<{ user: AuthUser, params: {id: number} }> = async (_req, res, _route, { params }) => {
    sendJson(res, 200, await catalog.getTopic(params.id));
  };

  return { list, topicById };
};

export type TopicsController = ReturnType<typeof makeTopicsController>;
