import { relations } from 'drizzle-orm';
import { roles } from './role.entity';
import { users } from './user.entity';
import { products, categories, productCategories } from './product.entity';
import { orders, orderItems, orderUsers } from './order.entity';

export const rolesRelations = relations(roles, ({ many }) => ({
  users: many(users),
  orderUsers: many(orderUsers),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  role: one(roles, { fields: [users.roleId], references: [roles.id] }),
  orderUsers: many(orderUsers),
}));

export const productsRelations = relations(products, ({ many }) => ({
  orderItems: many(orderItems),
  productCategories: many(productCategories),
}));

export const categoriesRelations = relations(categories, ({ many }) => ({
  productCategories: many(productCategories),
}));

export const productCategoriesRelations = relations(productCategories, ({ one }) => ({
  product: one(products, { fields: [productCategories.productId], references: [products.id] }),
  category: one(categories, {
    fields: [productCategories.categoryId],
    references: [categories.id],
  }),
}));

export const ordersRelations = relations(orders, ({ many }) => ({
  items: many(orderItems),
  users: many(orderUsers),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  product: one(products, { fields: [orderItems.productId], references: [products.id] }),
}));

export const orderUsersRelations = relations(orderUsers, ({ one }) => ({
  order: one(orders, { fields: [orderUsers.orderId], references: [orders.id] }),
  user: one(users, { fields: [orderUsers.userId], references: [users.id] }),
  role: one(roles, { fields: [orderUsers.roleId], references: [roles.id] }),
}));
