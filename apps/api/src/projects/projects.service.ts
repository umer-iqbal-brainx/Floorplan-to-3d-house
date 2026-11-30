import {
  type CreateFloorBody,
  type CreateProjectBody,
  DEFAULT_FLOOR_HEIGHT_M,
  DEFAULT_M_PER_PX,
  DEFAULT_ROOF,
  type FloorDto,
  type PlanDoc,
  type ProjectDto,
  type ProjectSummary,
  type ReorderFloorsBody,
  type UpdateFloorBody,
  type UpdateProjectBody,
  emptyPlanDoc,
} from '@floorplan/plan-schema';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { FloorEntity, ProjectEntity } from '../database/entities.js';
import { exportKey } from '../exports/glb.js';
import { ImageStore } from '../storage/image-store.js';
import { IMAGE_EXTENSION, sniffImageType } from './images.js';

/** Single-user local app: the newest projects are enough. Add paging before multi-user use. */
const LIST_LIMIT = 500;

export function toFloorDto(f: FloorEntity): FloorDto {
  return {
    id: f.id,
    index: f.index,
    name: f.name,
    elevationM: f.elevationM,
    heightM: f.heightM,
    imageKey: f.imageKey,
    // The key changes on every upload, so its last segment busts the browser cache.
    imageUrl: f.imageKey
      ? `/api/v1/floors/${f.id}/image?k=${encodeURIComponent(f.imageKey.split('/').pop() ?? '')}`
      : null,
    scale: f.scale,
    offset: f.offset,
    plan: f.plan,
    version: f.version,
  };
}

function toProjectDto(p: ProjectEntity, floors: FloorEntity[]): ProjectDto {
  return {
    id: p.id,
    name: p.name,
    roof: p.roof,
    version: p.version,
    updatedAt: p.updatedAt.toISOString(),
    floors: [...floors].sort((a, b) => a.index - b.index).map(toFloorDto),
  };
}

/**
 * Projects and floors. Every write that touches more than one floor locks the project row first
 * (lock order: project, then floors), so concurrent reorders and deletes serialise.
 *
 * Floor `index` and `elevationM` are derived (0..n-1, sum of heights below) and recomputed on
 * every structural change; they do not bump `version`, which guards user edits only.
 */
