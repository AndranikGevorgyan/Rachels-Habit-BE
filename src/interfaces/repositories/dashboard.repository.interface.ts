/* eslint-disable @typescript-eslint/no-explicit-any */
export interface DashboardStats {
  totalRevenue: number;
  totalExpenses: number;
  totalOrders: number;
  totalCustomers: number;
  inProgressOrders: number;
  completedOrders: number;
  canceledOrders: number;
  pendingOrders: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  lastOrder: unknown;
}

export interface IDashboardRepository {
  getStats(): Promise<DashboardStats>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getChartData(interval: 'daily' | 'monthly'): Promise<Record<string, unknown>[]>;
}
