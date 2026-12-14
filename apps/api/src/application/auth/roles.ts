import type { Role } from '@app/shared';
import type { AuthUser } from './ports.ts';

/** admin implies every other role. */
export const hasRole = (user: Pick<AuthUser, 'roles'>, role: Role): boolean =>
  user.roles.includes('admin') || user.roles.includes(role);
