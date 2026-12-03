import { Controller, Get, Res } from '@nestjs/common';
import type { Liveness, Readiness } from '@theatre-buddy/contracts';
import type { Response } from 'express';
import { Public } from '../auth/decorators.js';
import { HealthService } from './health.service.js';

/**
 * Probes for load balancers and the web app's status page. Served outside the
 * /api/v1 prefix: /health/live and /health/ready.
 */
@Controller('health')
@Public()
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** The process is running. Never touches dependencies, so it cannot cascade failures. */
  @Get('live')
  live(): Liveness {
    return { status: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  }

  /** The process can serve traffic: 200 when PostgreSQL is reachable, otherwise 503. */
  @Get('ready')
  async ready(@Res({ passthrough: true }) res: Response): Promise<Readiness> {
    const readiness = await this.health.readiness();
    res.setHeader('Cache-Control', 'no-store');
    if (readiness.status !== 'ok') res.status(503);
    return readiness;
  }
}
