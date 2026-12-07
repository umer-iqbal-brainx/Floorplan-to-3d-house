import type { MigrationInterface, QueryRunner } from 'typeorm';

/** M3: single-row Home Assistant connection vault (credential encrypted with AES-256-GCM). */
export class HaConnection1765000000000 implements MigrationInterface {
  name = 'HaConnection1765000000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "ha_connection" (
        "id" smallint PRIMARY KEY CHECK ("id" = 1),
        "ha_url" text NOT NULL,
        "auth_type" text NOT NULL CHECK ("auth_type" IN ('token', 'login')),
        "secret" bytea NOT NULL,
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "ha_connection"`);
  }
}
