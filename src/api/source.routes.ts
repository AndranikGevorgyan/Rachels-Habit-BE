import { Router } from 'express';
import { sourceService } from '../container';
import { SourceController } from '../controllers/source.controller';
import { validate } from '../middlewares/validation.middleware';
import { getSourcesQuerySchema, createSourceSchema, updateSourceSchema } from '../dtos/source.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const sourceController = new SourceController(sourceService);

router.get(
  '/',
  authenticate,
  requirePermission('manage:inventory'),
  validate(getSourcesQuerySchema),
  catchAsync(sourceController.getSources),
);

router.get(
  '/:id',
  authenticate,
  requirePermission('manage:inventory'),
  catchAsync(sourceController.getSourceById),
);

router.post(
  '/',
  authenticate,
  requirePermission('manage:inventory'),
  validate(createSourceSchema),
  catchAsync(sourceController.createSource),
);

router.patch(
  '/:id',
  authenticate,
  requirePermission('manage:inventory'),
  validate(updateSourceSchema),
  catchAsync(sourceController.updateSource),
);

router.delete(
  '/:id',
  authenticate,
  requirePermission('manage:inventory'),
  catchAsync(sourceController.deleteSource),
);

export default router;
