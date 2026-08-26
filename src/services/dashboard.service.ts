/* eslint-disable @typescript-eslint/no-explicit-any */
import { DashboardRepository, DashboardStats } from '../repositories/dashboard.repository';

export class DashboardService {
  constructor(private readonly dashboardRepository: DashboardRepository) {}

  async getStats(): Promise<DashboardStats> {
    return this.dashboardRepository.getStats();
  }

  async getChartData(interval: 'daily' | 'monthly'): Promise<any[]> {
    return this.dashboardRepository.getChartData(interval);
  }
}
