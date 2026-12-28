import safeMath from './safeMath.js';
import { formatDateTime, getCurrentDate } from './dateUtils.js';
import { generateInvoiceHtml } from './invoice/invoicePrintTemplate.js';

/**
 * تنظيف وتنسيق رقم الهاتف للتوافق مع واتساب الدولي
 */
export const formatWhatsAppPhone = (phone) => {
  if (!phone) return '';
  const normalized = String(phone)
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  const clean = normalized.replace(/[^\d+]/g, '');
  if (!clean || clean.length < 8) return '';

  if (clean.startsWith('+')) {
    return clean.substring(1);
  }
  if (clean.startsWith('00')) {
    return clean.substring(2);
  }
  if (clean.startsWith('01') && clean.length === 11) {
    return `20${clean.substring(1)}`;
  }
  if ((clean.startsWith('10') || clean.startsWith('11') || clean.startsWith('12') || clean.startsWith('15')) && clean.length === 10) {
    return `20${clean}`;
  }
  return clean;
};

/**
 * بناء نص الفاتورة الكامل والاحترافي الموجه للواتساب (مطابق تماماً لما يُطبع على الورق)
 * يدعم فواتير البيع وفواتير المرتجعات
 */
export const buildWhatsAppInvoiceMessage = (invoice, storeInfo = {}, options = {}) => {
  if (!invoice) return '';

  const isReturnInvoice = invoice.type === 'refund' || invoice.type === 'return' || invoice.isReturn === true;
  const invoiceId = invoice.invoiceId || invoice.id || 'غير محدد';
  const currentDate = formatDateTime(invoice.date || invoice.timestamp || getCurrentDate());
  const cashierName = invoice.cashier?.username || invoice.cashier || 'المسؤول';

  const paymentMethodText = isReturnInvoice
    ? (invoice.refundMethod === 'deferred' || invoice.paymentMethod === 'deferred' || invoice.refundMethod === 'debt_reduction' || invoice.paymentMethod === 'debt_reduction' ? 'خصم من مديونية العميل' : 'رد نقدي (كاش)')
    : (invoice.paymentMethod === 'cash' ? 'نقدي' : 
      invoice.paymentMethod === 'wallet' ? 'محفظة إلكترونية' : 
      invoice.paymentMethod === 'instapay' ? 'انستا باي' : 
      invoice.paymentMethod === 'deferred' ? 'آجل' : 'نقدي');

  const customerName = invoice.customer?.name || invoice.customerName || 'عميل نقدي';
  const rawCustomerPhone = invoice.customer?.phone || invoice.customerPhone || '';
  const customerPhone = (rawCustomerPhone && rawCustomerPhone !== 'غير محدد') ? rawCustomerPhone : '';

  const companyName = storeInfo.companyName || storeInfo.storeName || 'مؤسسة الأمين للأدوات الصحية';
  const managerName = storeInfo.managerName || storeInfo.storeDescription || 'محمد أمين';
  const companyPhone = storeInfo.companyPhone || storeInfo.storePhone || '01017856684 | 01200054511 | 01125291815';
  const companyAddress = storeInfo.companyAddress || storeInfo.storeAddress || 'طريق القناطر - الحادثة بجوار ماركت سلسبيل';

  const itemsArr = Array.isArray(invoice.items) ? invoice.items : [];
  const total = Number(invoice.total || 0);
  const discountAmount = Number(invoice.discountAmount || (invoice.discount?.amount) || 0);
  const taxAmount = Number(invoice.taxAmount || 0);

  const remainingAmount = Number(invoice.downPayment?.remaining !== undefined 
    ? invoice.downPayment.remaining 
    : (invoice.downPayment?.enabled ? Math.max(0, safeMath.subtract(total, Number(invoice.downPayment.amount || 0))) : (invoice.paymentMethod === 'deferred' ? total : 0)));

  const addedItemsAmount = Number(invoice.addedItemsAmount || 0);
  const addedItemsPaidCash = Number(invoice.addedItemsPaidCash || 0);

  let invoiceUnpaidAmount = 0;
  if (invoice.paymentMethod === 'deferred') {
    invoiceUnpaidAmount = total;
  } else if (invoice.downPayment?.enabled) {
    invoiceUnpaidAmount = remainingAmount;
  }

  let previousDebt = 0;
  let newTotalDebt = 0;
  if (invoice.customerPreviousDebt !== undefined) {
    previousDebt = parseFloat(invoice.customerPreviousDebt || 0);
    newTotalDebt = parseFloat(invoice.customerNewTotalDebt || 0);
  } else {
    previousDebt = parseFloat(invoice.customer?.debt || 0);
    const isReturnDebtDeduction = isReturnInvoice && (
      invoice.refundMethod === 'deferred' ||
      invoice.paymentMethod === 'deferred' ||
      invoice.refundMethod === 'debt_reduction' ||
      invoice.paymentMethod === 'debt_reduction'
    );
    newTotalDebt = isReturnInvoice
      ? (isReturnDebtDeduction ? Math.max(0, safeMath.subtract(previousDebt, total)) : previousDebt)
      : safeMath.add(previousDebt, invoiceUnpaidAmount);
  }

  const showPreviousDebt = options.showPreviousDebt !== undefined
    ? options.showPreviousDebt
    : (invoice.showPreviousDebt !== undefined
      ? invoice.showPreviousDebt
      : (storeInfo.showPreviousDebtOnInvoice ?? true));

  // حساب المرتجعات إن وجدت
  let totalReturnedAmount = 0;
  try {
    if (typeof localStorage !== 'undefined') {
      const returnsList = JSON.parse(localStorage.getItem('returns') || '[]');
      const invoiceReturns = returnsList.filter(ret => String(ret.refInvoiceId) === String(invoiceId));
      totalReturnedAmount = invoiceReturns.reduce((sum, ret) => sum + (Number(ret.amount) || 0), 0);
    }
  } catch (_) {}

  let msg = `━━━━━━━━━━━━━━━━━━━━\n`;
  msg += `🏢 *${companyName}*\n`;
  if (managerName) msg += `👤 إدارة: ${managerName}\n`;
  if (companyPhone) msg += `📞 هاتف: ${companyPhone}\n`;
  if (companyAddress) msg += `📍 العنوان: ${companyAddress}\n`;
  msg += `━━━━━━━━━━━━━━━━━━━━\n`;
  msg += isReturnInvoice ? `🔄 *فاتورة مرتجع مبيعات رقم:* #${invoiceId}\n` : `📄 *فاتورة مبيعات رقم:* #${invoiceId}\n`;
  if (isReturnInvoice && invoice.refInvoiceId) {
    msg += `🔗 *أصل فاتورة البيع:* #${invoice.refInvoiceId}\n`;
  }
  msg += `📅 *التاريخ:* ${currentDate}\n`;
  msg += `👤 *العميل:* ${customerName}\n`;
  if (customerPhone) {
    msg += `📱 *هاتف العميل:* ${customerPhone}\n`;
  }
  msg += isReturnInvoice ? `💳 *طريقة رد المبلغ:* ${paymentMethodText}\n` : `💳 *طريقة الدفع:* ${paymentMethodText}\n`;
  msg += `👨‍💼 *الكاشير:* ${cashierName}\n`;
  msg += `━━━━━━━━━━━━━━━━━━━━\n`;
  msg += isReturnInvoice ? `📦 *بيان الأصناف المرتجعة:*\n` : `📦 *الأصناف والمنتجات:*\n`;

  if (itemsArr.length === 0) {
    msg += `(لا توجد منتجات)\n`;
  } else {
    itemsArr.forEach((item, idx) => {
      const qty = Number(item.quantity || 0);
      const unitPrice = Number(item.price || 0);
      const discPct = Number(item.itemDiscount ?? item.discount ?? 0);
      const lineGross = safeMath.multiply(unitPrice, qty);
      const lineDiscAmt = safeMath.calculatePercentage(lineGross, discPct);
      const lineNet = item.total !== undefined ? Number(item.total) : safeMath.subtract(lineGross, lineDiscAmt);

      let badge = '';
      if (item.isAddedItem) badge = ' (+إضافة جديدة)';
      else if (item.isQuantityIncreased && item.originalQuantity !== undefined) badge = ` (زيادة كمية من ${item.originalQuantity})`;
      else if (Number(item.returnedQuantity || 0) > 0) badge = ` (مسترجع منه ${item.returnedQuantity})`;

      const discNote = discPct > 0 ? ` (خصم ${discPct}%)` : discPct < 0 ? ` (زيادة ${Math.abs(discPct)}%)` : '';
      msg += `${idx + 1}. *${item.name || 'منتج'}*${badge}\n`;
      msg += `   ${qty} × ${unitPrice.toLocaleString('en-US')} ج.م${discNote} = *${lineNet.toLocaleString('en-US')} ج.م*\n`;
    });
  }

  msg += `━━━━━━━━━━━━━━━━━━━━\n`;

  if (isReturnInvoice) {
    msg += `💰 *إجمالي المبلغ المسترد للعميل:* *${total.toLocaleString('en-US')} ج.م*\n`;
    if (showPreviousDebt && (previousDebt > 0 || newTotalDebt > 0 || invoice.customer?.debt > 0)) {
      msg += `💳 *حساب العميل قبل المرتجع:* ${previousDebt.toLocaleString('en-US')} ج.م\n`;
      msg += `🔴 *حساب العميل المتبقي بعد المرتجع:* *${newTotalDebt.toLocaleString('en-US')} ج.م*\n`;
    }
  } else {
    // تفاصيل الإضافات إن وجدت
    if (addedItemsAmount > 0) {
      const prevTotal = invoice.previousTotalBeforeEdit || safeMath.subtract(total, addedItemsAmount);
      msg += `▫️ الفاتورة قبل الإضافة: ${prevTotal.toLocaleString('en-US')} ج.م\n`;
      msg += `▫️ + قيمة الأصناف المضافة: +${addedItemsAmount.toLocaleString('en-US')} ج.م\n`;
      if (addedItemsPaidCash > 0) {
        msg += `▫️ المدفوع كاش من الإضافة: -${addedItemsPaidCash.toLocaleString('en-US')} ج.م\n`;
      }
    }

    if (Number(invoice.returnedTotal || 0) > 0) {
      const net = invoice.netTotal !== undefined ? Number(invoice.netTotal) : Math.max(0, safeMath.subtract(total, Number(invoice.returnedTotal)));
      msg += `💰 *إجمالي الفاتورة الأصلي:* ${total.toLocaleString('en-US')} ج.م\n`;
      msg += `🔄 *قيمة الأصناف المسترجعة:* -${Number(invoice.returnedTotal).toLocaleString('en-US')} ج.م\n`;
      msg += `✅ *الصافي بعد المرتجع:* *${net.toLocaleString('en-US')} ج.م*\n`;
    } else {
      msg += `💰 *إجمالي الفاتورة:* *${total.toLocaleString('en-US')} ج.م*\n`;
    }

    if (discountAmount > 0) {
      msg += `🎁 *الخصم:* -${discountAmount.toLocaleString('en-US')} ج.م\n`;
    }
    if (taxAmount > 0) {
      msg += `🏛️ *الضريبة:* +${taxAmount.toLocaleString('en-US')} ج.م\n`;
    }
    if (invoice.downPayment?.enabled) {
      const downAmt = Number(invoice.downPayment.amount) || 0;
      msg += `💵 *المدفوع نقداً (عربون/كاش):* ${downAmt.toLocaleString('en-US')} ج.م\n`;
    }
    if (totalReturnedAmount > 0 && Number(invoice.returnedTotal || 0) <= 0) {
      msg += `↩️ *قيمة المرتجعات:* -${totalReturnedAmount.toLocaleString('en-US')} ج.م\n`;
    }

    if (remainingAmount > 0) {
      msg += `⏳ *المتبقي المستحق من الفاتورة:* *${remainingAmount.toLocaleString('en-US')} ج.م*\n`;
    }

    const isDeferred = invoice.paymentMethod === 'deferred' 
      || invoice.paymentMethod === 'آجل' 
      || (invoice.refundMethod === 'deferred')
      || (remainingAmount > 0);

    if (showPreviousDebt && isDeferred && (previousDebt > 0 || (newTotalDebt > 0 && Math.abs(newTotalDebt - total) > 0.01))) {
      if (previousDebt > 0) {
        msg += `💳 *الحساب السابق على العميل:* ${previousDebt.toLocaleString('en-US')} ج.م\n`;
      }
      msg += `🔴 *إجمالي الحساب المستحق:* *${newTotalDebt.toLocaleString('en-US')} ج.م*\n`;
    }
  }

  if (options.hasPdfAttachment === true) {
    msg += `\n📎 *مرفق ملف الفاتورة PDF المطبوعة بالتفاصيل الكاملة والأصناف.*\n`;
  }
  msg += `━━━━━━━━━━━━━━━━━━━━\n`;
  msg += `🙏 *شكراً لتعاملكم معنا ونسعد بخدمتكم دائماً!*\n`;
  if (companyPhone) {
    msg += `📞 للتواصل والاستفسار: ${companyPhone}\n`;
  }

  return msg;
};

