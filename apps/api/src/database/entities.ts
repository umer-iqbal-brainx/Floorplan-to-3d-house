import type { PlanDoc, Point, Roof } from '@floorplan/plan-schema';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

/** Project row. Shapes follow packages/plan-schema; validate with ProjectSchema before saving. */
@Entity({ name: 'project' })
export class ProjectEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'jsonb' })
  roof: Roof;

  /** Optimistic concurrency: bumped on every edit of name or roof. */
  @Column({ type: 'integer', default: 0 })
  version: number;

  @OneToMany(() => FloorEntity, (floor) => floor.project)
  floors: Relation<FloorEntity>[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

/** One floor of a project. The plan is one JSONB document per floor (docs/plan.md section 1). */
@Entity({ name: 'floor' })
@Unique('floor_project_index_uq', ['projectId', 'index'], { deferrable: 'INITIALLY DEFERRED' })
export class FloorEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'project_id', type: 'uuid' })
  projectId: string;

  @ManyToOne(() => ProjectEntity, (project) => project.floors, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'project_id' })
  project: Relation<ProjectEntity>;

  @Column({ type: 'integer' })
  index: number;

  @Column({ type: 'text' })
  name: string;

  @Column({ name: 'elevation_m', type: 'double precision' })
  elevationM: number;

  @Column({ name: 'height_m', type: 'double precision', default: 2.8 })
  heightM: number;

  @Column({ name: 'image_key', type: 'text', nullable: true })
  imageKey: string | null;

  /** Optimistic concurrency: bumped on every user edit. Index and elevation are derived, no bump. */
  @Column({ type: 'integer', default: 0 })
  version: number;

  @Column({ type: 'jsonb' })
  scale: { mPerPx: number };

  @Column({ type: 'jsonb' })
  offset: Point;

  @Column({ type: 'jsonb' })
  plan: PlanDoc;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
