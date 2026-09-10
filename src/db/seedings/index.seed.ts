import { logger } from '../../shared/logger';
import { db } from '../connection';
import { roles, users, categories, products, productCategories } from '../../entities';
import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';

const defaultRoles = [
  {
    name: 'admin',
    description: 'System administrator',
    permissions: [
      'manage:users',
      'add:users',
      'manage:orders',
      'manage:products',
      'manage:inventory',
      'manage:roles',
    ],
  },
  {
    name: 'warehouse',
    description: 'Warehouse staff',
    permissions: ['manage:orders', 'manage:inventory'],
  },
  { name: 'driver', description: 'Delivery driver', permissions: ['update:order_status'] },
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

export async function seed() {
  logger.info('Starting seed...');

  // 1. Roles
  logger.info('Seeding roles...');
  for (const roleData of defaultRoles) {
    const [existing] = await db.select().from(roles).where(eq(roles.name, roleData.name)).limit(1);
    if (!existing) {
      await db.insert(roles).values(roleData);
    } else {
      await db
        .update(roles)
        .set({ permissions: roleData.permissions })
        .where(eq(roles.id, existing.id));
    }
  }

  const allRoles = await db.select().from(roles);
  const getRole = (name: string) => allRoles.find((r) => r.name === name)!;

  // 2. Users
  logger.info('Seeding users...');
  const password = await bcrypt.hash('password123', 10);

  const dummyUsers = [
    {
      email: 'admin@example.com',
      name: 'Admin User',
      firstName: 'Admin',
      lastName: 'User',
      roleId: getRole('admin').id,
      password,
      status: 'regular' as const,
    },
    {
      email: 'warehouse@example.com',
      name: 'Warehouse User',
      firstName: 'Warehouse',
      lastName: 'User',
      roleId: getRole('warehouse').id,
      password,
      status: 'regular' as const,
    },
    {
      email: 'driver@example.com',
      name: 'Driver User',
      firstName: 'Driver',
      lastName: 'User',
      roleId: getRole('driver').id,
      password,
      status: 'regular' as const,
    },
    {
      email: 'distributor@example.com',
      name: 'Distributor User',
      firstName: 'Distributor',
      lastName: 'User',
      roleId: getRole('distributor').id,
      password,
      status: 'regular' as const,
    },
    {
      email: 'customer@example.com',
      name: 'Customer User',
      firstName: 'Customer',
      lastName: 'User',
      phoneNumber: '+1234567890',
      address: '123 Test St',
      city: 'Test City',
      state: 'TS',
      zipCode: '12345',
      roleId: getRole('customer').id,
      password,
      status: 'regular' as const,
    },
  ];

  for (const u of dummyUsers) {
    const [existing] = await db.select().from(users).where(eq(users.email, u.email)).limit(1);
    if (!existing) {
      await db.insert(users).values(u);
    }
  }

  // 3. Categories
  logger.info('Seeding categories...');
  const defaultCategories = ['Protein', 'Produce', 'Dairy', 'Snacks'];
  for (const c of defaultCategories) {
    const [existing] = await db.select().from(categories).where(eq(categories.name, c)).limit(1);
    if (!existing) {
      await db.insert(categories).values({ name: c });
    }
  }

  const allCategories = await db.select().from(categories);

  // 4. Products
  logger.info('Seeding products...');
  const dummyProducts = [
    {
      name: 'Premium Steak',
      type: 'meat',
      costPerUnit: 2999,
      sellingPrice: 3499,
      buyingPrice: 1500,
      stock: 50,
      inStock: true,
      category: 'Protein',
      imageUrl: 'https://images.unsplash.com/photo-1600891964092-4316c288032e',
    },
    {
      name: 'Organic Apples',
      type: 'produce',
      costPerUnit: 499,
      sellingPrice: 599,
      buyingPrice: 200,
      stock: 100,
      inStock: true,
      category: 'Produce',
      imageUrl: 'https://images.unsplash.com/photo-1560806887-1e4cd0b6fac6',
    },
    {
      name: 'Whole Milk',
      type: 'dairy',
      costPerUnit: 349,
      sellingPrice: 449,
      buyingPrice: 150,
      stock: 20,
      inStock: true,
      category: 'Dairy',
      imageUrl: 'https://images.unsplash.com/photo-1550583724-b2692b85b150',
    },
  ];

  for (const p of dummyProducts) {
    const [existing] = await db.select().from(products).where(eq(products.name, p.name)).limit(1);
    let productId = existing?.id;
    if (!existing) {
      const [inserted] = await db
        .insert(products)
        .values({
          name: p.name,
          type: p.type,
          costPerUnit: p.costPerUnit,
          sellingPrice: p.sellingPrice,
          buyingPrice: p.buyingPrice,
          stock: p.stock,
          inStock: p.inStock,
        })
        .returning();
      productId = inserted.id;

      const cat = allCategories.find((c) => c.name === p.category);
      if (cat) {
        await db.insert(productCategories).values({ productId, categoryId: cat.id });
      }
    }
  }

  logger.info('Seeding complete!');
}

seed()
  .catch((e) => {
    console.error('Seed Error:', e);
  })
  .finally(() => process.exit(0));
