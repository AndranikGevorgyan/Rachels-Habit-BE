import { Router } from 'express';
import { roleService } from '../container';
import { RoleController } from '../controllers/role.controller';
import { validate } from '../middlewares/validation.middleware';
import { createRoleSchema, updateRoleSchema, getRolesQuerySchema } from '../dtos/role.dto';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();

const roleController = new RoleController(roleService);

router.use(authenticate);
router.get(
  '/',
  requirePermission('read:roles'),
  validate(getRolesQuerySchema),
  catchAsync(roleController.getRoles),
);
router.get('/:id', requirePermission('read:roles'), catchAsync(roleController.getRoleById));
router.post(
  '/',
  requirePermission('manage:roles'),
  validate(createRoleSchema),
  catchAsync(roleController.createRole),
);
router.put(
  '/:id',
  requirePermission('manage:roles'),
  validate(updateRoleSchema),
  catchAsync(roleController.updateRole),
);
router.delete('/:id', requirePermission('manage:roles'), catchAsync(roleController.deleteRole));

export default router;
