import { db } from './src/db/connection';
import { inventory, orders } from './src/entities';
import { inArray } from 'drizzle-orm';

async function main() {
  const targetCodes = ['ORD-6DAA2E01', 'ORD-4F975551', 'ORD-90CA0454', 'ORD-4CB469', 'ORD-83DC57'];
  
  // Find the order IDs
  const targetOrders = await db.query.orders.findMany({
    where: inArray(orders.orderCode, targetCodes)
  });
  
  const orderIds = targetOrders.map(o => o.id);
  console.log('Found orders:', orderIds.length);
  
  if (orderIds.length > 0) {
    // Delete the mistakenly created inventory
    const result = await db.delete(inventory).where(inArray(inventory.distributorOrderId, orderIds));
    console.log('Cleaned up inventory');
  }
  
  process.exit(0);
}

main().catch(console.error);
