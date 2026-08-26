import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { IUserRepository } from '../interfaces/repositories/user.repository.interface';
import { ForbiddenError, NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { OrderWithDetails } from '../entities';
import { redisClient } from '../db/redis';
import { NotificationService } from './notification.service';
import { StripeService } from './stripe.service';
import { RoleRepository } from '../repositories/role.repository';
import { PushService } from './push.service';

export class OrderService {
  private readonly roleRepository = new RoleRepository();

  constructor(
    private readonly orderRepository: IOrderRepository,
    private readonly userRepository: IUserRepository,
    private readonly pushService: PushService,
    private readonly stripeService: StripeService,
    private readonly notificationService: NotificationService,
  ) {}

  async createOrder(
    user: { id: string; role: string; permissions?: string[] },
    orderData: {
      type: 'standard' | 'distributor';
      customerId?: string;
      distributorId?: string;
      communicationChannel?: 'quickbooks';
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

      const distributor = await this.userRepository.findById(orderData.distributorId);
      if (!distributor) {
        throw new NotFoundError(`Distributor with ID ${orderData.distributorId} not found`);
      }
      if (distributor.role !== 'distributor') {
        throw new BadRequestError('The assigned user must have the distributor role');
      }

      if (orderData.distributorId !== user.id) {
        const distRole = await this.roleRepository.findByName('distributor');
        if (distRole) {
          orderUserLinks.push({ userId: orderData.distributorId, roleId: distRole.id });
        }
      }

      const deliveryDate = new Date();
      const currentDay = deliveryDate.getDay();
      const daysUntilSaturday = (6 - currentDay + 7) % 7;
      deliveryDate.setDate(deliveryDate.getDate() + daysUntilSaturday + 4);
      deliveryDate.setHours(0, 0, 0, 0);

      const created = await this.orderRepository.create(
        {
          type: 'distributor',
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

      const deliveryDate = new Date();
      const currentDay = deliveryDate.getDay();
      const daysUntilSaturday = (6 - currentDay + 7) % 7;
      deliveryDate.setDate(deliveryDate.getDate() + daysUntilSaturday + 4);
      deliveryDate.setHours(0, 0, 0, 0);

      const created = await this.orderRepository.create(
        {
          type: 'standard',
          deliveryDate,
        },
        orderData.items,
        orderUserLinks,
      );

      const { clientSecret, intentId } = await this.stripeService.createBankTransferIntent(created);
      await this.orderRepository.updateStripeIntentId(created.id, intentId);

      return {
        ...created,
        clientSecret,
      };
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

  async getOrderById(
    orderId: string,
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails> {
    const cacheKey = `order:${orderId}`;
    let order: OrderWithDetails | null = null;

    try {
      const cachedOrder = await redisClient.get(cacheKey);
      if (cachedOrder) {
        order = JSON.parse(cachedOrder) as OrderWithDetails;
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
    status: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled',
    user: { id: string; role: string; permissions?: string[] },
  ): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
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
          const allowedDriverStatuses = ['dispatched', 'delivered'];
          if (!allowedDriverStatuses.includes(status)) {
            throw new BadRequestError(
              'Users with update:order_status can only update status to dispatched or delivered',
            );
          }
        } else {
          // Fallback to customer-like basic access (cancel own pending order)
          if (status !== 'cancelled') {
            throw new ForbiddenError('Basic users can only transition orders to cancelled status');
          }

          if (order.status !== 'pending') {
            throw new BadRequestError('Only pending orders can be cancelled');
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
    } else if (updated && updated.type === 'standard') {
      const customerUser = updated.users.find((u) => u.role === 'customer');
      if (customerUser) {
        const customer = await this.userRepository.findById(customerUser.id);
        if (customer && customer.pushToken) {
          this.pushService.sendOrderStatusUpdate(customer.pushToken, updated.id, updated.status);
        }
      }
    }

    return updated;
  }

  async editOrder(
    orderId: string,
    updateData: {
      distributorId?: string;
      communicationChannel?: 'quickbooks';
      status?: 'pending' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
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
        if (order.status !== 'pending') {
          throw new BadRequestError('Only pending standard orders can be edited by customers');
        }
      }
    }

    let orderUserLinks: { userId: string; roleId: string }[] | undefined = undefined;

    if (updateData.distributorId) {
      const distributor = await this.userRepository.findById(updateData.distributorId);
      if (!distributor) {
        throw new NotFoundError(`Distributor with ID ${updateData.distributorId} not found`);
      }
      if (distributor.role !== 'distributor') {
        throw new BadRequestError('The assigned user must have the distributor role');
      }
      const distRole = await this.roleRepository.findByName('distributor');
      if (distRole) {
        orderUserLinks = [{ userId: updateData.distributorId, roleId: distRole.id }];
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

      if (updateData.status && updated.type === 'standard') {
        const customerUser = updated.users.find((u) => u.role === 'customer');
        if (customerUser) {
          const customer = await this.userRepository.findById(customerUser.id);
          if (customer && customer.pushToken) {
            this.pushService.sendOrderStatusUpdate(customer.pushToken, updated.id, updated.status);
          }
        }
      }
    }

    return updated;
  }
}
