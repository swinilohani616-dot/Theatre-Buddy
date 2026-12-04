import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  fakePaymentCompleteRequestSchema,
  type FakePaymentCompleteRequest,
  type FakePaymentCompleteResponse,
  type PaymentIntentResponse,
  type PaymentStatusResponse,
  type WebhookAck,
} from '@theatre-buddy/contracts';
import type { Request, Response } from 'express';
import { CurrentUser, Public, RateLimit } from '../../../platform/auth/decorators.js';
import type { AuthUser } from '../../../platform/auth/token.service.js';
import type { AppConfig } from '../../../platform/config/config.schema.js';
import { APP_CONFIG } from '../../../platform/config/config.module.js';
import { DomainError } from '../../../platform/http/domain-error.js';
import { UuidParamPipe } from '../../../platform/http/uuid-param.pipe.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { CHECKOUT_DEPS } from '../../bookings/checkout-deps.js';
import { requireIdempotencyKey } from '../../bookings/http/idempotency-key.js';
import { findBooking } from '../../bookings/infrastructure/bookings.repo.js';
import {
  confirmReturn,
  latestPaymentStatus,
  startPayment,
} from '../application/payment-attempts.js';
import type { PaymentDeps } from '../application/record-payment-status.js';
import { ingestWebhook } from '../application/webhooks.js';
import { findPayment } from '../infrastructure/payments.repo.js';
import { FakePaymentProvider } from '../providers/fake-payment.provider.js';
import { FakeWebhookLoopback } from '../providers/fake-webhook-loopback.js';
import { WebhookSignatureError } from '../providers/payment-provider.interface.js';

/** Payments (docs/04 §9): attempts, the pending screen's status, and provider webhooks. */
@Controller()
export class PaymentsController {
  constructor(
    @Inject(CHECKOUT_DEPS) private readonly deps: PaymentDeps,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly loopback: FakeWebhookLoopback,
  ) {}

  @Post('bookings/:bookingId/payments')
  @RateLimit({ name: 'payments', limit: 30, windowMs: 60_000, by: 'ip' })
  async start(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', UuidParamPipe) bookingId: string,
    @Headers('idempotency-key') rawKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PaymentIntentResponse> {
    const result = await startPayment(this.deps, {
      bookingId,
      userId: user.id,
      idempotencyKey: requireIdempotencyKey(rawKey),
      webBaseUrl: this.config.web.baseUrl,
    });
    res.status(result.status);
    res.setHeader('Cache-Control', 'no-store');
    return result.body;
  }

  @Get('bookings/:bookingId/payments/latest')
  latest(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', UuidParamPipe) bookingId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PaymentStatusResponse> {
    res.setHeader('Cache-Control', 'no-store');
    return latestPaymentStatus(this.deps, bookingId, user.id);
  }

  @Post('bookings/:bookingId/payments/confirm-return')
  @HttpCode(200)
  @RateLimit({ name: 'confirm-return', limit: 60, windowMs: 60_000, by: 'ip' })
  confirmReturn(
    @CurrentUser() user: AuthUser,
    @Param('bookingId', UuidParamPipe) bookingId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PaymentStatusResponse> {
    res.setHeader('Cache-Control', 'no-store');
    return confirmReturn(this.deps, bookingId, user.id);
  }

  /**
   * Provider webhooks (docs/04 §9): no user authentication; the signature over the raw body
   * is the authentication. 200 once stored (also for duplicates), 400 for bad signatures.
   */
  @Public()
  @Post('payments/webhooks/:provider')
  @HttpCode(200)
  @RateLimit({ name: 'webhooks', limit: 600, windowMs: 60_000, by: 'ip' })
  webhook(
    @Param('provider') providerName: string,
    @Req() req: Request & { rawBody?: Buffer },
  ): Promise<WebhookAck> {
    if (providerName.toUpperCase() !== this.deps.provider.name) {
      throw new DomainError('NOT_FOUND', { detail: 'Unknown payment provider.' });
    }
    if (!req.rawBody) {
      throw new WebhookSignatureError('Webhooks must be sent as application/json');
    }
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers[name] = value;
      else if (Array.isArray(value)) headers[name] = value.join(',');
    }
    return ingestWebhook(this.deps.pool, this.deps.provider, req.rawBody, headers);
  }

  /**
   * The development payment page (PAYMENT_PROVIDER=FAKE only; in production only on a public
   * demo, DEMO_MODE): the customer "pays" or has the card declined. The FAKE provider then
   * sends its signed webhook to our webhook handling, exactly like a real provider would.
   */
  @Post('payments/fake/:paymentId/complete')
  @HttpCode(200)
  async fakeComplete(
    @CurrentUser() user: AuthUser,
    @Param('paymentId', UuidParamPipe) paymentId: string,
    @Body(new ZodValidationPipe(fakePaymentCompleteRequestSchema)) body: FakePaymentCompleteRequest,
  ): Promise<FakePaymentCompleteResponse> {
    const provider = this.deps.provider;
    if (
      !(provider instanceof FakePaymentProvider) ||
      (this.config.isProduction && !this.config.demo)
    ) {
      throw new DomainError('NOT_FOUND');
    }
    const payment = await findPayment(this.deps.pool, paymentId);
    const booking = payment && (await findBooking(this.deps.pool, payment.bookingId));
    if (!payment?.providerPaymentId || booking?.userId !== user.id) {
      throw new DomainError('NOT_FOUND', { detail: 'Payment not found.' });
    }
    let status;
    try {
      status = await provider.complete(payment.providerPaymentId, body.outcome);
    } catch (error) {
      throw new DomainError('INVALID_STATE_TRANSITION', {
        detail: 'This payment cannot be completed again.',
        cause: error,
      });
    }
    // The signed webhook is handed to our webhook handling asynchronously; finish that before
    // answering, so it is stored even where the process may be frozen after the response
    // (serverless hosting).
    await this.loopback.settled();
    return { paymentId, status };
  }
}
