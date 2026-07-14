import { Router } from 'express';
import { RoleController } from '../controllers/role.controller';
import { RoleService } from '../services/role.service';
import { RoleRepository } from '../repositories/role.repository';
import { validate } from '../middlewares/validation.middleware';
import { createRoleSchema, updateRoleSchema } from '../dtos/role.dto';
import { authenticate, requirePermission } from '../middlewares/auth.middleware';

const router = Router();

const roleRepository = new RoleRepository();
const roleService = new RoleService(roleRepository);
const roleController = new RoleController(roleService);

router.use(authenticate);
router.use(requirePermission('manage:roles'));

router.get('/', roleController.getRoles);
router.get('/:id', roleController.getRoleById);
router.post('/', validate(createRoleSchema), roleController.createRole);
router.put('/:id', validate(updateRoleSchema), roleController.updateRole);
router.delete('/:id', roleController.deleteRole);

export default router;
