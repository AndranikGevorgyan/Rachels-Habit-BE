import Stripe from 'stripe';
import { OrderWithDetails } from '../entities';
import { OrderRepository } from '../repositories/order.repository';
import { logger } from '../shared/logger';
import { env } from '../config/env';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const stripe = new Stripe(env.STRIPE_SECRET_KEY as string, {} as any);

const orderRepository = new OrderRepository();

export class StripeService {
  static async createBankTransferIntent(
    order: OrderWithDetails,
  ): Promise<{ clientSecret: string; intentId: string }> {
    const customer = await stripe.customers.create({
      email: order.users.find((u) => u.role === 'customer')?.email || 'unknown@customer.com',
      name: order.users.find((u) => u.role === 'customer')?.name || 'Unknown Customer',
    });

    const paymentIntent = await stripe.paymentIntents.create({
      amount: order.totalPrice, // in cents
      currency: 'usd',
      customer: customer.id,
      payment_method_types: ['customer_balance'],
      payment_method_data: {
        type: 'customer_balance',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any, // bypassing strict TS checking for customer_balance beta if needed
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

  static async handleWebhook(event: Stripe.Event): Promise<void> {
    try {
      switch (event.type) {
        case 'payment_intent.succeeded': {
          const paymentIntent = event.data.object as Stripe.PaymentIntent;
          await orderRepository.updatePaymentStatusByIntentId(paymentIntent.id, 'paid');
          logger.info(`Payment intent ${paymentIntent.id} succeeded.`);
          break;
        }
        case 'payment_intent.payment_failed': {
          const paymentIntent = event.data.object as Stripe.PaymentIntent;
          await orderRepository.updatePaymentStatusByIntentId(paymentIntent.id, 'failed');
          logger.warn(`Payment intent ${paymentIntent.id} failed.`);
          break;
        }
        default:
          break;
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } catch (err: any) {
      logger.error(`Error processing Stripe webhook: ${err.message}`);
    }
  }
}
