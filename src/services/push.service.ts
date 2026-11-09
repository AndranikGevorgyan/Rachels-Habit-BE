import { getMessaging, Message, MulticastMessage } from 'firebase-admin/messaging';
import { logger } from '../shared/logger';
import { firebaseApp } from '../config/firebase';
import { db } from '../db/connection';
import { users } from '../entities';
import { eq, inArray } from 'drizzle-orm';

export class PushService {
  async sendNotification(
    pushToken: string | null,
    title: string,
    body: string,
    data?: { [key: string]: string },
    context?: string,
    badgeCount?: number,
    imageUrl?: string,
  ): Promise<void> {
    if (!pushToken) {
      logger.info(`No push token provided for ${context || 'notification'}, skipping.`);
      return;
    }

    if (!firebaseApp) {
      logger.warn('Firebase Admin not initialized, skipping push notification');
      return;
    }

    const payloadData: { [key: string]: string } = {
      title: String(title || ''),
      body: String(body || ''),
    };
    if (data) {
      for (const [k, v] of Object.entries(data)) {
        if (v !== undefined && v !== null) {
          payloadData[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
        }
      }
    }

    const pictureUrl = imageUrl || data?.imageUrl || data?.iconUrl;
    if (pictureUrl) {
      payloadData.iconUrl = pictureUrl;
      payloadData.imageUrl = pictureUrl;
    }
    const resolvedBadge = typeof badgeCount === 'number' ? badgeCount : 1;

    const message: Message = {
      token: pushToken,
      notification: {
        title,
        body,
        ...(pictureUrl ? { imageUrl: pictureUrl } : {}),
      },
      data: payloadData,
      android: {
        priority: 'high',
        notification: {
          sound: 'default',
          channelId: 'default',
          priority: 'high',
          defaultSound: true,
          defaultVibrateTimings: true,
          notificationCount: resolvedBadge,
          ...(pictureUrl ? { imageUrl: pictureUrl } : {}),
        },
      },
      apns: {
        headers: {
          'apns-priority': '10',
          'apns-push-type': 'alert',
        },
        payload: {
          aps: {
            alert: {
              title,
              body,
            },
            sound: 'default',
            badge: resolvedBadge,
            contentAvailable: true,
            ...(pictureUrl ? { mutableContent: true } : {}),
          },
        },
        ...(pictureUrl ? { fcmOptions: { imageUrl: pictureUrl } } : {}),
      },
    };

    try {
      const response = await getMessaging().send(message);
      logger.info(
        `Sent push notification for ${context || 'notification'} to ${pushToken}. Response: ${response}`,
      );
    } catch (error: unknown) {
      const errMsg = (error as Error).message || '';
      logger.error(`Error sending push notification for ${context || 'notification'}: ${errMsg}`);
      if (
        errMsg.includes('NotRegistered') ||
        errMsg.includes('registration-token-not-registered') ||
        errMsg.includes('invalid-registration-token')
      ) {
        logger.warn(`Push token ${pushToken} is invalid or expired. Clearing from user record.`);
        try {
          await db.update(users).set({ pushToken: null }).where(eq(users.pushToken, pushToken));
        } catch {
          // ignore DB cleanup errors
        }
      }
    }
  }

  async sendPromotionsAndFreshFinds(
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

  async sendToMultipleUsers(
    pushTokens: string[],
    title: string,
    body: string,
    data?: { [key: string]: string },
    badgeCount?: number,
    imageUrl?: string,
  ): Promise<void> {
    if (!pushTokens || pushTokens.length === 0) {
      logger.info('No push tokens provided for multiple user notification, skipping.');
      return;
    }

    if (!firebaseApp) {
      logger.warn('Firebase Admin not initialized, skipping push notification');
      return;
    }

    const payloadData: { [key: string]: string } = {
      title: String(title || ''),
      body: String(body || ''),
    };
    if (data) {
      for (const [k, v] of Object.entries(data)) {
        if (v !== undefined && v !== null) {
          payloadData[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
        }
      }
    }

    const pictureUrl = imageUrl || data?.imageUrl || data?.iconUrl;
    if (pictureUrl) {
      payloadData.iconUrl = pictureUrl;
      payloadData.imageUrl = pictureUrl;
    }
    const resolvedBadge = typeof badgeCount === 'number' ? badgeCount : 1;

    const BATCH_SIZE = 500;
    const invalidTokens: string[] = [];
    let totalSuccess = 0;
    let totalFailure = 0;

    for (let i = 0; i < pushTokens.length; i += BATCH_SIZE) {
      const tokenChunk = pushTokens.slice(i, i + BATCH_SIZE);
      const message: MulticastMessage = {
        tokens: tokenChunk,
        notification: {
          title,
          body,
          ...(pictureUrl ? { imageUrl: pictureUrl } : {}),
        },
        data: payloadData,
        android: {
          priority: 'high',
          notification: {
            sound: 'default',
            channelId: 'default',
            priority: 'high',
            defaultSound: true,
            defaultVibrateTimings: true,
            notificationCount: resolvedBadge,
            ...(pictureUrl ? { imageUrl: pictureUrl } : {}),
          },
        },
        apns: {
          headers: {
            'apns-priority': '10',
            'apns-push-type': 'alert',
          },
          payload: {
            aps: {
              alert: {
                title,
                body,
              },
              sound: 'default',
              badge: resolvedBadge,
              contentAvailable: true,
              ...(pictureUrl ? { mutableContent: true } : {}),
            },
          },
          ...(pictureUrl ? { fcmOptions: { imageUrl: pictureUrl } } : {}),
        },
      };

      try {
        const response = await getMessaging().sendEachForMulticast(message);
        totalSuccess += response.successCount;
        totalFailure += response.failureCount;

        response.responses.forEach((res, idx) => {
          if (!res.success && res.error) {
            const errCode = res.error.code;
            if (
              errCode === 'messaging/registration-token-not-registered' ||
              errCode === 'messaging/invalid-registration-token'
            ) {
              invalidTokens.push(tokenChunk[idx]);
            }
          }
        });
      } catch (error: unknown) {
        logger.error(
          `Error sending multiple push notifications batch: ${(error as Error).message}`,
        );
      }
    }

    logger.info(
      `Sent push notifications to ${pushTokens.length} users. Success: ${totalSuccess}, Failed: ${totalFailure}`,
    );

    if (invalidTokens.length > 0) {
      logger.warn(`Clearing ${invalidTokens.length} expired push tokens from database.`);
      try {
        await db
          .update(users)
          .set({ pushToken: null })
          .where(inArray(users.pushToken, invalidTokens));
      } catch {
        // ignore DB cleanup errors
      }
    }
  }
}
