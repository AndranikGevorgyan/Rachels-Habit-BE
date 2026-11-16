import { db } from '../db/connection';
import { adjustStockForStatusChange } from '../helpers/stock.helper';
import {
  verifyAndProcessOrderItems,
  validateOrderEditable,
  isOrderPastCustomerCutoff,
  getOrderCutoffDate,
  getUpcomingCutoffDate,
} from '../helpers/order.helper';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IDistributorRepository } from '../interfaces/repositories/distributor.repository.interface';
import { ForbiddenError, NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { OrderWithDetails, orders, orderUsers, users, roles } from '../entities';
import { notificationRules } from '../entities/notification_rule.entity';
import { userNotifications } from '../entities/user_notification.entity';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { NotificationService } from './notification.service';
import { ScheduledNotificationService } from './scheduled_notification.service';
import { StripeService } from './stripe.service';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { logger } from '../shared/logger';
import {
  OrderStatus,
  STANDARD_ORDER_TRANSITIONS,
  DISTRIBUTOR_ORDER_TRANSITIONS,
  BUSINESS_RULES,
} from '../shared/constants';
import { eq, and, lt, lte, gte, or, sql, ne, isNotNull } from 'drizzle-orm';
import crypto from 'crypto';

import { ISubscriptionRepository } from '../interfaces/repositories/subscription.repository.interface';
import { ISettingRepository } from '../interfaces/repositories/setting.repository.interface';
import { ICoolerRepository } from '../interfaces/repositories/cooler.repository.interface';
import {
  getDeliveryWeekRange,
  resolveWeeklyOrderLimit,
  calculateExpectedDistributorDeliveryDate,
} from '../utils/date.util';

export class OrderService {
  private isProcessingCutoffOrders = false;

  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly distributorRepository: IDistributorRepository,
    private readonly notificationService: NotificationService,
    private readonly roleRepository: IRoleRepository,
    private readonly cacheService: ICacheService,
    private readonly subscriptionRepository?: ISubscriptionRepository,
    private readonly scheduledNotificationService?: ScheduledNotificationService,
    private readonly settingRepository?: ISettingRepository,
    private readonly coolerRepository?: ICoolerRepository,
    private readonly stripeService?: StripeService,
  ) {}

  private formatOrderForCustomer(order: OrderWithDetails): OrderWithDetails {
    if (order.status === 'requested' && isOrderPastCustomerCutoff(order.deliveryDate)) {
      const hasWeeklyItems = order.items.some((i) => i.frequency === 'weekly');
      if (hasWeeklyItems && order.totalPrice < BUSINESS_RULES.MIN_STANDARD_ORDER_SUBTOTAL_CENTS) {
        return {
          ...order,
          status: 'cancelled',
        };
      }
      return {
        ...order,
        status: 'packing',
      };
    }
    return order;
  }

  async getOrdersForUser(
    user: { id: string; role: string; permissions?: string[] },
    filters: {
      category?: string;
      status?: string;
      page?: number;
      limit?: number;
      type?: 'standard' | 'distributor';
      deliveryDate?: string;
      active?: boolean;
      pendingStorage?: boolean;
      packerId?: string;
      search?: string;
      orderCode?: string;
      deliveryCode?: string;
      customerCode?: string;
      userCode?: string;
      itemCode?: string;
      distributorCode?: string;
    },
  ): Promise<{ data: OrderWithDetails[]; total: number }> {
    let result: { data: OrderWithDetails[]; total: number };
    if (!user.permissions?.includes('manage:orders')) {
      result = await this.orderRepository.findAll({ ...filters, userId: user.id });
    } else {
      result = await this.orderRepository.findAll(filters);
    }

    if (user.role === 'customer') {
      return {
        data: result.data.map((o) => this.formatOrderForCustomer(o)),
        total: result.total,
      };
    }

    return result;
  }

  async getOrderById(
    orderId: string,
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails> {
    const cacheKey = `order:${orderId}`;
    let order: OrderWithDetails | null = null;

    try {
      const cachedOrder = await this.cacheService.get(cacheKey);
      if (cachedOrder) {
        const dateReviver = (_key: string, value: unknown) => {
          if (
            typeof value === 'string' &&
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value)
          ) {
            return new Date(value);
          }
          return value;
        };
        order = JSON.parse(cachedOrder, dateReviver) as OrderWithDetails;
      }
    } catch (err) {
      logger.warn(`Redis read failed for key ${cacheKey}: ${(err as Error).message}`);
    }

    if (!order) {
      order = await this.orderRepository.findById(orderId);
      if (!order) {
        throw new NotFoundError(`Order with ID ${orderId} not found`);
      }
      try {
        await this.cacheService.set(cacheKey, JSON.stringify(order), { EX: 300 }); // 5 minutes TTL
      } catch (err) {
        logger.warn(`Redis write failed for key ${cacheKey}: ${(err as Error).message}`);
      }
    }

    if (!user.permissions?.includes('manage:orders')) {
      const isLinked = order.users.some((u) => u.id === user.id);
      if (!isLinked) {
        throw new ForbiddenError('You do not have permission to access this order');
      }
    }

    if (user.role === 'customer') {
      return this.formatOrderForCustomer(order);
    }

    return order;
  }

  async getOrderUsers(
    orderId: string,
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails['users']> {
    const usersList = await this.orderRepository.findOrderUsers(orderId);
    if (!usersList) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    if (!user.permissions?.includes('manage:orders')) {
      const isLinked = usersList.some((u) => u.id === user.id);
      if (!isLinked) {
        throw new ForbiddenError('You do not have permission to access this order');
      }
    }

    return usersList;
  }

  async assignOrder(orderId: string, staffId: string): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    const driverRole = await this.roleRepository.findByCode('RL-DRVR');
    if (!driverRole) throw new BadRequestError('Driver role not found');

    const updated = await this.orderRepository.edit(
      orderId,
      { orderUserLinks: [{ userId: staffId, roleId: driverRole.id }] },
      staffId,
      driverRole.id,
    );

    try {
      await this.cacheService.del(`order:${orderId}`);
    } catch (err) {
      logger.warn(`Redis delete failed for order ${orderId}: ${(err as Error).message}`);
    }

    return updated;
  }

  async updateStatus(
    orderId: string,
    status: OrderStatus,
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    // Validate status transition unless user has manage:orders permission
    const transitions =
      order.type === 'distributor' ? DISTRIBUTOR_ORDER_TRANSITIONS : STANDARD_ORDER_TRANSITIONS;
    const allowedNextStatuses = transitions[order.status as OrderStatus] || [];
    const isAdmin = user.permissions?.includes('manage:orders');

    if (!allowedNextStatuses.includes(status) && !isAdmin) {
      throw new BadRequestError(
        `Invalid status transition: '${order.status}' → '${status}'. Allowed: ${allowedNextStatuses.join(', ') || 'none'}`,
      );
    }

    const isLinked = order.users.some((u) => u.id === user.id);

    if (order.type === 'distributor') {
      if (!user.permissions?.includes('manage:orders')) {
        throw new ForbiddenError(
          'Only users with manage:orders permission can update distributor orders status',
        );
      }
    } else {
      if (!user.permissions?.includes('manage:orders')) {
        if (!isLinked && !user.permissions?.includes('update:order_status')) {
          throw new ForbiddenError('You do not have permission to update this order');
        }

        if (user.role === 'customer') {
          // Customers can only transition their own requested order to cancelled status
          if (status !== 'cancelled') {
            throw new ForbiddenError('Customers can only transition orders to cancelled status');
          }

          if (order.status !== 'requested') {
            throw new BadRequestError('Only requested orders can be cancelled');
          }

          validateOrderEditable(order.deliveryDate, 'cancelled');
        } else if (user.role === 'driver') {
          const allowedDriverStatuses = ['on_route', 'delivered'];
          if (!allowedDriverStatuses.includes(status)) {
            throw new BadRequestError('Drivers can only update status to on_route or delivered');
          }
        } else if (user.permissions?.includes('update:order_status')) {
          if (status === 'cancelled') {
            validateOrderEditable(order.deliveryDate, 'cancelled');
          }
        } else {
          // Fallback to basic access (cancel own pending order)
          if (status !== 'cancelled') {
            throw new ForbiddenError('Basic users can only transition orders to cancelled status');
          }

          if (order.status !== 'requested') {
            throw new BadRequestError('Only requested orders can be cancelled');
          }

          validateOrderEditable(order.deliveryDate, 'cancelled');
        }
      }
    }

    const roleRecord = await this.roleRepository.findByName(user.role);
    if (!roleRecord) throw new BadRequestError('Invalid role');

    const updated = await db.transaction(async (tx) => {
      let deliveryCode: string | undefined;

      const updatePayload: Parameters<typeof this.orderRepository.update>[1] = {
        status,
        deliveryCode,
      };

      if (status === 'cancelled' && order.stripePaymentIntentId && this.stripeService) {
        if (order.paymentStatus === 'paid') {
          try {
            await this.stripeService.refundPayment(
              order.stripePaymentIntentId,
              'requested_by_customer',
            );
            updatePayload.paymentStatus = 'refunded';
            logger.info(`Automatically refunded paid order ${orderId} in Stripe.`);
          } catch (refundErr) {
            logger.error(`Failed to auto-refund order ${orderId}: ${(refundErr as Error).message}`);
          }
        } else if (order.paymentStatus === 'unpaid') {
          try {
            await this.stripeService.cancelPaymentIntent(
              order.stripePaymentIntentId,
              'requested_by_customer',
            );
            updatePayload.paymentStatus = 'cancelled';
            logger.info(
              `Automatically cancelled pending Stripe PaymentIntent for order ${orderId}.`,
            );
          } catch (cancelErr) {
            logger.warn(
              `Could not cancel pending PaymentIntent for order ${orderId}: ${(cancelErr as Error).message}`,
            );
          }
        }
      }

      if (order.status !== status) {
        const itemsList = order.items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
        }));
        await adjustStockForStatusChange(tx, order.type, order.status, status, itemsList, orderId);

        if (status === 'packing' && !order.packerId) {
          throw new BadRequestError(
            `Cannot transition order to 'packing' without assigning a packer first`,
          );
        }

        if (status === 'delivered') {
          // Generate a 6-character alphanumeric delivery code
          updatePayload.deliveryCode = Math.random().toString(36).substring(2, 8).toUpperCase();
          updatePayload.receivedAt = new Date();
          updatePayload.validatedAt = new Date();
        }

        const statusDateFieldMap: Partial<
          Record<OrderStatus, keyof Parameters<typeof this.orderRepository.update>[1]>
        > = {
          packing: 'packingStartedAt',
          cooler_ready: 'coolerReadyAt',
          loaded: 'loadedAt',
          on_route: 'onRouteAt',
          delivered: 'deliveredAt',
          cooler_pickup: 'coolerPickedUpAt',
          return: 'returnedAt',
          cancelled: 'cancelledAt',
          archived: 'archivedAt',
        };

        const fieldName = statusDateFieldMap[status];
        if (fieldName) {
          // eslint-disable-next-line @typescript-eslint/ban-ts-comment
          // @ts-ignore - dynamic assignment to strict type
          updatePayload[fieldName] = new Date();
        }
      }

      return await this.orderRepository.update(orderId, updatePayload, user.id, roleRecord.id, tx);
    });

    try {
      await this.cacheService.del(`order:${orderId}`);
    } catch (err) {
      logger.warn(`Redis delete failed for order ${orderId}: ${(err as Error).message}`);
    }

    if (this.coolerRepository && updated) {
      const coolerIds = new Set<string>();
      if (updated.coolerId) coolerIds.add(updated.coolerId);
      for (const item of updated.items || []) {
        if (item.coolerId) coolerIds.add(item.coolerId);
      }

      if (coolerIds.size > 0) {
        let targetCoolerStatus: 'IN_USE' | 'READY_TO_PICK_UP' | 'PICKED_UP' | null = null;
        if (status === 'delivered') {
          targetCoolerStatus = 'READY_TO_PICK_UP';
        } else if (
          status === 'cooler_pickup' ||
          status === 'return' ||
          status === 'cancelled' ||
          status === 'archived'
        ) {
          targetCoolerStatus = 'PICKED_UP';
        } else if (
          status === 'cooler_ready' ||
          status === 'loaded' ||
          status === 'on_route' ||
          status === 'packing'
        ) {
          targetCoolerStatus = 'IN_USE';
        }

        if (targetCoolerStatus) {
          for (const cId of coolerIds) {
            try {
              await this.coolerRepository.updateStatus(cId, targetCoolerStatus);
            } catch (err) {
              logger.warn(`Failed to update cooler ${cId} status: ${(err as Error).message}`);
            }
          }
        }
      }
    }

    if (user.role === 'customer' && updated) {
      return this.formatOrderForCustomer(updated);
    }

    return updated;
  }

  async editOrder(
    orderId: string,
    updateData: {
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      status?: OrderStatus;
      deliveryDate?: string;
      deliveryCode?: string;
      items?: { productId: string; quantity: number; frequency?: 'one_time' | 'weekly' }[];
    },
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    const isLinked = order.users.some((u) => u.id === user.id);

    if (order.status === 'delivered') {
      throw new BadRequestError('Delivered distributor orders cannot be edited');
    }

    if (order.type === 'distributor') {
      if (!user.permissions?.includes('manage:orders')) {
        throw new ForbiddenError('Only users with manage:orders can edit distributor orders');
      }
    } else {
      if (!user.permissions?.includes('manage:orders')) {
        if (!isLinked) {
          throw new ForbiddenError('You do not have permission to edit this order');
        }
        if (order.status !== 'requested') {
          throw new BadRequestError('Only requested standard orders can be edited by customers');
        }
        if (order.paymentStatus === 'paid') {
          throw new BadRequestError('Paid orders cannot be edited by customers');
        }

        validateOrderEditable(order.deliveryDate, 'edited');
      }
    }
    const orderUserLinks: { userId: string; roleId: string }[] | undefined = undefined;

    if (updateData.distributorId) {
      const distributor = await this.distributorRepository.findById(updateData.distributorId);
      if (!distributor) {
        throw new NotFoundError(`Distributor with ID ${updateData.distributorId} not found`);
      }
    }

    const roleRecord = await this.roleRepository.findByName(user.role);
    if (!roleRecord) throw new BadRequestError('Invalid role');

    const updated = await db.transaction(async (tx) => {
      let totalPrice: number | undefined;
      let tax: number | undefined;
      let deliveryFee: number | undefined;
      let finalItems:
        | {
            productId: string;
            quantity: number;
            price?: number;
            cost?: number;
            frequency?: 'one_time' | 'weekly';
          }[]
        | undefined;

      if (updateData.items !== undefined) {
        const result = await verifyAndProcessOrderItems(tx, updateData.items, order.type);
        totalPrice = result.totalPrice;
        tax = result.tax;
        deliveryFee = result.deliveryFee;
        finalItems = result.verifiedItems;
      }

      let deliveryCode = updateData.deliveryCode;
      let parsedDeliveryDate: Date | undefined;
      if (updateData.deliveryDate) {
        parsedDeliveryDate = new Date(updateData.deliveryDate);
        if (isNaN(parsedDeliveryDate.getTime())) {
          throw new BadRequestError('Invalid deliveryDate provided');
        }
      }

      if (updateData.status === 'delivered' && order.status !== 'delivered') {
        deliveryCode =
          deliveryCode ||
          (order.type === 'distributor'
            ? `DLV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
            : Math.random().toString(36).substring(2, 8).toUpperCase());
      }

      const res = await this.orderRepository.edit(
        orderId,
        {
          ...updateData,
          deliveryDate: parsedDeliveryDate,
          orderUserLinks,
          totalPrice,
          tax,
          deliveryFee,
          deliveryCode,
          items: finalItems,
        },
        user.id,
        roleRecord.id,
        tx,
      );

      if (
        totalPrice !== undefined &&
        order.stripePaymentIntentId &&
        order.paymentStatus === 'unpaid' &&
        this.stripeService
      ) {
        try {
          const effectiveTax = tax !== undefined ? tax : order.tax || 0;
          const effectiveDeliveryFee =
            deliveryFee !== undefined ? deliveryFee : order.deliveryFee || 0;
          const totalWithTaxAndDelivery = totalPrice + effectiveTax + effectiveDeliveryFee;
          await this.stripeService.updatePaymentIntentAmount(
            order.stripePaymentIntentId,
            totalWithTaxAndDelivery,
          );
        } catch (err) {
          logger.warn(
            `Could not update Stripe intent amount for edited order ${orderId}: ${(err as Error).message}`,
          );
        }
      }

      if (updateData.status && updateData.status !== order.status) {
        const itemsToAdjust =
          finalItems || order.items.map((i) => ({ productId: i.productId, quantity: i.quantity }));
        await adjustStockForStatusChange(
          tx,
          order.type,
          order.status,
          updateData.status,
          itemsToAdjust,
          orderId,
        );
      }

      return res;
    });

    try {
      await this.cacheService.del(`order:${orderId}`);
    } catch (err) {
      logger.warn(`Redis delete failed for order ${orderId}: ${(err as Error).message}`);
    }

    if (this.coolerRepository && updated) {
      const coolerIds = new Set<string>();
      if (updated.coolerId) coolerIds.add(updated.coolerId);
      for (const item of updated.items || []) {
        if (item.coolerId) coolerIds.add(item.coolerId);
      }

      if (coolerIds.size > 0) {
        let targetCoolerStatus: 'IN_USE' | 'READY_TO_PICK_UP' | 'PICKED_UP' | null = null;
        if (status === 'delivered') {
          targetCoolerStatus = 'READY_TO_PICK_UP';
        } else if (
          status === 'cooler_pickup' ||
          status === 'return' ||
          status === 'cancelled' ||
          status === 'archived'
        ) {
          targetCoolerStatus = 'PICKED_UP';
        } else if (
          status === 'cooler_ready' ||
          status === 'loaded' ||
          status === 'on_route' ||
          status === 'packing'
        ) {
          targetCoolerStatus = 'IN_USE';
        }

        if (targetCoolerStatus) {
          for (const cId of coolerIds) {
            try {
              await this.coolerRepository.updateStatus(cId, targetCoolerStatus);
            } catch (err) {
              logger.warn(`Failed to update cooler ${cId} status: ${(err as Error).message}`);
            }
          }
        }
      }
    }

    if (updated && updated.type === 'distributor') {
      this.notificationService.sendOrderToDistributor(updated);
    }

    if (this.subscriptionRepository && updateData.items !== undefined && updated) {
      const weeklyItems = updated.items.filter((i) => i.frequency === 'weekly');
      const customerUser = updated.users.find((u) => u.role === 'customer');
      const subscriptionOwnerId =
        updated.type === 'standard' && customerUser ? customerUser.id : user.id;
      const activeSub = await this.subscriptionRepository.findActiveByUserId(subscriptionOwnerId);
      if (weeklyItems.length > 0) {
        const nextDeliveryDate = new Date(updated.deliveryDate);
        nextDeliveryDate.setDate(nextDeliveryDate.getDate() + 7);
        nextDeliveryDate.setHours(12, 0, 0, 0);

        const itemsForSub = weeklyItems.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          price: item.price || 0,
          cost: item.cost || 0,
        }));

        if (activeSub) {
          await this.subscriptionRepository.updateItems(activeSub.id, itemsForSub);
        } else {
          await this.subscriptionRepository.create(
            {
              userId: subscriptionOwnerId,
              distributorId: updated.distributorId || null,
              type: updated.type,
              communicationChannel: null,
              status: 'active',
              nextDeliveryDate,
            },
            itemsForSub,
          );
        }
      }
    }

    if (user.role === 'customer' && updated) {
      return this.formatOrderForCustomer(updated);
    }

    return updated;
  }

  async archiveOldOrders(daysOld: number = 7): Promise<number> {
    return this.orderRepository.archiveOldOrders(daysOld);
  }

  async aggregateDistributorDemand(deliveryDate?: string) {
    let dateObj: Date | undefined;
    if (deliveryDate) {
      const normalizedStr = deliveryDate.includes('T')
        ? deliveryDate
        : `${deliveryDate}T12:00:00.000Z`;
      const parsed = new Date(normalizedStr);
      if (isNaN(parsed.getTime())) {
        throw new BadRequestError('Invalid deliveryDate query parameter');
      }
      dateObj = parsed;
    }
    const targetCustomerDate = dateObj || new Date();
    const flatItems = await this.orderRepository.aggregateDistributorDemand(dateObj);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const distributorsMap = new Map<string, any>();
    let grandTotal = 0;

    for (const item of flatItems) {
      const distId = item.distributorId || 'unassigned';
      const distName = item.distributorName || 'Unassigned';
      const sourceId = item.sourceId || 'unassigned';
      const sourceName = item.sourceName || 'Unknown Source';
      const categoryId = item.categoryId || 'unassigned';
      const categoryName = item.categoryName || 'Uncategorized';

      const missingRetailQty = Math.max(
        0,
        item.customerOrderTotal - item.inStock - item.quantityReceiving * (item.qtyPerUnit || 1),
      );
      const qtyNeeded = Math.ceil(missingRetailQty / (item.qtyPerUnit || 1));
      const lineSubtotal = qtyNeeded * (item.buyingPrice || 0);

      item.qtyNeeded = qtyNeeded;
      item.lineSubtotal = lineSubtotal;

      grandTotal += lineSubtotal;

      // Expected distributor delivery date from schedule and customer delivery date
      const scheduledDistributorDeliveryDate = calculateExpectedDistributorDeliveryDate(
        item.distributorDeliverySchedule,
        targetCustomerDate,
      );

      const effectiveDeliveryDate =
        item.distributorDeliveryDate ||
        item.dateReceivingBy ||
        scheduledDistributorDeliveryDate ||
        null;

      item.deliveryDate = effectiveDeliveryDate;

      if (!distributorsMap.has(distId)) {
        distributorsMap.set(distId, {
          id: distId,
          name: distName,
          deliveryDate: effectiveDeliveryDate,
          deliverySchedule: item.distributorDeliverySchedule || null,
          subtotal: 0,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          sourcesMap: new Map<string, any>(),
        });
      }

      const distObj = distributorsMap.get(distId);
      distObj.subtotal += lineSubtotal;

      if (effectiveDeliveryDate) {
        if (
          !distObj.deliveryDate ||
          new Date(effectiveDeliveryDate) < new Date(distObj.deliveryDate)
        ) {
          distObj.deliveryDate = effectiveDeliveryDate;
        }
      }

      if (!distObj.sourcesMap.has(sourceId)) {
        distObj.sourcesMap.set(sourceId, {
          id: sourceId,
          name: sourceName,
          subtotal: 0,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          categoriesMap: new Map<string, any>(),
        });
      }

      const sourceObj = distObj.sourcesMap.get(sourceId);
      sourceObj.subtotal += lineSubtotal;

      if (!sourceObj.categoriesMap.has(categoryId)) {
        sourceObj.categoriesMap.set(categoryId, {
          id: categoryId,
          name: categoryName,
          position: item.categoryPosition ?? 999999,
          items: [],
        });
      }

      const categoryObj = sourceObj.categoriesMap.get(categoryId);
      categoryObj.items.push(item);
    }

    const distributors = Array.from(distributorsMap.values()).map((dist) => ({
      id: dist.id,
      name: dist.name,
      deliveryDate: dist.deliveryDate || null,
      subtotal: dist.subtotal,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      sources: Array.from(dist.sourcesMap.values()).map((src: any) => ({
        id: src.id,
        name: src.name,
        subtotal: src.subtotal,
        categories: (
          Array.from(src.categoriesMap.values()) as {
            id: string;
            name: string;
            position: number;
            items: unknown[];
          }[]
        )
          .sort((a, b) => (a.position ?? 999999) - (b.position ?? 999999))
          .map((cat) => ({
            id: cat.id,
            name: cat.name,
            position: cat.position,
            items: cat.items,
          })),
      })),
    }));

    return {
      distributors,
      grandTotal,
    };
  }

  async getDemandDates() {
    return this.orderRepository.getDemandDates();
  }

  async advanceScheduledOrders(
    now: Date = new Date(),
  ): Promise<{ onRouteCount: number; coolerPickupCount: number }> {
    await this.processDeadlineReminders(now);
    await this.processCutoffOrders(now);

    const dueStandardOrders = await db.query.orders.findMany({
      where: and(eq(orders.status, 'loaded'), lte(orders.deliveryDate, now)),
      with: { items: true },
    });

    let standardAdvancedCount = 0;
    for (const dueOrder of dueStandardOrders) {
      let advanced = false;
      await db.transaction(async (tx) => {
        const [claimed] = await tx
          .update(orders)
          .set({
            status: 'on_route',
            onRouteAt: now,
            updatedAt: now,
          })
          .where(and(eq(orders.id, dueOrder.id), eq(orders.status, 'loaded')))
          .returning({ id: orders.id });

        if (!claimed) return;
        advanced = true;

        await adjustStockForStatusChange(
          tx,
          dueOrder.type,
          'loaded',
          'on_route',
          dueOrder.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          dueOrder.id,
        );
      });

      if (advanced) {
        standardAdvancedCount++;
        try {
          await this.cacheService.del(`order:${dueOrder.id}`);
        } catch (err) {
          logger.warn(`Redis delete failed for order ${dueOrder.id}: ${(err as Error).message}`);
        }
      }
    }

    const result = await this.orderRepository.advanceScheduledOrders(now);
    return {
      onRouteCount: standardAdvancedCount + result.onRouteCount,
      coolerPickupCount: result.coolerPickupCount,
    };
  }

  async processCutoffOrders(now: Date = new Date()): Promise<{
    cancelledCount: number;
    rescheduledCount: number;
  }> {
    if (this.isProcessingCutoffOrders) {
      return { cancelledCount: 0, rescheduledCount: 0 };
    }

    this.isProcessingCutoffOrders = true;
    try {
      const candidateOrders = await db.query.orders.findMany({
        where: and(
          eq(orders.status, 'requested'),
          lt(orders.totalPrice, BUSINESS_RULES.MIN_STANDARD_ORDER_SUBTOTAL_CENTS),
        ),
        with: {
          items: true,
          users: {
            with: { role: true },
          },
        },
      });

      let cancelledCount = 0;
      let rescheduledCount = 0;

      for (const order of candidateOrders) {
        const hasWeeklyItems = order.items.some((i) => i.frequency === 'weekly');
        const primaryUser = order.users.find((u) => u.role?.name === 'customer');
        let isWeekly = hasWeeklyItems;

        if (!isWeekly && primaryUser && this.subscriptionRepository) {
          const sub = await this.subscriptionRepository.findActiveByUserId(primaryUser.userId);
          if (sub) {
            isWeekly = true;
          }
        }

        if (!isWeekly || !primaryUser || !primaryUser.role) {
          continue;
        }

        if (!isOrderPastCustomerCutoff(order.deliveryDate, now)) {
          continue;
        }

        try {
          const wasClaimed = await db.transaction(async (tx) => {
            const [claimed] = await tx
              .update(orders)
              .set({
                status: 'cancelled',
                cancelledAt: now,
                updatedAt: now,
              })
              .where(and(eq(orders.id, order.id), eq(orders.status, 'requested')))
              .returning({ id: orders.id });

            if (!claimed) {
              return false;
            }

            const itemsList = order.items.map((i) => ({
              productId: i.productId,
              quantity: i.quantity,
            }));
            await adjustStockForStatusChange(
              tx,
              order.type,
              order.status,
              'cancelled',
              itemsList,
              order.id,
            );

            const nextDeliveryDate = new Date(order.deliveryDate);
            nextDeliveryDate.setDate(nextDeliveryDate.getDate() + 7);

            const userLinks = await tx
              .select({
                userId: orderUsers.userId,
                roleId: orderUsers.roleId,
              })
              .from(orderUsers)
              .where(eq(orderUsers.orderId, order.id));

            const prefix = order.type === 'distributor' ? 'DISTORD' : 'CUSTORD';
            const newOrderCode = `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
            const newDeliveryCode = `DEL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

            const clonedItems = order.items.map((item) => ({
              productId: item.productId,
              quantity: item.quantity,
              price: item.price,
              cost: item.cost,
              frequency: item.frequency,
              preOrderInformation: item.preOrderInformation,
            }));

            const newOrder = await this.orderRepository.create(
              {
                type: order.type,
                distributorId: order.distributorId || undefined,
                communicationChannel: order.communicationChannel || undefined,
                deliveryDate: nextDeliveryDate,
                orderCode: newOrderCode,
                deliveryCode: newDeliveryCode,
                totalPrice: order.totalPrice,
                deliveryFee: order.deliveryFee,
              },
              clonedItems,
              userLinks,
              tx,
            );

            if (primaryUser && this.subscriptionRepository) {
              const activeSub = await this.subscriptionRepository.findActiveByUserId(
                primaryUser.userId,
                tx,
              );
              if (activeSub) {
                const subDelivery = new Date(nextDeliveryDate);
                subDelivery.setDate(subDelivery.getDate() + 7);
                subDelivery.setHours(12, 0, 0, 0);
                await this.subscriptionRepository.updateNextDeliveryDate(
                  activeSub.id,
                  subDelivery,
                  tx,
                );
              }
            }

            cancelledCount++;
            rescheduledCount++;

            logger.info(
              `Cutoff reached: Weekly order ${order.id} total ($${(order.totalPrice / 100).toFixed(2)}) is < $100. Automatically cancelled and rescheduled as new order ${newOrder.id} for ${nextDeliveryDate.toISOString()}.`,
            );
            return true;
          });

          if (!wasClaimed) {
            continue;
          }

          await this.cacheService.del(`order:${order.id}`);

          // Notification #3: This Week’s Order Has Been Canceled
          if (primaryUser && primaryUser.role && this.scheduledNotificationService) {
            try {
              const cancelRules = await db.query.notificationRules.findMany({
                where: or(
                  eq(notificationRules.trigger, 'This Week’s Order Has Been Canceled'),
                  eq(notificationRules.action, '/api/v1/orders/cutoff-cancelled'),
                ),
              });
              const nextDeliveryFormatted = new Date(
                new Date(order.deliveryDate).getTime() + 7 * 86400 * 1000,
              ).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                timeZone: 'America/New_York',
              });

              for (const customRule of cancelRules) {
                const title = customRule.title
                  .replace(/\{\{orderCode\}\}/g, order.orderCode || '')
                  .replace(/\{\{deliveryDate\}\}/g, nextDeliveryFormatted);
                const body = customRule.subtext
                  .replace(/\{\{orderCode\}\}/g, order.orderCode || '')
                  .replace(/\{\{deliveryDate\}\}/g, nextDeliveryFormatted);
                const iconUrl =
                  customRule.iconUrl ||
                  'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/alert.png';

                await this.scheduledNotificationService.sendDirectNotification(
                  primaryUser.userId,
                  title,
                  body,
                  {
                    type: 'order',
                    category:
                      (customRule.category as
                        | 'orderUpdates'
                        | 'deliveryReminders'
                        | 'subscriptionAlerts'
                        | 'promotions'
                        | 'system') || 'orderUpdates',
                    iconUrl,
                    data: {
                      ruleId: customRule.id,
                      orderId: order.id,
                      orderCode: order.orderCode,
                      type: 'weekly_order_cancelled_below_minimum',
                    },
                  },
                );
              }
            } catch (notifErr) {
              logger.error(
                `Failed to send cancellation notification for order ${order.id}: ${(notifErr as Error).message}`,
              );
            }
          }
        } catch (err) {
          logger.error(
            `Failed to auto-cancel and reschedule low-value weekly order ${order.id}: ${(err as Error).message}`,
          );
        }
      }

      return { cancelledCount, rescheduledCount };
    } finally {
      this.isProcessingCutoffOrders = false;
    }
  }

  async processCutoffPayments(now: Date = new Date()): Promise<{
    processedCount: number;
    successCount: number;
    failedCount: number;
  }> {
    if (!this.stripeService) {
      return { processedCount: 0, successCount: 0, failedCount: 0 };
    }

    const candidateOrders = await db.query.orders.findMany({
      where: and(
        ne(orders.status, 'cancelled'),
        ne(orders.status, 'return'),
        ne(orders.status, 'archived'),
        eq(orders.paymentStatus, 'unpaid'),
        isNotNull(orders.stripePaymentIntentId),
      ),
      with: {
        items: true,
        users: { with: { role: true } },
      },
    });

    let processedCount = 0;
    let successCount = 0;
    let failedCount = 0;

    for (const order of candidateOrders) {
      if (!order.stripePaymentIntentId) continue;
      // Only process orders whose customer cutoff deadline (Sunday 9 PM) has passed
      if (!isOrderPastCustomerCutoff(order.deliveryDate, now)) {
        continue;
      }

      const primaryUser = order.users.find((u) => u.role?.name === 'customer');
      const totalFormatted = `$${((order.totalPrice + (order.tax || 0) + (order.deliveryFee || 0)) / 100).toFixed(2)}`;
      const deliveryFormatted = order.deliveryDate
        ? new Date(order.deliveryDate).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            timeZone: 'America/New_York',
          })
        : '';

      processedCount++;
      try {
        // Re-sync PaymentIntent amount with the current finalized order total before capturing
        const expectedAmount = Math.max(
          50,
          order.totalPrice + (order.tax || 0) + (order.deliveryFee || 0),
        );
        try {
          await this.stripeService.updatePaymentIntentAmount(
            order.stripePaymentIntentId,
            expectedAmount,
          );
        } catch (updateErr) {
          logger.warn(
            `Could not re-sync PaymentIntent amount for order ${order.orderCode || order.id} before confirmation: ${(updateErr as Error).message}`,
          );
        }

        const intent = await this.stripeService.confirmPaymentIntent(order.stripePaymentIntentId);
        if (intent.status === 'succeeded') {
          await this.orderRepository.update(
            order.id,
            { paymentStatus: 'paid' },
            undefined,
            undefined,
          );
          successCount++;
          logger.info(
            `Post-cutoff payment succeeded for order ${order.orderCode || order.id} ($${(order.totalPrice / 100).toFixed(2)})`,
          );

          if (primaryUser && this.scheduledNotificationService) {
            const chargedRules = await db.query.notificationRules.findMany({
              where: or(
                eq(notificationRules.trigger, 'Weekly Order Charged'),
                eq(notificationRules.action, '/api/v1/orders/:id/charge'),
              ),
            });
            for (const rule of chargedRules) {
              const title = rule.title
                .replace(/\{\{orderCode\}\}/g, order.orderCode || '')
                .replace(/\{\{totalPrice\}\}/g, totalFormatted)
                .replace(/\{\{deliveryDate\}\}/g, deliveryFormatted);
              const body = rule.subtext
                .replace(/\{\{orderCode\}\}/g, order.orderCode || '')
                .replace(/\{\{totalPrice\}\}/g, totalFormatted)
                .replace(/\{\{deliveryDate\}\}/g, deliveryFormatted);
              const iconUrl =
                rule.iconUrl ||
                'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/order_confirmed.png';

              await this.scheduledNotificationService.sendDirectNotification(
                primaryUser.userId,
                title,
                body,
                {
                  type: 'order',
                  category:
                    (rule.category as
                      | 'orderUpdates'
                      | 'deliveryReminders'
                      | 'subscriptionAlerts'
                      | 'promotions'
                      | 'system') || 'orderUpdates',
                  iconUrl,
                  data: {
                    ruleId: rule.id,
                    orderId: order.id,
                    orderCode: order.orderCode,
                    type: 'weekly_order_locked',
                  },
                },
              );
            }
          }
        } else {
          logger.warn(
            `PaymentIntent ${intent.id} status is ${intent.status} post-cutoff for order ${order.id}`,
          );
        }
      } catch (err) {
        failedCount++;
        logger.error(
          `Post-cutoff payment confirmation failed for order ${order.orderCode || order.id}: ${(err as Error).message}`,
        );
        await this.orderRepository.update(
          order.id,
          { paymentStatus: 'failed' },
          undefined,
          undefined,
        );

        if (primaryUser && this.scheduledNotificationService) {
          try {
            const failedRules = await db.query.notificationRules.findMany({
              where: or(
                eq(notificationRules.trigger, 'Payment Failed'),
                eq(notificationRules.action, '/api/v1/orders/:id/payment-failed'),
              ),
            });
            for (const rule of failedRules) {
              const title = rule.title
                .replace(/\{\{orderCode\}\}/g, order.orderCode || '')
                .replace(/\{\{totalPrice\}\}/g, totalFormatted)
                .replace(/\{\{deliveryDate\}\}/g, deliveryFormatted)
                .replace(/\{\{cutoffTime\}\}/g, 'Sunday at 9:00 PM');
              const body = rule.subtext
                .replace(/\{\{orderCode\}\}/g, order.orderCode || '')
                .replace(/\{\{totalPrice\}\}/g, totalFormatted)
                .replace(/\{\{deliveryDate\}\}/g, deliveryFormatted)
                .replace(/\{\{cutoffTime\}\}/g, 'Sunday at 9:00 PM');
              const iconUrl =
                rule.iconUrl ||
                'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/alert.png';

              await this.scheduledNotificationService.sendDirectNotification(
                primaryUser.userId,
                title,
                body,
                {
                  type: 'order',
                  category:
                    (rule.category as
                      | 'orderUpdates'
                      | 'deliveryReminders'
                      | 'subscriptionAlerts'
                      | 'promotions'
                      | 'system') || 'orderUpdates',
                  iconUrl,
                  data: {
                    ruleId: rule.id,
                    orderId: order.id,
                    orderCode: order.orderCode,
                    type: 'weekly_payment_failed',
                  },
                },
              );
            }
          } catch (notifErr) {
            logger.error(
              `Failed to send payment failed notification for order ${order.id}: ${(notifErr as Error).message}`,
            );
          }
        }
      }
    }

    return { processedCount, successCount, failedCount };
  }

  async processDeadlineReminders(now: Date = new Date()): Promise<{
    deadlineRemindersCount: number;
    belowMinimumRemindersCount: number;
  }> {
    if (!this.scheduledNotificationService) {
      return { deadlineRemindersCount: 0, belowMinimumRemindersCount: 0 };
    }

    let deadlineRemindersCount = 0;
    let belowMinimumRemindersCount = 0;

    const [deadlineRules, belowMinRules] = await Promise.all([
      db.query.notificationRules.findMany({
        where: or(
          eq(notificationRules.trigger, 'Hurry Up! Deadline Is Coming'),
          eq(notificationRules.action, '/api/v1/orders/cutoff'),
        ),
      }),
      db.query.notificationRules.findMany({
        where: or(
          eq(notificationRules.trigger, 'Your Order Is Below $100'),
          eq(notificationRules.action, '/api/v1/orders/cutoff-below-minimum'),
        ),
      }),
    ]);

    const parseRuleDelayMs = (
      rule?: { scheduleDelay?: number | null; scheduleUnit?: string | null } | null,
      fallbackMs = 6 * 60 * 60 * 1000,
    ): number => {
      if (!rule || typeof rule.scheduleDelay !== 'number' || rule.scheduleDelay <= 0) {
        return fallbackMs;
      }
      const unit = (rule.scheduleUnit || 'minutes').toLowerCase().trim();
      switch (unit) {
        case 'seconds':
        case 'second':
        case 'sec':
        case 's':
          return rule.scheduleDelay * 1000;
        case 'hours':
        case 'hour':
        case 'h':
          return rule.scheduleDelay * 3600 * 1000;
        case 'days':
        case 'day':
        case 'd':
          return rule.scheduleDelay * 86400 * 1000;
        case 'weeks':
        case 'week':
        case 'w':
          return rule.scheduleDelay * 7 * 86400 * 1000;
        case 'minutes':
        case 'minute':
        case 'min':
        case 'm':
        default:
          return rule.scheduleDelay * 60 * 1000;
      }
    };

    const isWithinWindow = (
      baseDate: Date,
      delayMs: number,
      timing: 'before' | 'after' = 'before',
    ): boolean => {
      if (timing === 'before') {
        const windowStart = new Date(baseDate.getTime() - delayMs);
        return now.getTime() >= windowStart.getTime() && now.getTime() < baseDate.getTime();
      } else {
        const windowEnd = new Date(baseDate.getTime() + delayMs);
        return now.getTime() >= baseDate.getTime() && now.getTime() < windowEnd.getTime();
      }
    };

    const candidateOrders = await db.query.orders.findMany({
      where: eq(orders.status, 'requested'),
      with: {
        items: true,
        users: {
          with: { role: true },
        },
      },
    });

    // 1. Process all "Your Order Is Below $100" rules for candidate requested orders
    for (let rIdx = 0; rIdx < belowMinRules.length; rIdx++) {
      const belowMinRule = belowMinRules[rIdx];
      const belowMinDelayMs = parseRuleDelayMs(belowMinRule, 6 * 60 * 60 * 1000);
      const belowMinTiming = (belowMinRule.timing as 'before' | 'after') || 'before';

      for (const order of candidateOrders) {
        const primaryUser = order.users.find((u) => u.role?.name === 'customer');
        if (!primaryUser) continue;

        const cutoff = getOrderCutoffDate(order.deliveryDate);
        if (!cutoff) continue;

        if (isWithinWindow(cutoff, belowMinDelayMs, belowMinTiming)) {
          const isBelowMinimum =
            order.totalPrice < BUSINESS_RULES.MIN_STANDARD_ORDER_SUBTOTAL_CENTS;
          if (isBelowMinimum) {
            const ruleDedupeCondition =
              rIdx === 0
                ? or(
                    sql`${userNotifications.data}->>'ruleId' = ${belowMinRule.id}`,
                    sql`${userNotifications.data}->>'ruleId' IS NULL`,
                  )
                : sql`${userNotifications.data}->>'ruleId' = ${belowMinRule.id}`;

            const belowMinSent = await db.query.userNotifications.findFirst({
              where: and(
                eq(userNotifications.userId, primaryUser.userId),
                sql`${userNotifications.data}->>'orderId' = ${order.id}`,
                sql`${userNotifications.data}->>'type' = 'weekly_order_below_minimum'`,
                ruleDedupeCondition,
              ),
            });

            if (!belowMinSent) {
              const title = belowMinRule.title
                .replace(/\{\{orderCode\}\}/g, order.orderCode || '')
                .replace(/\{\{cutoffTime\}\}/g, 'Sunday at 9:00 PM');
              const body = belowMinRule.subtext
                .replace(/\{\{orderCode\}\}/g, order.orderCode || '')
                .replace(/\{\{cutoffTime\}\}/g, 'Sunday at 9:00 PM');
              const iconUrl =
                belowMinRule.iconUrl ||
                'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/alert.png';

              await this.scheduledNotificationService.sendDirectNotification(
                primaryUser.userId,
                title,
                body,
                {
                  type: 'delivery',
                  category:
                    (belowMinRule.category as
                      | 'orderUpdates'
                      | 'deliveryReminders'
                      | 'subscriptionAlerts'
                      | 'promotions'
                      | 'system') || 'deliveryReminders',
                  iconUrl,
                  data: {
                    ruleId: belowMinRule.id,
                    orderId: order.id,
                    orderCode: order.orderCode,
                    type: 'weekly_order_below_minimum',
                    cutoffDate: cutoff.toISOString(),
                  },
                },
              );
              belowMinimumRemindersCount++;
            }
          }
        }
      }
    }

    // 2. Process all "Hurry Up! Deadline Is Coming" rules
    const currentCutoff = getUpcomingCutoffDate(now);
    const cutoffIso = currentCutoff.toISOString();

    for (let rIdx = 0; rIdx < deadlineRules.length; rIdx++) {
      const deadlineRule = deadlineRules[rIdx];
      const deadlineDelayMs = parseRuleDelayMs(deadlineRule, 6 * 60 * 60 * 1000);
      const deadlineTiming = (deadlineRule.timing as 'before' | 'after') || 'before';

      if (isWithinWindow(currentCutoff, deadlineDelayMs, deadlineTiming)) {
        const iconUrl =
          deadlineRule.iconUrl ||
          'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/alert.png';
        const notifiedUserIds = new Set<string>();
        const ruleDedupeCondition =
          rIdx === 0
            ? or(
                sql`${userNotifications.data}->>'ruleId' = ${deadlineRule.id}`,
                sql`${userNotifications.data}->>'ruleId' IS NULL`,
              )
            : sql`${userNotifications.data}->>'ruleId' = ${deadlineRule.id}`;

        // 2a. Send to customers with open requested orders for this cutoff cycle
        for (const order of candidateOrders) {
          const primaryUser = order.users.find((u) => u.role?.name === 'customer');
          if (!primaryUser) continue;

          const orderCutoff = getOrderCutoffDate(order.deliveryDate);
          if (!orderCutoff || orderCutoff.getTime() !== currentCutoff.getTime()) continue;

          const deadlineSent = await db.query.userNotifications.findFirst({
            where: and(
              eq(userNotifications.userId, primaryUser.userId),
              sql`${userNotifications.data}->>'type' = 'weekly_cutoff_deadline'`,
              sql`${userNotifications.data}->>'cutoffDate' = ${cutoffIso}`,
              ruleDedupeCondition,
            ),
          });

          if (!deadlineSent) {
            const title = deadlineRule.title
              .replace(/\{\{orderCode\}\}/g, order.orderCode || '')
              .replace(/\{\{cutoffTime\}\}/g, 'Sunday at 9:00 PM');
            const body = deadlineRule.subtext
              .replace(/\{\{orderCode\}\}/g, order.orderCode || '')
              .replace(/\{\{cutoffTime\}\}/g, 'Sunday at 9:00 PM');

            await this.scheduledNotificationService.sendDirectNotification(
              primaryUser.userId,
              title,
              body,
              {
                type: 'delivery',
                category:
                  (deadlineRule.category as
                    | 'orderUpdates'
                    | 'deliveryReminders'
                    | 'subscriptionAlerts'
                    | 'promotions'
                    | 'system') || 'deliveryReminders',
                iconUrl,
                data: {
                  ruleId: deadlineRule.id,
                  orderId: order.id,
                  orderCode: order.orderCode,
                  type: 'weekly_cutoff_deadline',
                  cutoffDate: cutoffIso,
                },
              },
            );
            deadlineRemindersCount++;
          }
          notifiedUserIds.add(primaryUser.userId);
        }

        // 2b. Send to active customers who have not placed a paid order for this delivery cycle
        const customerRole =
          (await this.roleRepository?.findByName('customer')) ||
          (await db.query.roles.findFirst({ where: eq(roles.name, 'customer') }));

        if (customerRole) {
          const allCustomers = await db.query.users.findMany({
            where: and(
              eq(users.roleId, customerRole.id),
              eq(users.status, 'regular'),
              eq(users.isBlocked, false),
            ),
          });

          const upcomingDeliveryDate = new Date(currentCutoff.getTime() + 3 * 86400 * 1000);
          const { startOfWeek, endOfWeek } = getDeliveryWeekRange(upcomingDeliveryDate);

          for (const customer of allCustomers) {
            if (notifiedUserIds.has(customer.id)) continue;

            const deadlineSent = await db.query.userNotifications.findFirst({
              where: and(
                eq(userNotifications.userId, customer.id),
                sql`${userNotifications.data}->>'type' = 'weekly_cutoff_deadline'`,
                sql`${userNotifications.data}->>'cutoffDate' = ${cutoffIso}`,
                ruleDedupeCondition,
              ),
            });

            if (deadlineSent) continue;

            // Check if customer already placed and paid for an order delivering this week
            const [paidOrder] = await db
              .select({ id: orders.id })
              .from(orders)
              .innerJoin(orderUsers, eq(orders.id, orderUsers.orderId))
              .where(
                and(
                  eq(orderUsers.userId, customer.id),
                  eq(orders.paymentStatus, 'paid'),
                  ne(orders.status, 'cancelled'),
                  gte(orders.deliveryDate, startOfWeek),
                  lte(orders.deliveryDate, endOfWeek),
                ),
              )
              .limit(1);

            if (paidOrder) {
              continue;
            }

            const title = deadlineRule.title.replace(/\{\{cutoffTime\}\}/g, 'Sunday at 9:00 PM');
            const body = deadlineRule.subtext.replace(/\{\{cutoffTime\}\}/g, 'Sunday at 9:00 PM');

            await this.scheduledNotificationService.sendDirectNotification(
              customer.id,
              title,
              body,
              {
                type: 'delivery',
                category:
                  (deadlineRule.category as
                    | 'orderUpdates'
                    | 'deliveryReminders'
                    | 'subscriptionAlerts'
                    | 'promotions'
                    | 'system') || 'deliveryReminders',
                iconUrl,
                data: {
                  ruleId: deadlineRule.id,
                  type: 'weekly_cutoff_deadline',
                  cutoffDate: cutoffIso,
                },
              },
            );
            deadlineRemindersCount++;
          }
        }
      }
    }

    return { deadlineRemindersCount, belowMinimumRemindersCount };
  }

  async getWeeklyLimit(targetDateInput?: string): Promise<{
    limit: number;
    source: 'database' | 'env' | 'default';
    currentCount: number;
    remaining: number;
    deliveryDate: string;
    startOfWeek: string;
    endOfWeek: string;
  }> {
    if (!this.settingRepository) {
      throw new BadRequestError('Setting repository is not configured.');
    }

    const targetDate = targetDateInput ? new Date(targetDateInput) : new Date();
    const effectiveDate = isNaN(targetDate.getTime()) ? new Date() : targetDate;
    const { startOfWeek, endOfWeek } = getDeliveryWeekRange(effectiveDate);
    const { limit, source } = await resolveWeeklyOrderLimit(this.settingRepository);

    const currentCount = await this.orderRepository.countStandardOrdersInDateRange(
      startOfWeek,
      endOfWeek,
    );

    return {
      limit,
      source,
      currentCount,
      remaining: Math.max(0, limit - currentCount),
      deliveryDate: effectiveDate.toISOString().split('T')[0],
      startOfWeek: startOfWeek.toISOString().split('T')[0],
      endOfWeek: endOfWeek.toISOString().split('T')[0],
    };
  }

  async updateWeeklyLimit(limit: number): Promise<{
    limit: number;
    message: string;
  }> {
    if (!this.settingRepository) {
      throw new BadRequestError('Setting repository is not configured.');
    }

    if (typeof limit !== 'number' || isNaN(limit) || limit < 1) {
      throw new BadRequestError('Limit must be a positive integer greater than or equal to 1.');
    }

    await this.settingRepository.setSetting('weekly_order_limit', Math.floor(limit).toString());

    return {
      limit: Math.floor(limit),
      message: 'Weekly order limit updated successfully.',
    };
  }

  async confirmPayment(
    orderId: string,
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<{ status: string; paymentStatus: string; order: OrderWithDetails }> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    if (!user.permissions?.includes('manage:orders')) {
      const isLinked = order.users.some((u) => u.id === user.id);
      if (!isLinked) {
        throw new ForbiddenError('You do not have permission to confirm this order payment');
      }
    }

    if (!order.stripePaymentIntentId) {
      throw new BadRequestError('This order does not have an associated Stripe payment intent');
    }

    if (!this.stripeService) {
      throw new BadRequestError('Stripe service is not configured');
    }

    const targetAmount = Math.max(
      50,
      order.totalPrice + (order.tax || 0) + (order.deliveryFee || 0),
    );
    try {
      await this.stripeService.updatePaymentIntentAmount(order.stripePaymentIntentId, targetAmount);
    } catch (updateErr) {
      logger.warn(
        `Could not re-sync PaymentIntent amount for order ${order.orderCode || order.id} before confirmation: ${(updateErr as Error).message}`,
      );
    }

    const intent = await this.stripeService.confirmPaymentIntent(order.stripePaymentIntentId);
    try {
      await this.cacheService?.del(`order:${orderId}`);
    } catch (err) {
      logger.warn(`Redis delete failed for order ${orderId}: ${(err as Error).message}`);
    }

    const updated = await this.orderRepository.findById(orderId);

    return {
      status: intent.status,
      paymentStatus: updated?.paymentStatus || order.paymentStatus,
      order: updated || order,
    };
  }
}
