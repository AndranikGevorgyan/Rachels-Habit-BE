import { createClient } from 'redis';
import { env } from '../config/env';
import { logger } from '../shared/logger';

export const redisClient = createClient({
  url: env.REDIS_URL,
});

redisClient.on('error', (err) => logger.error('Redis Client Error', err));

export const connectRedis = async (): Promise<void> => {
  try {
    await redisClient.connect();
    logger.info('Connected to Redis successfully');
  } catch (err) {
    const msg = err instanceof Error ? (err as Error).message : String(err);
    logger.error(`Failed to connect to Redis: ${msg}`);
    throw err;
  }
};
