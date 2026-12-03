import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { livenessSchema, problemSchema, readinessSchema } from '@theatre-buddy/contracts';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { configureHttpApp } from '../../src/platform/http/configure-http.js';
import { createTestDatabase, testConfig, type TestDatabase } from '../helpers/test-database.js';

async function bootApp(databaseUrl: string): Promise<INestApplication> {
  const config = testConfig(databaseUrl);
  const app = await NestFactory.create(AppModule.forRoot(config), { logger: false });
  configureHttpApp(app, config);
  await app.init();
  return app;
}

describe('HTTP pipeline (real app, real database)', () => {
  let db: TestDatabase;
  let app: INestApplication;

  beforeAll(async () => {
    db = await createTestDatabase();
    app = await bootApp(db.url);
  });

  afterAll(async () => {
    await app?.close();
    await db?.drop();
  });

  it('GET /health/live reports the process is up', async () => {
    const res = await request(app.getHttpServer()).get('/health/live').expect(200);
    expect(livenessSchema.parse(res.body).status).toBe('ok');
  });

  it('GET /health/ready checks the database', async () => {
    const res = await request(app.getHttpServer()).get('/health/ready').expect(200);
    const body = readinessSchema.parse(res.body);
    expect(body).toMatchObject({ status: 'ok', checks: { database: { status: 'up' } } });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('serves health outside the /api/v1 prefix only', async () => {
    await request(app.getHttpServer()).get('/api/v1/health/live').expect(404);
  });

  it('returns problem+json for unknown routes, echoing the caller request ID', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/does-not-exist')
      .set('x-request-id', 'trace-abc')
      .expect(404);
    expect(res.headers['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.headers['x-request-id']).toBe('trace-abc');
    const problem = problemSchema.parse(res.body);
    expect(problem).toMatchObject({ code: 'NOT_FOUND', status: 404, requestId: 'trace-abc' });
  });

  it('rejects malformed JSON with a traceable VALIDATION_FAILED problem', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/does-not-exist')
      .set('content-type', 'application/json')
      .send('{bad')
      .expect(400);
    const problem = problemSchema.parse(res.body);
    expect(problem.code).toBe('VALIDATION_FAILED');
    // Regression: body-parser errors happen before the request logger assigns an ID.
    expect(problem.requestId).toBeTruthy();
    expect(res.headers['x-request-id']).toBe(problem.requestId);
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app.getHttpServer()).get('/health/live');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('readiness when the database is unreachable', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // Port 1 refuses connections immediately; the pool connects lazily, so boot succeeds.
    app = await bootApp('postgres://nobody:nothing@127.0.0.1:1/none');
  });

  afterAll(async () => {
    await app?.close();
  });

  it('reports 503 on /health/ready but stays live', async () => {
    const ready = await request(app.getHttpServer()).get('/health/ready').expect(503);
    expect(readinessSchema.parse(ready.body)).toEqual({
      status: 'unavailable',
      checks: { database: { status: 'down', error: 'connection failed' } },
    });
    await request(app.getHttpServer()).get('/health/live').expect(200);
  });
});
