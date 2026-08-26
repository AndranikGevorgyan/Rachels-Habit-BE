/* eslint-disable @typescript-eslint/no-explicit-any */
import { db } from '../db/connection';
import {
  products,
  categories,
  productCategories,
  Product,
  NewProduct,
  ProductWithCategories,
  orders,
  orderItems,
  users,
  orderUsers,
  roles,
} from '../entities';
import { eq, and, ilike, sql, asc, desc } from 'drizzle-orm';
import { logger } from '../shared/logger';

export interface IProductRepository {
  findAll(filters: {
    category?: string;
    type?: string;
    search?: string;
    isLive?: boolean;
  }): Promise<ProductWithCategories[]>;
  create(product: NewProduct, categoryNames?: string[]): Promise<Product>;
  seedInitialProducts(): Promise<void>;
  findSuppliersByProduct(productId: string): Promise<any[]>;
  findAllSuppliersHistory(): Promise<any[]>;
  updateStock(productId: string, stock: number): Promise<Product | null>;
  bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void>;
}

export class ProductRepository implements IProductRepository {
  async findAll(filters: {
    category?: string;
    type?: string;
    search?: string;
    isLive?: boolean;
  }): Promise<ProductWithCategories[]> {
    const query = db
      .select({
        id: products.id,
        name: products.name,
        type: products.type,
        description: products.description,
        distributorPrice: products.distributorPrice,
        customerPrice: products.customerPrice,
        cost: products.cost,
        imageUrl: products.imageUrl,
        inventoryType: products.inventoryType,
        stock: products.stock,
        inStock: products.inStock,
        distributorId: products.distributorId,
        sourceId: products.sourceId,
        subCategory: products.subCategory,
        merchandisingName: products.merchandisingName,
        images: products.images,
        buyingUnit: products.buyingUnit,
        buyingPrice: products.buyingPrice,
        contents: products.contents,
        singleItemUnit: products.singleItemUnit,
        costPerUnit: products.costPerUnit,
        marginSugPrice: products.marginSugPrice,
        sellingPrice: products.sellingPrice,
        finalMargin: products.finalMargin,
        isLive: products.isLive,
        position: products.position,
        createdAt: products.createdAt,
        updatedAt: products.updatedAt,
        categories: sql<
          string[]
        >`coalesce(array_agg(${categories.name}) filter (where ${categories.name} is not null), ARRAY[]::varchar[])`,
      })
      .from(products)
      .leftJoin(productCategories, eq(products.id, productCategories.productId))
      .leftJoin(categories, eq(categories.id, productCategories.categoryId))
      .groupBy(products.id);

    const conditions = [];

    if (filters.category) {
      const matchingProductIdsSubquery = db
        .select({ id: productCategories.productId })
        .from(productCategories)
        .innerJoin(categories, eq(categories.id, productCategories.categoryId))
        .where(eq(categories.name, filters.category));

      conditions.push(sql`${products.id} in ${matchingProductIdsSubquery}`);
    }

    if (filters.type) {
      conditions.push(eq(products.type, filters.type));
    }

    if (filters.search) {
      conditions.push(ilike(products.name, `%${filters.search}%`));
    }

    if (filters.isLive !== undefined) {
      conditions.push(eq(products.isLive, filters.isLive));
    }

    if (conditions.length > 0) {
      query.where(and(...conditions));
    }

    return query.orderBy(asc(products.position), desc(products.createdAt));
  }

  async create(product: NewProduct, categoryNames?: string[]): Promise<Product> {
    return db.transaction(async (tx) => {
      const [insertedProduct] = await tx.insert(products).values(product).returning();

      if (categoryNames && categoryNames.length > 0) {
        for (const name of categoryNames) {
          let [cat] = await tx.select().from(categories).where(eq(categories.name, name)).limit(1);
          if (!cat) {
            [cat] = await tx.insert(categories).values({ name }).returning();
          }

          await tx.insert(productCategories).values({
            productId: insertedProduct.id,
            categoryId: cat.id,
          });
        }
      }

      return insertedProduct;
    });
  }

