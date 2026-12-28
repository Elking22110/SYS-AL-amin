// نظام الطابعة الحرارية المحسن
import { formatDateTime, getCurrentDate } from './dateUtils.js';
import safeMath from './safeMath.js';
import { invoiceEngine } from './invoice/index.js';
import { generatePrintSnapshot } from './invoice/printSnapshot.js';
import { formatMoney, formatQuantity, formatPercentage } from './formatters.js';

class ThermalPrinterManager {
  constructor() {
    this.port = null;
    this.writer = null;
    this.isConnected = false;
    this.printerSettings = {
      // مطابق لإعدادات XP-T80Q في برنامج XPrinter
      baudRate: 19200,
      dataBits: 8,
      stopBits: 1,
      parity: 'none',
      flowControl: 'none'
    };
  }

  // تهيئة الطابعة
  async init() {
    try {
      // التحقق من دعم Web Serial API
      if (!navigator.serial) {
        throw new Error('Web Serial API غير مدعوم في هذا المتصفح');
      }

      // طلب إذن الوصول للطابعة
      this.port = await navigator.serial.requestPort();

      if (!this.port) {
        throw new Error('لم يتم اختيار منفذ الطابعة');
      }

      // محاولة فتح الاتصال بعدة سرعات (توافقية XP-T80Q)
      const baudCandidates = [this.printerSettings.baudRate, 9600, 38400, 115200];
      let opened = false;
      for (const rate of baudCandidates) {
        try {
          await this.port.open({
            baudRate: rate,
            dataBits: this.printerSettings.dataBits,
            stopBits: this.printerSettings.stopBits,
            parity: this.printerSettings.parity,
            flowControl: this.printerSettings.flowControl
          });
          this.printerSettings.baudRate = rate; // حفظ السرعة العاملة
          opened = true;
          break;
        } catch (e) {
          // جرّب السرعة التالية
          try { if (this.port && this.port.readable) { await this.port.close(); } } catch (_) { }
        }
      }
      if (!opened) throw new Error('تعذر فتح منفذ الطابعة بأي سرعة معروفة');

      // الحصول على writer
      this.writer = this.port.writable.getWriter();
      this.isConnected = true;

      console.log('تم الاتصال بالطابعة الحرارية بنجاح');
      return true;
    } catch (error) {
      console.error('خطأ في الاتصال بالطابعة الحرارية:', error);
      this.isConnected = false;

      // إذا كان الخطأ بسبب عدم اختيار المنفذ، لا نرمي الخطأ
      if (error.name === 'NotFoundError' && error.message.includes('No port selected')) {
        console.warn('لم يتم اختيار منفذ الطابعة - سيتم تخطي الطباعة');
        return false;
      }

      throw error;
    }
  }

  // إغلاق الاتصال
  async close() {
    try {
      if (this.writer) {
        this.writer.releaseLock();
        this.writer = null;
      }

      if (this.port) {
        await this.port.close();
        this.port = null;
      }

      this.isConnected = false;
      console.log('تم إغلاق الاتصال بالطابعة');
    } catch (error) {
      console.error('خطأ في إغلاق الاتصال بالطابعة:', error);
    }
  }

  // إرسال أوامر للطابعة
  async sendCommand(command) {
    try {
      if (!this.isConnected || !this.writer) {
        throw new Error('الطابعة غير متصلة');
      }

      const encoder = new TextEncoder();
      const data = encoder.encode(command);
      await this.writer.write(data);

      // انتظار صغير لضمان إرسال البيانات
      await new Promise(resolve => setTimeout(resolve, 100));

    } catch (error) {
      console.error('خطأ في إرسال الأمر للطابعة:', error);
      throw error;
    }
  }

  // إرسال بايتات ثنائية للطابعة (لأوامر ESC/POS)
  async sendBytes(byteArray) {
    try {
      if (!this.isConnected || !this.writer) {
        throw new Error('الطابعة غير متصلة');
      }

      const data = new Uint8Array(byteArray);
      await this.writer.write(data);
      await new Promise(resolve => setTimeout(resolve, 60));
    } catch (error) {
      console.error('خطأ في إرسال البايتات للطابعة:', error);
      throw error;
    }
  }

