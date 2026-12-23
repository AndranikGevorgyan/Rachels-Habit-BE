import { logger } from '../../shared/logger';
import { db } from '../connection';
import { roles } from '../../entities/role.entity';
import { eq } from 'drizzle-orm';

import { VALID_PERMISSIONS } from '../../shared/constants';

const defaultRoles = [
  {
    name: 'admin',
    description: 'System administrator',
    permissions: [...VALID_PERMISSIONS],
  },
  {
    name: 'warehouse',
    description: 'Warehouse staff',
    permissions: [
      'read:orders',
      'update:orders',
      'update:distributor_orders',
      'update:order_status',
      'read:inventory',
      'manage:inventory',
      'read:receiving',
      'manage:receiving',
      'read:users',
      'read:coolers',
    ],
  },
  {
    name: 'driver',
    description: 'Delivery driver',
    permissions: ['read:orders', 'update:order_status'],
  },
  {
    name: 'distributor',
    description: 'Distributor user',
    permissions: ['read:distributors', 'read:orders', 'update:order_status'],
  },
  {
    name: 'customer',
    description: 'End customer',
    permissions: ['create:orders', 'read:products', 'read:categories'],
  },
  {
    name: 'packer',
    description: 'Packing staff',
    permissions: ['read:orders', 'update:order_status', 'read:coolers'],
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
