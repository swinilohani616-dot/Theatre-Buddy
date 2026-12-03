import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { authResponseSchema, type AuthResponse } from '@theatre-buddy/contracts';
import request from 'supertest';
import { AppModule } from '../../src/app.module.js';
import { configureHttpApp } from '../../src/platform/http/configure-http.js';
import { testConfig } from './test-database.js';

export async function bootApp(
  databaseUrl: string,
  overrides: Record<string, string> = {},
): Promise<INestApplication> {
  const config = testConfig(databaseUrl, overrides);
  const app = await NestFactory.create(AppModule.forRoot(config), {
    logger: false,
    rawBody: true,
  });
  configureHttpApp(app, config);
  await app.init();
  return app;
}

export const CSRF = { 'X-Requested-With': 'theatre-buddy' };
export const PASSWORD = 'velvet-curtain-42';

/** Extracts `tb_rt=<value>` from a response's Set-Cookie header, or undefined. */
export function refreshCookie(res: request.Response): string | undefined {
  const raw = res.headers['set-cookie'] as unknown;
  const cookies = Array.isArray(raw) ? (raw as string[]) : typeof raw === 'string' ? [raw] : [];
  const cookie = cookies.find((c) => c.startsWith('tb_rt='));
  const value = cookie?.split(';')[0];
  return value && value !== 'tb_rt=' ? value : undefined;
}

export interface Session {
  auth: AuthResponse;
  cookie: string;
}

export async function registerUser(
  app: INestApplication,
  email: string,
  extra: Record<string, unknown> = {},
): Promise<Session> {
  const res = await request(app.getHttpServer())
    .post('/api/v1/auth/register')
    .send({ email, password: PASSWORD, fullName: 'Test User', ...extra })
    .expect(201);
  return { auth: authResponseSchema.parse(res.body), cookie: refreshCookie(res)! };
}
