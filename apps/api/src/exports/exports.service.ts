import type { ExportInfo } from '@floorplan/plan-schema';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { Readable } from 'node:stream';
import { DataSource } from 'typeorm';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { ProjectEntity } from '../database/entities.js';
import { S3_CLIENT } from '../storage/storage.constants.js';
import { GLB_CONTENT_TYPE, exportKey, glbProblem } from './glb.js';

const isMissing = (err: unknown) => {
  const name = (err as Error).name;
  return name === 'NoSuchKey' || name === 'NotFound';
};

/** Latest GLB export per project, one object per project (each upload replaces the last). */
@Injectable()
export class ExportsService {
  constructor(
    @Inject(S3_CLIENT) private readonly s3: Pick<S3Client, 'send'>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @InjectDataSource() private readonly db: DataSource,
  ) {}

  private get bucket() {
    return this.config.minio.bucket;
  }

  async put(projectId: string, body: Buffer): Promise<ExportInfo> {
    const problem = glbProblem(body);
    if (problem) throw new BadRequestException(problem);
    await this.assertProject(projectId);
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: exportKey(projectId),
        Body: body,
        ContentType: GLB_CONTENT_TYPE,
      }),
    );
    return this.info(projectId);
  }

  async get(projectId: string): Promise<{ body: Readable; length?: number }> {
    try {
      const res = await this.s3.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: exportKey(projectId) }),
      );
      return { body: res.Body as Readable, length: res.ContentLength };
    } catch (err) {
      if (isMissing(err)) throw new NotFoundException('No export for this project yet');
      throw err;
    }
  }

  async info(projectId: string): Promise<ExportInfo> {
    try {
      const res = await this.s3.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: exportKey(projectId) }),
      );
      const updatedAt = (res.LastModified ?? new Date()).toISOString();
      return {
        projectId,
        byteSize: res.ContentLength ?? 0,
        updatedAt,
        url: `/api/v1/projects/${projectId}/export.glb?t=${Date.parse(updatedAt)}`,
      };
    } catch (err) {
      if (isMissing(err)) throw new NotFoundException('No export for this project yet');
      throw err;
    }
  }

  async remove(projectId: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: exportKey(projectId) }));
  }

  private async assertProject(id: string) {
    if (!(await this.db.getRepository(ProjectEntity).existsBy({ id }))) {
      throw new NotFoundException('Project not found');
    }
  }
}
