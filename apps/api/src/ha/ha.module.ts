import { Module } from '@nestjs/common';
import { HaController } from './ha.controller.js';
import { HaService } from './ha.service.js';

@Module({
  controllers: [HaController],
  providers: [HaService],
})
export class HaModule {}
