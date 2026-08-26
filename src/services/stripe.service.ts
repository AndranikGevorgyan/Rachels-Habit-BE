/* eslint-disable @typescript-eslint/no-explicit-any */
import Stripe from 'stripe';
import { OrderWithDetails } from '../entities';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { logger } from '../shared/logger';
import { env } from '../config/env';

export class StripeService {
  private readonly stripe: Stripe;

  constructor(private readonly orderRepository: IOrderRepository) {
    this.stripe = new Stripe(env.STRIPE_SECRET_KEY as string, {
      apiVersion: '2026-06-24.dahlia' as any,
    });
  }

  async createBankTransferIntent(
    order: OrderWithDetails,
  ): Promise<{ clientSecret: string; intentId: string }> {
    const customer = await this.stripe.customers.create({
      email: order.users.find((u) => u.role === 'customer')?.email || 'unknown@customer.com',
      name: order.users.find((u) => u.role === 'customer')?.name || 'Unknown Customer',
    });

    const paymentIntent = await this.stripe.paymentIntents.create({
      amount: order.totalPrice, // in cents
      currency: 'usd',
      customer: customer.id,
      payment_method_types: ['customer_balance'],
      payment_method_data: {
        type: 'customer_balance',
      } as any,
      payment_method_options: {
        customer_balance: {
          funding_type: 'bank_transfer',
          bank_transfer: {
            type: 'us_bank_transfer',
          },
        },
      },
      metadata: {
        orderId: order.id,
      },
    });

    return { clientSecret: paymentIntent.client_secret as string, intentId: paymentIntent.id };
  }

  async handleWebhook(event: Stripe.Event): Promise<void> {
    try {
      switch (event.type) {
        case 'payment_intent.succeeded': {
          const paymentIntent = event.data.object as Stripe.PaymentIntent;
          await this.orderRepository.updatePaymentStatusByIntentId(paymentIntent.id, 'paid');
          logger.info(`Payment intent ${paymentIntent.id} succeeded.`);
          break;
        }
        case 'payment_intent.payment_failed': {
          const paymentIntent = event.data.object as Stripe.PaymentIntent;
          await this.orderRepository.updatePaymentStatusByIntentId(paymentIntent.id, 'failed');
          logger.warn(`Payment intent ${paymentIntent.id} failed.`);
          break;
        }
        default:
          break;
      }
    } catch (err) {
      if (err instanceof Error) {
        logger.error(`Error processing Stripe webhook: ${(err as Error).message}`);
      }
    }
  }

  constructEvent(
    payload: string | Buffer,
    signature: string | string[],
    secret: string,
  ): Stripe.Event {
    return this.stripe.webhooks.constructEvent(payload, signature, secret);
  }
}
