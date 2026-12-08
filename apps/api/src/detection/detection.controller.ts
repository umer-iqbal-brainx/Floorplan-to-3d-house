import { DetectBodySchema, type DetectBody } from '@floorplan/plan-schema';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ZodPipe } from '../common/zod.pipe.js';
import { SameOriginGuard } from '../ha/same-origin.guard.js';
import { DetectionService } from './detection.service.js';

/** Whether AI reading is configured, so the UI can say why the button is off. */
@Controller('detection')
export class DetectionInfoController {
  constructor(private readonly detection: DetectionService) {}

  @Get()
  info() {
    return this.detection.info();
  }
}

/**
 * AI reading of a floor's plan image, as a job. Data rule: only sample, public or BrainX-owned
 * plans may be sent to the Anthropic API until a client gives written approval (docs/plan.md).
 *
 * Starting and cancelling spend money on the configured key, so they take the same guard as the
 * HA vault: only this app's own page (allowed Host/Origin plus the app header) may call them.
 */
@Controller('floors')
export class DetectionController {
  constructor(private readonly detection: DetectionService) {}

  /** Starts a read of the floor's stored plan image. Poll GET for the result. */
  @Post(':id/detect')
  @HttpCode(202)
  @UseGuards(SameOriginGuard)
  start(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(DetectBodySchema.optional())) body: DetectBody | undefined,
  ) {
    return this.detection.start(id, body ?? {});
  }

  @Get(':id/detect')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.detection.get(id);
  }

  @Delete(':id/detect')
  @UseGuards(SameOriginGuard)
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.detection.cancel(id);
  }
}
