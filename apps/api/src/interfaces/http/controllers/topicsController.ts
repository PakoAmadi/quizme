import type { AuthUser } from '../../../application/auth/ports.ts';
import type { CatalogUseCases } from '../../../application/catalog/catalogUseCases.ts';
import type { Stage } from '../types.ts';

export const makeTopicsController = (catalog: CatalogUseCases) => {
    const list: Stage<{ user: AuthUser }> = async (_req, res) => {  };
}
export type TopicsController = ReturnType<typeof makeTopicsController>;