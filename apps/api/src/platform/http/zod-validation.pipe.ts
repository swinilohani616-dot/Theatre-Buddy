import { Injectable, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { DomainError } from './domain-error.js';
import { zodIssuesToFields } from './to-problem.js';

/**
 * Validates and parses a request body, query or param with a Zod schema from
 * `@theatre-buddy/contracts`. Unknown object keys are stripped by Zod's default
 * behaviour, and the parsed (typed, coerced) value replaces the raw input.
 *
 * Usage: `@Body(new ZodValidationPipe(createThingSchema)) body: CreateThing`
 */
@Injectable()
export class ZodValidationPipe<TSchema extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: TSchema) {}

  transform(value: unknown): z.infer<TSchema> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new DomainError('VALIDATION_FAILED', { fields: zodIssuesToFields(result.error) });
    }
    return result.data;
  }
}
