import { Request, Response } from 'express';
import Stripe from 'stripe';
import { StripeService } from '../services/stripe.service';
import { UserService } from '../services/user.service';
import { ISubscriptionRepository } from '../interfaces/repositories/subscription.repository.interface';
import { UnauthorizedError, NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { logger } from '../shared/logger';

export class PaymentMethodController {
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

  private handleError(res: Response, err: unknown) {
    if (err instanceof Error) {
      logger.error(`Stripe error: ${err.message}`);

      // If it's a known app error, let the middleware handle it or return it directly
      if (
        err instanceof NotFoundError ||
        err instanceof BadRequestError ||
        err instanceof UnauthorizedError
      ) {
        throw err;
      }
    }
    res.status(502).json({
      status: 'error',
      message: 'Could not reach the payment provider. Please try again.',
    });
  }

  setupIntent = async (req: Request & { user?: { id: string } }, res: Response): Promise<void> => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new UnauthorizedError('User not authenticated');

      const stripeCustomerId = await this.getStripeCustomer(userId);
      const intent = await this.stripeService.createSetupIntent(stripeCustomerId);

      res.status(200).json({
        status: 'success',
        data: { clientSecret: intent.client_secret },
      });
    } catch (err) {
      this.handleError(res, err);
    }
  };

  listMethods = async (req: Request & { user?: { id: string } }, res: Response): Promise<void> => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new UnauthorizedError('User not authenticated');

      const user = await this.userService.getUserById(userId);
      if (!user.stripeCustomerId) {
        res.status(200).json({
          status: 'success',
          data: { paymentMethods: [] },
        });
        return;
      }

      const [paymentMethodsList, customer] = await Promise.all([
        this.stripeService.listPaymentMethods(user.stripeCustomerId),
        this.stripeService.retrieveCustomer(user.stripeCustomerId),
      ]);

      const defaultId = (customer as Stripe.Customer).invoice_settings?.default_payment_method;

      const formattedMethods = paymentMethodsList.data.map((pm) => ({
        id: pm.id,
        brand: pm.card?.brand,
        last4: pm.card?.last4,
        expMonth: pm.card?.exp_month,
        expYear: pm.card?.exp_year,
        cardholderName: pm.billing_details.name ?? null,
        isDefault: pm.id === defaultId,
      }));

      res.status(200).json({
        status: 'success',
        data: { paymentMethods: formattedMethods },
      });
    } catch (err) {
      this.handleError(res, err);
    }
  };

  setDefault = async (
    req: Request<{ id: string }> & { user?: { id: string } },
    res: Response,
  ): Promise<void> => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new UnauthorizedError('User not authenticated');

      const user = await this.userService.getUserById(userId);
      if (!user.stripeCustomerId) {
        throw new NotFoundError('Card not found');
      }

      const pm = await this.stripeService.retrievePaymentMethod(req.params.id);
      if (pm.customer !== user.stripeCustomerId) {
        throw new NotFoundError('Card not found');
      }

      await this.stripeService.updateDefaultPaymentMethod(user.stripeCustomerId, req.params.id);

      res.status(200).json({
        status: 'success',
        message: 'Default card updated',
      });
    } catch (err) {
      this.handleError(res, err);
    }
  };

  deleteMethod = async (
    req: Request<{ id: string }> & { user?: { id: string } },
    res: Response,
  ): Promise<void> => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new UnauthorizedError('User not authenticated');

      const user = await this.userService.getUserById(userId);
      if (!user.stripeCustomerId) {
        throw new NotFoundError('Card not found');
      }

      const pm = await this.stripeService.retrievePaymentMethod(req.params.id);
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

      await this.stripeService.deletePaymentMethod(req.params.id);

      // If it was the default, make the newest remaining card the default
      const customer = await this.stripeService.retrieveCustomer(user.stripeCustomerId);
      const defaultId = (customer as Stripe.Customer).invoice_settings?.default_payment_method;

      if (defaultId === req.params.id) {
        const remainingMethods = paymentMethodsList.data.filter((m) => m.id !== req.params.id);
        if (remainingMethods.length > 0) {
          await this.stripeService.updateDefaultPaymentMethod(
            user.stripeCustomerId,
            remainingMethods[0].id,
          );
        }
      }

      res.status(200).json({
        status: 'success',
        message: 'Card removed',
      });
    } catch (err) {
      this.handleError(res, err);
    }
  };
}
