import { Logger, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config.js';
import {
  AnthropicClaudeClient,
  BridgeClaudeClient,
  CLAUDE_CLIENT,
  type ClaudeClient,
} from './claude.client.js';
import { DetectionController, DetectionInfoController } from './detection.controller.js';
import { DetectionService } from './detection.service.js';

/** The API key wins over the bridge. Neither set: AI reading is off (the UI says so). */
export function makeClaudeClient({ ai }: AppConfig): ClaudeClient | null {
  if (ai.anthropicApiKey) return new AnthropicClaudeClient(ai.anthropicApiKey, ai.timeoutMs);
  if (ai.bridgeUrl) return new BridgeClaudeClient(ai.bridgeUrl, ai.bridgeSecret, ai.timeoutMs);
  return null;
}

@Module({
  controllers: [DetectionInfoController, DetectionController],
  providers: [
    {
      provide: CLAUDE_CLIENT,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => {
        const client = makeClaudeClient(config);
        new Logger('DetectionModule').log(
          client ? `AI plan reading on (${client.backend})` : 'AI plan reading off (no key)',
        );
        return client;
      },
    },
    DetectionService,
  ],
})
export class DetectionModule {}