  async seedInitialProducts(): Promise<void> {
    const existing = await db.select().from(products).limit(1);
    if (existing.length > 0) {
      logger.info('Products already exist, skipping initial seed.');
      return;
    }

    logger.info('Database empty, seeding categories, products, and relations...');

    const categoryNames = [
      'Protein',
      'Vegetables',
      'Fruits',
      'Dairy',
      'Grains',
      'Vitamins',
      'Seafood',
      'Organic',
      'Local',
      'Fresh',
      'Supplements',
      'Immunity',
      'Bone-health',
      'Gut-health',
      'Vegan',
      'Gluten-free',
      'Meat',
    ];

    for (const name of categoryNames) {
      const [existingCat] = await db
        .select()
        .from(categories)
        .where(eq(categories.name, name))
        .limit(1);
      if (!existingCat) {
        await db.insert(categories).values({ name });
      }
    }

    const sampleProducts = [
      // Proteins
      {
        product: {
          name: 'Atlantic Salmon Fillet',
          type: 'fish',
          description: 'Wild-caught Atlantic salmon, rich in omega-3 fatty acids.',
          distributorPrice: 1599,
          customerPrice: 1999,
          inventoryType: 'weight' as const,
          stock: 50.0,
        },
        categories: ['Protein', 'Seafood', 'Organic', 'Fresh'],
      },
      {
        product: {
          name: 'Grass-fed Beef Ribeye',
          type: 'meat',
          description: 'Premium grass-fed ribeye steak sourced from local farms.',
          distributorPrice: 2499,
          customerPrice: 2999,
          inventoryType: 'weight' as const,
          stock: 35.0,
        },
        categories: ['Protein', 'Meat', 'Local'],
      },
      {
        product: {
          name: 'Organic Chicken Breast',
          type: 'poultry',
          description: 'Free-range, organic boneless chicken breast.',
          distributorPrice: 999,
          customerPrice: 1299,
          inventoryType: 'weight' as const,
          stock: 60.0,
        },
        categories: ['Protein', 'Meat', 'Organic', 'Local'],
      },
      {
        product: {
          name: 'Red Lentils',
          type: 'legumes',
          description: 'Dry red lentils, an excellent plant-based protein source.',
          distributorPrice: 399,
          customerPrice: 499,
          inventoryType: 'weight' as const,
          stock: 100.0,
        },
        categories: ['Protein', 'Vegan', 'Gluten-free'],
      },
      // Vegetables
      {
        product: {
          name: 'Organic Carrots',
          type: 'root',
          description: 'Crisp organic orange carrots from local soil.',
          distributorPrice: 299,
          customerPrice: 399,
          inventoryType: 'weight' as const,
          stock: 120.0,
        },
        categories: ['Vegetables', 'Organic', 'Local'],
      },
      {
        product: {
          name: 'Fresh Spinach',
          type: 'leafy',
          description: 'Rich green spinach leaves, pre-washed and ready to cook.',
          distributorPrice: 349,
          customerPrice: 449,
          inventoryType: 'weight' as const,
          stock: 45.0,
        },
        categories: ['Vegetables', 'Organic', 'Fresh'],
      },
      // Fruits
      {
        product: {
          name: 'Organic Blueberries',
          type: 'berries',
          description: 'Sweet, seasonal organic blueberries.',
          distributorPrice: 499,
          customerPrice: 599,
          inventoryType: 'weight' as const,
          stock: 80.0,
        },
        categories: ['Fruits', 'Organic', 'Fresh'],
      },
      {
        product: {
          name: 'Local Peaches',
          type: 'stone-fruit',
          description: 'Juicy, tree-ripened yellow peaches.',
          distributorPrice: 599,
          customerPrice: 799,
          inventoryType: 'weight' as const,
          stock: 75.0,
        },
        categories: ['Fruits', 'Local', 'Fresh'],
      },
      {
        product: {
          name: 'Organic Mangoes',
          type: 'tropical',
          description: 'Sweet tropical Kent mangoes.',
          distributorPrice: 699,
          customerPrice: 899,
          inventoryType: 'weight' as const,
          stock: 90.0,
        },
        categories: ['Fruits', 'Organic'],
      },
      // Dairy
      {
        product: {
          name: 'Greek Yogurt Plain',
          type: 'yogurt',
          description: 'Creamy, thick, plain unsweetened Greek yogurt.',
          distributorPrice: 449,
          customerPrice: 549,
          inventoryType: 'count' as const,
          stock: 150.0,
        },
        categories: ['Dairy', 'Organic'],
      },
      {
        product: {
          name: 'Whole Pasture Milk',
          type: 'milk',
          description: 'Organic, non-homogenized whole milk.',
          distributorPrice: 549,
          customerPrice: 649,
          inventoryType: 'count' as const,
          stock: 120.0,
        },
        categories: ['Dairy', 'Organic', 'Local'],
      },
      // Vitamins
      {
        product: {
          name: 'Daily Multivitamins',
          type: 'multivitamins',
          description: 'Full spectrum daily vitamin and mineral supplement for gut health.',
          distributorPrice: 1999,
          customerPrice: 2499,
          inventoryType: 'count' as const,
          stock: 50.0,
        },
        categories: ['Vitamins', 'Supplements', 'Gut-health'],
      },
      {
        product: {
          name: 'Vitamin C 1000mg',
          type: 'vitamin-c',
          description: 'Immune support vitamin C tablets.',
          distributorPrice: 1299,
          customerPrice: 1599,
          inventoryType: 'count' as const,
          stock: 80.0,
        },
        categories: ['Vitamins', 'Supplements', 'Immunity'],
      },
      {
        product: {
          name: 'Vitamin D3 5000 IU',
          type: 'vitamin-d',
          description: 'High potency vitamin D3 for bone and immune support.',
          distributorPrice: 1499,
          customerPrice: 1899,
          inventoryType: 'count' as const,
          stock: 100.0,
        },
        categories: ['Vitamins', 'Supplements', 'Immunity', 'Bone-health'],
      },
    ];

    for (const item of sampleProducts) {
      await this.create(item.product, item.categories);
    }

    logger.info(
      `Successfully seeded ${sampleProducts.length} sample products with normalized categories.`,
    );
  }

