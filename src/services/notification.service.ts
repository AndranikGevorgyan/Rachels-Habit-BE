import { logger } from '../shared/logger';
import { OrderWithDetails } from '../entities';
import { QuickbooksService } from './quickbooks.service';

export class NotificationService {
  static sendOrderToDistributor(order: OrderWithDetails): string | null {
    const distributor = order.users.find((u) => u.role === 'distributor');
    
    if (order.type !== 'distributor' || !distributor || !order.communicationChannel) {
      return null;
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
      QuickbooksService.createInvoice(order).catch((err) => {
        logger.error(`Failed async quickbooks creation: ${err.message}`);
      });
    }

    return message;
  }
}
