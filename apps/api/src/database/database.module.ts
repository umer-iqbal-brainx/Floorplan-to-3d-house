import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { HaConnectionEntity } from '../ha/ha-connection.entity.js';
import { FloorEntity, ProjectEntity } from './entities.js';
import { Init1764240000000 } from './migrations/1764240000000-init.js';
import { Versions1764300000000 } from './migrations/1764300000000-versions.js';
import { HaConnection1765000000000 } from './migrations/1765000000000-ha-connection.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        type: 'postgres',
        url: config.databaseUrl,
        entities: [ProjectEntity, FloorEntity, HaConnectionEntity],
        migrations: [Init1764240000000, Versions1764300000000, HaConnection1765000000000],
        // Schema changes only through migrations, applied on boot (single local instance).
        synchronize: false,
        migrationsRun: true,
      }),
    }),
  ],
})
export class DatabaseModule {}
