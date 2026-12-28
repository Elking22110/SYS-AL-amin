// نظام تسلسل موحّد لأرقام الفواتير والورديات ومنع تكرار الأرقام نهائياً
import storageOptimizer from './storageOptimizer.js';
import databaseManager from './database.js';

const STORAGE_KEY = 'counters';

export function loadCounters() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') return parsed;
  } catch (_) {}
  return { invoice: 1, shift: 1, lastSegment: '', prefix: 'INV', lastShiftId: null };
}

export function saveCounters(counters) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(counters));
  } catch (_) {}
}

function pad(num, size = 8) {
  const s = String(num);
  return s.length >= size ? s : '0'.repeat(size - s.length) + s;
}

// استخراج الرقم الحقيقي لمعرف الفاتورة مع استبعاد معرفات المرتجعات والطوابع الزمنية والأرقام العشوائية
export function parseNumericInvoiceId(rawId) {
  if (rawId === undefined || rawId === null) return 0;
  if (typeof rawId === 'number' && !isNaN(rawId)) {
    return (rawId > 0 && rawId < 500000) ? rawId : 0;
  }
  const str = String(rawId).trim();
  
  // استبعاد أي بادئات غير فواتير البيع العادية (مرتجعات، تسويات، شفتات، نسخ احتياطي، إلخ)
  if (/^(RET|SET|CUST|DP|INV-STL|SH|backup|imported|AUDIT|op_)/i.test(str)) {
    return 0;
  }
  
  // استبعاد الطوابع الزمنية الطويلة (> 8 أرقام مثل 1728345678901)
  if (/^\d{9,}$/.test(str)) {
    return 0;
  }

  // فحص نمط الفاتورة القياسي "123" أو "INV-123" أو "INV_123"
  const match = str.match(/^(?:INV[-_]?)?(\d+)$/i);
  if (match) {
    const n = parseInt(match[1], 10);
    // الأرقام المتسلسلة العادية (أقل من 500,000 لمنع الأرقام العشوائية القديمة مثل 714480 من رفع العداد)
    if (!isNaN(n) && n > 0 && n < 500000) {
      return n;
    }
  }
  return 0;
}

// فحص ما إذا كان سجلان يمثلان نفس الفاتورة تماماً (نفس العميل/التاريخ/المبلغ)
export function isSameInvoiceTransaction(s1, s2) {
  if (!s1 || !s2) return false;

  // إذا كان أحدهما مرتجع والآخر بيع عادي -> ليسا نفس المعاملة إطلاقاً
  const isRet1 = Boolean(s1.isReturn || s1.type === 'return' || String(s1.id || '').startsWith('RET-') || String(s1.invoiceId || '').startsWith('RET-'));
  const isRet2 = Boolean(s2.isReturn || s2.type === 'return' || String(s2.id || '').startsWith('RET-') || String(s2.invoiceId || '').startsWith('RET-'));
  if (isRet1 !== isRet2) return false;

  const id1 = String(s1.id ?? s1.invoiceId ?? '').trim();
  const id2 = String(s2.id ?? s2.invoiceId ?? '').trim();
  const sameId = Boolean(id1 && id2 && id1 === id2);

  const c1 = (s1.customer?.name || s1.customerName || '').trim().toLowerCase();
  const c2 = (s2.customer?.name || s2.customerName || '').trim().toLowerCase();
  const p1 = (s1.customer?.phone || s1.customerPhone || '').trim();
  const p2 = (s2.customer?.phone || s2.customerPhone || '').trim();

  const hasNamedCust1 = Boolean(c1 && c1 !== 'عميل نقدي' && c1 !== 'غير محدد');
  const hasNamedCust2 = Boolean(c2 && c2 !== 'عميل نقدي' && c2 !== 'غير محدد');

  // إذا كان لكلا السجلين عميل مسجل ولكنهما مختلفان تماماً -> بالتأكيد ليسا نفس المعاملة حتى لو تساوى المعرف
  if (hasNamedCust1 && hasNamedCust2 && c1 !== c2) return false;
  if (p1 && p2 && p1 !== p2) return false;

  const d1 = (s1.date || s1.timestamp || '').split('T')[0];
  const d2 = (s2.date || s2.timestamp || '').split('T')[0];
  const sameDate = Boolean(d1 && d2 && d1 === d2);
  const sameTotal = Math.abs((Number(s1.total) || 0) - (Number(s2.total) || 0)) < 0.01;

  if (sameId) {
    // إذا كان نفس المعرف لنفس العميل أو كلاهما نقدي
    return true;
  }

  // إذا اختلف المعرف: لا نعتبرهما نفس المعاملة إلا إذا تطابق العميل واليوم والمبلغ تماماً
  if (hasNamedCust1 && hasNamedCust2 && c1 === c2 && sameTotal && sameDate) return true;
  if (p1 && p2 && p1 === p2 && sameTotal && sameDate) return true;

  // عميل نقدي بدون اسم أو هاتف: يجب تطابق اليوم والمبلغ وعدد الأصناف
  if (!hasNamedCust1 && !hasNamedCust2 && sameDate && sameTotal) {
    const itemsCount1 = Array.isArray(s1.items) ? s1.items.length : 0;
    const itemsCount2 = Array.isArray(s2.items) ? s2.items.length : 0;
    return itemsCount1 === itemsCount2;
  }

  return false;
}

