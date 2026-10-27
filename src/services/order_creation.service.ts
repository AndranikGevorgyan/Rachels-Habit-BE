import { db, Transaction } from '../db/connection';
import crypto from 'crypto';
import { verifyAndProcessOrderItems } from '../helpers/order.helper';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { IDistributorRepository } from '../interfaces/repositories/distributor.repository.interface';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { ISubscriptionRepository } from '../interfaces/repositories/subscription.repository.interface';
import { ISettingRepository } from '../interfaces/repositories/setting.repository.interface';
import { OrderWithDetails } from '../entities';
import { StripeService } from './stripe.service';
import { NotificationService } from './notification.service';
import { ForbiddenError, NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { logger } from '../shared/logger';
import { getDeliveryWeekRange, resolveWeeklyOrderLimit } from '../utils/date.util';

export class OrderCreationService {
  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly userRepository: IUserRepository,
    private readonly distributorRepository: IDistributorRepository,
    private readonly roleRepository: IRoleRepository,
    private readonly stripeService: StripeService,
    private readonly notificationService: NotificationService,
    private readonly subscriptionRepository: ISubscriptionRepository,
    private readonly settingRepository: ISettingRepository,
  ) {}

  public calculateDeliveryDate(inputDate?: string): Date {
    if (inputDate) {
      return new Date(inputDate);
    }
    const deliveryDate = new Date();
    const currentDay = deliveryDate.getDay();
    const daysUntilSaturday = (6 - currentDay + 7) % 7;
    const effectiveDaysUntilSaturday = daysUntilSaturday === 0 ? 7 : daysUntilSaturday;
    deliveryDate.setDate(deliveryDate.getDate() + effectiveDaysUntilSaturday + 4);
    deliveryDate.setHours(0, 0, 0, 0);
    return deliveryDate;
  }

  public calculateDistributorDeliveryDate(schedule: unknown, inputDate?: string): Date {
    const daysOfWeek = [
      'Sunday',
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
    ];

    // Parse schedule
    let parsedSchedule: { day: string; time: string }[] = [];
    if (Array.isArray(schedule)) {
      parsedSchedule = schedule as { day: string; time: string }[];
    }

    if (inputDate) {
      const parsedDate = new Date(inputDate);
      if (isNaN(parsedDate.getTime())) {
        throw new BadRequestError('Invalid delivery date provided');
      }

      if (parsedSchedule.length > 0) {
        const dayName = daysOfWeek[parsedDate.getDay()];
        const isValidDay = parsedSchedule.some(
          (s) => s.day.toLowerCase() === dayName.toLowerCase(),
        );
        if (!isValidDay) {
          const allowedDays = Array.from(new Set(parsedSchedule.map((s) => s.day))).join(', ');
          throw new BadRequestError(
            `Delivery date must fall on a configured delivery day: ${allowedDays}`,
          );
        }
      }
      return parsedDate;
    }

    if (parsedSchedule.length === 0) {
      // Fallback if no schedule is configured
      return this.calculateDeliveryDate();
    }

    const now = new Date();
    const currentDayIdx = now.getDay();

    let daysToAdd = 7;

    for (const slot of parsedSchedule) {
      const slotDayIdx = daysOfWeek.findIndex((d) => d.toLowerCase() === slot.day.toLowerCase());
      if (slotDayIdx !== -1) {
        let diff = slotDayIdx - currentDayIdx;
        if (diff <= 0) {
          diff += 7; // next week
        }
        if (diff < daysToAdd) {
          daysToAdd = diff;
        }
      }
    }

    const nextDelivery = new Date(now);
    nextDelivery.setDate(now.getDate() + daysToAdd);
    nextDelivery.setHours(0, 0, 0, 0);
    return nextDelivery;
  }

  async createOrder(
    user: { id: string; role: string; permissions?: string[] },
    orderData: {
      type: 'standard' | 'distributor';
      customerId?: string;
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      deliveryDate?: string;
      deliveryCode?: string;
      items: { productId: string; quantity: number; frequency?: 'one_time' | 'weekly' }[];
    },
    externalTx?: Transaction,
  ): Promise<OrderWithDetails & { clientSecret?: string }> {
    const roleNameToLookup =
      user.role === 'system' ? (orderData.type === 'standard' ? 'customer' : 'admin') : user.role;
    const creatorRoleRecord = await this.roleRepository.findByName(roleNameToLookup);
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

      const distributor = await this.distributorRepository.findById(orderData.distributorId);
      if (!distributor) {
        throw new NotFoundError(`Distributor with ID ${orderData.distributorId} not found`);
      }

      // Link any users associated with this distributor
      const distUsersResult = await this.userRepository.findAll(1, 100, {
        distributorId: orderData.distributorId,
      });
      for (const du of distUsersResult.data) {
        orderUserLinks.push({ userId: du.id, roleId: du.roleId });
      }

      const deliveryDate = this.calculateDistributorDeliveryDate(
        distributor.deliverySchedule,
        orderData.deliveryDate,
      );

      const exec = externalTx || db;
      const created = await exec.transaction(async (tx: Transaction) => {
        const { totalPrice, deliveryFee, verifiedItems } = await verifyAndProcessOrderItems(
          tx,
          orderData.items,
          'distributor',
        );
        return await this.orderRepository.create(
          {
            type: 'distributor',
            distributorId: orderData.distributorId,
            communicationChannel: orderData.communicationChannel,
            deliveryDate,
            orderCode: `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            deliveryCode:
              orderData.deliveryCode ||
              `DEL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            totalPrice,
            deliveryFee,
          },
          verifiedItems,
          orderUserLinks,
          tx,
        );
      });

      // Set fallback Quickbooks PO ID before async QuickBooks sync so real QB ID (if connected) can overwrite it without racing
      const fakeQbId = `QB-PO-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      await this.orderRepository.updateQuickbooksInvoiceId(created.id, fakeQbId, externalTx);
      created.quickbooksInvoiceId = fakeQbId;

      this.notificationService.sendOrderToDistributor(created);

      await this.handleWeeklyItems(
        user.id,
        created.items,
        'distributor',
        orderData.distributorId,
        created.deliveryDate,
        externalTx,
      );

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
      const { startOfWeek, endOfWeek } = getDeliveryWeekRange(deliveryDate);
      const { limit: weeklyLimit } = await resolveWeeklyOrderLimit(this.settingRepository);

      const exec = externalTx || db;
      const created = await exec.transaction(async (tx: Transaction) => {
        const currentCount = await this.orderRepository.countStandardOrdersInDateRange(
          startOfWeek,
          endOfWeek,
          tx,
        );
        if (currentCount >= weeklyLimit) {
          throw new BadRequestError(
            `Weekly order capacity reached (limit: ${weeklyLimit}). We cannot accept more orders for the delivery week of ${startOfWeek.toISOString().split('T')[0]}.`,
          );
        }

        const { totalPrice, deliveryFee, verifiedItems } = await verifyAndProcessOrderItems(
          tx,
          orderData.items,
          'standard',
        );
        return await this.orderRepository.create(
          {
            type: 'standard',
            deliveryDate,
            orderCode: `ORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            deliveryCode:
              orderData.deliveryCode ||
              `DEL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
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
        await this.orderRepository.updateStripeIntentId(created.id, intentId, externalTx);

        await this.handleWeeklyItems(
          customerId,
          created.items,
          'standard',
          undefined,
          created.deliveryDate,
          externalTx,
        );

        // Simulate Quickbooks sync for standard order invoice as well (for QA testing)
        const fakeQbId = `QB-INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        await this.orderRepository.updateQuickbooksInvoiceId(created.id, fakeQbId, externalTx);
        created.quickbooksInvoiceId = fakeQbId;

        return {
          ...created,
          clientSecret,
        };
      } catch (stripeError) {
        logger.error(`Stripe intent creation failed: ${(stripeError as Error).message}`);
        if (!externalTx) {
          await this.orderRepository.update(created.id, { status: 'cancelled' });
        }
        throw new BadRequestError('Payment initialization failed. Order cancelled.');
      }
    }
  }

  private async handleWeeklyItems(
    userId: string,
    items: {
      productId: string;
      quantity: number;
      frequency?: string;
      price?: number;
      cost?: number;
    }[],
    type: 'standard' | 'distributor',
    distributorId?: string,
    deliveryDate?: Date,
    tx?: Transaction,
  ) {
    const weeklyItems = items.filter((i) => i.frequency === 'weekly');
    if (weeklyItems.length === 0) return;

    // Default next delivery date is current order's delivery date + 7 days
    const nextDeliveryDate = deliveryDate ? new Date(deliveryDate) : this.calculateDeliveryDate();
    nextDeliveryDate.setDate(nextDeliveryDate.getDate() + 7);

    const activeSub = await this.subscriptionRepository.findActiveByUserId(userId, tx);

    const itemsForSub = weeklyItems.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      price: item.price || 0,
      cost: item.cost || 0,
    }));

    if (activeSub) {
      await this.subscriptionRepository.updateItems(activeSub.id, itemsForSub, tx);
    } else {
      await this.subscriptionRepository.create(
        {
          userId,
          distributorId: distributorId || null,
          type,
          communicationChannel: null, // Optional for standards
          status: 'active',
          nextDeliveryDate,
        },
        itemsForSub,
        tx,
      );
    }
  }
}
