import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { APP_CONFIG, type AppConfig } from './config.js';

const app = await NestFactory.create(AppModule);
configureApp(app);
app.enableShutdownHooks();
const config = app.get<AppConfig>(APP_CONFIG);
await app.listen(config.port, '0.0.0.0');
