import Stripe from 'stripe';
import { OrderWithDetails } from '../entities';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { logger } from '../shared/logger';
import { env } from '../config/env';
import { InternalServerError } from '../shared/errors/app-error';

export class StripeService {
  private readonly stripe?: Stripe;

  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly userRepository: IUserRepository,
  ) {
    if (env.STRIPE_SECRET_KEY) {
      this.stripe = new Stripe(env.STRIPE_SECRET_KEY as string, {
        // Cast is required because the pinned Stripe type version may lag behind the string literal
        apiVersion: '2024-06-20' as Stripe.LatestApiVersion,
      });
    } else {
      logger.warn('STRIPE_SECRET_KEY is missing. Stripe integrations will not work.');
    }
  }

  async createBankTransferIntent(
    order: OrderWithDetails,
  ): Promise<{ clientSecret: string; intentId: string }> {
    if (!this.stripe) {
      throw new InternalServerError(
        'Stripe is not initialized. Please configure STRIPE_SECRET_KEY.',
      );
    }

    const customerUser = order.users.find((u) => u.role === 'customer');
    const customerIdStr = customerUser?.id;
    let stripeCustomerId = '';

    if (customerIdStr) {
      const userRecord = await this.userRepository.findById(customerIdStr);
      if (userRecord && userRecord.stripeCustomerId) {
        stripeCustomerId = userRecord.stripeCustomerId;
      }
    }

    if (!stripeCustomerId) {
      const customer = await this.stripe.customers.create({
        email: customerUser?.email || 'unknown@customer.com',
        name: customerUser?.name || 'Unknown Customer',
      });
      stripeCustomerId = customer.id;

      if (customerIdStr) {
        await this.userRepository.update(customerIdStr, { stripeCustomerId });
      }
    }

    const paymentIntent = await this.stripe.paymentIntents.create({
      amount: order.totalPrice + order.deliveryFee, // totalPrice + deliveryFee, both in cents
      currency: 'usd',
      customer: stripeCustomerId,
      payment_method_types: ['customer_balance'],
      payment_method_data: {
        type: 'customer_balance',
      },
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
    if (!this.stripe) {
      throw new InternalServerError('Stripe is not initialized.');
    }
    return this.stripe.webhooks.constructEvent(payload, signature, secret);
  }
}
