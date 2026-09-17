import { ICacheService } from '../interfaces/services/cache.service.interface';
import { redisClient } from '../db/redis';

export class CacheService implements ICacheService {
  async get(key: string): Promise<string | null> {
    return redisClient.get(key);
  }

  async set(key: string, value: string, options?: { EX?: number }): Promise<void> {
    await redisClient.set(key, value, options);
  }

  async del(key: string): Promise<void> {
    await redisClient.del(key);
  }
}
