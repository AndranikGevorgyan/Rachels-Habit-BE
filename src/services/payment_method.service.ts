import Stripe from 'stripe';
import { StripeService } from './stripe.service';
import { UserService } from './user.service';
import { ISubscriptionRepository } from '../interfaces/repositories/subscription.repository.interface';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';

export class PaymentMethodService {
  constructor(
    private readonly stripeService: StripeService,
    private readonly userService: UserService,
    private readonly subscriptionRepository: ISubscriptionRepository,
  ) {}

  private async getStripeCustomer(userId: string): Promise<string> {
    const user = await this.userService.getUserById(userId);
    return this.stripeService.getOrCreateCustomer({
      id: user.id,
      email: user.email,
      name: user.name,
      stripeCustomerId: user.stripeCustomerId,
    });
  }

  async createSetupIntent(userId: string): Promise<{ clientSecret: string | null }> {
    const stripeCustomerId = await this.getStripeCustomer(userId);
    const intent = await this.stripeService.createSetupIntent(stripeCustomerId);
    return { clientSecret: intent.client_secret };
  }

  async listPaymentMethods(userId: string) {
    const user = await this.userService.getUserById(userId);
    if (!user.stripeCustomerId) {
      return [];
    }

    const [paymentMethodsList, customer] = await Promise.all([
      this.stripeService.listPaymentMethods(user.stripeCustomerId),
      this.stripeService.retrieveCustomer(user.stripeCustomerId),
    ]);

    const defaultId = (customer as Stripe.Customer).invoice_settings?.default_payment_method;

    return paymentMethodsList.data.map((pm) => ({
      id: pm.id,
      brand: pm.card?.brand,
      last4: pm.card?.last4,
      expMonth: pm.card?.exp_month,
      expYear: pm.card?.exp_year,
      cardholderName: pm.billing_details.name ?? null,
      isDefault: pm.id === defaultId,
    }));
  }

  async setDefaultPaymentMethod(userId: string, paymentMethodId: string): Promise<void> {
    const user = await this.userService.getUserById(userId);
    if (!user.stripeCustomerId) {
      throw new NotFoundError('Card not found');
    }

    const pm = await this.stripeService.retrievePaymentMethod(paymentMethodId);
    if (pm.customer !== user.stripeCustomerId) {
      throw new NotFoundError('Card not found');
    }

    await this.stripeService.updateDefaultPaymentMethod(user.stripeCustomerId, paymentMethodId);
  }

  async deletePaymentMethod(userId: string, paymentMethodId: string): Promise<void> {
    const user = await this.userService.getUserById(userId);
    if (!user.stripeCustomerId) {
      throw new NotFoundError('Card not found');
    }

    const pm = await this.stripeService.retrievePaymentMethod(paymentMethodId);
    if (pm.customer !== user.stripeCustomerId) {
      throw new NotFoundError('Card not found');
    }

    // Check if trying to delete the last card while having an active subscription
    const paymentMethodsList = await this.stripeService.listPaymentMethods(user.stripeCustomerId);
    if (paymentMethodsList.data.length <= 1) {
      const activeSub = await this.subscriptionRepository.findActiveByUserId(userId);
      if (activeSub) {
        throw new BadRequestError('Add another card before removing this one.');
      }
    }

    await this.stripeService.deletePaymentMethod(paymentMethodId);

    // If it was the default, make the newest remaining card the default
    const customer = await this.stripeService.retrieveCustomer(user.stripeCustomerId);
    const defaultId = (customer as Stripe.Customer).invoice_settings?.default_payment_method;

    if (defaultId === paymentMethodId) {
      const remainingMethods = paymentMethodsList.data.filter((m) => m.id !== paymentMethodId);
      if (remainingMethods.length > 0) {
        await this.stripeService.updateDefaultPaymentMethod(
          user.stripeCustomerId,
          remainingMethods[0].id,
        );
      }
    }
  }
}
