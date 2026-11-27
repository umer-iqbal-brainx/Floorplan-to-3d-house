import { UpdateFloorBodySchema, type UpdateFloorBody } from '@floorplan/plan-schema';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Patch,
  Put,
  StreamableFile,
} from '@nestjs/common';
import { ZodPipe } from '../common/zod.pipe.js';
import { ImageStore } from '../storage/image-store.js';
import { contentTypeOfKey } from './images.js';
import { ProjectsService } from './projects.service.js';

@Controller('floors')
export class FloorsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly images: ImageStore,
  ) {}

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(UpdateFloorBodySchema)) body: UpdateFloorBody,
  ) {
    return this.projects.updateFloor(id, body);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.projects.removeFloor(id);
  }

  /**
   * Raw image body (`Content-Type: image/png` or `image/jpeg`). The raw parser in app.setup.ts
   * enforces the size limit (413); the bytes themselves decide the type.
   */
  @Put(':id/image')
  setImage(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new BadRequestException('Send the image as the raw body (image/png or image/jpeg)');
    }
    return this.projects.setImage(id, body);
  }

  /** Each upload gets a new key and URL, so the image under one URL never changes. */
  @Get(':id/image')
  @Header('Cache-Control', 'private, max-age=31536000, immutable')
  @Header('X-Content-Type-Options', 'nosniff')
  async image(@Param('id', ParseUUIDPipe) id: string) {
    const key = await this.projects.imageKeyOf(id);
    const { body, length } = await this.images.get(key);
    return new StreamableFile(body, { type: contentTypeOfKey(key), length });
  }
}
