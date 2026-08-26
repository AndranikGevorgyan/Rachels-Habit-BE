/* eslint-disable @typescript-eslint/no-explicit-any */
import { IDashboardRepository } from '../interfaces/repositories/dashboard.repository.interface';
import { DashboardStats } from '../interfaces/repositories/dashboard.repository.interface';

export class DashboardService {
  constructor(private readonly dashboardRepository: IDashboardRepository) {}

  async getStats(): Promise<DashboardStats> {
    return this.dashboardRepository.getStats();
  }

  async getChartData(interval: 'daily' | 'monthly'): Promise<any[]> {
    return this.dashboardRepository.getChartData(interval);
  }
}
