import { Transaction } from '../db/connection';
import { CartUnavailableReason } from '../entities';
import {
  ICartRepository,
  CartItemWithProductRow,
} from '../interfaces/repositories/cart.repository.interface';
import {
  ProductAvailabilityService,
  ProductAvailabilityInfo,
  UNAVAILABLE_MESSAGES,
  PUSH_NOTIFICATION_COPY,
} from './product_availability.service';
import { calculateStandardTaxCents } from '../helpers/order.helper';
import { BadRequestError, NotFoundError } from '../shared/errors/app-error';
import { AddCartItemInput, UpdateCartItemInput } from '../dtos/cart.dto';

export { UNAVAILABLE_MESSAGES, PUSH_NOTIFICATION_COPY };

export interface CartActiveItemResponse {
  id: string;
  productId: string;
  name: string;
  merchandisingName: string;
  quantity: number;
  price: number;
  lineTotal: number;
  frequency: 'one_time' | 'weekly';
  preOrderInformation: string | null;
  availableQuantity: number;
  limitApplied: boolean;
  quantityAdjusted?: boolean;
  product: {
    id: string;
    productId: string;
    merchandisingName: string;
    sellingPrice: number;
    isLive: boolean;
    saleMode: string;
    merchandiseWeight: string;
    totalCaseWeight: string;
    photos: unknown;
    singleItemUnit: string | null;
    buyingUnit: string | null;
  };
}

export interface CartUnavailableItemResponse {
  id: string;
  productId: string;
  name: string;
  merchandisingName: string;
  requestedQuantity: number;
  availableQuantity: number;
  reason: CartUnavailableReason;
  message: string;
  suggestion: string;
  disabled: true;
  isDisabled: true;
  removedAt: Date | null;
  product: {
    id: string;
    productId: string;
    merchandisingName: string;
    sellingPrice: number;
    isLive: boolean;
    saleMode: string;
    photos: unknown;
  } | null;
}

export interface CartResponse {
  id: string;
  userId: string;
  limitOrderQuantityToAvailableInventory: boolean;
  items: CartActiveItemResponse[];
  unavailableItems: CartUnavailableItemResponse[];
  hasUnavailableItems: boolean;
  unavailableNotice: string | null;
  subtotal: number;
  tax: number;
  deliveryFee: number;
  totalPrice: number;
  grandTotal: number;
}

export class CartService {
  constructor(
    private readonly cartRepository: ICartRepository,
    private readonly availabilityService: ProductAvailabilityService,
  ) {}

  private buildUnavailableItem(
    row: CartItemWithProductRow,
    avail: ProductAvailabilityInfo | undefined,
    reason: CartUnavailableReason,
    message: string,
    removedAt: Date | null,
  ): CartUnavailableItemResponse {
    const prod = row.product;
    return {
      id: row.cartItem.id,
      productId: row.cartItem.productId,
      name: prod?.merchandisingName || 'Product',
      merchandisingName: prod?.merchandisingName || 'Product',
      requestedQuantity: row.cartItem.quantity,
      availableQuantity: avail?.availableQuantity ?? 0,
      reason,
      message,
      suggestion: 'Please select an alternative product.',
      disabled: true,
      isDisabled: true,
      removedAt,
      product: prod
        ? {
            id: prod.id,
            productId: prod.productId,
            merchandisingName: prod.merchandisingName,
            sellingPrice: prod.sellingPrice,
            isLive: prod.isLive,
            saleMode: prod.saleMode,
            photos: row.item?.photos || null,
          }
        : null,
    };
  }

