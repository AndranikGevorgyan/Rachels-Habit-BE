import { relations } from 'drizzle-orm';
import { roles } from './role.entity';
import { users } from './user.entity';
import { products } from './product.entity';
import { categories, productCategories } from './category.entity';
import { subcategories } from './subcategory.entity';
import { items } from './item.entity';
import { inventory } from './inventory.entity';
import { distributors } from './distributor.entity';
import { sources } from './source.entity';
import { coolers } from './cooler.entity';
import { orders, orderItems, orderUsers } from './order.entity';
import { rejectedItems } from './rejected_item.entity';
import { userNotifications } from './user_notification.entity';
import { subscriptions, subscriptionItems } from './subscription.entity';
import { carts, cartItems } from './cart.entity';

export const rolesRelations = relations(roles, ({ many }) => ({
  users: many(users),
  orderUsers: many(orderUsers),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  role: one(roles, { fields: [users.roleId], references: [roles.id] }),
  orderUsers: many(orderUsers),
  distributor: one(distributors, { fields: [users.distributorId], references: [distributors.id] }),
  userNotifications: many(userNotifications),
  subscriptions: many(subscriptions),
}));

export const distributorsRelations = relations(distributors, ({ many }) => ({
  users: many(users),
  sources: many(sources),
  items: many(items),
}));

export const sourcesRelations = relations(sources, ({ one, many }) => ({
  distributor: one(distributors, {
    fields: [sources.distributorId],
    references: [distributors.id],
  }),
  items: many(items),
}));

export const itemsRelations = relations(items, ({ one, many }) => ({
  distributor: one(distributors, { fields: [items.distributorId], references: [distributors.id] }),
  source: one(sources, { fields: [items.sourceId], references: [sources.id] }),
  category: one(categories, { fields: [items.categoryId], references: [categories.id] }),
  subcategory: one(subcategories, {
    fields: [items.subcategoryId],
    references: [subcategories.id],
  }),
  products: many(products),
  inventory: many(inventory),
}));

export const inventoryRelations = relations(inventory, ({ one }) => ({
  item: one(items, { fields: [inventory.itemId], references: [items.id] }),
  distributorOrder: one(orders, {
    fields: [inventory.distributorOrderId],
    references: [orders.id],
  }),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  item: one(items, { fields: [products.itemId], references: [items.id] }),
  orderItems: many(orderItems),
  productCategories: many(productCategories),
  rejectedItems: many(rejectedItems),
}));

export const categoriesRelations = relations(categories, ({ many }) => ({
  productCategories: many(productCategories),
  items: many(items),
}));

export const productCategoriesRelations = relations(productCategories, ({ one }) => ({
  product: one(products, { fields: [productCategories.productId], references: [products.id] }),
  category: one(categories, {
    fields: [productCategories.categoryId],
    references: [categories.id],
  }),
}));

export const coolersRelations = relations(coolers, ({ one, many }) => ({
  customer: one(users, { fields: [coolers.customerId], references: [users.id] }),
  orders: many(orders),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  items: many(orderItems),
  users: many(orderUsers),
  rejectedItems: many(rejectedItems),
  packer: one(users, { fields: [orders.packerId], references: [users.id] }),
  cooler: one(coolers, { fields: [orders.coolerId], references: [coolers.id] }),
  distributor: one(distributors, { fields: [orders.distributorId], references: [distributors.id] }),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  product: one(products, { fields: [orderItems.productId], references: [products.id] }),
  cooler: one(coolers, { fields: [orderItems.coolerId], references: [coolers.id] }),
  inventoryRecord: one(inventory, {
    fields: [orderItems.inventoryRecordId],
    references: [inventory.id],
  }),
}));

export const orderUsersRelations = relations(orderUsers, ({ one }) => ({
  order: one(orders, { fields: [orderUsers.orderId], references: [orders.id] }),
  user: one(users, { fields: [orderUsers.userId], references: [users.id] }),
  role: one(roles, { fields: [orderUsers.roleId], references: [roles.id] }),
}));

export const rejectedItemsRelations = relations(rejectedItems, ({ one }) => ({
  order: one(orders, { fields: [rejectedItems.orderId], references: [orders.id] }),
  product: one(products, { fields: [rejectedItems.productId], references: [products.id] }),
}));

export const userNotificationsRelations = relations(userNotifications, ({ one }) => ({
  user: one(users, { fields: [userNotifications.userId], references: [users.id] }),
}));

export const subscriptionsRelations = relations(subscriptions, ({ one, many }) => ({
  user: one(users, { fields: [subscriptions.userId], references: [users.id] }),
  distributor: one(distributors, {
    fields: [subscriptions.distributorId],
    references: [distributors.id],
  }),
  items: many(subscriptionItems),
}));

export const subscriptionItemsRelations = relations(subscriptionItems, ({ one }) => ({
  subscription: one(subscriptions, {
    fields: [subscriptionItems.subscriptionId],
    references: [subscriptions.id],
  }),
  product: one(products, { fields: [subscriptionItems.productId], references: [products.id] }),
}));

export const cartsRelations = relations(carts, ({ one, many }) => ({
  user: one(users, { fields: [carts.userId], references: [users.id] }),
  items: many(cartItems),
}));

export const cartItemsRelations = relations(cartItems, ({ one }) => ({
  cart: one(carts, { fields: [cartItems.cartId], references: [carts.id] }),
  product: one(products, { fields: [cartItems.productId], references: [products.id] }),
}));
