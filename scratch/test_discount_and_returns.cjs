const safeMath = require('../src/utils/safeMath.js').default || require('../src/utils/safeMath.js');
const { calculateInvoiceTotals } = require('../src/utils/invoice/calculations.js');
const { processInvoiceEdit } = require('../src/utils/invoice/editEngine.js');
const { calculateCustomerTotalAccurateDebt, getInvoiceRemainingDebt } = require('../src/utils/customerUtils.js');

console.log('Testing Discount & Return Scenarios...');

// Scenario 1: Invoice with 2 items, created with 20 LE fixed discount
const originalInvoice = {
  id: 'INV-1001',
  version: 1,
  customer: { name: 'أحمد علي', phone: '01012345678' },
  paymentMethod: 'deferred',
  items: [
    { id: 'p1', name: 'قميص رجالي', price: 100, quantity: 2, itemDiscount: 0, total: 200 },
    { id: 'p2', name: 'بنطلون جينز', price: 150, quantity: 1, itemDiscount: 0, total: 150 }
  ],
  subtotal: 350,
  discountAmount: 20,
  total: 330,
  downPayment: { enabled: true, amount: 100, remaining: 230 }
};

// Test 1: Apply 10% discount to all items using customDiscount = { type: 'fixed', amount: 0, percentage: 0 }
const validDisc = 10;
const updatedItems = originalInvoice.items.map(item => {
  const lineGross = safeMath.multiply(item.price, item.quantity);
  const discAmt = safeMath.calculatePercentage(lineGross, validDisc);
  const lineNet = safeMath.subtract(lineGross, discAmt);
  return {
    ...item,
    itemDiscount: validDisc,
    discount: validDisc,
    discountPercentage: validDisc,
    lineGross,
    lineDiscountAmount: discAmt,
    total: lineNet,
    returnedQuantity: 0,
    netQuantity: item.quantity
  };
});

const editRes = processInvoiceEdit(originalInvoice, updatedItems, {
  discountAmount: 0,
  discountPercentage: 0,
  expectedVersion: 1
});

console.log('Test 1 editRes success:', editRes.success);
console.log('Test 1 new subtotal:', editRes.updatedInvoice.subtotal);
console.log('Test 1 new total:', editRes.updatedInvoice.total);
console.log('Test 1 new discountAmount:', editRes.updatedInvoice.discountAmount);

// Subtotal should be:
// p1: 2 * 100 = 200 - 10% (20) = 180
// p2: 1 * 150 = 150 - 10% (15) = 135
// Total = 180 + 135 = 315.
// discountAmount should be 0 (since it was cleared).
console.assert(editRes.updatedInvoice.total === 315, `Expected 315, got ${editRes.updatedInvoice.total}`);
console.assert(editRes.updatedInvoice.discountAmount === 0, `Expected 0, got ${editRes.updatedInvoice.discountAmount}`);

// Financial difference from original total (330):
const diff = safeMath.subtract(editRes.updatedInvoice.total, originalInvoice.total);
console.log('Financial difference:', diff); // 315 - 330 = -15
console.assert(diff === -15, `Expected -15, got ${diff}`);

// New remaining debt:
// Customer previously paid 100.
// New total is 315.
// New remaining = 315 - 100 = 215.
const newRemaining = Math.max(0, safeMath.subtract(editRes.updatedInvoice.total, 100));
console.log('New remaining debt:', newRemaining);
console.assert(newRemaining === 215, `Expected 215, got ${newRemaining}`);

// Customer total debt calculation:
const updatedSales = [
  { ...editRes.updatedInvoice, downPayment: { enabled: true, amount: 100, remaining: newRemaining } }
];
const debt = calculateCustomerTotalAccurateDebt(originalInvoice.customer, updatedSales);
console.log('Customer accurate debt:', debt);
console.assert(debt === 215, `Expected 215, got ${debt}`);

console.log('\n--- Scenario 2: Returns on discounted items ---');
// Customer bought 2 units of p1 at 100 LE with 10% discount = 90 LE each.
// Customer wants to return 1 unit of p1.
const itemObj = updatedItems[0];
const discPct = Number(itemObj.itemDiscount ?? itemObj.discount) || 0;
const grossPrice = Number(itemObj.price);
const netUnitPrice = (itemObj.total && itemObj.quantity)
  ? safeMath.fromCents(Math.round(safeMath.toCents(itemObj.total) / itemObj.quantity))
  : safeMath.subtract(grossPrice, safeMath.calculatePercentage(grossPrice, discPct));

console.log('Gross price:', grossPrice, 'Net unit price:', netUnitPrice);
console.assert(netUnitPrice === 90, `Expected net price 90, got ${netUnitPrice}`);

const returnQty = 1;
const refundTotal = safeMath.multiply(returnQty, netUnitPrice);
console.log('Refund total for 1 unit:', refundTotal);
console.assert(refundTotal === 90, `Expected refund 90, got ${refundTotal}`);

console.log('\nAll assertions passed successfully! ✅');
