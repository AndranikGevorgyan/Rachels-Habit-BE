import { pool } from '../db/connection';
import { logger } from '../shared/logger';

async function migrate() {
  logger.info('Starting migration for source and distributor ON DELETE SET NULL constraints...');
  try {
    // 1. Make items.distributor_id nullable
    await pool.query(`
      ALTER TABLE items 
      ALTER COLUMN distributor_id DROP NOT NULL;
    `);
    logger.info('items.distributor_id is now nullable.');

    // 2. Update items.source_id foreign key to ON DELETE SET NULL
    await pool.query(`
      ALTER TABLE items 
      DROP CONSTRAINT IF EXISTS items_source_id_sources_id_fk;

      ALTER TABLE items 
      ADD CONSTRAINT items_source_id_sources_id_fk 
      FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE SET NULL;
    `);
    logger.info('items_source_id_sources_id_fk updated to ON DELETE SET NULL.');

    // 3. Update items.distributor_id foreign key to ON DELETE SET NULL
    await pool.query(`
      ALTER TABLE items 
      DROP CONSTRAINT IF EXISTS items_distributor_id_distributors_id_fk;

      ALTER TABLE items 
      ADD CONSTRAINT items_distributor_id_distributors_id_fk 
      FOREIGN KEY (distributor_id) REFERENCES distributors(id) ON DELETE SET NULL;
    `);
    logger.info('items_distributor_id_distributors_id_fk updated to ON DELETE SET NULL.');

    // 4. Update orders.distributor_id foreign key to ON DELETE SET NULL
    await pool.query(`
      ALTER TABLE orders 
      DROP CONSTRAINT IF EXISTS orders_distributor_id_distributors_id_fk;

      ALTER TABLE orders 
      ADD CONSTRAINT orders_distributor_id_distributors_id_fk 
      FOREIGN KEY (distributor_id) REFERENCES distributors(id) ON DELETE SET NULL;
    `);
    logger.info('orders_distributor_id_distributors_id_fk updated to ON DELETE SET NULL.');

    // 5. Update subscriptions.distributor_id foreign key to ON DELETE SET NULL
    await pool.query(`
      ALTER TABLE subscriptions 
      DROP CONSTRAINT IF EXISTS subscriptions_distributor_id_distributors_id_fk;

      ALTER TABLE subscriptions 
      ADD CONSTRAINT subscriptions_distributor_id_distributors_id_fk 
      FOREIGN KEY (distributor_id) REFERENCES distributors(id) ON DELETE SET NULL;
    `);
    logger.info('subscriptions_distributor_id_distributors_id_fk updated to ON DELETE SET NULL.');

    logger.info('Migration completed successfully!');
  } catch (error) {
    logger.error(`Migration failed: ${(error as Error).message}`);
    throw error;
  } finally {
    await pool.end();
  }
}

migrate();
