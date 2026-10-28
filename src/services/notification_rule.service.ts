import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { getStorage } from 'firebase-admin/storage';
import { firebaseApp } from '../config/firebase';
import { logger } from '../shared/logger';
import { INotificationRuleRepository } from '../interfaces/repositories/notification_rule.repository.interface';
import {
  CreateNotificationRuleInput,
  UpdateNotificationRuleInput,
} from '../dtos/notification_rule.dto';
import { NotificationRule } from '../entities/notification_rule.entity';
import { NotFoundError, BadRequestError } from '../shared/errors/app-error';
import {
  NOTIFICATION_ICONS,
  NOTIFICATION_TRIGGERS,
  NotificationIconItem,
  NotificationTriggerItem,
  findTriggerByNameOrKey,
  findTriggerByActionAndMethod,
} from '../constants/notification.constants';

export class NotificationRuleService {
  constructor(private readonly notificationRuleRepository: INotificationRuleRepository) {}

  async createRule(input: CreateNotificationRuleInput): Promise<NotificationRule> {
    let action = input.action || undefined;
    let httpMethod = input.httpMethod ? input.httpMethod.toUpperCase() : undefined;
    let trigger = input.trigger || undefined;
    let targetStatus = input.targetStatus || undefined;
    let category = input.category || undefined;

    if (trigger) {
      const matched = findTriggerByNameOrKey(trigger);
      if (matched) {
        action = action || matched.action;
        httpMethod = httpMethod || matched.httpMethod.toUpperCase();
        trigger = matched.name;
        targetStatus = targetStatus || matched.targetStatus;
        category = category || matched.category;
      }
    } else if (action && httpMethod) {
      const matched = findTriggerByActionAndMethod(action, httpMethod, targetStatus);
      if (matched) {
        trigger = matched.name;
        targetStatus = targetStatus || matched.targetStatus;
        category = category || matched.category;
      }
    }

    if (!action) {
      throw new BadRequestError('Unable to determine endpoint action for notification rule');
    }

    return this.notificationRuleRepository.create({
      title: input.title,
      subtext: input.subtext,
      trigger: trigger || null,
      action,
      httpMethod: (httpMethod || 'POST').toUpperCase(),
      timing: input.timing || 'after',
      scheduleDelay: input.scheduleDelay,
      scheduleUnit: input.scheduleUnit,
      iconUrl: input.iconUrl || null,
      targetStatus: targetStatus || null,
      category: category || 'orderUpdates',
      notificationCode: input.notificationCode || undefined,
    });
  }

  async getAllRules(): Promise<NotificationRule[]> {
    return this.notificationRuleRepository.findAll();
  }

