import { describe, expect, it } from 'vitest';
import { JobLoop } from './job-loop.js';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

describe('JobLoop', () => {
  it('never overlaps itself and coalesces triggers into one follow-up run', async () => {
    let running = 0;
    let maxRunning = 0;
    let runs = 0;
    const loop = new JobLoop('test', 60_000, async () => {
      running += 1;
      maxRunning = Math.max(maxRunning, running);
      await tick(20);
      running -= 1;
      runs += 1;
    });
    loop.start();
    loop.trigger();
    loop.trigger();
    loop.trigger();
    await tick(80);
    expect(maxRunning).toBe(1);
    expect(runs).toBe(2);
    await loop.stop();
  });

  it('records failures and keeps going', async () => {
    const errors: unknown[] = [];
    let calls = 0;
    const loop = new JobLoop(
      'flaky',
      5,
      () => {
        calls += 1;
        return calls === 1 ? Promise.reject(new Error('boom')) : Promise.resolve('ok');
      },
      (error) => errors.push(error),
    );
    loop.start();
    await tick(40);
    await loop.stop();
    expect(errors).toHaveLength(1);
    expect(loop.status).toMatchObject({ failures: 1, lastError: null, lastResult: 'ok' });
    expect(loop.status.runs).toBeGreaterThan(1);
  });

  it('stop() waits for the run in flight', async () => {
    let finished = false;
    const loop = new JobLoop('slow', 60_000, async () => {
      await tick(30);
      finished = true;
    });
    loop.start();
    await loop.stop();
    expect(finished).toBe(true);
  });
});
