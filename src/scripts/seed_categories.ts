import { db, pool } from '../db/connection';
import { categories } from '../entities';
import { PRODUCT_CATEGORIES } from '../shared/constants';
import { logger } from '../shared/logger';

async function seedCategories() {
  logger.info('Seeding categories...');
  try {
    for (let i = 0; i < PRODUCT_CATEGORIES.length; i++) {
      const catName = PRODUCT_CATEGORIES[i];
      // Check if it exists
      const existing = await db.query.categories.findFirst({
        where: (categories, { eq }) => eq(categories.name, catName),
      });

      if (!existing) {
        await db.insert(categories).values({
          name: catName,
          position: i + 1,
        });
        logger.info(`Inserted category: ${catName} (position: ${i + 1})`);
      } else {
        logger.info(`Category already exists: ${catName}`);
      }
    }
    logger.info('Finished seeding categories.');
  } catch (err) {
    logger.error(`Error seeding categories: ${(err as Error).message}`);
  } finally {
    await pool.end();
  }
}

seedCategories();
