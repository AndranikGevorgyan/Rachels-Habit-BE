import Stripe from 'stripe';
import { OrderWithDetails } from '../entities';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { logger } from '../shared/logger';
import { env } from '../config/env';
import { InternalServerError } from '../shared/errors/app-error';

export class StripeService {
  private readonly stripe?: Stripe;

  /** Returns whether the Stripe SDK client is initialized with an API key. */
  isConfigured(): boolean {
    return Boolean(this.stripe);
  }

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

  async createPaymentIntent(
    order: OrderWithDetails,
    options?: { autoConfirm?: boolean },
  ): Promise<{ clientSecret: string; intentId: string; status?: string }> {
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
      stripeCustomerId = await this.getOrCreateCustomer({
        id: customerIdStr,
        email: userRecord?.email || customerUser?.email || 'unknown@customer.com',
        name: userRecord?.name || customerUser?.name || 'Unknown Customer',
        stripeCustomerId: userRecord?.stripeCustomerId,
      });
    } else {
      // Fallback if there is no customer ID (should theoretically not happen if orders are correctly formed)
      const customer = await this.stripe.customers.create({
        email: customerUser?.email || 'unknown@customer.com',
        name: customerUser?.name || 'Unknown Customer',
      });
      stripeCustomerId = customer.id;
    }

    const amountInCents = Math.max(
      50,
      order.totalPrice + (order.tax || 0) + (order.deliveryFee || 0),
    );

    // Retrieve customer's default payment method if available
    let defaultPaymentMethod: string | undefined;
    try {
      const customerRecord = await this.stripe.customers.retrieve(stripeCustomerId);
      if (!('deleted' in customerRecord && customerRecord.deleted)) {
        defaultPaymentMethod = (customerRecord as Stripe.Customer).invoice_settings
          ?.default_payment_method as string | undefined;
      }
    } catch (err) {
      logger.warn(`Could not retrieve customer default payment method: ${(err as Error).message}`);
    }

    const paymentIntentParams: Stripe.PaymentIntentCreateParams = {
      amount: amountInCents,
      currency: 'usd',
      customer: stripeCustomerId,
      payment_method_types: ['card'],
      metadata: {
        orderId: order.id,
      },
    };

    if (defaultPaymentMethod) {
      paymentIntentParams.payment_method = defaultPaymentMethod;
      if (options?.autoConfirm) {
        paymentIntentParams.confirm = true;
        paymentIntentParams.off_session = true;
      }
    }

    const paymentIntent = await this.stripe.paymentIntents.create(paymentIntentParams);

