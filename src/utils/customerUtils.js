/**
 * customerUtils.js
 * وحدة مركزية للتعامل مع العملاء والتحقق من هويتهم بدقة تامة
 * تضمن التمييز الصارم بين العملاء عبر رقم الهاتف حتى في حال تشابه الأسماء
 */
import safeMath from './safeMath.js';

/**
 * تنظيف وتوحيد أرقام الهواتف
 * يحول الأرقام العربية إلى إنجليزية ويزيل المسافات والرموز
 */
export const cleanPhone = (p) => {
  if (p === null || p === undefined) return '';
  const str = p.toString().trim();
  if (!str) return '';
  // تحويل الأرقام العربية/الهندية إلى أرقام قياسية
  const normalized = str.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));
  // إزالة أي علامات تنصيص، رموز، مسافات، حروف، والإبقاء فقط على الأرقام وعلامة +
  return normalized.replace(/[^\d+]/g, '');
};

/**
 * دالة التحقق المعيارية لمطابقة العميل بين كائنين
 * تدعم كافة أشكال كائنات الفواتير والعملاء (sale, customer, form)
 * 
 * القواعد الصارمة:
 * 1. إذا كان لأحدهما اسم "عميل نقدي" أو "غير محدد" -> false
 * 2. إذا كان لكلا الطرفين معرف ID -> يتطابقان فقط إذا تطابق الـ ID
 * 3. إذا كان لكلا الطرفين رقم هاتف -> يتطابقان فقط إذا تطابق رقم الهاتف تماماً (حتى لو تشابه الاسم)
 * 4. إذا كان لأحدهما هاتف والآخر بدون هاتف -> لا يتطابقان أبداً (تفريق صارم بالهاتف) إلا في حال تطابق ID صريح
 * 5. إذا كان كلاهما بدون هاتف وبدون ID -> يتطابقان فقط إذا تطابق الاسم الدقيق
 */
export const isSameCustomer = (entityA, entityB) => {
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

  // العملاء النقديون والأسماء العامة غير المحددة لا يُربطون كعميل مسجل تجنباً لخلط المديونيات
  const GENERIC_NAMES = [
    'عميل نقدي', 'غير محدد', 'عميل', 'عميل عادي', 'عميل جديد', 'كاش', 'نقدي', 'cash', 'default'
  ];
  if (!a.name || GENERIC_NAMES.includes(a.name)) return false;
  if (!b.name || GENERIC_NAMES.includes(b.name)) return false;

  // 1. إذا كان لكلا الطرفين معرف ID صريح:
  if (a.id && b.id) {
    return a.id === b.id;
  }

  // 2. التمييز الأساسي برقم الهاتف (شرط أساسي للتفرقة بين العملاء حتى لو تشابهت الأسماء)
  if (a.phone && b.phone) {
    return a.phone === b.phone;
  }

  // 3. إذا كان أحدهما لديه هاتف والآخر ليس لديه هاتف:
  // لمنع الخلط بين عميل مسجل برقم هاتف وعميل آخر يحمل نفس الاسم بدون هاتف
  if (a.phone || b.phone) {
    if (a.id && b.id && a.id === b.id) return true;
    return false;
  }

  // 4. إذا لم يكن لأي منهما هاتف ولا ID: يتطابقان بالاسم الدقيق فقط بشرط ألا يقل عن 3 أحرف
  return a.name.length >= 3 && a.name === b.name;
};

/**
 * فلترة الفواتير الخاصة بعميل محدد من قائمة فواتير عامة
 */
export const filterCustomerInvoices = (allInvoices, customer) => {
  if (!Array.isArray(allInvoices) || !customer) return [];
  return allInvoices.filter(inv => isSameCustomer(inv, customer));
};

/**
 * حساب المتبقي الحقيقي لفاتورة شراء واحدة
 */
