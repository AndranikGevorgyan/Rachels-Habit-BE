import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import YAML from 'yamljs';
import path from 'path';
import rateLimit from 'express-rate-limit';
import morgan from 'morgan';
import authRoutes from './api/auth.routes';
import productRoutes from './api/product.routes';
import orderRoutes from './api/order.routes';
import categoryRoutes from './api/category.routes';
import subcategoryRoutes from './api/subcategory.routes';
import dashboardRoutes from './api/dashboard.routes';
import userRoutes from './api/user.routes';
import roleRoutes from './api/role.routes';
import stripeRoutes from './api/stripe.routes';
import uploadRoutes from './api/upload.routes';
import coolerRoutes from './api/cooler.routes';
import scheduledNotificationRoutes from './api/scheduled_notification.routes';
import notificationRuleRoutes from './api/notification_rule.routes';
import itemRoutes from './api/item.routes';
import distributorRoutes from './api/distributor.routes';
import sourceRoutes from './api/source.routes';
import inventoryRoutes from './api/inventory.routes';
import receivingRoutes from './api/receiving.routes';
import userNotificationRoutes from './api/user_notification.routes';
import subscriptionRoutes from './api/subscription.routes';
import zipCodeRoutes from './api/zip_code.routes';
import cartRoutes from './api/cart.routes';
import settingRoutes from './api/setting.routes';
import { notificationTriggerMiddleware } from './middlewares/notification_trigger.middleware';
import { errorHandler } from './middlewares/error.middleware';
import { NotFoundError } from './shared/errors/app-error';
import { env } from './config/env';
import { logger } from './shared/logger';

import { redisClient } from './db/redis';
import { pool } from './db/connection';
import { RedisStore } from 'rate-limit-redis';

export const createApp = () => {
  const app = express();

  // Trust the reverse proxy (Coolify/Traefik) so rate-limiter reads the real client IP
  app.set('trust proxy', 1);

  // Enable CORS first so all requests and preflights get proper headers
  app.use(
    cors({
      origin: true,
      credentials: true,
    }),
  );
  app.options('*', cors({ origin: true, credentials: true }));

  // Standard Middlewares
  app.use(
    helmet({
      contentSecurityPolicy: false, // Disable CSP so Swagger UI assets load over HTTP
    }),
  );
  if (env.NODE_ENV === 'development') {
    app.use(morgan('dev'));
  } else {
    // In production, pipe morgan through Winston's http log level
    app.use(
      morgan('combined', {
        stream: { write: (msg) => logger.http(msg.trim()) },
      }),
    );
  }

  // Health check endpoint (mounted before rate limiting so infra probes never hit Redis quota)
  app.get('/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.status(200).json({
        status: 'ok',
        database: 'ok',
        redis: redisClient.isOpen ? 'connected' : 'disconnected',
        timestamp: new Date(),
      });
    } catch {
      res.status(503).json({ status: 'error', message: 'Database connection failed' });
    }
  });

  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 1000, // limit each IP to 1000 requests per windowMs
    standardHeaders: true,
    legacyHeaders: false,
    passOnStoreError: true, // Never crash API requests if Redis hits quota or disconnects
    validate: { creationStack: false },
    skip: (req) =>
      req.path === '/health' ||
      req.path.startsWith('/api-docs') ||
      req.path === '/openapi.latest.yaml',
    store: new RedisStore({
      sendCommand: (...args: string[]) => redisClient.sendCommand(args),
    }),
  });
  app.use(limiter);

  // Mount Stripe webhook before express.json so it gets raw body
  app.use('/api/v1/stripe', stripeRoutes);

  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  // Swagger Documentation
  try {
    const swaggerPath = path.join(__dirname, '../openapi.yaml');
    const swaggerDocument = YAML.load(swaggerPath);
    const latestSwaggerPath = path.join(__dirname, '../openapi.latest.yaml');
    const latestSwaggerDocument = YAML.load(latestSwaggerPath);

    // Fix trailing slash issue in swagger-ui-express
    app.get('/api-docs', (req, res, next) => {
      if (req.originalUrl === '/api-docs') {
        res.redirect('/api-docs/');
      } else {
        next();
      }
    });

    app.get('/api-docs-latest', (req, res, next) => {
      if (req.originalUrl === '/api-docs-latest') {
        res.redirect('/api-docs-latest/');
      } else {
        next();
      }
    });

    app.get('/openapi.latest.yaml', (_req, res) => {
      res.sendFile(latestSwaggerPath);
    });

    app.use(
      '/api-docs-latest',
      swaggerUi.serveFiles(latestSwaggerDocument),
      swaggerUi.setup(latestSwaggerDocument, { explorer: true }),
    );

    app.use(
      '/api-docs',
      swaggerUi.serveFiles(swaggerDocument),
      swaggerUi.setup(swaggerDocument, { explorer: true }),
    );
  } catch (err) {
    logger.error('Failed to load Swagger openapi.yaml', err);
  }

  // Intercept requests for dynamic notification scheduling
  // Filter out health checks, stripe webhooks, etc.
  app.use('/api', notificationTriggerMiddleware);

  // Domain Routes
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/products', productRoutes);
  app.use('/api/v1/orders', orderRoutes);
  app.use('/api/v1/categories', categoryRoutes);
  app.use('/api/v1/subcategories', subcategoryRoutes);
  app.use('/api/v1/items', itemRoutes);
  app.use('/api/v1/distributors', distributorRoutes);
  app.use('/api/v1/sources', sourceRoutes);
  app.use('/api/v1/inventory', inventoryRoutes);
  app.use('/api/v1/receiving', receivingRoutes);
  app.use('/api/v1/dashboard', dashboardRoutes);
  app.use('/api/v1/users', userRoutes);
  app.use('/api/v1/roles', roleRoutes);
  app.use('/api/v1/upload', uploadRoutes);
  app.use('/api/v1/coolers', coolerRoutes);
  app.use('/api/v1/scheduled-notifications', scheduledNotificationRoutes);
  app.use('/api/v1/notification-rules', notificationRuleRoutes);
  app.use('/api/v1/user-notifications', userNotificationRoutes);
  app.use('/api/v1/subscriptions', subscriptionRoutes);
  app.use('/api/v1/zip-codes', zipCodeRoutes);
  app.use('/api/v1/cart', cartRoutes);
  app.use('/api/v1/settings', settingRoutes);

  // Catch-all route (404 handler)
  app.use((_req, _res, next) => {
    next(new NotFoundError('The requested API route does not exist'));
  });

  // Centralized Error Handling Middleware
  app.use(errorHandler);

  return app;
};
