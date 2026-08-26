/* eslint-disable @typescript-eslint/no-explicit-any */
import { eq } from 'drizzle-orm';
import { db } from '../db/connection';
import { products, orders, orderItems, users, orderUsers, roles } from '../entities';

export function getBaseSupplierQuery() {
  return db
    .select({
      productId: products.id,
      productName: products.name,
      distributorId: users.id,
      distributorName: users.name,
      distributorEmail: users.email,
      quantity: orderItems.quantity,
      price: orderItems.price,
      cost: orderItems.cost,
      orderId: orders.id,
      deliveredAt: orders.updatedAt,
    })
    .from(orders)
    .innerJoin(orderItems, eq(orders.id, orderItems.orderId))
    .innerJoin(products, eq(orderItems.productId, products.id))
    .innerJoin(orderUsers, eq(orders.id, orderUsers.orderId))
    .innerJoin(users, eq(orderUsers.userId, users.id))
    .innerJoin(roles, eq(orderUsers.roleId, roles.id));
}
