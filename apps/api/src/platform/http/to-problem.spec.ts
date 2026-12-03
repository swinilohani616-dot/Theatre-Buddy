import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { problemSchema } from '@theatre-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { DomainError } from './domain-error.js';
import { toProblem } from './to-problem.js';
import { ZodValidationPipe } from './zod-validation.pipe.js';

describe('toProblem', () => {
  it('maps a DomainError to its catalog status, code, detail and meta', () => {
    const error = new DomainError('CONFLICT', {
      detail: 'Seat B7 was just taken.',
      meta: { seatIds: ['b7'] },
    });
    const { problem, unexpected } = toProblem(error, 'req-1');
    expect(unexpected).toBe(false);
    expect(problem).toEqual({
      type: 'https://theatrebuddy.app/errors/conflict',
      title: 'The request conflicts with the current state',
      status: 409,
      code: 'CONFLICT',
      detail: 'Seat B7 was just taken.',
      meta: { seatIds: ['b7'] },
      requestId: 'req-1',
    });
    expect(problemSchema.safeParse(problem).success).toBe(true);
  });

  it('maps a ZodError to VALIDATION_FAILED with field paths', () => {
    const parsed = z
      .object({ name: z.string(), seats: z.array(z.string()) })
      .safeParse({ name: 1, seats: ['a', 2] });
    expect(parsed.success).toBe(false);
    const { problem } = toProblem(parsed.error, undefined);
    expect(problem.status).toBe(400);
    expect(problem.code).toBe('VALIDATION_FAILED');
    expect(problem.fields?.map((f) => f.path).sort()).toEqual(['name', 'seats.1']);
    expect(problem).not.toHaveProperty('requestId');
  });

  it('maps Nest HTTP exceptions to generic codes and keeps safe 4xx messages', () => {
    const { problem } = toProblem(new NotFoundException('Cannot GET /nope'), 'r');
    expect(problem).toMatchObject({ status: 404, code: 'NOT_FOUND', detail: 'Cannot GET /nope' });
    expect(toProblem(new BadRequestException(), 'r').problem.code).toBe('VALIDATION_FAILED');
  });

  it('never leaks details of 5xx HTTP exceptions', () => {
    const result = toProblem(new InternalServerErrorException('db password is hunter2'), 'r');
    expect(result.unexpected).toBe(true);
    expect(result.problem.detail).toBeUndefined();
    expect(JSON.stringify(result.problem)).not.toContain('hunter2');
  });

  it('maps exposed http-errors from Express middleware (e.g. malformed JSON)', () => {
    const parserError = Object.assign(new Error('Unexpected token } in JSON'), {
      status: 400,
      expose: true,
    });
    expect(toProblem(parserError, 'r').problem).toMatchObject({
      status: 400,
      code: 'VALIDATION_FAILED',
    });
    const tooLarge = Object.assign(new Error('request entity too large'), {
      status: 413,
      expose: true,
    });
    expect(toProblem(tooLarge, 'r').problem.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('turns unknown errors into a generic 500 without leaking the message', () => {
    const result = toProblem(new TypeError('cannot read secret of undefined'), 'req-9');
    expect(result.unexpected).toBe(true);
    expect(result.problem).toEqual({
      type: 'https://theatrebuddy.app/errors/internal',
      title: 'An unexpected error occurred',
      status: 500,
      code: 'INTERNAL',
      requestId: 'req-9',
    });
  });

  it('treats thrown non-Error values as unexpected', () => {
    expect(toProblem('boom', 'r').problem.code).toBe('INTERNAL');
    expect(toProblem(null, 'r').problem.code).toBe('INTERNAL');
  });
});

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(z.object({ groupSize: z.coerce.number().int().min(1) }));

  it('returns the parsed, coerced value and strips unknown keys', () => {
    expect(pipe.transform({ groupSize: '4', admin: true })).toEqual({ groupSize: 4 });
  });

  it('throws a VALIDATION_FAILED DomainError with fields', () => {
    try {
      pipe.transform({ groupSize: 0 });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('VALIDATION_FAILED');
      expect((error as DomainError).fields?.[0]?.path).toBe('groupSize');
    }
  });
});
