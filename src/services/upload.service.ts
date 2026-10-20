import { getStorage } from 'firebase-admin/storage';
import { v4 as uuidv4 } from 'uuid';
import { firebaseApp } from '../config/firebase';
import { InternalServerError } from '../shared/errors/app-error';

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

    const downloadToken = uuidv4();

    await fileRef.save(file.buffer, {
      metadata: {
        contentType: file.mimetype,
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
        },
      },
    });

    // Construct standard Firebase Storage public download URL with access token
    const bucketName = bucket.name.replace(/^gs:\/\//, '');
    const publicUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(filename)}?alt=media&token=${downloadToken}`;

    return publicUrl;
  }
}
