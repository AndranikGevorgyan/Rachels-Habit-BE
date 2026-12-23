export const SYSTEM_ROLES = [
  'admin',
  'customer',
  'distributor',
  'warehouse',
  'driver',
  'packer',
] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

export const ORDER_STATUSES = [
  'requested',
  'packing',
  'cooler_ready',
  'loaded',
  'on_route',
  'delivered',
  'cooler_pickup',
  'return',
  'cancelled',
  'archived',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PRODUCT_CATEGORIES = ['Protein', 'Vegetables', 'Fruits', 'Grain', 'Pantry'] as const;

export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export const BUSINESS_RULES = {
  MIN_STANDARD_ORDER_SUBTOTAL_CENTS: 10000, // $100.00
  FREE_DELIVERY_THRESHOLD_CENTS: 0, // Delivery is always free
  STANDARD_DELIVERY_FEE_CENTS: 0, // $0.00 (always free)
  OTP_TTL_SECONDS: 3600, // 1 hour
} as const;

export const STANDARD_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  requested: ['packing', 'cancelled'],
  packing: ['cooler_ready', 'cancelled'],
  cooler_ready: ['loaded', 'cancelled'],
  loaded: ['on_route', 'cancelled'],
  on_route: ['delivered'],
  delivered: ['cooler_pickup', 'archived'],
  cooler_pickup: ['return', 'archived'],
  return: ['archived'],
  cancelled: ['archived'],
  archived: [],
};

export const DISTRIBUTOR_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  requested: ['on_route', 'cancelled'],
  packing: [],
  cooler_ready: [],
  loaded: [],
  on_route: ['delivered'],
  delivered: ['archived'],
  cooler_pickup: [],
  return: [],
  cancelled: ['archived'],
  archived: [],
};

export const VALID_PERMISSIONS = [
  'manage:users',
  'read:users',
  'manage:orders',
  'read:orders',
  'create:orders',
  'update:orders',
  'update:customer_orders',
  'update:distributor_orders',
  'update:order_status',
  'manage:products',
  'read:products',
  'manage:inventory',
  'read:inventory',
  'manage:roles',
  'read:roles',
  'manage:coolers',
  'read:coolers',
  'manage:sources',
  'manage:categories',
  'read:categories',
  'manage:distributors',
  'read:distributors',
  'manage:receiving',
  'read:receiving',
  'manage:notifications',
  'read:notifications',
  'manage:uploads',
  'manage:subscriptions',
  'read:subscriptions',
  'manage:payments',
  'read:payments',
  'manage:zip_codes',
  'read:zip_codes',
  'view:dashboard',
] as const;

export type Permission = (typeof VALID_PERMISSIONS)[number];
