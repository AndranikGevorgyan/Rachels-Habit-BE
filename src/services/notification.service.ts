import { logger } from '../shared/logger';
import { OrderWithDetails } from '../entities';
import { QuickbooksService } from './quickbooks.service';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';

export class NotificationService {
  constructor(
    private readonly quickbooksService: QuickbooksService,
    private readonly orderRepository: IOrderRepository,
  ) {}

  /**
   * Intentionally fire-and-forget to sync with Quickbooks asynchronously.
   * Returns immediately so the main thread isn't blocked by external APIs.
   */
  sendOrderToDistributor(order: OrderWithDetails): void {
    const distributor = order.users.find((u) => u.role === 'distributor');

    if (order.type !== 'distributor' || !distributor || !order.communicationChannel) {
      return;
    }

    const distributorName = distributor.name;
    const distributorEmail = distributor.email;

    const itemsStr = order.items
      .map(
        (item) =>
          `- ${item.name} (ID: ${item.productId}): ${item.quantity} x $${(item.price / 100).toFixed(2)}`,
      )
      .join('\n');

    const totalStr = `$${(order.totalPrice / 100).toFixed(2)}`;

    const message = `[MOCK NOTIFICATION]
Sending order to Distributor via QUICKBOOKS
--------------------------------------------------
To: ${distributorName} (${distributorEmail})
Order ID: ${order.id}
Status: ${order.status}
Items:
${itemsStr}
--------------------------------------------------
Total Price: ${totalStr}
--------------------------------------------------`;

    logger.info(message);

    if (order.communicationChannel === 'quickbooks') {
      this.quickbooksService
        .createInvoice(order)
        .then((invoiceId) => {
          if (invoiceId) {
            this.orderRepository.updateQuickbooksInvoiceId(order.id, invoiceId).catch((err) => {
              logger.error(`Failed to update order with invoiceId: ${err.message}`);
            });
          }
        })
        .catch((err) => {
          if (err instanceof Error) {
            logger.error(`Failed async quickbooks creation: ${err.message}`);
          }
        });
    }
  }
}