  // قطع الورق
  async cutPaper() {
    try {
      if (!this.isConnected || !this.writer) {
        throw new Error('الطابعة غير متصلة');
      }

      // مسافات إضافية قبل القطع
      await this.sendCommand('\n\n\n');
      // أوامر القطع الموصى بها لطابعات XPrinter XP-T80Q
      // ترتيب أوامر القطع حسب شائع XPrinter XP-T80Q
      const cutSequences = [
        [0x1B, 0x64, 0x03],          // تغذية 3 أسطر
        [0x1D, 0x56, 0x41, 0x00],    // GS V A 0 – Full cut
        [0x1D, 0x56, 0x41, 0x01],    // GS V A 1 – Partial cut
        [0x1D, 0x56, 0x42, 0x00],    // GS V B 0 – Full cut (بعض الفيرموير)
        [0x1D, 0x56, 0x00],          // GS V 0 – Full cut legacy
        [0x1B, 0x69]                 // ESC i – بديل قديم
      ];

      for (const seq of cutSequences) {
        await this.sendBytes(seq);
      }

      console.log('تم قطع الورق بنجاح');
    } catch (error) {
      console.error('خطأ في قطع الورق:', error);
      throw error;
    }
  }

  // طباعة نص
  async printText(text) {
    try {
      // إعداد الطابعة
      await this.sendCommand('\x1B\x40'); // ESC @ - إعادة تعيين
      await this.sendCommand('\x1B\x61\x01'); // ESC a 1 - محاذاة وسط
      await this.sendCommand('\x1B\x45\x01'); // ESC E 1 - نص عريض

      // إرسال النص
      await this.sendCommand(text);
      await this.sendCommand('\n');

    } catch (error) {
      console.error('خطأ في طباعة النص:', error);
      throw error;
    }
  }

  // طباعة خط
  async printLine(char = '-', length = 48) {
    try {
      const line = char.repeat(length);
      await this.sendCommand(line + '\n');
    } catch (error) {
      console.error('خطأ في طباعة الخط:', error);
      throw error;
    }
  }

