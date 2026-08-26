import { logger } from '../../shared/logger';
import { db } from '../connection';
import { roles } from '../../entities/role.entity';
import { eq } from 'drizzle-orm';

const defaultRoles = [
  {
    name: 'admin',
    description: 'System administrator',
    permissions: [
      'manage:users',
      'manage:orders',
      'manage:products',
      'manage:inventory',
      'manage:roles',
      'manage:coolers',
      'view:all_coolers',
      'view:dashboard',
      'manage:notifications',
      'manage:uploads',
    ],
  },
  {
    name: 'warehouse',
    description: 'Warehouse staff',
    permissions: ['manage:orders', 'manage:inventory', 'manage:uploads'],
  },
  {
    name: 'driver',
    description: 'Delivery driver',
    permissions: ['update:order_status', 'view:all_coolers'],
  },
  {
    name: 'distributor',
    description: 'Distributor user',
    permissions: ['view:assigned_orders', 'update:assigned_orders'],
  },
  {
    name: 'customer',
    description: 'End customer',
    permissions: ['view:own_orders', 'create:orders'],
  },
];

export async function seedRoles() {
  logger.info('Seeding default roles...');
  try {
    for (const roleData of defaultRoles) {
      const [existing] = await db
        .select()
        .from(roles)
        .where(eq(roles.name, roleData.name))
        .limit(1);

      if (!existing) {
        await db.insert(roles).values(roleData);
        logger.info(`Inserted role: ${roleData.name}`);
      } else {
        // Optionally update permissions if they've changed
        await db
          .update(roles)
          .set({ permissions: roleData.permissions })
          .where(eq(roles.id, existing.id));
        logger.info(`Updated permissions for role: ${roleData.name}`);
      }
    }
    logger.info('Roles seeding completed successfully.');
  } catch (err) {
    logger.error('Failed to seed roles:', err);
  }
}
