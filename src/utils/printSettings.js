// إعدادات حجم خط وورق طباعة الفواتير — مصدر موحّد لـ POS والتقارير وملف العميل والإعدادات

export const DEFAULT_PRINT_FONT_SETTINGS = {
  printProductFontSize: 13, // حجم خط اسم المنتج وبيانات الصف في جدول الفاتورة (كان 9px)
  printInvoiceFontSize: 11, // الحجم العام لباقي نصوص الفاتورة (كان 9.5px)
  paperSize: 'auto'         // حجم الورق (auto = تلقائي حسب الطابعة)
};

export const PRINT_PAPER_SIZES = [
  { value: 'auto', label: 'تلقائي (حسب إعداد الطابعة)', cssSize: 'auto' },
  { value: 'A4', label: 'A4 (ورق عادي كامل — 210×297 مم)', cssSize: 'A4' },
  { value: 'A5', label: 'A5 (نصف ورقة — 148×210 مم)', cssSize: 'A5' },
  { value: 'A6', label: 'A6 (ربع ورقة — 105×148 مم)', cssSize: 'A6' },
  { value: 'B5', label: 'B5 (176×250 مم)', cssSize: 'B5' },
  { value: '80mm', label: '80 مم (رول حراري عريض)', cssSize: '80mm auto' },
  { value: '58mm', label: '58 مم (رول حراري صغير)', cssSize: '58mm auto' },
  { value: 'Letter', label: 'Letter (216×279 مم)', cssSize: 'letter' },
  { value: 'Legal', label: 'Legal (216×356 مم)', cssSize: 'legal' }
];

export const clampPrintFontSize = (val, min, max, fallback) => {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 2) / 2));
};

export function getInvoicePrintFontSizes(overrideSettings = null) {
  let posSettings = {};
  let storeInfo = {};
  if (overrideSettings && typeof overrideSettings === 'object') {
    posSettings = overrideSettings;
  } else {
    try { posSettings = JSON.parse(localStorage.getItem('pos-settings') || '{}') || {}; } catch (_) {}
    try { storeInfo = JSON.parse(localStorage.getItem('storeInfo') || '{}') || {}; } catch (_) {}
  }

  const productFont = clampPrintFontSize(
    posSettings.printProductFontSize ?? storeInfo.printProductFontSize,
    9,
    22,
    DEFAULT_PRINT_FONT_SETTINGS.printProductFontSize
  );
  const baseFont = clampPrintFontSize(
    posSettings.printInvoiceFontSize ?? storeInfo.printInvoiceFontSize,
    8,
    18,
    DEFAULT_PRINT_FONT_SETTINGS.printInvoiceFontSize
  );

  const rawPaperSize = posSettings.paperSize ?? storeInfo.paperSize ?? DEFAULT_PRINT_FONT_SETTINGS.paperSize;
  const matchedPaper = PRINT_PAPER_SIZES.find(p => p.value === rawPaperSize) || PRINT_PAPER_SIZES[0];

  return {
    productFont,                                             // خلايا صف المنتج (الكمية، السعر، بعد الخصم، الإجمالي)
    productNameFont: Number((productFont + 0.5).toFixed(1)), // اسم المنتج نفسه واضح ومميّز
    tableHeaderFont: Math.max(9.5, Number((productFont - 0.5).toFixed(1))), // ترويسة جدول المنتجات
    badgeFont: Math.max(8, Number((productFont - 2.5).toFixed(1))),         // شارة (+ إضافة جديدة / زيادة كمية)
    baseFont,                                                // الخط العام للفاتورة وبيانات العميل
    storeTitleFont: Number((baseFont + 3.5).toFixed(1)),     // اسم المحل
    storeSubtitleFont: Number((baseFont + 0.5).toFixed(1)),  // بيانات الإدارة والهاتف والعنوان
    customerNameFont: Number((baseFont + 1).toFixed(1)),     // اسم العميل
    summaryFont: Number((baseFont + 0.5).toFixed(1)),        // جدول الإجماليات والخصومات
    totalRowFont: Number((baseFont + 2).toFixed(1)),         // صف الإجمالي النهائي
    invoiceNumberFont: Number((baseFont + 2.5).toFixed(1)),  // رقم الفاتورة
    footerFont: Math.max(8, Number((baseFont - 1).toFixed(1))), // التذييل والتوقيعات
    paperSize: matchedPaper.value,
    pageSizeCss: matchedPaper.cssSize
  };
}

export default getInvoicePrintFontSizes;
