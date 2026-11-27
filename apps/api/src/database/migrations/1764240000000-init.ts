import type { MigrationInterface, QueryRunner } from 'typeorm';

export class Init1764240000000 implements MigrationInterface {
  name = 'Init1764240000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "project" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "name" text NOT NULL,
        "roof" jsonb NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`
      CREATE TABLE "floor" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "project_id" uuid NOT NULL REFERENCES "project"("id") ON DELETE CASCADE,
        "index" integer NOT NULL,
        "name" text NOT NULL,
        "elevation_m" double precision NOT NULL,
        "height_m" double precision NOT NULL DEFAULT 2.8,
        "image_key" text NOT NULL,
        "scale" jsonb NOT NULL,
        "offset" jsonb NOT NULL,
        "plan" jsonb NOT NULL,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "floor_project_index_uq" UNIQUE ("project_id", "index")
      )`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "floor"`);
    await q.query(`DROP TABLE "project"`);
  }
}
