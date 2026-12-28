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
import { UserNotificationRepository } from './repositories/user_notification.repository';
import { SubscriptionRepository } from './repositories/subscription.repository';
import { ZipCodeRepository } from './repositories/zip_code.repository';
import { CartRepository } from './repositories/cart.repository';

import { IAuthRepository } from './interfaces/repositories/auth.repository.interface';
import { ICategoryRepository } from './interfaces/repositories/category.repository.interface';
import { ISubcategoryRepository } from './interfaces/repositories/subcategory.repository.interface';
import { ICoolerRepository } from './interfaces/repositories/cooler.repository.interface';
import { IDashboardRepository } from './interfaces/repositories/dashboard.repository.interface';
import { IOrderRepository } from './interfaces/repositories/order.repository.interface';
import { IProductRepository } from './interfaces/repositories/product.repository.interface';
import { IRoleRepository } from './interfaces/repositories/role.repository.interface';
import { IUserRepository } from './interfaces/repositories/user.repository.interface';
import { ISettingRepository } from './interfaces/repositories/setting.repository.interface';
import { IScheduledNotificationRepository } from './interfaces/repositories/scheduled_notification.repository.interface';
import { IItemRepository } from './interfaces/repositories/item.repository.interface';
import { IDistributorRepository } from './interfaces/repositories/distributor.repository.interface';
import { ISourceRepository } from './interfaces/repositories/source.repository.interface';
import { IInventoryRepository } from './interfaces/repositories/inventory.repository.interface';
import { INotificationRuleRepository } from './interfaces/repositories/notification_rule.repository.interface';
import { IReceivingRepository } from './interfaces/repositories/receiving.repository.interface';
import { IUserNotificationRepository } from './interfaces/repositories/user_notification.repository.interface';
import { ISubscriptionRepository } from './interfaces/repositories/subscription.repository.interface';
import { IZipCodeRepository } from './interfaces/repositories/zip_code.repository.interface';
import { ICacheService } from './interfaces/services/cache.service.interface';

import { AuthService } from './services/auth.service';
import { CacheService } from './services/cache.service';
import { TokenService } from './services/token.service';
import { PasswordService } from './services/password.service';
import { CategoryService } from './services/category.service';
import { SubcategoryService } from './services/subcategory.service';
import { DashboardService } from './services/dashboard.service';
import { CoolerService } from './services/cooler.service';
import { EmailService } from './services/email.service';
import { NotificationService } from './services/notification.service';

import { OrderService } from './services/order.service';
import { OrderCreationService } from './services/order_creation.service';
import { SubscriptionService } from './services/subscription.service';
import { OrderFulfillmentService } from './services/order_fulfillment.service';
import { ProductService } from './services/product.service';
import { PushService } from './services/push.service';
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
import { UserNotificationService } from './services/user_notification.service';
import { ZipCodeService } from './services/zip_code.service';
import { CartService } from './services/cart.service';
import { ProductAvailabilityService } from './services/product_availability.service';
import { OrderSchedulerService } from './services/order_scheduler.service';
import { SubscriptionController } from './controllers/subscription.controller';
import { UserNotificationController } from './controllers/user_notification.controller';
import { CartController } from './controllers/cart.controller';

// --- Repositories ---
export const authRepository: IAuthRepository = new AuthRepository();
export const categoryRepository: ICategoryRepository = new CategoryRepository();
export const subcategoryRepository: ISubcategoryRepository = new SubcategoryRepository();
export const coolerRepository: ICoolerRepository = new CoolerRepository();
export const orderRepository: IOrderRepository = new OrderRepository();
export const dashboardRepository: IDashboardRepository = new DashboardRepository();
export const productRepository: IProductRepository = new ProductRepository();
export const itemRepository: IItemRepository = new ItemRepository();
export const distributorRepository: IDistributorRepository = new DistributorRepository();
export const sourceRepository: ISourceRepository = new SourceRepository();
export const inventoryRepository: IInventoryRepository = new InventoryRepository();
export const roleRepository: IRoleRepository = new RoleRepository();
export const userRepository: IUserRepository = new UserRepository();
export const settingRepository: ISettingRepository = new SettingRepository();
export const scheduledNotificationRepository: IScheduledNotificationRepository =
  new ScheduledNotificationRepository();
