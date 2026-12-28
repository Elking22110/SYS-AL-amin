const { describe, it } = require('node:test');
const assert = require('node:assert');

// محاكاة منطق sequence.js بعد التحديث
function parseNumericInvoiceId(rawId) {
  if (rawId === undefined || rawId === null) return 0;
  const str = String(rawId).trim();
  
  // استبعاد أي بادئات غير فواتير البيع العادية
  if (/^(RET|SET|CUST|DP|INV-STL|SH|backup|imported|AUDIT|op_)/i.test(str)) {
    return 0;
  }
  
  // استبعاد الطوابع الزمنية الطويلة (> 8 أرقام مثل 1728345678901)
  if (/^\d{9,}$/.test(str)) {
    return 0;
  }

  const match = str.match(/^(?:INV[-_]?)?(\d+)$/i);
  if (match) {
    const n = parseInt(match[1], 10);
    // الأرقام العادية للتسلسل (أقل من 500,000 لتجنب الأرقام العشوائية الملوثة السابقة مثل 714480)
    if (!isNaN(n) && n > 0 && n < 500000) {
      return n;
    }
  }
  return 0;
}

// اختبار الدالة
console.log('--- Testing parseNumericInvoiceId ---');
console.log('1. "1":', parseNumericInvoiceId('1'), '(Expected: 1)');
console.log('2. "15":', parseNumericInvoiceId('15'), '(Expected: 15)');
console.log('3. "INV-42":', parseNumericInvoiceId('INV-42'), '(Expected: 42)');
console.log('4. "RET-714480":', parseNumericInvoiceId('RET-714480'), '(Expected: 0)');
console.log('5. "714480":', parseNumericInvoiceId('714480'), '(Expected: 0)');
console.log('6. "1728345678901":', parseNumericInvoiceId('1728345678901'), '(Expected: 0)');
console.log('7. "SET-RET-123":', parseNumericInvoiceId('SET-RET-123'), '(Expected: 0)');
console.log('8. "CUST-STL-500":', parseNumericInvoiceId('CUST-STL-500'), '(Expected: 0)');

assert.strictEqual(parseNumericInvoiceId('1'), 1);
assert.strictEqual(parseNumericInvoiceId('15'), 15);
assert.strictEqual(parseNumericInvoiceId('INV-42'), 42);
assert.strictEqual(parseNumericInvoiceId('RET-714480'), 0);
assert.strictEqual(parseNumericInvoiceId('714480'), 0);
assert.strictEqual(parseNumericInvoiceId('1728345678901'), 0);
assert.strictEqual(parseNumericInvoiceId('SET-RET-123'), 0);
assert.strictEqual(parseNumericInvoiceId('CUST-STL-500'), 0);

console.log('✅ All sequence parsing assertions passed successfully!');
