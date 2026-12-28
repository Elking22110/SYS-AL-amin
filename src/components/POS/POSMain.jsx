import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../AuthProvider';
import { useNotifications } from '../NotificationSystem';
import ProductGrid from './ProductGrid';
import CartManager from './CartManager';
import PaymentManager from './PaymentManager';
import soundManager from '../../utils/soundManager.js';
import { publish, subscribe, EVENTS } from '../../utils/observerManager';
import errorHandler from '../../utils/errorHandler.js';
import storageOptimizer from '../../utils/storageOptimizer.js';
import { ensureAlwaysOpenShift } from '../../utils/permanentShift.js';
import { getInvoicePrintFontSizes } from '../../utils/printSettings.js';
import { getLocalDateString, formatDateTime, getCurrentDate, formatDateToDDMMYYYY } from '../../utils/dateUtils.js';
import safeMath from '../../utils/safeMath';
import { getNextInvoiceId, getNextReturnId } from '../../utils/sequence';
import thermalPrinterManager from '../../utils/thermalPrinter.js';
import databaseManager from '../../utils/database';
import { invoiceEngine } from '../../utils/invoice/index.js';
import { formatMoney, formatQuantity, formatPercentage, getLocalizedErrorMessage } from '../../utils/formatters.js';
import WhatsAppIcon from '../common/WhatsAppIcon';
import { sendWhatsAppInvoice } from '../../utils/whatsappSender';
import { cleanPhone, isSameCustomer, calculateCustomerTotalAccurateDebt } from '../../utils/customerUtils.js';
import { parseSafeFloat } from '../../utils/keyboardUtils.js';
import { Printer } from 'lucide-react';

