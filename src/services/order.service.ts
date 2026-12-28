import { db } from '../db/connection';
import { adjustStockForStatusChange } from '../helpers/stock.helper';
import {
  calculateStandardTaxCents,
  verifyAndProcessOrderItems,
  validateOrderEditable,
  isOrderPastCustomerCutoff,
  resolveCustomerNoteInput,
} from '../helpers/order.helper';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IDistributorRepository } from '../interfaces/repositories/distributor.repository.interface';
import { ForbiddenError, NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { OrderWithDetails, orders, products } from '../entities';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { NotificationService } from './notification.service';
import { ScheduledNotificationService } from './scheduled_notification.service';
import { StripeService } from './stripe.service';
import { OrderSchedulerService } from './order_scheduler.service';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { logger } from '../shared/logger';
import {
  OrderStatus,
  STANDARD_ORDER_TRANSITIONS,
  DISTRIBUTOR_ORDER_TRANSITIONS,
  BUSINESS_RULES,
} from '../shared/constants';
import { eq, and, desc } from 'drizzle-orm';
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
  private readonly schedulerService: OrderSchedulerService;

  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly distributorRepository: IDistributorRepository,
    private readonly notificationService: NotificationService,
    private readonly roleRepository: IRoleRepository,
    private readonly cacheService: ICacheService,
    private readonly subscriptionRepository?: ISubscriptionRepository,
    scheduledNotificationService?: ScheduledNotificationService,
    private readonly settingRepository?: ISettingRepository,
    private readonly coolerRepository?: ICoolerRepository,
    private readonly stripeService?: StripeService,
    orderSchedulerService?: OrderSchedulerService,
  ) {
    this.schedulerService =
      orderSchedulerService ||
      new OrderSchedulerService(
        orderRepository,
        roleRepository,
        cacheService,
        subscriptionRepository,
        scheduledNotificationService,
        stripeService,
      );
  }

  /** Syncs assigned order and item cooler statuses when an order transitions to a new status. */
  private async syncOrderCoolerStatuses(order: OrderWithDetails, status: string): Promise<void> {
    if (!this.coolerRepository) return;

    const coolerIds = new Set<string>();
    if (order.coolerId) coolerIds.add(order.coolerId);
    for (const item of order.items || []) {
      if (item.coolerId) coolerIds.add(item.coolerId);
    }
    if (coolerIds.size === 0) return;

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

    if (!targetCoolerStatus) return;

    for (const cId of coolerIds) {
      try {
        await this.coolerRepository.updateStatus(cId, targetCoolerStatus);
      } catch (err) {
        logger.warn(`Failed to update cooler ${cId} status: ${(err as Error).message}`);
      }
    }
  }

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
      startDate?: string;
      endDate?: string;
      weeksBack?: number;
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
      const canUpdateDistributorStatus = Boolean(
        user.permissions?.includes('manage:orders') ||
        user.permissions?.includes('update:distributor_orders'),
      );
      if (!canUpdateDistributorStatus) {
        throw new ForbiddenError(
          'Only users with manage:orders or update:distributor_orders permission can update distributor orders status',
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

    if (updated) {
      await this.syncOrderCoolerStatuses(updated, status);
    }

    if (user.role === 'customer' && updated) {
      return this.formatOrderForCustomer(updated);
    }

    return updated;
  }

  private assertCanEditOrder(
    order: OrderWithDetails,
    user: { id: string; role: string; permissions?: string[] },
  ): { isStaff: boolean; isPostDelivery: boolean; hasLeftWarehouse: boolean } {
    const isCustomerRole = user.role === 'customer';
    const canManageCustomerOrders =
      !isCustomerRole &&
      Boolean(
        user.permissions?.includes('manage:orders') ||
        user.permissions?.includes('update:customer_orders'),
      );
    const canManageDistributorOrders =
      !isCustomerRole &&
      Boolean(
        user.permissions?.includes('manage:orders') ||
        user.permissions?.includes('update:distributor_orders') ||
        user.permissions?.includes('update:orders'),
      );

    const isStaff =
      order.type === 'distributor' ? canManageDistributorOrders : canManageCustomerOrders;
    const isLinked = order.users.some((u) => u.id === user.id);

    const postDeliveryEditableStatuses: OrderStatus[] = ['delivered', 'cooler_pickup'];
    const postWarehouseStatuses: OrderStatus[] = [
      'on_route',
      'delivered',
      'cooler_pickup',
      'return',
      'archived',
    ];
    const nonEditableStatuses: OrderStatus[] = ['return', 'cancelled', 'archived'];
    const isPostDelivery = postDeliveryEditableStatuses.includes(order.status as OrderStatus);
    const hasLeftWarehouse = postWarehouseStatuses.includes(order.status as OrderStatus);

    if (nonEditableStatuses.includes(order.status as OrderStatus) || (!isStaff && isPostDelivery)) {
      throw new BadRequestError(`Orders with status '${order.status}' cannot be edited`);
    }

    if (order.type === 'distributor') {
      if (!isStaff) {
        throw new ForbiddenError('Only authorized staff can edit distributor orders');
      }
    } else if (!isStaff) {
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

    return { isStaff, isPostDelivery, hasLeftWarehouse };
  }

  /**
   * Computes admin-edited standard order items & totals so newly added products or extra
   * quantities act as $0 gifts, while removals/reductions lower the order subtotal and tax.
   */
  private applyAdminStandardGiftAndRemovalPricing(
    order: OrderWithDetails,
    catalogVerifiedItems: {
      productId: string;
      quantity: number;
      price: number;
      cost: number;
      frequency: 'one_time' | 'weekly';
      preOrderInformation: string | null;
    }[],
  ): {
    totalPrice: number;
    tax: number;
    deliveryFee: number;
    finalItems: typeof catalogVerifiedItems;
  } {
    const existingByProductId = new Map(order.items.map((ei) => [ei.productId, ei]));
    const incomingByProductId = new Map(catalogVerifiedItems.map((ci) => [ci.productId, ci]));

    let removedSubtotalCents = 0;
    for (const prev of order.items) {
      const next = incomingByProductId.get(prev.productId);
      const nextQty = next ? next.quantity : 0;
      if (nextQty < prev.quantity && prev.price > 0) {
        removedSubtotalCents += Math.round(prev.price * (prev.quantity - nextQty));
      }
    }

    const finalItems = catalogVerifiedItems.map((item) => {
      const prev = existingByProductId.get(item.productId);
      if (!prev) {
        // Brand-new product added by admin is treated as a gift ($0 customer charge)
        return { ...item, price: 0 };
      }
      if (item.quantity > prev.quantity) {
        // Additional units added by admin keep cumulative line charge unchanged (extra units are gifts)
        const giftedUnitPrice =
          prev.price > 0 && prev.quantity > 0
            ? Math.round((prev.price * prev.quantity) / item.quantity)
            : 0;
        return { ...item, price: giftedUnitPrice };
      }
      return { ...item, price: prev.price };
    });

    const totalPrice = Math.max(
      0,
      Math.min(order.totalPrice, order.totalPrice - removedSubtotalCents),
    );
    const tax =
      totalPrice === order.totalPrice
        ? (order.tax ?? 0)
        : calculateStandardTaxCents(totalPrice, order.type);
    const deliveryFee = order.deliveryFee ?? 0;

    return { totalPrice, tax, deliveryFee, finalItems };
  }

  /**
   * Computes which Stripe side-effect and DB `paymentStatus` transition should accompany
   * an order edit, without firing external Stripe calls until DB writes succeed.
   */
  private planStripeOrderEditAction(
    order: OrderWithDetails,
    newGrandTotal: number,
    isStaff: boolean,
  ): {
    action: 'none' | 'cancel_pi' | 'update_pi' | 'refund_pi';
    amountInCents: number;
    nextPaymentStatus?: OrderWithDetails['paymentStatus'];
  } {
    if (!this.stripeService || !order.stripePaymentIntentId) {
      return { action: 'none', amountInCents: 0 };
    }

    const oldGrandTotal = order.totalPrice + (order.tax || 0) + (order.deliveryFee || 0);
    const reductionCents = oldGrandTotal - newGrandTotal;

    if (!isStaff) {
      if (order.paymentStatus === 'unpaid') {
        return { action: 'update_pi', amountInCents: newGrandTotal };
      }
      return { action: 'none', amountInCents: 0 };
    }

    // Admin added gift items or did not reduce order total -> no Stripe changes needed
    if (reductionCents <= 0) {
      return { action: 'none', amountInCents: 0 };
    }

    if (order.paymentStatus === 'unpaid') {
      if (newGrandTotal <= 0) {
        return { action: 'cancel_pi', amountInCents: 0, nextPaymentStatus: 'cancelled' };
      }
      return { action: 'update_pi', amountInCents: newGrandTotal };
    }

    if (order.paymentStatus === 'paid') {
      return {
        action: 'refund_pi',
        amountInCents: reductionCents,
        nextPaymentStatus: newGrandTotal <= 0 ? 'refunded' : undefined,
      };
    }

    return { action: 'none', amountInCents: 0 };
  }

  /**
   * Executes the planned Stripe adjustment after DB edits inside the transaction succeed.
   * Live refunds throw on Stripe failure so the surrounding DB transaction rolls back cleanly.
   */
  private async executeStripeOrderEditAction(
    order: OrderWithDetails,
    plan: {
      action: 'none' | 'cancel_pi' | 'update_pi' | 'refund_pi';
      amountInCents: number;
    },
  ): Promise<void> {
    if (!this.stripeService || !order.stripePaymentIntentId || plan.action === 'none') {
      return;
    }

    if (plan.action === 'cancel_pi') {
      try {
        await this.stripeService.cancelPaymentIntent(
          order.stripePaymentIntentId,
          'requested_by_customer',
        );
      } catch (err) {
        logger.warn(
          `Could not cancel Stripe intent for edited order ${order.id}: ${(err as Error).message}`,
        );
      }
      return;
    }

    if (plan.action === 'update_pi') {
      try {
        await this.stripeService.updatePaymentIntentAmount(
          order.stripePaymentIntentId,
          plan.amountInCents,
        );
      } catch (err) {
        logger.warn(
          `Could not update Stripe intent amount for edited order ${order.id}: ${(err as Error).message}`,
        );
      }
      return;
    }

    if (plan.action === 'refund_pi') {
      if (!this.stripeService.isConfigured()) {
        logger.warn(
          `Stripe is not configured; skipping live refund of ${plan.amountInCents} cents for order ${order.id}.`,
        );
        return;
      }
      await this.stripeService.refundPayment(order.stripePaymentIntentId, {
        amountInCents: plan.amountInCents,
        reason: 'requested_by_customer',
      });
      logger.info(
        `Issued Stripe refund of ${plan.amountInCents} cents for order ${order.id} (intent ${order.stripePaymentIntentId}).`,
      );
    }
  }

  private async resolveProductIdForOrder(input: {
    productId?: string;
    itemId?: string;
  }): Promise<string> {
    if (input.productId) {
      return input.productId;
    }
    if (input.itemId) {
      const [prod] = await db
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.itemId, input.itemId), eq(products.isArchived, false)))
        .orderBy(desc(products.isLive))
        .limit(1);

      if (!prod) {
        throw new NotFoundError(`No active product found for Item ID ${input.itemId}`);
      }
      return prod.id;
    }
    throw new BadRequestError('Either productId or itemId must be provided');
  }

  /**
   * Allows customers (before delivery) or authorized staff to set or update the order's
   * customer delivery note (e.g. gate code / leave with neighbor), even after payment or cutoff.
   */
  async updateCustomerNotes(
    orderId: string,
    noteInput: {
      customerNotes?: string | null;
      deliveryNotes?: string | null;
      customerNote?: string | null;
      notes?: string | null;
      note?: string | null;
    },
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    const isCustomerRole = user.role === 'customer';
    const isStaff =
      !isCustomerRole &&
      Boolean(
        user.permissions?.includes('manage:orders') ||
        user.permissions?.includes('update:customer_orders') ||
        user.permissions?.includes('update:orders') ||
        user.permissions?.includes('update:order_status'),
      );

    if (!isStaff) {
      if (order.type !== 'standard') {
        throw new ForbiddenError('Only authorized staff can update distributor orders');
      }
      const isLinked = order.users.some((u) => u.id === user.id);
      if (!isLinked) {
        throw new ForbiddenError('You do not have permission to edit this order');
      }
    }

    const blockedAfterDelivery: OrderStatus[] = [
      'delivered',
      'cooler_pickup',
      'return',
      'cancelled',
      'archived',
    ];
    if (blockedAfterDelivery.includes(order.status as OrderStatus)) {
      throw new BadRequestError(
        `Customer delivery notes cannot be updated when order status is '${order.status}'`,
      );
    }

    const resolvedNote = resolveCustomerNoteInput(noteInput);
    const updated = await this.orderRepository.update(orderId, {
      customerNotes: resolvedNote ?? null,
    });

    try {
      await this.cacheService.del(`order:${orderId}`);
    } catch (err) {
      logger.warn(`Redis delete failed for order ${orderId}: ${(err as Error).message}`);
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
      packingNotes?: string | null;
      customerNotes?: string | null;
      deliveryNotes?: string | null;
      customerNote?: string | null;
      notes?: string | null;
      items?: {
        productId: string;
        quantity: number;
        frequency?: 'one_time' | 'weekly';
        preOrderInformation?: string | null;
      }[];
    },
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails | null> {
    const preCheckCustomerNote = resolveCustomerNoteInput({
      customerNotes: updateData.customerNotes,
      deliveryNotes: updateData.deliveryNotes,
      customerNote: updateData.customerNote,
      notes: updateData.notes,
    });
    const isNoteOnlyRequest =
      preCheckCustomerNote !== undefined &&
      updateData.packingNotes === undefined &&
      updateData.items === undefined &&
      updateData.status === undefined &&
      updateData.deliveryDate === undefined &&
      updateData.deliveryCode === undefined &&
      updateData.distributorId === undefined &&
      updateData.communicationChannel === undefined;

    if (user.role === 'customer' && isNoteOnlyRequest) {
      return this.updateCustomerNotes(orderId, updateData, user);
    }
    if (updateData.distributorId) {
      const distributor = await this.distributorRepository.findById(updateData.distributorId);
      if (!distributor) {
        throw new NotFoundError(`Distributor with ID ${updateData.distributorId} not found`);
      }
    }

    const roleRecord = await this.roleRepository.findByName(user.role);
    if (!roleRecord) throw new BadRequestError('Invalid role');

    const { updated, isPostDelivery } = await db.transaction(async (tx) => {
      // Lock the order row first so concurrent edits/refunds serialize cleanly
      const [lockedOrder] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.id, orderId))
        .for('update');
      if (!lockedOrder) {
        throw new NotFoundError(`Order with ID ${orderId} not found`);
      }

      const order = await this.orderRepository.findById(orderId, tx);
      if (!order) {
        throw new NotFoundError(`Order with ID ${orderId} not found`);
      }

      const {
        isStaff,
        isPostDelivery: postDelivery,
        hasLeftWarehouse,
      } = this.assertCanEditOrder(order, user);

      if (!isStaff) {
        if (updateData.packingNotes !== undefined) {
          throw new ForbiddenError('Customers cannot modify internal packing notes');
        }
        if (
          updateData.status !== undefined ||
          updateData.deliveryDate !== undefined ||
          updateData.deliveryCode !== undefined ||
          updateData.distributorId !== undefined ||
          updateData.communicationChannel !== undefined
        ) {
          throw new ForbiddenError(
            'Customers can only update items or delivery notes on their order',
          );
        }
      }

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
            preOrderInformation?: string | null;
          }[]
        | undefined;

      if (updateData.items !== undefined) {
        if (updateData.items.length === 0 && !postDelivery) {
          throw new BadRequestError(
            'Order must contain at least one item. Cancel the order instead.',
          );
        }
        const result = await verifyAndProcessOrderItems(tx, updateData.items, order.type, {
          skipMinimumSubtotalCheck: isStaff,
        });
        if (isStaff && order.type === 'standard') {
          const adjusted = this.applyAdminStandardGiftAndRemovalPricing(
            order,
            result.verifiedItems,
          );
          totalPrice = adjusted.totalPrice;
          tax = adjusted.tax;
          deliveryFee = adjusted.deliveryFee;
          finalItems = adjusted.finalItems;
        } else {
          totalPrice = result.totalPrice;
          tax = result.tax;
          deliveryFee = result.deliveryFee;
          finalItems = result.verifiedItems;
        }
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

      let stripePlan: ReturnType<OrderService['planStripeOrderEditAction']> = {
        action: 'none',
        amountInCents: 0,
      };
      if (totalPrice !== undefined) {
        const effectiveTax = tax !== undefined ? tax : order.tax || 0;
        const effectiveDeliveryFee =
          deliveryFee !== undefined ? deliveryFee : order.deliveryFee || 0;
        const newGrandTotal = totalPrice + effectiveTax + effectiveDeliveryFee;
        stripePlan = this.planStripeOrderEditAction(order, newGrandTotal, isStaff);
      }

      // Apply DB updates inside the transaction before calling Stripe
      const resolvedPackingNotes = isStaff
        ? updateData.packingNotes !== undefined
          ? updateData.packingNotes
          : updateData.notes
        : undefined;
      const resolvedCustomerNotes = resolveCustomerNoteInput(
        isStaff
          ? {
              customerNotes: updateData.customerNotes,
              deliveryNotes: updateData.deliveryNotes,
              customerNote: updateData.customerNote,
            }
          : updateData,
      );
      const res = await this.orderRepository.edit(
        orderId,
        {
          ...updateData,
          ...(resolvedPackingNotes !== undefined ? { packingNotes: resolvedPackingNotes } : {}),
          ...(resolvedCustomerNotes !== undefined ? { customerNotes: resolvedCustomerNotes } : {}),
          deliveryDate: parsedDeliveryDate,
          orderUserLinks: undefined,
          totalPrice,
          tax,
          deliveryFee,
          deliveryCode,
          paymentStatus: stripePlan.nextPaymentStatus,
          skipRestoreInventoryOnEdit: hasLeftWarehouse,
          items: finalItems,
        },
        user.id,
        roleRecord.id,
        tx,
      );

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

      // Execute Stripe PI update/refund last before commit so failed DB writes never refund
      await this.executeStripeOrderEditAction(order, stripePlan);

      return { updated: res, isPostDelivery: postDelivery };
    });

    try {
      await this.cacheService.del(`order:${orderId}`);
    } catch (err) {
      logger.warn(`Redis delete failed for order ${orderId}: ${(err as Error).message}`);
    }

    const effectiveStatus = updateData.status;
    if (updated && effectiveStatus) {
      await this.syncOrderCoolerStatuses(updated, effectiveStatus);
    }

    if (updated && updated.type === 'distributor') {
      this.notificationService.sendOrderToDistributor(updated);
    }

    if (
      this.subscriptionRepository &&
      updateData.items !== undefined &&
      updated &&
      !isPostDelivery
    ) {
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

  async addOrderItem(
    orderId: string,
    input: {
      productId?: string;
      itemId?: string;
      quantity: number;
      frequency?: 'one_time' | 'weekly';
      preOrderInformation?: string | null;
    },
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    this.assertCanEditOrder(order, user);
    const productId = await this.resolveProductIdForOrder({
      productId: input.productId,
      itemId: input.itemId,
    });

    const nextItems = order.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      frequency: item.frequency || ('one_time' as const),
      preOrderInformation: item.preOrderInformation ?? null,
    }));

    const existing = nextItems.find((item) => item.productId === productId);
    if (existing) {
      existing.quantity += input.quantity;
      if (input.frequency !== undefined) {
        existing.frequency = input.frequency;
      }
      if (input.preOrderInformation !== undefined) {
        existing.preOrderInformation = input.preOrderInformation;
      }
    } else {
      nextItems.push({
        productId,
        quantity: input.quantity,
        frequency: input.frequency || 'one_time',
        preOrderInformation: input.preOrderInformation ?? null,
      });
    }

    return this.editOrder(orderId, { items: nextItems }, user);
  }

  async updateOrderItemQuantity(
    orderId: string,
    productIdOrItemId: string,
    input: {
      quantity?: number;
      delta?: number;
      frequency?: 'one_time' | 'weekly';
      preOrderInformation?: string | null;
    },
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    this.assertCanEditOrder(order, user);

    const matched = order.items.find(
      (i) => i.productId === productIdOrItemId || i.itemId === productIdOrItemId,
    );
    if (!matched) {
      throw new NotFoundError(`Item '${productIdOrItemId}' not found in Order ${orderId}`);
    }

    const nextQuantity =
      input.delta !== undefined
        ? matched.quantity + input.delta
        : input.quantity !== undefined
          ? input.quantity
          : matched.quantity;

    if (nextQuantity < 0) {
      throw new BadRequestError(
        `Cannot reduce quantity below 0. Current quantity: ${matched.quantity}`,
      );
    }

    if (nextQuantity === 0) {
      return this.removeOrderItem(orderId, matched.productId, user);
    }

    const nextItems = order.items.map((item) => {
      if (item.productId === matched.productId) {
        return {
          productId: item.productId,
          quantity: nextQuantity,
          frequency: input.frequency ?? item.frequency ?? ('one_time' as const),
          preOrderInformation:
            input.preOrderInformation !== undefined
              ? input.preOrderInformation
              : (item.preOrderInformation ?? null),
        };
      }
      return {
        productId: item.productId,
        quantity: item.quantity,
        frequency: item.frequency || ('one_time' as const),
        preOrderInformation: item.preOrderInformation ?? null,
      };
    });

    return this.editOrder(orderId, { items: nextItems }, user);
  }

  async removeOrderItem(
    orderId: string,
    productIdOrItemId: string,
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    const { isPostDelivery } = this.assertCanEditOrder(order, user);

    const matched = order.items.find(
      (i) => i.productId === productIdOrItemId || i.itemId === productIdOrItemId,
    );
    if (!matched) {
      throw new NotFoundError(`Item '${productIdOrItemId}' not found in Order ${orderId}`);
    }

    const remainingItems = order.items
      .filter((i) => i.productId !== matched.productId)
      .map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        frequency: item.frequency || ('one_time' as const),
        preOrderInformation: item.preOrderInformation ?? null,
      }));

    if (remainingItems.length === 0 && !isPostDelivery) {
      throw new BadRequestError('Order must contain at least one item. Cancel the order instead.');
    }

    return this.editOrder(orderId, { items: remainingItems }, user);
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

  async getDemandDates(options?: {
    weeksBack?: number;
    type?: 'standard' | 'distributor';
    userId?: string;
    referenceDate?: Date;
  }) {
    return this.orderRepository.getDemandDates(options);
  }

  /**
   * Returns delivery calendar dates (defaulting to 3 weeks back + upcoming cycles) scoped
   * to the requesting user unless they hold `manage:orders`.
   */
  async getOrderCalendarDates(
    user: { id: string; role: string; permissions?: string[] },
    options?: { type?: 'standard' | 'distributor'; weeksBack?: number },
  ) {
    const isAdmin = Boolean(user.permissions?.includes('manage:orders'));
    return this.orderRepository.getDemandDates({
      type: options?.type,
      weeksBack: options?.weeksBack,
      userId: isAdmin ? undefined : user.id,
    });
  }

  async advanceScheduledOrders(
    now: Date = new Date(),
  ): Promise<{ onRouteCount: number; coolerPickupCount: number }> {
    return this.schedulerService.advanceScheduledOrders(now);
  }

  async processCutoffOrders(now: Date = new Date()): Promise<{
    cancelledCount: number;
    rescheduledCount: number;
  }> {
    return this.schedulerService.processCutoffOrders(now);
  }

  async processCutoffPayments(now: Date = new Date()): Promise<{
    processedCount: number;
    successCount: number;
    failedCount: number;
  }> {
    return this.schedulerService.processCutoffPayments(now);
  }

  async processDeadlineReminders(now: Date = new Date()): Promise<{
    deadlineRemindersCount: number;
    belowMinimumRemindersCount: number;
  }> {
    return this.schedulerService.processDeadlineReminders(now);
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
