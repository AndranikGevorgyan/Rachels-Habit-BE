import { Request, Response } from 'express';
import { PaymentMethodService } from '../services/payment_method.service';
import { UnauthorizedError, NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { logger } from '../shared/logger';

export class PaymentMethodController {
  constructor(private readonly paymentMethodService: PaymentMethodService) {}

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

      const { clientSecret } = await this.paymentMethodService.createSetupIntent(userId);

      res.status(200).json({
        status: 'success',
        data: { clientSecret },
      });
    } catch (err) {
      this.handleError(res, err);
    }
  };

  listMethods = async (req: Request & { user?: { id: string } }, res: Response): Promise<void> => {
    try {
      const userId = req.user?.id;
      if (!userId) throw new UnauthorizedError('User not authenticated');

      const formattedMethods = await this.paymentMethodService.listPaymentMethods(userId);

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

      await this.paymentMethodService.setDefaultPaymentMethod(userId, req.params.id);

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

      await this.paymentMethodService.deletePaymentMethod(userId, req.params.id);

      res.status(200).json({
        status: 'success',
        message: 'Card removed',
      });
    } catch (err) {
      this.handleError(res, err);
    }
  };
}
