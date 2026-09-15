export interface DashboardStats {
  totalRevenue: number;
  totalExpenses: number;
  totalOrders: number;
  totalCustomers: number;
  inProgressOrders: number;
  completedOrders: number;
  canceledOrders: number;
  pendingOrders: number;
  lastOrderId: string | null;
}

export interface IDashboardRepository {
  getStats(): Promise<DashboardStats>;
  getChartData(
    interval: 'daily' | 'monthly',
  ): Promise<{ date: Date | string; revenue: number; total_orders: number }[]>;
}
