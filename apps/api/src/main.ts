import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { APP_OPTIONS, configureApp } from './app.setup.js';
import { APP_CONFIG, type AppConfig } from './config.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, APP_OPTIONS);
configureApp(app);
app.enableShutdownHooks();
const config = app.get<AppConfig>(APP_CONFIG);
await app.listen(config.port, config.host);
