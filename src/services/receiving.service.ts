import { ValidateDeliveryInput } from '../dtos/receiving.dto';
import {
  IReceivingService,
  ExpectedDelivery,
} from '../interfaces/services/receiving.service.interface';

import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import { IReceivingRepository } from '../interfaces/repositories/receiving.repository.interface';
import { ICacheService } from '../interfaces/services/cache.service.interface';
import { logger } from '../shared/logger';

import { DEFAULT_CALENDAR_WEEKS_BACK } from '../utils/date.util';

export class ReceivingService implements IReceivingService {
  constructor(
    private readonly receivingRepository: IReceivingRepository,
    private readonly orderRepository: IOrderRepository,
    private readonly cacheService?: ICacheService,
  ) {}

  async getExpectedDeliveries(
    weeksBack: number = DEFAULT_CALENDAR_WEEKS_BACK,
    referenceDate: Date = new Date(),
  ): Promise<ExpectedDelivery[]> {
    return this.receivingRepository.getExpectedDeliveries(weeksBack, referenceDate);
  }

  async validateDelivery(orderId: string, input: ValidateDeliveryInput): Promise<void> {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw new NotFoundError('Distributor order not found');
    }

    if (order.type !== 'distributor') {
      throw new BadRequestError('Only distributor orders can be received through this workflow');
    }

    if (order.status === 'cancelled' || order.status === 'archived') {
      throw new BadRequestError(`Cannot receive order with status '${order.status}'`);
    }

    if (order.validatedAt) {
      throw new BadRequestError('This order has already been received and validated');
    }

    const orderItems = order.items || [];
    if (orderItems.length === 0) {
      throw new BadRequestError('This order contains no items to receive');
    }

    const orderProductIds = new Set(orderItems.map((i) => i.productId));

    // Normalize input items to ensure valid productId is used (matching by productId or itemId)
    const normalizedInputItems = input.items.map((item) => {
      const matched = orderItems.find(
        (oi) => oi.productId === item.productId || (oi.itemId && oi.itemId === item.productId),
      );
      if (!matched) {
        throw new BadRequestError(`Product ${item.productId} is not part of this order`);
      }
      return {
        ...item,
        productId: matched.productId,
      };
    });

    // Group input entries by productId so both single-entry and split-entry (accepted + rejected) payloads work
    const entriesByProductId = new Map<string, typeof normalizedInputItems>();
    for (const entry of normalizedInputItems) {
      if (!entriesByProductId.has(entry.productId)) {
        entriesByProductId.set(entry.productId, []);
      }
      entriesByProductId.get(entry.productId)!.push(entry);
    }

    for (const pid of orderProductIds) {
      if (!entriesByProductId.has(pid)) {
        throw new BadRequestError(`Missing validation for product ${pid}`);
      }
    }

    let priceDeduction = 0;
    const itemsToPersist: {
      productId: string;
      status: 'accepted' | 'rejected';
      quantity?: number;
      reasons?: string[];
      evidenceUrls?: string[];
      expirationDate?: string;
    }[] = [];
    const rejectedItemsToInsert: {
      orderId: string;
      productId: string;
      quantity: number;
      reasons: string[];
      evidenceUrls?: string[];
    }[] = [];

