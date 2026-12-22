import type { z } from 'zod';
import { AppError } from './errors';

/** Parses input with a schema, or throws a 400 listing each invalid field. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.infer<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError(
      400,
      'VALIDATION',
      'Some fields are missing or invalid.',
      result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    );
  }
  return result.data;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validates a UUID path parameter. Malformed identifiers are reported as not found. */
export function uuidParam(value: unknown): string {
  if (typeof value !== 'string' || !UUID.test(value)) {
    throw new AppError(404, 'NOT_FOUND', 'The requested resource was not found.');
  }
  return value;
}

export function requestIdOf(req: { id?: unknown }): string {
  return String(req.id ?? '');
}
