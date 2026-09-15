import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { IDistributorRepository } from '../interfaces/repositories/distributor.repository.interface';
import { ForbiddenError, NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { OrderWithDetails } from '../entities';
import { redisClient } from '../db/redis';
import { NotificationService } from './notification.service';
import { StripeService } from './stripe.service';
import { IRoleRepository } from '../interfaces/repositories/role.repository.interface';
import { logger } from '../shared/logger';

type OrderStatus =
  | 'requested'
  | 'packing'
  | 'on_route'
  | 'delivered'
  | 'cooler_pickup'
  | 'return'
  | 'cancelled'
  | 'archived';

// Valid status transitions for standard customer orders
const STANDARD_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  requested: ['packing', 'cancelled'],
  packing: ['on_route', 'cancelled'],
  on_route: ['delivered'],
  delivered: ['cooler_pickup', 'archived'],
  cooler_pickup: ['return', 'archived'],
  return: ['archived'],
  cancelled: ['archived'],
  archived: [],
};

// Valid status transitions for distributor orders
const DISTRIBUTOR_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  requested: ['on_route', 'cancelled'],
  packing: [],
  on_route: ['delivered'],
  delivered: ['archived'],
  cooler_pickup: [],
  return: [],
  cancelled: ['archived'],
  archived: [],
};

