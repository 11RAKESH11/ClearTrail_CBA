import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { createDb } from '../src/db/database';
import { buildApp, config, db, logger, testSettings } from './helpers';

const app = buildApp();

afterAll(() => db.destroy());

describe('configuration', () => {
  it('uses the test database, not the development one', () => {
    expect(config.DATABASE_URL).toMatch(/\/cleartrail_test$/);
  });
});

describe('GET /api/v1/system/health', () => {
  it('reports the database as up', async () => {
    const res = await request(app).get('/api/v1/system/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('reports 503 when the database is unreachable', async () => {
    const badDb = createDb('postgres://nobody:nothing@127.0.0.1:1/none');
    try {
      const res = await request(createApp({ db: badDb, logger, settings: testSettings() })).get(
        '/api/v1/system/health',
      );
      expect(res.status).toBe(503);
      expect(res.body).toEqual({ status: 'degraded' });
    } finally {
      await badDb.destroy();
    }
  });
});

describe('standard errors', () => {
  it('returns 404 with the error shape and echoes a valid request id', async () => {
    const res = await request(app).get('/api/v1/nowhere').set('x-request-id', 'req-123');
    expect(res.status).toBe(404);
    expect(res.headers['x-request-id']).toBe('req-123');
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'The requested resource was not found.',
        details: [],
        requestId: 'req-123',
      },
    });
  });

  it('replaces an unsafe request id', async () => {
    const res = await request(app).get('/api/v1/nowhere').set('x-request-id', '<script>');
    expect(res.headers['x-request-id']).not.toBe('<script>');
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await request(app)
      .post('/api/v1/system/health')
      .set('content-type', 'application/json')
      .send('{"broken":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/api/v1/system/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
