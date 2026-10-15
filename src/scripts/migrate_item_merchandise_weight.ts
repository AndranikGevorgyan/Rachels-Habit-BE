import { pool } from '../db/connection';
import { logger } from '../shared/logger';

async function migrate() {
  logger.info('Starting migration for items merchandise_weight column...');
  try {
    await pool.query(`
      ALTER TABLE items 
      ADD COLUMN IF NOT EXISTS merchandise_weight VARCHAR(100);
    `);
    logger.info('Added merchandise_weight column to items table.');
  } catch (error) {
    logger.error(`Migration failed: ${(error as Error).message}`);
    throw error;
  } finally {
    await pool.end();
  }
}

migrate();
