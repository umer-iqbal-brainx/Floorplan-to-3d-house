import { S3Client } from '@aws-sdk/client-s3';
import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { ImageStore } from './image-store.js';
import { S3_CLIENT } from './storage.constants.js';

/**
 * MinIO through the AWS S3 SDK. The `minio` npm client was dropped because its dependency tree
 * fails `pnpm audit --audit-level=high` (decode-uri-component via query-string).
 */
@Global()
@Module({
  providers: [
    {
      provide: S3_CLIENT,
      inject: [APP_CONFIG],
      useFactory: ({ minio }: AppConfig) =>
        new S3Client({
          endpoint: `${minio.useSSL ? 'https' : 'http'}://${minio.endPoint}:${minio.port}`,
          region: 'us-east-1',
          forcePathStyle: true,
          credentials: { accessKeyId: minio.accessKey, secretAccessKey: minio.secretKey },
        }),
    },
    ImageStore,
  ],
  exports: [S3_CLIENT, ImageStore],
})
export class StorageModule {}
