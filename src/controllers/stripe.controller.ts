import { Request, Response } from 'express';
import Stripe from 'stripe';
import { StripeService } from '../services/stripe.service';
import { logger } from '../shared/logger';
import { env } from '../config/env';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const stripe = new Stripe(env.STRIPE_SECRET_KEY as string, {} as any);

export class StripeController {
  webhook = async (req: Request, res: Response): Promise<void> => {
    const signature = req.headers['stripe-signature'];
    const webhookSecret = env.STRIPE_WEBHOOK_SECRET;

    let event: Stripe.Event;

    try {
      if (!signature || !webhookSecret) {
        throw new Error('Missing stripe signature or webhook secret');
      }

      event = stripe.webhooks.constructEvent(req.body, signature, webhookSecret);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      logger.error(`Webhook signature verification failed: ${err.message}`);
      res.status(400).send(`Webhook Error: ${err.message}`);
      return;
    }

    await StripeService.handleWebhook(event);

    res.json({ received: true });
  };
}