  // طباعة إيصال
  async printReceipt(receiptData) {
    try {
      // التحقق من دعم Web Serial API
      if (!navigator.serial) {
        console.warn('Web Serial API غير مدعوم - سيتم تخطي الطباعة');
        return false;
      }

      // التحقق من وجود طابعة متصلة
      const ports = await navigator.serial.getPorts();
      if (ports.length === 0 && !this.isConnected) {
        console.warn('لا توجد طابعة متصلة - سيتم تخطي الطباعة');
        return false;
      }

      if (!this.isConnected) {
        const initResult = await this.init();
        if (!initResult) {
          return false; // تم تخطي الطباعة
        }
      }

      // بدء الإيصال
      await this.sendCommand('\x1B\x40'); // إعادة تعيين
      await this.sendCommand('\x1B\x61\x01'); // محاذاة وسط

      // اسم المتجر
      const storeName = receiptData.storeName || 'الأمين للأدوات الصحية';
      await this.sendCommand('\x1B\x45\x01'); // نص عريض
      await this.sendCommand(storeName + '\n');
      await this.sendCommand('\x1B\x45\x00'); // إلغاء النص العريض

      // إدارة المتجر
      const managerName = receiptData.managerName || receiptData.storeDescription || 'إدارة محمد أمين';
      await this.sendCommand(managerName + '\n');

      // هاتف المتجر
      const phoneList = [receiptData.storePhone1 || receiptData.storePhone, receiptData.storePhone2].filter(Boolean);
      const storePhone = phoneList.length > 0 ? phoneList.join(' | ') : '01017856684 | 01200054511 | 01125291815';
      await this.sendCommand(`الهاتف: ${storePhone}\n`);

      // خط فاصل
      await this.printLine('=', 48);
      await this.sendCommand('\n'); // سطر فارغ

      // التاريخ والوقت
      await this.sendCommand('\x1B\x61\x00'); // محاذاة يسار
      await this.sendCommand(`التاريخ: ${receiptData.date}\n`);

      // رقم الفاتورة
      if (receiptData.invoiceId) {
        await this.sendCommand(`رقم الفاتورة: ${receiptData.invoiceId}\n`);
      }

      // عنوان المتجر
      const storeAddress = receiptData.storeAddress || 'طريق القناطر - الحادثة بجوار ماركت سلسبيل';
      await this.sendCommand(`العنوان: ${storeAddress}\n`);

      await this.sendCommand('\n'); // سطر فارغ
      await this.printLine('-', 48);
      await this.sendCommand('\n'); // سطر فارغ

      // بيانات العميل
      await this.sendCommand('بيانات العميل:\n');
      if (receiptData.customerName) {
        await this.sendCommand(`  الاسم: ${receiptData.customerName}\n`);
      } else {
        await this.sendCommand('  عميل عام\n');
      }
      if (receiptData.customerPhone) {
        await this.sendCommand(`  الهاتف: ${receiptData.customerPhone}\n`);
      }

      // تاريخ الاستلام (إذا كان هناك عربون)
      if (receiptData.deliveryDate) {
        await this.sendCommand(`  تاريخ الاستلام: ${receiptData.deliveryDate}\n`);
      }

      await this.sendCommand('\n'); // سطر فارغ
      await this.printLine('-', 48);
      await this.sendCommand('\n'); // سطر فارغ

      // المنتجات
      await this.sendCommand('المنتجات:\n');
      await this.sendCommand('------------------------------------------\n');
      for (let i = 0; i < receiptData.items.length; i++) {
        const item = receiptData.items[i];
        let name = item.name || 'منتج غير محدد';
        if (item.isAddedItem) {
          name = `${name} [إضافة جديدة]`;
        } else if (item.isQuantityIncreased && item.originalQuantity) {
          name = `${name} [زيادة من ${item.originalQuantity} إلى ${item.quantity}]`;
        }
        const quantity = Number(item.quantity || 0);
        const price = Number(item.price || 0);
        const discPct = Number(item.itemDiscount ?? item.discount ?? item.discountPercentage ?? 0);
        const lineGross = safeMath.multiply(price, quantity);
        const discAmt = safeMath.calculatePercentage(lineGross, discPct);
        const lineNet = item.total !== undefined ? Number(item.total) : safeMath.subtract(lineGross, discAmt);
        const netUnitPrice = quantity > 0 ? safeMath.fromCents(Math.round(safeMath.toCents(lineNet) / quantity)) : safeMath.subtract(price, safeMath.calculatePercentage(price, discPct));

        await this.sendCommand(`${i + 1}. ${name}\n`);
        const discText = discPct !== 0 ? ` | بعد الخصم: ${netUnitPrice.toFixed(2)}` : '';
        const detailsLine = `   ${quantity} × ${price.toFixed(2)}${discText} = ${lineNet.toFixed(2)}\n`;
        await this.sendCommand(detailsLine);
      }

      await this.sendCommand('\n'); // سطر فارغ
      await this.printLine('-', 48);
      await this.sendCommand('\n'); // سطر فارغ

      // ملخص الفاتورة
      const grossSubtotal = (receiptData.items || []).reduce((sum, item) => {
        const p = Number(item.price || 0);
        const q = Number(item.quantity || 0);
        return safeMath.add(sum, safeMath.multiply(p, q));
      }, 0);
      const totalItemDiscounts = (receiptData.items || []).reduce((sum, item) => {
        const p = Number(item.price || 0);
        const q = Number(item.quantity || 0);
        const discPct = Number(item.itemDiscount ?? item.discount ?? item.discountPercentage ?? 0);
        const lineGross = safeMath.multiply(p, q);
        return safeMath.add(sum, safeMath.calculatePercentage(lineGross, discPct));
      }, 0);
      const globalDiscount = Number(receiptData.discount || 0);
      const totalDiscounts = safeMath.add(totalItemDiscounts, globalDiscount);

      await this.sendCommand('ملخص الفاتورة:\n');

      await this.sendCommand(`  إجمالي الفاتورة: ${Number(receiptData.total || 0).toFixed(2)}\n`);

      // الضريبة
      if (receiptData.tax > 0) {
        await this.sendCommand(`  الضريبة: ${Number(receiptData.tax).toFixed(2)}\n`);
      }

      // العربون
      if (receiptData.downPayment > 0) {
        await this.sendCommand(`  المدفوع (عربون): ${Number(receiptData.downPayment).toFixed(2)}\n`);
        await this.sendCommand(`  المبلغ المتبقي: ${Number(receiptData.remaining || 0).toFixed(2)}\n`);
      }

      await this.sendCommand('\n'); // سطر فارغ
      await this.printLine('=', 48);
      await this.sendCommand('\n'); // سطر فارغ

      // الحساب السابق وإجمالي الحساب للعميل
      const prevDebt = Number(receiptData.previousDebt || receiptData.customerPreviousDebt || 0);
      const isDeferred = receiptData.paymentMethod === 'آجل' 
        || receiptData.paymentMethod === 'deferred' 
        || Number(receiptData.remaining || 0) > 0;
      const remainingUnpaid = receiptData.downPayment > 0
        ? Number(receiptData.remaining || 0)
        : (isDeferred ? Number(receiptData.total || 0) : 0);
      const newTotal = Number(receiptData.newTotalDebt || receiptData.customerNewTotalDebt || safeMath.add(prevDebt, remainingUnpaid));

      const showPreviousDebt = receiptData.showPreviousDebt !== undefined
        ? Boolean(receiptData.showPreviousDebt)
        : (this.printerSettings.showPreviousDebtOnInvoice !== undefined
          ? Boolean(this.printerSettings.showPreviousDebtOnInvoice)
          : (() => {
              try {
                const s = JSON.parse(localStorage.getItem('pos-settings') || '{}');
                if (s.showPreviousDebtOnInvoice !== undefined) return Boolean(s.showPreviousDebtOnInvoice);
                const st = JSON.parse(localStorage.getItem('storeInfo') || '{}');
                if (st.showPreviousDebtOnInvoice !== undefined) return Boolean(st.showPreviousDebtOnInvoice);
              } catch (_) {}
              return true;
            })());

      if (showPreviousDebt && (prevDebt > 0 || isDeferred)) {
        if (prevDebt > 0) {
          await this.sendCommand(`  الحساب السابق للعميل: ${prevDebt.toFixed(2)}\n`);
        }
        if (isDeferred && remainingUnpaid > 0) {
          await this.sendCommand(`  المتبقي من الفاتورة: ${remainingUnpaid.toFixed(2)}\n`);
        }
        await this.sendCommand(`  إجمالي الحساب المستحق: ${newTotal.toFixed(2)}\n`);
      } else if (!showPreviousDebt && isDeferred && remainingUnpaid > 0) {
        await this.sendCommand(`  المتبقي من الفاتورة: ${remainingUnpaid.toFixed(2)}\n`);
      }

      await this.sendCommand('\n'); // سطر فارغ
      await this.printLine('-', 48);
      await this.sendCommand('\n'); // سطر فارغ

      // طريقة الدفع
      await this.sendCommand(`طريقة الدفع: ${receiptData.paymentMethod}\n`);

      await this.sendCommand('\n'); // سطر فارغ
      await this.printLine('=', 48);
      await this.sendCommand('\n'); // سطر فارغ

      // رسالة شكر وتذييل ELKING
      await this.sendCommand('\x1B\x61\x01'); // محاذاة وسط
      await this.sendCommand('شكراً لثقتكم - جودة وخدمة مميزة\n');
      await this.sendCommand('تم طباعة الفاتورة بواسطة سيستم ELKING\n');
      await this.sendCommand('01553448631\n');

      // قطع الورق
      await this.cutPaper();

      console.log('تم طباعة الإيصال بنجاح');
      return true;

    } catch (error) {
      console.error('خطأ في طباعة الإيصال:', error);

      // إذا كان الخطأ بسبب عدم اختيار المنفذ، لا نرمي الخطأ
      if (error.name === 'NotFoundError' && error.message.includes('No port selected')) {
        console.warn('لم يتم اختيار منفذ الطابعة - سيتم تخطي الطباعة');
        return false;
      }

      // إعادة تعيين حالة الاتصال
      this.isConnected = false;
      this.port = null;
      this.writer = null;

      throw error;
    }
  }

