import { Server } from 'http';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './shared/logger';
import { pool } from './db/connection';
import { connectRedis, redisClient } from './db/redis';

import { startNotificationScheduler } from './scheduler/notification.scheduler';
import { startOrderScheduler } from './scheduler/order.scheduler';

let server: Server;

const startServer = async (): Promise<void> => {
  try {
    await connectRedis();
  } catch (error) {
    const msg = error instanceof Error ? (error as Error).message : String(error);
    logger.warn(
      `Failed to connect to Redis; starting in degraded mode (pass-through rate limit & memory cache): ${msg}`,
    );
  }

  const app = createApp();
  server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info(`🚀 Server successfully started in ${env.NODE_ENV} mode on port ${env.PORT}`);
    startNotificationScheduler();
    startOrderScheduler();
  });
};

const handleSystemTermination = async (signal: string): Promise<void> => {
  logger.info(`Received ${signal}. Starting graceful shutdown...`);

  if (server) {
    server.close(async () => {
      logger.info('HTTP server closed.');
      try {
        await pool.end();
        logger.info('Database connection pool terminated successfully.');
        if (redisClient.isOpen) {
          await redisClient.disconnect();
          logger.info('Redis client disconnected successfully.');
        }
        process.exit(0);
      } catch (error) {
        const message = error instanceof Error ? (error as Error).message : String(error);
        logger.error(`Error during graceful shutdown: ${message}`);
        process.exit(1);
      }
    });
  } else {
    process.exit(0);
  }
};

process.on('SIGTERM', () => handleSystemTermination('SIGTERM'));
process.on('SIGINT', () => handleSystemTermination('SIGINT'));

process.on('uncaughtException', (error) => {
  logger.error(`💥 Uncaught Exception: ${(error as Error).message}`, { stack: error.stack });
  setTimeout(() => process.exit(1), 1000);
});

process.on('unhandledRejection', (reason) => {
  const errorMsg = reason instanceof Error ? reason.message : String(reason);
  const errorStack = reason instanceof Error ? reason.stack : undefined;
  logger.error(`💥 Unhandled Rejection: ${errorMsg}`, { stack: errorStack });
  setTimeout(() => process.exit(1), 1000);
});

startServer();
