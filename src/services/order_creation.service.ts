import { db } from '../db/connection';
import { verifyAndProcessOrderItems } from '../helpers/order.helper';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { IDistributorRepository } from '../interfaces/repositories/distributor.repository.interface';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { OrderWithDetails } from '../entities';
import { StripeService } from './stripe.service';
import { NotificationService } from './notification.service';
import { ForbiddenError, NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { logger } from '../shared/logger';

export class OrderCreationService {
  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly userRepository: IUserRepository,
    private readonly distributorRepository: IDistributorRepository,
    private readonly roleRepository: IRoleRepository,
    private readonly stripeService: StripeService,
    private readonly notificationService: NotificationService,
  ) {}

  public calculateDeliveryDate(inputDate?: string): Date {
    if (inputDate) {
      return new Date(inputDate);
    }
    const deliveryDate = new Date();
    const currentDay = deliveryDate.getDay();
    const daysUntilSaturday = (6 - currentDay + 7) % 7;
    // Fix: If today is Saturday, we should probably target the NEXT Saturday's delivery cycle.
    // If daysUntilSaturday is 0, we add 7 to get to next Saturday.
    const effectiveDaysUntilSaturday = daysUntilSaturday === 0 ? 7 : daysUntilSaturday;
    deliveryDate.setDate(deliveryDate.getDate() + effectiveDaysUntilSaturday + 4);
    deliveryDate.setHours(0, 0, 0, 0);
    return deliveryDate;
  }

  async createOrder(
    user: { id: string; role: string; permissions?: string[] },
    orderData: {
      type: 'standard' | 'distributor';
      customerId?: string;
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      deliveryDate?: string;
      items: { productId: string; quantity: number }[];
    },
  ): Promise<OrderWithDetails & { clientSecret?: string }> {
    const creatorRoleRecord = await this.roleRepository.findByName(user.role);
    if (!creatorRoleRecord) throw new BadRequestError('Invalid creator role');

    const orderUserLinks: { userId: string; roleId: string }[] = [];
    orderUserLinks.push({ userId: user.id, roleId: creatorRoleRecord.id });

    if (orderData.type === 'distributor') {
      if (!user.permissions?.includes('manage:orders')) {
        throw new ForbiddenError(
          'Only users with manage:orders permission can place distributor orders',
        );
      }
      if (!orderData.distributorId) {
        throw new BadRequestError('Distributor ID is required for distributor orders');
      }
      if (!orderData.communicationChannel) {
        throw new BadRequestError(
          'Communication channel (quickbooks) is required for distributor orders',
        );
      }

      const distributor = await this.distributorRepository.findById(orderData.distributorId);
      if (!distributor) {
        throw new NotFoundError(`Distributor with ID ${orderData.distributorId} not found`);
      }

      const deliveryDate = this.calculateDeliveryDate(orderData.deliveryDate);

      const created = await db.transaction(async (tx) => {
        const { totalPrice, deliveryFee, verifiedItems } = await verifyAndProcessOrderItems(
          tx,
          orderData.items,
          'distributor',
          true,
        );
        return await this.orderRepository.create(
          {
            type: 'distributor',
            distributorId: orderData.distributorId,
            communicationChannel: orderData.communicationChannel,
            deliveryDate,
            totalPrice,
            deliveryFee,
          },
          verifiedItems,
          orderUserLinks,
          tx,
        );
      });

      this.notificationService.sendOrderToDistributor(created);

      return created;
    } else {
      const customerId = orderData.customerId || user.id;

      if (customerId !== user.id) {
        const customer = await this.userRepository.findById(customerId);
        if (!customer) {
          throw new NotFoundError(`Customer with ID ${customerId} not found`);
        }
        if (customer.role !== 'customer') {
          throw new BadRequestError('Only customers can have standard orders');
        }
        const custRole = await this.roleRepository.findByName('customer');
        if (custRole) {
          orderUserLinks.push({ userId: customerId, roleId: custRole.id });
        }
      } else {
        const customer = await this.userRepository.findById(customerId);
        if (
          customer &&
          customer.role !== 'customer' &&
          !user.permissions?.includes('manage:orders')
        ) {
          throw new BadRequestError(
            'Only customers or users with manage:orders permission can have standard orders',
          );
        }
      }

      const deliveryDate = this.calculateDeliveryDate(orderData.deliveryDate);

      const created = await db.transaction(async (tx) => {
        const { totalPrice, deliveryFee, verifiedItems } = await verifyAndProcessOrderItems(
          tx,
          orderData.items,
          'standard',
          true,
        );
        return await this.orderRepository.create(
          {
            type: 'standard',
            deliveryDate,
            totalPrice,
            deliveryFee,
          },
          verifiedItems,
          orderUserLinks,
          tx,
        );
      });

      try {
        const { clientSecret, intentId } =
          await this.stripeService.createBankTransferIntent(created);
        await this.orderRepository.updateStripeIntentId(created.id, intentId);

        return {
          ...created,
          clientSecret,
        };
      } catch (stripeError) {
        logger.error(`Stripe intent creation failed: ${(stripeError as Error).message}`);
        await this.orderRepository.update(created.id, { status: 'cancelled' });
        throw new BadRequestError('Payment initialization failed. Order cancelled.');
      }
    }
  }
}
