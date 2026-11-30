import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  StreamableFile,
} from '@nestjs/common';
import { GLB_CONTENT_TYPE } from './glb.js';
import { ExportsService } from './exports.service.js';

/**
 * Latest GLB export of a project, stored in MinIO at `exports/<projectId>/home.glb`.
 *
 * - `PUT  /api/v1/projects/:id/export.glb`  raw body, `Content-Type: model/gltf-binary`
 * - `GET  /api/v1/projects/:id/export.glb`  the file (download)
 * - `GET  /api/v1/projects/:id/export`      `{ projectId, byteSize, updatedAt, url }` or 404
 * - `DELETE /api/v1/projects/:id/export`
 */
@Controller('projects')
export class ExportsController {
  constructor(private readonly exports: ExportsService) {}

  /** The raw parser in app.setup.ts enforces MAX_EXPORT_BYTES (413). */
  @Put(':id/export.glb')
  upload(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new BadRequestException(`Send the GLB as the raw body (${GLB_CONTENT_TYPE})`);
    }
    return this.exports.put(id, body);
  }

  /** Same URL, new content on every upload: never cache. */
  @Get(':id/export.glb')
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Disposition', 'attachment; filename="home.glb"')
  async download(@Param('id', ParseUUIDPipe) id: string) {
    const { body, length } = await this.exports.get(id);
    return new StreamableFile(body, { type: GLB_CONTENT_TYPE, length });
  }

  @Get(':id/export')
  @Header('Cache-Control', 'no-store')
  info(@Param('id', ParseUUIDPipe) id: string) {
    return this.exports.info(id);
  }

  @Delete(':id/export')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.exports.remove(id);
  }
}
