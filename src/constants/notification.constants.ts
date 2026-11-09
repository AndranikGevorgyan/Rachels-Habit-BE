export interface NotificationIconItem {
  id: string;
  name: string;
  url: string;
  description: string;
}

export const NOTIFICATION_ICONS: NotificationIconItem[] = [
  {
    id: 'alert',
    name: 'Alert / Warning',
    url: 'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/alert.png',
    description: 'Red alert triangle for urgent warnings and issues',
  },
  {
    id: 'info',
    name: 'Information',
    url: 'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/info.png',
    description: 'Orange info circle for general updates and announcements',
  },
  {
    id: 'tractor',
    name: 'Farm / Producer',
    url: 'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/tractor.png',
    description: 'Orange tractor for fresh harvest, farm, and producer updates',
  },
  {
    id: 'cooler',
    name: 'Cooler / Delivery',
    url: 'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/cooler.png',
    description: 'Blue cooler for packing, readiness, and delivery notices',
  },
  {
    id: 'discount',
    name: 'Discount / Promo',
    url: 'https://storage.googleapis.com/getrealfood-57a1b.firebasestorage.app/notification-icons/discount.png',
    description: 'Green price tag for promotions, discounts, and sales',
  },
];

export interface NotificationTriggerItem {
  key: string;
  name: string;
  category: 'orderUpdates' | 'deliveryReminders' | 'subscriptionAlerts' | 'promotions' | 'system';
  action: string;
  httpMethod: string;
  targetStatus?: string;
  defaultTitle: string;
  defaultBody: string;
  defaultIconId: string;
  allowedTimings: ('before' | 'after')[];
  description: string;
}

