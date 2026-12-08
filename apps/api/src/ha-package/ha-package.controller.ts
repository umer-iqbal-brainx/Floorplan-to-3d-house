import { Controller, Get, Header, Param, ParseUUIDPipe, StreamableFile } from '@nestjs/common';
import { HaPackageService } from './ha-package.service.js';

/**
 * `GET /api/v1/projects/:id/ha-package`: zip for Home Assistant (docs/ha-package.md).
 * 404 unknown project or no export yet, 409 the export no longer matches the plan.
 */
@Controller('projects')
export class HaPackageController {
  constructor(private readonly pkg: HaPackageService) {}

  @Get(':id/ha-package')
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(@Param('id', ParseUUIDPipe) id: string) {
    const { zip, fileName } = await this.pkg.build(id);
    return new StreamableFile(zip, {
      type: 'application/zip',
      length: zip.byteLength,
      // fileName is an ASCII slug ([a-z0-9-]), safe in the header as is.
      disposition: `attachment; filename="${fileName}"`,
    });
  }
}
