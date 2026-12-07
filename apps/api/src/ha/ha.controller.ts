import { SaveHaConnectionBodySchema } from '@floorplan/plan-schema';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe.js';
import { HaService } from './ha.service.js';
import { SameOriginGuard } from './same-origin.guard.js';

type SaveBody = z.output<typeof SaveHaConnectionBodySchema>;

/**
 * Home Assistant connection vault (docs/ha-connect.md).
 *
 * - `GET    /api/v1/ha/connection`              status, never the credential
 * - `PUT    /api/v1/ha/connection`              store URL + credential (encrypted)
 * - `POST   /api/v1/ha/connection/credentials`  decrypted credential, for the app's page only
 * - `DELETE /api/v1/ha/connection`              forget it (the page revokes it in HA first)
 */
@Controller('ha/connection')
@UseGuards(SameOriginGuard)
export class HaController {
  constructor(private readonly ha: HaService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  status() {
    return this.ha.status();
  }

  @Put()
  @Header('Cache-Control', 'no-store')
  save(@Body(new ZodPipe<SaveBody>(SaveHaConnectionBodySchema)) body: SaveBody) {
    return this.ha.save(body.haUrl, body.credentials);
  }

  /** POST, not GET: never prefetched, cached or put in history. */
  @Post('credentials')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Header('Pragma', 'no-cache')
  secret() {
    return this.ha.secret();
  }

  @Delete()
  @HttpCode(204)
  async remove() {
    await this.ha.remove();
  }
}