  async getCart(userId: string): Promise<CartResponse> {
    const cart = await this.cartRepository.ensureCart(userId);
    const limitEnabled = await this.availabilityService.isInventoryLimitEnabled();
    const rawRows = await this.cartRepository.findCartItemsWithProducts(cart.id);

    const availabilityMap = await this.availabilityService.evaluateProductsAvailability(
      rawRows.map((r) => r.cartItem.productId),
    );

    const activeItems: CartActiveItemResponse[] = [];
    const unavailableItems: CartUnavailableItemResponse[] = [];

    for (const row of rawRows) {
      const ci = row.cartItem;
      const prod = row.product;
      const itemRec = row.item;
      const avail = availabilityMap.get(ci.productId);

      if (ci.status !== 'active') {
        const reason: CartUnavailableReason = ci.unavailableReason || 'product_disabled';
        const message = ci.unavailableMessage || UNAVAILABLE_MESSAGES[reason];
        unavailableItems.push(this.buildUnavailableItem(row, avail, reason, message, ci.removedAt));
        continue;
      }

      if (!avail || !avail.isAvailable) {
        const reason: CartUnavailableReason = avail?.reason || 'product_disabled';
        const message = avail?.message || UNAVAILABLE_MESSAGES[reason];
        const now = new Date();
        await this.cartRepository.updateCartItem(ci.id, {
          status: 'unavailable',
          unavailableReason: reason,
          unavailableMessage: message,
          removedAt: now,
        });
        unavailableItems.push(this.buildUnavailableItem(row, avail, reason, message, now));
        continue;
      }

      let effectiveQuantity = ci.quantity;
      let quantityAdjusted = false;
      if (
        avail.limitToInventory &&
        avail.availableQuantity > 0 &&
        ci.quantity > avail.availableQuantity
      ) {
        effectiveQuantity = avail.availableQuantity;
        quantityAdjusted = true;
        await this.cartRepository.updateCartItem(ci.id, { quantity: effectiveQuantity });
      }

      const price = prod?.sellingPrice ?? avail.sellingPrice;
      const lineTotal = Math.round(price * effectiveQuantity);

      activeItems.push({
        id: ci.id,
        productId: ci.productId,
        name: prod?.merchandisingName || avail.name,
        merchandisingName: prod?.merchandisingName || avail.name,
        quantity: effectiveQuantity,
        price,
        lineTotal,
        frequency: ci.frequency,
        preOrderInformation: ci.preOrderInformation ?? null,
        availableQuantity: avail.availableQuantity,
        limitApplied: avail.limitToInventory,
        ...(quantityAdjusted ? { quantityAdjusted: true } : {}),
        product: {
          id: prod?.id || ci.productId,
          productId: prod?.productId || '',
          merchandisingName: prod?.merchandisingName || avail.name,
          sellingPrice: price,
          isLive: prod?.isLive ?? avail.isLive,
          saleMode: prod?.saleMode ?? avail.saleMode,
          merchandiseWeight: itemRec?.merchandiseWeight || '',
          totalCaseWeight: itemRec?.merchandiseWeight || '',
          photos: itemRec?.photos || null,
          singleItemUnit: itemRec?.singleItemUnit || null,
          buyingUnit: itemRec?.buyingUnit || null,
        },
      });
    }

    const subtotal = activeItems.reduce((sum, item) => sum + item.lineTotal, 0);
    const tax = calculateStandardTaxCents(subtotal, 'standard');
    const deliveryFee = 0;

    return {
      id: cart.id,
      userId,
      limitOrderQuantityToAvailableInventory: limitEnabled,
      items: activeItems,
      unavailableItems,
      hasUnavailableItems: unavailableItems.length > 0,
      unavailableNotice:
        unavailableItems.length > 0
          ? 'One or more items in your cart are unavailable and have been removed from your active order. Please review your cart and select alternative products.'
          : null,
      subtotal,
      tax,
      deliveryFee,
      totalPrice: subtotal,
      grandTotal: subtotal + tax + deliveryFee,
    };
  }

