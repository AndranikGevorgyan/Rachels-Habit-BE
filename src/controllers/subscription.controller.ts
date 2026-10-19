import { Request, Response } from 'express';
import { SubscriptionService } from '../services/subscription.service';
import { UpdateSubscriptionItemsInput, CreateSubscriptionInput } from '../dtos/subscription.dto';
import { NotFoundError } from '../shared/errors/app-error';
import { getOrderCutoffDate } from '../helpers/order.helper';

export class SubscriptionController {
  constructor(private readonly subscriptionService: SubscriptionService) {}

  getMySubscription = async (
    req: Request & { user?: { id: string } },
    res: Response,
  ): Promise<void> => {
    const userId = req.user!.id;
    const subscription = await this.subscriptionService.getUserActiveSubscription(userId);

    if (!subscription) {
      throw new NotFoundError('Active subscription not found for user');
    }

    const orderCutoffDate =
      subscription.orderCutoffDate ||
      (subscription.nextDeliveryDate ? getOrderCutoffDate(subscription.nextDeliveryDate) : null);

    res.json({
      status: 'success',
      data: {
        ...subscription,
        orderCutoffDate,
      },
    });
  };

  createSubscription = async (
    req: Request & { user?: { id: string } },
    res: Response,
  ): Promise<void> => {
    const userId = req.user!.id;
    const body = req.body as CreateSubscriptionInput;

    const subscription = await this.subscriptionService.createSubscription(userId, body);

    res.status(201).json({
      status: 'success',
      data: subscription,
      message: 'Subscription created successfully',
    });
  };

  skipWeek = async (req: Request & { user?: { id: string } }, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const subscriptionId = req.params.id;

    const subscription = await this.subscriptionService.skipWeek(subscriptionId, userId);

    res.json({
      status: 'success',
      data: subscription,
      message: 'Subscription skipped for the upcoming week',
    });
  };

  cancelSubscription = async (
    req: Request & { user?: { id: string } },
    res: Response,
  ): Promise<void> => {
    const userId = req.user!.id;
    const subscriptionId = req.params.id;

    await this.subscriptionService.cancelSubscription(subscriptionId, userId);

    res.json({
      status: 'success',
      message: 'Subscription cancelled successfully',
    });
  };

  updateItems = async (req: Request & { user?: { id: string } }, res: Response): Promise<void> => {
    const userId = req.user!.id;
    const subscriptionId = req.params.id;
    const body = req.body as UpdateSubscriptionItemsInput;

    const subscription = await this.subscriptionService.updateSubscriptionItems(
      subscriptionId,
      userId,
      body.items,
    );

    res.json({
      status: 'success',
      data: subscription,
      message: 'Subscription items updated successfully',
    });
  };
}