    for (const matchedOrderItem of orderItems) {
      const productEntries = entriesByProductId.get(matchedOrderItem.productId) || [];
      const orderedQty = matchedOrderItem.quantity;

      let acceptedQty = 0;
      let rejectedQty = 0;
      let reasons: string[] | undefined;
      let evidenceUrls: string[] | undefined;
      let expirationDate: string | undefined;

      if (productEntries.length === 1) {
        const entry = productEntries[0];
        reasons = entry.reasons;
        evidenceUrls = entry.evidenceUrls;
        expirationDate = entry.expirationDate;

        if (entry.acceptedQuantity !== undefined && entry.rejectedQuantity !== undefined) {
          if (entry.acceptedQuantity + entry.rejectedQuantity !== orderedQty) {
            throw new BadRequestError(
              `Accepted quantity (${entry.acceptedQuantity}) + rejected quantity (${entry.rejectedQuantity}) must equal ordered quantity (${orderedQty}) for product ${entry.productId}`,
            );
          }
          acceptedQty = entry.acceptedQuantity;
          rejectedQty = entry.rejectedQuantity;
        } else if (entry.rejectedQuantity !== undefined) {
          if (entry.rejectedQuantity > orderedQty) {
            throw new BadRequestError(
              `Rejected quantity (${entry.rejectedQuantity}) cannot exceed ordered quantity (${orderedQty}) for product ${entry.productId}`,
            );
          }
          rejectedQty = entry.rejectedQuantity;
          acceptedQty = orderedQty - rejectedQty;
        } else if (entry.acceptedQuantity !== undefined) {
          if (entry.acceptedQuantity > orderedQty) {
            throw new BadRequestError(
              `Accepted quantity (${entry.acceptedQuantity}) cannot exceed ordered quantity (${orderedQty}) for product ${entry.productId}`,
            );
          }
          acceptedQty = entry.acceptedQuantity;
          rejectedQty = orderedQty - acceptedQty;
        } else if (entry.quantity !== undefined && entry.quantity < orderedQty) {
          if (entry.status === 'rejected') {
            rejectedQty = entry.quantity;
            acceptedQty = orderedQty - rejectedQty;
          } else {
            acceptedQty = entry.quantity;
            rejectedQty = orderedQty - acceptedQty;
          }
        } else {
          if (entry.status === 'rejected') {
            rejectedQty = orderedQty;
            acceptedQty = 0;
          } else {
            acceptedQty = orderedQty;
            rejectedQty = 0;
          }
        }
      } else {
        // Multiple entries for the same productId (e.g. one 'accepted' entry and one 'rejected' entry)
        const hasSplitQuantities = productEntries.every(
          (e) =>
            e.quantity !== undefined ||
            e.acceptedQuantity !== undefined ||
            e.rejectedQuantity !== undefined,
        );
        if (!hasSplitQuantities) {
          throw new BadRequestError('Duplicate product entries found in validation input');
        }

        for (const entry of productEntries) {
          if (entry.expirationDate) expirationDate = entry.expirationDate;
          if (entry.reasons && entry.reasons.length > 0) reasons = entry.reasons;
          if (entry.evidenceUrls && entry.evidenceUrls.length > 0)
            evidenceUrls = entry.evidenceUrls;

          if (entry.status === 'accepted') {
            acceptedQty += entry.acceptedQuantity ?? entry.quantity ?? 0;
          } else {
            rejectedQty += entry.rejectedQuantity ?? entry.quantity ?? 0;
          }
        }

        if (acceptedQty + rejectedQty !== orderedQty) {
          throw new BadRequestError(
            `Total accepted (${acceptedQty}) and rejected (${rejectedQty}) quantities must equal ordered quantity (${orderedQty}) for product ${matchedOrderItem.productId}`,
          );
        }
      }

      if (rejectedQty > 0) {
        if (!reasons || reasons.length === 0 || !evidenceUrls || evidenceUrls.length === 0) {
          throw new BadRequestError(
            'At least one reason and one evidence photo are required when rejecting items',
          );
        }

        priceDeduction += Math.round(matchedOrderItem.price * rejectedQty);
        rejectedItemsToInsert.push({
          orderId,
          productId: matchedOrderItem.productId,
          quantity: rejectedQty,
          reasons,
          evidenceUrls,
        });
      }

      const finalStatus: 'accepted' | 'rejected' = acceptedQty > 0 ? 'accepted' : 'rejected';
      const finalItemQuantity = acceptedQty > 0 ? acceptedQty : orderedQty;

      itemsToPersist.push({
        productId: matchedOrderItem.productId,
        status: finalStatus,
        quantity: finalItemQuantity,
        reasons: rejectedQty > 0 ? reasons : undefined,
        evidenceUrls: rejectedQty > 0 ? evidenceUrls : undefined,
        expirationDate,
      });
    }

    const newTotalPrice =
      priceDeduction > 0 ? Math.max(0, order.totalPrice - priceDeduction) : undefined;

    await this.receivingRepository.markOrderReceived(orderId, itemsToPersist, {
      newTotalPrice,
      rejectedItemsToInsert,
    });

    if (this.cacheService) {
      try {
        await this.cacheService.del(`order:${orderId}`);
      } catch (err) {
        logger.warn(`Redis delete failed for order ${orderId}: ${(err as Error).message}`);
      }
    }
  }
}
