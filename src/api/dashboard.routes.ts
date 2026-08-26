/* eslint-disable @typescript-eslint/no-explicit-any */
import { Router } from 'express';
import { dashboardService } from '../container';
import { DashboardController } from '../controllers/dashboard.controller';
import { validate } from '../middlewares/validation.middleware';
import { chartQuerySchema } from '../dtos/dashboard.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const dashboardController = new DashboardController(dashboardService);

// Dashboard routes are restricted to Admins
router.use(authenticate, requirePermission('view:dashboard'));

router.get('/stats', catchAsync(dashboardController.getStats));
router.get('/chart', validate(chartQuerySchema), catchAsync(dashboardController.getChartData));

export default router;
