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
    fileSize: 5 * 1024 * 1024, // 5MB limit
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
