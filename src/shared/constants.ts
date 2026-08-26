export const SYSTEM_ROLES = ['admin', 'customer', 'distributor', 'warehouse', 'driver'] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];
