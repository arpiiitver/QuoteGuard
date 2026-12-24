import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { loadEnv } from './env.js';
import { startTracing } from './tracing.js';

const env = loadEnv();
startTracing();
const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env));
app.setGlobalPrefix('api');
app.enableShutdownHooks();
// One proxy in front in production, so rate limits see the visitor's address.
app.set('trust proxy', 1);

// In production one server hosts both the API and the built site.
const site = fileURLToPath(new URL('../../web/dist', import.meta.url));
if (existsSync(site)) app.useStaticAssets(site);

await app.listen(env.PORT ?? env.API_PORT, env.API_HOST);
