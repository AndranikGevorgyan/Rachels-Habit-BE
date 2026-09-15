import { Pool } from 'pg';
import * as dotenv from 'dotenv';
import { logger } from '../shared/logger';

dotenv.config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

async function resetDb() {
  try {
    logger.info('Dropping public schema...');
    await pool.query('DROP SCHEMA public CASCADE;');
    await pool.query('CREATE SCHEMA public;');
    await pool.query('GRANT ALL ON SCHEMA public TO postgres;');
    await pool.query('GRANT ALL ON SCHEMA public TO public;');
    logger.info('Database schema reset successfully.');
    process.exit(0);
  } catch (error) {
    logger.error(`Failed to reset database: ${error}`);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

resetDb();
