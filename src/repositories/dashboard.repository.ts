import { db } from '../db/connection';

interface PgResult {
  rows?: Record<string, string | number>[];
  [key: number]: Record<string, string | number>;
}
import { orders, users, orderItems } from '../entities';
import { sql, eq } from 'drizzle-orm';
import {
  IDashboardRepository,
  DashboardStats,
} from '../interfaces/repositories/dashboard.repository.interface';

export class DashboardRepository implements IDashboardRepository {
  constructor() {}

  async getStats(): Promise<DashboardStats> {
    const [revResult, expResult, countsResult, custResult, lastOrderRows] = await Promise.all([
      db.execute(
        sql`SELECT COALESCE(SUM(total_price), 0)::int as total FROM ${orders} WHERE status != 'cancelled' AND type = 'standard' AND payment_status = 'paid'`,
      ) as unknown as Promise<PgResult>,
      db.execute(
        sql`
        SELECT (
          SELECT COALESCE(SUM(oi.cost * oi.quantity), 0)::int 
          FROM ${orderItems} oi 
          JOIN ${orders} o ON o.id = oi.order_id 
          WHERE o.status != 'cancelled' AND o.type = 'standard'
        ) + (
          SELECT COALESCE(SUM(total_price), 0)::int 
          FROM ${orders} 
          WHERE status != 'cancelled' AND type = 'distributor'
        ) as total
        `,
      ) as unknown as Promise<PgResult>,
      db.execute(
        sql`
        SELECT 
          COUNT(*)::int as total,
          COUNT(*) FILTER (WHERE status IN ('packing', 'on_route'))::int as in_progress,
          COUNT(*) FILTER (WHERE status = 'delivered')::int as completed,
          COUNT(*) FILTER (WHERE status = 'cancelled')::int as canceled,
          COUNT(*) FILTER (WHERE status = 'requested')::int as pending
        FROM ${orders}
        WHERE type = 'standard'
        `,
      ) as unknown as Promise<PgResult>,
      db.execute(
        sql`SELECT COUNT(*)::int as total FROM ${users} u JOIN roles r ON u.role_id = r.id WHERE r.name = 'customer'`,
      ) as unknown as Promise<PgResult>,
      db
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.type, 'standard'))
        .orderBy(sql`${orders.createdAt} DESC`)
        .limit(1),
    ]);

    const revenue = revResult.rows ? revResult.rows[0] : revResult[0];
    const expenses = expResult.rows ? expResult.rows[0] : expResult[0];
    const orderCounts = countsResult.rows ? countsResult.rows[0] : countsResult[0];
    const customerCount = custResult.rows ? custResult.rows[0] : custResult[0];
    const lastOrderRow = lastOrderRows[0];

    const lastOrderId = lastOrderRow ? lastOrderRow.id : null;

    return {
      totalRevenue: Number(revenue?.total || 0),
      totalExpenses: Number(expenses?.total || 0),
      totalOrders: Number(orderCounts?.total || 0),
      totalCustomers: Number(customerCount?.total || 0),
      inProgressOrders: Number(orderCounts?.in_progress || 0),
      completedOrders: Number(orderCounts?.completed || 0),
      canceledOrders: Number(orderCounts?.canceled || 0),
      pendingOrders: Number(orderCounts?.pending || 0),
      lastOrderId,
    };
  }

  async getChartData(
    interval: 'daily' | 'monthly',
  ): Promise<{ date: Date | string; revenue: number; total_orders: number }[]> {
    const truncUnit = interval === 'daily' ? 'day' : 'month';
    const result = (await db.execute(
      sql`
      SELECT 
        date_trunc(${truncUnit}, o.created_at) as date,
        COALESCE(SUM(o.total_price), 0)::int as revenue,
        COUNT(o.id)::int as total_orders
      FROM ${orders} o
      WHERE o.status != 'cancelled' AND o.type = 'standard' AND o.payment_status = 'paid'
      GROUP BY date
      ORDER BY date ASC
      `,
    )) as unknown as PgResult;
    return (result.rows ? result.rows : result) as unknown as {
      date: Date | string;
      revenue: number;
      total_orders: number;
    }[];
  }
}
