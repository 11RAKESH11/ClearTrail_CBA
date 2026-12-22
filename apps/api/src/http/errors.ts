import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from '../logger';

/** An error that maps to a specific HTTP status and error code in the standard response body. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: unknown[] = [],
  ) {
    super(message);
  }
}

function body(code: string, message: string, details: unknown[], requestId: unknown) {
  return { error: { code, message, details, requestId: String(requestId ?? '') } };
}

export const notFound: RequestHandler = (req, res) => {
  res.status(404).json(body('NOT_FOUND', 'The requested resource was not found.', [], req.id));
};

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    if (err instanceof AppError) {
      res.status(err.status).json(body(err.code, err.message, err.details, req.id));
      return;
    }
    const type = (err as { type?: string }).type;
    if (type === 'entity.parse.failed') {
      res.status(400).json(body('INVALID_JSON', 'The request body is not valid JSON.', [], req.id));
      return;
    }
    if (type === 'entity.too.large') {
      res.status(413).json(body('PAYLOAD_TOO_LARGE', 'The request body is too large.', [], req.id));
      return;
    }
    const code = (err as { code?: unknown } | null)?.code;
    logger.error(
      {
        errorClass: err instanceof Error ? err.name : 'Error',
        ...(typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? { sqlState: code } : {}),
        requestId: req.id,
      },
      'Unhandled error',
    );
    res.status(500).json(body('INTERNAL', 'An unexpected error occurred.', [], req.id));
  };
}
