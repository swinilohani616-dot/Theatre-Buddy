import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import {
  groupRecommendationRequestSchema,
  type GroupRecommendationRequest,
  type GroupRecommendationResponse,
} from '@theatre-buddy/contracts';
import { Public, RateLimit } from '../../platform/auth/decorators.js';
import { UuidParamPipe } from '../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../platform/http/zod-validation.pipe.js';
import { GroupSeatingService } from './group-seating.service.js';

/** docs/04 §6. POST because the request carries several options; it changes nothing. */
@Controller('shows/:showId/group-recommendations')
@Public()
export class GroupSeatingController {
  constructor(private readonly groupSeating: GroupSeatingService) {}

  @Post()
  @HttpCode(200)
  @RateLimit({ name: 'group-recommendations', limit: 60, windowMs: 60_000, by: 'ip' })
  recommend(
    @Param('showId', UuidParamPipe) showId: string,
    @Body(new ZodValidationPipe(groupRecommendationRequestSchema)) body: GroupRecommendationRequest,
  ): Promise<GroupRecommendationResponse> {
    return this.groupSeating.recommend(showId, body);
  }
}
