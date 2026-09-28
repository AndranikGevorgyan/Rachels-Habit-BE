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
router.use(requirePermission('manage:roles'));

router.get('/', validate(getRolesQuerySchema), catchAsync(roleController.getRoles));
router.get('/:id', catchAsync(roleController.getRoleById));
router.post('/', validate(createRoleSchema), catchAsync(roleController.createRole));
router.put('/:id', validate(updateRoleSchema), catchAsync(roleController.updateRole));
router.delete('/:id', catchAsync(roleController.deleteRole));

export default router;
