import { db, Transaction } from '../db/connection';
import crypto from 'crypto';
import {
  verifyAndProcessOrderItems,
  isOrderPastCustomerCutoff,
  resolveCustomerNoteInput,
} from '../helpers/order.helper';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { IDistributorRepository } from '../interfaces/repositories/distributor.repository.interface';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { ISubscriptionRepository } from '../interfaces/repositories/subscription.repository.interface';
import { ISettingRepository } from '../interfaces/repositories/setting.repository.interface';
import { OrderUnavailableItem, OrderWithDetails } from '../entities';
import { StripeService } from './stripe.service';
import { NotificationService } from './notification.service';
import { ZipCodeService } from './zip_code.service';
import { CartService } from './cart.service';
import { ProductAvailabilityService, UNAVAILABLE_MESSAGES } from './product_availability.service';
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
    private readonly zipCodeService?: ZipCodeService,
    private readonly cartService?: CartService,
    private readonly availabilityService?: ProductAvailabilityService,
  ) {}

  public calculateDeliveryDate(inputDate?: string): Date {
    if (inputDate) {
      return new Date(inputDate);
    }
    const now = new Date();
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      hourCycle: 'h23',
    });

    const parts = formatter.formatToParts(now);
    const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';

    const weekdayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };

    const currentDay = weekdayMap[getPart('weekday')] ?? now.getDay();
    const currentHour = parseInt(getPart('hour'), 10) % 24;
    const year = parseInt(getPart('year'), 10);
    const month = parseInt(getPart('month'), 10) - 1;
    const day = parseInt(getPart('day'), 10);

    // Order deadline is Sunday 9:00 PM (21:00) America/New_York (Virginia time).
    // Deliveries take place on the Wednesday following the Sunday cutoff (+3 days).
    const daysUntilSunday = (7 - currentDay) % 7;
    const isPastSundayCutoff = currentDay === 0 && currentHour >= 21;
    const effectiveDaysUntilSunday = isPastSundayCutoff ? 7 : daysUntilSunday;

    return new Date(Date.UTC(year, month, day + effectiveDaysUntilSunday + 3));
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

  private async filterAvailableStandardItems(
    tx: Transaction,
    inputItems: {
      productId: string;
      quantity: number;
      frequency?: 'one_time' | 'weekly';
      preOrderInformation?: string | null;
    }[],
    preExcludedItems: OrderUnavailableItem[] = [],
  ): Promise<{
    validItems: {
      productId: string;
      quantity: number;
      frequency?: 'one_time' | 'weekly';
      preOrderInformation?: string | null;
    }[];
    unavailableItems: OrderUnavailableItem[];
  }> {
    if (!this.availabilityService) {
      return { validItems: inputItems, unavailableItems: preExcludedItems };
    }

    const productIds = inputItems.map((i) => i.productId);
    const availabilityMap = await this.availabilityService.evaluateProductsAvailability(
      productIds,
      tx,
    );
    const nowIso = new Date().toISOString();

    const validItems: typeof inputItems = [];
    const unavailableMap = new Map<string, OrderUnavailableItem>(
      preExcludedItems.map((u) => [u.productId, u]),
    );

    for (const oi of inputItems) {
      const avail = availabilityMap.get(oi.productId);
      if (!avail) {
        unavailableMap.set(oi.productId, {
          productId: oi.productId,
          name: 'Unavailable Product',
          merchandisingName: null,
          requestedQuantity: oi.quantity,
          availableQuantity: 0,
          reason: 'not_found',
          message: UNAVAILABLE_MESSAGES.product_disabled,
          disabled: true,
          excludedAt: nowIso,
        });
        continue;
      }

      if (!avail.isAvailable) {
        const reason = avail.reason || 'product_disabled';
        unavailableMap.set(oi.productId, {
          productId: oi.productId,
          name: avail.name,
          merchandisingName: avail.merchandisingName,
          requestedQuantity: oi.quantity,
          availableQuantity: avail.availableQuantity,
          reason,
          message: avail.message || UNAVAILABLE_MESSAGES[reason],
          disabled: true,
          excludedAt: nowIso,
        });
        continue;
      }

      if (avail.limitToInventory && oi.quantity > avail.availableQuantity) {
        throw new BadRequestError(
          `Only ${avail.availableQuantity} unit(s) of '${avail.name}' available in inventory`,
        );
      }

      validItems.push(oi);
    }

    if (validItems.length === 0) {
      const firstReason = Array.from(unavailableMap.values())[0]?.message;
      throw new BadRequestError(
        firstReason ||
          'All selected items are currently unavailable. Please review your cart and select alternative products.',
      );
    }

    return {
      validItems,
      unavailableItems: Array.from(unavailableMap.values()),
    };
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
      customerNotes?: string | null;
      deliveryNotes?: string | null;
      customerNote?: string | null;
      notes?: string | null;
      items: {
        productId: string;
        quantity: number;
        frequency?: 'one_time' | 'weekly';
        preOrderInformation?: string | null;
      }[];
      preExcludedUnavailableItems?: OrderUnavailableItem[];
    },
    externalTx?: Transaction,
  ): Promise<OrderWithDetails & { clientSecret?: string }> {
    const roleNameToLookup =
      user.role === 'system' ? (orderData.type === 'standard' ? 'customer' : 'admin') : user.role;
    const creatorRoleRecord = await this.roleRepository.findByName(roleNameToLookup);
    if (!creatorRoleRecord) throw new BadRequestError('Invalid creator role');

    const orderUserLinks: { userId: string; roleId: string }[] = [];
    orderUserLinks.push({ userId: user.id, roleId: creatorRoleRecord.id });

    const normalizedCustomerNotes = resolveCustomerNoteInput(orderData);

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
        const { totalPrice, deliveryFee, tax, verifiedItems } = await verifyAndProcessOrderItems(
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
            orderCode: `DISTORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            deliveryCode:
              orderData.deliveryCode ||
              `DEL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            totalPrice,
            tax,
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
        if (this.zipCodeService && customer.zipCode) {
          await this.zipCodeService.validateDeliveryZipCode(customer.zipCode);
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
        if (this.zipCodeService && customer?.role === 'customer' && customer.zipCode) {
          await this.zipCodeService.validateDeliveryZipCode(customer.zipCode);
        }
      }

      const deliveryDate = this.calculateDeliveryDate(orderData.deliveryDate);
      const { startOfWeek, endOfWeek } = getDeliveryWeekRange(deliveryDate);
      const { limit: weeklyLimit } = await resolveWeeklyOrderLimit(this.settingRepository);

      const exec = externalTx || db;
      const createdResult = await exec.transaction(async (tx: Transaction) => {
        // Safeguard: Check if an existing standard order already exists for this customer in this delivery week
        const existingOrder = await this.orderRepository.findStandardOrderByCustomerAndDateRange(
          customerId,
          startOfWeek,
          endOfWeek,
          tx,
        );

        if (existingOrder) {
          // If the order is already paid or actively in fulfillment, block duplicate creation
          if (existingOrder.paymentStatus === 'paid' || existingOrder.status !== 'requested') {
            throw new BadRequestError(
              `You already have an active order (${existingOrder.orderCode}) for this delivery date.`,
            );
          }

          const { validItems, unavailableItems } = await this.filterAvailableStandardItems(
            tx,
            orderData.items,
            orderData.preExcludedUnavailableItems,
          );

          // Order is in 'requested' status and unpaid: reuse and update it instead of spawning a ghost duplicate!
          const { totalPrice, deliveryFee, tax, verifiedItems } = await verifyAndProcessOrderItems(
            tx,
            validItems,
            'standard',
          );

          const mergedUnavailableMap = new Map<string, OrderUnavailableItem>(
            (existingOrder.unavailableItems || []).map((u) => [u.productId, u]),
          );
          for (const u of unavailableItems) {
            mergedUnavailableMap.set(u.productId, u);
          }
          // If an item became available and is now in validItems, remove it from unavailableItems
          for (const v of validItems) {
            mergedUnavailableMap.delete(v.productId);
          }

          const updated = await this.orderRepository.edit(
            existingOrder.id,
            {
              totalPrice,
              tax,
              deliveryFee,
              deliveryDate,
              items: verifiedItems,
              unavailableItems: Array.from(mergedUnavailableMap.values()),
              deliveryCode: orderData.deliveryCode || existingOrder.deliveryCode || undefined,
              ...(normalizedCustomerNotes !== undefined
                ? { customerNotes: normalizedCustomerNotes }
                : {}),
            },
            user.id,
            creatorRoleRecord.id,
            tx,
          );

          return { order: updated || existingOrder, isExisting: true };
        }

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

        const { validItems, unavailableItems } = await this.filterAvailableStandardItems(
          tx,
          orderData.items,
          orderData.preExcludedUnavailableItems,
        );

        const { totalPrice, deliveryFee, tax, verifiedItems } = await verifyAndProcessOrderItems(
          tx,
          validItems,
          'standard',
        );
        const newOrder = await this.orderRepository.create(
          {
            type: 'standard',
            deliveryDate,
            orderCode: `CUSTORD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            deliveryCode:
              orderData.deliveryCode ||
              `DEL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
            totalPrice,
            tax,
            deliveryFee,
            ...(normalizedCustomerNotes !== undefined
              ? { customerNotes: normalizedCustomerNotes }
              : {}),
            unavailableItems,
          },
          verifiedItems,
          orderUserLinks,
          tx,
        );

        return { order: newOrder, isExisting: false };
      });

      const targetOrder = createdResult.order;

      try {
        const isPastCutoff = isOrderPastCustomerCutoff(targetOrder.deliveryDate);
        let clientSecret: string | undefined;

        if (createdResult.isExisting && targetOrder.stripePaymentIntentId) {
          try {
            const totalWithTaxAndDelivery =
              targetOrder.totalPrice + (targetOrder.tax || 0) + (targetOrder.deliveryFee || 0);
            const pi = await this.stripeService.updatePaymentIntentAmount(
              targetOrder.stripePaymentIntentId,
              totalWithTaxAndDelivery,
            );
            clientSecret = pi.client_secret || undefined;
          } catch (updateErr) {
            logger.warn(
              `Failed to update existing Stripe intent ${targetOrder.stripePaymentIntentId}: ${(updateErr as Error).message}. Will create a new one.`,
            );
          }
        }

        if (!clientSecret) {
          const {
            clientSecret: newSecret,
            intentId,
            status,
          } = await this.stripeService.createPaymentIntent(targetOrder, {
            autoConfirm: isPastCutoff,
          });
          clientSecret = newSecret;
          await this.orderRepository.updateStripeIntentId(targetOrder.id, intentId, externalTx);

          if (status === 'succeeded') {
            await this.orderRepository.update(
              targetOrder.id,
              { paymentStatus: 'paid' },
              undefined,
              undefined,
              externalTx,
            );
            targetOrder.paymentStatus = 'paid';
          }
        }

        await this.handleWeeklyItems(
          customerId,
          targetOrder.items,
          'standard',
          undefined,
          targetOrder.deliveryDate,
          externalTx,
        );

        // Simulate Quickbooks sync for standard order invoice as well (for QA testing)
        if (!targetOrder.quickbooksInvoiceId) {
          const fakeQbId = `QB-INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
          await this.orderRepository.updateQuickbooksInvoiceId(
            targetOrder.id,
            fakeQbId,
            externalTx,
          );
          targetOrder.quickbooksInvoiceId = fakeQbId;
        }

        // Clear ordered & excluded items from customer's cart after order creation
        if (this.cartService && user.role !== 'system') {
          const orderedAndExcludedIds = [
            ...targetOrder.items.map((i) => i.productId),
            ...(targetOrder.unavailableItems || []).map((u) => u.productId),
          ];
          await this.cartService.clearPurchasedProductsFromCart(
            customerId,
            orderedAndExcludedIds,
            externalTx,
          );
        }

        return {
          ...targetOrder,
          clientSecret,
        };
      } catch (stripeError) {
        logger.error(`Stripe intent creation failed: ${(stripeError as Error).message}`);
        if (!externalTx && !createdResult.isExisting) {
          await this.orderRepository.update(targetOrder.id, {
            status: 'cancelled',
            paymentStatus: 'failed',
            cancelledAt: new Date(),
          });
        }
        throw new BadRequestError(`Payment failed: ${(stripeError as Error).message}`);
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
