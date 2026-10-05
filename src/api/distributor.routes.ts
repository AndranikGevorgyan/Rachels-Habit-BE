import { Router } from 'express';
import { distributorService } from '../container';
import { DistributorController } from '../controllers/distributor.controller';
import { validate } from '../middlewares/validation.middleware';
import {
  getDistributorsQuerySchema,
  createDistributorSchema,
  updateDistributorSchema,
} from '../dtos/distributor.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const distributorController = new DistributorController(distributorService);

router.get(
  '/',
  authenticate,
  requirePermission('read:distributors'),
  validate(getDistributorsQuerySchema),
  catchAsync(distributorController.getDistributors),
);

router.get(
  '/:id',
  authenticate,
  requirePermission('read:distributors'),
  catchAsync(distributorController.getDistributorById),
);

router.post(
  '/',
  authenticate,
  requirePermission('manage:distributors'),
  validate(createDistributorSchema),
  catchAsync(distributorController.createDistributor),
);

router.patch(
  '/:id',
  authenticate,
  requirePermission('manage:distributors'),
  validate(updateDistributorSchema),
  catchAsync(distributorController.updateDistributor),
);

router.delete(
  '/:id',
  authenticate,
  requirePermission('manage:distributors'),
  catchAsync(distributorController.deleteDistributor),
);

export default router;
