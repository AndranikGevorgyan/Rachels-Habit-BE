import { Router } from 'express';
import multer from 'multer';
import { UploadController } from '../controllers/upload.controller';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

import { uploadService } from '../container';

const router = Router();
const uploadController = new UploadController(uploadService);

// Use memory storage so we can upload buffer directly to Firebase
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB limit
  },
  fileFilter: (_req, file, cb) => {
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      cb(new Error('Invalid file type. Only JPEG, PNG, and WebP are allowed.') as any, false);
    }
  },
});

router.post(
  '/',
  authenticate,
  requirePermission('manage:uploads'),
  upload.single('image'),
  catchAsync(uploadController.uploadImage),
);

export default router;
