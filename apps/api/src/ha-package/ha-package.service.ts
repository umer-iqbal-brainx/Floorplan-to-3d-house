import { ConflictException, Injectable } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { ExportsService } from '../exports/exports.service.js';
import { ProjectsService } from '../projects/projects.service.js';
import { buildHaPackage, StaleExportError, type HaPackage } from './package.js';

async function readAll(body: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of body) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks);
}

/** Builds the Home Assistant zip from a project and its latest stored GLB export. */
@Injectable()
export class HaPackageService {
  constructor(
    private readonly projects: ProjectsService,
    private readonly exports: ExportsService,
  ) {}

  async build(projectId: string): Promise<HaPackage> {
    // 404s: unknown project first, then no export yet.
    const project = await this.projects.get(projectId);
    const { body } = await this.exports.get(projectId);
    const glb = await readAll(body);
    try {
      return buildHaPackage(project, glb);
    } catch (err) {
      if (err instanceof StaleExportError) throw new ConflictException(err.message);
      throw err;
    }
  }
}