// مسح وحساب أعلى رقم فاتورة مسجل في كامل النظام (المبيعات الحية، الوردية النشطة، وكل الشفتات المؤرشفة)
export function getGlobalMaxInvoiceId() {
  let max = 0;
  const inspectItem = (it) => {
    if (!it) return;
    // استبعاد كلي لفواتير المرتجعات من البحث عن أعلى رقم فاتورة مبيعات
    const isRet = Boolean(it.isReturn || it.type === 'return' || String(it.id || '').startsWith('RET') || String(it.invoiceId || '').startsWith('RET'));
    if (isRet) return;
    const n = parseNumericInvoiceId(it.id ?? it.invoiceId);
    if (n > max) max = n;
  };

  try {
    const sales = storageOptimizer.get('sales', JSON.parse(localStorage.getItem('sales') || '[]'));
    if (Array.isArray(sales)) sales.forEach(inspectItem);
  } catch (_) {}

  try {
    const activeShift = storageOptimizer.get('activeShift', JSON.parse(localStorage.getItem('activeShift') || '{}'));
    if (Array.isArray(activeShift?.sales)) activeShift.sales.forEach(inspectItem);
  } catch (_) {}

  try {
    const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
    if (Array.isArray(shifts)) {
      shifts.forEach(sh => {
        if (Array.isArray(sh?.sales)) sh.sales.forEach(inspectItem);
      });
    }
  } catch (_) {}

  return max;
}

// بصمة مميزة للمعاملة للتعرف عليها عبر مصادر البيانات المختلفة حتى لو اختلف المعرف
export function getTransactionFingerprint(sale) {
  if (!sale) return '';
  const dateStr = (sale.date || sale.timestamp || '').split('T')[0];
  const cust = (sale.customer?.name || sale.customerName || sale.customer?.phone || '').trim().toLowerCase();
  const total = (Number(sale.total) || 0).toFixed(2);
  const itemsCount = Array.isArray(sale.items) ? sale.items.length : 0;
  const firstItem = (sale.items?.[0]?.name || sale.items?.[0]?.id || '').trim().toLowerCase();
  return `${dateStr}|${cust}|${total}|${itemsCount}|${firstItem}`;
}

// فحص وإصلاح أي فواتير قديمة تصادمت في نفس الرقم تلقائياً
export function reconcileAndFixDuplicateInvoices() {
  try {
    const sales = storageOptimizer.get('sales', JSON.parse(localStorage.getItem('sales') || '[]'));
    const activeShift = storageOptimizer.get('activeShift', JSON.parse(localStorage.getItem('activeShift') || 'null'));
    const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');

    let maxId = getGlobalMaxInvoiceId();
    let hasChanges = false;
    const registry = new Map(); // id -> primary sale
    const reassignedFingerprints = new Map(); // fingerprint -> newId

    const processSale = (sale, sourceName) => {
      if (!sale || !sale.id) return;
      const fp = getTransactionFingerprint(sale);

      // إذا كانت المعاملة قد تم إعادة ترقيمها مسبقاً في هذا الفحص
      if (reassignedFingerprints.has(fp)) {
        const assignedId = reassignedFingerprints.get(fp);
        if (String(sale.id) !== assignedId) {
          sale.id = assignedId;
          sale.invoiceId = assignedId;
          hasChanges = true;
        }
        return;
      }

      const idKey = String(sale.id);
      const existing = registry.get(idKey);
      if (!existing) {
        registry.set(idKey, sale);
      } else if (isSameInvoiceTransaction(existing, sale)) {
        // نفس المعاملة (نسخة أخرى منها في activeShift أو sales)
      } else {
        // تصادم حقيقي! فاتورتان لعميلين مختلفين تحملان نفس الرقم #idKey
        maxId++;
        const newId = String(maxId);
        console.warn(`[RECONCILE] Colliding invoice #${idKey} (${sale.customer?.name || 'مجهول'}) from ${sourceName} reassigned to #${newId}`);
        reassignedFingerprints.set(fp, newId);
        sale.id = newId;
        sale.invoiceId = newId;
        hasChanges = true;
        registry.set(newId, sale);
      }
    };

    // 1. فحص الشفتات المؤرشفة القديمة أولاً (الأقدمية للأولى)
    shifts.forEach(shift => {
      if (Array.isArray(shift.sales)) {
        shift.sales.forEach(sale => processSale(sale, 'historical-shifts'));
      }
    });

    // 2. فحص الوردية النشطة
    if (activeShift && Array.isArray(activeShift.sales)) {
      activeShift.sales.forEach(sale => processSale(sale, 'activeShift'));
    }

    // 3. فحص المبيعات المباشرة الحالية (sales)
    sales.forEach(sale => processSale(sale, 'live-sales'));

    if (hasChanges) {
      storageOptimizer.setImmediate('sales', sales);
      localStorage.setItem('sales', JSON.stringify(sales));
      if (activeShift) {
        storageOptimizer.setImmediate('activeShift', activeShift);
        localStorage.setItem('activeShift', JSON.stringify(activeShift));
      }
      localStorage.setItem('shifts', JSON.stringify(shifts));

      const counters = loadCounters();
      counters.invoice = Math.max(Number(counters.invoice) || 1, maxId + 1);
      saveCounters(counters);

      try {
        sales.forEach(s => {
          databaseManager.update('sales', s).catch(() => {});
        });
        shifts.forEach(sh => {
          databaseManager.update('shifts', sh).catch(() => {});
        });
      } catch (_) {}

      try { window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'sales' } })); } catch (_) {}
      console.log(`[RECONCILE] ✅ تم إصلاح تصادمات الفواتير بنجاح وتحديث التسلسل لأعلى رقم: ${maxId}`);
    }
  } catch (err) {
    console.error('Error during reconcileAndFixDuplicateInvoices:', err);
  }
}

