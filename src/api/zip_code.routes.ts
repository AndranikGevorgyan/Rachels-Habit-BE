import { Router } from 'express';
import { zipCodeService } from '../container';
import { ZipCodeController } from '../controllers/zip_code.controller';
import { validate } from '../middlewares/validation.middleware';
import { authenticate, requireAnyPermission } from '../middlewares/auth.middleware';
import {
  createZipCodeSchema,
  listZipCodesQuerySchema,
  checkZipCodeBodySchema,
} from '../dtos/zip_code.dto';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();
const controller = new ZipCodeController(zipCodeService);

// Public endpoints for mobile app & onboarding
router.get('/', validate(listZipCodesQuerySchema), catchAsync(controller.listZipCodes));
router.get('/check/:zipCode', catchAsync(controller.checkZipCodeParam));
router.post('/check', validate(checkZipCodeBodySchema), catchAsync(controller.checkZipCodeBody));

// Admin endpoints to add and delete delivery zip codes
router.post(
  '/',
  authenticate,
  requireAnyPermission('manage:zip_codes', 'manage:orders', 'manage:users'),
  validate(createZipCodeSchema),
  catchAsync(controller.addZipCode),
);

router.delete(
  '/:id',
  authenticate,
  requireAnyPermission('manage:zip_codes', 'manage:orders', 'manage:users'),
  catchAsync(controller.deleteZipCode),
);

export default router;
