import { randomBytes } from 'node:crypto';
import { STAFF_ROLES } from '@cleartrail/core';
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import { hashPassword } from '../auth/passwords';
import type { TokenService } from '../auth/tokens';
import { isUniqueViolation, type Db } from '../db/database';
import { AppError } from '../http/errors';
import { parse, requestIdOf, uuidParam } from '../http/validate';
import { staffPolicy } from './two-step';

const listSchema = z.object({
  role: z.enum(STAFF_ROLES).optional(),
  status: z.enum(['ACTIVE', 'DISABLED']).optional(),
  twoStep: z.enum(['on', 'off']).optional(),
  q: z.string().trim().min(2).max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

const createSchema = z
  .object({
    email: z.email().max(254).trim(),
    fullName: z.string().trim().min(2).max(100),
    role: z.enum(STAFF_ROLES),
  })
  .strict();

const updateSchema = z
  .object({ status: z.enum(['ACTIVE', 'DISABLED']), version: z.number().int().positive() })
  .strict();

/** Roles that must always keep at least one active member (BR-41). */
const PROTECTED_ROLES = new Set(['ADMIN', 'SUPERVISOR']);

const staffColumns = [
  'id',
  'email',
  'full_name',
  'role',
  'status',
  'must_change_password',
  'created_at',
  'version',
] as const;

type StaffRow = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  status: string;
  must_change_password: boolean;
  created_at: Date;
  version: number;
};

function toStaff(u: StaffRow) {
  return {
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    role: u.role,
    status: u.status,
    mustChangePassword: u.must_change_password,
    createdAt: u.created_at.toISOString(),
    version: u.version,
  };
}

/** A random one-time password of 20 characters, shown once to the administrator. */
function initialPassword(): string {
  return randomBytes(15).toString('base64url');
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

const usesTwoStep = sql<boolean>`exists (
  select from two_step_sign_in where user_id = users.id and confirmed_at is not null
)`;

export function adminUserRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  router.use(authenticate(db, tokens), requirePermission('users.manage'));

  router.get('/', async (req, res) => {
    const query = parse(listSchema, req.query);
    let base = db.selectFrom('users').where('role', 'in', [...STAFF_ROLES]);
    if (query.role) base = base.where('role', '=', query.role);
    if (query.status) base = base.where('status', '=', query.status);
    if (query.twoStep) base = base.where(usesTwoStep, '=', query.twoStep === 'on');
    if (query.q) {
      const pattern = `%${escapeLike(query.q)}%`;
      base = base.where((eb) =>
        eb.or([eb('email', 'ilike', pattern), eb('full_name', 'ilike', pattern)]),
      );
    }
    const [items, total, staffTwoStep] = await Promise.all([
      base
        .select(staffColumns)
        .select(usesTwoStep.as('two_step'))
        .orderBy('full_name')
        .orderBy('id')
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize)
        .execute(),
      base.select((eb) => eb.fn.countAll<string>().as('n')).executeTakeFirstOrThrow(),
      staffPolicy(db),
    ]);
    res.json({
      items: items.map((item) => ({ ...toStaff(item), twoStep: item.two_step })),
      total: Number(total.n),
      staffTwoStep,
    });
  });

  router.post('/', async (req, res) => {
    const auth = authOf(req);
    const body = parse(createSchema, req.body);
    const password = initialPassword();
    const passwordHash = await hashPassword(password);
    try {
      const user = await db.transaction().execute(async (trx) => {
        const created = await trx
          .insertInto('users')
          .values({
            email: body.email,
            full_name: body.fullName,
            role: body.role,
            password_hash: passwordHash,
            must_change_password: true,
          })
          .returning(staffColumns)
          .executeTakeFirstOrThrow();
        await writeAudit(trx, {
          actorId: auth.userId,
          action: 'user.created',
          resourceType: 'user',
          resourceId: created.id,
          metadata: { role: created.role },
          requestId: requestIdOf(req),
        });
        return created;
      });
      res.status(201).json({ user: toStaff(user), initialPassword: password });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new AppError(409, 'DUPLICATE', 'A user with this email already exists.');
      }
      throw err;
    }
  });

  router.patch('/:id', async (req, res) => {
    const auth = authOf(req);
    const id = uuidParam(req.params.id);
    const body = parse(updateSchema, req.body);
    if (id === auth.userId) {
      throw new AppError(409, 'SELF_CHANGE', 'You cannot change your own account status.');
    }

    const updated = await db.transaction().execute(async (trx) => {
      const found = await trx
        .selectFrom('users')
        .select('role')
        .where('id', '=', id)
        .where('role', 'in', [...STAFF_ROLES])
        .executeTakeFirst();
      if (!found) throw new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');

      // When disabling a protected role, lock all its active members, in id order, before
      // anything else. A fixed lock order stops two concurrent disables deadlocking, and holding
      // the locks stops both from succeeding (BR-41).
      let activeInRole: string[] = [];
      if (body.status === 'DISABLED' && PROTECTED_ROLES.has(found.role)) {
        const rows = await trx
          .selectFrom('users')
          .select('id')
          .where('role', '=', found.role as 'ADMIN' | 'SUPERVISOR')
          .where('status', '=', 'ACTIVE')
          .orderBy('id')
          .forUpdate()
          .execute();
        activeInRole = rows.map((r) => r.id);
      }

      const target = await trx
        .selectFrom('users')
        .select(staffColumns)
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirstOrThrow();
      if (target.version !== body.version) {
        throw new AppError(
          409,
          'STALE_VERSION',
          'This user was changed by someone else. Reload and try again.',
        );
      }
      if (target.status === body.status) {
        throw new AppError(409, 'NO_CHANGE', `The user is already ${body.status.toLowerCase()}.`);
      }

      if (body.status === 'DISABLED' && PROTECTED_ROLES.has(target.role)) {
        if (activeInRole.filter((other) => other !== id).length === 0) {
          throw new AppError(
            409,
            'LAST_ACTIVE_ROLE',
            `At least one active ${target.role.toLowerCase()} must remain.`,
          );
        }
      }

      const row = await trx
        .updateTable('users')
        .set((eb) => ({
          status: body.status,
          updated_at: new Date(),
          version: eb('version', '+', 1),
          ...(body.status === 'ACTIVE'
            ? { failed_count: 0, failed_window_started_at: null, locked_until: null }
            : {}),
        }))
        .where('id', '=', id)
        .returning(staffColumns)
        .executeTakeFirstOrThrow();

      if (body.status === 'DISABLED') {
        await trx
          .updateTable('sessions')
          .set({ revoked_at: new Date(), revoke_reason: 'DISABLED' })
          .where('user_id', '=', id)
          .where('revoked_at', 'is', null)
          .execute();
      }
      await writeAudit(trx, {
        actorId: auth.userId,
        action: body.status === 'DISABLED' ? 'user.disabled' : 'user.enabled',
        resourceType: 'user',
        resourceId: id,
        requestId: requestIdOf(req),
      });
      return row;
    });
    res.json({ user: toStaff(updated) });
  });

  return router;
}
