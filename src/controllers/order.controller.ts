import { Request, Response } from 'express';

import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { OrderService } from '../services/order.service';
import { OrderCreationService } from '../services/order_creation.service';
import { OrderFulfillmentService } from '../services/order_fulfillment.service';
import { GetOrdersQueryInput, GetOrderDeliveryDatesQueryInput } from '../dtos/order.dto';
import { generateCsv, mapOrderToCsvRow } from '../utils/csv.util';
import { generateOrderPdf } from '../utils/pdf.util';
import { getOrderCutoffDate } from '../helpers/order.helper';

export class OrderController {
  constructor(
    private readonly orderService: OrderService,
    private readonly orderCreationService: OrderCreationService,
    private readonly orderFulfillmentService: OrderFulfillmentService,
  ) {}

  createOrder = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const result = await this.orderCreationService.createOrder(user, req.body);

    res.status(201).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };

  getOrders = async (
    req: Request<
      Record<string, never>,
      Record<string, never>,
      Record<string, never>,
      GetOrdersQueryInput
    >,
    res: Response,
  ): Promise<void> => {
    const user = (req as unknown as AuthenticatedRequest).user!;
    const {
      category,
      status,
      type,
      deliveryDate,
      startDate,
      endDate,
      weeksBack,
      export: exportFormat,
      active,
      packerId,
      search,
      orderCode,
      deliveryCode,
      customerCode,
      userCode,
      itemCode,
      distributorCode,
    } = req.query;
    let { page, limit } = req.query;

    if (exportFormat === 'csv') {
      limit = 10000;
      page = 1;
    }

    const result = await this.orderService.getOrdersForUser(user, {
      category,
      status,
      page,
      limit,
      type,
      deliveryDate,
      startDate,
      endDate,
      weeksBack,
      active,
      packerId,
      search,
      orderCode,
      deliveryCode,
      customerCode,
      userCode,
      itemCode,
      distributorCode,
    });

    if (exportFormat === 'csv') {
      const csv = generateCsv(result.data.map(mapOrderToCsvRow));
      res.header('Content-Type', 'text/csv');
      res.attachment('orders_export.csv');
      res.send(csv);
      return;
    }

    const dates = await this.orderService.getOrderCalendarDates(user, {
      type,
      weeksBack,
    });

    const activeOrder =
      result.data.find((o) => o.status === 'requested' || o.status === 'packing') || result.data[0];
    const orderCutoffDate =
      activeOrder?.orderCutoffDate ||
      (activeOrder?.deliveryDate ? getOrderCutoffDate(activeOrder.deliveryDate) : null);

    res.status(200).json({
      status: 'success',
      results: result.data.length,
      data: {
        orders: result.data,
        total: result.total,
        dates,
        orderCutoffDate,
      },
    });
  };

  getDeliveryDates = async (req: Request, res: Response): Promise<void> => {
    const user = (req as unknown as AuthenticatedRequest).user!;
    const { type, weeksBack } = req.query as unknown as GetOrderDeliveryDatesQueryInput;
    const dates = await this.orderService.getOrderCalendarDates(user, { type, weeksBack });

    res.status(200).json({
      status: 'success',
      results: dates.length,
      data: {
        dates,
        weeksBack: weeksBack ?? 3,
      },
    });
  };

  getOrderDetails = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const result = await this.orderService.getOrderById(orderId, user);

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
    const result = await this.orderService.getOrderUsers(orderId, user);

    res.status(200).json({
      status: 'success',
      data: {
        users: result,
      },
    });
  };

  assignOrder = async (req: Request, res: Response): Promise<void> => {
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

  assignPacker = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.id;
    const { packerId } = req.body;
    const result = await this.orderFulfillmentService.assignPacker(orderId, packerId);

    res.status(200).json({
      status: 'success',
      data: { order: result },
    });
  };

  updateOrderStatus = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const { status } = req.body;
    const result = await this.orderService.updateStatus(orderId, status, user);

    res.status(200).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };

  packOrderItem = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.id;
    const productId = req.params.itemId;
    const updateData = req.body;

    const result = await this.orderFulfillmentService.packOrderItem(orderId, productId, updateData);

    res.status(200).json({
      status: 'success',
      data: { order: result },
    });
  };

  unpackOrderItem = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.id;
    const productId = req.params.itemId;

    const result = await this.orderFulfillmentService.unpackOrderItem(orderId, productId);

    res.status(200).json({
      status: 'success',
      data: { order: result },
    });
  };

  editOrder = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const result = await this.orderService.editOrder(orderId, req.body, user);

    res.status(200).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };

  updateCustomerNotes = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const result = await this.orderService.updateCustomerNotes(orderId, req.body, user);

    res.status(200).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };

  addOrderItem = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const result = await this.orderService.addOrderItem(orderId, req.body, user);

    res.status(200).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };

  updateOrderItemQuantity = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const productIdOrItemId = req.params.itemId;
    const result = await this.orderService.updateOrderItemQuantity(
      orderId,
      productIdOrItemId,
      req.body,
      user,
    );

    res.status(200).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };

  removeOrderItem = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const productIdOrItemId = req.params.itemId;
    const result = await this.orderService.removeOrderItem(orderId, productIdOrItemId, user);

    res.status(200).json({
      status: 'success',
      data: {
        order: result,
      },
    });
  };

  downloadInvoicePdf = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;

    const order = await this.orderService.getOrderById(orderId, user);
    const pdfBuffer = generateOrderPdf(order);
    const fileLabel = order.orderCode || order.id;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=Invoice_${fileLabel}.pdf`);
    res.send(pdfBuffer);
  };

  assignCooler = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.id;
    const payload = Array.isArray(req.body.coolers) ? req.body.coolers : req.body;
    const result = await this.orderFulfillmentService.assignCooler(orderId, payload);

    res.status(200).json({
      status: 'success',
      data: { order: result },
    });
  };

  savePacking = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.id;
    const result = await this.orderFulfillmentService.savePackingProgress(orderId, req.body);

    res.status(200).json({
      status: 'success',
      data: { order: result },
    });
  };

  startPacking = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.id;
    const result = await this.orderFulfillmentService.startPacking(orderId);

    res.status(200).json({
      status: 'success',
      data: { order: result },
    });
  };

  setCoolerReady = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.id;
    const result = await this.orderFulfillmentService.setCoolerReady(orderId);

    res.status(200).json({
      status: 'success',
      data: { order: result },
    });
  };

  setOrderLoaded = async (req: Request, res: Response): Promise<void> => {
    const orderId = req.params.id;
    const result = await this.orderFulfillmentService.setOrderLoaded(orderId);

    res.status(200).json({
      status: 'success',
      data: { order: result },
    });
  };

  aggregateDemand = async (req: Request, res: Response): Promise<void> => {
    const deliveryDate = req.query.deliveryDate as string | undefined;

    const dates = await this.orderService.getDemandDates();
    const result = await this.orderService.aggregateDistributorDemand(deliveryDate);

    res.status(200).json({
      status: 'success',
      data: {
        dates,
        distributors: result.distributors,
        grandTotal: result.grandTotal,
      },
    });
  };

  getWeeklyLimit = async (req: Request, res: Response): Promise<void> => {
    const deliveryDate = req.query.deliveryDate as string | undefined;
    const result = await this.orderService.getWeeklyLimit(deliveryDate);

    res.status(200).json({
      status: 'success',
      data: result,
    });
  };

  updateWeeklyLimit = async (req: Request, res: Response): Promise<void> => {
    const { limit } = req.body;
    const result = await this.orderService.updateWeeklyLimit(limit);

    res.status(200).json({
      status: 'success',
      data: result,
    });
  };

  confirmPayment = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const orderId = req.params.id;
    const result = await this.orderService.confirmPayment(orderId, user);

    res.status(200).json({
      status: 'success',
      data: result,
    });
  };
}
