import { logger } from '../shared/logger';
import { OrderWithDetails } from '../entities';

export class NotificationService {
  sendOrderToDistributor(order: OrderWithDetails): void {
    if (order.type !== 'distributor') {
      return;
    }

    const distributorUser = order.users?.find((u) => u.role === 'distributor');
    const distributorName =
      order.distributor?.name || distributorUser?.name || 'Assigned Distributor';
    const distributorEmail = distributorUser?.email || 'N/A';

    const itemsStr = (order.items || [])
      .map(
        (item) =>
          `- ${item.name} (ID: ${item.productId}): ${item.quantity} x $${(item.price / 100).toFixed(2)}`,
      )
      .join('\n');

    const totalStr = `$${(order.totalPrice / 100).toFixed(2)}`;

    const message = `[DISTRIBUTOR ORDER NOTIFICATION]
Order dispatched to Distributor
--------------------------------------------------
To: ${distributorName} (${distributorEmail})
Order ID: ${order.id} (${order.orderCode || 'N/A'})
Status: ${order.status}
Items:
${itemsStr}
--------------------------------------------------
Total Price: ${totalStr}
--------------------------------------------------`;

    logger.info(message);
  }
}
