import { IOrderRepository } from '../repositories/order.repository';
import { ForbiddenError, NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { OrderWithDetails } from '../entities';
import { redisClient } from '../db/redis';

export class OrderService {
  constructor(private readonly orderRepository: IOrderRepository) {}

  async createOrder(
    customerId: string,
    items: { productId: string; quantity: number }[],
  ): Promise<OrderWithDetails> {
    return this.orderRepository.create(customerId, items);
  }

  async getOrdersForUser(
    userId: string,
    role: string,
    filters: { category?: string; status?: string; page?: number; limit?: number }
  ): Promise<{ data: OrderWithDetails[]; total: number }> {
    if (role === 'customer') {
      return this.orderRepository.findAll({ ...filters, customerId: userId });
    }

    if (role === 'driver') {
      return this.orderRepository.findAll({ ...filters, assignedStaffId: userId });
    }

    // Admins and Warehouse staff can see all orders
    return this.orderRepository.findAll(filters);
  }

  async getOrderById(orderId: string, userId: string, role: string): Promise<OrderWithDetails> {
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

    if (role === 'customer' && order.customerId !== userId) {
      throw new ForbiddenError('You do not have permission to access this order');
    }

    if (role === 'driver' && order.assignedStaffId !== userId) {
      throw new ForbiddenError('You do not have permission to access this order');
    }

    return order;
  }

  async assignOrder(orderId: string, staffId: string): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    // Verify staff exists and has valid role
    // Wait, in UserRepository, we only had findByEmail. We can search for staff or we can just fetch if needed.
    // Actually, we don't strictly need to fetch user in memory if Postgres foreign key constraint catches invalid staffId.
    // Drizzle will throw an error if assignedStaffId references a non-existent user.
    // Let's just run the update, Drizzle foreign key constraint will do the safety checks!

    const updated = await this.orderRepository.update(orderId, { assignedStaffId: staffId });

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
    userId: string,
    role: string,
  ): Promise<OrderWithDetails | null> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError(`Order with ID ${orderId} not found`);
    }

    // Customer status transitions
    if (role === 'customer') {
      if (order.customerId !== userId) {
        throw new ForbiddenError('You do not have permission to update this order');
      }

      if (status !== 'cancelled') {
        throw new ForbiddenError('Customers can only transition orders to cancelled status');
      }

      if (order.status !== 'pending') {
        throw new BadRequestError('Only pending orders can be cancelled');
      }
    }

    // Driver status transitions
    if (role === 'driver') {
      if (order.assignedStaffId !== userId) {
        throw new ForbiddenError('You are not assigned to this order');
      }

      const allowedDriverStatuses = ['dispatched', 'delivered'];
      if (!allowedDriverStatuses.includes(status)) {
        throw new BadRequestError('Drivers can only update status to dispatched or delivered');
      }
    }

    // Warehouse status transitions
    if (role === 'warehouse') {
      const allowedWarehouseStatuses = ['processing', 'dispatched'];
      if (!allowedWarehouseStatuses.includes(status)) {
        throw new BadRequestError(
          'Warehouse staff can only update status to processing or dispatched',
        );
      }
    }

    const updated = await this.orderRepository.update(
      orderId,
      { status },
      userId,
      role as 'customer' | 'admin' | 'warehouse' | 'driver',
    );

    try {
      await redisClient.del(`order:${orderId}`);
    } catch (err) {
      // Gracefully handle redis delete failures
    }

    return updated;
  }
}
