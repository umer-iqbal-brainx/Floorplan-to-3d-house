import { Module } from '@nestjs/common';
import { FloorsController } from './floors.controller.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

@Module({
  controllers: [ProjectsController, FloorsController],
  providers: [ProjectsService],
  exports: [ProjectsService],
})
export class ProjectsModule {}