  async findSuppliersByProduct(productId: string): Promise<any[]> {
    return db
      .select({
        distributorId: users.id,
        distributorName: users.name,
        distributorEmail: users.email,
        quantity: orderItems.quantity,
        price: orderItems.price,
        cost: orderItems.cost,
        orderId: orders.id,
        deliveredAt: orders.updatedAt,
      })
      .from(orders)
      .innerJoin(orderItems, eq(orders.id, orderItems.orderId))
      .innerJoin(orderUsers, eq(orders.id, orderUsers.orderId))
      .innerJoin(users, eq(orderUsers.userId, users.id))
      .innerJoin(roles, eq(orderUsers.roleId, roles.id))
      .where(
        and(
          eq(orders.type, 'distributor'),
          eq(orders.status, 'delivered'),
          eq(roles.name, 'distributor'),
          eq(orderItems.productId, productId),
        ),
      )
      .orderBy(sql`${orders.updatedAt} DESC`);
  }

  async findAllSuppliersHistory(): Promise<any[]> {
    return db
      .select({
        productId: products.id,
        productName: products.name,
        distributorId: users.id,
        distributorName: users.name,
        distributorEmail: users.email,
        quantity: orderItems.quantity,
        price: orderItems.price,
        cost: orderItems.cost,
        orderId: orders.id,
        deliveredAt: orders.updatedAt,
      })
      .from(orders)
      .innerJoin(orderItems, eq(orders.id, orderItems.orderId))
      .innerJoin(products, eq(orderItems.productId, products.id))
      .innerJoin(orderUsers, eq(orders.id, orderUsers.orderId))
      .innerJoin(users, eq(orderUsers.userId, users.id))
      .innerJoin(roles, eq(orderUsers.roleId, roles.id))
      .where(
        and(
          eq(orders.type, 'distributor'),
          eq(orders.status, 'delivered'),
          eq(roles.name, 'distributor'),
        ),
      )
      .orderBy(sql`${orders.updatedAt} DESC`);
  }

  async updateStock(productId: string, stock: number): Promise<Product | null> {
    const inStock = stock > 0;
    const [updated] = await db
      .update(products)
      .set({ stock, inStock, updatedAt: new Date() })
      .where(eq(products.id, productId))
      .returning();
    return updated || null;
  }

  async bulkUpdatePositions(updates: { id: string; position: number }[]): Promise<void> {
    await db.transaction(async (tx) => {
      for (const update of updates) {
        await tx
          .update(products)
          .set({ position: update.position, updatedAt: new Date() })
          .where(eq(products.id, update.id));
      }
    });
  }
}
