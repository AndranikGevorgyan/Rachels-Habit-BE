import { db, pool } from '../db/connection';
import { categories } from '../entities';
import { PRODUCT_CATEGORIES } from '../shared/constants';

async function seedCategories() {
  console.log('Seeding categories...');
  try {
    for (const catName of PRODUCT_CATEGORIES) {
      // Check if it exists
      const existing = await db.query.categories.findFirst({
        where: (categories, { eq }) => eq(categories.name, catName),
      });

      if (!existing) {
        await db.insert(categories).values({
          name: catName,
        });
        console.log(`Inserted category: ${catName}`);
      } else {
        console.log(`Category already exists: ${catName}`);
      }
    }
    console.log('Finished seeding categories.');
  } catch (err) {
    console.error('Error seeding categories:', err);
  } finally {
    await pool.end();
  }
}

seedCategories();
