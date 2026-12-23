import { ICacheService } from '../interfaces/services/cache.service.interface';
import { redisClient } from '../db/redis';
import { logger } from '../shared/logger';

interface MemoryCacheEntry {
  value: string;
  expiresAt: number | null;
}

const MAX_FALLBACK_ENTRIES = 5000;

/**
 * Redis-backed cache with an automatic bounded in-memory fallback so OTPs,
 * refresh-token grace keys, and auth blacklists still operate if Redis hits quota.
 */
export class CacheService implements ICacheService {
  private readonly fallbackStore = new Map<string, MemoryCacheEntry>();
  private warnedFallback = false;

  private getFromFallback(key: string): string | null {
    const entry = this.fallbackStore.get(key);
    if (!entry) return null;
    if (entry.expiresAt !== null && Date.now() >= entry.expiresAt) {
      this.fallbackStore.delete(key);
      return null;
    }
    return entry.value;
  }

  private setInFallback(key: string, value: string, options?: { EX?: number }): void {
    if (this.fallbackStore.size >= MAX_FALLBACK_ENTRIES && !this.fallbackStore.has(key)) {
      const oldestKey = this.fallbackStore.keys().next().value;
      if (oldestKey) this.fallbackStore.delete(oldestKey);
    }
    const expiresAt = options?.EX && options.EX > 0 ? Date.now() + options.EX * 1000 : null;
    this.fallbackStore.set(key, { value, expiresAt });
  }

  private warnRedisFallback(err: unknown): void {
    if (!this.warnedFallback) {
      this.warnedFallback = true;
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn(`Redis unavailable in CacheService, using in-memory fallback: ${msg}`);
    }
  }

  async get(key: string): Promise<string | null> {
    if (redisClient.isOpen) {
      try {
        const val = await redisClient.get(key);
        if (val !== null) return val;
      } catch (err) {
        this.warnRedisFallback(err);
      }
    }
    return this.getFromFallback(key);
  }

  async set(key: string, value: string, options?: { EX?: number }): Promise<void> {
    if (redisClient.isOpen) {
      try {
        await redisClient.set(key, value, options);
        this.warnedFallback = false;
        this.fallbackStore.delete(key);
        return;
      } catch (err) {
        this.warnRedisFallback(err);
      }
    }
    this.setInFallback(key, value, options);
  }

  async del(key: string): Promise<void> {
    this.fallbackStore.delete(key);
    if (!redisClient.isOpen) return;
    try {
      await redisClient.del(key);
    } catch (err) {
      this.warnRedisFallback(err);
    }
  }
}
