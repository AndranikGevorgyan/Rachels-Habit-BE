import express from 'express';
import cors from 'cors';
import authRoutes from './api/auth.routes';
import productRoutes from './api/product.routes';
import orderRoutes from './api/order.routes';
import categoryRoutes from './api/category.routes';
import dashboardRoutes from './api/dashboard.routes';
import userRoutes from './api/user.routes';
import roleRoutes from './api/role.routes';
import quickbooksRoutes from './api/quickbooks.routes';
import stripeRoutes from './api/stripe.routes';
import uploadRoutes from './api/upload.routes';
import coolerRoutes from './api/cooler.routes';
import scheduledNotificationRoutes from './api/scheduled_notification.routes';
import { errorHandler } from './middlewares/error.middleware';
import { NotFoundError } from './shared/errors/app-error';

const app = express();

// Standard Middlewares
app.use(cors());

// Mount Stripe webhook before express.json so it gets raw body
app.use('/api/v1/stripe', stripeRoutes);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Domain Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/products', productRoutes);
app.use('/api/v1/orders', orderRoutes);
app.use('/api/v1/categories', categoryRoutes);
app.use('/api/v1/dashboard', dashboardRoutes);
app.use('/api/v1/users', userRoutes);
app.use('/api/v1/roles', roleRoutes);
app.use('/api/v1/quickbooks', quickbooksRoutes);
app.use('/api/v1/upload', uploadRoutes);
app.use('/api/v1/coolers', coolerRoutes);
app.use('/api/v1/scheduled-notifications', scheduledNotificationRoutes);

// Catch-all route (404 handler)
app.use((_req, _res, next) => {
  next(new NotFoundError('The requested API route does not exist'));
});

// Centralized Error Handling Middleware
app.use(errorHandler);

export default app;
