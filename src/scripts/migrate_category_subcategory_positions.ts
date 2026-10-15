import { pool } from '../db/connection';
import { logger } from '../shared/logger';

async function migrate() {
  logger.info('Starting migration for category and subcategory positions...');
  try {
    // 1. Add position column to categories
    await pool.query(`
      ALTER TABLE categories 
      ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;
    `);
    logger.info('Added position column to categories.');

    // 2. Add position column to subcategories
    await pool.query(`
      ALTER TABLE subcategories 
      ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;
    `);
    logger.info('Added position column to subcategories.');

    // 3. Backfill categories with historical fixed order
    await pool.query(`
      UPDATE categories
      SET position = CASE name
        WHEN 'Protein' THEN 1
        WHEN 'Vegetables' THEN 2
        WHEN 'Fruits' THEN 3
        WHEN 'Grain' THEN 4
        WHEN 'Pantry' THEN 5
        ELSE 6
      END;
    `);

    // Ensure strictly unique sequential ordering
    await pool.query(`
      WITH ranked_cats AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY position ASC, created_at ASC) as new_pos
        FROM categories
      )
      UPDATE categories c
      SET position = rc.new_pos
      FROM ranked_cats rc
      WHERE c.id = rc.id;
    `);
    logger.info('Backfilled and indexed category positions.');

    // 4. Backfill subcategories with sequential position per category
    await pool.query(`
      WITH ranked_subcats AS (
        SELECT id, ROW_NUMBER() OVER (PARTITION BY category_id ORDER BY created_at ASC) as new_pos
        FROM subcategories
      )
      UPDATE subcategories s
      SET position = rs.new_pos
      FROM ranked_subcats rs
      WHERE s.id = rs.id;
    `);
    logger.info('Backfilled subcategory positions per category.');

    const cats = await pool.query(
      'SELECT id, name, position FROM categories ORDER BY position ASC',
    );
    logger.info(`Categories now: ${JSON.stringify(cats.rows)}`);

    const subcats = await pool.query(
      'SELECT id, name, category_id, position FROM subcategories ORDER BY category_id, position ASC',
    );
    logger.info(`Subcategories count: ${subcats.rows.length}`);

    logger.info('Migration completed successfully.');
  } catch (error) {
    logger.error(`Migration failed: ${(error as Error).message}`);
    throw error;
  } finally {
    await pool.end();
  }
}

migrate();