  async getRuleById(id: string): Promise<NotificationRule> {
    const rule = await this.notificationRuleRepository.findById(id);
    if (!rule) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }
    return rule;
  }

  async updateRule(id: string, input: UpdateNotificationRuleInput): Promise<NotificationRule> {
    const existing = await this.getRuleById(id);
    let action = input.action !== undefined ? input.action || undefined : existing.action;
    let httpMethod =
      input.httpMethod !== undefined
        ? input.httpMethod?.toUpperCase()
        : existing.httpMethod.toUpperCase();
    let trigger =
      input.trigger !== undefined ? input.trigger || undefined : existing.trigger || undefined;
    let targetStatus =
      input.targetStatus !== undefined
        ? input.targetStatus || undefined
        : existing.targetStatus || undefined;
    let category =
      input.category !== undefined ? input.category || undefined : existing.category || undefined;

    if (input.trigger) {
      const matched = findTriggerByNameOrKey(input.trigger);
      if (matched) {
        action = input.action || matched.action;
        httpMethod = input.httpMethod ? input.httpMethod.toUpperCase() : matched.httpMethod;
        trigger = matched.name;
        if (input.targetStatus === undefined && matched.targetStatus) {
          targetStatus = matched.targetStatus;
        }
        if (input.category === undefined && matched.category) {
          category = matched.category;
        }
      }
    }

    const updateData: Partial<NotificationRule> = {
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.subtext !== undefined ? { subtext: input.subtext } : {}),
      ...(trigger !== undefined ? { trigger } : {}),
      ...(action !== undefined ? { action } : {}),
      ...(httpMethod !== undefined ? { httpMethod } : {}),
      ...(input.timing !== undefined ? { timing: input.timing } : {}),
      ...(input.scheduleDelay !== undefined ? { scheduleDelay: input.scheduleDelay } : {}),
      ...(input.scheduleUnit !== undefined ? { scheduleUnit: input.scheduleUnit } : {}),
      ...(input.iconUrl !== undefined ? { iconUrl: input.iconUrl } : {}),
      ...(targetStatus !== undefined ? { targetStatus } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(input.notificationCode !== undefined ? { notificationCode: input.notificationCode } : {}),
    };

    const updated = await this.notificationRuleRepository.update(id, updateData);
    if (!updated) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }
    return updated;
  }

  async deleteRule(id: string): Promise<void> {
    const deleted = await this.notificationRuleRepository.delete(id);
    if (!deleted) {
      throw new NotFoundError(`NotificationRule with ID ${id} not found`);
    }
  }

  getTriggers(): NotificationTriggerItem[] {
    return NOTIFICATION_TRIGGERS;
  }

  async getIcons(): Promise<NotificationIconItem[]> {
    if (!firebaseApp) {
      return NOTIFICATION_ICONS;
    }

    try {
      const bucket = getStorage().bucket();
      if (!bucket.name) {
        return NOTIFICATION_ICONS;
      }

      const cleanBucketName = bucket.name.replace(/^gs:\/\//, '');
      const [files] = await bucket.getFiles({ prefix: 'notification-icons/' });

      const validExtensions = new Set(['.png', '.jpg', '.jpeg', '.svg', '.webp', '.gif', '.ico']);
      const predefinedMap = new Map(
        NOTIFICATION_ICONS.map((icon) => [icon.id.toLowerCase(), icon]),
      );

      const knownIconLabels: Record<string, { name: string; description: string }> = {
        calendar: {
          name: 'Calendar / Schedule',
          description: 'Calendar icon for delivery schedule and cutoff reminders',
        },
        cooler: {
          name: 'Cooler / Delivery',
          description: 'Cooler icon for packing, readiness, and delivery notices',
        },
        delivered: {
          name: 'Delivered',
          description: 'Delivered icon for completed drop-offs and order fulfillment',
        },
        new_items: {
          name: 'New Items',
          description: 'Icon for new items, seasonal arrivals, and catalog updates',
        },
        order_confirmed: {
          name: 'Order Confirmed',
          description: 'Checkmark icon for confirmed customer orders',
        },
        preparing: {
          name: 'Preparing / Packing',
          description: 'Box packing icon for order preparation updates',
        },
        source: {
          name: 'Farm / Producer',
          description: 'Farm / source icon for producer and fresh harvest updates',
        },
        truck: {
          name: 'Out for Delivery / Truck',
          description: 'Delivery truck icon for on-route orders',
        },
        error: {
          name: 'Alert / Warning',
          description: 'Alert icon for urgent warnings, cutoffs, and issues',
        },
        money: {
          name: 'Payment / Invoice',
          description: 'Payment icon for invoice, discount, and billing updates',
        },
      };

      const icons: NotificationIconItem[] = [];

      for (const file of files) {
        const relativePath = file.name.replace(/^notification-icons\//, '');
        if (!relativePath || relativePath.endsWith('/')) {
          continue;
        }

        const ext = path.extname(relativePath).toLowerCase();
        if (!validExtensions.has(ext)) {
          continue;
        }

        const rawId = path.basename(relativePath, ext);
        const cleanId = rawId
          .replace(/^(icon|info)_/i, '')
          .replace(/\s+/g, '_')
          .toLowerCase();

        let token = file.metadata?.metadata?.firebaseStorageDownloadTokens;
        if (!token) {
          token = uuidv4();
          await file
            .setMetadata({
              metadata: {
                firebaseStorageDownloadTokens: token,
              },
            })
            .catch(() => null);
        }

        const encodedName = encodeURIComponent(file.name);
        const url = token
          ? `https://firebasestorage.googleapis.com/v0/b/${cleanBucketName}/o/${encodedName}?alt=media&token=${token}`
          : `https://storage.googleapis.com/${cleanBucketName}/${file.name}`;

        const predefined =
          knownIconLabels[cleanId] ||
          knownIconLabels[rawId.toLowerCase()] ||
          predefinedMap.get(cleanId) ||
          predefinedMap.get(rawId.toLowerCase());

        const name =
          predefined?.name ||
          cleanId.replace(/[-_]+/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
        const description = predefined?.description || `${name} notification icon`;

        icons.push({
          id: cleanId,
          name,
          url,
          description,
        });
      }

      return icons.length > 0 ? icons : NOTIFICATION_ICONS;
    } catch (error) {
      logger.warn(
        `Failed to fetch notification icons from Firebase Storage: ${(error as Error).message}`,
      );
      return NOTIFICATION_ICONS;
    }
  }
}
