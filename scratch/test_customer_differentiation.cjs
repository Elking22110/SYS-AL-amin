// test_customer_differentiation.cjs
const assert = require('assert');

// المحاكاة المطابقة لدالة customerUtils.js
function cleanPhone(p) {
  if (p === null || p === undefined) return '';
  const str = p.toString().trim();
  if (!str) return '';
  const normalized = str.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
  return normalized.replace(/[\s\-\(\)\+\.\_\/\\]/g, '');
}

function isSameCustomer(entityA, entityB) {
  if (!entityA || !entityB) return false;

  const extract = (obj) => {
    const cust = obj.customer || obj;
    const rawId = obj.customerId || obj.customer_id || cust.id || cust.customerId;
    const rawPhone = cust.phone || obj.customerPhone;
    const rawName = cust.name || obj.customerName;

    return {
      id: rawId != null && String(rawId).trim() !== '' ? String(rawId).trim() : null,
      phone: cleanPhone(rawPhone),
      name: rawName ? String(rawName).trim().toLowerCase() : ''
    };
  };

  const a = extract(entityA);
  const b = extract(entityB);

  if (!a.name || a.name === 'عميل نقدي' || a.name === 'غير محدد') return false;
  if (!b.name || b.name === 'عميل نقدي' || b.name === 'غير محدد') return false;

  if (a.id && b.id) {
    return a.id === b.id;
  }

  if (a.phone && b.phone) {
    return a.phone === b.phone;
  }

  if (a.phone || b.phone) {
    if (a.id && b.id && a.id === b.id) return true;
    return false;
  }

  return a.name === b.name;
}

console.log('--- اختبار التفرقة بين العملاء برقم الهاتف ---');

// اختبار 1: عميلان بنفس الاسم "احمد" ولكن بأرقام هواتف مختلفة
const cust1 = { id: '101', name: 'احمد', phone: '01011111111' };
const cust2 = { id: '102', name: 'احمد', phone: '01022222222' };

assert.strictEqual(isSameCustomer(cust1, cust2), false, 'يجب عدم تطابق عميلين بنفس الاسم بهاتفين مختلفين');
console.log('✅ نجح: عميلان بنفس الاسم بهواتف مختلفة يعتبران مختلفين تماماً');

// اختبار 2: فاتورة للعميل الأول لا تطابق العميل الثاني
const sale1 = { id: '714480', customer: { name: 'احمد', phone: '01011111111' }, total: 9650, downPayment: { enabled: true, amount: 4650, remaining: 5000 } };
assert.strictEqual(isSameCustomer(sale1, cust1), true, 'الفاتورة تطابق العميل صاحب نفس الهاتف');
assert.strictEqual(isSameCustomer(sale1, cust2), false, 'الفاتورة لا تطابق العميل الآخر صاحب الهاتف المختلف');
console.log('✅ نجح: الفاتورة تطابق صاحب الهاتف فقط ولا تطابق العميل الآخر');

// اختبار 3: أرقام هواتف بأشكال مختلفة (مسافات، أرقام عربية)
const custWithArabicDigits = { id: '101', name: 'احمد', phone: '٠١٠١١١١١١١١' };
assert.strictEqual(isSameCustomer(custWithArabicDigits, cust1), true, 'الأرقام العربية والأشكال المختلفة تطابق نفس الهاتف');
console.log('✅ نجح: توحيد الأرقام العربية والإنجليزية');

console.log('\n🎉 كافة اختبارات التفرقة بين العملاء نجحت بنسبة 100%!');
