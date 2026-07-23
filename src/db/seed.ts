import { db } from './connection';
import {
  roles,
  users,
  categories,
  products,
  productCategories,
  orders,
  orderItems,
  orderUsers
} from '../entities';
import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';

const defaultRoles = [
  { name: 'admin', description: 'System administrator', permissions: ['manage:users', 'manage:orders', 'manage:products', 'manage:inventory', 'manage:roles'] },
  { name: 'warehouse', description: 'Warehouse staff', permissions: ['manage:orders', 'manage:inventory'] },
  { name: 'driver', description: 'Delivery driver', permissions: ['update:order_status'] },
  { name: 'distributor', description: 'Distributor user', permissions: ['view:assigned_orders', 'update:assigned_orders'] },
  { name: 'customer', description: 'End customer', permissions: ['view:own_orders', 'create:orders'] },
];

export async function seed() {
  console.log('Starting seed...');

  // 1. Roles
  console.log('Seeding roles...');
  for (const roleData of defaultRoles) {
    const [existing] = await db.select().from(roles).where(eq(roles.name, roleData.name)).limit(1);
    if (!existing) {
      await db.insert(roles).values(roleData);
    } else {
      await db.update(roles).set({ permissions: roleData.permissions }).where(eq(roles.id, existing.id));
    }
  }

  const allRoles = await db.select().from(roles);
  const getRole = (name: string) => allRoles.find(r => r.name === name)!;

  // 2. Users
  console.log('Seeding users...');
  const password = await bcrypt.hash('password123', 10);
  
  const dummyUsers = [
    { email: 'admin@example.com', name: 'Admin User', roleId: getRole('admin').id, password, status: 'regular' as const },
    { email: 'warehouse@example.com', name: 'Warehouse User', roleId: getRole('warehouse').id, password, status: 'regular' as const },
    { email: 'driver@example.com', name: 'Driver User', roleId: getRole('driver').id, password, status: 'regular' as const },
    { email: 'distributor@example.com', name: 'Distributor User', roleId: getRole('distributor').id, password, status: 'regular' as const },
    { email: 'customer@example.com', name: 'Customer User', roleId: getRole('customer').id, password, status: 'regular' as const },
  ];

  for (const u of dummyUsers) {
    const [existing] = await db.select().from(users).where(eq(users.email, u.email)).limit(1);
    if (!existing) {
      await db.insert(users).values(u);
    }
  }

  const allUsers = await db.select().from(users);
  const getUser = (email: string) => allUsers.find(u => u.email === email)!;

  // 3. Categories
  console.log('Seeding categories...');
  const defaultCategories = ['Protein', 'Produce', 'Dairy', 'Snacks'];
  for (const c of defaultCategories) {
    const [existing] = await db.select().from(categories).where(eq(categories.name, c)).limit(1);
    if (!existing) {
      await db.insert(categories).values({ name: c });
    }
  }

  const allCategories = await db.select().from(categories);

  // 4. Products
  console.log('Seeding products...');
  const dummyProducts = [
    { name: 'Premium Steak', type: 'meat', price: 2999, cost: 1500, stock: 50, inStock: true, category: 'Protein' },
    { name: 'Organic Apples', type: 'produce', price: 499, cost: 200, stock: 100, inStock: true, category: 'Produce' },
    { name: 'Whole Milk', type: 'dairy', price: 349, cost: 150, stock: 20, inStock: true, category: 'Dairy' },
  ];

  for (const p of dummyProducts) {
    const [existing] = await db.select().from(products).where(eq(products.name, p.name)).limit(1);
    let productId = existing?.id;
    if (!existing) {
      const [inserted] = await db.insert(products).values({
        name: p.name,
        type: p.type,
        price: p.price,
        cost: p.cost,
        stock: p.stock,
        inStock: p.inStock,
      }).returning();
      productId = inserted.id;

      const cat = allCategories.find(c => c.name === p.category);
      if (cat) {
        await db.insert(productCategories).values({ productId, categoryId: cat.id });
      }
    }
  }

  console.log('Seeding complete!');
}

seed()
  .catch(console.error)
  .finally(() => process.exit(0));
