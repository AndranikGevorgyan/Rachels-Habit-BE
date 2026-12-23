import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url().default('redis://localhost:6379'),
  JWT_SECRET: z.string().min(8),
  JWT_EXPIRES_IN: z.string().default('1d'),
  JWT_REFRESH_SECRET: z.string().min(8).optional(),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
  CUSTOMER_JWT_EXPIRES_IN: z.string().optional(),
  CUSTOMER_REFRESH_EXPIRES_IN: z.string().default('90d'),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().optional(),
  FIREBASE_PRIVATE_KEY: z.string().optional(),
  FIREBASE_STORAGE_BUCKET: z.string().optional(),
  SMTP_HOST: z.string().default('smtp.ethereal.email'),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  FROM_EMAIL: z.string().default('noreply@rachelshabit.com'),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  WEEKLY_ORDER_LIMIT: z.coerce.number().default(30),
});

const parseEnv = () => {
  const normalizedEnv = Object.fromEntries(
    Object.entries(process.env).map(([key, value]) => [
      key,
      typeof value === 'string' && value.trim() === '' ? undefined : value,
    ]),
  );
  const result = envSchema.safeParse(normalizedEnv);

  if (!result.success) {
    process.stderr.write(
      `❌ Invalid environment variables: ${JSON.stringify(result.error.format())}\n`,
    );
    process.exit(1);
  }

  return result.data;
};

export const env = parseEnv();
