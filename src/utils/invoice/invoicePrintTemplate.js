import safeMath from '../safeMath.js';
import { formatDate, formatDateTime, getCurrentDate } from '../dateUtils.js';
import { getInvoicePrintFontSizes } from '../printSettings.js';

/**
 * دالة لتوليد كود HTML الكامل للفاتورة المطبوعة أو المحولة إلى PDF
 * متطابق 100% مع شكل الفاتورة المطبوعة
 */
export const generateInvoiceHtml = (invoice, storeInfo = {}, options = {}) => {
  if (!invoice) return '';

  const { isPdf = false } = options;

  const invoiceId = invoice.invoiceId || invoice.id || 'غير محدد';
  const currentDate = formatDateTime(invoice.date || invoice.timestamp || getCurrentDate());
  const cashierName = invoice.cashier?.username || invoice.cashier || 'المسؤول';
  
  const isReturnInvoice = invoice.type === 'refund' || invoice.type === 'return' || invoice.isReturn === true;

  const paymentMethodText = isReturnInvoice
    ? (invoice.refundMethod === 'deferred' || invoice.paymentMethod === 'deferred' ? '⏳ خصم من مديونية العميل' : '💵 رد نقدي')
    : (invoice.paymentMethod === 'cash' ? '💵 نقدي' : 
      invoice.paymentMethod === 'wallet' ? '📱 محفظة إلكترونية' : 
      invoice.paymentMethod === 'instapay' ? '💳 انستا باي' : 
      invoice.paymentMethod === 'deferred' ? '⏳ آجل' : '💵 نقدي');

  const customerName = invoice.customer?.name || invoice.customerName || 'عميل نقدي';
  const customerPhone = invoice.customer?.phone || invoice.customerPhone || 'غير محدد';
  const itemsArr = Array.isArray(invoice.items) ? invoice.items : [];

  const logoSrc = storeInfo.logo || `${typeof window !== 'undefined' ? window.location.origin : ''}/favicon.svg`;
  const companyName = storeInfo.companyName || storeInfo.storeName || 'الأمين للأدوات الصحية';
  const managerName = storeInfo.managerName || storeInfo.storeDescription || 'محمد أمين';
  const companyPhone = storeInfo.companyPhone || storeInfo.storePhone || '01017856684 | 01200054511 | 01125291815';
  const companyAddress = storeInfo.companyAddress || storeInfo.storeAddress || 'طريق القناطر - الحادثة بجوار ماركت سلسبيل';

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
    newTotalDebt = safeMath.add(previousDebt, invoiceUnpaidAmount);
  }

  const posSettings = (() => {
    try {
      if (typeof localStorage !== 'undefined') {
        return JSON.parse(localStorage.getItem('pos-settings') || '{}');
      }
      return {};
    } catch (_) { return {}; }
  })();

  const showPreviousDebt = options.showPreviousDebt !== undefined
    ? Boolean(options.showPreviousDebt)
    : (invoice.showPreviousDebt !== undefined
      ? Boolean(invoice.showPreviousDebt)
      : (storeInfo.showPreviousDebtOnInvoice !== undefined
        ? Boolean(storeInfo.showPreviousDebtOnInvoice)
        : (posSettings.showPreviousDebtOnInvoice !== undefined
          ? Boolean(posSettings.showPreviousDebtOnInvoice)
          : true)));

  const returnsList = (() => {
    try {
      if (typeof localStorage !== 'undefined') {
        return JSON.parse(localStorage.getItem('returns') || '[]');
      }
      return [];
    } catch (_) { return []; }
  })();
  const invoiceReturns = returnsList.filter(ret => String(ret.refInvoiceId) === String(invoiceId));
  const totalReturnedAmount = invoice.returnedTotal !== undefined 
    ? Number(invoice.returnedTotal || 0) 
    : invoiceReturns.reduce((sum, ret) => sum + (Number(ret.amount) || 0), 0);
  const netInvoiceTotal = invoice.netTotal !== undefined 
    ? Number(invoice.netTotal || 0) 
    : Math.max(0, safeMath.subtract(total, totalReturnedAmount));

  const pf = getInvoicePrintFontSizes();

  return `
    <!DOCTYPE html>
    <html dir="rtl" lang="ar">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>فاتورة بيع - ${invoiceId}</title>
      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=Almarai:wght@300;400;700;800&display=swap" rel="stylesheet">
      <style>
        @page {
          size: ${pf.pageSizeCss};
          margin: 4mm 6mm;
        }
        body {
          font-family: 'Almarai', Arial, "Segoe UI", Tahoma, sans-serif;
          color: #000000;
          background-color: #fff;
          margin: 0;
          padding: 0;
          direction: rtl;
          font-size: ${pf.baseFont}px;
          font-weight: 800;
          line-height: 1.25;
        }
        .invoice-box {
          max-width: 100%;
          margin: 0 auto;
          padding: 0;
        }
        .header-table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 6px;
        }
        .header-table td {
          vertical-align: middle;
          border: none;
          padding: 0;
        }
        .logo {
          max-height: 35px;
          width: auto;
          margin-bottom: 4px;
        }
        .store-title {
          font-size: ${pf.storeTitleFont}px;
          font-weight: 900;
          color: #000000;
          margin-bottom: 2px;
        }
        .store-subtitle {
          font-size: ${pf.storeSubtitleFont}px;
          font-weight: 900;
          color: #000000;
        }
        .details-card {
          background-color: #fff;
          border: 1.5px solid #000000;
          border-radius: 4px;
          padding: 5px 8px;
          box-sizing: border-box;
          margin-bottom: 8px;
        }
        .products-table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 8px;
        }
        .products-table th {
          background-color: #000000 !important;
          color: #ffffff !important;
          border: 1.5px solid #000000;
          padding: 5px 6px;
          font-size: ${pf.tableHeaderFont}px;
          font-weight: 900;
          text-align: right;
        }
        .products-table td {
          border: 1px solid #000000;
          padding: 5px 6px;
          font-size: ${pf.productFont}px;
          font-weight: 900;
          color: #000000;
        }
        .products-table td.product-name-cell {
          font-size: ${pf.productNameFont}px;
          line-height: 1.3;
        }
        .text-center { text-align: center !important; }
        .text-left { text-align: left !important; }
        .summary-table-container {
          width: 100%;
          margin-top: 6px;
        }
        .summary-table {
          width: 275px;
          max-width: 100%;
          margin-right: auto;
          border-collapse: collapse;
        }
        .summary-table td {
          padding: 3px 6px;
          font-size: ${pf.summaryFont}px;
          border: none;
          color: #000000;
          font-weight: 900;
        }
        .summary-table .label {
          color: #000000;
          font-weight: 900;
          text-align: right;
        }
        .summary-table .value {
          color: #000000;
          font-weight: 900;
          text-align: left;
        }
        .summary-table .total-row td {
          border-top: 1.5px solid #000000;
          padding-top: 4px;
          font-size: ${pf.totalRowFont}px;
          font-weight: 900;
        }
        .summary-table .total-row .label {
          color: #000000;
        }
        .summary-table .total-row .value {
          color: #000000;
          font-size: ${pf.totalRowFont}px;
        }
        .master-print-table {
          width: 100%;
          border-collapse: collapse;
          border: none;
        }
        .master-print-table > thead {
          display: table-header-group;
        }
        .master-print-table > tfoot {
          display: table-footer-group;
        }
        .master-print-table > tbody {
          display: table-row-group;
        }
        .master-print-table > thead > tr > td,
        .master-print-table > tfoot > tr > td,
        .master-print-table > tbody > tr > td {
          border: none;
          padding: 0;
        }
        .page-running-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 1.5px solid #000000;
          padding-bottom: 4px;
          margin-bottom: 6px;
          font-size: ${pf.baseFont}px;
          font-weight: 900;
        }
        .page-running-footer {
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-top: 1px dotted #000000;
          padding-top: 3px;
          margin-top: 6px;
          font-size: ${pf.footerFont}px;
          font-weight: 900;
          color: #000000;
        }
        .invoice-badge {
          background-color: #000000;
          color: #ffffff !important;
          padding: 2px 8px;
          border-radius: 3px;
          font-size: ${pf.summaryFont}px;
          font-weight: 900;
        }
        .invoice-number-title {
          font-size: ${pf.invoiceNumberFont}px;
          font-weight: 900;
          color: #000000;
          border: 1.5px solid #000000;
          padding: 1px 12px;
          border-radius: 3px;
          background-color: #ffffff;
        }
        .invoice-date-title {
          font-size: ${pf.baseFont}px;
          font-weight: 900;
          color: #000000;
        }
        .signatures {
          margin-top: 15px;
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          padding: 0 15px;
        }
        .sig-box {
          text-align: center;
          width: 130px;
          font-size: ${pf.footerFont}px;
          color: #000000;
          font-weight: 900;
        }
        .sig-line {
          border-bottom: 1px dotted #000000;
          margin-bottom: 4px;
          height: 15px;
        }
        @media print {
          body {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
            color: #000000 !important;
          }
          * {
            color: #000000 !important;
            font-weight: 900 !important;
          }
          .products-table th,
          .invoice-badge {
            background-color: #000000 !important;
            color: #ffffff !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .master-print-table > thead {
            display: table-header-group !important;
          }
          .master-print-table > tfoot {
            display: table-footer-group !important;
          }
          .products-table tr {
            page-break-inside: avoid;
          }
        }
      </style>
    </head>
    <body>
      <div class="invoice-box">
        <table class="master-print-table">
          <thead>
            <tr>
              <td>
                <div class="page-running-header">
                  <span class="invoice-badge" style="${isReturnInvoice ? 'background-color: #b91c1c !important;' : ''}">${isReturnInvoice ? '🔄 فاتورة مرتجع مبيعات' : 'فاتورة بيع'}</span>
                  <span class="invoice-number-title">${isReturnInvoice ? 'رقم المرتجع: #' + invoiceId : 'رقم الفاتورة: #' + invoiceId}${invoice.refInvoiceId ? ` <span style="font-size: 8px; color: #475569;">(أصل: #${invoice.refInvoiceId})</span>` : ''}</span>
                  <span class="invoice-date-title">التاريخ: ${currentDate}</span>
                </div>
              </td>
            </tr>
          </thead>
          <tfoot>
            <tr>
              <td>
                <div class="page-running-footer">
                  <span>رقم الفاتورة: #${invoiceId}</span>
                  <span>${customerName && customerName !== 'عميل نقدي' && customerName !== 'غير محدد' ? `العميل: ${customerName}` : ''}</span>
                  <span>مؤسسة الأمين للأدوات الصحية</span>
                </div>
              </td>
            </tr>
          </tfoot>
          <tbody>
            <tr>
              <td>
                <table class="header-table">
                  <tr>
                    <td style="text-align: right;">
                      <div class="store-title">${companyName}</div>
                      <div class="store-subtitle">إدارة: ${managerName}</div>
                      <div class="store-subtitle">هاتف: ${companyPhone}</div>
                      <div class="store-subtitle">العنوان: ${companyAddress}</div>
                    </td>
                    <td style="text-align: left; vertical-align: top;">
                      ${storeInfo.logo ? `<img src="${logoSrc}" class="logo" alt="Logo" />` : ''}
                    </td>
                  </tr>
                </table>

                <div class="details-card">
                  <table style="width: 100%; border-collapse: collapse; border: none; font-size: ${pf.baseFont}px; line-height: 1.4;">
                    <tr style="border: none;">
                      <td style="border: none; padding: 2px 0; width: 45%;"><span style="color: #475569; font-weight: 800;">العميل:</span> <strong style="font-size: ${pf.customerNameFont}px;">${customerName}</strong></td>
                      <td style="border: none; padding: 2px 0; width: 25%;">${customerPhone && customerPhone !== 'غير محدد' ? `<span style="color: #475569; font-weight: 800;">الهاتف:</span> <strong>${customerPhone}</strong>` : ''}</td>
                      <td style="border: none; padding: 2px 0; width: 30%; text-align: left;"><span style="color: #475569; font-weight: 800;">${isReturnInvoice ? 'طريقة الرد:' : 'طريقة الدفع:'}</span> <strong>${paymentMethodText}</strong></td>
                    </tr>
                    <tr style="border: none;">
                      <td style="border: none; padding: 2px 0;"><span style="color: #475569; font-weight: 800;">الكاشير:</span> <strong>${cashierName}</strong></td>
                      <td style="border: none; padding: 2px 0;" colspan="2"></td>
                    </tr>
                  </table>
                </div>

                <table class="products-table">
                  <thead>
                    <tr>
                      <th style="width: 6%" class="text-center">م</th>
                      <th>${isReturnInvoice ? 'بيان المنتجات المرتجعة' : 'بيان المنتجات'}</th>
                      <th style="width: 12%" class="text-center">${isReturnInvoice ? 'الكمية المرتجعة' : 'الكمية'}</th>
                      <th style="width: 16%" class="text-center">سعر الوحدة</th>
                      <th style="width: 14%" class="text-center">${isReturnInvoice ? 'الخصم' : 'بعد الخصم'}</th>
                      <th style="width: 18%" class="text-center">${isReturnInvoice ? 'إجمالي المرتجع' : 'الإجمالي'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${itemsArr.map((item, idx) => {
                      const qty = Number(item.quantity || 0);
                      const retQty = Number(item.returnedQuantity || 0);
                      const netQty = Math.max(0, safeMath.subtract(qty, retQty));
                      const unitPrice = Number(item.price || 0);
                      const discPct = Number(item.itemDiscount ?? item.discount ?? 0);
                      const lineGross = safeMath.multiply(unitPrice, qty);
                      const lineDiscAmt = safeMath.calculatePercentage(lineGross, discPct);
                      const lineNet = item.total !== undefined ? Number(item.total) : safeMath.subtract(lineGross, lineDiscAmt);
                      const netUnitPrice = qty > 0 ? safeMath.fromCents(Math.round(safeMath.toCents(lineNet) / qty)) : safeMath.subtract(unitPrice, safeMath.calculatePercentage(unitPrice, discPct));
                      const isAdded = Boolean(item.isAddedItem);
                      const isQtyInc = Boolean(item.isQuantityIncreased && item.originalQuantity !== undefined && qty > item.originalQuantity);

                      return `
                        <tr style="${isAdded ? 'background-color: #f8fafc;' : ''}">
                          <td class="text-center">${idx + 1}</td>
                          <td class="product-name-cell">
                            <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px;">
                              <strong>${item.name || 'منتج غير محدد'}</strong>
                              ${isAdded ? `
                                <span style="display: inline-block; padding: 1px 5px; background-color: #e2e8f0; border: 1px dashed #000; border-radius: 3px; font-size: ${pf.badgeFont}px; font-weight: 900; color: #000;">
                                  + إضافة جديدة
                                </span>
                              ` : ''}
                              ${isQtyInc ? `
                                <span style="display: inline-block; padding: 1px 5px; background-color: #e2e8f0; border: 1px dashed #000; border-radius: 3px; font-size: ${pf.badgeFont}px; font-weight: 900; color: #000;">
                                  (زيادة كمية: كانت ${item.originalQuantity} وأصبحت ${qty})
                                </span>
                              ` : ''}
                              ${retQty > 0 ? `
                                <span style="display: inline-block; padding: 1px 5px; background-color: #fee2e2; border: 1px solid #ef4444; border-radius: 3px; font-size: ${pf.badgeFont}px; font-weight: 900; color: #b91c1c;">
                                  (مسترجع منه: ${retQty} قطعة)
                                </span>
                              ` : ''}
                            </div>
                          </td>
                          <td class="text-center">${retQty > 0 ? `${netQty} <span style="font-size: 7.5px; color: #b91c1c;">(أصل ${qty})</span>` : qty}</td>
                          <td class="text-center">${unitPrice.toLocaleString('en-US')}</td>
                          <td class="text-center">${netUnitPrice.toLocaleString('en-US')}</td>
                          <td class="text-center"><strong>${lineNet.toLocaleString('en-US')}</strong></td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>

                ${(() => {
                  const grossSubtotal = itemsArr.reduce((sum, item) => {
                    const p = Number(item.price || 0);
                    const q = Number(item.quantity || 0);
                    return safeMath.add(sum, safeMath.multiply(p, q));
                  }, 0);
                  const totalItemDiscounts = itemsArr.reduce((sum, item) => {
                    const p = Number(item.price || 0);
                    const q = Number(item.quantity || 0);
                    const discPct = Number(item.itemDiscount ?? item.discount ?? 0);
                    const lineGross = safeMath.multiply(p, q);
                    return safeMath.add(sum, safeMath.calculatePercentage(lineGross, discPct));
                  }, 0);
                  const totalDiscounts = safeMath.add(totalItemDiscounts, discountAmount);

                  const hasDownPayment = invoice.downPayment?.enabled && ((Number(invoice.downPayment?.amount) || 0) > 0 || Number(remainingAmount) > 0);
                  const hasRemaining = hasDownPayment && remainingAmount > 0;
                  const isDeferred = invoice.paymentMethod === 'deferred' 
                    || invoice.paymentMethod === 'آجل' 
                    || (invoice.refundMethod === 'deferred')
                    || hasRemaining;

                  return `
                    <div class="summary-table-container">
                      <table class="summary-table">
                        ${isReturnInvoice ? `
                          <tr class="total-row">
                            <td class="label" style="color: #b91c1c;">إجمالي المبلغ المسترد للعميل:</td>
                            <td class="value" style="color: #b91c1c; font-size: ${pf.totalRowFont}px;">${total.toLocaleString('en-US')} ج.م</td>
                          </tr>
                          ${(isDeferred && previousDebt > 0) ? `
                            <tr style="border-top: 1.5px solid #000000; padding-top: 4px;">
                              <td class="label">حساب العميل قبل المرتجع:</td>
                              <td class="value">${previousDebt.toLocaleString('en-US')} ج.م</td>
                            </tr>
                            <tr style="font-size: ${pf.totalRowFont}px; font-weight: 900; background-color: #f1f5f9;">
                              <td class="label" style="color: #000000;">حساب العميل بعد خصم المرتجع:</td>
                              <td class="value" style="color: #000000; border-bottom: 2px double #000000;">${newTotalDebt.toLocaleString('en-US')} ج.م</td>
                            </tr>
                          ` : ''}
                        ` : `
                          ${hasDownPayment ? `
                            <tr>
                              <td class="label">إجمالي الفاتورة:</td>
                              <td class="value">${total.toLocaleString('en-US')} ج.م</td>
                            </tr>
                            ${taxAmount > 0 ? `
                              <tr>
                                <td class="label">الضريبة المضافة:</td>
                                <td class="value">+${taxAmount.toLocaleString('en-US')} ج.م</td>
                              </tr>
                            ` : ''}
                            ${totalReturnedAmount > 0 ? `
                              <tr style="color: #b91c1c; font-weight: 800;">
                                <td class="label" style="color: #b91c1c;">قيمة المرتجعات:</td>
                                <td class="value" style="color: #b91c1c;">-${totalReturnedAmount.toLocaleString('en-US')} ج.م</td>
                              </tr>
                              <tr style="color: #166534; font-weight: 800; background-color: #f0fdf4;">
                                <td class="label" style="color: #166534;">الصافي بعد المرتجع:</td>
                                <td class="value" style="color: #166534;">${netInvoiceTotal.toLocaleString('en-US')} ج.م</td>
                              </tr>
                            ` : ''}
                            <tr>
                              <td class="label">المدفوع (عربون / نقدياً):</td>
                              <td class="value">${(Number(invoice.downPayment.amount) || 0).toLocaleString('en-US')} ج.م</td>
                            </tr>
                            <tr class="total-row">
                              <td class="label">المتبقي من الفاتورة:</td>
                              <td class="value">${remainingAmount.toLocaleString('en-US')} ج.م</td>
                            </tr>
                          ` : `
                            ${taxAmount > 0 ? `
                              <tr>
                                <td class="label">المجموع قبل الضريبة:</td>
                                <td class="value">${safeMath.subtract(total, taxAmount).toLocaleString('en-US')} ج.م</td>
                              </tr>
                              <tr>
                                <td class="label">الضريبة المضافة:</td>
                                <td class="value">+${taxAmount.toLocaleString('en-US')} ج.م</td>
                              </tr>
                            ` : ''}
                            ${totalReturnedAmount > 0 ? `
                              <tr style="color: #b91c1c; font-weight: 800;">
                                <td class="label" style="color: #b91c1c;">قيمة المرتجعات:</td>
                                <td class="value" style="color: #b91c1c;">-${totalReturnedAmount.toLocaleString('en-US')} ج.م</td>
                              </tr>
                              <tr class="total-row" style="background-color: #f0fdf4;">
                                <td class="label" style="color: #166534;">الصافي بعد المرتجع:</td>
                                <td class="value" style="color: #166534; font-size: ${pf.totalRowFont}px;">${netInvoiceTotal.toLocaleString('en-US')} ج.م</td>
                              </tr>
                            ` : `
                              <tr class="total-row">
                                <td class="label">إجمالي الفاتورة:</td>
                                <td class="value">${total.toLocaleString('en-US')} ج.م</td>
                              </tr>
                            `}
                          `}
                          ${(showPreviousDebt && (previousDebt > 0 || isDeferred)) ? `
                            ${previousDebt > 0 ? `
                              <tr style="border-top: 1.5px solid #000000; padding-top: 4px;">
                                <td class="label">الحساب السابق للعميل:</td>
                                <td class="value">${previousDebt.toLocaleString('en-US')} ج.م</td>
                              </tr>
                            ` : ''}
                            ${(isDeferred && invoiceUnpaidAmount > 0 && !hasDownPayment) ? `
                              <tr>
                                <td class="label">المتبقي من هذه الفاتورة:</td>
                                <td class="value">${invoiceUnpaidAmount.toLocaleString('en-US')} ج.م</td>
                              </tr>
                            ` : ''}
                            <tr style="font-size: ${pf.totalRowFont}px; font-weight: 900; background-color: #f1f5f9;">
                              <td class="label" style="color: #000000;">إجمالي الحساب النهائي المستحق:</td>
                              <td class="value" style="color: #000000; border-bottom: 2px double #000000;">${newTotalDebt.toLocaleString('en-US')} ج.م</td>
                            </tr>
                          ` : (!showPreviousDebt && isDeferred && invoiceUnpaidAmount > 0 && !hasDownPayment ? `
                            <tr>
                              <td class="label">المتبقي من هذه الفاتورة:</td>
                              <td class="value">${invoiceUnpaidAmount.toLocaleString('en-US')} ج.م</td>
                            </tr>
                          ` : '')}
                        `}
                      </table>
                    </div>
                  `;
                })()}

                <div class="signatures">
                  <div class="sig-box">
                    <div class="sig-line"></div>
                    <span>توقيع العميل / المستلم</span>
                  </div>
                  <div style="text-align: center; font-size: 7.5px; font-weight: 800; color: #000000; padding: 0 6px; align-self: flex-end; margin-bottom: 2px;">
                    برمجة وتطوير Elking للبرمجيات - هاتف: 01553448631
                  </div>
                  <div class="sig-box">
                    <div class="sig-line"></div>
                    <span>توقيع الكاشير / المسؤول</span>
                  </div>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      ${!isPdf ? `
        <script>
          window.onload = function() {
            setTimeout(function() {
              window.print();
            }, 300);
          };
        </script>
      ` : ''}
    </body>
    </html>
  `;
};

export default {
  generateInvoiceHtml
};
