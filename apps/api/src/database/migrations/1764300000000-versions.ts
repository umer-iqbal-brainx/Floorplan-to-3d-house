import type { MigrationInterface, QueryRunner } from 'typeorm';

/** M1: optimistic `version` columns; a floor can exist before its image is uploaded. */
export class Versions1764300000000 implements MigrationInterface {
  name = 'Versions1764300000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "project" ADD COLUMN "version" integer NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "floor" ADD COLUMN "version" integer NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "floor" ALTER COLUMN "image_key" DROP NOT NULL`);
    // Reorders swap indexes inside one transaction, so the unique check runs at commit.
    await q.query(`ALTER TABLE "floor" DROP CONSTRAINT "floor_project_index_uq"`);
    await q.query(
      `ALTER TABLE "floor" ADD CONSTRAINT "floor_project_index_uq" UNIQUE ("project_id", "index") DEFERRABLE INITIALLY DEFERRED`,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "floor" DROP CONSTRAINT "floor_project_index_uq"`);
    await q.query(
      `ALTER TABLE "floor" ADD CONSTRAINT "floor_project_index_uq" UNIQUE ("project_id", "index")`,
    );
    await q.query(`UPDATE "floor" SET "image_key" = '' WHERE "image_key" IS NULL`);
    await q.query(`ALTER TABLE "floor" ALTER COLUMN "image_key" SET NOT NULL`);
    await q.query(`ALTER TABLE "floor" DROP COLUMN "version"`);
    await q.query(`ALTER TABLE "project" DROP COLUMN "version"`);
  }
}
