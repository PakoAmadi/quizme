import type { Role } from '@app/shared';
import { hasRole } from '../../../application/auth/roles.ts';
import type { AuthUser } from '../../../application/auth/ports.ts';
import { ForbiddenError } from '../errors.ts';
import type { Stage } from '../types.ts';

/** Passes with any of the roles (admin implies all). Must come after the auth stage — the types enforce it. */
export const requireRole =
  (...roles: Role[]): Stage<{ user: AuthUser }> =>
  (_req, _res, _route, { user }) => {
    if (!roles.some((role) => hasRole(user, role))) throw new ForbiddenError('Access denied: insufficient privileges');
  };
