import { Request, Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { OrderService } from '../services/order.service';
import { ForbiddenError } from '../shared/errors/app-error';
import { GetOrdersQueryInput } from '../dtos/order.dto';

export class OrderController {
  constructor(private readonly orderService: OrderService) {}

  createOrder = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const result = await this.orderService.createOrder(user.id, user.role, req.body);

    res.status(201).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };

  getOrders = async (
    req: Request<{}, {}, {}, GetOrdersQueryInput>,
    res: Response,
  ): Promise<void> => {
    const user = (req as unknown as AuthenticatedRequest).user!;
    const { category, status, page, limit, type, deliveryDate } = req.query;

    const result = await this.orderService.getOrdersForUser(user.id, user.role, {
      category,
      status,
      page,
      limit,
      type,
      deliveryDate,
    });

    res.status(200).json({
      status: 'success',
      results: result.data.length,
      total: result.total,
      data: {
        orders: result.data,
      },
    });
  };

  getOrderDetails = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const result = await this.orderService.getOrderById(orderId, user.id, user.role);

    res.status(200).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };

  getOrderUsers = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const result = await this.orderService.getOrderUsers(orderId, user.id, user.role);

    res.status(200).json({
      status: 'success',
      data: {
        users: result,
      },
    });
  };

  assignOrder = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    if (user.role !== 'admin') {
      throw new ForbiddenError('Only admin staff can assign orders');
    }

    const orderId = req.params.id;
    const { assignedStaffId } = req.body;
    const result = await this.orderService.assignOrder(orderId, assignedStaffId);

    res.status(200).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };

  updateOrderStatus = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const { status } = req.body;
    const result = await this.orderService.updateStatus(orderId, status, user.id, user.role);

    res.status(200).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };

  editOrder = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const result = await this.orderService.editOrder(orderId, req.body, user.id, user.role);

    res.status(200).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };
}
