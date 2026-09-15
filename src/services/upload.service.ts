import { getStorage } from 'firebase-admin/storage';
import { v4 as uuidv4 } from 'uuid';
import { firebaseApp } from '../config/firebase';
import { InternalServerError } from '../shared/errors/app-error';
import { logger } from '../shared/logger';

export class UploadService {
  async uploadImage(file: Express.Multer.File): Promise<string> {
    if (!firebaseApp) {
      throw new InternalServerError('Firebase is not initialized');
    }

    const bucket = getStorage().bucket();
    if (!bucket.name) {
      throw new InternalServerError('Firebase storage bucket is not configured properly');
    }

    const extension = file.originalname.split('.').pop() || 'jpg';
    const filename = `products/${uuidv4()}.${extension}`;
    const fileRef = bucket.file(filename);

    await fileRef.save(file.buffer, {
      metadata: {
        contentType: file.mimetype,
      },
    });

    try {
      await fileRef.makePublic();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`Failed to make uploaded file public: ${msg}`);
      // makePublic may fail depending on GCP IAM / Uniform Bucket-Level Access settings,
      // but we will still return the URL below.
    }

    // Construct the public URL
    const publicUrl = `https://storage.googleapis.com/${bucket.name}/${filename}`;

    return publicUrl;
  }
}
