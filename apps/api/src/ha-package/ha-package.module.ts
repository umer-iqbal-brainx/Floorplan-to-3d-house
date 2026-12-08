import { Module } from '@nestjs/common';
import { ExportsModule } from '../exports/exports.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { HaPackageController } from './ha-package.controller.js';
import { HaPackageService } from './ha-package.service.js';

@Module({
  imports: [ProjectsModule, ExportsModule],
  controllers: [HaPackageController],
  providers: [HaPackageService],
})
export class HaPackageModule {}
