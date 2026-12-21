import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { AppEnv } from '../config/env.js';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

export interface ProcessedPhoto {
  buffer: Buffer;
  mimeType: string;
  sizeBytes: number;
  ext: string;
}

export interface StoredPhoto {
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
}

export interface IStorageService {
  putPhoto(buffer: Buffer, keyPrefix?: string): Promise<StoredPhoto>;
  getPhotoStream(storageKey: string): Promise<{ buffer: Buffer; mimeType: string } | null>;
  getSignedPhotoUrl(storageKey: string): Promise<string | null>;
  deletePhoto?(storageKey: string): Promise<void>;
}

/**
 * Validates raw image bytes, strips EXIF/GPS metadata, auto-orients,
 * caps dimensions at 1200px, and encodes to WebP.
 */
export async function sanitizeAndProcessImage(rawBuffer: Buffer): Promise<ProcessedPhoto> {
  if (rawBuffer.byteLength === 0 || rawBuffer.byteLength > MAX_PHOTO_BYTES) {
    throw new Error('Photo must be between 1 byte and 5 MB.');
  }

  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(rawBuffer).metadata();
  } catch {
    throw new Error('Invalid image file.');
  }

  if (!metadata.format || !['jpeg', 'png', 'webp'].includes(metadata.format)) {
    throw new Error('Only JPEG, PNG, or WebP images are supported.');
  }

  const outBuffer = await sharp(rawBuffer)
    .rotate() // applies EXIF orientation and strips metadata by default
    .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 84 })
    .toBuffer();

  return {
    buffer: outBuffer,
    mimeType: 'image/webp',
    sizeBytes: outBuffer.byteLength,
    ext: 'webp'
  };
}

export class LocalStorageService implements IStorageService {
  constructor(private readonly baseDir: string) {}

  private resolveSafePath(storageKey: string): string {
    const clean = storageKey.replace(/\\/g, '/').replace(/^\/+/, '');
    if (clean.includes('..')) {
      throw new Error('Invalid storage key');
    }
    const full = path.resolve(this.baseDir, clean);
    const root = path.resolve(this.baseDir);
    if (!full.startsWith(root + path.sep) && full !== root) {
      throw new Error('Invalid storage path');
    }
    return full;
  }

  async putPhoto(rawBuffer: Buffer, keyPrefix = 'profiles'): Promise<StoredPhoto> {
    const processed = await sanitizeAndProcessImage(rawBuffer);
    const fileName = `${crypto.randomUUID()}.${processed.ext}`;
    const storageKey = `${keyPrefix}/${fileName}`;
    const destPath = this.resolveSafePath(storageKey);
    await fs.mkdir(path.dirname(destPath), { recursive: true });
    await fs.writeFile(destPath, processed.buffer);
    return {
      storageKey,
      mimeType: processed.mimeType,
      sizeBytes: processed.sizeBytes
    };
  }

  async getPhotoStream(storageKey: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
    try {
      const fullPath = this.resolveSafePath(storageKey);
      const buffer = await fs.readFile(fullPath);
      const ext = path.extname(fullPath).toLowerCase();
      const mimeType =
        ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : 'image/jpeg';
      return { buffer, mimeType };
    } catch {
      return null;
    }
  }

  async getSignedPhotoUrl(_storageKey: string): Promise<string | null> {
    return null;
  }

  async deletePhoto(storageKey: string): Promise<void> {
    try {
      const fullPath = this.resolveSafePath(storageKey);
      await fs.unlink(fullPath);
    } catch {
      // Ignore already-removed files or invalid paths during cleanup
    }
  }
}

export class R2StorageService implements IStorageService {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(env: AppEnv) {
    if (!env.R2_ACCOUNT_ID || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY || !env.R2_BUCKET_NAME) {
      throw new Error('R2 credentials and R2_BUCKET_NAME are required when STORAGE_MODE=r2');
    }
    this.bucket = env.R2_BUCKET_NAME;
    this.client = new S3Client({
      region: 'auto',
      endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: env.R2_ACCESS_KEY_ID,
        secretAccessKey: env.R2_SECRET_ACCESS_KEY
      }
    });
  }

  async putPhoto(rawBuffer: Buffer, keyPrefix = 'profiles'): Promise<StoredPhoto> {
    const processed = await sanitizeAndProcessImage(rawBuffer);
    const storageKey = `${keyPrefix}/${crypto.randomUUID()}.${processed.ext}`;
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
        Body: processed.buffer,
        ContentType: processed.mimeType
      })
    );
    return {
      storageKey,
      mimeType: processed.mimeType,
      sizeBytes: processed.sizeBytes
    };
  }

  async getPhotoStream(_storageKey: string): Promise<{ buffer: Buffer; mimeType: string } | null> {
    return null;
  }

  async getSignedPhotoUrl(storageKey: string): Promise<string | null> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: storageKey }),
      { expiresIn: 900 }
    );
  }

  async deletePhoto(storageKey: string): Promise<void> {
    await this.client
      .send(new DeleteObjectCommand({ Bucket: this.bucket, Key: storageKey }))
      .catch(() => {});
  }
}

export function createStorageService(env: AppEnv, localUploadsDir: string): IStorageService {
  if (env.STORAGE_MODE === 'r2') {
    return new R2StorageService(env);
  }
  return new LocalStorageService(localUploadsDir);
}
