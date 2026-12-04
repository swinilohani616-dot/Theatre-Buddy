import type pg from 'pg';
import { describe, expect, it, vi } from 'vitest';
import {
  createEmailSender,
  LogOnlyEmailSender,
} from './modules/notifications/log-only-email-sender.js';
import { SmtpEmailSender } from './modules/notifications/smtp-email-sender.js';
import { DemoJobs, type DemoJobsDeps } from './demo-jobs.js';
import { loadConfig } from './platform/config/load-config.js';

/** A pool whose advisory lock is held elsewhere: a tick must do nothing and release. */
function lockedPool() {
  const queries: string[] = [];
  const client = {
    query: vi.fn((sql: string) => {
      queries.push(sql);
      return Promise.resolve({ rows: [{ ok: false }] });
    }),
    release: vi.fn(),
  };
  const pool = { connect: vi.fn(() => Promise.resolve(client)) } as unknown as pg.Pool;
  return { pool, client, queries };
}

function deps(pool: pg.Pool): DemoJobsDeps {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  return {
    pool,
    logger,
    payments: {} as DemoJobsDeps['payments'],
    email: {} as DemoJobsDeps['email'],
  };
}

describe('DemoJobs', () => {
  it('skips the jobs when another instance holds the lock, and releases its connection', async () => {
    const { pool, client, queries } = lockedPool();
    await new DemoJobs(deps(pool)).run();
    expect(queries).toEqual(['SELECT pg_try_advisory_lock($1) AS ok']);
    expect(client.release).toHaveBeenCalledOnce();
  });

  it('runs at most once per interval per instance, sharing a tick in progress', async () => {
    const { pool } = lockedPool();
    const jobs = new DemoJobs(deps(pool), 60_000);
    await Promise.all([jobs.run(), jobs.run()]);
    await jobs.run();
    expect(pool.connect).toHaveBeenCalledOnce();
  });

  it('never throws: a database failure is logged', async () => {
    const pool = { connect: vi.fn(() => Promise.reject(new Error('down'))) } as unknown as pg.Pool;
    const d = deps(pool);
    await expect(new DemoJobs(d).run()).resolves.toBeUndefined();
    expect(d.logger.error).toHaveBeenCalledOnce();
  });
});

describe('createEmailSender', () => {
  const base = { DATABASE_URL: 'postgres://u:p@localhost:5433/db' };

  it('logs instead of sending only in demo mode without SMTP', async () => {
    const demo = createEmailSender(loadConfig({ ...base, DEMO_MODE: 'true' }));
    expect(demo).toBeInstanceOf(LogOnlyEmailSender);
    await expect(
      demo.send({ to: 'a@b.c', subject: 'Hi', html: '', text: '', attachments: [] }),
    ).resolves.toMatchObject({ messageId: expect.stringMatching(/^demo-/) as string });
    expect(createEmailSender(loadConfig(base))).toBeInstanceOf(SmtpEmailSender);
    expect(
      createEmailSender(loadConfig({ ...base, DEMO_MODE: 'true', SMTP_URL: 'smtp://mail:25' })),
    ).toBeInstanceOf(SmtpEmailSender);
  });
});
