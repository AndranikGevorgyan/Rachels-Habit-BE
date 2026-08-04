import { getMessaging } from 'firebase-admin/messaging';
import { logger } from '../shared/logger';
import { firebaseApp } from '../config/firebase';

export class PushService {
  static async sendOrderStatusUpdate(pushToken: string | null, orderId: string, status: string): Promise<void> {
    if (!pushToken) {
      logger.info(`No push token provided for order ${orderId}, skipping push notification`);
      return;
    }

    if (!firebaseApp) {
      logger.warn('Firebase Admin not initialized, skipping push notification');
      return;
    }

    const message = {
      token: pushToken,
      notification: {
        title: 'Order Status Update',
        body: `Your order is now: ${status}!`,
      },
      data: { orderId, status },
    };

    try {
      const response = await getMessaging().send(message);
      logger.info(`Sent push notification for order ${orderId} to ${pushToken}. Response: ${response}`);
    } catch (error: any) {
      logger.error(`Error sending push notification: ${error.message}`);
    }
  }
}