export function ensureInitialized() {
  const counters = loadCounters();
  const maxExisting = getGlobalMaxInvoiceId();
  
  // معالجة ذاتية: إذا كان العداد مخزناً برقم عشوائي قديم شاذ (> 500,000 مثل 714480)، نعيده للتسلسل الحقيقي الصحيح
  if (Number(counters.invoice) >= 500000) {
    console.warn(`[SEQUENCE] تصحيح عداد الفواتير من الرقم الشاذ ${counters.invoice} إلى التسلسل الفعلي ${maxExisting + 1}`);
    counters.invoice = maxExisting + 1;
    saveCounters(counters);
  } else if (!counters.invoice || counters.invoice <= maxExisting) {
    counters.invoice = maxExisting + 1;
    saveCounters(counters);
  }
  // تشغيل الفحص الذاتي للتكرارات
  reconcileAndFixDuplicateInvoices();
  return counters;
}

// توليد رقم فاتورة فريد ومضمون متسلسل لا يقفز أبداً
export function getNextInvoiceId() {
  const counters = loadCounters();
  const maxExisting = getGlobalMaxInvoiceId();

  let currentCounter = Number(counters.invoice) || 1;
  // حماية من الأرقام الشاذة العشوائية
  if (currentCounter >= 500000) {
    currentCounter = maxExisting + 1;
  }

  // رقم الفاتورة التالي: استمرار التسلسل التصاعدي الطبيعي 1, 2, 3...
  const nextNum = Math.max(currentCounter, maxExisting + 1);

  counters.invoice = nextNum + 1;
  saveCounters(counters);

  return String(nextNum);
}

// توليد رقم تسلسلي منظم لفواتير المرتجع (RET-1, RET-2, ...) بدلاً من الأرقام العشوائية الكبيرة
export function getNextReturnId() {
  const counters = loadCounters();
  let maxReturn = 0;

  const inspectReturn = (it) => {
    if (!it) return;
    const isRet = Boolean(it.isReturn || it.type === 'return' || String(it.id || '').startsWith('RET') || String(it.invoiceId || '').startsWith('RET'));
    if (!isRet) return;
    const str = String(it.id ?? it.invoiceId ?? '');
    const m = str.match(/^RET[-_]?(\d+)$/i);
    if (m) {
      const n = parseInt(m[1], 10);
      if (!isNaN(n) && n > 0 && n < 500000 && n > maxReturn) {
        maxReturn = n;
      }
    }
  };

  try {
    const sales = storageOptimizer.get('sales', JSON.parse(localStorage.getItem('sales') || '[]'));
    if (Array.isArray(sales)) sales.forEach(inspectReturn);
    const returns = JSON.parse(localStorage.getItem('returns') || '[]');
    if (Array.isArray(returns)) returns.forEach(inspectReturn);
  } catch (_) {}

  const currentCounter = Number(counters.returnCount || 0);
  const nextNum = Math.max(currentCounter, maxReturn) + 1;
  counters.returnCount = nextNum;
  saveCounters(counters);

  return `RET-${nextNum}`;
}

export function getNextShiftId() {
  const counters = loadCounters();
  let maxShift = 0;
  try {
    const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
    shifts.forEach(sh => {
      const n = parseNumericInvoiceId(sh.id);
      if (n > maxShift) maxShift = n;
    });
  } catch (_) {}

  const nextShiftNum = Math.max(Number(counters.shift) || 1, maxShift + 1);
  counters.shift = nextShiftNum + 1;
  saveCounters(counters);

  return `SH-${pad(nextShiftNum)}`;
}

export function peekCounters() {
  return loadCounters();
}

// تشغيل الفحص التلقائي عند التحميل
try {
  ensureInitialized();
} catch (_) {}

export default {
  getNextInvoiceId,
  getNextReturnId,
  getNextShiftId,
  peekCounters,
  getGlobalMaxInvoiceId,
  reconcileAndFixDuplicateInvoices,
  isSameInvoiceTransaction,
  parseNumericInvoiceId
};
