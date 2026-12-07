import {
  type HaConnectionInfo,
  type HaConnectionSecret,
  type HaConnectionStatus,
  type HaCredentials,
  HaCredentialsSchema,
} from '@floorplan/plan-schema';
import {
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { HaConnectionEntity } from './ha-connection.entity.js';
import { VaultDecryptError, decryptSecret, encryptSecret } from './vault.crypto.js';

const ROW_ID = 1;

/**
 * Home Assistant credential vault. One connection (single user app). The credential is
 * encrypted with AES-256-GCM (key from HA_TOKEN_KEY) and bound to its HA URL.
 *
 * Rules: the credential never goes into a log line, an exception message or any response other
 * than {@link HaService.secret}. Database errors are logged by name only.
 */
@Injectable()
export class HaService {
  private readonly logger = new Logger(HaService.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectDataSource() private readonly db: DataSource,
  ) {}

  private get repo() {
    return this.db.getRepository(HaConnectionEntity);
  }

  private key(): Buffer {
    const key = this.config.haTokenKey;
    if (!key) {
      throw new ServiceUnavailableException(
        'Home Assistant connection is disabled: set HA_TOKEN_KEY for the API (see docs/ha-connect.md)',
      );
    }
    return key;
  }

  async status(): Promise<HaConnectionStatus> {
    const row = await this.guardDb('read', () =>
      this.repo.findOne({ where: { id: ROW_ID }, select: { id: true, haUrl: true, authType: true, updatedAt: true } }),
    );
    return { vaultReady: this.config.haTokenKey !== null, connection: row ? info(row) : null };
  }

  async save(haUrl: string, credentials: HaCredentials): Promise<HaConnectionInfo> {
    const secret = encryptSecret(this.key(), JSON.stringify(credentials), haUrl);
    await this.guardDb('save', () =>
      this.repo.upsert({ id: ROW_ID, haUrl, authType: credentials.type, secret }, ['id']),
    );
    const row = await this.guardDb('read', () => this.repo.findOneBy({ id: ROW_ID }));
    if (!row) throw new InternalServerErrorException('Could not store the connection');
    return info(row);
  }

  async secret(): Promise<HaConnectionSecret> {
    const key = this.key();
    const row = await this.guardDb('read', () => this.repo.findOneBy({ id: ROW_ID }));
    if (!row) throw new NotFoundException('No Home Assistant connection is stored');
    let credentials: HaCredentials;
    try {
      const parsed = HaCredentialsSchema.safeParse(
        JSON.parse(decryptSecret(key, row.secret, row.haUrl)),
      );
      if (!parsed.success || parsed.data.type !== row.authType) throw new VaultDecryptError();
      credentials = parsed.data;
    } catch {
      // Wrong key (HA_TOKEN_KEY changed) or tampered row: unusable, so the user connects again.
      this.logger.warn('Stored Home Assistant credentials could not be decrypted');
      throw new ConflictException(
        'The stored Home Assistant connection could not be decrypted (was HA_TOKEN_KEY changed?). Connect again.',
      );
    }
    return { ...info(row), credentials };
  }

  async remove(): Promise<void> {
    await this.guardDb('delete', () => this.repo.delete({ id: ROW_ID }));
  }

  /** Runs a query; on failure logs only the error name, never parameters (they hold the blob). */
  private async guardDb<T>(what: string, run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      this.logger.error(`HA vault ${what} failed: ${(err as Error)?.name ?? 'Error'}`);
      throw new InternalServerErrorException(`Could not ${what} the Home Assistant connection`);
    }
  }
}

function info(row: Pick<HaConnectionEntity, 'haUrl' | 'authType' | 'updatedAt'>): HaConnectionInfo {
  return { haUrl: row.haUrl, authType: row.authType, updatedAt: row.updatedAt.toISOString() };
}