    return {
      clientSecret: paymentIntent.client_secret as string,
      intentId: paymentIntent.id,
      status: paymentIntent.status,
    };
  }

  async cancelPaymentIntent(
    intentId: string,
    cancellationReason?: 'duplicate' | 'fraudulent' | 'requested_by_customer' | 'abandoned',
  ): Promise<Stripe.PaymentIntent> {
    if (!this.stripe) throw new InternalServerError('Stripe is not initialized.');

    const cancelled = await this.stripe.paymentIntents.cancel(intentId, {
      cancellation_reason: cancellationReason || 'requested_by_customer',
    });
    logger.info(`Stripe PaymentIntent ${intentId} cancelled.`);
    return cancelled;
  }

  /**
   * Issues a full or partial Stripe refund for a PaymentIntent.
   * Pass `amountInCents` in the options object to refund a specific dollar portion.
   */
  async refundPayment(
    intentId: string,
    reasonOrOptions?:
      | 'duplicate'
      | 'fraudulent'
      | 'requested_by_customer'
      | {
          reason?: 'duplicate' | 'fraudulent' | 'requested_by_customer';
          amountInCents?: number;
        },
  ): Promise<Stripe.Refund> {
    if (!this.stripe) throw new InternalServerError('Stripe is not initialized.');

    const reason =
      typeof reasonOrOptions === 'string'
        ? reasonOrOptions
        : reasonOrOptions?.reason || 'requested_by_customer';
    const amountInCents =
      typeof reasonOrOptions === 'object' ? reasonOrOptions?.amountInCents : undefined;

    const refundParams: Stripe.RefundCreateParams = {
      payment_intent: intentId,
      reason,
      ...(amountInCents !== undefined && amountInCents > 0
        ? { amount: Math.round(amountInCents) }
        : {}),
    };

    const refund = await this.stripe.refunds.create(refundParams);
    logger.info(
      `Stripe refund created for intent ${intentId}: ${refund.id} (${refund.status}, amount=${refund.amount})`,
    );
    return refund;
  }

  async updatePaymentIntentAmount(
    intentId: string,
    amountInCents: number,
  ): Promise<Stripe.PaymentIntent> {
    if (!this.stripe) throw new InternalServerError('Stripe is not initialized.');

    const updated = await this.stripe.paymentIntents.update(intentId, {
      amount: Math.max(50, amountInCents),
    });
    logger.info(`Stripe PaymentIntent ${intentId} amount updated to ${amountInCents}.`);
    return updated;
  }

  async confirmPaymentIntent(intentId: string): Promise<Stripe.PaymentIntent> {
    if (!this.stripe) throw new InternalServerError('Stripe is not initialized.');

    const intent = await this.stripe.paymentIntents.confirm(intentId, {
      off_session: true,
    });

    if (intent.status === 'succeeded') {
      await this.orderRepository.updatePaymentStatusByIntentId(intent.id, 'paid');
    }

    return intent;
  }

  async createBankTransferIntent(
    order: OrderWithDetails,
  ): Promise<{ clientSecret: string; intentId: string; status?: string }> {
    return this.createPaymentIntent(order);
  }

  async getOrCreateCustomer(user: {
    id: string;
    email: string;
    name: string;
    stripeCustomerId?: string | null;
  }): Promise<string> {
    if (!this.stripe) throw new InternalServerError('Stripe is not initialized.');

    if (user.stripeCustomerId) return user.stripeCustomerId;

    const customer = await this.stripe.customers.create({
      email: user.email,
      name: user.name,
      metadata: { userId: user.id },
    });

    await this.userRepository.update(user.id, { stripeCustomerId: customer.id });
    return customer.id;
  }

  async createSetupIntent(customerId: string): Promise<Stripe.SetupIntent> {
    if (!this.stripe) throw new InternalServerError('Stripe is not initialized.');
    return this.stripe.setupIntents.create({
      customer: customerId,
      usage: 'off_session',
      payment_method_types: ['card'],
    });
  }

  async listPaymentMethods(customerId: string): Promise<Stripe.ApiList<Stripe.PaymentMethod>> {
    if (!this.stripe) throw new InternalServerError('Stripe is not initialized.');
    return this.stripe.customers.listPaymentMethods(customerId, { type: 'card', limit: 100 });
  }

  async retrieveCustomer(customerId: string): Promise<Stripe.Customer | Stripe.DeletedCustomer> {
    if (!this.stripe) throw new InternalServerError('Stripe is not initialized.');
    return this.stripe.customers.retrieve(customerId);
  }

  async retrievePaymentMethod(paymentMethodId: string): Promise<Stripe.PaymentMethod> {
    if (!this.stripe) throw new InternalServerError('Stripe is not initialized.');
    return this.stripe.paymentMethods.retrieve(paymentMethodId);
  }

  async updateDefaultPaymentMethod(
    customerId: string,
    paymentMethodId: string,
  ): Promise<Stripe.Customer> {
    if (!this.stripe) throw new InternalServerError('Stripe is not initialized.');
    return this.stripe.customers.update(customerId, {
      invoice_settings: { default_payment_method: paymentMethodId },
    });
  }

  async deletePaymentMethod(paymentMethodId: string): Promise<Stripe.PaymentMethod> {
    if (!this.stripe) throw new InternalServerError('Stripe is not initialized.');
    return this.stripe.paymentMethods.detach(paymentMethodId);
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
        case 'charge.refunded': {
          const charge = event.data.object as Stripe.Charge;
          if (charge.payment_intent && typeof charge.payment_intent === 'string') {
            const isFullRefund = Boolean(
              charge.refunded || (charge.amount > 0 && charge.amount_refunded >= charge.amount),
            );
            if (isFullRefund) {
              await this.orderRepository.updatePaymentStatusByIntentId(
                charge.payment_intent,
                'refunded',
              );
              logger.info(`Charge fully refunded for intent ${charge.payment_intent}.`);
            } else {
              logger.info(
                `Partial charge refund (${charge.amount_refunded}/${charge.amount}) recorded for intent ${charge.payment_intent}.`,
              );
            }
          }
          break;
        }
        case 'payment_intent.canceled': {
          const paymentIntent = event.data.object as Stripe.PaymentIntent;
          await this.orderRepository.updatePaymentStatusByIntentId(paymentIntent.id, 'cancelled');
          logger.info(`Payment intent ${paymentIntent.id} cancelled.`);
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