@Injectable()
export class ProjectsService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    private readonly images: ImageStore,
  ) {}

  async list(): Promise<ProjectSummary[]> {
    const rows: { id: string; name: string; floor_count: string; updated_at: Date }[] = await this
      .db.query(`
        SELECT p.id, p.name, p.updated_at, count(f.id) AS floor_count
        FROM project p LEFT JOIN floor f ON f.project_id = p.id
        GROUP BY p.id ORDER BY p.updated_at DESC LIMIT ${LIST_LIMIT}`);
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      floorCount: Number(r.floor_count),
      updatedAt: new Date(r.updated_at).toISOString(),
    }));
  }

  async get(id: string): Promise<ProjectDto> {
    return this.load(this.db.manager, id);
  }

  /** New projects start with one empty ground floor. */
  async create(body: CreateProjectBody): Promise<ProjectDto> {
    return this.db.transaction(async (m) => {
      const project = await m.save(
        m.create(ProjectEntity, { name: body.name, roof: body.roof ?? DEFAULT_ROOF, version: 0 }),
      );
      await m.save(this.newFloor(m, project.id, 0, { name: 'Ground floor' }));
      return this.load(m, project.id);
    });
  }

  async update(id: string, body: UpdateProjectBody): Promise<ProjectDto> {
    return this.db.transaction(async (m) => {
      const project = await this.lockProject(m, id);
      if (project.version !== body.version) {
        throw this.conflict('Project was changed elsewhere', await this.load(m, id));
      }
      if (body.name !== undefined) project.name = body.name;
      if (body.roof !== undefined) project.roof = body.roof;
      project.version += 1;
      await m.save(project);
      return this.load(m, id);
    });
  }

  async remove(id: string): Promise<void> {
    const keys = await this.db.transaction(async (m) => {
      await this.lockProject(m, id);
      const floors = await m.find(FloorEntity, { where: { projectId: id } });
      await m.delete(ProjectEntity, { id });
      return floors.flatMap((f) => (f.imageKey ? [f.imageKey] : []));
    });
    // Plan images and the latest GLB export go with the project.
    await this.images.deleteQuietly([...keys, exportKey(id)]);
  }

  /** Adds a floor on top of the existing ones. */
  async addFloor(projectId: string, body: CreateFloorBody): Promise<ProjectDto> {
    return this.db.transaction(async (m) => {
      await this.lockProject(m, projectId);
      const count = await m.count(FloorEntity, { where: { projectId } });
      await m.save(
        this.newFloor(m, projectId, count, {
          name: body.name ?? (count === 0 ? 'Ground floor' : `Floor ${count}`),
          heightM: body.heightM,
        }),
      );
      await this.renumber(m, projectId);
      return this.load(m, projectId);
    });
  }

  async updateFloor(floorId: string, body: UpdateFloorBody): Promise<FloorDto> {
    const projectId = await this.projectIdOf(floorId);
    return this.db.transaction(async (m) => {
      await this.lockProject(m, projectId);
      const floor = await m.findOne(FloorEntity, { where: { id: floorId } });
      if (!floor || floor.projectId !== projectId) throw new NotFoundException('Floor not found');
      if (floor.version !== body.version) {
        throw this.conflict('Floor was changed elsewhere', toFloorDto(floor));
      }
      if (body.plan !== undefined) {
        const floorIds = (
          await m.find(FloorEntity, { where: { projectId }, select: { id: true } })
        ).map((f) => f.id);
        checkStairs(body.plan, floorId, new Set(floorIds));
        floor.plan = body.plan;
      }
      if (body.name !== undefined) floor.name = body.name;
      if (body.scale !== undefined) floor.scale = body.scale;
      if (body.offset !== undefined) floor.offset = body.offset;
      const heightChanged = body.heightM !== undefined && body.heightM !== floor.heightM;
      if (body.heightM !== undefined) floor.heightM = body.heightM;
      floor.version += 1;
      await m.save(floor);
      if (heightChanged) await this.renumber(m, projectId);
      else await touch(m, projectId);
      return toFloorDto(await m.findOneOrFail(FloorEntity, { where: { id: floorId } }));
    });
  }

  /** Removes a floor, renumbers the rest and drops stairs that led to it. */
  async removeFloor(floorId: string): Promise<ProjectDto> {
    const projectId = await this.projectIdOf(floorId);
    const { dto, key } = await this.db.transaction(async (m) => {
      await this.lockProject(m, projectId);
      const floor = await m.findOne(FloorEntity, { where: { id: floorId } });
      if (!floor) throw new NotFoundException('Floor not found');
      await m.delete(FloorEntity, { id: floorId });
      for (const other of await m.find(FloorEntity, { where: { projectId } })) {
        const stairs = other.plan.stairs.filter(
          (s) => s.fromFloorId !== floorId && s.toFloorId !== floorId,
        );
        if (stairs.length !== other.plan.stairs.length) {
          await m.update(FloorEntity, other.id, {
            plan: { ...other.plan, stairs },
            version: other.version + 1,
          });
        }
      }
      await this.renumber(m, projectId);
      return { dto: await this.load(m, projectId), key: floor.imageKey };
    });
    if (key) await this.images.deleteQuietly([key]);
    return dto;
  }

  /** `floorIds` must list every floor of the project exactly once, bottom first. */
  async reorderFloors(projectId: string, body: ReorderFloorsBody): Promise<ProjectDto> {
    return this.db.transaction(async (m) => {
      await this.lockProject(m, projectId);
      const floors = await m.find(FloorEntity, { where: { projectId } });
      const current = new Set(floors.map((f) => f.id));
      const wanted = new Set(body.floorIds);
      if (
        wanted.size !== body.floorIds.length ||
        wanted.size !== current.size ||
        [...wanted].some((id) => !current.has(id))
      ) {
        throw new BadRequestException('floorIds must list every floor of the project once');
      }
      await this.renumber(m, projectId, body.floorIds);
      return this.load(m, projectId);
    });
  }

  /** Stores a PNG or JPEG as the floor's plan image (replacing any previous one). */
  async setImage(floorId: string, data: Buffer): Promise<FloorDto> {
    const type = sniffImageType(data);
    if (!type) throw new BadRequestException('Only PNG and JPEG images are accepted');
    const projectId = await this.projectIdOf(floorId);
    const key = `projects/${projectId}/floors/${floorId}/${randomUUID()}.${IMAGE_EXTENSION[type]}`;
    await this.images.put(key, data, type);
    let previous: string | null = null;
    try {
      const dto = await this.db.transaction(async (m) => {
        await this.lockProject(m, projectId);
        const floor = await m.findOne(FloorEntity, { where: { id: floorId } });
        if (!floor) throw new NotFoundException('Floor not found');
        previous = floor.imageKey;
        // The image is not a PATCH field, so replacing it cannot lose an edit: no version bump.
        await m.update(FloorEntity, floorId, { imageKey: key });
        await touch(m, projectId);
        return toFloorDto(await m.findOneOrFail(FloorEntity, { where: { id: floorId } }));
      });
      if (previous) await this.images.deleteQuietly([previous]);
      return dto;
    } catch (err) {
      await this.images.deleteQuietly([key]);
      throw err;
    }
  }

  async imageKeyOf(floorId: string): Promise<string> {
    const floor = await this.db.manager.findOne(FloorEntity, {
      where: { id: floorId },
      select: { id: true, imageKey: true },
    });
    if (!floor?.imageKey) throw new NotFoundException('Floor has no image');
    return floor.imageKey;
  }

  private newFloor(
    m: EntityManager,
    projectId: string,
    index: number,
    opts: { name: string; heightM?: number },
  ): FloorEntity {
    return m.create(FloorEntity, {
      projectId,
      index,
      name: opts.name,
      // Placeholder; renumber() sets the real elevation.
      elevationM: 0,
      heightM: opts.heightM ?? DEFAULT_FLOOR_HEIGHT_M,
      imageKey: null,
      scale: { mPerPx: DEFAULT_M_PER_PX },
      offset: { x: 0, y: 0 },
      plan: emptyPlanDoc(),
      version: 0,
    });
  }

  /**
   * Sets index 0..n-1 (in `order`, or current index order) and elevation = sum of heights below.
   * The (project, index) unique constraint is deferred, so swaps inside the transaction are fine.
   */
  private async renumber(m: EntityManager, projectId: string, order?: string[]): Promise<void> {
    const floors = await m.find(FloorEntity, { where: { projectId }, order: { index: 'ASC' } });
    const byId = new Map(floors.map((f) => [f.id, f]));
    const sorted = order ? order.map((id) => byId.get(id)!) : floors;
    let elevation = 0;
    for (const [index, f] of sorted.entries()) {
      if (f.index !== index || f.elevationM !== elevation) {
        await m.update(FloorEntity, f.id, { index, elevationM: elevation });
      }
      elevation += f.heightM;
    }
    await touch(m, projectId);
  }

  private async lockProject(m: EntityManager, id: string): Promise<ProjectEntity> {
    const project = await m.findOne(ProjectEntity, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!project) throw new NotFoundException('Project not found');
    return project;
  }

  private async projectIdOf(floorId: string): Promise<string> {
    const floor = await this.db.manager.findOne(FloorEntity, {
      where: { id: floorId },
      select: { id: true, projectId: true },
    });
    if (!floor) throw new NotFoundException('Floor not found');
    return floor.projectId;
  }

  private async load(m: EntityManager, id: string): Promise<ProjectDto> {
    const project = await m.findOne(ProjectEntity, { where: { id } });
    if (!project) throw new NotFoundException('Project not found');
    const floors = await m.find(FloorEntity, { where: { projectId: id } });
    return toProjectDto(project, floors);
  }

  private conflict<T>(message: string, current: T): ConflictException {
    return new ConflictException({ statusCode: 409, message, current });
  }
}

async function touch(m: EntityManager, projectId: string): Promise<void> {
  await m.query(`UPDATE project SET updated_at = now() WHERE id = $1`, [projectId]);
}

/** Stairs must join two different floors of this project, one of them the floor being saved. */
export function checkStairs(plan: PlanDoc, floorId: string, floorIds: Set<string>): void {
  const issues: { path: string; message: string }[] = [];
  plan.stairs.forEach((s, i) => {
    for (const key of ['fromFloorId', 'toFloorId'] as const) {
      if (!floorIds.has(s[key])) {
        issues.push({ path: `plan.stairs.${i}.${key}`, message: 'Unknown floor' });
      }
    }
    if (s.fromFloorId === s.toFloorId) {
      issues.push({ path: `plan.stairs.${i}`, message: 'Stair starts and ends on the same floor' });
    } else if (s.fromFloorId !== floorId && s.toFloorId !== floorId) {
      issues.push({ path: `plan.stairs.${i}`, message: 'Stair does not connect to this floor' });
    }
  });
  if (issues.length > 0) {
    throw new BadRequestException({ statusCode: 400, message: 'Invalid request body', issues });
  }
}
