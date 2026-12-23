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
  coolers,
  inventory,
  orders,
  orderItems,
  orderUsers,
  zipCodes,
} from '../../entities';
import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { PRODUCT_CATEGORIES, VALID_PERMISSIONS } from '../../shared/constants';

const defaultRoles = [
  {
    name: 'admin',
    roleCode: 'RL-ADMIN',
    description: 'System administrator',
    permissions: [...VALID_PERMISSIONS],
  },
  {
    name: 'warehouse',
    roleCode: 'RL-WHSE',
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
    roleCode: 'RL-DRVR',
    description: 'Delivery driver',
    permissions: ['read:orders', 'update:order_status'],
  },
  {
    name: 'distributor',
    roleCode: 'RL-DIST',
    description: 'Distributor user',
    permissions: ['read:distributors', 'read:orders', 'update:order_status'],
  },
  {
    name: 'customer',
    roleCode: 'RL-CUST',
    description: 'End customer',
    permissions: [
      'create:orders',
      'read:orders',
      'update:orders',
      'update:order_status',
      'read:products',
      'read:categories',
    ],
  },
  {
    name: 'packer',
    roleCode: 'RL-PACK',
    description: 'Packing staff',
    permissions: ['read:orders', 'update:order_status', 'read:coolers'],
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
        .set({ permissions: roleData.permissions, roleCode: roleData.roleCode })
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
      userCode: null,
    },
    {
      email: 'warehouse@example.com',
      name: 'Warehouse User',
      firstName: 'Warehouse',
      lastName: 'User',
      roleId: getRole('warehouse').id,
      password,
      status: 'regular' as const,
      userCode: null,
    },
    {
      email: 'driver@example.com',
      name: 'Driver User',
      firstName: 'Driver',
      lastName: 'User',
      roleId: getRole('driver').id,
      password,
      status: 'regular' as const,
      userCode: null,
    },
    {
      email: 'distributor@example.com',
      name: 'Distributor User',
      firstName: 'Distributor',
      lastName: 'User',
      roleId: getRole('distributor').id,
      password,
      status: 'regular' as const,
      userCode: null,
    },
    {
      email: 'customer@example.com',
      name: 'Customer User',
      firstName: 'Customer',
      lastName: 'User',
      phoneNumber: '+1234567890',
      address: '123 Test St',
      aptUnit: 'Apt 4B',
      city: 'Test City',
      state: 'TS',
      zipCode: '12345',
      roleId: getRole('customer').id,
      password,
      status: 'regular' as const,
      userCode: 'CUS-REAL-001',
    },
  ];

  for (const u of dummyUsers) {
    const [existing] = await db.select().from(users).where(eq(users.email, u.email)).limit(1);
    if (!existing) {
      await db.insert(users).values(u);
    } else {
      await db.update(users).set(u).where(eq(users.id, existing.id));
    }
  }

  // 3. Categories
  logger.info('Seeding categories...');
  for (let i = 0; i < PRODUCT_CATEGORIES.length; i++) {
    const c = PRODUCT_CATEGORIES[i];
    const [existing] = await db.select().from(categories).where(eq(categories.name, c)).limit(1);
    if (!existing) {
      await db.insert(categories).values({ name: c, position: i + 1 });
    }
  }

  const allCategories = await db.select().from(categories);

  logger.info('Seeding coolers...');
  const customerUser = await db
    .select()
    .from(users)
    .where(eq(users.email, 'customer@example.com'))
    .limit(1);
  if (customerUser.length > 0) {
    const defaultCoolers = [
      {
        coolerCode: 'CLR-A01',
        status: 'READY_TO_PICK_UP' as const,
        customerId: customerUser[0].id,
      },
      { coolerCode: 'CLR-A02', status: 'IN_USE' as const, customerId: customerUser[0].id },
      { coolerCode: 'CLR-B01', status: 'IN_USE' as const, customerId: customerUser[0].id },
      {
        coolerCode: 'CLR-B02',
        status: 'READY_TO_PICK_UP' as const,
        customerId: customerUser[0].id,
      },
    ];

    for (const c of defaultCoolers) {
      const [existing] = await db
        .select()
        .from(coolers)
        .where(eq(coolers.coolerCode, c.coolerCode))
        .limit(1);
      if (!existing) {
        await db.insert(coolers).values(c);
      }
    }
  }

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
      merchandisingName: 'Premium Steak',
      merchandiseWeight: '16 oz',
      categoryId: allCategories.find((c) => c.name === 'Protein')!.id,
      distributorId: distributor.id,
      sourceId: source.id,
      buyingPrice: 1500, // 15.00
      costPerUnit: 1500,
      photos: [
        { url: 'https://images.unsplash.com/photo-1544025162-d76694265947', isPrimary: true },
        { url: 'https://images.unsplash.com/photo-1558030006-450675393462', isPrimary: false },
      ],
    },
    {
      itemCode: 'IT-002',
      name: 'Organic Apples (Wholesale)',
      merchandisingName: 'Organic Apples',
      merchandiseWeight: '2 lbs',
      categoryId: allCategories.find((c) => c.name === 'Vegetables')!.id,
      distributorId: distributor.id,
      sourceId: source.id,
      buyingPrice: 200, // 2.00
      costPerUnit: 200,
      photos: [
        { url: 'https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6', isPrimary: true },
      ],
    },
    {
      itemCode: 'IT-003',
      name: 'Whole Milk (Wholesale)',
      merchandisingName: 'Whole Milk',
      merchandiseWeight: '1 gal',
      categoryId: allCategories.find((c) => c.name === 'Pantry')!.id,
      distributorId: distributor.id,
      sourceId: source.id,
      buyingPrice: 150, // 1.50
      costPerUnit: 150,
      photos: [
        { url: 'https://images.unsplash.com/photo-1550583724-b2692b85b150', isPrimary: true },
      ],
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

    // Create Inventory for the item (will be linked to distributor order below)
  }

  // Create Distributor Order
  const [distributorOrder] = await db
    .insert(orders)
    .values({
      orderCode: `ORD-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      type: 'distributor',
      distributorId: distributor.id,
      status: 'delivered',
      totalPrice: 15000,
      deliveryCode: `DEL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      deliveryDate: new Date(new Date().setHours(0, 0, 0, 0)),
      receivedAt: new Date(),
      validatedAt: new Date(),
      quickbooksInvoiceId: `QB-PO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    })
    .returning();

  // Link Distributor Order to Admin and Distributor user
  const adminUser = dummyUsers.find((u) => u.email === 'admin@example.com');
  const distUser = dummyUsers.find((u) => u.email === 'distributor@example.com');

  if (adminUser) {
    const adminDbUser = await db
      .select()
      .from(users)
      .where(eq(users.email, adminUser.email))
      .limit(1)
      .then((r) => r[0]);
    if (adminDbUser) {
      await db
        .insert(orderUsers)
        .values({
          orderId: distributorOrder.id,
          userId: adminDbUser.id,
          roleId: adminDbUser.roleId,
        })
        .onConflictDoNothing();
    }
  }

  if (distUser) {
    const distDbUser = await db
      .select()
      .from(users)
      .where(eq(users.email, distUser.email))
      .limit(1)
      .then((r) => r[0]);
    if (distDbUser) {
      // Also update the distributor user's distributorId!
      await db
        .update(users)
        .set({ distributorId: distributor.id })
        .where(eq(users.id, distDbUser.id));
      await db
        .insert(orderUsers)
        .values({ orderId: distributorOrder.id, userId: distDbUser.id, roleId: distDbUser.roleId })
        .onConflictDoNothing();
    }
  }

  // Create Order Items and Inventory for each dummy item
  for (const it of dummyItems) {
    const item = await db
      .select()
      .from(items)
      .where(eq(items.itemCode, it.itemCode))
      .limit(1)
      .then((r) => r[0]);
    if (!item) continue;

    const product = await db
      .select()
      .from(products)
      .where(eq(products.itemId, item.id))
      .limit(1)
      .then((r) => r[0]);
    if (!product) continue;

    await db.insert(orderItems).values({
      orderId: distributorOrder.id,
      productId: product.id,
      quantity: 100,
      price: it.buyingPrice,
      cost: it.buyingPrice,
    });

    await db.insert(inventory).values({
      itemId: item.id,
      distributorOrderId: distributorOrder.id,
      quantity: 100,
      location: 'Main Warehouse',
      status: 'in_stock',
    });
  }

  // Seed allowed delivery zip codes
  const defaultZipCodes = [
    { zipCode: '22027', city: 'Dunn Loring', state: 'VA' },
    { zipCode: '22031', city: 'Fairfax', state: 'VA' },
    { zipCode: '22043', city: 'Falls Church', state: 'VA' },
    { zipCode: '22046', city: 'Falls Church', state: 'VA' },
    { zipCode: '22101', city: 'McLean', state: 'VA' },
    { zipCode: '22102', city: 'McLean', state: 'VA' },
    { zipCode: '22180', city: 'Vienna', state: 'VA' },
    { zipCode: '22182', city: 'Vienna', state: 'VA' },
    { zipCode: '22201', city: 'Arlington', state: 'VA' },
    { zipCode: '22202', city: 'Arlington', state: 'VA' },
    { zipCode: '22203', city: 'Arlington', state: 'VA' },
    { zipCode: '22205', city: 'Arlington', state: 'VA' },
    { zipCode: '22207', city: 'Arlington', state: 'VA' },
    { zipCode: '22209', city: 'Arlington', state: 'VA' },
    { zipCode: '22213', city: 'Arlington', state: 'VA' },
  ];

  for (const zip of defaultZipCodes) {
    await db.insert(zipCodes).values(zip).onConflictDoNothing();
  }

  logger.info('Seeding complete!');
}

seed()
  .catch((e) => {
    logger.error('Seed Error:', e);
  })
  .finally(() => process.exit(0));
