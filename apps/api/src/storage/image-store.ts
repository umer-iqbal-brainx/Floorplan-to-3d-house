import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3';
import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { Readable } from 'node:stream';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { S3_CLIENT } from './storage.constants.js';

/** Plan images in the app bucket. */
@Injectable()
export class ImageStore {
  private readonly logger = new Logger(ImageStore.name);

  constructor(
    @Inject(S3_CLIENT) private readonly s3: Pick<S3Client, 'send'>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private get bucket() {
    return this.config.minio.bucket;
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }),
    );
  }

  async get(key: string): Promise<{ body: Readable; length?: number }> {
    let res;
    try {
      res = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    } catch (err) {
      if ((err as Error).name === 'NoSuchKey') throw new NotFoundException('Image not found');
      throw err;
    }
    return { body: res.Body as Readable, length: res.ContentLength };
  }

  /** Best effort: a leftover object is harmless, so failures are logged, not thrown. */
  async deleteQuietly(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      try {
        await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
      } catch (err) {
        this.logger.warn(`Could not delete image ${key}: ${(err as Error).name}`);
      }
    }
  }
}
