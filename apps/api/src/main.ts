import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { APP_OPTIONS, configureApp } from './app.setup.js';
import { APP_CONFIG, type AppConfig, exposedHostWarning } from './config.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, APP_OPTIONS);
configureApp(app);
app.enableShutdownHooks();
const config = app.get<AppConfig>(APP_CONFIG);
const warning = exposedHostWarning(config.host, existsSync('/.dockerenv'));
if (warning) new Logger('Bootstrap').warn(warning);
await app.listen(config.port, config.host);