  // طباعة تقرير
  async printReport(reportData) {
    try {
      if (!this.isConnected) {
        await this.init();
      }

      // بدء التقرير
      await this.sendCommand('\x1B\x40'); // إعادة تعيين
      await this.sendCommand('\x1B\x61\x01'); // محاذاة وسط

      // عنوان التقرير
      await this.sendCommand('\x1B\x45\x01'); // نص عريض
      await this.sendCommand(reportData.title + '\n');
      await this.sendCommand('\x1B\x45\x00'); // إلغاء النص العريض

      // التاريخ
      await this.sendCommand(`التاريخ: ${reportData.date}\n`);
      await this.printLine('=', 32);

      // محتوى التقرير
      for (const line of reportData.content) {
        await this.sendCommand(line + '\n');
      }

      // خط فاصل
      await this.printLine('-', 32);

      // توقيع
      await this.sendCommand('\x1B\x61\x01'); // محاذاة وسط
      await this.sendCommand('تم إنشاء التقرير تلقائياً\n');
      await this.sendCommand('Elking\n');

      // قطع الورق
      await this.cutPaper();

      console.log('تم طباعة التقرير بنجاح');
      return true;

    } catch (error) {
      console.error('خطأ في طباعة التقرير:', error);
      throw error;
    }
  }

