import { Router } from 'express';
import { QuickbooksController } from '../controllers/quickbooks.controller';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();
const quickbooksController = new QuickbooksController();

router.get('/auth', catchAsync(quickbooksController.auth as any));
router.get('/callback', catchAsync(quickbooksController.callback as any));

export default router;
