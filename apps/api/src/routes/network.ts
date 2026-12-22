import { Router } from 'express';
import { z } from 'zod';
import { writeAudit } from '../audit/audit';
import { authenticate, authOf, requirePermission } from '../auth/middleware';
import type { TokenService } from '../auth/tokens';
import type { Db } from '../db/database';
import { parse, requestIdOf, uuidParam } from '../http/validate';
import { buildAccountNetwork, resolveNetworkFilters } from '../monitoring/network';

const dateValue = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);
const filtersSchema = z.strictObject({
  from: dateValue.optional(),
  to: dateValue.optional(),
  depth: z.coerce.number().int().min(1).max(3).default(2),
});

export function networkRoutes(db: Db, tokens: TokenService): Router {
  const router = Router();
  router.use(authenticate(db, tokens), requirePermission('monitoring.read'));
  router.get('/accounts/:id', async (req, res) => {
    const id = uuidParam(req.params.id);
    const filters = resolveNetworkFilters(parse(filtersSchema, req.query));
    const result = await db
      .transaction()
      .setIsolationLevel('repeatable read')
      .execute((trx) => buildAccountNetwork(trx, id, filters));
    await writeAudit(db, {
      actorId: authOf(req).userId,
      action: 'network.viewed',
      resourceType: 'account',
      resourceId: id,
      requestId: requestIdOf(req),
    });
    res.json(result);
  });
  return router;
}
