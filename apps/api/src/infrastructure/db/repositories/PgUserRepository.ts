import type { Role } from '@app/shared';
import type { UserRecord, UserRepository, UserWithCredentials } from '../../../application/auth/ports.ts';
import { EmailAlreadyTakenError } from '../../../domain/errors.ts';
import type { QueryExecutor } from '../db.ts';

const PG_UNIQUE_VIOLATION = '23505';

interface UserRow {
  id: number;
  name: string;
  email: string;
  roles: Role[];
  created_at: Date;
}

// Roles of a user as text[]; '{}' when there are none
const SELECT_USER = `SELECT u.id, u.name, u.email, u.created_at, u.password_hash,
       coalesce(array_agg(r.role ORDER BY r.role) FILTER (WHERE r.role IS NOT NULL), '{}') AS roles
  FROM users u
  LEFT JOIN user_roles r ON r.user_id = u.id`;

const toRecord = (row: UserRow): UserRecord => ({
  id: row.id,
  name: row.name,
  email: row.email,
  roles: row.roles,
  createdAt: row.created_at,
});

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === PG_UNIQUE_VIOLATION;

export class PgUserRepository implements UserRepository {
  readonly #db: QueryExecutor;

  constructor(db: QueryExecutor) {
    this.#db = db;
  }

  async create({ name, email, passwordHash, roles }: { name: string; email: string; passwordHash: string; roles: readonly Role[] }) {
    try {
      const { rows } = await this.#db.query<UserRow>(
        `WITH u AS (
         INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
         RETURNING id, name, email, created_at
       ),
       r AS (
         INSERT INTO user_roles (user_id, role)
         SELECT u.id, unnest($4::text[]) FROM u
       )
       SELECT u.id, u.name, u.email, $4::text[] AS roles, u.created_at FROM u`,
        [name, email, passwordHash, [...roles]],
      );
      return toRecord(rows[0]!);
    } catch (error) {
      if (isUniqueViolation(error)) throw new EmailAlreadyTakenError();
      throw error;
    }
  }

  async findByEmail(email: string): Promise<UserWithCredentials | null> {
    const { rows } = await this.#db.query<UserRow & { password_hash: string }>(
      `${SELECT_USER} WHERE lower(u.email) = lower($1) GROUP BY u.id`,
      [email],
    );
    const row = rows[0];
    return row ? { ...toRecord(row), passwordHash: row.password_hash } : null;
  }

  async findById(id: number) {
    const { rows } = await this.#db.query<UserRow>(`${SELECT_USER} WHERE u.id = $1 GROUP BY u.id`, [id]);
    return rows[0] ? toRecord(rows[0]) : null;
  }
}
