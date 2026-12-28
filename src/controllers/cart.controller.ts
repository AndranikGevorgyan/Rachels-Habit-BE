import { Request, Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import { CartService } from '../services/cart.service';
import { ProductAvailabilityService } from '../services/product_availability.service';
import { OrderCreationService } from '../services/order_creation.service';
import { resolveCustomerNoteInput } from '../helpers/order.helper';
import { BadRequestError } from '../shared/errors/app-error';
import { OrderUnavailableItem } from '../entities';

export class CartController {
  constructor(
    private readonly cartService: CartService,
    private readonly availabilityService: ProductAvailabilityService,
    private readonly orderCreationService: OrderCreationService,
  ) {}

  getCart = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const cart = await this.cartService.getCart(user.id);

    res.status(200).json({
      status: 'success',
      data: {
        cart,
      },
    });
  };

  addItem = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const cart = await this.cartService.addItem(user.id, req.body);

    res.status(200).json({
      status: 'success',
      data: {
        cart,
      },
    });
  };

  updateItem = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const { productId } = req.params;
    const cart = await this.cartService.updateItem(user.id, productId, req.body);

    res.status(200).json({
      status: 'success',
      data: {
        cart,
      },
    });
  };

  removeItem = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const { productId } = req.params;
    const cart = await this.cartService.removeItem(user.id, productId);

    res.status(200).json({
      status: 'success',
      data: {
        cart,
      },
    });
  };

  dismissUnavailableItem = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const { productId } = req.params;
    const cart = await this.cartService.dismissUnavailableItems(user.id, productId);

    res.status(200).json({
      status: 'success',
      data: {
        cart,
      },
    });
  };

  clearCart = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    await this.cartService.clearCart(user.id);

    res.status(200).json({
      status: 'success',
      message: 'Cart cleared successfully',
    });
  };

  checkout = async (req: Request, res: Response): Promise<void> => {
    const user = (req as AuthenticatedRequest).user!;
    const cart = await this.cartService.getCart(user.id);

    if (cart.items.length === 0) {
      throw new BadRequestError(
        cart.hasUnavailableItems
          ? 'All items in your cart are currently unavailable. Please select alternative products before checking out.'
          : 'Your cart is empty',
      );
    }

    const preExcludedUnavailableItems: OrderUnavailableItem[] = cart.unavailableItems.map((u) => ({
      productId: u.productId,
      name: u.name,
      merchandisingName: u.merchandisingName,
      requestedQuantity: u.requestedQuantity,
      availableQuantity: u.availableQuantity,
      reason: u.reason,
      message: u.message,
      disabled: true,
      excludedAt: (u.removedAt ? new Date(u.removedAt) : new Date()).toISOString(),
    }));

    const customerNotes = resolveCustomerNoteInput(req.body);

    const order = await this.orderCreationService.createOrder(user, {
      type: 'standard',
      deliveryDate: req.body?.deliveryDate,
      deliveryCode: req.body?.deliveryCode,
      ...(customerNotes !== undefined ? { customerNotes } : {}),
      items: cart.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        frequency: item.frequency,
        preOrderInformation: item.preOrderInformation,
      })),
      preExcludedUnavailableItems,
    });

    res.status(201).json({
      status: 'success',
      data: {
        order,
      },
    });
  };

  getInventoryLimitSetting = async (_req: Request, res: Response): Promise<void> => {
    const enabled = await this.availabilityService.isInventoryLimitEnabled();
    res.status(200).json({
      status: 'success',
      data: {
        limitOrderQuantityToAvailableInventory: enabled,
      },
    });
  };

  updateInventoryLimitSetting = async (req: Request, res: Response): Promise<void> => {
    const enabled = Boolean(
      req.body.limitOrderQuantityToAvailableInventory ?? req.body.enabled ?? false,
    );
    const result = await this.availabilityService.setInventoryLimitEnabled(enabled);

    res.status(200).json({
      status: 'success',
      data: result,
    });
  };
}