  // اختبار الطابعة
  async testPrint() {
    try {
      if (!this.isConnected) {
        await this.init();
      }

      await this.sendCommand('\x1B\x40'); // إعادة تعيين
      await this.sendCommand('\x1B\x61\x01'); // محاذاة وسط
      await this.sendCommand('\x1B\x45\x01'); // نص عريض
      await this.sendCommand('اختبار الطابعة\n');
      await this.sendCommand('\x1B\x45\x00'); // إلغاء النص العريض
      await this.sendCommand('Elking\n');
      await this.printLine('=', 32);
      await this.sendCommand('الوقت: ' + formatDateTime(getCurrentDate()) + '\n');
      await this.sendCommand('الحالة: متصلة بنجاح\n');
      await this.printLine('-', 32);
      await this.sendCommand('تم اختبار الطابعة بنجاح\n');
      await this.sendCommand('\n\n\n');
      await this.sendCommand('\x1D\x56\x00'); // قطع الورق

      console.log('تم اختبار الطابعة بنجاح');
      return true;

    } catch (error) {
      console.error('خطأ في اختبار الطابعة:', error);
      throw error;
    }
  }

  // التحقق من حالة الاتصال
  isPrinterConnected() {
    return this.isConnected && this.port && this.writer;
  }

  // الحصول على إعدادات الطابعة
  getPrinterSettings() {
    return { ...this.printerSettings };
  }

  // تحديث إعدادات الطابعة
  updatePrinterSettings(settings) {
    this.printerSettings = { ...this.printerSettings, ...settings };
  }

  // إعادة الاتصال
  async reconnect() {
    try {
      await this.close();
      await this.init();
      return true;
    } catch (error) {
      console.error('خطأ في إعادة الاتصال:', error);
      throw error;
    }
  }

  // طباعة بدون إذن (محاولة)
  // طباعة فاتورة من كائن الفاتورة المباشرة
  async printInvoice(invoice, options = {}) {
    try {
      const storeInfo = (() => {
        try { return JSON.parse(localStorage.getItem('storeInfo') || '{}'); } catch (_) { return {}; }
      })();
      const snapshot = generatePrintSnapshot(invoice, storeInfo);
      if (options.showPreviousDebt !== undefined) {
        snapshot.showPreviousDebt = options.showPreviousDebt;
      }
      return await this.printReceipt(snapshot);
    } catch (error) {
      console.error('خطأ في طباعة الفاتورة:', error);
      return false;
    }
  }

  async printWithoutPermission(receiptData) {
    try {
      // محاولة استخدام Web Serial API بدون إذن
      const ports = await navigator.serial.getPorts();

      if (ports.length > 0) {
        this.port = ports[0];
        await this.port.open({
          baudRate: this.printerSettings.baudRate,
          dataBits: this.printerSettings.dataBits,
          stopBits: this.printerSettings.stopBits,
          parity: this.printerSettings.parity,
          flowControl: this.printerSettings.flowControl
        });

        this.writer = this.port.writable.getWriter();
        this.isConnected = true;

        // طباعة الإيصال
        await this.printReceipt(receiptData);

        return true;
      } else {
        throw new Error('لا توجد طابعة متصلة');
      }
    } catch (error) {
      console.error('خطأ في الطباعة بدون إذن:', error);
      throw error;
    }
  }
}

// إنشاء مثيل واحد من مدير الطابعة الحرارية
const thermalPrinterManager = new ThermalPrinterManager();

export default thermalPrinterManager;


