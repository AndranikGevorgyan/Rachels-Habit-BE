import { getMessaging } from 'firebase-admin/messaging';
import { logger } from '../shared/logger';
import { firebaseApp } from '../config/firebase';

export class PushService {
  private static async sendNotification(
    pushToken: string | null,
    title: string,
    body: string,
    data?: { [key: string]: string },
    context?: string,
  ): Promise<void> {
    if (!pushToken) {
      logger.info(`No push token provided for ${context || 'notification'}, skipping.`);
      return;
    }

    if (!firebaseApp) {
      logger.warn('Firebase Admin not initialized, skipping push notification');
      return;
    }

    const message = {
      token: pushToken,
      notification: { title, body },
      data: data || {},
    };

    try {
      const response = await getMessaging().send(message);
      logger.info(
        `Sent push notification for ${context || 'notification'} to ${pushToken}. Response: ${response}`,
      );
    } catch (error: any) {
      logger.error(
        `Error sending push notification for ${context || 'notification'}: ${error.message}`,
      );
    }
  }

  static async sendOrderStatusUpdate(
    pushToken: string | null,
    orderId: string,
    status: string,
  ): Promise<void> {
    await this.sendNotification(
      pushToken,
      'Order Status Update',
      `Your order is now: ${status}!`,
      { orderId, status },
      `order ${orderId}`,
    );
  }

  static async sendCustomizationReminder(pushToken: string | null): Promise<void> {
    await this.sendNotification(
      pushToken,
      'Customization Reminder',
      'Friendly nudge to build your dream fridge before the weekly cutoff time!',
      undefined,
      'customization reminder',
    );
  }

  static async sendCoolerPickupReminder(pushToken: string | null): Promise<void> {
    await this.sendNotification(
      pushToken,
      'Cooler Pick Up',
      'Please remember to put your cooler out of the house for pick up.',
      undefined,
      'cooler pickup reminder',
    );
  }

  static async sendPromotionsAndFreshFinds(
    pushToken: string | null,
    title?: string,
    body?: string,
    data?: { [key: string]: string },
  ): Promise<void> {
    await this.sendNotification(
      pushToken,
      title || 'New Fresh Finds & Promotions!',
      body || 'Check out our newly added fresh products.',
      data,
      'promotions and fresh finds',
    );
  }

  static async sendToMultipleUsers(
    pushTokens: string[],
    title: string,
    body: string,
    data?: { [key: string]: string },
  ): Promise<void> {
    if (!pushTokens || pushTokens.length === 0) {
      logger.info('No push tokens provided for multiple user notification, skipping.');
      return;
    }

    if (!firebaseApp) {
      logger.warn('Firebase Admin not initialized, skipping push notification');
      return;
    }

    const message = {
      notification: { title, body },
      data: data || {},
      tokens: pushTokens,
    };

    try {
      const response = await getMessaging().sendEachForMulticast(message);
      logger.info(
        `Sent push notifications to ${pushTokens.length} users. Success: ${response.successCount}, Failed: ${response.failureCount}`,
      );
    } catch (error: any) {
      logger.error(`Error sending multiple push notifications: ${error.message}`);
    }
  }
}
