import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import * as dotenv from 'dotenv';
import { logger } from '../shared/logger';

dotenv.config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
});

const db = drizzle(pool);

async function runMigrations() {
  try {
    logger.info('Running database migrations...');
    await migrate(db, { migrationsFolder: 'drizzle' });
    logger.info('Migrations completed successfully.');
    process.exit(0);
  } catch (error) {
    logger.error(`Failed to run migrations: ${error}`);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigrations();
