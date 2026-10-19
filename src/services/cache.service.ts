import { ICacheService } from '../interfaces/services/cache.service.interface';
import { redisClient } from '../db/redis';

export class CacheService implements ICacheService {
  async get(key: string): Promise<string | null> {
    if (!redisClient.isOpen) return null;
    try {
      return await redisClient.get(key);
    } catch {
      return null;
    }
  }

  async set(key: string, value: string, options?: { EX?: number }): Promise<void> {
    if (!redisClient.isOpen) return;
    try {
      await redisClient.set(key, value, options);
    } catch {
      // Ignore cache write errors
    }
  }

  async del(key: string): Promise<void> {
    if (!redisClient.isOpen) return;
    try {
      await redisClient.del(key);
    } catch {
      // Ignore cache deletion errors
    }
  }
}
