import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, types } from 'pg';
import { env } from '../config/env';
import { logger } from '../shared/logger';
import * as schema from '../entities';

// Configure PostgreSQL type parsers to prevent timezone shifts
// 1082 = DATE: return raw YYYY-MM-DD string
types.setTypeParser(1082, (val: string) => val);
// 1114 = TIMESTAMP WITHOUT TIME ZONE: parse strictly as UTC Date
types.setTypeParser(1114, (val: string) => new Date(`${val.replace(' ', 'T')}Z`));

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
  logger.error(`Unexpected error on idle PostgreSQL client: ${err.message}`, { stack: err.stack });
});

export const db = drizzle(pool, { schema });
export type Db = typeof db;
export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
