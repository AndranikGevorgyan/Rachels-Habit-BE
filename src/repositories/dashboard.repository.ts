/* eslint-disable @typescript-eslint/no-explicit-any */
import { db } from '../db/connection';
import { orders, users, orderItems } from '../entities';
import { sql, eq } from 'drizzle-orm';
import { OrderRepository } from './order.repository';

export interface DashboardStats {
  totalRevenue: number;
  totalExpenses: number;
  totalOrders: number;
  totalCustomers: number;
  inProgressOrders: number;
  completedOrders: number;
  canceledOrders: number;
  pendingOrders: number;
  lastOrder: unknown;
}

export class DashboardRepository {
  async getStats(): Promise<DashboardStats> {
    const revResult = (await db.execute(
      sql`SELECT COALESCE(SUM(total_price), 0)::int as total FROM ${orders} WHERE status != 'cancelled' AND type = 'standard'`,
    )) as any;
    const revenue = revResult.rows ? revResult.rows[0] : revResult[0];

    const expResult = (await db.execute(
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
    )) as any;
    const expenses = expResult.rows ? expResult.rows[0] : expResult[0];

    const countsResult = (await db.execute(
      sql`
      SELECT 
        COUNT(*)::int as total,
        COUNT(*) FILTER (WHERE status IN ('processing', 'dispatched'))::int as in_progress,
        COUNT(*) FILTER (WHERE status = 'delivered')::int as completed,
        COUNT(*) FILTER (WHERE status = 'cancelled')::int as canceled,
        COUNT(*) FILTER (WHERE status = 'pending')::int as pending
      FROM ${orders}
      WHERE type = 'standard'
      `,
    )) as any;
    const orderCounts = countsResult.rows ? countsResult.rows[0] : countsResult[0];

    const custResult = (await db.execute(
      sql`SELECT COUNT(*)::int as total FROM ${users} WHERE role = 'customer'`,
    )) as any;
    const customerCount = custResult.rows ? custResult.rows[0] : custResult[0];

    const [lastOrderRow] = await db
      .select({ id: orders.id })
      .from(orders)
      .where(eq(orders.type, 'standard'))
      .orderBy(sql`${orders.createdAt} DESC`)
      .limit(1);

    let lastOrder = null;
    if (lastOrderRow) {
      const orderRepo = new OrderRepository();
      lastOrder = await orderRepo.findById(lastOrderRow.id);
    }

    return {
      totalRevenue: Number(revenue?.total || 0),
      totalExpenses: Number(expenses?.total || 0),
      totalOrders: Number(orderCounts?.total || 0),
      totalCustomers: Number(customerCount?.total || 0),
      inProgressOrders: Number(orderCounts?.in_progress || 0),
      completedOrders: Number(orderCounts?.completed || 0),
      canceledOrders: Number(orderCounts?.canceled || 0),
      pendingOrders: Number(orderCounts?.pending || 0),
      lastOrder,
    };
  }

  async getChartData(interval: 'daily' | 'monthly'): Promise<any[]> {
    const truncUnit = interval === 'daily' ? 'day' : 'month';
    const result = (await db.execute(
      sql`
      SELECT 
        date_trunc(${truncUnit}, o.created_at) as date,
        COALESCE(SUM(o.total_price), 0)::int as revenue,
        COUNT(o.id)::int as total_orders
      FROM ${orders} o
      WHERE o.status != 'cancelled' AND o.type = 'standard'
      GROUP BY date
      ORDER BY date ASC
      `,
    )) as any;
    return result.rows ? result.rows : (result as any[]);
  }
}
