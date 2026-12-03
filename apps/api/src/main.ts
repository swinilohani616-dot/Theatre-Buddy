import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { configureHttpApp } from './platform/http/configure-http.js';
import { ConfigValidationError, loadConfig } from './platform/config/load-config.js';

async function bootstrap(): Promise<void> {
  const config = loadConfig(process.env);
  // bufferLogs: startup logs are held until the pino logger is attached, so they share its format.
  // rawBody: payment webhooks verify their signature over the exact bytes received.
  const app = await NestFactory.create(AppModule.forRoot(config), {
    bufferLogs: true,
    rawBody: true,
  });
  configureHttpApp(app, config);
  await app.listen(config.http.port);
  app.get(Logger).log(`Theatre Buddy API listening on http://localhost:${config.http.port}`);
}

bootstrap().catch((error: unknown) => {
  // Config errors are expected operator mistakes: print them plainly, without a stack trace.
  console.error(error instanceof ConfigValidationError ? error.message : error);
  process.exit(1);
});