const POSMain = () => {
  const { user, logActivity } = useAuth();
  const { notifySuccess, notifyError } = useNotifications();

  // States
  const [selectedCategory, setSelectedCategory] = useState('الكل');
  const [cart, setCart] = useState([]);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [productImages, setProductImages] = useState({});
  const [customerInfo, setCustomerInfo] = useState({ name: '', phone: '' });
  const [downPayment, setDownPayment] = useState({
    enabled: false,
    amount: '',
    deliveryDate: getLocalDateString()
  });
  const [discounts, setDiscounts] = useState({
    percentage: '',
    fixed: '',
    type: 'percentage'
  });
  const [taxes, setTaxes] = useState(() => {
    const savedStoreInfo = storageOptimizer.get('storeInfo', {});
    return {
      vat: savedStoreInfo.taxRate || 15,
      enabled: savedStoreInfo.taxEnabled === true,
      name: savedStoreInfo.taxName || 'ضريبة القيمة المضافة'
    };
  });
  const [activeShift, setActiveShift] = useState(null);
  const [showInvoiceSummary, setShowInvoiceSummary] = useState(false);
  const getDefaultShowPreviousDebt = useCallback(() => {
    try {
      const savedStore = JSON.parse(localStorage.getItem('storeInfo') || '{}');
      const savedPosSettings = JSON.parse(localStorage.getItem('pos-settings') || '{}');
      return savedStore.showPreviousDebtOnInvoice ?? savedPosSettings.showPreviousDebtOnInvoice ?? true;
    } catch (_) {
      return true;
    }
  }, []);
  const [showPreviousDebtInPrint, setShowPreviousDebtInPrint] = useState(getDefaultShowPreviousDebt);
  const [invoiceData, setInvoiceData] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [isReturnMode, setIsReturnMode] = useState(false);
  const [lastAddedTrigger, setLastAddedTrigger] = useState(null);
  // نوافذ الخصم والضريبة - على مستوى POSMain لتجنب تقييد overflow
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [showTaxModal, setShowTaxModal] = useState(false);

  // Multi-stage pricing states
  const [colorModalProduct, setColorModalProduct] = useState(null);
  const [selectedColorCount, setSelectedColorCount] = useState(1);
  const [needsCutting, setNeedsCutting] = useState(false);
  const [eklashy, setEklashy] = useState({ enabled: false, length: '', width: '', count: '' });
  // Mobile POS tab: 'products' | 'cart'
  const [mobileTab, setMobileTab] = useState('products');

  // Stage 4 states
  const [availableSupplies, setAvailableSupplies] = useState([]);
  const [rawSupplyQuantity, setRawSupplyQuantity] = useState('');
  const [netSoldQuantity, setNetSoldQuantity] = useState('1');

  // إعداد معالج الأخطاء
  useEffect(() => {
    errorHandler.setNotificationCallback((message, type) => {
      if (type === 'error') {
        notifyError('خطأ', message);
      } else if (type === 'warning') {
        notifyError('تحذير', message);
      } else {
        notifySuccess('معلومة', message);
      }
    });
    return () => {
      errorHandler.setNotificationCallback(null);
    };
  }, [notifySuccess, notifyError]);

  const location = useLocation();

  // استقبال التحويل من الصفحات الأخرى (مثل كشف حساب العميل أو التقارير)
  useEffect(() => {
    if (location.state) {
      if (location.state.returnMode) {
        setIsReturnMode(true);
        soundManager.play('openWindow');
      }
      if (location.state.selectedCustomer) {
        const c = location.state.selectedCustomer;
        setCustomerInfo({
          id: c.id,
          name: c.name || '',
          phone: c.phone || '',
          type: c.type || 'عميل عادي',
          debt: Number(c.debt) || 0
        });
      }
      // تنظيف الحالة حتى لا تتكرر عند إعادة التحميل
      window.history.replaceState({}, document.title);
    }
  }, [location.state]);

  // تحميل الوردية النشطة (مفتوحة دائماً تلقائياً)
  useEffect(() => {
    const loadActiveShift = () => {
      try {
        storageOptimizer.clearCache('activeShift');
        const shift = ensureAlwaysOpenShift({ persist: true });
        setActiveShift(shift);
      } catch (error) {
        errorHandler.handleError(error, 'Load Active Shift', 'medium');
      }
    };

    loadActiveShift();
    // ضمان استمرار الوردية مفتوحة دائماً عند أي حدث تحديث
    const onStarted = () => loadActiveShift();
    const onEnded = () => loadActiveShift();
    const handleShiftSync = (e) => {
      const target = e?.detail?.table || e?.detail?.type || e?.key;
      if (!target || target === 'shifts' || target === 'active_shift' || target === 'activeShift') {
        loadActiveShift();
      }
    };

    window.addEventListener('shiftStarted', onStarted);
    window.addEventListener('shiftEnded', onEnded);
    window.addEventListener('realtimeDataUpdate', handleShiftSync);
    window.addEventListener('dataUpdated', handleShiftSync);
    window.addEventListener('storage', handleShiftSync);
    const unsubscribeShift = typeof subscribe === 'function' ? subscribe(EVENTS.SHIFTS_CHANGED, loadActiveShift) : null;

    return () => {
      window.removeEventListener('shiftStarted', onStarted);
      window.removeEventListener('shiftEnded', onEnded);
      window.removeEventListener('realtimeDataUpdate', handleShiftSync);
      window.removeEventListener('dataUpdated', handleShiftSync);
      window.removeEventListener('storage', handleShiftSync);
      if (typeof unsubscribeShift === 'function') unsubscribeShift();
    };
  }, []);

  // تحميل المنتجات والفئات والاشتراك في تحديثهما
  useEffect(() => {
    const reloadProducts = () => {
      try {
        storageOptimizer.clearCache('products');
        const saved = JSON.parse(localStorage.getItem('products') || '[]');
        setProducts(saved);
      } catch (_) { }
    };
    const reloadCategories = () => {
      try {
        storageOptimizer.clearCache('productCategories');
        storageOptimizer.clearCache('categories');
        const saved = JSON.parse(localStorage.getItem('productCategories') || '[]');
        setCategories(saved);
      } catch (_) { }
    };

    // تحميل أولي
    reloadProducts();
    reloadCategories();

    // الاشتراك في تغييرات المنتجات والفئات
    const handleRealtimeCatalog = (e) => {
      const target = e?.detail?.table || e?.detail?.type || e?.key;
      if (!target || target === 'products') reloadProducts();
      if (!target || target === 'categories' || target === 'productCategories') reloadCategories();
    };

    window.addEventListener('realtimeDataUpdate', handleRealtimeCatalog);
    window.addEventListener('dataUpdated', handleRealtimeCatalog);
    window.addEventListener('databaseSyncTrigger', handleRealtimeCatalog);
    window.addEventListener('storage', handleRealtimeCatalog);
    window.addEventListener('productsUpdated', reloadProducts);

    const unsubProducts = typeof subscribe === 'function' ? subscribe(EVENTS.PRODUCTS_CHANGED, reloadProducts) : null;
    const unsubCategories = typeof subscribe === 'function' ? subscribe(EVENTS.CATEGORIES_CHANGED, reloadCategories) : null;

    return () => {
      window.removeEventListener('realtimeDataUpdate', handleRealtimeCatalog);
      window.removeEventListener('dataUpdated', handleRealtimeCatalog);
      window.removeEventListener('databaseSyncTrigger', handleRealtimeCatalog);
      window.removeEventListener('storage', handleRealtimeCatalog);
      window.removeEventListener('productsUpdated', reloadProducts);
      if (typeof unsubProducts === 'function') unsubProducts();
      if (typeof unsubCategories === 'function') unsubCategories();
    };
  }, []);

  // حساب الإجمالي الفرعي مع خصومات الأصناف الفردية
  const calcSubtotalWithItemDiscounts = (cartItems) => {
    return (cartItems || cart).reduce((sum, item) => {
      const linePrice = safeMath.multiply(item.price, item.quantity);
      const itemDiscPct = Number(item.itemDiscount) || 0;
      const itemDiscAmt = safeMath.multiply(linePrice, itemDiscPct / 100);
      return safeMath.add(sum, safeMath.subtract(linePrice, itemDiscAmt));
    }, 0);
  };

  // حسابات محسنة بالأداء
  const calculateTotal = () => {
    const subtotal = calcSubtotalWithItemDiscounts();

    // حساب الخصم الكلي (على المجموع بعد خصومات الأصناف)
    const discountAmount = discounts.type === 'fixed'
      ? Number(discounts.fixed) || 0
      : safeMath.calculatePercentage(subtotal, parseSafeFloat(discounts.percentage) || 0);

    // حساب الضريبة (على المبلغ بعد الخصم، بحد أدنى 0 لمنع ضريبة سالبة)
    const taxableAmount = Math.max(0, safeMath.subtract(subtotal, discountAmount));
    const taxAmount = taxes.enabled ? safeMath.calculatePercentage(taxableAmount, taxes.vat || 0) : 0;

    const finalTotal = safeMath.add(taxableAmount, taxAmount);
    return Math.max(0, finalTotal);
  };

  const calculateSubtotal = () => {
    return calcSubtotalWithItemDiscounts();
  };

  const getTotal = useMemo(() => calculateTotal(), [cart, discounts, taxes]);

  const getRemainingAmount = useMemo(() => {
    const downPaymentAmount = downPayment.enabled ? parseSafeFloat(downPayment.amount) || 0 : 0;
    return safeMath.subtract(getTotal, downPaymentAmount);
  }, [getTotal, downPayment]);

  // حساب مبلغ الخصم (على المجموع بعد خصومات الأصناف ليتطابق مع calculateTotal)
  const getDiscountAmount = useMemo(() => {
    const subtotal = calcSubtotalWithItemDiscounts();
    if (discounts.type === 'fixed') {
      return Math.max(0, Number(discounts.fixed) || 0);
    } else {
      const percentage = parseSafeFloat(discounts.percentage) || 0;
      return safeMath.calculatePercentage(subtotal, percentage);
    }
  }, [cart, discounts]);

  // حساب مبلغ الضريبة (على المجموع بعد خصومات الأصناف والخصم الكلي)
  const getTaxAmount = useMemo(() => {
    if (!taxes.enabled) return 0;
    const subtotal = calcSubtotalWithItemDiscounts();
    const taxableAmount = Math.max(0, safeMath.subtract(subtotal, getDiscountAmount));
    return safeMath.calculatePercentage(taxableAmount, taxes.vat || 0);
  }, [cart, getDiscountAmount, taxes]);

  const addToCart = useCallback((product) => {
    soundManager.play('addProduct');

    setCart(prevCart => {
      const existingItem = prevCart.find(item => item.id === product.id);
      if (existingItem) {
        return prevCart.map(item =>
          item.id === product.id
            ? { ...item, quantity: Number(item.quantity || 0) + 1 }
            : item
        );
      }
      return [
        ...prevCart,
        {
          ...product,
          price: Number(product.price) || 0,
          quantity: 1
        }
      ];
    });
    setLastAddedTrigger({ id: String(product.id), time: Date.now() });
  }, []);

  // دوال إدارة السلة محسنة
  const handleProductSelect = useCallback((product) => {
    addToCart(product);
  }, [addToCart]);

  const removeFromCart = useCallback((id) => {
    soundManager.play('removeProduct');
    setCart(prevCart => prevCart.filter(item => item.id !== id));
    try { publish(EVENTS.POS_CART_CHANGED, { type: 'remove', id }); } catch (_) { }
  }, []);

  const updateQuantity = useCallback((id, newQuantity) => {
    if (newQuantity <= 0) {
      removeFromCart(id);
    } else {
      setCart(prevCart => prevCart.map(item =>
        item.id === id ? { ...item, quantity: Number(newQuantity) || 0 } : item
      ));
    }
  }, [removeFromCart]);

  // تحديث طريقة الدفع
  const handlePaymentMethodChange = useCallback((method) => {
    setPaymentMethod(method);
  }, []);

  // إتمام البيع
  const confirmSale = useCallback(async (method) => {
    try {
      const currentShift = (activeShift && activeShift.status === 'active')
        ? activeShift
        : ensureAlwaysOpenShift({ persist: true });
      if (!activeShift || activeShift.status !== 'active') {
        setActiveShift(currentShift);
      }

      if (cart.length === 0) {
        notifyError('خطأ في البيع', 'السلة فارغة');
        return;
      }

      // التحقق من المخزون فقط إذا كان مفعلاً من الإعدادات
      try {
        const inventoryEnabled = false; // Disabled completely as requested by the user
        if (inventoryEnabled) {
          const productsMap = new Map(products.map(p => [p.id, p]));
          const outOfStock = cart.find(it => {
            const p = productsMap.get(it.id);
            return p && Number(p.stock || 0) <= 0;
          });
          if (outOfStock) {
            notifyError('نفاد المخزون', `المنتج "${outOfStock.name}" غير متوفر في المخزون (0). أزل المنتج أو زوّد المخزون.`);
            return;
          }
        }
      } catch (_) { }

      // التحقق من بيانات العميل (مطلوب في المبيعات وفي مرتجع خصم المديونية؛ اختياري في المرتجع النقدي المباشر)
      if ((!isReturnMode || method === 'deferred') && (!customerInfo.phone || customerInfo.phone.trim() === '')) {
        notifyError('بيانات العميل', 'رقم الهاتف مطلوب لإتمام الفاتورة');
        return;
      }

      // التحقق من صحة العربون (في وضع البيع العادي فقط وليس في المرتجعات)
      if (!isReturnMode && downPayment.enabled) {
        const dpAmount = parseSafeFloat(downPayment.amount);
        if (!dpAmount || dpAmount <= 0) {
          notifyError('خطأ في العربون', 'يرجى إدخال مبلغ العربون');
          return;
        }

        if (dpAmount >= getTotal) {
          notifyError('خطأ في العربون', 'مبلغ العربون يجب أن يكون أقل من إجمالي الفاتورة');
          return;
        }

        if (!downPayment.deliveryDate) {
          notifyError('خطأ في التاريخ', 'يرجى اختيار تاريخ الاستلام');
          return;
        }
      }

      // ── معالجة وضع فاتورة المرتجع ──
      if (isReturnMode) {
        if (cart.length === 0) {
          notifyError('السلة فارغة', 'يرجى إضافة أصناف لإتمام فاتورة المرتجع');
          return;
        }

        const returnTotal = getTotal;
        const returnInvoiceId = getNextReturnId();

        // العميل والتحقق من المديونية
        let finalCustomer = null;
        let prevDebt = 0;
        let newDebt = 0;
        let debtDeducted = 0;
        let cashRefundFromDrawer = 0;

        const hasCustomerName = customerInfo.name && customerInfo.name.trim() !== '' && customerInfo.name !== 'عميل نقدي' && customerInfo.name !== 'غير محدد';
        const hasCustomerPhone = customerInfo.phone && customerInfo.phone.trim() !== '';

        if (hasCustomerName || hasCustomerPhone) {
          const savedCustomers = JSON.parse(localStorage.getItem('customers') || '[]');
          const custId = customerInfo.id ? String(customerInfo.id) : null;
          const phoneTrimmed = hasCustomerPhone ? customerInfo.phone.trim() : '';
          const nameTrimmed = hasCustomerName ? customerInfo.name.trim() : '';

          const existingCustIndex = savedCustomers.findIndex(c => isSameCustomer(c, customerInfo));

          if (existingCustIndex !== -1) {
            finalCustomer = savedCustomers[existingCustIndex];
            prevDebt = Number(finalCustomer.debt || 0);
          }
        }

        // ── التحقق الدقيق من حالات الأخطاء عند الخصم من الحساب ──
        if (method === 'deferred') {
          if (!finalCustomer) {
            notifyError('العميل غير محدد', 'لا يمكن الخصم من الحساب لعميل نقدي أو غير مسجل. يرجى اختيار عميل مسجل من القائمة أولاً أو اختيار "رد نقدي (كاش)".');
            return;
          }

          if (prevDebt <= 0) {
            notifyError('لا توجد مديونية للخصم منها', `العميل "${finalCustomer.name}" ليس عليه أي مديونية سابقة (المديونية: 0 ج.م). الحساب خالص، يرجى اختيار "رد نقدي (كاش)".`);
            return;
          }

          // إذا كانت مديونية العميل أكبر من أو تساوي قيمة المرتجع
          if (prevDebt >= returnTotal) {
            debtDeducted = returnTotal;
            cashRefundFromDrawer = 0;
            newDebt = safeMath.subtract(prevDebt, returnTotal);
          } else {
            // مديونية العميل أقل من قيمة المرتجع (تسوية مركبة: تصفية المديونية بالكامل + رد الفارق نقداً من الدرج)
            debtDeducted = prevDebt;
            cashRefundFromDrawer = safeMath.subtract(returnTotal, prevDebt);
            newDebt = 0;
          }

          // تحديث بيانات العميل وحفظها
          const savedCustomers = JSON.parse(localStorage.getItem('customers') || '[]');
          const custIdx = savedCustomers.findIndex(c => String(c.id) === String(finalCustomer.id));
          finalCustomer = {
            ...finalCustomer,
            debt: newDebt,
            totalSpent: Math.max(0, safeMath.subtract(finalCustomer.totalSpent || 0, returnTotal)),
            lastVisit: getCurrentDate().split('T')[0]
          };
          if (custIdx !== -1) {
            savedCustomers[custIdx] = finalCustomer;
          } else {
            savedCustomers.push(finalCustomer);
          }
          localStorage.setItem('customers', JSON.stringify(savedCustomers));
          try { databaseManager.update('customers', finalCustomer).catch(() => {}); } catch (_) {}
          try { publish(EVENTS.CUSTOMERS_CHANGED, { type: 'update', customer: finalCustomer, customers: savedCustomers }); } catch (_) {}
        } else {
          // طريقة الرد نقدي (كاش) بالكامل
          cashRefundFromDrawer = returnTotal;
          newDebt = prevDebt;
          if (finalCustomer) {
            // تحديث إجمالي مشتريات العميل فقط دون المساس بمديونيته
            const savedCustomers = JSON.parse(localStorage.getItem('customers') || '[]');
            const custIdx = savedCustomers.findIndex(c => String(c.id) === String(finalCustomer.id));
            finalCustomer = {
              ...finalCustomer,
              totalSpent: Math.max(0, safeMath.subtract(finalCustomer.totalSpent || 0, returnTotal)),
              lastVisit: getCurrentDate().split('T')[0]
            };
            if (custIdx !== -1) {
              savedCustomers[custIdx] = finalCustomer;
              localStorage.setItem('customers', JSON.stringify(savedCustomers));
              try { databaseManager.update('customers', finalCustomer).catch(() => {}); } catch (_) {}
            }
          }
        }

        // 1. إعادة الكميات إلى المخزن (+Stock)
        const updatedProducts = products.map(prod => {
          const cartItem = cart.find(ci => ci.id === prod.id);
          if (cartItem) {
            return {
              ...prod,
              stock: safeMath.add(Number(prod.stock || 0), Number(cartItem.quantity || 0))
            };
          }
          return prod;
        });
        setProducts(updatedProducts);
        storageOptimizer.setImmediate('products', updatedProducts);
        try { window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'products' } })); } catch (_) {}

        // 2. تسجيل حركات المرتجع في سجل المرتجعات (مع احترام خصم كل صنف)
        const computeReturnLine = (item) => {
          const qty = Number(item.quantity || 0);
          const unitPrice = Number(item.price || 0);
          const itemDiscPct = Number(item.itemDiscount || 0);
          const lineGross = safeMath.multiply(unitPrice, qty);
          const lineDiscAmt = safeMath.multiply(lineGross, itemDiscPct / 100);
          const lineNet = item.total !== undefined ? Number(item.total) : safeMath.subtract(lineGross, lineDiscAmt);
          const netUnitPrice = qty > 0 ? safeMath.fromCents(Math.round(safeMath.toCents(lineNet) / qty)) : unitPrice;
          return { qty, unitPrice, itemDiscPct, lineNet, netUnitPrice };
        };

        const returnEntries = cart.map(item => {
          const line = computeReturnLine(item);
          return {
            id: `RET_${Date.now()}_${item.id}_${Math.random().toString(36).substr(2, 6)}`,
            timestamp: getCurrentDate(),
            date: getCurrentDate(),
            refInvoiceId: returnInvoiceId,
            customer: finalCustomer || { name: customerInfo.name || 'عميل نقدي', phone: customerInfo.phone || '' },
            item: {
              id: item.id,
              name: item.name,
              quantity: line.qty,
              unitPrice: line.unitPrice,
              itemDiscount: line.itemDiscPct,
              netUnitPrice: line.netUnitPrice
            },
            amount: line.lineNet,
            shiftId: currentShift?.id || null
          };
        });

        try {
          const existingReturns = JSON.parse(localStorage.getItem('returns') || '[]');
          localStorage.setItem('returns', JSON.stringify([...existingReturns, ...returnEntries]));
          for (const ret of returnEntries) {
            databaseManager.add('returns', ret).catch(() => {});
          }
        } catch (_) {}

        // 3. تحديث الوردية بشكل فوري (متزامن)
        if (currentShift) {
          const updatedShift = {
            ...currentShift,
            returns: [...(currentShift.returns || []), ...returnEntries],
            totalRefunds: safeMath.add(currentShift.totalRefunds || 0, cashRefundFromDrawer),
            lastActivity: getCurrentDate(),
            updated_at: new Date().toISOString()
          };
          setActiveShift(updatedShift);
          storageOptimizer.setImmediate('activeShift', updatedShift);
          try { localStorage.setItem('activeShift', JSON.stringify(updatedShift)); } catch (_) {}
          try { window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'shift' } })); } catch (_) {}
        }

        // 4. إنشاء فاتورة المرتجع وحفظها في المبيعات
        const returnSale = {
          id: returnInvoiceId,
          invoiceId: returnInvoiceId,
          type: 'return',
          isReturn: true,
          date: getCurrentDate(),
          timestamp: getCurrentDate(),
          items: cart.map(item => {
            const line = computeReturnLine(item);
            return {
              id: item.id,
              name: item.name,
              price: line.unitPrice,
              quantity: line.qty,
              itemDiscount: line.itemDiscPct,
              total: line.lineNet
            };
          }),
          total: returnTotal,
          subtotal: calcSubtotalWithItemDiscounts(),
          discountAmount: getDiscountAmount,
          taxAmount: getTaxAmount,
          paymentMethod: method === 'deferred' ? 'debt_reduction' : method,
          refundMethod: method === 'deferred' ? 'debt_reduction' : method,
          paymentStatus: 'refunded',
          cashier: user?.username || 'المسؤول',
          shiftId: currentShift?.id || null,
          customer: finalCustomer || { name: customerInfo.name || 'عميل نقدي', phone: customerInfo.phone || '' },
          settlementMethod: method === 'deferred'
            ? (cashRefundFromDrawer > 0 
                ? `خصم مديونية (${debtDeducted.toLocaleString('en-US')} ج.م) + رد نقدي (${cashRefundFromDrawer.toLocaleString('en-US')} ج.م)`
                : 'خصم من مديونية العميل')
            : 'رد نقدي (كاش)',
          debtDeducted,
          cashRefunded: cashRefundFromDrawer,
          customerPreviousDebt: prevDebt,
          customerNewTotalDebt: newDebt
        };

        const existingSales = storageOptimizer.get('sales', []);

        // إذا كان هناك خصم من مديونية العميل، نوزع الخصم فوراً على فواتير الشراء غير المسددة للعميل
        if (method === 'deferred' && debtDeducted > 0 && finalCustomer) {
          let remainingToDistribute = debtDeducted;
          const cleanPhone = (p) => p ? p.toString().trim().replace(/[\s\-\(\)\+]/g, '') : '';
          const custPhoneClean = cleanPhone(finalCustomer.phone);
          const custIdStr = String(finalCustomer.id);
          const custNameClean = (finalCustomer.name || '').trim().toLowerCase();

          const getInvRem = (inv) => {
            if (!inv) return 0;
            if (inv.isReturn || inv.type === 'return' || String(inv.id).startsWith('RET-') || String(inv.invoiceId).startsWith('RET-')) return 0;
            if (inv.downPayment?.enabled) {
              return inv.downPayment.remaining !== undefined ? Number(inv.downPayment.remaining) : Math.max(0, safeMath.subtract(inv.total || 0, inv.downPayment.amount || 0));
            }
            if (inv.paymentStatus === 'complete' && inv.downPayment && inv.downPayment.enabled === false &&
                inv.downPayment.remaining !== undefined && Number(inv.downPayment.remaining) <= 0) {
              return 0; // فاتورة مسددة بالكامل
            }
            if (inv.paymentMethod === 'deferred' || inv.paymentStatus === 'partial') {
              const stlSum = (inv.settlements || []).reduce((s, x) => s + (Number(x.amount) || 0), 0) + (inv.settlement ? Number(inv.settlement.amount) || 0 : 0);
              let baseTotal = Number(inv.total || 0);
              if (inv.returnedTotal && !inv.settlements?.some(st => st.type === 'return_credit')) {
                baseTotal = Math.max(0, safeMath.subtract(baseTotal, Number(inv.returnedTotal || 0)));
              }
              return Math.max(0, safeMath.subtract(baseTotal, stlSum));
            }
            if (inv.remaining !== undefined && Number(inv.remaining) > 0) return Number(inv.remaining);
            return 0;
          };

          const custInvoices = existingSales.filter(s => isSameCustomer(s, finalCustomer))
            .sort((a, b) => new Date(a.date || a.timestamp).getTime() - new Date(b.date || b.timestamp).getTime());

          custInvoices.forEach(inv => {
            if (remainingToDistribute <= 0) return;
            const invRem = getInvRem(inv);
            if (invRem <= 0) return;
            const payOnInv = Math.min(invRem, remainingToDistribute);
            const newInvRem = Math.max(0, safeMath.subtract(invRem, payOnInv));
            const isComplete = newInvRem <= 0;

            const stlEntry = {
              id: `SET-RET-${returnInvoiceId}`,
              returnInvoiceId: returnInvoiceId,
              date: getCurrentDate(),
              timestamp: getCurrentDate(),
              amount: payOnInv,
              method: 'debt_reduction',
              type: 'return_credit',
              note: `خصم مرتجع #${returnInvoiceId}`
            };

            const sIdx = existingSales.findIndex(s => String(s.id) === String(inv.id));
            if (sIdx !== -1) {
              existingSales[sIdx] = {
                ...existingSales[sIdx],
                settlements: [...(existingSales[sIdx].settlements || []), ...(existingSales[sIdx].settlement ? [existingSales[sIdx].settlement] : []), stlEntry],
                settlement: undefined,
                downPayment: {
                  ...existingSales[sIdx].downPayment,
                  remaining: newInvRem,
                  enabled: !isComplete
                },
                paymentStatus: isComplete ? 'complete' : 'partial'
              };
              databaseManager.update('sales', existingSales[sIdx]).catch(() => {});
            }

            remainingToDistribute = safeMath.subtract(remainingToDistribute, payOnInv);
          });
        }

        const updatedSales = [...existingSales, returnSale];
        storageOptimizer.setImmediate('sales', updatedSales);
        try { localStorage.setItem('sales', JSON.stringify(updatedSales)); } catch (_) { }
        try { databaseManager.add('sales', returnSale).catch(() => databaseManager.update('sales', returnSale).catch(() => {})); } catch (_) { }
        try { publish && EVENTS && publish(EVENTS.INVOICES_CHANGED, { invoice: returnSale, type: 'create' }); } catch (_) { }
        try { window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'sales' } })); } catch (_) {}

        // 5. عرض ملخص فاتورة المرتجع للطباعة والواتساب
        setInvoiceData(returnSale);
        setShowInvoiceSummary(true);
        soundManager.play('success');

        // إعادة تعيين الحقول
        setCart([]);
        setCustomerInfo({ name: '', phone: '' });
        setDownPayment({ enabled: false, amount: '', deliveryDate: getLocalDateString() });
        setDiscounts({ percentage: '', fixed: '', type: 'percentage' });
        setIsReturnMode(false);

        if (method === 'deferred') {
          if (cashRefundFromDrawer > 0) {
            notifySuccess('تم إصدار فاتورة المرتجع', `تم تصفية مديونية العميل بالكامل (${debtDeducted.toLocaleString('en-US')} ج.م) وصرف الفارق (${cashRefundFromDrawer.toLocaleString('en-US')} ج.م) كاش من الدرج.`);
          } else {
            notifySuccess('تم إصدار فاتورة المرتجع', `تم خصم ${debtDeducted.toLocaleString('en-US')} ج.م من حساب العميل. المديونية المتبقية عليه: ${newDebt.toLocaleString('en-US')} ج.م.`);
          }
        } else {
          notifySuccess('تم إصدار فاتورة المرتجع', `تم إتمام المرتجع وصرف مبلغ ${returnTotal.toLocaleString('en-US')} ج.م نقداً من الدرج للعميل.`);
        }
        return;
      }

      // إنشاء الفاتورة العادية
      const invoiceId = getNextInvoiceId();
      // Calculate snapshot values using safeMath (including per-item discounts)
      const subtotalForSale = cart.reduce((sum, item) => {
        const linePrice = safeMath.multiply(item.price, item.quantity);
        const itemDiscPct = Number(item.itemDiscount) || 0;
        const itemDiscAmt = safeMath.multiply(linePrice, itemDiscPct / 100);
        return safeMath.add(sum, safeMath.subtract(linePrice, itemDiscAmt));
      }, 0);

      const discountAmountForSale = discounts.type === 'fixed'
        ? (Number(discounts.fixed) || 0)
        : safeMath.calculatePercentage(subtotalForSale, parseFloat(discounts.percentage) || 0);

      const taxableAmountForSale = Math.max(0, safeMath.subtract(subtotalForSale, discountAmountForSale));
      const taxAmountForSale = taxes.enabled
        ? safeMath.calculatePercentage(taxableAmountForSale, taxes.vat || 0)
        : 0;

      const totalForSale = Math.max(0, safeMath.add(safeMath.subtract(subtotalForSale, discountAmountForSale), taxAmountForSale));

      // تحديث مديونية وبيانات العميل أولاً للحصول على معرف العميل الفريد
      let finalCustomer = null;
      let addedDebt = 0;
      let initialDebt = 0;
      let newCustomerTotalDebt = 0;

      try {
        const hasCustomerName = customerInfo.name && customerInfo.name.trim() !== '';
        const hasCustomerPhone = customerInfo.phone && customerInfo.phone.trim() !== '';

        if (hasCustomerName || hasCustomerPhone) {
          const savedCustomers = JSON.parse(localStorage.getItem('customers') || '[]');
          const phoneTrimmed = hasCustomerPhone ? customerInfo.phone.trim() : '';
          const nameTrimmed = hasCustomerName ? customerInfo.name.trim() : '';

          const existingCustIndex = savedCustomers.findIndex(c => isSameCustomer(c, customerInfo));
          const allSales = storageOptimizer.get('sales', JSON.parse(localStorage.getItem('sales') || '[]'));
          const liveDebtBeforeSale = existingCustIndex !== -1 
            ? calculateCustomerTotalAccurateDebt(savedCustomers[existingCustIndex], allSales)
            : calculateCustomerTotalAccurateDebt(customerInfo, allSales);
          initialDebt = liveDebtBeforeSale > 0 
            ? liveDebtBeforeSale 
            : (existingCustIndex !== -1 ? Number(savedCustomers[existingCustIndex].debt || 0) : Number(customerInfo.debt || 0));

          if (method === 'deferred' || downPayment.enabled) {
            const paidNow = downPayment.enabled ? (parseSafeFloat(downPayment.amount) || 0) : 0;
            addedDebt = Math.max(0, safeMath.subtract(totalForSale, paidNow));
          }

          newCustomerTotalDebt = safeMath.add(initialDebt, addedDebt);

          if (existingCustIndex !== -1) {
            const existing = savedCustomers[existingCustIndex];
            finalCustomer = {
              ...existing,
              name: nameTrimmed || existing.name,
              phone: phoneTrimmed || existing.phone || 'غير محدد',
              totalSpent: safeMath.add(existing.totalSpent || 0, totalForSale),
              orders: (existing.orders || 0) + 1,
              debt: newCustomerTotalDebt,
              lastVisit: getCurrentDate().split('T')[0]
            };
            savedCustomers[existingCustIndex] = finalCustomer;
          } else {
            finalCustomer = {
              id: Date.now().toString(), // ضمان معرف نصي فريد
              name: nameTrimmed || 'عميل جديد',
              phone: phoneTrimmed || 'غير محدد',
              email: 'غير محدد',
              address: 'غير محدد',
              type: customerInfo.type || 'عميل عادي',
              debt: newCustomerTotalDebt,
              totalSpent: totalForSale,
              orders: 1,
              lastVisit: getCurrentDate().split('T')[0],
              joinDate: getCurrentDate().split('T')[0],
              status: 'جديد'
            };
            savedCustomers.push(finalCustomer);
          }
          
          localStorage.setItem('customers', JSON.stringify(savedCustomers));

          try {
            databaseManager.update('customers', finalCustomer).catch(() => {});
          } catch (_) {}
          
          try {
            publish(EVENTS.CUSTOMERS_CHANGED, {
              type: existingCustIndex !== -1 ? 'update' : 'create',
              customer: finalCustomer,
              customers: savedCustomers
            });
          } catch (_) {}
        } else {
          if (method === 'deferred' || downPayment.enabled) {
            const paidNow = downPayment.enabled ? (parseSafeFloat(downPayment.amount) || 0) : 0;
            addedDebt = Math.max(0, safeMath.subtract(totalForSale, paidNow));
          }
          newCustomerTotalDebt = addedDebt;
        }
      } catch (err) {
        console.error('Error updating customer debt/stats on sale:', err);
      }

      // تحديد حالة السداد بدقة للفاتورة
      let initialPaymentStatus = 'complete';
      if (downPayment.enabled) {
        const remaining = Math.max(0, safeMath.subtract(totalForSale, parseSafeFloat(downPayment.amount) || 0));
        initialPaymentStatus = remaining > 0 ? 'partial' : 'complete';
      } else if (method === 'deferred') {
        initialPaymentStatus = 'partial';
      }

      const sale = {
        id: invoiceId,
        date: getCurrentDate(),
        timestamp: getCurrentDate(),
        items: cart.map(item => {
          const price = Number(item.price) || 0;
          const quantity = Number(item.quantity) || 0;
          const itemDiscount = Number(item.itemDiscount ?? item.discount) || 0;
          const lineGross = safeMath.multiply(price, quantity);
          const lineDiscountAmount = itemDiscount !== 0 ? safeMath.calculatePercentage(lineGross, itemDiscount) : 0;
          const lineNet = safeMath.subtract(lineGross, lineDiscountAmount);
          return {
            id: item.id,
            name: item.name,
            price: price,
            quantity: quantity,
            itemDiscount: itemDiscount,
            discount: itemDiscount,
            lineGross: lineGross,
            lineDiscountAmount: lineDiscountAmount,
            total: lineNet,
            originalPrice: Number(item.originalPrice) || price,
            costPrice: Number(item.costPrice) || 0, // التأكد من إضافة سعر التكلفة
            wasteData: item.wasteData || null // حفظ بيانات الهالك
          };
        }),
        subtotal: subtotalForSale,
        discount: (discounts.percentage || discounts.fixed) ? {
          type: discounts.type,
          amount: discountAmountForSale
        } : null,
        tax: taxes.enabled ? {
          name: taxes.name,
          rate: Number(taxes.vat) || 0,
          amount: taxAmountForSale
        } : null,
        total: totalForSale,
        downPayment: downPayment.enabled ? {
          enabled: true,
          amount: parseSafeFloat(downPayment.amount),
          deliveryDate: downPayment.deliveryDate || null,
          remaining: Math.max(0, safeMath.subtract(totalForSale, parseSafeFloat(downPayment.amount) || 0))
        } : null,
        customer: finalCustomer || (customerInfo.name || customerInfo.phone ? { ...customerInfo, phone: customerInfo.phone || 'غير محدد' } : null),
        customerId: finalCustomer ? finalCustomer.id : (customerInfo.id || null),
        customerPreviousDebt: initialDebt,
        customerNewTotalDebt: newCustomerTotalDebt,
        paymentMethod: method,
        paymentStatus: initialPaymentStatus,
        cashier: user?.username || 'غير محدد',
        shiftId: currentShift?.id || null,
        syncStatus: 'pending',
        amount: totalForSale, // Added for consistency with newSale structure
        discountAmount: discountAmountForSale, // Added for consistency
        taxAmount: taxAmountForSale // Added for consistency
      };

      // حفظ لقطة بيانات كاملة للعرض في الملخص قبل مسح السلة
      const invoiceSnapshot = {
        ...sale,
        id: invoiceId,
        invoiceId: invoiceId,
        items: [...sale.items],
        customer: sale.customer,
        paymentMethod: sale.paymentMethod,
        paymentStatus: sale.paymentStatus,
        subtotal: sale.subtotal,
        discountAmount: sale.discount?.amount || 0,
        taxAmount: sale.tax?.amount || 0,
        total: sale.total,
        downPayment: sale.downPayment,
        cashier: sale.cashier,
        timestamp: sale.timestamp,
        date: sale.timestamp,
        customerPreviousDebt: sale.customerPreviousDebt,
        customerNewTotalDebt: sale.customerNewTotalDebt
      };
      setInvoiceData(invoiceSnapshot);

      // حفظ المبيعة فوراً وبشكل متزامن
      const existingSales = storageOptimizer.get('sales', []);
      const updatedSales = [...existingSales, sale];
      storageOptimizer.setImmediate('sales', updatedSales);
      try { localStorage.setItem('sales', JSON.stringify(updatedSales)); } catch (_) { }
      try { databaseManager.add('sales', sale).catch(() => databaseManager.update('sales', sale).catch(() => {})); } catch (_) { }
      try { publish && EVENTS && publish(EVENTS.INVOICES_CHANGED, { invoice: sale, type: 'create' }); } catch (_) { }
      try { window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'sales' } })); } catch (_) { }

      // Handle remainingQuantity for supplies & delete product if empty
      try {
        const allSupplies = JSON.parse(localStorage.getItem('supplier_supplies') || '[]');
        let suppliesUpdated = false;
        let productsToRemove = [];

        cart.forEach(item => {
          if (item.wasteData && item.wasteData.supplyId) {
            const supplyIndex = allSupplies.findIndex(s => s.id === item.wasteData.supplyId);
            if (supplyIndex !== -1) {
              const consumedRawQty = Number(item.wasteData.rawQuantity) || 0;
              const currentQty = allSupplies[supplyIndex].remainingQuantity !== undefined ? allSupplies[supplyIndex].remainingQuantity : allSupplies[supplyIndex].quantity;

              allSupplies[supplyIndex].remainingQuantity = Math.max(0, currentQty - consumedRawQty);

              // Accumulate waste tracking on the supply itself
              const wasteQty = Number(item.wasteData.wasteQuantity) || 0;
              allSupplies[supplyIndex].wasteQuantity = (Number(allSupplies[supplyIndex].wasteQuantity) || 0) + wasteQty;

              suppliesUpdated = true;

              // Keep the product in the catalog with 0 stock instead of deleting it
            }
          }
        });

        if (suppliesUpdated) {
          localStorage.setItem('supplier_supplies', JSON.stringify(allSupplies));
        }

      } catch (e) { console.error('Error updating supply remaining amounts', e); }

      // تحديث المخزون فقط إذا كان مفعلاً (عدم الكتابة فوق products إذا كان المخزون معطلاً)
      let updatedProducts = products;
      let stockWasMutated = false;
      try {
        const inventoryEnabled = false; // Disabled completely as requested by the user
        if (inventoryEnabled) {
          stockWasMutated = true;
          updatedProducts = products.map(product => {
            const cartItem = cart.find(item => item.id === product.id);
            if (cartItem) {
              return {
                ...product,
                stock: Math.max(0, product.stock - cartItem.quantity)
              };
            }
            return product;
          });
        }
      } catch (_) { }

      if (stockWasMutated) {
        setProducts(updatedProducts);
        storageOptimizer.setImmediate('products', updatedProducts);
      }

      // Update waste records (هالك)
      try {
        const wasteRecords = JSON.parse(localStorage.getItem('manufacturing_waste') || '[]');
        const newWasteEntries = [];

        cart.forEach(item => {
          if (item.wasteData) {
            newWasteEntries.push({
              id: Date.now() + Math.random(),
              invoiceId: invoiceId,
              date: getCurrentDate(),
              productName: item.name,
              supplierId: item.wasteData.supplierId,
              supplyId: item.wasteData.supplyId,
              rawQuantity: item.wasteData.rawQuantity,
              netQuantity: item.wasteData.netQuantity,
              wasteQuantity: item.wasteData.wasteQuantity
            });
          }
        });

        if (newWasteEntries.length > 0) {
          localStorage.setItem('manufacturing_waste', JSON.stringify([...wasteRecords, ...newWasteEntries]));
        }
      } catch (e) { console.error('Error saving waste records', e); }

      try { window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'products' } })); } catch (_) { }
      try { publish && EVENTS && publish(EVENTS.PRODUCTS_CHANGED, { type: 'stock_update_after_sale', products: updatedProducts }); } catch (_) { }

      // تحديث الوردية
      if (currentShift) {
        const updatedShift = {
          ...currentShift,
          sales: [...(currentShift.sales || []), sale],
          totalSales: safeMath.add(currentShift.totalSales || 0, totalForSale),
          totalOrders: (currentShift.totalOrders || 0) + 1,
          userName: user?.username || currentShift.userName,
          lastActivity: getCurrentDate(),
          updated_at: new Date().toISOString()
        };
        setActiveShift(updatedShift);
        storageOptimizer.setImmediate('activeShift', updatedShift);
        try { localStorage.setItem('activeShift', JSON.stringify(updatedShift)); } catch (_) { }
        try { window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'shift' } })); } catch (_) { }
      }

      // تسجيل النشاط
      logActivity('sale_completed', {
        invoiceId,
        total: getTotal,
        itemsCount: cart.length,
        paymentMethod: method,
        hasDownPayment: downPayment.enabled
      });

      // تشغيل الصوت وإظهار الملخص أولاً
      soundManager.play('success');
      setShowPreviousDebtInPrint(getDefaultShowPreviousDebt());
      setShowInvoiceSummary(true);

      // منع أي إعادة تحميل تلقائي أثناء عرض الملخص/الطباعة لبضع ثوانٍ
      try {
        const suppressForMs = 30000; // منع التحديث 30 ثانية حتى يضغط المستخدم طباعة
        sessionStorage.setItem('suppressGlobalReloadUntil', String(Date.now() + suppressForMs));
        sessionStorage.setItem('allowGlobalReload', 'false');
      } catch (_) { }

      // ثم إعادة تعيين السلة والحقول بعد العرض
      setTimeout(() => {
        setCart([]);
        setCustomerInfo({ name: '', phone: '' });
        setDownPayment({ enabled: false, amount: '', deliveryDate: getLocalDateString() });
        setDiscounts({ percentage: '', fixed: '', type: 'percentage' });
        window.dispatchEvent(new CustomEvent('focusPOSSearch'));
      }, 50);

      notifySuccess('تم البيع بنجاح', `تم إنشاء الفاتورة رقم ${invoiceId}`);

    } catch (error) {
      console.error('Confirm Sale Error:', error);
      errorHandler.handleError(error, 'Confirm Sale', 'high');
      notifyError('خطأ في البيع', 'حدث خطأ أثناء إتمام البيع');
    }
  }, [
    cart, isReturnMode, downPayment, getTotal, getRemainingAmount, getDiscountAmount, getTaxAmount,
    discounts, taxes, customerInfo, user, activeShift, products, setProducts,
    setActiveShift, logActivity, notifySuccess, notifyError
  ]);

  // إعداد اختصارات لوحة المفاتيح العالمية لتسهيل وتسريع عمليات البيع
  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (showDiscountModal || showTaxModal || showInvoiceSummary) {
          e.preventDefault();
          setShowDiscountModal(false);
          setShowTaxModal(false);
          setShowInvoiceSummary(false);
          return;
        }
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('focusPOSSearch'));
      } else if (e.key === 'F4') {
        e.preventDefault();
        const phoneInput = document.getElementById('customer-phone-input');
        if (phoneInput) {
          phoneInput.focus();
          phoneInput.select();
        }
      } else if (e.key === 'F8') {
        if (showDiscountModal || showTaxModal || showInvoiceSummary) return;
        e.preventDefault();
        // إتمام البيع السريع كاش
        confirmSale('cash');
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [confirmSale, showDiscountModal, showTaxModal, showInvoiceSummary]);

  const handlePrintInvoice = useCallback(() => {
    try {
      // إن وُجد Web Serial API، حاول الطباعة الحرارية مع قطع الورق
      const storeInfo = (() => { try { return JSON.parse(localStorage.getItem('storeInfo') || '{}'); } catch (_) { return {}; } })();
      const tryThermal = async () => {
        try {
            const prevDebtVal = Number(invoiceData.customerPreviousDebt !== undefined ? invoiceData.customerPreviousDebt : (invoiceData.customer?.debt || 0));
            const remainingVal = invoiceData.downPayment?.enabled
              ? Math.max(0, safeMath.subtract(Number(invoiceData.total || 0), Number(invoiceData.downPayment?.amount || 0)))
              : (invoiceData.paymentMethod === 'deferred' ? Number(invoiceData.total || 0) : 0);
            const newTotalDebtVal = Number(invoiceData.customerNewTotalDebt !== undefined ? invoiceData.customerNewTotalDebt : safeMath.add(prevDebtVal, remainingVal));

            const receiptData = {
              printerSettings: thermalPrinterManager.getPrinterSettings(),
              showPreviousDebt: showPreviousDebtInPrint,
              storeInfo: {
                storeName: storeInfo.companyName || storeInfo.storeName || 'الأمين للأدوات الصحية',
                managerName: storeInfo.managerName || storeInfo.storeDescription || 'إدارة محمد أمين',
                storeAddress: storeInfo.companyAddress || storeInfo.storeAddress || 'طريق القناطر - الحادثة بجوار ماركت سلسبيل',
                storePhone: storeInfo.companyPhone || storeInfo.storePhone || '01017856684 | 01200054511 | 01125291815'
              },
              invoiceId: invoiceData.invoiceId,
              items: invoiceData.items || [],
              subtotal: Number(invoiceData.subtotal || 0),
              discount: Number(invoiceData.discountAmount || 0),
              tax: Number(invoiceData.taxAmount || 0),
              total: Number(invoiceData.total || 0),
              downPayment: Number(invoiceData.downPayment?.amount || 0),
              remaining: remainingVal,
              previousDebt: prevDebtVal,
              newTotalDebt: newTotalDebtVal,
              customerPreviousDebt: prevDebtVal,
              customerNewTotalDebt: newTotalDebtVal,
              customerName: invoiceData.customer?.name || '',
              customerPhone: invoiceData.customer?.phone || '',
              deliveryDate: invoiceData.downPayment?.deliveryDate || '',
              paymentMethod: (invoiceData.paymentMethod === 'cash'
                ? 'نقدي'
                : invoiceData.paymentMethod === 'wallet'
                  ? 'محفظة إلكترونية'
                  : invoiceData.paymentMethod === 'instapay'
                    ? 'انستا باي'
                    : invoiceData.paymentMethod === 'deferred'
                      ? 'آجل'
                      : 'غير محدد')
            };
            const ok = await thermalPrinterManager.printReceipt(receiptData);
            if (ok) {
              notifySuccess('تمت الطباعة الحرارية', 'تم إرسال أمر القطع للطابعة');
              return true;
            }
        } catch (e) {
          console.warn('تعذر استخدام الطابعة الحرارية، سيتم استخدام طباعة المتصفح.', e);
        }
        return false;
      };

      (async () => {
        const thermalDone = await tryThermal();
        if (thermalDone) return;

        // احتياطي: طباعة المتصفح
        const invoiceContent = generateInvoicePrintContent(invoiceData, { showPreviousDebt: showPreviousDebtInPrint });
        const printWindow = window.open('', '_blank');
        if (printWindow) {
          printWindow.document.write(invoiceContent);
          printWindow.document.close();
          // سيتم تنفيذ window.print مرة واحدة من داخل القالب بعد تحميل الشعار
          notifySuccess('تم فتح نافذة الطباعة', 'تحقق من إعدادات الطابعة');
        } else {
          notifyError('خطأ في الطباعة', 'لا يمكن فتح نافذة الطباعة');
        }
      })();
    } catch (error) {
      console.error('خطأ في طباعة الفاتورة:', error);
      notifyError('خطأ في الطباعة', 'حدث خطأ غير متوقع');
    }
  }, [invoiceData, cart, customerInfo, paymentMethod, getTotal, getDiscountAmount, getTaxAmount, getRemainingAmount, downPayment, discounts, taxes, user, showPreviousDebtInPrint, notifySuccess, notifyError]);

  const generateInvoicePrintContent = useCallback((snapshot, options = {}) => {
    const storeInfo = (() => {
      try { return JSON.parse(localStorage.getItem('storeInfo') || '{}'); } catch (_) { return {}; }
    })();
    const posSettings = (() => {
      try { return JSON.parse(localStorage.getItem('pos-settings') || '{}'); } catch (_) { return {}; }
    })();
    const showPreviousDebt = options.showPreviousDebt !== undefined
      ? options.showPreviousDebt
      : (snapshot?.showPreviousDebt !== undefined
        ? snapshot.showPreviousDebt
        : (showPreviousDebtInPrint ?? storeInfo.showPreviousDebtOnInvoice ?? posSettings.showPreviousDebtOnInvoice ?? true));
    const logoSrc = storeInfo.logo || `${window.location.origin}/favicon.svg`;
    const invoiceId = snapshot?.id || snapshot?.invoiceId || getNextInvoiceId();
    const isReturnSnap = Boolean(snapshot?.isReturn || snapshot?.type === 'return' || snapshot?.type === 'refund' || String(invoiceId).startsWith('RET-'));
    const currentDate = formatDateTime(snapshot?.date || snapshot?.timestamp || getCurrentDate());
    const itemsArr = snapshot?.items || cart;
    const subtotal = snapshot?.subtotal ?? safeMath.calculateSubtotal(itemsArr);
    const discountAmount = snapshot?.discountAmount ?? ((discounts.type === 'percentage')
      ? safeMath.calculatePercentage(subtotal, parseFloat(discounts.percentage) || 0)
      : (parseFloat(discounts.fixed) || 0));
    const taxAmount = snapshot?.taxAmount ?? (taxes.enabled
      ? safeMath.calculatePercentage(Math.max(0, safeMath.subtract(subtotal, discountAmount)), Number(taxes.vat) || 0)
      : 0);
    const total = snapshot?.total ?? Math.max(0, safeMath.add(safeMath.subtract(subtotal, discountAmount), taxAmount));
    const remainingAmount = snapshot?.downPayment?.enabled
      ? Math.max(0, safeMath.subtract(total, parseFloat(snapshot.downPayment.amount) || 0))
      : total;

    const customer = snapshot?.customer || customerInfo;
    const customerName = customer?.name || 'عميل نقدي';
    const customerPhone = customer?.phone || '';

    const activePaymentMethod = snapshot?.paymentMethod || paymentMethod;
    const paymentMethodText = activePaymentMethod === 'cash' ? (isReturnSnap ? '💵 رد نقدي (كاش)' : '💵 نقدي')
      : activePaymentMethod === 'card' ? '💳 فيزا / بطاقة'
      : activePaymentMethod === 'wallet' ? '📱 محفظة إلكترونية'
      : activePaymentMethod === 'instapay' ? '⚡ انستا باي'
      : activePaymentMethod === 'debt_reduction' ? '📉 خصم من المديونية'
      : activePaymentMethod === 'deferred' ? '⏳ آجل / مديونية'
      : '💵 نقدي';
    const cashierName = typeof snapshot?.cashier === 'string'
      ? snapshot.cashier
      : (snapshot?.cashier?.username || user?.username || 'المسؤول');

    let invoiceUnpaidAmount = 0;
    const isDeferred = snapshot ? (snapshot.paymentMethod === 'deferred') : (paymentMethod === 'deferred');
    const isDownPayment = snapshot ? Boolean(snapshot.downPayment?.enabled) : (downPayment.enabled);
    if (isDeferred) {
      invoiceUnpaidAmount = total;
    } else if (isDownPayment) {
      invoiceUnpaidAmount = remainingAmount;
    }

    let previousDebt = 0;
    let newTotalDebt = 0;
    const addedItemsAmount = Number(snapshot?.addedItemsAmount || 0);
    const addedItemsPaidCash = Number(snapshot?.addedItemsPaidCash || 0);
    if (snapshot && snapshot.customerPreviousDebt !== undefined) {
      previousDebt = parseFloat(snapshot.customerPreviousDebt || 0);
      newTotalDebt = parseFloat(snapshot.customerNewTotalDebt || 0);
    } else {
      previousDebt = parseFloat(customer?.debt || 0);
      newTotalDebt = safeMath.add(previousDebt, invoiceUnpaidAmount);
    }

    const returnsList = (() => {
      try { return JSON.parse(localStorage.getItem('returns') || '[]'); } catch (_) { return []; }
    })();
    const invoiceReturns = returnsList.filter(ret => String(ret.refInvoiceId) === String(invoiceId));
    const totalReturnedAmount = invoiceReturns.reduce((sum, ret) => sum + (Number(ret.amount) || 0), 0);
    const pf = getInvoicePrintFontSizes();

    return `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>${isReturnSnap ? 'فاتورة مرتجع' : 'فاتورة بيع'} - ${invoiceId}</title>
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
            line-height: 1.3;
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
          .divider {
            border-top: 1.5px solid #000000;
            margin: 8px 0;
          }
          .details-card {
            background-color: #fff;
            border: 1.5px solid #000000;
            border-radius: 4px;
            padding: 5px 8px;
            box-sizing: border-box;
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
          .products-table .product-name-text {
            font-size: ${pf.productNameFont}px;
            font-weight: 900;
          }
          .products-table tr:nth-child(even) td {
            background-color: #fff;
          }
          .text-center { text-align: center !important; }
          .text-left { text-align: left !important; }
          .summary-table-container {
            width: 100%;
            margin-top: 6px;
          }
          .summary-table {
            width: 280px;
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
            background-color: #fff;
          }
          .invoice-date-title {
            font-size: ${pf.baseFont}px;
            font-weight: 900;
            color: #000000;
          }
          .footer-section {
            margin-top: 10px;
            border-top: 1px dotted #000000;
            padding-top: 6px;
            text-align: center;
            font-size: ${pf.footerFont}px;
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
                    <span class="invoice-badge">${isReturnSnap ? '🔄 فاتورة مرتجع' : 'فاتورة بيع'}</span>
                    <span class="invoice-number-title">${isReturnSnap ? 'رقم المرتجع' : 'رقم الفاتورة'}: #${invoiceId}</span>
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
              <td>
                ${storeInfo.logo ? `<img src="${logoSrc}" class="logo" alt="Logo" />` : ''}
                <div class="store-title">${storeInfo.companyName || storeInfo.storeName || 'الأمين للأدوات الصحية'}</div>
                <div class="store-subtitle" style="font-weight: 900; color: #000000; font-size: ${pf.storeSubtitleFont}px;">إدارة: ${storeInfo.managerName || storeInfo.storeDescription || 'محمد أمين'}</div>
                <div class="store-subtitle" style="font-weight: 900; color: #000000; font-size: ${pf.storeSubtitleFont}px;">هاتف: ${storeInfo.companyPhone || storeInfo.storePhone || '01017856684 | 01200054511 | 01125291815'}</div>
                <div class="store-subtitle" style="font-weight: 900; color: #000000; font-size: ${pf.storeSubtitleFont}px;">العنوان: ${storeInfo.companyAddress || storeInfo.storeAddress || 'طريق القناطر - الحادثة بجوار ماركت سلسبيل'}</div>
              </td>
            </tr>
          </table>

          <div class="details-card" style="margin-bottom: 8px; border: 1.5px solid #000000; border-radius: 4px; padding: 5px 8px; background-color: #fff;">
            <table style="width: 100%; border-collapse: collapse; border: none; font-size: ${pf.baseFont}px; line-height: 1.4;">
              <tr style="border: none;">
                <td style="border: none; padding: 2px 0; width: 45%;"><span style="color: #475569; font-weight: 800;">العميل:</span> <strong style="font-size: ${pf.customerNameFont}px;">${customerName}</strong></td>
                <td style="border: none; padding: 2px 0; width: 25%;">${customerPhone && customerPhone !== 'غير محدد' ? `<span style="color: #475569; font-weight: 800;">الهاتف:</span> <strong dir="ltr">${customerPhone}</strong>` : ''}</td>
                <td style="border: none; padding: 2px 0; width: 30%; text-align: left;"><span style="color: #475569; font-weight: 800;">طريقة الدفع:</span> <strong>${paymentMethodText}</strong></td>
              </tr>
            </table>
          </div>

          <table class="products-table">
            <thead>
              <tr>
                <th style="width: 6%" class="text-center">م</th>
                <th>بيان المنتجات</th>
                <th style="width: 12%" class="text-center">الكمية</th>
                <th style="width: 16%" class="text-center">سعر الوحدة</th>
                <th style="width: 14%" class="text-center">بعد الخصم</th>
                <th style="width: 18%" class="text-center">الإجمالي</th>
              </tr>
            </thead>
            <tbody>
              ${itemsArr.map((item, idx) => {
                const qty = Number(item.quantity || 0);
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
                    <td>
                      <div style="display: flex; align-items: center; justify-content: space-between; gap: 4px;">
                        <strong class="product-name-text">${item.name || 'منتج غير محدد'}</strong>
                        ${isAdded ? `
                          <span style="display: inline-block; padding: 1px 5px; background-color: #f1f5f9; border: 1px dashed #000; border-radius: 3px; font-size: ${pf.badgeFont}px; font-weight: 900; color: #000;">
                            + إضافة جديدة
                          </span>
                        ` : ''}
                        ${isQtyInc ? `
                          <span style="display: inline-block; padding: 1px 5px; background-color: #f1f5f9; border: 1px dashed #000; border-radius: 3px; font-size: ${pf.badgeFont}px; font-weight: 900; color: #000;">
                            (زيادة كمية: كانت ${item.originalQuantity} وأصبحت ${qty})
                          </span>
                        ` : ''}
                      </div>
                    </td>
                    <td class="text-center">${qty}</td>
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

            const hasDownPayment = snapshot
              ? (Boolean(snapshot.downPayment?.enabled) && (Number(snapshot.downPayment?.amount) || 0) > 0)
              : (downPayment.enabled && (Number(downPayment.amount) || 0) > 0);
            const downPaymentAmount = snapshot
              ? (Number(snapshot.downPayment?.amount) || 0)
              : (Number(downPayment.amount) || 0);
            const hasRemaining = hasDownPayment && remainingAmount > 0;
            const currentPayMethod = snapshot?.paymentMethod || paymentMethod;
            const isDeferred = currentPayMethod === 'deferred' 
              || currentPayMethod === 'آجل' 
              || hasRemaining;

            return `
              <div class="summary-table-container">
                <table class="summary-table">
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
                      <tr style="color: #F97316; font-weight: 800;">
                        <td class="label" style="color: #F97316;">قيمة المرتجعات:</td>
                        <td class="value" style="color: #F97316;">-${totalReturnedAmount.toLocaleString('en-US')} ج.م</td>
                      </tr>
                    ` : ''}
                    <tr>
                      <td class="label">المدفوع (عربون / نقدياً):</td>
                      <td class="value">${downPaymentAmount.toLocaleString('en-US')} ج.م</td>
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
                      <tr style="color: #F97316; font-weight: 800;">
                        <td class="label" style="color: #F97316;">قيمة المرتجعات:</td>
                        <td class="value" style="color: #F97316;">-${totalReturnedAmount.toLocaleString('en-US')} ج.م</td>
                      </tr>
                    ` : ''}
                    <tr class="total-row">
                      <td class="label">إجمالي الفاتورة:</td>
                      <td class="value">${total.toLocaleString('en-US')} ج.م</td>
                    </tr>
                  `}
                  ${showPreviousDebt && (previousDebt > 0 || isDeferred) ? `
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
                  ` : (isDeferred && invoiceUnpaidAmount > 0 && !hasDownPayment ? `
                    <tr class="total-row">
                      <td class="label">المتبقي من هذه الفاتورة:</td>
                      <td class="value">${invoiceUnpaidAmount.toLocaleString('en-US')} ج.م</td>
                    </tr>
                  ` : '')}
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

        <script>
          window.onload = function() {
            setTimeout(function() {
              window.print();
              setTimeout(function() {
                window.close();
              }, 500);
            }, 300);
          };
        </script>
      </body>
      </html>
    `;
  }, [cart, customerInfo, paymentMethod, getTotal, getDiscountAmount, getTaxAmount, getRemainingAmount, downPayment, discounts, taxes, user, showPreviousDebtInPrint, getNextInvoiceId, formatDateTime, getCurrentDate, formatDateToDDMMYYYY]);
  // فلترة المنتجات - إظهار منتجات البيع العادية وتصفية خامات التوريد الخام
  // نترك مهمة البحث والفلترة حسب الفئة لمكون ProductGrid الداخلي لضمان الكفاءة
  const filteredProducts = useMemo(() => {
    return (products || []).filter(product => product && !product.isSupplyProduct);
  }, [products]);

  return (
    <div className="min-h-screen bg-slate-50" dir="rtl">
      <div className="container mx-auto px-4 py-4">
        {/* المحتوى الرئيسي */}
      {/* Mobile Tab Switcher */}
        <div className="md:hidden flex items-center bg-white border-b border-slate-200 sticky top-0 z-20 shadow-sm" dir="rtl">
          <button
            onClick={() => setMobileTab('products')}
            className={`flex-1 py-3 text-sm font-bold flex items-center justify-center gap-2 transition-all ${
              mobileTab === 'products'
                ? 'text-violet-700 border-b-2 border-violet-600 bg-violet-50'
                : 'text-slate-500'
            }`}
          >
            <span>🛍️</span> المنتجات
          </button>
          <button
            onClick={() => setMobileTab('cart')}
            className={`flex-1 py-3 text-sm font-bold flex items-center justify-center gap-2 transition-all relative ${
              mobileTab === 'cart'
                ? 'text-violet-700 border-b-2 border-violet-600 bg-violet-50'
                : 'text-slate-500'
            }`}
          >
            <span>🧾</span> الكارت
            {cart.length > 0 && (
              <span className="absolute top-2 right-6 w-5 h-5 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center">
                {cart.length}
              </span>
            )}
          </button>
        </div>

        {/* DESKTOP: side-by-side | MOBILE: tab panels */}
        <div className="flex flex-row gap-4 lg:gap-6 items-start w-full" dir="rtl">
          {/* السلة والدفع - desktop: sticky column | mobile: hidden when products tab active */}
          <div className={`flex flex-col gap-4 lg:gap-6 w-full md:w-[24rem] xl:w-[28rem] md:sticky md:top-4 md:h-[calc(100vh-32px)] overflow-y-auto md:pr-2 custom-scrollbar md:shrink-0 ${
            mobileTab === 'cart' ? 'block' : 'hidden md:flex'
          }`}>
            <CartManager
              cart={cart}
              setCart={setCart}
              onUpdateQuantity={updateQuantity}
              onRemoveFromCart={removeFromCart}
              lastAddedTrigger={lastAddedTrigger}
              getTotal={getTotal}
              getDiscountAmount={getDiscountAmount}
              getTaxAmount={getTaxAmount}
              getRemainingAmount={getRemainingAmount}
              discounts={discounts}
              setDiscounts={setDiscounts}
              taxes={taxes}
              setTaxes={setTaxes}
              downPayment={downPayment}
              setDownPayment={setDownPayment}
              customerInfo={customerInfo}
              setCustomerInfo={setCustomerInfo}
              onOpenDiscountModal={() => setShowDiscountModal(true)}
              onOpenTaxModal={() => setShowTaxModal(true)}
              isReturnMode={isReturnMode}
              setIsReturnMode={setIsReturnMode}
            />

            <PaymentManager
              downPayment={downPayment}
              setDownPayment={setDownPayment}
              getTotal={getTotal}
              getRemainingAmount={getRemainingAmount}
              onConfirmSale={confirmSale}
              paymentMethod={paymentMethod}
              setPaymentMethod={handlePaymentMethodChange}
              isReturnMode={isReturnMode}
              customerInfo={customerInfo}
            />
          </div>

          {/* شبكة المنتجات - desktop: flex-1 | mobile: hidden when cart tab active */}
          <div className={`flex-1 min-w-0 ${
            mobileTab === 'products' ? 'block' : 'hidden md:block'
          }`}>
            <ProductGrid
              selectedCategory={selectedCategory}
              onCategoryChange={setSelectedCategory}
              onAddToCart={(product) => { handleProductSelect(product); setMobileTab('cart'); }}
              categories={categories}
              setCategories={setCategories}
              products={filteredProducts}
              setProducts={setProducts}
              productImages={productImages}
              setProductImages={setProductImages}
            />
          </div>
        </div>

      </div>

      {/* نافذة الخصم - على مستوى POSMain لتجنب overflow clipping */}
      {showDiscountModal && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-[9999] backdrop-blur-sm">
          <div className="bg-white rounded-xl p-6 w-96 max-w-full mx-4 shadow-2xl">
            <h3 className="text-xl font-bold text-slate-800 mb-4">تطبيق خصم</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-slate-600 mb-2">نوع الخصم:</label>
                <select
                  value={discounts.type}
                  onChange={(e) => setDiscounts({ ...discounts, type: e.target.value, percentage: '', fixed: '' })}
                  className="w-full bg-slate-100 border border-slate-300 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
                >
                  <option value="percentage">نسبة مئوية (%)</option>
                  <option value="fixed">مبلغ ثابت (جنيه)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-2">
                  {discounts.type === 'percentage' ? 'النسبة المئوية:' : 'المبلغ:'}
                </label>
                <input
                  type="number"
                  autoFocus
                  value={discounts.type === 'percentage' ? discounts.percentage : discounts.fixed}
                  onChange={(e) => setDiscounts({ ...discounts, [discounts.type === 'percentage' ? 'percentage' : 'fixed']: e.target.value })}
                  className="w-full bg-slate-100 border border-slate-300 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
                  placeholder={discounts.type === 'percentage' ? '-100 - 100 (سالب للزيادة)' : '0'}
                  min={discounts.type === 'percentage' ? '-100' : undefined}
                  max={discounts.type === 'percentage' ? '100' : undefined}
                  step={discounts.type === 'percentage' ? '1' : '0.01'}
                />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setShowDiscountModal(false)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 px-4 rounded-lg transition-colors border border-slate-300"
              >
                إلغاء
              </button>
              <button
                onClick={() => {
                  const val = discounts.type === 'percentage' ? discounts.percentage : discounts.fixed;
                  const num = parseFloat(val);
                  if (discounts.type === 'percentage' && (num < -100 || num > 100)) {
                    notifyError('خصم غير صحيح', 'نسبة الخصم / الزيادة يجب أن تكون بين -100% و 100%');
                    return;
                  }
                  if (discounts.type === 'fixed' && num < 0) {
                    notifyError('خصم غير صحيح', 'قيمة الخصم الثابت لا يمكن أن تكون سالبة');
                    return;
                  }
                  
                  // توزيع نسبة الخصم/الزيادة تلقائياً على الأصناف بالسلة
                  if (discounts.type === 'percentage' && !isNaN(num) && num >= -100 && num <= 100) {
                    setCart(prevCart => prevCart.map(item => ({
                      ...item,
                      itemDiscount: num
                    })));
                    // تصفير الخصم الكلي لمنع الحساب المزدوج
                    setDiscounts({ ...discounts, percentage: '', fixed: '' });
                  }
                  
                  setShowDiscountModal(false);
                }}
                className="flex-1 bg-yellow-500 hover:bg-yellow-600 text-white py-2 px-4 rounded-lg transition-colors font-semibold"
              >
                تطبيق الخصم
              </button>
            </div>
          </div>
        </div>
      )}

      {/* نافذة الضريبة - على مستوى POSMain */}
      {showTaxModal && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-[9999] backdrop-blur-sm">
          <div className="bg-white rounded-xl p-6 w-96 max-w-full mx-4 shadow-2xl">
            <h3 className="text-xl font-bold text-slate-800 mb-4">تطبيق ضريبة</h3>
            <div className="space-y-4">
              <div>
                <label className="block text-slate-600 mb-2">اسم الضريبة:</label>
                <input
                  type="text"
                  value={taxes.name}
                  onChange={(e) => setTaxes({ ...taxes, name: e.target.value })}
                  className="w-full bg-slate-100 border border-slate-300 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
                  placeholder="مثال: ضريبة القيمة المضافة"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-2">النسبة المئوية:</label>
                <input
                  type="number"
                  autoFocus
                  value={taxes.vat}
                  onChange={(e) => setTaxes({ ...taxes, vat: parseFloat(e.target.value) || 0 })}
                  className="w-full bg-slate-100 border border-slate-300 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-400"
                  placeholder="0-100"
                  min="0" max="100" step="0.1"
                />
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => setShowTaxModal(false)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-2 px-4 rounded-lg transition-colors border border-slate-300"
              >
                إلغاء
              </button>
              <button
                onClick={() => {
                  setTaxes({ ...taxes, enabled: true });
                  setShowTaxModal(false);
                }}
                className="flex-1 bg-purple-500 hover:bg-purple-600 text-white py-2 px-4 rounded-lg transition-colors font-semibold"
              >
                تطبيق الضريبة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ملخص الفاتورة */}
      {showInvoiceSummary && (
        <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-[9999] backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] mx-auto overflow-y-auto shadow-2xl text-right animate-fadeInUp">
            <h3 className={`text-xl font-extrabold mb-6 text-center border-b pb-4 flex items-center justify-center gap-2 ${
              (invoiceData?.isReturn || invoiceData?.type === 'return') ? 'text-orange-700 border-orange-200' : 'text-slate-800 border-slate-100'
            }`}>
              {(invoiceData?.isReturn || invoiceData?.type === 'return') ? '🔄 فاتورة مرتجع مبيعات' : '📄 فاتورة البيع المبدئية'}
            </h3>

            {/* معلومات الفاتورة */}
            <div className="grid grid-cols-2 gap-4 mb-6">
              <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-2.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-bold">رقم الفاتورة:</span>
                  <span className="text-slate-800 font-bold text-sm bg-blue-50 text-blue-700 px-2.5 py-0.5 rounded-lg border border-blue-100">#{invoiceData?.invoiceId || invoiceData?.id || ''}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-bold">التاريخ:</span>
                  <span className="text-slate-800 font-bold">{formatDateTime(invoiceData?.timestamp || invoiceData?.date || getCurrentDate())}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-bold">طريقة الدفع:</span>
                  <span className="text-slate-800 font-bold">{(invoiceData?.paymentMethod || paymentMethod) === 'cash' ? '💵 نقدي' : (invoiceData?.paymentMethod || paymentMethod) === 'wallet' ? '📱 محفظة إلكترونية' : (invoiceData?.paymentMethod || paymentMethod) === 'instapay' ? '💳 انستا باي' : (invoiceData?.paymentMethod || paymentMethod) === 'debt_reduction' ? '📉 خصم من المديونية' : (invoiceData?.paymentMethod || paymentMethod) === 'deferred' ? '⏳ آجل' : '💵 نقدي'}</span>
                </div>
              </div>

              <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-2.5">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-bold">العميل:</span>
                  <span className="text-slate-800 font-bold">{invoiceData?.customer?.name || customerInfo?.name || 'غير محدد'}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-bold">الهاتف:</span>
                  <span className="text-slate-800 font-bold" dir="ltr">{invoiceData?.customer?.phone || customerInfo?.phone || 'غير محدد'}</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-500 font-bold">الكاشير:</span>
                  <span className="text-slate-800 font-bold">{invoiceData?.cashier || user?.username || 'غير محدد'}</span>
                </div>
              </div>
            </div>

            {/* تفاصيل المنتجات */}
            <div className="mb-6">
              <h4 className="text-sm font-extrabold text-slate-700 mb-3">تفاصيل المنتجات</h4>
              <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
                <div className="grid grid-cols-4 gap-2 p-3 bg-slate-100 text-xs font-extrabold text-slate-700 border-b border-slate-200">
                  <div>المنتج</div>
                  <div className="text-center">الكمية</div>
                  <div className="text-center">السعر</div>
                  <div className="text-center">الإجمالي</div>
                </div>
                {(invoiceData?.items || []).map((item, index) => (
                  <div key={index} className="grid grid-cols-4 gap-2 p-3 border-b border-slate-100 hover:bg-slate-50 transition-colors last:border-b-0 text-slate-800 font-medium">
                    <div className="text-sm">{item.name}</div>
                    <div className="text-center text-sm">{Number(item.quantity || 0)}</div>
                    <div className="text-center text-sm">{(Number(item.price) || 0).toLocaleString('en-US')} جنيه</div>
                    <div className="text-center text-sm font-bold text-blue-600">{(item.total !== undefined ? Number(item.total) : safeMath.multiply(Number(item.price) || 0, Number(item.quantity) || 0)).toLocaleString('en-US')} جنيه</div>
                  </div>
                ))}
                {(!invoiceData?.items || invoiceData.items.length === 0) && (
                  <div className="p-3 text-center text-slate-400 font-medium">لا توجد عناصر في هذه الفاتورة</div>
                )}
              </div>
            </div>

            {/* ملخص المبالغ */}
            <div className="mb-6">
              <h4 className="text-sm font-extrabold text-slate-700 mb-3">ملخص المبالغ</h4>
              <div className="bg-gray-700 rounded-lg p-4 space-y-2">

                {(invoiceData?.discountAmount || 0) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-gray-300">الخصم:</span>
                    <span className="text-red-400">-{(invoiceData.discountAmount || 0).toLocaleString('en-US')} جنيه</span>
                  </div>
                )}

                {((invoiceData?.taxAmount || 0) > 0) && (
                  <div className="flex justify-between">
                    <span className="text-gray-300">الضريبة:</span>
                    <span className="text-orange-400">+{(invoiceData.taxAmount || 0).toLocaleString('en-US')} جنيه</span>
                  </div>
                )}

                {(invoiceData?.downPayment?.enabled) && (
                  <>
                    <div className="flex justify-between">
                      <span className="text-gray-300">العربون:</span>
                      <span className="text-blue-400">{(invoiceData.downPayment.amount || 0).toLocaleString('en-US')} جنيه</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-300">المبلغ المتبقي:</span>
                      <span className="text-yellow-400">{(Math.max(0, (invoiceData.total || 0) - (parseFloat(invoiceData.downPayment.amount) || 0))).toLocaleString('en-US')} جنيه</span>
                    </div>
                  </>
                )}

                <div className="border-t border-gray-600 pt-2">
                  <div className="flex justify-between">
                    <span className="text-white font-bold text-lg">
                      {(invoiceData?.isReturn || invoiceData?.type === 'return')
                        ? 'إجمالي المبلغ المسترد:'
                        : (invoiceData?.downPayment?.enabled ? 'المبلغ المتبقي:' : 'إجمالي الفاتورة:')}
                    </span>
                    <span className={`font-bold text-lg ${
                      (invoiceData?.isReturn || invoiceData?.type === 'return') ? 'text-orange-400' : 'text-white'
                    }`}>
                      {(invoiceData?.downPayment?.enabled && !(invoiceData?.isReturn || invoiceData?.type === 'return')
                        ? Math.max(0, (invoiceData.total || 0) - (parseFloat(invoiceData.downPayment.amount) || 0))
                        : (invoiceData?.total || 0)
                      ).toLocaleString('en-US')} جنيه
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* معلومات إضافية */}
            {invoiceData?.downPayment?.enabled && invoiceData?.downPayment?.deliveryDate && (
              <div className="mb-6">
                <h4 className="text-sm font-extrabold text-slate-700 mb-3">معلومات الاستلام</h4>
                <div className="bg-gray-700 rounded-lg p-4">
                  <div className="flex justify-between">
                    <span className="text-gray-300">تاريخ الاستلام:</span>
                    <span className="text-white">{formatDateToDDMMYYYY(invoiceData.downPayment.deliveryDate)}</span>
                  </div>
                </div>
              </div>
            )}

            {/* خيار إظهار/إخفاء الحساب السابق عند الطباعة */}
            <div className="mb-4 flex items-center justify-between p-3 bg-slate-50 border border-slate-200 rounded-xl">
              <label className="flex items-center gap-2.5 cursor-pointer select-none text-slate-800 text-sm font-bold">
                <input
                  type="checkbox"
                  checked={showPreviousDebtInPrint}
                  onChange={(e) => setShowPreviousDebtInPrint(e.target.checked)}
                  className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 cursor-pointer"
                />
                <span>إظهار الحساب السابق عند الطباعة</span>
              </label>
              <span className="text-xs text-slate-500 font-medium">
                {showPreviousDebtInPrint ? 'سيتم طباعة الحساب السابق' : 'الفاتورة الحالية فقط'}
              </span>
            </div>

            {/* أزرار الإجراءات */}
            <div className="flex flex-wrap sm:flex-nowrap gap-3">
              <button
                onClick={() => setShowInvoiceSummary(false)}
                className="flex-1 bg-slate-700 hover:bg-slate-800 text-white py-3 px-4 rounded-xl transition-all font-bold cursor-pointer text-sm"
              >
                إغلاق
              </button>
              <button
                onClick={() => {
                  const sInfo = (() => { try { return JSON.parse(localStorage.getItem('storeInfo') || '{}'); } catch (_) { return {}; } })();
                  sendWhatsAppInvoice(invoiceData, { notifySuccess, notifyError, storeInfo: sInfo, showPreviousDebt: showPreviousDebtInPrint });
                }}
                className="flex-1 bg-[#25D366] hover:bg-[#20bd5a] text-white py-3 px-4 rounded-xl transition-all font-bold flex items-center justify-center gap-2 shadow-md hover:shadow-lg cursor-pointer text-sm"
                title="إرسال الفاتورة عبر واتساب"
              >
                <WhatsAppIcon className="w-5 h-5 fill-current" />
                <span>إرسال واتساب</span>
              </button>
              <button
                onClick={() => {
                  handlePrintInvoice();
                }}
                className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-3 px-4 rounded-xl transition-all font-bold flex items-center justify-center gap-2 shadow-md hover:shadow-lg cursor-pointer text-sm"
              >
                <Printer className="w-5 h-5" />
                <span>طباعة الفاتورة</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};


export default POSMain;