export const NOTIFICATION_TRIGGERS: NotificationTriggerItem[] = [
  {
    key: 'order_confirmation',
    name: 'Order Confirmation',
    category: 'orderUpdates',
    action: '/api/v1/orders',
    httpMethod: 'POST',
    defaultTitle: "Your Rachel's Habit Cooler is Scheduled!",
    defaultBody: 'Success! Your order for the week of {{deliveryDate}} is confirmed.',
    defaultIconId: 'cooler',
    allowedTimings: ['after'],
    description: 'Triggered when an order is placed or a weekly subscription box is scheduled',
  },
  {
    key: 'order_on_the_way',
    name: 'Out for Delivery',
    category: 'orderUpdates',
    action: '/api/v1/orders/:id/status',
    httpMethod: 'PATCH',
    targetStatus: 'on_route',
    defaultTitle: 'Truck is out for Delivery',
    defaultBody:
      "Your delivery is on the way! Your customized Rachel's Habit cooler will be delivered to {{user.address}}.",
    defaultIconId: 'cooler',
    allowedTimings: ['after'],
    description: 'Triggered when order status changes to on_route (driver out for delivery)',
  },
  {
    key: 'order_delivered',
    name: 'Cooler Delivered',
    category: 'orderUpdates',
    action: '/api/v1/orders/:id/status',
    httpMethod: 'PATCH',
    targetStatus: 'delivered',
    defaultTitle: 'Your Cooler Has Arrived',
    defaultBody:
      "Freshness delivered! Your Rachel's Habit cooler has been dropped off at {{user.address}}. Please see our guide for food care and healthy cooking.",
    defaultIconId: 'cooler',
    allowedTimings: ['after'],
    description: 'Triggered when order status changes to delivered',
  },
  {
    key: 'cooler_pickup',
    name: 'Cooler Pickup',
    category: 'deliveryReminders',
    action: '/api/v1/orders/:id/status',
    httpMethod: 'PATCH',
    targetStatus: 'cooler_pickup',
    defaultTitle: 'Cooler Pickup Tomorrow',
    defaultBody:
      "We'll be swinging by on {{pickupDate}} between {{timeWindow}} to pick up your cooler. Please leave it on your porch or at your designated spot.",
    defaultIconId: 'cooler',
    allowedTimings: ['before', 'after'],
    description:
      'Triggered before or on cooler pickup day (e.g. reminder before pickup, or follow-up after pickup)',
  },
  {
    key: 'cooler_returned',
    name: 'Cooler Returned',
    category: 'deliveryReminders',
    action: '/api/v1/orders/:id/status',
    httpMethod: 'PATCH',
    targetStatus: 'return',
    defaultTitle: 'Cooler Successfully Picked Up',
    defaultBody:
      "Thanks for returning your Rachel's Habit cooler! Keeping coolers in circulation helps reduce waste and supports local sustainable farming.",
    defaultIconId: 'cooler',
    allowedTimings: ['after'],
    description: 'Triggered when the cooler return is completed and logged by the driver',
  },
  {
    key: 'weekly_reorder',
    name: 'Weekly Re-Order',
    category: 'subscriptionAlerts',
    action: '/api/v1/subscriptions/weekly-cycle',
    httpMethod: 'POST',
    defaultTitle: 'Time to Build Your Next Order',
    defaultBody:
      'New weekly items are in! Would you like to re-order your previous cooler, modify your selections, or customize a new order for the week of {{deliveryDate}}?',
    defaultIconId: 'tractor',
    allowedTimings: ['after'],
    description: 'Triggered when the new weekly harvest cycle opens for customization',
  },
  {
    key: 'weekly_cutoff_deadline',
    name: 'Hurry Up! Deadline Is Coming',
    category: 'deliveryReminders',
    action: '/api/v1/orders/cutoff',
    httpMethod: 'POST',
    defaultTitle: 'Hurry Up! Deadline Is Coming',
    defaultBody:
      'This week’s order deadline is coming soon! Review your order and make any changes to your items before the deadline.',
    defaultIconId: 'alert',
    allowedTimings: ['before', 'after'],
    description: 'Triggered 6 hours before the weekly order cutoff deadline',
  },
  {
    key: 'weekly_order_below_minimum',
    name: 'Your Order Is Below $100',
    category: 'deliveryReminders',
    action: '/api/v1/orders/cutoff-below-minimum',
    httpMethod: 'POST',
    defaultTitle: 'Your Order Is Below $100',
    defaultBody:
      'Your order is below the $100 minimum. Add more items to reach $100 and prevent your order from being canceled.',
    defaultIconId: 'alert',
    allowedTimings: ['before', 'after'],
    description: 'Triggered 6 hours before cutoff when a weekly order total is below $100',
  },
  {
    key: 'weekly_order_cancelled_below_minimum',
    name: 'This Week’s Order Has Been Canceled',
    category: 'orderUpdates',
    action: '/api/v1/orders/cutoff-cancelled',
    httpMethod: 'POST',
    defaultTitle: 'This Week’s Order Has Been Canceled',
    defaultBody:
      'Your order was canceled because the total was below $100. Make sure your next order reaches the $100 minimum to avoid cancellation.',
    defaultIconId: 'alert',
    allowedTimings: ['after'],
    description:
      'Triggered when a weekly order is canceled because it is below the $100 minimum at cutoff',
  },
  {
    key: 'weekly_order_locked',
    name: 'Weekly Order Charged',
    category: 'orderUpdates',
    action: '/api/v1/orders/:id/charge',
    httpMethod: 'POST',
    defaultTitle: 'Your Weekly Order is Locked In',
    defaultBody:
      'Your card was charged ${{orderTotal}} for your delivery on {{deliveryDate}}. Our local farmers and liaisons are preparing your cooler!',
    defaultIconId: 'cooler',
    allowedTimings: ['after'],
    description: 'Triggered once the cutoff passes and the recurring weekly order is billed',
  },
  {
    key: 'weekly_order_skipped',
    name: 'Weekly Delivery Skipped',
    category: 'subscriptionAlerts',
    action: '/api/v1/subscriptions/:id/skip',
    httpMethod: 'POST',
    defaultTitle: 'Delivery Skipped for Week of {{deliveryDate}}',
    defaultBody:
      "You've skipped delivery for the week of {{deliveryDate}}. You won't be charged, and your deliveries will resume the following week.",
    defaultIconId: 'info',
    allowedTimings: ['after'],
    description: 'Triggered when a customer skips their upcoming weekly cooler',
  },
  {
    key: 'weekly_payment_failed',
    name: 'Payment Failed',
    category: 'orderUpdates',
    action: '/api/v1/orders/:id/payment-failed',
    httpMethod: 'POST',
    defaultTitle: 'Payment Issue: Action Required',
    defaultBody:
      "We couldn't process your payment for your weekly cooler. Please update your payment method by {{cutoffTime}} to avoid delivery delays.",
    defaultIconId: 'alert',
    allowedTimings: ['after'],
    description: 'Triggered when an order payment fails',
  },
  {
    key: 'want_it_weekly_opt_in',
    name: 'Want it Weekly Opt-In',
    category: 'subscriptionAlerts',
    action: '/api/v1/subscriptions',
    httpMethod: 'POST',
    defaultTitle: "Don't Miss Your Weekly Harvest!",
    defaultBody:
      'Turn on notifications to get timely reminders before weekly cutoff dates and delivery tracking for your coolers.',
    defaultIconId: 'tractor',
    allowedTimings: ['after'],
    description:
      'Triggered when customer checks "Want it Weekly" on items in Review Order or activates subscription',
  },
  {
    key: 'service_waitlist',
    name: 'Service Waitlist',
    category: 'promotions',
    action: '/api/v1/users/waitlist',
    httpMethod: 'POST',
    defaultTitle: "We're growing! Stay tuned for {{zipCode}}",
    defaultBody:
      "Thanks for your interest! We don't service {{zipCode}} yet, but we'll notify you the moment a Local Liaison is active in your area.",
    defaultIconId: 'info',
    allowedTimings: ['after'],
    description: 'Triggered when a customer signs up for an unserviced zip code waitlist',
  },
  {
    key: 'order_cancelled',
    name: 'Order Cancelled',
    category: 'orderUpdates',
    action: '/api/v1/orders/:id/status',
    httpMethod: 'PATCH',
    targetStatus: 'cancelled',
    defaultTitle: 'Order Cancelled',
    defaultBody: 'Your order #{{orderCode}} has been cancelled.',
    defaultIconId: 'alert',
    allowedTimings: ['after'],
    description: 'Triggered when an order status changes to cancelled',
  },
  {
    key: 'one_time_scheduled_announcement',
    name: 'One-Time Scheduled Announcement (No Trigger)',
    category: 'deliveryReminders',
    action: '/api/v1/scheduled-notifications',
    httpMethod: 'POST',
    defaultTitle: 'Important Announcement',
    defaultBody: 'Here is an update regarding our weekly menu and delivery schedule.',
    defaultIconId: 'calendar',
    allowedTimings: ['after'],
    description: 'One-time notification dispatched to all customers at a scheduled date and time',
  },
];

export function findTriggerByNameOrKey(identifier?: string): NotificationTriggerItem | undefined {
  if (!identifier) return undefined;
  const normalized = identifier.trim().toLowerCase();
  return NOTIFICATION_TRIGGERS.find(
    (t) =>
      t.key.toLowerCase() === normalized ||
      t.name.toLowerCase() === normalized ||
      normalized.includes(t.name.toLowerCase()) ||
      t.name.toLowerCase().includes(normalized),
  );
}

export function findTriggerByActionAndMethod(
  action: string,
  method: string,
  targetStatus?: string,
): NotificationTriggerItem | undefined {
  const normalizedMethod = method.toUpperCase();
  return NOTIFICATION_TRIGGERS.find((t) => {
    const matchesEndpoint = t.action === action && t.httpMethod.toUpperCase() === normalizedMethod;
    if (!matchesEndpoint) return false;
    if (t.targetStatus && targetStatus) {
      return t.targetStatus === targetStatus;
    }
    return true;
  });
}
