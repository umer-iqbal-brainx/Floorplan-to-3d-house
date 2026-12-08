import { Module } from '@nestjs/common';
import { ConfigModule } from './config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { DetectionModule } from './detection/detection.module.js';
import { ExportsModule } from './exports/exports.module.js';
import { HaPackageModule } from './ha-package/ha-package.module.js';
import { HaModule } from './ha/ha.module.js';
import { HealthModule } from './health/health.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { StorageModule } from './storage/storage.module.js';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    StorageModule,
    HealthModule,
    ProjectsModule,
    ExportsModule,
    HaPackageModule,
    HaModule,
    DetectionModule,
  ],
})
export class AppModule {}
