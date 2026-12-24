import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { loadEnv } from './env.js';

const env = loadEnv();
const app = await NestFactory.create(AppModule.register(env));
app.setGlobalPrefix('api');
app.enableShutdownHooks();
// Local only until M4 adds rate limiting for the public demo.
await app.listen(env.API_PORT, '127.0.0.1');