export const getInvoiceRemainingDebt = (inv) => {
  if (!inv) return 0;
  const isRet = Boolean(
    inv.isReturn || 
    inv.type === 'return' || 
    String(inv.id || '').startsWith('RET-') || 
    String(inv.invoiceId || '').startsWith('RET-')
  );
  if (isRet) return 0;

  if (inv.downPayment?.enabled) {
    return inv.downPayment.remaining !== undefined 
      ? Number(inv.downPayment.remaining) 
      : Math.max(0, safeMath.subtract(Number(inv.total || 0), Number(inv.downPayment.amount || 0)));
  }

  // فاتورة تم سدادها بالكامل (عربون معطّل ومتبقي صفر) — لا يعاد احتساب مديونية وهمية من العربون الأصلي
  if (inv.paymentStatus === 'complete' && inv.downPayment && inv.downPayment.enabled === false &&
      inv.downPayment.remaining !== undefined && Number(inv.downPayment.remaining) <= 0) {
    return 0;
  }

  if (inv.paymentMethod === 'deferred' || inv.paymentStatus === 'partial') {
    const settlementsSum = (inv.settlements || []).reduce((s, x) => s + (Number(x.amount) || 0), 0) + 
                           (inv.settlement ? Number(inv.settlement.amount) || 0 : 0);
    let baseTotal = Number(inv.total || 0);
    if (inv.returnedTotal && !inv.settlements?.some(st => st.type === 'return_credit')) {
      baseTotal = Math.max(0, safeMath.subtract(baseTotal, Number(inv.returnedTotal || 0)));
    }
    return Math.max(0, safeMath.subtract(baseTotal, settlementsSum));
  }

  if (inv.remaining !== undefined && Number(inv.remaining) > 0) {
    return Number(inv.remaining);
  }

  return 0;
};

/**
 * حساب مديونية العميل الخارجية من كافة الفواتير الأخرى عدا الفاتورة المحددة
 */
export const calculateCustomerExternalDebt = (cust, excludeInvoiceId, salesList) => {
  if (!cust || !Array.isArray(salesList)) return 0;
  let externalDebt = 0;
  const exIdStr = excludeInvoiceId ? String(excludeInvoiceId) : null;

  for (const s of salesList) {
    if (!s) continue;
    if (exIdStr && (String(s.id) === exIdStr || (s.invoiceId && String(s.invoiceId) === exIdStr))) {
      continue;
    }
    if (!isSameCustomer(s, cust)) continue;

    const rem = getInvoiceRemainingDebt(s);
    if (rem > 0) {
      externalDebt = safeMath.add(externalDebt, rem);
    }
  }

  return externalDebt;
};

/**
 * حساب إجمالي المديونية الحقيقية للعميل من كافة فواتيره ومرتجعاه
 */
export const calculateCustomerTotalAccurateDebt = (cust, allSales = []) => {
  if (!cust || !Array.isArray(allSales)) return 0;
  const custSales = filterCustomerInvoices(allSales, cust);
  if (custSales.length === 0) return 0;

  const isRet = (inv) => Boolean(
    inv.isReturn || 
    inv.type === 'return' || 
    String(inv.id || '').startsWith('RET-') || 
    String(inv.invoiceId || '').startsWith('RET-')
  );

  const purchaseInvs = custSales.filter(inv => !isRet(inv));
  const returnInvs = custSales.filter(inv => isRet(inv));

  // إجمالي المتبقي على فواتير الشراء
  const baseRemaining = purchaseInvs.reduce((sum, inv) => sum + getInvoiceRemainingDebt(inv), 0);

  // إجمالي المرتجعات التي تم تسويتها كخصم من الحساب ولم تُخصم بعد من فواتير محددة
  let unappliedReturnCredit = 0;
  returnInvs.forEach(ret => {
    const isDebtReduction = ret.debtDeducted !== undefined && Number(ret.debtDeducted) > 0 ||
      ret.refundMethod === 'debt_reduction' || 
      ret.paymentMethod === 'debt_reduction' ||
      String(ret.settlementMethod || '').includes('حساب') ||
      String(ret.settlementMethod || '').includes('مديونية');

    if (!isDebtReduction) return;
    const creditAmount = Number(ret.debtDeducted || ret.total || ret.amount || 0);
    if (creditAmount <= 0) return;

    // حساب المبلغ المطبق فعلياً من هذا المرتجع على فواتير الشراء (وليس مجرد وجوده) حتى لا يضيع الفائض عند تجاوز رصيد فاتورة واحدة
    const appliedCreditSum = purchaseInvs.reduce((sum, p) => {
      const matched = (p.settlements || []).filter(st =>
        st && (
          String(st.returnInvoiceId) === String(ret.id) ||
          String(st.id) === `SET-RET-${ret.id}` ||
          String(st.note || '').includes(String(ret.id)) ||
          String(st.notes || '').includes(String(ret.id))
        )
      );
      const invApplied = matched.reduce((s, st) => safeMath.add(s, Number(st.amount) || 0), 0);
      return safeMath.add(sum, invApplied);
    }, 0);

    const remainingUnapplied = Math.max(0, safeMath.subtract(creditAmount, appliedCreditSum));
    if (remainingUnapplied > 0) {
      unappliedReturnCredit = safeMath.add(unappliedReturnCredit, remainingUnapplied);
    }
  });

  return Math.max(0, safeMath.subtract(baseRemaining, unappliedReturnCredit));
};
