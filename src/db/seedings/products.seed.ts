/* eslint-disable @typescript-eslint/no-explicit-any */
import { db } from '../connection';
import { products, categories, productCategories } from '../../entities';
import { eq } from 'drizzle-orm';
import { logger } from '../../shared/logger';

export async function seedInitialProducts(): Promise<void> {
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
        costPerUnit: 1599,
        sellingPrice: 1999,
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
        costPerUnit: 2499,
        sellingPrice: 2999,
        inventoryType: 'weight' as const,
        stock: 35.0,
      },
      categories: ['Protein', 'Meat', 'Local'],
    },
    {
      product: {
        name: 'Organic Chicken Breast',
        type: 'meat',
        description: 'Free-range, organic chicken breasts without antibiotics.',
        costPerUnit: 1299,
        sellingPrice: 1699,
        inventoryType: 'weight' as const,
        stock: 100.0,
      },
      categories: ['Protein', 'Meat', 'Organic', 'Local'],
    },
    // Vegetables
    {
      product: {
        name: 'Organic Spinach Bundle',
        type: 'produce',
        description: 'Fresh, organic spinach bundle perfect for salads and smoothies.',
        costPerUnit: 399,
        sellingPrice: 499,
        inventoryType: 'count' as const,
        stock: 120.0,
      },
      categories: ['Vegetables', 'Organic', 'Fresh', 'Vegan'],
    },
    {
      product: {
        name: 'Local Carrots',
        type: 'produce',
        description: 'Crunchy local carrots bunched with tops.',
        costPerUnit: 249,
        sellingPrice: 349,
        inventoryType: 'count' as const,
        stock: 150.0,
      },
      categories: ['Vegetables', 'Local', 'Fresh', 'Vegan'],
    },
    // Dairy
    {
      product: {
        name: 'Whole Milk - 1 Gallon',
        type: 'dairy',
        description: 'Locally sourced whole milk, pasteurized and homogenized.',
        costPerUnit: 450,
        sellingPrice: 599,
        inventoryType: 'count' as const,
        stock: 80.0,
      },
      categories: ['Dairy', 'Local', 'Bone-health'],
    },
    {
      product: {
        name: 'Greek Yogurt - Plain',
        type: 'dairy',
        description: 'Thick and creamy unsweetened Greek yogurt (32oz).',
        costPerUnit: 599,
        sellingPrice: 799,
        inventoryType: 'count' as const,
        stock: 60.0,
      },
      categories: ['Dairy', 'Gut-health', 'Protein'],
    },
    // Grains
    {
      product: {
        name: 'Organic Quinoa',
        type: 'grocery',
        description: 'Nutrient-dense organic white quinoa (16oz).',
        costPerUnit: 650,
        sellingPrice: 899,
        inventoryType: 'count' as const,
        stock: 200.0,
      },
      categories: ['Grains', 'Organic', 'Vegan', 'Gluten-free'],
    },
    {
      product: {
        name: 'Sourdough Loaf',
        type: 'bakery',
        description: 'Freshly baked artisanal sourdough bread.',
        costPerUnit: 500,
        sellingPrice: 699,
        inventoryType: 'count' as const,
        stock: 45.0,
      },
      categories: ['Grains', 'Fresh', 'Local', 'Vegan'],
    },
    // Supplements
    {
      product: {
        name: 'Vitamin D3 5000 IU',
        type: 'supplement',
        description: 'High-potency Vitamin D3 for immune and bone support (120 softgels).',
        costPerUnit: 1200,
        sellingPrice: 1899,
        inventoryType: 'count' as const,
        stock: 300.0,
      },
      categories: ['Vitamins', 'Supplements', 'Immunity', 'Bone-health'],
    },
    {
      product: {
        name: 'Probiotic Complex',
        type: 'supplement',
        description: 'Broad-spectrum probiotic blend with 50 billion CFU.',
        costPerUnit: 2200,
        sellingPrice: 3499,
        inventoryType: 'count' as const,
        stock: 150.0,
      },
      categories: ['Supplements', 'Gut-health', 'Immunity', 'Vegan'],
    },
  ];

  const allCategories = await db.select().from(categories);
  for (const { product, categories: catNames } of sampleProducts) {
    const [inserted] = await db
      .insert(products)
      .values({
        ...product,
        inStock: true,
      } as any)
      .returning();

    for (const name of catNames) {
      const cat = allCategories.find((c) => c.name === name);
      if (cat) {
        await db.insert(productCategories).values({
          productId: inserted.id,
          categoryId: cat.id,
        });
      }
    }
  }

  logger.info('Initial seed completed successfully!');
}