export const notificationRuleRepository: INotificationRuleRepository =
  new NotificationRuleRepository();
export const receivingRepository: IReceivingRepository = new ReceivingRepository();
export const userNotificationRepository: IUserNotificationRepository =
  new UserNotificationRepository();
export const subscriptionRepository: ISubscriptionRepository = new SubscriptionRepository();
export const zipCodeRepository: IZipCodeRepository = new ZipCodeRepository();
export const cartRepository = new CartRepository();

// --- Services ---
export const zipCodeService = new ZipCodeService(zipCodeRepository);
export const emailService = new EmailService();
export const notificationService = new NotificationService();
export const cacheService: ICacheService = new CacheService();
export const tokenService = new TokenService(cacheService);
export const passwordService = new PasswordService();
export const authService = new AuthService(
  authRepository,
  roleRepository,
  emailService,
  cacheService,
  tokenService,
  passwordService,
  zipCodeService,
);
export const categoryService = new CategoryService(categoryRepository);
export const subcategoryService = new SubcategoryService(subcategoryRepository);
export const dashboardService = new DashboardService(dashboardRepository, orderRepository);
export const coolerService = new CoolerService(coolerRepository);
export const pushService = new PushService();
export const stripeService = new StripeService(orderRepository, userRepository);
export const scheduledNotificationService = new ScheduledNotificationService(
  pushService,
  scheduledNotificationRepository,
  userRepository,
  userNotificationRepository,
  notificationRuleRepository,
);
export const productAvailabilityService = new ProductAvailabilityService(
  cartRepository,
  settingRepository,
  scheduledNotificationService,
  stripeService,
  cacheService,
);
export const cartService = new CartService(cartRepository, productAvailabilityService);
export const orderCreationService = new OrderCreationService(
  orderRepository,
  userRepository,
  distributorRepository,
  roleRepository,
  stripeService,
  notificationService,
  subscriptionRepository,
  settingRepository,
  zipCodeService,
  cartService,
  productAvailabilityService,
);
export const subscriptionService = new SubscriptionService(
  subscriptionRepository,
  productRepository,
  orderCreationService,
  orderRepository,
);
export const orderSchedulerService = new OrderSchedulerService(
  orderRepository,
  roleRepository,
  cacheService,
  subscriptionRepository,
  scheduledNotificationService,
  stripeService,
);
export const orderService = new OrderService(
  orderRepository,
  distributorRepository,
  notificationService,
  roleRepository,
  cacheService,
  subscriptionRepository,
  scheduledNotificationService,
  settingRepository,
  coolerRepository,
  stripeService,
  orderSchedulerService,
);
export const orderFulfillmentService = new OrderFulfillmentService(
  orderRepository,
  inventoryRepository,
  coolerRepository,
  cacheService,
  productAvailabilityService,
);
export const itemService = new ItemService(itemRepository, productAvailabilityService);
export const distributorService = new DistributorService(distributorRepository);
export const sourceService = new SourceService(sourceRepository);
export const inventoryService = new InventoryService(
  inventoryRepository,
  productAvailabilityService,
);
export const productService = new ProductService(productRepository, productAvailabilityService);
export const cartController = new CartController(
  cartService,
  productAvailabilityService,
  orderCreationService,
);
export const roleService = new RoleService(roleRepository, userRepository);
export const notificationRuleService = new NotificationRuleService(
  notificationRuleRepository,
  scheduledNotificationRepository,
);
export const uploadService = new UploadService();
export const userService = new UserService(
  userRepository,
  roleRepository,
  orderRepository,
  subscriptionRepository,
  passwordService,
  zipCodeService,
);
export const receivingService = new ReceivingService(
  receivingRepository,
  orderRepository,
  cacheService,
);
export const userNotificationService = new UserNotificationService(userNotificationRepository);
export const userNotificationController = new UserNotificationController(userNotificationService);
export const subscriptionController = new SubscriptionController(subscriptionService);

import { PaymentMethodService } from './services/payment_method.service';
import { PaymentMethodController } from './controllers/payment_method.controller';
export const paymentMethodService = new PaymentMethodService(
  stripeService,
  userService,
  subscriptionRepository,
);
export const paymentMethodController = new PaymentMethodController(paymentMethodService);
