import { HeadBucketCommand, type S3Client } from '@aws-sdk/client-s3';
import { Inject, Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { S3_CLIENT } from '../storage/storage.constants.js';

/** Health is "up" when MinIO answers and the app bucket exists (created by `minio-init`). */
@Injectable()
export class StorageHealthIndicator {
  constructor(
    private readonly health: HealthIndicatorService,
    @Inject(S3_CLIENT) private readonly s3: Pick<S3Client, 'send'>,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  check<const TKey extends string>(key: TKey) {
    const bucket = this.config.minio.bucket;
    return this.health
      .check(key)
      .attempt(async ({ signal }) => {
        // Throws (NotFound, Forbidden, network error) unless the bucket exists and is reachable.
        await this.s3.send(new HeadBucketCommand({ Bucket: bucket }), { abortSignal: signal });
      })
      .withData({ bucket })
      .withTimeout(2000);
  }
}
