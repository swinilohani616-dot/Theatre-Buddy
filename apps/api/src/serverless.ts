import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { pino } from 'pino';
import type pg from 'pg';
import { AppModule } from './app.module.js';
import { DemoJobs } from './demo-jobs.js';
import { EMAIL_SENDER, type EmailSender } from './modules/notifications/smtp-email-sender.js';
import {
  PAYMENT_PROVIDER,
  type PaymentProvider,
} from './modules/payments/providers/payment-provider.interface.js';
import { TicketSigner } from './modules/ticketing/ticket-signer.js';
import { loadConfig } from './platform/config/load-config.js';
import { DB_POOL } from './platform/database/database.module.js';
import { configureHttpApp } from './platform/http/configure-http.js';
import { REDACT_PATHS } from './platform/logging/logger-options.js';

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

interface Instance {
  handle: Handler;
  jobs: DemoJobs | undefined;
}

/**
 * Serverless entry point (Vercel Functions): the same Nest application and HTTP pipeline as
 * `main.ts`, created once per function instance and reused across requests, without the
 * Socket.IO gateway (no process stays up to hold sockets; the web app polls instead).
 * In DEMO_MODE the worker's jobs run on demand before requests (see DemoJobs).
 */
async function createInstance(): Promise<Instance> {
  // LISTEN and advisory locks need a real session: prefer the direct (unpooled) connection.
  const env = {
    ...process.env,
    ...(process.env.DATABASE_URL_UNPOOLED && { DATABASE_URL: process.env.DATABASE_URL_UNPOOLED }),
    DATABASE_POOL_MAX: process.env.DATABASE_POOL_MAX ?? '3',
  };
  const config = loadConfig(env);
  const app: INestApplication = await NestFactory.create(
    AppModule.forRoot(config, { realtime: false }),
    { bufferLogs: true, rawBody: true },
  );
  configureHttpApp(app, config);
  await app.init();
  const express = app.getHttpAdapter().getInstance() as Handler;

  let jobs: DemoJobs | undefined;
  if (config.demo) {
    const logger = pino({
      level: config.log.level,
      name: 'theatre-buddy-demo-jobs',
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    });
    const pool = app.get<pg.Pool>(DB_POOL);
    const signer = app.get(TicketSigner);
    jobs = new DemoJobs({
      pool,
      logger,
      payments: {
        pool,
        provider: app.get<PaymentProvider>(PAYMENT_PROVIDER),
        signingKeyId: signer.keyId,
        logger,
      },
      email: {
        pool,
        sender: app.get<EmailSender>(EMAIL_SENDER),
        signer,
        webBaseUrl: config.web.baseUrl,
        logger,
      },
    });
  }
  return { handle: express, jobs };
}

let instance: Promise<Instance> | undefined;

export async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  instance ??= createInstance().catch((error: unknown) => {
    instance = undefined; // retry on the next request
    throw error;
  });
  const { handle: express, jobs } = await instance;
  if (jobs) await jobs.run();
  // Resolve only once the response is complete, so the platform keeps the instance running.
  await new Promise<void>((resolve) => {
    res.once('finish', resolve);
    res.once('close', resolve);
    express(req, res);
  });
}
