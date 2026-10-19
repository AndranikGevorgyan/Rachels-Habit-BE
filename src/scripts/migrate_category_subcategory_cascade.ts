import { pool } from '../db/connection';
import { logger } from '../shared/logger';

async function migrate() {
  logger.info('Starting migration for category and subcategory cascade / set null constraints...');
  try {
    // 1. Make items.category_id nullable
    await pool.query(`
      ALTER TABLE items 
      ALTER COLUMN category_id DROP NOT NULL;
    `);
    logger.info('items.category_id is now nullable.');

    // 2. Update items.category_id foreign key to ON DELETE SET NULL
    await pool.query(`
      ALTER TABLE items 
      DROP CONSTRAINT IF EXISTS items_category_id_categories_id_fk;

      ALTER TABLE items 
      ADD CONSTRAINT items_category_id_categories_id_fk 
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL;
    `);
    logger.info('items_category_id_categories_id_fk updated to ON DELETE SET NULL.');

    // 3. Update items.subcategory_id foreign key to ON DELETE SET NULL
    await pool.query(`
      ALTER TABLE items 
      DROP CONSTRAINT IF EXISTS items_subcategory_id_subcategories_id_fk;

      ALTER TABLE items 
      ADD CONSTRAINT items_subcategory_id_subcategories_id_fk 
      FOREIGN KEY (subcategory_id) REFERENCES subcategories(id) ON DELETE SET NULL;
    `);
    logger.info('items_subcategory_id_subcategories_id_fk updated to ON DELETE SET NULL.');

    // 4. Update subcategories.category_id foreign key to ON DELETE CASCADE
    await pool.query(`
      ALTER TABLE subcategories 
      DROP CONSTRAINT IF EXISTS subcategories_category_id_categories_id_fk;

      ALTER TABLE subcategories 
      ADD CONSTRAINT subcategories_category_id_categories_id_fk 
      FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE;
    `);
    logger.info('subcategories_category_id_categories_id_fk updated to ON DELETE CASCADE.');

    logger.info('Migration completed successfully!');
  } catch (error) {
    logger.error(`Migration failed: ${(error as Error).message}`);
    throw error;
  } finally {
    await pool.end();
  }
}

migrate();
