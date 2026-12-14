import { isRole, type Role } from '@app/shared';
import type { AuthUser, TokenService } from '../../application/auth/ports.ts';
import { generateToken, verifyToken } from './jwt.ts';

const isRoles = (value: unknown): value is Role[] => Array.isArray(value) && value.every(isRole);

/**
 * TokenService on HS256 JWT. Planned for the bearer strategy; not wired yet.
 * The roles in a token are a snapshot from when it was issued: the bearer
 * strategy must limit them by the owner's current roles from the database.
 */
export class HmacTokenService implements TokenService {
  readonly #secret: string;
  readonly #expiresInSeconds: number;

  constructor({ secret, expiresInSeconds = 3600 }: { secret: string; expiresInSeconds?: number }) {
    if (!secret) throw new Error('HmacTokenService: secret is required');
    this.#secret = secret;
    this.#expiresInSeconds = expiresInSeconds;
  }

  issue({ id, roles }: AuthUser) {
    return generateToken({ id, roles }, this.#secret, this.#expiresInSeconds);
  }

  verify(token: string): AuthUser | null {
    const payload = verifyToken(token, this.#secret);
    if (!payload || typeof payload.id !== 'number' || !isRoles(payload.roles)) return null;
    return { id: payload.id, roles: payload.roles };
  }
}
