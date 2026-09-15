import { IDashboardRepository } from '../interfaces/repositories/dashboard.repository.interface';
import { IOrderRepository } from '../interfaces/repositories/order.repository.interface';
import { DashboardStats } from '../interfaces/repositories/dashboard.repository.interface';
import { OrderWithDetails } from '../entities';

export class DashboardService {
  constructor(
    private readonly dashboardRepository: IDashboardRepository,
    private readonly orderRepository: IOrderRepository,
  ) {}

  async getStats(): Promise<DashboardStats & { lastOrder: OrderWithDetails | null }> {
    const stats = await this.dashboardRepository.getStats();
    let lastOrder = null;

    if (stats.lastOrderId) {
      lastOrder = await this.orderRepository.findById(stats.lastOrderId);
    }

    return {
      ...stats,
      lastOrder,
    };
  }

  async getChartData(interval: 'daily' | 'monthly'): Promise<Record<string, unknown>[]> {
    return this.dashboardRepository.getChartData(interval);
  }
}
