import { logger } from '../../shared/logger';
import { db } from '../connection';
import {
  roles,
  users,
  categories,
  products,
  productCategories,
  distributors,
  sources,
  items,
} from '../../entities';
import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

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
      'manage:receiving',
      'manage:coolers',
      'view:all_coolers',
      'manage:uploads',
      'manage:notifications',
      'view:dashboard',
      'manage:categories',
      'update:order_status',
      'view:assigned_orders',
      'update:assigned_orders',
      'view:own_orders',
      'create:orders',
    ],
  },
  {
    name: 'warehouse',
    description: 'Warehouse staff',
    permissions: [
      'manage:orders',
      'manage:inventory',
      'manage:receiving',
      'manage:coolers',
      'view:all_coolers',
    ],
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

  logger.info('Seeding distributors, sources, items, and products...');

  // Create Distributor (idempotent)
  let [distributor] = await db
    .select()
    .from(distributors)
    .where(eq(distributors.distributorCode, 'DIS-10001'))
    .limit(1);

  if (!distributor) {
    [distributor] = await db
      .insert(distributors)
      .values({
        distributorCode: 'DIS-10001',
        name: 'Sysco',
        contacts: [
          {
            firstName: 'John',
            lastName: 'Sysco',
            email: 'john@sysco.example.com',
            phone: '555-0100',
          },
        ],
      })
      .returning();
  }

  // Create Source (idempotent)
  let [source] = await db
    .select()
    .from(sources)
    .where(eq(sources.sourceCode, 'SRC-10001'))
    .limit(1);

  if (!source) {
    [source] = await db
      .insert(sources)
      .values({
        distributorId: distributor.id,
        sourceCode: 'SRC-10001',
        name: 'Local Farms Co',
        description: 'Farmer Bob',
      })
      .returning();
  }

  // Create Items (Wholesale) - idempotent
  const dummyItems = [
    {
      itemCode: 'IT-001',
      name: 'Premium Steak (Wholesale)',
      categoryId: allCategories.find((c) => c.name === 'Protein')!.id,
      distributorId: distributor.id,
      sourceId: source.id,
      buyingPrice: 1500, // 15.00
      costPerUnit: 1500,
    },
    {
      itemCode: 'IT-002',
      name: 'Organic Apples (Wholesale)',
      categoryId: allCategories.find((c) => c.name === 'Produce')!.id,
      distributorId: distributor.id,
      sourceId: source.id,
      buyingPrice: 200, // 2.00
      costPerUnit: 200,
    },
    {
      itemCode: 'IT-003',
      name: 'Whole Milk (Wholesale)',
      categoryId: allCategories.find((c) => c.name === 'Dairy')!.id,
      distributorId: distributor.id,
      sourceId: source.id,
      buyingPrice: 150, // 1.50
      costPerUnit: 150,
    },
  ];

  for (const it of dummyItems) {
    const [existingItem] = await db
      .select()
      .from(items)
      .where(eq(items.itemCode, it.itemCode))
      .limit(1);

    if (existingItem) {
      continue; // Skip already-seeded items
    }

    const [insertedItem] = await db.insert(items).values(it).returning();

    // Create Retail Product mapping to this item
    const productId = `PR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const [insertedProduct] = await db
      .insert(products)
      .values({
        productId,
        itemId: insertedItem.id,
        merchandisingName: it.name.replace(' (Wholesale)', ''),
        sellingPrice: it.costPerUnit * 2, // 100% markup
        isLive: true,
      })
      .returning();

    // Link product to category
    await db.insert(productCategories).values({
      productId: insertedProduct.id,
      categoryId: it.categoryId,
    });
  }

  logger.info('Seeding complete!');
}

seed()
  .catch((e) => {
    logger.error('Seed Error:', e);
  })
  .finally(() => process.exit(0));
