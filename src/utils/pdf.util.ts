import { OrderWithDetails } from '../entities';
import { LOGO_JPEG_BASE64, LOGO_WIDTH, LOGO_HEIGHT } from './logo.constant';

function escapePdfText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function formatCents(cents: number | null | undefined): string {
  const value = typeof cents === 'number' && !isNaN(cents) ? cents : 0;
  return `$${(value / 100).toFixed(2)}`;
}

function formatDate(date: Date | string | null | undefined): string {
  if (!date) return 'N/A';
  const d = new Date(date);
  if (isNaN(d.getTime())) return 'N/A';
  return d.toISOString().split('T')[0];
}

/**
 * Generates a standalone PDF document with the Rachel's Habit logo directly
 * from an OrderWithDetails object without relying on QuickBooks or external services.
 */
export function generateOrderPdf(order: OrderWithDetails): Buffer {
  const isDistributorOrder = order.type === 'distributor';
  const docTitle = isDistributorOrder ? 'PURCHASE ORDER' : 'ORDER INVOICE';

  const customerUser =
    order.users?.find((u) => u.role === 'customer') ||
    order.users?.find((u) => u.role === 'distributor') ||
    order.users?.[0];

  const lines: { text: string; font: 'F1' | 'F2'; size: number; yOffset: number }[] = [];

  const addLine = (
    text: string,
    options: { bold?: boolean; size?: number; spacing?: number } = {},
  ) => {
    lines.push({
      text: escapePdfText(text),
      font: options.bold ? 'F2' : 'F1',
      size: options.size ?? 10,
      yOffset: options.spacing ?? 14,
    });
  };

  addLine(docTitle, { bold: true, size: 15, spacing: 20 });
  addLine('--------------------------------------------------------------------------------', {
    size: 10,
    spacing: 14,
  });

  addLine(`Order Code:      ${order.orderCode || order.id}`, { bold: true, size: 11, spacing: 15 });
  addLine(`Order ID:        ${order.id}`, { size: 9, spacing: 13 });
  addLine(`Order Type:      ${order.type.toUpperCase()}`, { size: 10, spacing: 14 });
  addLine(`Status:          ${order.status.toUpperCase()}`, { size: 10, spacing: 14 });
  addLine(`Payment Status:  ${(order.paymentStatus || 'unpaid').toUpperCase()}`, {
    size: 10,
    spacing: 14,
  });
  addLine(`Delivery Date:   ${formatDate(order.deliveryDate)}`, { size: 10, spacing: 14 });
  if (order.deliveryCode) {
    addLine(`Delivery Code:   ${order.deliveryCode}`, { size: 10, spacing: 14 });
  }
  addLine(`Created At:      ${formatDate(order.createdAt)}`, { size: 10, spacing: 18 });

  if (isDistributorOrder) {
    const distName = order.distributor?.name || customerUser?.name || 'Distributor';
    const distCode = order.distributor?.distributorCode
      ? ` (${order.distributor.distributorCode})`
      : '';
    addLine(`Distributor:     ${distName}${distCode}`, { bold: true, size: 11, spacing: 15 });
    if (customerUser?.email) {
      addLine(`Email:           ${customerUser.email}`, { size: 10, spacing: 14 });
    }
    if (customerUser?.phoneNumber) {
      addLine(`Phone:           ${customerUser.phoneNumber}`, { size: 10, spacing: 14 });
    }
  } else if (customerUser) {
    addLine(`Customer:        ${customerUser.name}`, { bold: true, size: 11, spacing: 15 });
    if (customerUser.email) {
      addLine(`Email:           ${customerUser.email}`, { size: 10, spacing: 14 });
    }
    if (customerUser.phoneNumber) {
      addLine(`Phone:           ${customerUser.phoneNumber}`, { size: 10, spacing: 14 });
    }
    const addressParts = [
      customerUser.address,
      customerUser.aptUnit,
      customerUser.city,
      customerUser.state,
      customerUser.zipCode,
    ].filter(Boolean);
    if (addressParts.length > 0) {
      addLine(`Address:         ${addressParts.join(', ')}`, { size: 10, spacing: 14 });
    }
  }

  addLine('--------------------------------------------------------------------------------', {
    size: 10,
    spacing: 16,
  });
  addLine('ORDER ITEMS', { bold: true, size: 12, spacing: 16 });

  const items = order.items || [];
  if (items.length === 0) {
    addLine('No items in this order.', { size: 10, spacing: 14 });
  } else {
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx];
      const itemName = (item.name || item.merchandisingName || 'Item').slice(0, 40);
      const unitStr = item.unit ? ` ${item.unit}` : '';
      const unitPriceStr = formatCents(item.price);
      const lineSubtotalStr = formatCents(Math.round((item.price || 0) * item.quantity));
      const statusBadge = item.status ? ` [${item.status.toUpperCase()}]` : '';

      addLine(
        `${idx + 1}. ${itemName}${statusBadge}  |  Qty: ${item.quantity}${unitStr} x ${unitPriceStr} = ${lineSubtotalStr}`,
        { size: 10, spacing: 14 },
      );
    }
  }

  addLine('--------------------------------------------------------------------------------', {
    size: 10,
    spacing: 16,
  });
  if (order.tax && order.tax > 0) {
    addLine(`Tax (1% VA):     ${formatCents(order.tax)}`, { size: 10, spacing: 14 });
  }
  if (order.deliveryFee && order.deliveryFee > 0) {
    addLine(`Delivery Fee:    ${formatCents(order.deliveryFee)}`, { size: 10, spacing: 14 });
  }
  const grandTotal = order.totalPrice + (order.tax || 0) + (order.deliveryFee || 0);
  addLine(`TOTAL AMOUNT:    ${formatCents(grandTotal)}`, {
    bold: true,
    size: 13,
    spacing: 18,
  });

  // Draw the Rachel's Habit logo at top-left (x=50, y=685, width=130, height=74)
  const streamCommands: string[] = ['q', '130 0 0 74 50 685 cm', '/Im1 Do', 'Q', 'BT'];

  let y = 675;
  for (const line of lines) {
    y -= line.yOffset;
    if (y < 40) break; // Prevent overflow past bottom margin on single page
    streamCommands.push(`/${line.font} ${line.size} Tf`);
    streamCommands.push(`1 0 0 1 50 ${y} Tm`);
    streamCommands.push(`(${line.text}) Tj`);
  }
  streamCommands.push('ET');

  const contentStream = streamCommands.join('\n');
  const contentByteLength = Buffer.byteLength(contentStream, 'utf-8');

  const logoHexStream = `${Buffer.from(LOGO_JPEG_BASE64, 'base64').toString('hex')}>`;
  const logoHexByteLength = Buffer.byteLength(logoHexStream, 'utf-8');

  const objects: string[] = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R /F2 5 0 R >> /XObject << /Im1 7 0 R >> >> /MediaBox [0 0 612 792] /Contents 6 0 R >>\nendobj',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj',
    `6 0 obj\n<< /Length ${contentByteLength} >>\nstream\n${contentStream}\nendstream\nendobj`,
    `7 0 obj\n<< /Type /XObject /Subtype /Image /Width ${LOGO_WIDTH} /Height ${LOGO_HEIGHT} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${logoHexByteLength} >>\nstream\n${logoHexStream}\nendstream\nendobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf-8'));
    pdf += `${obj}\n`;
  }

  const xrefStart = Buffer.byteLength(pdf, 'utf-8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  return Buffer.from(pdf, 'utf-8');
}
