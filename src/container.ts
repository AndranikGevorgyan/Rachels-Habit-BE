import { AuthRepository } from './repositories/auth.repository';
import { CategoryRepository } from './repositories/category.repository';
import { SubcategoryRepository } from './repositories/subcategory.repository';
import { CoolerRepository } from './repositories/cooler.repository';
import { DashboardRepository } from './repositories/dashboard.repository';
import { OrderRepository } from './repositories/order.repository';
import { ProductRepository } from './repositories/product.repository';
import { RoleRepository } from './repositories/role.repository';
import { UserRepository } from './repositories/user.repository';
import { SettingRepository } from './repositories/setting.repository';
import { ScheduledNotificationRepository } from './repositories/scheduled_notification.repository';
import { ItemRepository } from './repositories/item.repository';
import { DistributorRepository } from './repositories/distributor.repository';
import { SourceRepository } from './repositories/source.repository';
import { InventoryRepository } from './repositories/inventory.repository';
import { NotificationRuleRepository } from './repositories/notification_rule.repository';
import { ReceivingRepository } from './repositories/receiving.repository';

import { AuthService } from './services/auth.service';
import { CategoryService } from './services/category.service';
import { SubcategoryService } from './services/subcategory.service';
import { DashboardService } from './services/dashboard.service';
import { CoolerService } from './services/cooler.service';
import { EmailService } from './services/email.service';
import { NotificationService } from './services/notification.service';
import { OrderService } from './services/order.service';
import { OrderFulfillmentService } from './services/order_fulfillment.service';
import { ProductService } from './services/product.service';
import { PushService } from './services/push.service';
import { QuickbooksService } from './services/quickbooks.service';
import { RoleService } from './services/role.service';
import { ScheduledNotificationService } from './services/scheduled_notification.service';
import { StripeService } from './services/stripe.service';
import { UploadService } from './services/upload.service';
import { UserService } from './services/user.service';
import { ItemService } from './services/item.service';
import { DistributorService } from './services/distributor.service';
import { SourceService } from './services/source.service';
import { InventoryService } from './services/inventory.service';
import { NotificationRuleService } from './services/notification_rule.service';
import { ReceivingService } from './services/receiving.service';

// --- Repositories ---
export const authRepository = new AuthRepository();
export const categoryRepository = new CategoryRepository();
export const subcategoryRepository = new SubcategoryRepository();
export const coolerRepository = new CoolerRepository();
export const orderRepository = new OrderRepository();
export const dashboardRepository = new DashboardRepository();
export const productRepository = new ProductRepository();
export const itemRepository = new ItemRepository();
export const distributorRepository = new DistributorRepository();
export const sourceRepository = new SourceRepository();
export const inventoryRepository = new InventoryRepository();
export const roleRepository = new RoleRepository();
export const userRepository = new UserRepository();
export const settingRepository = new SettingRepository();
export const scheduledNotificationRepository = new ScheduledNotificationRepository();
export const notificationRuleRepository = new NotificationRuleRepository();
export const receivingRepository = new ReceivingRepository();

// --- Services ---
export const emailService = new EmailService();
export const quickbooksService = new QuickbooksService(settingRepository, distributorRepository);
export const notificationService = new NotificationService(quickbooksService, orderRepository);
export const authService = new AuthService(authRepository, roleRepository, emailService);
export const categoryService = new CategoryService(categoryRepository);
export const subcategoryService = new SubcategoryService(subcategoryRepository);
export const dashboardService = new DashboardService(dashboardRepository, orderRepository);
export const coolerService = new CoolerService(coolerRepository);
export const pushService = new PushService();
export const stripeService = new StripeService(orderRepository);
export const orderService = new OrderService(
  orderRepository,
  userRepository,
  distributorRepository,
  stripeService,
  notificationService,
  roleRepository,
);
export const orderFulfillmentService = new OrderFulfillmentService(orderRepository);
export const itemService = new ItemService(itemRepository);
export const distributorService = new DistributorService(distributorRepository);
export const sourceService = new SourceService(sourceRepository);
export const inventoryService = new InventoryService(inventoryRepository, productRepository);
export const productService = new ProductService(productRepository);
export const roleService = new RoleService(roleRepository);
export const scheduledNotificationService = new ScheduledNotificationService(
  pushService,
  scheduledNotificationRepository,
  userRepository,
);
export const notificationRuleService = new NotificationRuleService(notificationRuleRepository);
export const uploadService = new UploadService();
export const userService = new UserService(userRepository, roleRepository);
export const receivingService = new ReceivingService(receivingRepository, orderRepository);
