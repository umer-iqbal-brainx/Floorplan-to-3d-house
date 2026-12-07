import type { HaAuthType } from '@floorplan/plan-schema';
import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** The one stored Home Assistant connection (single user app, row id is always 1). */
@Entity({ name: 'ha_connection' })
export class HaConnectionEntity {
  @PrimaryColumn({ type: 'smallint' })
  id: number;

  @Column({ name: 'ha_url', type: 'text' })
  haUrl: string;

  @Column({ name: 'auth_type', type: 'text' })
  authType: HaAuthType;

  /** AES-256-GCM blob from vault.crypto.ts. Never select this into a response or a log line. */
  @Column({ type: 'bytea' })
  secret: Buffer;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
