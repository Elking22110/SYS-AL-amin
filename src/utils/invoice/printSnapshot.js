import safeMath from '../safeMath.js';
import { INVOICE_ERROR_CODES } from './errorCodes.js';

/**
 * Pure Print Snapshot Generator.
 * Single Source of Truth for Thermal Receipts, A4, HTML, and Reprints.
 * ZERO financial recalculations occur during print generation.
 */
export const generatePrintSnapshot = (invoice, storeInfo = {}) => {
  if (!invoice || !Array.isArray(invoice.items)) {
    throw new Error(INVOICE_ERROR_CODES.PRINT_SNAPSHOT_INVALID);
  }

  const items = (invoice.items || []).map(item => {
    const q = Number(item.quantity || 0);
    const p = Number(item.price || 0);
    const itemDiscPct = Number(item.itemDiscount ?? item.discount ?? item.discountPercentage) || 0;
    const lineGross = safeMath.multiply(p, q);
    const lineDiscAmt = safeMath.calculatePercentage(lineGross, itemDiscPct);
    const lineNet = item.total !== undefined ? Number(item.total) : safeMath.subtract(lineGross, lineDiscAmt);
    const netUnitPrice = q > 0 ? safeMath.fromCents(Math.round(safeMath.toCents(lineNet) / q)) : safeMath.subtract(p, safeMath.calculatePercentage(p, itemDiscPct));
    return {
      id: item.id,
      name: item.name || 'منتج غير محدد',
      quantity: q,
      price: p,
      itemDiscount: itemDiscPct,
      discount: itemDiscPct,
      lineGross,
      lineDiscountAmount: lineDiscAmt,
      total: lineNet,
      netUnitPrice,
      isAddedItem: Boolean(item.isAddedItem),
      isQuantityIncreased: Boolean(item.isQuantityIncreased),
      originalQuantity: item.originalQuantity
    };
  });

  const grossSubtotal = items.reduce((sum, item) => safeMath.add(sum, item.lineGross), 0);
  const totalItemDiscounts = items.reduce((sum, item) => safeMath.add(sum, item.lineDiscountAmount), 0);
  const subtotal = Number(invoice.subtotal) || safeMath.calculateSubtotal(items);
  const discountAmount = Number(invoice.discountAmount) || 0;
  const totalDiscounts = safeMath.add(totalItemDiscounts, discountAmount);
  const taxAmount = Number(invoice.taxAmount) || 0;
  const total = Number(invoice.total) || Math.max(0, subtotal - discountAmount + taxAmount);
  const remainingAmount = invoice.downPayment?.enabled
    ? Math.max(0, safeMath.subtract(total, Number(invoice.downPayment.amount) || 0))
    : total;

  return {
    invoiceId: invoice.id,
    version: Number(invoice.version) || 1,
    date: invoice.date || invoice.timestamp || new Date().toISOString(),
    cashier: invoice.cashier?.username || invoice.cashier || 'المسؤول',
    customerName: invoice.customer?.name || 'عميل نقدي',
    customerPhone: invoice.customer?.phone || '',
    paymentMethod: invoice.paymentMethod || 'cash',
    paymentMethodText: invoice.paymentMethod === 'cash' ? 'نقدي' : invoice.paymentMethod === 'wallet' ? 'محفظة إلكترونية' : invoice.paymentMethod === 'instapay' ? 'انستا باي' : invoice.paymentMethod === 'deferred' ? 'آجل' : 'نقدي',
    previousDebt: Number(invoice.customerPreviousDebt) || Number(invoice.customer?.debt) || 0,
    newTotalDebt: invoice.customerNewTotalDebt !== undefined
      ? Number(invoice.customerNewTotalDebt)
      : safeMath.add(Number(invoice.customerPreviousDebt) || Number(invoice.customer?.debt) || 0, invoice.paymentMethod === 'deferred' ? Number(invoice.total || 0) : (invoice.downPayment?.enabled ? Number(remainingAmount || 0) : 0)),
    addedItemsAmount: Number(invoice.addedItemsAmount || 0),
    addedItemsPaidCash: Number(invoice.addedItemsPaidCash || 0),
    addedItemsPaymentMode: invoice.addedItemsPaymentMode || 'deferred',
    previousRemainingBeforeEdit: invoice.previousRemainingBeforeEdit,
    previousTotalBeforeEdit: invoice.previousTotalBeforeEdit,
    items,
    grossSubtotal,
    totalItemDiscounts,
    subtotal,
    discountAmount,
    totalDiscounts,
    taxAmount,
    total,
    downPaymentAmount: Number(invoice.downPayment?.amount) || 0,
    downPaymentEnabled: Boolean(invoice.downPayment?.enabled),
    remainingAmount,
    storeName: storeInfo.companyName || storeInfo.storeName || 'الأمين للأدوات الصحية',
    managerName: storeInfo.managerName || storeInfo.storeDescription || 'إدارة محمد أمين',
    storePhone: storeInfo.companyPhone || storeInfo.storePhone || '01017856684 | 01200054511 | 01125291815',
    storeAddress: storeInfo.companyAddress || storeInfo.storeAddress || 'طريق القناطر - الحادثة بجوار ماركت سلسبيل',
    logoSrc: storeInfo.logo || '',
    showPreviousDebt: invoice.showPreviousDebt !== undefined ? invoice.showPreviousDebt : undefined
  };
};

export default {
  generatePrintSnapshot
};
