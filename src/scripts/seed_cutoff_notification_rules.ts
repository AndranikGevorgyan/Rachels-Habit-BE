import { db } from '../db/connection';
import { notificationRules } from '../entities/notification_rule.entity';
import { eq, or } from 'drizzle-orm';
import { logger } from '../shared/logger';

export async function seedCutoffNotificationRules() {
  const defaultRules = [
    {
      notificationCode: 'NOTIF-DEADLINE-6H',
      title: 'Hurry Up! Deadline Is Coming',
      subtext:
        'This week’s order deadline is coming soon! Review your order and make any changes to your items before the deadline.',
      trigger: 'Hurry Up! Deadline Is Coming',
      action: '/api/v1/orders/cutoff',
      httpMethod: 'POST',
      timing: 'before' as const,
      scheduleDelay: 6,
      scheduleUnit: 'hours',
      iconUrl:
        'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/alert.png',
      category: 'deliveryReminders',
    },
    {
      notificationCode: 'NOTIF-BELOW-100',
      title: 'Your Order Is Below $100',
      subtext:
        'Your order is below the $100 minimum. Add more items to reach $100 and prevent your order from being canceled.',
      trigger: 'Your Order Is Below $100',
      action: '/api/v1/orders/cutoff-below-minimum',
      httpMethod: 'POST',
      timing: 'before' as const,
      scheduleDelay: 6,
      scheduleUnit: 'hours',
      iconUrl:
        'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/alert.png',
      category: 'deliveryReminders',
    },
    {
      notificationCode: 'NOTIF-CANCELLED-100',
      title: 'This Week’s Order Has Been Canceled',
      subtext:
        'Your order was canceled because the total was below $100. Make sure your next order reaches the $100 minimum to avoid cancellation.',
      trigger: 'This Week’s Order Has Been Canceled',
      action: '/api/v1/orders/cutoff-cancelled',
      httpMethod: 'POST',
      timing: 'after' as const,
      scheduleDelay: 0,
      scheduleUnit: 'minutes',
      iconUrl:
        'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/alert.png',
      category: 'orderUpdates',
    },
  ];

  for (const rule of defaultRules) {
    const [existing] = await db
      .select()
      .from(notificationRules)
      .where(
        or(
          eq(notificationRules.notificationCode, rule.notificationCode),
          eq(notificationRules.trigger, rule.trigger),
          eq(notificationRules.action, rule.action),
        ),
      )
      .limit(1);

    if (existing) {
      await db
        .update(notificationRules)
        .set({
          title: rule.title,
          subtext: rule.subtext,
          trigger: rule.trigger,
          action: rule.action,
          httpMethod: rule.httpMethod,
          timing: rule.timing,
          scheduleDelay: rule.scheduleDelay,
          scheduleUnit: rule.scheduleUnit,
          iconUrl: rule.iconUrl,
          category: rule.category,
          updatedAt: new Date(),
        })
        .where(eq(notificationRules.id, existing.id));
      logger.info(`Updated default notification rule: "${rule.title}"`);
    } else {
      await db.insert(notificationRules).values(rule);
      logger.info(`Created default notification rule: "${rule.title}"`);
    }
  }
}

if (require.main === module) {
  seedCutoffNotificationRules()
    .then(() => {
      logger.info('Cutoff notification rules seeded successfully.');
      process.exit(0);
    })
    .catch((err) => {
      logger.error('Failed to seed cutoff notification rules:', err);
      process.exit(1);
    });
}
