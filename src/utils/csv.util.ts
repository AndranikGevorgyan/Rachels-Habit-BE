import { OrderWithDetails } from '../entities/order.entity';
import { UserWithRole } from '../entities/user.entity';
import { Item } from '../entities/item.entity';
import { Distributor } from '../entities/distributor.entity';
import { Source } from '../entities/source.entity';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const generateCsv = <T>(data: T[]): string => {
  if (!data || data.length === 0) return '';

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const flattenObject = (obj: any, prefix = ''): Record<string, any> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return Object.keys(obj || {}).reduce((acc: Record<string, any>, k: string) => {
      const pre = prefix.length ? prefix + '.' : '';
      if (
        typeof obj[k] === 'object' &&
        obj[k] !== null &&
        !Array.isArray(obj[k]) &&
        !(obj[k] instanceof Date)
      ) {
        Object.assign(acc, flattenObject(obj[k], pre + k));
      } else {
        acc[pre + k] = obj[k];
      }
      return acc;
    }, {});
  };

  const flattenedData = data.map((item) => flattenObject(item));
  const headers = Array.from(new Set(flattenedData.flatMap((item) => Object.keys(item))));

  const csvRows = [];
  csvRows.push(headers.join(','));

  for (const row of flattenedData) {
    const values = headers.map((header) => {
      const rawVal = row[header];
      let val: string;
      if (rawVal === null || rawVal === undefined) {
        val = '';
      } else if (rawVal instanceof Date) {
        val = rawVal.toISOString();
      } else if (typeof rawVal === 'object') {
        val = JSON.stringify(rawVal);
      } else {
        val = String(rawVal);
      }
      if (/^[=+\-@\t\r]/.test(val) && typeof rawVal === 'string') {
        val = `'${val}`;
      }
      val = val.replace(/"/g, '""');
      if (val.search(/("|,|\n)/g) >= 0) {
        val = `"${val}"`;
      }
      return val;
    });
    csvRows.push(values.join(','));
  }

  return csvRows.join('\n');
};

/**
 * Format OrderWithDetails into a clean, human-readable CSV row matching the admin view.
 * Excludes internal database IDs, user push tokens, and raw nested objects.
 */
export function mapOrderToCsvRow(order: OrderWithDetails): Record<string, string | number> {
  const customerUser =
    order.users?.find((u) => u.role === 'customer') ||
    order.users?.find((u) => u.role === 'distributor') ||
    order.users?.[0];

  const customerName = order.customer?.name || customerUser?.name || order.distributor?.name || '';

  const customerEmail = order.customer?.email || customerUser?.email || '';

  const customerCode = order.customer?.customerCode || customerUser?.userCode || '';

  const customerPhone =
    (order.customer as { phoneNumber?: string } | null)?.phoneNumber ||
    (customerUser as { phoneNumber?: string } | null)?.phoneNumber ||
    '';

  const customerAddress = order.customer?.address || customerUser?.address || '';

  const customerApt = order.customer?.aptUnit || customerUser?.aptUnit || '';

  const customerCity = order.customer?.city || customerUser?.city || '';

  const customerState = order.customer?.state || customerUser?.state || '';

  const customerZip = order.customer?.zipCode || customerUser?.zipCode || '';

  const itemsSummary = (order.items || [])
    .map((i) => `${i.merchandisingName || i.name || 'Item'} (${i.quantity})`)
    .join(', ');

  const totalItemsCount = (order.items || []).reduce((sum, i) => sum + (i.quantity || 0), 0);

  const deliveryDateStr = order.deliveryDate
    ? new Date(order.deliveryDate).toISOString().split('T')[0]
    : '';

  const createdAtStr = order.createdAt ? new Date(order.createdAt).toISOString().split('T')[0] : '';

  const coolerCodes = order.cooler?.coolerCode
    ? order.cooler.coolerCode
    : (order.coolers || [])
        .map((c) => c.coolerCode)
        .filter(Boolean)
        .join(', ');

  return {
    'Order Code': order.orderCode || (order.orderNumber ? `#${order.orderNumber}` : ''),
    'Customer Name': customerName,
    'Customer Email': customerEmail,
    'Customer Phone': customerPhone,
    'Customer Code': customerCode,
    Items: itemsSummary,
    'Item Count': totalItemsCount,
    Status: order.status || '',
    'Payment Status': order.paymentStatus || 'pending',
    Subtotal:
      typeof order.totalPrice === 'number' ? `$${(order.totalPrice / 100).toFixed(2)}` : '$0.00',
    Tax: typeof order.tax === 'number' ? `$${(order.tax / 100).toFixed(2)}` : '$0.00',
    'Delivery Fee':
      typeof order.deliveryFee === 'number' ? `$${(order.deliveryFee / 100).toFixed(2)}` : '$0.00',
    'Total Amount':
      typeof order.totalPrice === 'number'
        ? `$${((order.totalPrice + (order.tax || 0) + (order.deliveryFee || 0)) / 100).toFixed(2)}`
        : '$0.00',
    'Delivery Date': deliveryDateStr,
    'Delivery Code': order.deliveryCode || '',
    'Order Type': order.type === 'distributor' ? 'Distributor' : 'Standard',
    Address: customerAddress,
    'Apt/Unit': customerApt,
    City: customerCity,
    State: customerState,
    'Zip Code': customerZip,
    Packer: order.packer?.name || '',
    Cooler: coolerCodes,
    'Customer Notes': order.customerNotes || '',
    'Packing Notes': order.packingNotes || '',
    Distributor: order.distributor?.name || '',
    'Created At': createdAtStr,
  };
}

/**
 * Format UserWithRole into a clean CSV row matching the admin view.
 * Excludes internal IDs, passwords, and user push tokens.
 */
export function mapUserToCsvRow(
  user: UserWithRole | Omit<UserWithRole, 'password'>,
): Record<string, string | number> {
  const createdAtStr = user.createdAt ? new Date(user.createdAt).toISOString().split('T')[0] : '';

  const lastOrderDateStr = user.lastOrderDate
    ? new Date(user.lastOrderDate).toISOString().split('T')[0]
    : '';

  return {
    'User Code': user.userCode || user.customerCode || '',
    Name: user.name || '',
    Email: user.email || '',
    Role: user.role || '',
    Status: user.status || 'regular',
    'Phone Number': user.phoneNumber || '',
    Address: user.address || '',
    'Apt/Unit': user.aptUnit || '',
    City: user.city || '',
    State: user.state || '',
    'Zip Code': user.zipCode || '',
    Subscribed: user.isSubscribed ? 'Yes' : 'No',
    Blocked: user.isBlocked ? 'Yes' : 'No',
    'Orders Count': user.orderCount ?? 0,
    'Total Spent':
      typeof user.totalAmount === 'number' ? `$${(user.totalAmount / 100).toFixed(2)}` : '$0.00',
    'Last Order Date': lastOrderDateStr,
    'Created At': createdAtStr,
  };
}

/**
 * Format Item into a clean CSV row matching the catalog view.
 */
export function mapItemToCsvRow(
  item: Item & {
    category?: { name?: string | null } | null;
    subcategory?: { name?: string | null } | null;
    distributor?: { name?: string | null; distributorCode?: string | null } | null;
    source?: { name?: string | null; sourceCode?: string | null } | null;
  },
): Record<string, string | number> {
  const createdAtStr = item.createdAt ? new Date(item.createdAt).toISOString().split('T')[0] : '';

  return {
    'Item Code': item.itemCode || '',
    Name: item.name || '',
    'Merchandising Name': item.merchandisingName || '',
    Category: item.category?.name || '',
    Subcategory: item.subcategory?.name || '',
    Distributor: item.distributor?.name || '',
    'Distributor Code': item.distributor?.distributorCode || '',
    Source: item.source?.name || '',
    'Source Code': item.source?.sourceCode || '',
    'Buying Unit': item.buyingUnit || '',
    'Single Item Unit': item.singleItemUnit || '',
    'Buying Price':
      typeof item.buyingPrice === 'number' ? `$${(item.buyingPrice / 100).toFixed(2)}` : '',
    Contents: item.contents ?? '',
    'Cost Per Unit':
      typeof item.costPerUnit === 'number' ? `$${(item.costPerUnit / 100).toFixed(2)}` : '',
    Weight: item.merchandiseWeight || '',
    'Created At': createdAtStr,
  };
}

/**
 * Format Distributor into a clean CSV row matching the distributors view.
 */
export function mapDistributorToCsvRow(distributor: Distributor): Record<string, string | number> {
  const createdAtStr = distributor.createdAt
    ? new Date(distributor.createdAt).toISOString().split('T')[0]
    : '';

  return {
    'Distributor Code': distributor.distributorCode || '',
    Name: distributor.name || '',
    'Contact Email': distributor.contactEmail || '',
    Status: distributor.status || 'active',
    'Payment Terms': distributor.paymentTerms || '',
    Address: distributor.address || '',
    City: distributor.city || '',
    State: distributor.state || '',
    'Zip Code': distributor.zipCode || '',
    'Created At': createdAtStr,
  };
}

/**
 * Format Source into a clean CSV row matching the sources view.
 */
export function mapSourceToCsvRow(source: Source): Record<string, string | number> {
  const createdAtStr = source.createdAt
    ? new Date(source.createdAt).toISOString().split('T')[0]
    : '';

  return {
    'Source Code': source.sourceCode || '',
    Name: source.name || '',
    Address: source.address || '',
    City: source.city || '',
    State: source.state || '',
    'Zip Code': source.zipCode || '',
    Description: source.description || '',
    'Created At': createdAtStr,
  };
}
