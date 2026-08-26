import { Request, Response } from 'express';
import { StripeService } from '../services/stripe.service';
import { logger } from '../shared/logger';
import { env } from '../config/env';

export class StripeController {
  constructor(private readonly stripeService: StripeService) {}

  webhook = async (req: Request, res: Response): Promise<void> => {
    const signature = req.headers['stripe-signature'];
    const webhookSecret = env.STRIPE_WEBHOOK_SECRET;

    if (!signature || !webhookSecret) {
      res.status(400).send('Missing stripe signature or webhook secret');
      return;
    }

    try {
      const event = this.stripeService.constructEvent(req.body, signature, webhookSecret);
      await this.stripeService.handleWebhook(event);
      res.json({ received: true });
    } catch (err: unknown) {
      logger.error(`Webhook error: ${(err as Error).message}`);
      res.status(400).send(`Webhook Error: ${(err as Error).message}`);
    }
  };
}
