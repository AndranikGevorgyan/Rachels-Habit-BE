import { Router } from 'express';
import express from 'express';
import { StripeController } from '../controllers/stripe.controller';
import { catchAsync } from '../middlewares/async.middleware';

const router = Router();
const stripeController = new StripeController();

// Crucial: use express.raw for the webhook so Stripe can verify the signature
router.post(
  '/webhook',
  express.raw({ type: 'application/json' }),
  catchAsync(stripeController.webhook as any),
);

export default router;
