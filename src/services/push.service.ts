import { Expo, ExpoPushMessage } from 'expo-server-sdk';
import { logger } from '../shared/logger';
import { env } from '../config/env';

export class PushService {
  private static expo = new Expo({ accessToken: env.EXPO_ACCESS_TOKEN });

  static async sendOrderStatusUpdate(pushToken: string | null, orderId: string, status: string): Promise<void> {
    if (!pushToken) {
      logger.info(`No push token provided for order ${orderId}, skipping push notification`);
      return;
    }

    if (!Expo.isExpoPushToken(pushToken)) {
      logger.warn(`Push token ${pushToken} is not a valid Expo push token`);
      return;
    }

    const messages: ExpoPushMessage[] = [
      {
        to: pushToken,
        sound: 'default',
        title: 'Order Status Update',
        body: `Your order is now: ${status}!`,
        data: { orderId, status },
      },
    ];

    try {
      const chunks = this.expo.chunkPushNotifications(messages);
      for (const chunk of chunks) {
        await this.expo.sendPushNotificationsAsync(chunk);
      }
      logger.info(`Sent push notification for order ${orderId} to ${pushToken}`);
    } catch (error: any) {
      logger.error(`Error sending push notification: ${error.message}`);
    }
  }
}
