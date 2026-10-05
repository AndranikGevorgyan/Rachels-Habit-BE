import { Router } from 'express';
import { QuickbooksController } from '../controllers/quickbooks.controller';
import { catchAsync } from '../middlewares/async.middleware';

import { quickbooksService } from '../container';

const router = Router();
const quickbooksController = new QuickbooksController(quickbooksService);

import { authenticate, requirePermission } from '../middlewares/auth.middleware';

router.get(
  '/auth',
  authenticate,
  requirePermission('manage:payments'),
  catchAsync(quickbooksController.auth),
);
router.get('/callback', catchAsync(quickbooksController.callback));

export default router;
