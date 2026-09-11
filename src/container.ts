import { UserRepository as AuthRepository } from './repositories/auth.repository';
import { CategoryRepository } from './repositories/category.repository';
import { CoolerRepository } from './repositories/cooler.repository';
import { DashboardRepository } from './repositories/dashboard.repository';
import { OrderRepository } from './repositories/order.repository';
import { ProductRepository } from './repositories/product.repository';
import { RoleRepository } from './repositories/role.repository';
import { UserRepository } from './repositories/user.repository';

import { AuthService } from './services/auth.service';
import { CategoryService } from './services/category.service';
import { DashboardService } from './services/dashboard.service';
import { CoolerService } from './services/cooler.service';
import { EmailService } from './services/email.service';
import { NotificationService } from './services/notification.service';
import { OrderService } from './services/order.service';
import { ProductService } from './services/product.service';
import { PushService } from './services/push.service';
import { QuickbooksService } from './services/quickbooks.service';
import { RoleService } from './services/role.service';
import { ScheduledNotificationService } from './services/scheduled_notification.service';
import { StripeService } from './services/stripe.service';
import { UploadService } from './services/upload.service';
import { UserService } from './services/user.service';

import { SettingRepository } from './repositories/setting.repository';

import { ScheduledNotificationRepository } from './repositories/scheduled_notification.repository';

// --- Repositories ---
export const authRepository = new AuthRepository();
export const categoryRepository = new CategoryRepository();
export const coolerRepository = new CoolerRepository();
export const dashboardRepository = new DashboardRepository();
export const orderRepository = new OrderRepository();
export const productRepository = new ProductRepository();
export const roleRepository = new RoleRepository();
export const userRepository = new UserRepository();
export const settingRepository = new SettingRepository();
export const scheduledNotificationRepository = new ScheduledNotificationRepository();

// --- Services ---
export const emailService = new EmailService();
// We'll pass the repository instances to the services that need them
export const quickbooksService = new QuickbooksService(settingRepository);
export const notificationService = new NotificationService(quickbooksService, orderRepository);
export const authService = new AuthService(authRepository, roleRepository, emailService);
export const categoryService = new CategoryService(categoryRepository);
export const dashboardService = new DashboardService(dashboardRepository);
export const coolerService = new CoolerService(coolerRepository);
export const pushService = new PushService();
export const stripeService = new StripeService(orderRepository);
export const orderService = new OrderService(
  orderRepository,
  userRepository,
  stripeService,
  notificationService,
);
export const productService = new ProductService(productRepository);
export const roleService = new RoleService(roleRepository);
export const scheduledNotificationService = new ScheduledNotificationService(
  pushService,
  scheduledNotificationRepository,
  userRepository,
);
export const uploadService = new UploadService();
export const userService = new UserService(userRepository, roleRepository);
