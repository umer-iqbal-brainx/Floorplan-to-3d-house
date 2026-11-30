import {
  CreateFloorBodySchema,
  CreateProjectBodySchema,
  ReorderFloorsBodySchema,
  UpdateProjectBodySchema,
  type CreateFloorBody,
  type CreateProjectBody,
  type ReorderFloorsBody,
  type UpdateProjectBody,
} from '@floorplan/plan-schema';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { ZodPipe } from '../common/zod.pipe.js';
import { ProjectsService } from './projects.service.js';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list() {
    return this.projects.list();
  }

  @Post()
  create(@Body(new ZodPipe(CreateProjectBodySchema)) body: CreateProjectBody) {
    return this.projects.create(body);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.projects.get(id);
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(UpdateProjectBodySchema)) body: UpdateProjectBody,
  ) {
    return this.projects.update(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.projects.remove(id);
  }

  @Post(':id/floors')
  addFloor(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(CreateFloorBodySchema)) body: CreateFloorBody,
  ) {
    return this.projects.addFloor(id, body);
  }

  @Put(':id/floors/order')
  reorder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(ReorderFloorsBodySchema)) body: ReorderFloorsBody,
  ) {
    return this.projects.reorderFloors(id, body);
  }
}
