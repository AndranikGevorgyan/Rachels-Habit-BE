/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from 'express';
import { DashboardService } from '../services/dashboard.service';
import { ChartQueryInput } from '../dtos/dashboard.dto';

export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  getStats = async (_req: Request, res: Response): Promise<void> => {
    const stats = await this.dashboardService.getStats();
    res.status(200).json({
      status: 'success',
      data: stats,
    });
  };

  getChartData = async (
    req: Request<
      Record<string, never>,
      Record<string, never>,
      Record<string, never>,
      ChartQueryInput
    >,
    res: Response,
  ): Promise<void> => {
    const { interval } = req.query;
    const chartData = await this.dashboardService.getChartData(interval);
    res.status(200).json({
      status: 'success',
      data: { chartData },
    });
  };
}