// توافقية عكسية
export const buildWhatsAppCoverMessage = (invoice, storeInfo = {}) => {
  return buildWhatsAppInvoiceMessage(invoice, storeInfo);
};

/**
 * تحويل الفاتورة إلى ملف PDF وإرسالها عبر تطبيق واتساب لسطح المكتب
 * @param {Object} invoice بيانات الفاتورة
 * @param {Object} options خيارات إضافية (notifySuccess, notifyError, storeInfo)
 */
export const sendWhatsAppInvoice = async (invoice, options = {}) => {
  const { notifySuccess, notifyError, storeInfo = {} } = options;

  try {
    if (!invoice) {
      if (notifyError) notifyError('لا توجد بيانات فاتورة للإرسال');
      return { success: false, error: 'No invoice data' };
    }

    const isReturn = invoice.type === 'refund' || invoice.type === 'return' || invoice.isReturn === true;
    const invoiceId = invoice.invoiceId || invoice.id || 'غير محدد';
    const customerName = invoice.customer?.name || invoice.customerName || 'عميل';
    const rawPhone = invoice.customer?.phone || invoice.customerPhone || '';
    const cleanPhone = formatWhatsAppPhone(rawPhone);

    // 1. توليد كود HTML المطابق 100% للفاتورة المطبوعة (سواء بيع أو مرتجع)
    const htmlContent = generateInvoiceHtml(invoice, storeInfo, { isPdf: true, showPreviousDebt: options.showPreviousDebt });

    let pdfGenerated = false;
    let pdfFileName = isReturn ? `فاتورة_مرتجع_${invoiceId}.pdf` : `فاتورة_${invoiceId}.pdf`;
    let pdfFilePath = null;

    // 2. إذا كنا داخل تطبيق Electron: نقوم بتوليد ملف PDF وحفظه في مجلد التنزيلات وإبرازه في ويندوز ونسخه للحافظة
    if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.generateInvoicePdf === 'function') {
      try {
        const pdfResult = await window.electronAPI.generateInvoicePdf({
          html: htmlContent,
          invoiceId: isReturn ? `مرتجع_${invoiceId}` : invoiceId,
          customerName
        });
        if (pdfResult && pdfResult.success) {
          pdfGenerated = true;
          pdfFileName = pdfResult.fileName || pdfFileName;
          pdfFilePath = pdfResult.filePath;
        }
      } catch (pdfErr) {
        console.warn('Electron PDF generation failed, continuing with WhatsApp web:', pdfErr);
      }
    }

    // 3. فتح تطبيق واتساب عبر Electron IPC
    if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.openWhatsApp === 'function') {
      // إذا تم توليد PDF: لا نكتب نص الفاتورة داخل شات الواتساب حتى لا يظهر كنص، ويبقى الشات نظيفاً لاستقبال ملف الـ PDF عبر Ctrl+V
      const messageText = pdfGenerated ? '' : buildWhatsAppInvoiceMessage(invoice, storeInfo, options);
      const result = await window.electronAPI.openWhatsApp({ 
        phone: cleanPhone,
        filePath: pdfFilePath,
        text: messageText
      });

      if (!result || result.success === false) {
        if (notifyError) {
          notifyError(result?.error || 'تعذر فتح واتساب على هذا الجهاز');
        }
        return { success: false, pdfGenerated, error: result?.error || 'تعذر فتح واتساب' };
      }
      
      if (pdfGenerated) {
        const successMsg = '📄 تم تجهيز ملف الفاتورة PDF ونسخه تلقائياً للحافظة! اضغط (Ctrl + V) داخل واتساب أو اسحب الملف لإرسال الفاتورة PDF فوراً.';
        if (notifySuccess) {
          notifySuccess(successMsg);
        } else {
          try {
            window.dispatchEvent(new CustomEvent('appNotification', {
              detail: {
                type: 'success',
                title: 'جاهز للإرسال واتساب',
                message: successMsg,
                duration: 6000
              }
            }));
          } catch (_) {}
        }
      } else {
        if (notifySuccess) {
          notifySuccess('تم فتح تطبيق واتساب لاختيار المحادثة وإرسال الفاتورة بنجاح');
        }
      }
      return { success: true, pdfGenerated, method: result?.method };
    }

    // 4. في بيئة المتصفح العادية (Fallback):
    const messageText = buildWhatsAppInvoiceMessage(invoice, storeInfo, options);
    const encodedText = encodeURIComponent(messageText);
    const phoneParam = cleanPhone ? `phone=${cleanPhone}&` : '';
    const desktopProtocolUrl = `whatsapp://send?${phoneParam}text=${encodedText}`;
    const webFallbackUrl = `https://web.whatsapp.com/send?${phoneParam}text=${encodedText}`;

    // نسخ نص الفاتورة للحافظة كإجراء احتياطي في بيئة المتصفح
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(messageText);
      }
    } catch (_) {}

    try {
      const link = document.createElement('a');
      link.href = desktopProtocolUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (_) {}

    setTimeout(() => {
      try { window.open(webFallbackUrl, '_blank'); } catch (_) {}
    }, 400);

    if (notifySuccess) {
      notifySuccess('جاري فتح واتساب لاختيار المحادثة وإرسال الفاتورة');
    }

    return { success: true, pdfGenerated };

  } catch (err) {
    console.error('Error in sendWhatsAppInvoice:', err);
    if (notifyError) {
      notifyError('تعذر فتح واتساب تلقائياً، يرجى المحاولة مرة أخرى.');
    }
    return { success: false, error: err.message };
  }
};

export default {
  formatWhatsAppPhone,
  buildWhatsAppInvoiceMessage,
  buildWhatsAppCoverMessage,
  sendWhatsAppInvoice
};