export class OrderService {
  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly userRepository: IUserRepository,
    private readonly distributorRepository: IDistributorRepository,
    private readonly stripeService: StripeService,
    private readonly notificationService: NotificationService,
    private readonly roleRepository: IRoleRepository,
  ) {}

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

    // Always link the creator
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

      let deliveryDate: Date;
      if (orderData.deliveryDate) {
        deliveryDate = new Date(orderData.deliveryDate);
      } else {
        deliveryDate = new Date();
        const currentDay = deliveryDate.getDay();
        const daysUntilSaturday = (6 - currentDay + 7) % 7;
        deliveryDate.setDate(deliveryDate.getDate() + daysUntilSaturday + 4);
        deliveryDate.setHours(0, 0, 0, 0);
      }

      const created = await this.orderRepository.create(
        {
          type: 'distributor',
          distributorId: orderData.distributorId,
          communicationChannel: orderData.communicationChannel,
          deliveryDate,
        },
        orderData.items,
        orderUserLinks,
      );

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

      let deliveryDate: Date;
      if (orderData.deliveryDate) {
        deliveryDate = new Date(orderData.deliveryDate);
      } else {
        deliveryDate = new Date();
        const currentDay = deliveryDate.getDay();
        const daysUntilSaturday = (6 - currentDay + 7) % 7;
        deliveryDate.setDate(deliveryDate.getDate() + daysUntilSaturday + 4);
        deliveryDate.setHours(0, 0, 0, 0);
      }

      const created = await this.orderRepository.create(
        {
          type: 'standard',
          deliveryDate,
        },
        orderData.items,
        orderUserLinks,
      );

      try {
        const { clientSecret, intentId } = await this.stripeService.createBankTransferIntent(created);
        await this.orderRepository.updateStripeIntentId(created.id, intentId);

        return {
          ...created,
          clientSecret,
        };
      } catch (stripeError) {
        // Compensation Transaction: cancel order and restore stock
        await this.orderRepository.update(created.id, { status: 'cancelled' });
        throw new Error('Payment initialization failed. Order cancelled.');
      }
    }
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
    },
  ): Promise<{ data: OrderWithDetails[]; total: number }> {
    if (!user.permissions?.includes('manage:orders')) {
      return this.orderRepository.findAll({ ...filters, userId: user.id });
    }

    return this.orderRepository.findAll(filters);
  }

  async processWeeklySubscriptions(): Promise<number> {
    const subscriptions = await this.orderRepository.findActiveWeeklySubscriptions();
    let createdCount = 0;

    for (const sub of subscriptions) {
      try {
        const nextSaturday = new Date();
        const currentDay = nextSaturday.getDay();
        const daysUntilSaturday = (6 - currentDay + 7) % 7;
        nextSaturday.setDate(nextSaturday.getDate() + daysUntilSaturday + (daysUntilSaturday === 0 ? 7 : 0));
        nextSaturday.setHours(0, 0, 0, 0);

        // System user for internal creation
        const systemUser = { id: sub.userId, role: 'system', permissions: ['manage:orders'] };

        await this.createOrder(systemUser, {
          type: sub.type,
          customerId: sub.type === 'standard' ? sub.userId : undefined,
          distributorId: sub.distributorId || undefined,
          communicationChannel: sub.communicationChannel || undefined,
          deliveryDate: nextSaturday.toISOString(),
          items: sub.items,
        });

        createdCount++;
        logger.info(`Created weekly subscription order for ${sub.type === 'standard' ? 'user' : 'distributor'} ${sub.userId}`);
      } catch (err) {
        logger.error(`Failed to process subscription for ${sub.userId}: ${(err as Error).message}`);
      }
    }

    return createdCount;
  }

  async getOrderById(
    orderId: string,
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails> {
    const cacheKey = `order:${orderId}`;
    let order: OrderWithDetails | null = null;

    try {
      const cachedOrder = await redisClient.get(cacheKey);
      if (cachedOrder) {
        const dateReviver = (key: string, value: unknown) => {
          const isDateKey = ['createdAt', 'updatedAt', 'deliveryDate'].includes(key);
          if (isDateKey && typeof value === 'string') {
            return new Date(value);
          }
          return value;
        };
        order = JSON.parse(cachedOrder, dateReviver) as OrderWithDetails;
      }
    } catch (err) {
      // Gracefully handle redis read failures
    }

    if (!order) {
      order = await this.orderRepository.findById(orderId);
      if (!order) {
        throw new NotFoundError(`Order with ID ${orderId} not found`);
      }
      try {
        await redisClient.set(cacheKey, JSON.stringify(order), { EX: 300 }); // 5 minutes TTL
      } catch (err) {
        // Gracefully handle redis write failures
      }
    }

    if (!user.permissions?.includes('manage:orders')) {
      const isLinked = order.users.some((u) => u.id === user.id);
      if (!isLinked) {
        throw new ForbiddenError('You do not have permission to access this order');
      }
    }

    return order;
  }

  async getOrderUsers(
    orderId: string,
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails['users']> {
    const order = await this.getOrderById(orderId, user);
    return order.users;
  }

  async assignOrder(orderId: string, staffId: string): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    const driverRole = await this.roleRepository.findByName('driver');
    if (!driverRole) throw new BadRequestError('Driver role not found');

    const updated = await this.orderRepository.edit(
      orderId,
      { orderUserLinks: [{ userId: staffId, roleId: driverRole.id }] },
      staffId,
      driverRole.id,
    );

    try {
      await redisClient.del(`order:${orderId}`);
    } catch (err) {
      // Gracefully handle redis delete failures
    }

    return updated;
  }

  async updateStatus(
    orderId: string,
    status:
      | 'requested'
      | 'packing'
      | 'on_route'
      | 'delivered'
      | 'cooler_pickup'
      | 'return'
      | 'cancelled'
      | 'archived',
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    // Validate status transition
    const transitions =
      order.type === 'distributor' ? DISTRIBUTOR_ORDER_TRANSITIONS : STANDARD_ORDER_TRANSITIONS;
    const allowedNextStatuses = transitions[order.status as OrderStatus] || [];
    if (!allowedNextStatuses.includes(status)) {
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
        if (!isLinked) {
          throw new ForbiddenError('You do not have permission to update this order');
        }

        if (user.permissions?.includes('update:order_status')) {
          const allowedDriverStatuses = ['on_route', 'delivered'];
          if (!allowedDriverStatuses.includes(status)) {
            throw new BadRequestError(
              'Users with update:order_status can only update status to on_route or delivered',
            );
          }
        } else {
          // Fallback to customer-like basic access (cancel own pending order)
          if (status !== 'cancelled') {
            throw new ForbiddenError('Basic users can only transition orders to cancelled status');
          }

          if (order.status !== 'requested') {
            throw new BadRequestError('Only requested orders can be cancelled');
          }
        }
      }
    }

    const roleRecord = await this.roleRepository.findByName(user.role);
    if (!roleRecord) throw new BadRequestError('Invalid role');

    const updated = await this.orderRepository.update(orderId, { status }, user.id, roleRecord.id);

    try {
      await redisClient.del(`order:${orderId}`);
    } catch (err) {
      // Gracefully handle redis delete failures
    }

    if (updated && updated.type === 'distributor') {
      this.notificationService.sendOrderToDistributor(updated);
    }

    return updated;
  }

  async editOrder(
    orderId: string,
    updateData: {
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      status?:
        | 'requested'
        | 'packing'
        | 'on_route'
        | 'delivered'
        | 'cooler_pickup'
        | 'return'
        | 'cancelled'
        | 'archived';
      items?: { productId: string; quantity: number }[];
    },
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    const isLinked = order.users.some((u) => u.id === user.id);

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

    const updated = await this.orderRepository.edit(
      orderId,
      { ...updateData, orderUserLinks },
      user.id,
      roleRecord.id,
    );

    try {
      await redisClient.del(`order:${orderId}`);
    } catch (err) {
      // Gracefully handle redis delete failures
    }

    if (updated) {
      this.notificationService.sendOrderToDistributor(updated);
    }

    return updated;
  }

  async archiveOldOrders(daysOld: number = 7): Promise<number> {
    return this.orderRepository.archiveOldOrders(daysOld);
  }
}