  async addItem(userId: string, input: AddCartItemInput): Promise<CartResponse> {
    const availabilityMap = await this.availabilityService.evaluateProductsAvailability([
      input.productId,
    ]);
    const avail = availabilityMap.get(input.productId);
    if (!avail || avail.isArchived) {
      throw new NotFoundError(`Product with ID ${input.productId} not found`);
    }
    if (!avail.isAvailable) {
      throw new BadRequestError(avail.message || UNAVAILABLE_MESSAGES.product_disabled);
    }

    const cart = await this.cartRepository.ensureCart(userId);
    const existingItem = await this.cartRepository.findCartItem(cart.id, input.productId);

    const nextQuantity =
      existingItem && existingItem.status === 'active'
        ? existingItem.quantity + input.quantity
        : input.quantity;

    if (avail.limitToInventory && nextQuantity > avail.availableQuantity) {
      throw new BadRequestError(
        `Only ${avail.availableQuantity} unit(s) of '${avail.name}' available in inventory`,
      );
    }

    await this.cartRepository.upsertActiveItem(
      cart.id,
      {
        productId: input.productId,
        quantity: nextQuantity,
        frequency: input.frequency || existingItem?.frequency || 'one_time',
        preOrderInformation:
          input.preOrderInformation !== undefined
            ? input.preOrderInformation
            : (existingItem?.preOrderInformation ?? null),
      },
      existingItem?.id,
    );

    return this.getCart(userId);
  }

  async updateItem(
    userId: string,
    productId: string,
    input: UpdateCartItemInput,
  ): Promise<CartResponse> {
    const cart = await this.cartRepository.ensureCart(userId);
    const existingItem = await this.cartRepository.findCartItem(cart.id, productId);
    if (!existingItem) {
      throw new NotFoundError(`Product ${productId} not found in cart`);
    }

    if (existingItem.status === 'unavailable') {
      throw new BadRequestError(
        existingItem.unavailableMessage ||
          'Unavailable products cannot be selected or purchased. Please remove it or pick an alternative product.',
      );
    }

    const nextQuantity =
      input.delta !== undefined
        ? existingItem.quantity + input.delta
        : input.quantity !== undefined
          ? input.quantity
          : existingItem.quantity;

    if (nextQuantity <= 0) {
      await this.cartRepository.deleteCartItemById(existingItem.id);
      return this.getCart(userId);
    }

    const availabilityMap = await this.availabilityService.evaluateProductsAvailability([
      productId,
    ]);
    const avail = availabilityMap.get(productId);
    if (!avail || !avail.isAvailable) {
      const reason: CartUnavailableReason = avail?.reason || 'product_disabled';
      const message = avail?.message || UNAVAILABLE_MESSAGES[reason];
      await this.cartRepository.updateCartItem(existingItem.id, {
        status: 'unavailable',
        unavailableReason: reason,
        unavailableMessage: message,
        removedAt: new Date(),
      });
      throw new BadRequestError(message);
    }

    if (avail.limitToInventory && nextQuantity > avail.availableQuantity) {
      throw new BadRequestError(
        `Only ${avail.availableQuantity} unit(s) of '${avail.name}' available in inventory`,
      );
    }

    await this.cartRepository.updateCartItem(existingItem.id, {
      quantity: nextQuantity,
      ...(input.frequency !== undefined ? { frequency: input.frequency } : {}),
      ...(input.preOrderInformation !== undefined
        ? { preOrderInformation: input.preOrderInformation }
        : {}),
    });

    return this.getCart(userId);
  }

  async removeItem(userId: string, productId: string): Promise<CartResponse> {
    const cart = await this.cartRepository.ensureCart(userId);
    await this.cartRepository.deleteCartItemByProduct(cart.id, productId);
    return this.getCart(userId);
  }

  async dismissUnavailableItems(userId: string, productId?: string): Promise<CartResponse> {
    const cart = await this.cartRepository.ensureCart(userId);
    await this.cartRepository.deleteUnavailableItems(cart.id, productId);
    return this.getCart(userId);
  }

  async clearCart(userId: string, tx?: Transaction): Promise<void> {
    await this.cartRepository.clearCart(userId, tx);
  }

  async clearPurchasedProductsFromCart(
    userId: string,
    productIds: string[],
    tx?: Transaction,
  ): Promise<void> {
    await this.cartRepository.clearProductsFromCart(userId, productIds, tx);
  }
}
