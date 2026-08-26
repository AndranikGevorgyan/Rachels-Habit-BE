import { Router } from 'express';
import { DashboardRepository } from '../repositories/dashboard.repository';
import { DashboardService } from '../services/dashboard.service';
import { DashboardController } from '../controllers/dashboard.controller';
import { validate } from '../middlewares/validation.middleware';
import { chartQuerySchema } from '../dtos/dashboard.dto';
import { catchAsync } from '../middlewares/async.middleware';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();
const dashboardRepository = new DashboardRepository();
const dashboardService = new DashboardService(dashboardRepository);
const dashboardController = new DashboardController(dashboardService);

// Dashboard routes are restricted to Admins
router.use(authenticate, requirePermission('view:dashboard'));

router.get('/stats', catchAsync(dashboardController.getStats as any));
router.get(
  '/chart',
  validate(chartQuerySchema),
  catchAsync(dashboardController.getChartData as any),
);

export default router;
