// Usage: npm run grant-role  -w @app/api -- <email> <role>
//        npm run revoke-role -w @app/api -- <email> <role>
// Roles: admin | quiz_creator | exam_organizer (admin implies the others).
// The first admin: register through the API, then grant admin with this script.
// granted_by stays NULL: the role comes from the system, not from another user.
import { ROLES, isRole } from '@app/shared';
import { loadConfig } from '../src/infrastructure/config/config.ts';
import { Database } from '../src/infrastructure/db/db.ts';

const [action, email, role] = process.argv.slice(2);
if ((action !== 'grant' && action !== 'revoke') || !email || !isRole(role)) {
  console.error(`Usage: ${action === 'revoke' ? 'revoke' : 'grant'}-role <email> <${ROLES.join('|')}>`);
  process.exit(1);
}

const fail = (message: string) => {
  console.error(message);
  process.exitCode = 1;
};

const db = new Database(loadConfig().db);
try {
  await db.connect();
  await db.transaction(async (tx) => {
    const { rows } = await tx.query<{ id: number }>('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
    const userId = rows[0]?.id;
    if (userId === undefined) return fail(`User ${email} not found.`);

    if (action === 'grant') {
      const { rowCount } = await tx.query(
        'INSERT INTO user_roles (user_id, role) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [userId, role],
      );
      console.log(rowCount ? `${email} now has ${role}.` : `${email} already has ${role}.`);
      return;
    }

    if (role === 'admin') {
      // Lock the admin rows, so two revokes at once cannot remove the last two admins
      const { rows: admins } = await tx.query<{ user_id: number }>(
        "SELECT user_id FROM user_roles WHERE role = 'admin' FOR UPDATE",
      );
      if (admins.length === 1 && admins[0]!.user_id === userId) {
        return fail(`${email} is the last admin; grant admin to someone else first.`);
      }
    }
    const { rowCount } = await tx.query('DELETE FROM user_roles WHERE user_id = $1 AND role = $2', [userId, role]);
    console.log(rowCount ? `${email} no longer has ${role}.` : `${email} did not have ${role}.`);
  });
} finally {
  await db.disconnect();
}
