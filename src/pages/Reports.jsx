import { publish, subscribe, EVENTS } from '../utils/observerManager';
import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import ProductGrid from '../components/POS/ProductGrid';
import { useNotifications } from '../components/NotificationSystem';
import soundManager from '../utils/soundManager.js';
import emojiManager from '../utils/emojiManager.js';
import storageOptimizer from '../utils/storageOptimizer.js';
import { formatDate, formatTimeOnly, formatDateTime, formatDateOnly, getCurrentDate, formatDateToDDMMYYYY, safeParseDate } from '../utils/dateUtils.js';
import safeMath from '../utils/safeMath.js';
import invoiceEngine from '../utils/invoice/index.js';
import { formatMoney, formatQuantity, formatPercentage, getLocalizedErrorMessage } from '../utils/formatters.js';
import { useAuth } from '../components/AuthProvider';
import databaseManager from '../utils/database';
import syncManager from '../utils/syncManager.js';
import { supabase, isKeysConfigured } from '../utils/supabaseClient.js';
import { getInvoicePrintFontSizes } from '../utils/printSettings.js';
import {
  Calendar,
  Download,
  Filter,
  TrendingUp,
  DollarSign,
  ShoppingCart,
  Eye,
  Trash2,
  Printer,
  X,
  Receipt,
  Banknote,
  CheckCircle,
  Smartphone,
  Plus,
  Search,
  User,
  Save,
  RotateCcw
} from 'lucide-react';
import thermalPrinter from '../utils/thermalPrinter.js';
import WhatsAppIcon from '../components/common/WhatsAppIcon';
import { sendWhatsAppInvoice } from '../utils/whatsappSender';
import { generateInvoiceHtml } from '../utils/invoice/invoicePrintTemplate.js';
import { isSameInvoiceTransaction, getNextReturnId } from '../utils/sequence.js';
import { cleanPhone, isSameCustomer, calculateCustomerExternalDebt, calculateCustomerTotalAccurateDebt } from '../utils/customerUtils.js';

// دالة لتصحيح التنسيق وإزالة الرموز الزائدة وفك التداخل في أسماء المنتجات
const renderProductTitleAndSize = (name) => {
  if (!name) return null;

  let cleanName = name;

  // 1. إزالة الأصفار والرموز المعلقة في نهاية الاسم مثل ' 0 00', ' 0 0', ' 00 00'
  cleanName = cleanName.replace(/\s+0+(?:\s+0+)*\s*$/g, '');

  // 2. إزالة الشرطات الزائدة في بداية الاسم
  cleanName = cleanName.replace(/^[-\s]+/, '');

  // 3. تصحيح الكسور العكسية
  cleanName = cleanName.replace(/\b2\/1\b/g, '1/2');
  cleanName = cleanName.replace(/\b4\/3\b/g, '3/4');
  cleanName = cleanName.replace(/\b8\/1\b/g, '1/8');
  cleanName = cleanName.replace(/\b8\/3\b/g, '3/8');
  cleanName = cleanName.replace(/\b8\/5\b/g, '5/8');
  cleanName = cleanName.replace(/\b4\/1\b/g, '1/4');

  // 4. فك التصاق "مم" أو "سم" بالأرقام مثل "مم60جلبة" -> "60 مم جلبة"
  cleanName = cleanName.replace(/مم(\d+)/g, '$1 مم ');
  cleanName = cleanName.replace(/سم(\d+)/g, '$1 سم ');

  // 5. تنظيف المسافات الزائدة
  cleanName = cleanName.replace(/\s+/g, ' ').trim();

  return (
    <div className="flex flex-col text-right" style={{ direction: 'rtl' }}>
      <span className="font-bold text-slate-800 text-sm leading-snug">
        {cleanName}
      </span>
    </div>
  );
};

const Reports = () => {
  const { user, hasPermission } = useAuth();
  const { notifySuccess, notifyError } = useNotifications();
  const location = useLocation();
  const navigate = useNavigate();

  const hasReportsAccess = user?.role === 'admin' || hasPermission('view_reports');

  const [allSales, setAllSales] = useState([]);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [activeTab, setActiveTab] = useState('all'); // all | partial | returns
  const [searchTerm, setSearchTerm] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [periodFilter, setPeriodFilter] = useState('month'); // day | week | month | all
  const [backUrl, setBackUrl] = useState(null);

  const getDefaultShowPreviousDebt = () => {
    try {
      const storeInfo = JSON.parse(localStorage.getItem('storeInfo') || '{}');
      const posSettings = JSON.parse(localStorage.getItem('pos-settings') || '{}');
      return storeInfo.showPreviousDebtOnInvoice ?? posSettings.showPreviousDebtOnInvoice ?? true;
    } catch (_) {
      return true;
    }
  };
  const [showPreviousDebtInPrint, setShowPreviousDebtInPrint] = useState(getDefaultShowPreviousDebt);
  const [invoicePaidCashInput, setInvoicePaidCashInput] = useState(null);

  const handleCloseInvoiceModal = () => {
    soundManager.play('closeWindow');
    setShowInvoiceModal(false);
    setSelectedInvoice(null);
    setAddedItemsPayMode('deferred');
    setCustomCashAmountInput('');
    setInvoicePaidCashInput(null);
    setEditingQty({});
    setEditingPrice({});
    setEditingDiscount({});
    setInvoiceDiscountInput(null);
    setNewProductDiscount('0');
    if (backUrl) {
      navigate(backUrl);
      setBackUrl(null);
    }
  };

  // معالجة التنقل من صفحات أخرى
  useEffect(() => {
    if (location.state) {
      if (location.state.from && !backUrl) {
        setBackUrl(location.state.from);
      }

      // إذا كان هناك معرف فاتورة مطلوب فتحه أو سداده أو عمل مرتجع له، نقوم بتعطيل أي فلاتر تحجبه لضمان ظهوره
      if (location.state.openInvoiceId || location.state.settleInvoiceId || location.state.returnInvoiceId) {
        setPeriodFilter('all');
        setPaymentFilter('all');
        setActiveTab('all');
        setSearchTerm('');
      }

      const targetOpenId = location.state.openInvoiceId;
      const targetSettleId = location.state.settleInvoiceId;
      const targetDeleteId = location.state.deleteInvoiceId;
      const targetReturnId = location.state.returnInvoiceId;

      if (allSales.length > 0) {
        if (targetOpenId) {
          const targetInv = location.state.targetInvoice;
          let invToOpen = null;
          if (targetInv) {
            invToOpen = allSales.find(s => isSameInvoiceTransaction(s, targetInv) || (String(s.id) === String(targetOpenId) && isSameInvoiceTransaction(s, targetInv)));
            if (!invToOpen) {
              invToOpen = allSales.find(s => isSameInvoiceTransaction(s, targetInv));
            }
            if (!invToOpen) {
              invToOpen = targetInv;
            }
          } else {
            invToOpen = allSales.find(s => String(s.id) === String(targetOpenId));
          }

          if (invToOpen) {
            const liveBalances = getCustomerLiveBalances(invToOpen, allSales);
            const cleanedInv = {
              ...invToOpen,
              customerPreviousDebt: liveBalances.previousDebt,
              customerNewTotalDebt: liveBalances.newTotalDebt
            };
            setEditingQty({});
            setEditingPrice({});
            setEditingDiscount({});
            setInvoiceDiscountInput(null);
            setNewProductDiscount('0');
            setSelectedInvoice(cleanedInv);
            setAddedItemsPayMode(invToOpen.addedItemsPaymentMode || 'deferred');
            setCustomCashAmountInput(invToOpen.addedItemsPaidCash ? String(invToOpen.addedItemsPaidCash) : '');
            setShowPreviousDebtInPrint(getDefaultShowPreviousDebt());
            setInvoicePaidCashInput(null);
            setShowInvoiceModal(true);
          }
          // تنظيف حالة التوجيه في React Router حتى لا يعيد فتح النافذة عند كل تحديث للبيانات
          navigate(location.pathname, { replace: true, state: null });
        }
        
        if (targetDeleteId) {
          setTimeout(() => {
            handleDeleteInvoice(targetDeleteId);
          }, 100);
          navigate(location.pathname, { replace: true, state: null });
        }
        
        if (targetSettleId) {
          setTimeout(() => {
            handlePayRemaining(targetSettleId);
          }, 100);
          navigate(location.pathname, { replace: true, state: null });
        }

        if (targetReturnId) {
          const targetInv = location.state.targetInvoice;
          let invToReturn = null;
          // البحث أولاً بالمعرف المباشر للفاتورة مع التأكد التام أنها ليست فاتورة مرتجع
          invToReturn = allSales.find(s => (String(s.id) === String(targetReturnId) || String(s.invoiceId) === String(targetReturnId)) && !(s.isReturn || s.type === 'return' || String(s.id).startsWith('RET-')));
          if (!invToReturn && targetInv && !(targetInv.isReturn || targetInv.type === 'return' || String(targetInv.id).startsWith('RET-'))) {
            invToReturn = allSales.find(s => isSameInvoiceTransaction(s, targetInv));
          }
          if (!invToReturn && targetInv && !(targetInv.isReturn || targetInv.type === 'return' || String(targetInv.id).startsWith('RET-'))) {
            invToReturn = targetInv;
          }

          if (invToReturn && !(invToReturn.isReturn || invToReturn.type === 'return' || String(invToReturn.id).startsWith('RET-'))) {
            setTimeout(() => {
              handleOpenReturnModal(invToReturn);
            }, 100);
          }
          navigate(location.pathname, { replace: true, state: null });
        }

        if (location.state.searchCustomer) {
          setSearchTerm(String(location.state.searchCustomer));
          navigate(location.pathname, { replace: true, state: null });
        }
      }
    }
  }, [location.state, allSales]);

  // بحث وإضافة المنتجات داخل الفاتورة
  const [prodSearch, setProdSearch] = useState('');
  const [matchedProducts, setMatchedProducts] = useState([]);
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [showPOSGrid, setShowPOSGrid] = useState(false);
  const [editSelectedCategory, setEditSelectedCategory] = useState('الكل');
  const [editProducts, setEditProducts] = useState([]);
  const [editCategories, setEditCategories] = useState([]);
  const [editProductImages, setEditProductImages] = useState({});
  const [editingQty, setEditingQty] = useState({});
  const [editingPrice, setEditingPrice] = useState({});
  const [editingDiscount, setEditingDiscount] = useState({});
  const [newProductDiscount, setNewProductDiscount] = useState('');
  const [invoiceDiscountInput, setInvoiceDiscountInput] = useState(null);
  const [addedItemsPayMode, setAddedItemsPayMode] = useState('deferred'); // 'deferred' | 'cash' | 'custom'
  const [customCashAmountInput, setCustomCashAmountInput] = useState('');
  const prodSearchInputRef = React.useRef(null);

  // Settlement Modal state
  const [showSettlementModal, setShowSettlementModal] = useState(false);
  const [settlementInvoiceId, setSettlementInvoiceId] = useState(null);
  const [settlementRemaining, setSettlementRemaining] = useState(0);
  const [settlementAmount, setSettlementAmount] = useState('');
  const [settlementMethod, setSettlementMethod] = useState('cash');

  // Return Invoice Modal state
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnTargetInvoice, setReturnTargetInvoice] = useState(null);
  const [returnQuantities, setReturnQuantities] = useState({});
  const [returnRefundMethod, setReturnRefundMethod] = useState('cash'); // 'cash' | 'debt_reduction'
  const [returnPreviouslyReturnedQtys, setReturnPreviouslyReturnedQtys] = useState({});
  const [returnCustomerDebt, setReturnCustomerDebt] = useState(0);
  const [returnIsCashCustomer, setReturnIsCashCustomer] = useState(false);
  const [returnCustomerObj, setReturnCustomerObj] = useState(null);

  // Confirmation Modal state
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    content: null,
    onConfirm: null,
  });

  const closeConfirmModal = () => {
    setConfirmModal(prev => ({ ...prev, isOpen: false }));
  };

  // تحميل البيانات شاملة الوردية النشطة والسجل التاريخي وIndexedDB مع أولوية الإصدار الحديث
  const loadSalesData = async () => {
    try {
      const dbSales = await databaseManager.getAll('sales').catch(() => []);
      const activeSales = storageOptimizer.get('sales', JSON.parse(localStorage.getItem('sales') || '[]'));
      const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
      const activeShift = storageOptimizer.get('activeShift', JSON.parse(localStorage.getItem('activeShift') || '{}'));
      const activeShiftSales = Array.isArray(activeShift?.sales) ? activeShift.sales : [];
      const historicalSales = shifts.flatMap(shift => (Array.isArray(shift.sales) ? shift.sales : []));

      const salesMap = new Map();
      [...dbSales, ...historicalSales, ...activeShiftSales, ...activeSales].forEach(sale => {
        if (sale && sale.id) {
          const idKey = String(sale.id);
          const existing = salesMap.get(idKey);
          if (!existing) {
            salesMap.set(idKey, sale);
          } else if (isSameInvoiceTransaction(existing, sale)) {
            const exVer = Number(existing.version || 0);
            const curVer = Number(sale.version || 0);
            if (curVer > exVer) {
              salesMap.set(idKey, sale);
            } else if (curVer === exVer) {
              const exTime = new Date(existing.updated_at || existing.timestamp || existing.date || 0).getTime();
              const curTime = new Date(sale.updated_at || sale.timestamp || sale.date || 0).getTime();
              if (curTime >= exTime) {
                salesMap.set(idKey, sale);
              }
            }
          } else {
            // تصادم في رقم الفاتورة بين عمليتين مختلفتين تماماً (لعميلين مختلفين)
            // نحتفظ بكلا الفاتورتين حتى لا تختفي أي فاتورة أو تظهر لعميل آخر
            const dupKey = `${idKey}__dup__${sale.date || ''}__${sale.customer?.name || sale.total || Math.random()}`;
            salesMap.set(dupKey, sale);
          }
        }
      });

      // إعطاء مبيعات activeSales الأولوية القصوى للتأكد من عدم حجب أي مبيعة حديثة
      activeSales.forEach(sale => {
        if (sale && sale.id) {
          const idKey = String(sale.id);
          const existing = salesMap.get(idKey);
          if (!existing) {
            salesMap.set(idKey, sale);
          } else if (isSameInvoiceTransaction(existing, sale)) {
            salesMap.set(idKey, { ...existing, ...sale });
          } else {
            const dupKey = `${idKey}__dup__${sale.date || ''}__${sale.customer?.name || sale.total || Math.random()}`;
            salesMap.set(dupKey, sale);
          }
        }
      });

      const salesList = Array.from(salesMap.values()).sort((a, b) => {
        const ta = safeParseDate(a.date || a.timestamp || a.created_at).getTime();
        const tb = safeParseDate(b.date || b.timestamp || b.created_at).getTime();
        if (!isNaN(tb) && !isNaN(ta) && tb !== ta) return tb - ta;
        return (Number(b.id) || 0) - (Number(a.id) || 0);
      });

      setAllSales(salesList);

      // التحقق الذاتي من صحة مديونية العملاء وإصلاح أي تراكم أو خطأ حسابي سابق (مُحسّن بفهرسة O(N+M) فائقة السرعة)
      try {
        const customers = JSON.parse(localStorage.getItem('customers') || '[]');
        if (customers.length > 0 && salesList.length > 0) {
          const salesByCustId = new Map();
          const salesByPhone = new Map();
          const salesByName = new Map();
          const appliedReturnCreditMap = new Map();

          // فهرسة سريعة واحدة لكافة المبيعات O(Sales)
          salesList.forEach(s => {
            if (!s) return;
            (s.settlements || []).forEach(st => {
              if (!st) return;
              const retKey = st.returnInvoiceId
                ? String(st.returnInvoiceId)
                : (st.id && String(st.id).startsWith('SET-RET-') ? String(st.id).replace('SET-RET-', '') : null);
              if (retKey) {
                appliedReturnCreditMap.set(retKey, safeMath.add(appliedReturnCreditMap.get(retKey) || 0, Number(st.amount) || 0));
              }
            });

            const sCust = s.customer || {};
            const sCustId = sCust.id || s.customerId || s.customer_id;
            const sPhone = cleanPhone(sCust.phone || s.customerPhone);
            const sName = (sCust.name || s.customerName || '').trim().toLowerCase();

            if (sCustId) {
              const k = String(sCustId);
              if (!salesByCustId.has(k)) salesByCustId.set(k, []);
              salesByCustId.get(k).push(s);
            }
            if (sPhone) {
              if (!salesByPhone.has(sPhone)) salesByPhone.set(sPhone, []);
              salesByPhone.get(sPhone).push(s);
            }
            if (sName && sName !== 'عميل نقدي' && sName !== 'غير محدد') {
              if (!salesByName.has(sName)) salesByName.set(sName, []);
              salesByName.get(sName).push(s);
            }
          });

          let custsModified = false;
          customers.forEach(cust => {
            if (!cust) return;
            const matchedSales = salesList.filter(s => isSameCustomer(s, cust));
            if (matchedSales.length === 0) return;

            let realUnpaidDebt = 0;
            let unappliedReturnCredits = 0;

            matchedSales.forEach(s => {
              if (s.isDebtPayment) return;
              const isSaleReturn = Boolean(s.isReturn || s.type === 'return' || String(s.id).startsWith('RET-') || String(s.invoiceId).startsWith('RET-'));
              if (isSaleReturn) {
                const isDebtRed = (s.debtDeducted !== undefined && Number(s.debtDeducted) > 0) ||
                                  s.refundMethod === 'debt_reduction' || s.paymentMethod === 'debt_reduction' ||
                                  String(s.settlementMethod || '').includes('حساب') || String(s.settlementMethod || '').includes('مديونية');
                if (isDebtRed) {
                  const retAmt = (s.debtDeducted !== undefined && Number(s.debtDeducted) > 0) ? Number(s.debtDeducted) : Number(s.total || s.amount || 0);
                  const alreadyApplied = appliedReturnCreditMap.get(String(s.id)) || 0;
                  const remainingUnapplied = Math.max(0, safeMath.subtract(retAmt, alreadyApplied));
                  if (remainingUnapplied > 0) {
                    unappliedReturnCredits = safeMath.add(unappliedReturnCredits, remainingUnapplied);
                  }
                }
                return;
              }

              if (s.downPayment && s.downPayment.enabled) {
                realUnpaidDebt = safeMath.add(realUnpaidDebt, Number(s.downPayment.remaining || 0));
              } else if (s.paymentStatus === 'complete' && s.downPayment && s.downPayment.enabled === false &&
                         s.downPayment.remaining !== undefined && Number(s.downPayment.remaining) <= 0) {
                // فاتورة مسددة بالكامل — لا مديونية
              } else if (s.paymentMethod === 'deferred' || s.paymentStatus === 'partial') {
                const settlements = (s.settlements || []).reduce((sum, st) => sum + (Number(st.amount) || 0), 0) + (s.settlement ? Number(s.settlement.amount) || 0 : 0);
                let rem = Math.max(0, safeMath.subtract(Number(s.total || 0), settlements));
                if (s.returnedTotal && !s.settlements?.some(st => st.type === 'return_credit')) {
                  rem = Math.max(0, safeMath.subtract(rem, Number(s.returnedTotal || 0)));
                }
                realUnpaidDebt = safeMath.add(realUnpaidDebt, rem);
              }
            });

            if (unappliedReturnCredits > 0) {
              realUnpaidDebt = Math.max(0, safeMath.subtract(realUnpaidDebt, unappliedReturnCredits));
            }

            const currentDebt = Number(cust.debt || 0);
            if (Math.abs(currentDebt - realUnpaidDebt) > 0.01) {
              cust.debt = realUnpaidDebt;
              custsModified = true;
              databaseManager.update('customers', cust).catch(() => {});
            }
          });

          if (custsModified) {
            localStorage.setItem('customers', JSON.stringify(customers));
            try { publish(EVENTS.CUSTOMERS_CHANGED, { type: 'reconcile', customers }); } catch (_) {}
          }

          // تصحيح الفواتير التي تلوثت فيها بيانات المديونية السابقة بسبب تداخل العملاء
          let salesModified = false;
          salesList.forEach(s => {
            if (!s.customer || (!s.customerPreviousDebt && !s.customerNewTotalDebt)) return;
            const live = getCustomerLiveBalances(s, salesList);
            if (Math.abs(Number(s.customerPreviousDebt || 0) - live.previousDebt) > 0.01 ||
                Math.abs(Number(s.customerNewTotalDebt || 0) - live.newTotalDebt) > 0.01) {
              s.customerPreviousDebt = live.previousDebt;
              s.customerNewTotalDebt = live.newTotalDebt;
              salesModified = true;
              databaseManager.update('sales', s).catch(() => {});
            }
          });

          if (salesModified) {
            localStorage.setItem('sales', JSON.stringify(salesList));
            try { storageOptimizer.setImmediate('sales', salesList); } catch (_) {}
          }
        }
      } catch (err) {
        console.error('Error auto-correcting customer debts in Reports:', err);
      }
    } catch (error) {
      console.error('Error loading sales data:', error);
    }
  };

  useEffect(() => {
    // 1. التحميل الأولي فور التثبيت
    loadSalesData();
    // مزامنة سريعة خلفية لجلب أحدث المبيعات من السحاب فور فتح الصفحة
    syncManager.syncStore('sales').catch(() => {});

    // 2. تحديث أمان كـ Fallback دوري كل 60 ثانية
    const interval = setInterval(loadSalesData, 60000);

    // 3. معالج إدخال/تعديل/حذف جديد فورياً من الأحداث المحلية داخل التطبيق
    const handleInvoiceEvent = (data) => {
      if (data && data.invoice) {
        const inv = data.invoice;
        console.log('[REPORTS ORDER INSERT]', 'orderId:', inv.id, 'source: local_event', 'action: insert');
        setAllSales(prev => {
          const exists = prev.some(s => String(s.id) === String(inv.id));
          let updated;
          if (exists) {
            updated = prev.map(s => String(s.id) === String(inv.id) ? { ...s, ...inv } : s);
          } else {
            updated = [inv, ...prev];
          }
          return updated.sort((a, b) => {
            const ta = safeParseDate(a.date || a.timestamp || a.created_at).getTime();
            const tb = safeParseDate(b.date || b.timestamp || b.created_at).getTime();
            if (!isNaN(tb) && !isNaN(ta) && tb !== ta) return tb - ta;
            return (Number(b.id) || 0) - (Number(a.id) || 0);
          });
        });
      } else {
        loadSalesData();
      }
    };

    const unsubInvoices = typeof subscribe === 'function' ? subscribe(EVENTS.INVOICES_CHANGED, handleInvoiceEvent) : null;
    const unsubShifts = typeof subscribe === 'function' ? subscribe(EVENTS.SHIFTS_CHANGED, loadSalesData) : null;
    const unsubReturns = typeof subscribe === 'function' ? subscribe(EVENTS.RETURNS_CHANGED, loadSalesData) : null;

    const onDataUpdated = (e) => {
      if (e?.detail?.type === 'sales' || !e?.detail?.type) {
        loadSalesData();
      }
    };

    window.addEventListener('dataUpdated', onDataUpdated);
    window.addEventListener('realtimeDataUpdate', onDataUpdated);
    window.addEventListener('databaseSyncTrigger', onDataUpdated);
    window.addEventListener('storage', onDataUpdated);

    // 4. الاشتراك المباشر في قناة Supabase Realtime لجدول المبيعات sales (للأجهزة المتعددة)
    let salesChannel = null;
    if (isKeysConfigured && supabase) {
      try {
        salesChannel = supabase
          .channel('reports_sales_realtime_channel')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'sales' },
            (payload) => {
              console.log('[REPORTS REALTIME EVENT]', payload.eventType, payload);
              if (payload.eventType === 'INSERT' && payload.new) {
                const newSale = payload.new;
                console.log('[REPORTS ORDER INSERT]', 'orderId:', newSale.id, 'source: realtime', 'action: insert');
                if (syncManager && syncManager.isRecordTombstoned('sales', newSale.id)) {
                  return;
                }
                setAllSales(prev => {
                  const exists = prev.some(s => String(s.id) === String(newSale.id));
                  let updated;
                  if (exists) {
                    updated = prev.map(s => String(s.id) === String(newSale.id) ? { ...s, ...newSale } : s);
                  } else {
                    updated = [newSale, ...prev];
                  }
                  return updated.sort((a, b) => {
                    const ta = safeParseDate(a.date || a.timestamp || a.created_at).getTime();
                    const tb = safeParseDate(b.date || b.timestamp || b.created_at).getTime();
                    if (!isNaN(tb) && !isNaN(ta) && tb !== ta) return tb - ta;
                    return (Number(b.id) || 0) - (Number(a.id) || 0);
                  });
                });
              } else if (payload.eventType === 'UPDATE' && payload.new) {
                const updatedSale = payload.new;
                console.log('[REPORTS ORDER UPDATE]', 'orderId:', updatedSale.id);
                setAllSales(prev => prev.map(s => String(s.id) === String(updatedSale.id) ? { ...s, ...updatedSale } : s));
              } else if (payload.eventType === 'DELETE' && payload.old) {
                const deletedId = payload.old.id;
                console.log('[REPORTS ORDER DELETE]', 'orderId:', deletedId);
                setAllSales(prev => prev.filter(s => String(s.id) !== String(deletedId)));
              }
            }
          )
          .subscribe();
      } catch (err) {
        console.error('[REPORTS REALTIME SUBSCRIPTION ERROR]', err);
      }
    }

    // تنظيف المستمعين والاشتراكات عند مغادرة الصفحة
    return () => {
      clearInterval(interval);
      if (typeof unsubInvoices === 'function') unsubInvoices();
      if (typeof unsubShifts === 'function') unsubShifts();
      if (typeof unsubReturns === 'function') unsubReturns();
      window.removeEventListener('dataUpdated', onDataUpdated);
      window.removeEventListener('realtimeDataUpdate', onDataUpdated);
      window.removeEventListener('databaseSyncTrigger', onDataUpdated);
      window.removeEventListener('storage', onDataUpdated);
      if (salesChannel && supabase) {
        supabase.removeChannel(salesChannel);
      }
    };
  }, []);

  // تحميل المنتجات والفئات من أجل شبكة POS المدمجة عند فتح مودال الفاتورة
  useEffect(() => {
    if (showInvoiceModal) {
      try {
        const prods = JSON.parse(localStorage.getItem('products') || '[]');
        const cats = JSON.parse(localStorage.getItem('productCategories') || '[]');
        const imgs = JSON.parse(localStorage.getItem('productImages') || '{}');
        setEditProducts(prods);
        setEditCategories(cats);
        setEditProductImages(imgs);
        setShowPOSGrid(false); // إغلاق شبكة الـ POS كخيار افتراضي عند الفتح
      } catch (_) {}
    }
  }, [showInvoiceModal]);

  // تصفية المنتجات داخل نافذة التعديل
  useEffect(() => {
    try {
      const products = JSON.parse(localStorage.getItem('products') || '[]');
      if (!prodSearch.trim()) {
        // إذا كان البحث فارغاً، نعرض أول 100 منتج ليسهل الاختيار منها مباشرة
        setMatchedProducts(products.slice(0, 100));
        return;
      }
      const query = prodSearch.toLowerCase();
      const matched = products.filter(p => 
        (p.name || '').toLowerCase().includes(query) ||
        (p.sku || p.barcode || '').toLowerCase().includes(query)
      );
      setMatchedProducts(matched.slice(0, 100));
    } catch (_) {}
  }, [prodSearch]);

  // تعديل المخزون
  const adjustProductStock = (productId, diff) => {
    // Disabled completely as requested by the user
    return;
  };

  // دوال فحص تطابق العميل وحساب مديونيته الحقيقية بدقة تامة مع التمييز الإلزامي برقم الهاتف
  const isSameCustomerRecord = (sale, cust) => isSameCustomer(sale, cust);

  const getCustomerExternalSalesDebt = (cust, excludeInvoiceId, salesList = allSales) => {
    return calculateCustomerExternalDebt(cust, excludeInvoiceId, salesList);
  };

  const getCustomerLiveBalances = (inv, salesList = allSales) => {
    if (!inv || !inv.customer) return { previousDebt: 0, newTotalDebt: 0, externalDebt: 0, balanceBeforeEdit: 0 };
    const externalDebt = calculateCustomerExternalDebt(inv.customer, inv.id, salesList);
    
    let currentRem = 0;
    if (inv.downPayment?.enabled) {
      const baseTotal = (inv.returnedTotal && Number(inv.returnedTotal) > 0)
        ? Math.max(0, safeMath.subtract(Number(inv.total || 0), Number(inv.returnedTotal || 0)))
        : Number(inv.total || 0);
      currentRem = inv.downPayment.remaining !== undefined 
        ? Number(inv.downPayment.remaining) 
        : Math.max(0, safeMath.subtract(baseTotal, Number(inv.downPayment.amount || 0)));
    } else if (inv.paymentMethod === 'deferred' || inv.paymentStatus === 'partial') {
      currentRem = getInvoiceRemaining(inv);
    }
    
    const initialRem = inv.previousRemainingBeforeEdit !== undefined 
      ? Number(inv.previousRemainingBeforeEdit) 
      : currentRem;
      
    // الحساب السابق للعميل يمثل مديونيته من الفواتير الأخرى ولا يشمل المتبقي من هذه الفاتورة حتى لا يُحسب مرتين
    const previousDebt = externalDebt;
    const balanceBeforeEdit = safeMath.add(externalDebt, initialRem);
    const newTotalDebt = safeMath.add(externalDebt, currentRem);
    return { previousDebt, newTotalDebt, externalDebt, balanceBeforeEdit };
  };

  // حساب المبلغ المدفوع نقداً الحالي للفاتورة
  const getCurrentCashPaid = (inv) => {
    if (!inv) return 0;
    const baseTotal = (inv.returnedTotal && Number(inv.returnedTotal) > 0)
      ? (inv.netTotal !== undefined ? Number(inv.netTotal) : Math.max(0, safeMath.subtract(Number(inv.total || 0), Number(inv.returnedTotal || 0))))
      : Number(inv.total || 0);

    if (inv.downPayment?.enabled) {
      return Number(inv.downPayment.amount || 0);
    }
    if (inv.paymentMethod === 'deferred' || inv.paymentMethod === 'آجل') {
      return Number(inv.paidAmount || 0);
    }
    // فاتورة كاش أو مكتملة السداد
    return baseTotal;
  };

  // تعديل المبلغ المدفوع نقداً وتحويل الفاتورة لعربون / متبقي آجل حسب الحاجة
  const handleUpdateCashPaid = async (newPaidVal) => {
    if (!selectedInvoice) return;
    const inv = selectedInvoice;
    const isReturn = inv.isReturn || inv.type === 'return' || String(inv.id).startsWith('RET-') || String(inv.invoiceId).startsWith('RET-');
    if (isReturn) return;

    const baseTotal = (inv.returnedTotal && Number(inv.returnedTotal) > 0)
      ? (inv.netTotal !== undefined ? Number(inv.netTotal) : Math.max(0, safeMath.subtract(Number(inv.total || 0), Number(inv.returnedTotal || 0))))
      : Number(inv.total || 0);

    const parsedPaid = Math.max(0, parseFloat(newPaidVal) || 0);
    const paid = Math.min(baseTotal, parsedPaid);
    const remaining = Math.max(0, safeMath.subtract(baseTotal, paid));

    let updated;
    if (remaining > 0) {
      // الفاتورة أصبحت بعربون / متبقي آجل
      updated = {
        ...inv,
        downPayment: {
          ...(inv.downPayment || {}),
          enabled: true,
          amount: paid,
          remaining: remaining,
          deliveryDate: inv.downPayment?.deliveryDate || formatDateToDDMMYYYY(new Date())
        },
        paymentStatus: 'partial',
        isDownPayment: true
      };
    } else {
      // الفاتورة مسددة بالكامل كاش
      updated = {
        ...inv,
        downPayment: {
          ...(inv.downPayment || {}),
          enabled: false,
          amount: baseTotal,
          remaining: 0
        },
        paymentStatus: 'complete',
        isDownPayment: false
      };
    }

    const updatedSales = allSales.map(s => String(s.id) === String(updated.id) ? updated : s);
    const liveBalances = getCustomerLiveBalances(updated, updatedSales);
    updated.customerPreviousDebt = liveBalances.previousDebt;
    updated.customerNewTotalDebt = liveBalances.newTotalDebt;

    setSelectedInvoice(updated);
    await persistInvoiceData(updated, true);
  };

  // حفظ الفاتورة وتثبيتها مركزياً في كافة المخازن (localStorage، IndexedDB، الشفتات)
  const persistInvoiceData = async (updatedInvoice, notify = true) => {
    try {
      const invIdStr = String(updatedInvoice.id);

      // 1. تحديث المبيعات في localStorage
      const sales = JSON.parse(localStorage.getItem('sales') || '[]');
      const saleIdx = sales.findIndex(s => String(s.id) === invIdStr);
      let updatedSales;
      if (saleIdx !== -1) {
        updatedSales = sales.map(s => String(s.id) === invIdStr ? updatedInvoice : s);
      } else {
        updatedSales = [updatedInvoice, ...sales];
      }
      localStorage.setItem('sales', JSON.stringify(updatedSales));

      // 2. تحديث IndexedDB بشكل دائم
      await databaseManager.update('sales', updatedInvoice).catch(() => {});

      // 3. تحديث الوردية النشطة
      try {
        const activeShift = JSON.parse(localStorage.getItem('activeShift') || 'null');
        if (activeShift && activeShift.status === 'active') {
          const sIdx = (activeShift.sales || []).findIndex(s => String(s.id) === invIdStr);
          if (sIdx !== -1) {
            activeShift.sales[sIdx] = updatedInvoice;
            activeShift.totalSales = activeShift.sales.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
            localStorage.setItem('activeShift', JSON.stringify(activeShift));
          } else if (activeShift.id && updatedInvoice.shiftId && String(activeShift.id) === String(updatedInvoice.shiftId)) {
            activeShift.sales = [...(activeShift.sales || []), updatedInvoice];
            activeShift.totalSales = activeShift.sales.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
            localStorage.setItem('activeShift', JSON.stringify(activeShift));
          }
        }
      } catch (_) {}

      // 4. تحديث الشفتات السابقة
      try {
        const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
        let shiftModified = false;
        const updatedShifts = shifts.map(shift => {
          const sIdx = (shift.sales || []).findIndex(s => String(s.id) === invIdStr);
          if (sIdx !== -1) {
            shiftModified = true;
            shift.sales[sIdx] = updatedInvoice;
            shift.totalSales = shift.sales.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
          }
          return shift;
        });
        if (shiftModified) {
          localStorage.setItem('shifts', JSON.stringify(updatedShifts));
        }
      } catch (_) {}

      // 5. تحديث مديونية العميل في سجل العملاء لضمان مطابقة الرصيد فورياً
      if (updatedInvoice.customer) {
        try {
          const customers = JSON.parse(localStorage.getItem('customers') || '[]');
          const cIndex = customers.findIndex(c => isSameCustomer(c, updatedInvoice.customer));
          if (cIndex !== -1) {
            const accurateDebt = calculateCustomerTotalAccurateDebt(customers[cIndex], updatedSales);
            customers[cIndex].debt = accurateDebt;
            localStorage.setItem('customers', JSON.stringify(customers));
            databaseManager.update('customers', customers[cIndex]).catch(() => {});
            try { publish(EVENTS.CUSTOMERS_CHANGED, { type: 'update', customer: customers[cIndex], customers }); } catch (_) {}
          }
        } catch (e) {
          console.error('Error updating customer debt in persistInvoiceData:', e);
        }
      }

      // 6. تحديث الحالة في واجهة React
      setAllSales(prev => {
        const exists = prev.some(s => String(s.id) === invIdStr);
        if (exists) {
          return prev.map(s => String(s.id) === invIdStr ? updatedInvoice : s);
        }
        return [updatedInvoice, ...prev];
      });
      setSelectedInvoice(updatedInvoice);

      // مزامنة التعديل مع IndexedDB والسحابة حتى لا تعيده المزامنة التلقائية للنسخة القديمة
      const stampedInvoice = { ...updatedInvoice, updated_at: new Date().toISOString(), sync_status: 'pending' };
      syncManager.markPending('sales', stampedInvoice).catch(() => {});
      syncManager.syncStore('sales').catch(() => {});

      if (notify) {
        notifySuccess('تم حفظ وتحديث الفاتورة بنجاح 💾');
      }
      try { publish(EVENTS.INVOICES_CHANGED, { type: 'update', invoiceId: invIdStr, invoice: updatedInvoice }); } catch (_) {}
    } catch (err) {
      console.error('Error persisting invoice data:', err);
    }
  };

  // تحديث الفاتورة بالكامل (المخازن، المبيعات، الشفتات) عبر المحرك المركزي للفواتير
  const updateInvoiceItems = async (invoiceId, newItems, customDiscount = null, silent = false, paymentOverride = null) => {
    try {
      const invoice = (selectedInvoice && String(selectedInvoice.id) === String(invoiceId))
        ? selectedInvoice
        : (allSales.find(sale => String(sale.id) === String(invoiceId)) || selectedInvoice);
      if (!invoice) return;

      const activeShift = JSON.parse(localStorage.getItem('activeShift') || 'null');
      const shiftId = (activeShift && activeShift.status === 'active') ? activeShift.id : null;

      const editOptions = {
        currentShiftId: shiftId,
        expectedVersion: invoice.version,
        user: user?.username || 'المسؤول'
      };
      if (customDiscount) {
        if (customDiscount.type === 'percentage') {
          editOptions.discountPercentage = Number(customDiscount.percentage) || 0;
          editOptions.discountAmount = 0;
        } else {
          editOptions.discountAmount = Number(customDiscount.amount) || 0;
          editOptions.discountPercentage = 0;
        }
      }

      // 1. معالجة تعديلات الكميات والمخازن عبر المحرك المركزي
      const editRes = invoiceEngine.processInvoiceEdit(invoice, newItems, editOptions);

      if (!editRes.success) {
        notifyError('تعذر تعديل الفاتورة', getLocalizedErrorMessage(editRes.errorCode));
        return;
      }

      const { updatedInvoice, stockChanges, auditLog } = editRes;

      // تحديث مخزون المنتجات وفقاً لفروقات التعديل (+/- Stock)
      if (stockChanges && stockChanges.length > 0) {
        try {
          const prods = JSON.parse(localStorage.getItem('products') || '[]');
          let prodsModified = false;
          const updatedProds = prods.map(p => {
            const chg = stockChanges.find(c => String(c.productId) === String(p.id));
            if (chg && chg.stockDelta !== 0) {
              prodsModified = true;
              return {
                ...p,
                stock: safeMath.add(Number(p.stock || 0), chg.stockDelta)
              };
            }
            return p;
          });
          if (prodsModified) {
            localStorage.setItem('products', JSON.stringify(updatedProds));
            for (const p of updatedProds) {
              const chg = stockChanges.find(c => String(c.productId) === String(p.id));
              if (chg) {
                databaseManager.update('products', p).catch(() => {});
              }
            }
            try { publish(EVENTS.PRODUCTS_CHANGED, { type: 'stock_update_after_invoice_edit', products: updatedProds }); } catch (_) {}
          }
        } catch (err) {
          console.error('Error updating stock on invoice edit:', err);
        }
      }

      if (auditLog) {
        const auditLogs = JSON.parse(localStorage.getItem('invoice_audit_logs') || '[]');
        auditLogs.push(auditLog);
        localStorage.setItem('invoice_audit_logs', JSON.stringify(auditLogs));
      }

      // 2. الحفاظ على بيانات المرتجع الأصلية وحساب الصافي بدقة
      const newTotal = Number(updatedInvoice.total || 0);
      const origReturnedTotal = Number(invoice.returnedTotal || 0);
      const origReturnInvoices = Array.isArray(invoice.returnInvoices) ? invoice.returnInvoices : [];
      const hasReturns = Boolean(invoice.hasReturns || origReturnedTotal > 0 || origReturnInvoices.length > 0);

      updatedInvoice.returnedTotal = origReturnedTotal;
      updatedInvoice.returnInvoices = origReturnInvoices;
      updatedInvoice.hasReturns = hasReturns;
      const netInvoiceTotal = Math.max(0, safeMath.subtract(newTotal, origReturnedTotal));
      updatedInvoice.netTotal = netInvoiceTotal;

      // تحديد الأساس المرجعي الأصلي للفاتورة قبل هذا التعديل
      const initialTotal = invoice.previousTotalBeforeEdit !== undefined 
        ? Number(invoice.previousTotalBeforeEdit) 
        : Number(invoice.total || 0);

      // إجمالي المبالغ النقدية المدفوعة مسبقاً بدون مضاعفة السدادات عند تكرار التعديل
      const nonReturnSettlementsSum = (invoice.settlements || [])
        .filter(s => s && s.type !== 'return_credit')
        .reduce((sum, s) => safeMath.add(sum, Number(s.amount) || 0), 0);

      let baseDownPayment = 0;
      if (invoice.initialDownPaymentAmount !== undefined) {
        baseDownPayment = Number(invoice.initialDownPaymentAmount) || 0;
      } else if (invoice.downPayment && invoice.downPayment.amount !== undefined) {
        // confirmPayRemaining كان يضيف السدادات إلى downPayment.amount، لذلك نطرحها لاستخراج العربون الأصلي فقط
        baseDownPayment = Math.max(0, safeMath.subtract(Number(invoice.downPayment.amount) || 0, nonReturnSettlementsSum));
      } else if (invoice.paymentMethod === 'cash' && nonReturnSettlementsSum === 0) {
        baseDownPayment = initialTotal;
      }

      const previousPaidCash = safeMath.add(baseDownPayment, nonReturnSettlementsSum);

      // الفارق المالي الكلي للفاتورة (موجب إذا زادت، سالب إذا نقصت)
      const totalDifference = safeMath.subtract(newTotal, initialTotal);
      const isIncrease = totalDifference > 0;
      const addedItemsValue = Math.max(0, totalDifference);

      // تحديد وضع السداد للمنتجات المضافة
      const payMode = paymentOverride?.mode || invoice.addedItemsPaymentMode || addedItemsPayMode || 'deferred';
      let paidCash = 0;
      if (isIncrease) {
        if (payMode === 'cash') {
          paidCash = addedItemsValue;
        } else if (payMode === 'custom') {
          const targetCustomCash = paymentOverride?.customCash !== undefined ? paymentOverride.customCash : (invoice.addedItemsPaidCash || 0);
          paidCash = Math.max(0, Math.min(addedItemsValue, Number(targetCustomCash)));
        } else {
          paidCash = 0;
        }
      }

      const currentTotalPaid = safeMath.add(previousPaidCash, paidCash);

      // حساب المتبقي الجديد على هذه الفاتورة
      let newRemainingDebt = 0;
      const isOriginalCash = invoice.paymentMethod === 'cash' && !invoice.downPayment?.enabled && (invoice.settlements || []).length === 0;

      if (isOriginalCash) {
        if (isIncrease) {
          const unpaidAdded = safeMath.subtract(addedItemsValue, paidCash);
          newRemainingDebt = unpaidAdded;
          if (unpaidAdded > 0) {
            updatedInvoice.downPayment = {
              enabled: true,
              amount: currentTotalPaid,
              remaining: unpaidAdded
            };
            updatedInvoice.paymentStatus = 'partial';
          } else {
            updatedInvoice.downPayment = {
              enabled: false,
              amount: netInvoiceTotal,
              remaining: 0
            };
            updatedInvoice.paymentStatus = 'complete';
          }
        } else {
          newRemainingDebt = 0;
          updatedInvoice.downPayment = {
            enabled: false,
            amount: netInvoiceTotal,
            remaining: 0
          };
          updatedInvoice.paymentStatus = 'complete';
        }
      } else {
        // فاتورة آجل أو عربون: المتبقي = صافي الفاتورة بعد المرتجع - كل ما تم دفعه
        newRemainingDebt = Math.max(0, safeMath.subtract(netInvoiceTotal, currentTotalPaid));
        updatedInvoice.downPayment = {
          ...(invoice.downPayment || {}),
          enabled: true,
          amount: currentTotalPaid,
          remaining: newRemainingDebt
        };
        updatedInvoice.paymentStatus = newRemainingDebt <= 0 ? 'complete' : 'partial';
      }

      // حساب المديونية الخارجية المستحقة على العميل من الفواتير الأخرى
      const priorExternalDebt = getCustomerExternalSalesDebt(invoice.customer, invoice.id, allSales);

      // الحساب السابق قبل هذا التعديل
      const initialRemaining = invoice.previousRemainingBeforeEdit !== undefined
        ? Number(invoice.previousRemainingBeforeEdit)
        : (invoice.downPayment?.remaining != null ? Number(invoice.downPayment.remaining) : (invoice.paymentMethod === 'deferred' ? Math.max(0, safeMath.subtract(initialTotal, previousPaidCash)) : 0));

      const initialPreviousBalance = safeMath.add(priorExternalDebt, initialRemaining);

      // إجمالي الحساب المستحق بعد الإضافة/الخصم/التعديل (محسوب بأعلى دقة متوافقة مع كافة فواتير وسدادات ومرتجعات العميل)
      const updatedSalesForDebt = allSales.map(s => String(s.id) === String(updatedInvoice.id) ? updatedInvoice : s);
      const accurateCustomerDebt = invoice.customer ? calculateCustomerTotalAccurateDebt(invoice.customer, updatedSalesForDebt) : safeMath.add(priorExternalDebt, newRemainingDebt);
      const newTotalDebtAfterAddition = accurateCustomerDebt;

      updatedInvoice.previousTotalBeforeEdit = initialTotal;
      updatedInvoice.previousRemainingBeforeEdit = initialRemaining;
      updatedInvoice.initialDownPaymentAmount = baseDownPayment;
      updatedInvoice.customerPreviousDebtBeforeEdit = initialPreviousBalance;
      updatedInvoice.customerPreviousDebt = priorExternalDebt;
      updatedInvoice.customerNewTotalDebt = newTotalDebtAfterAddition;
      updatedInvoice.addedItemsAmount = addedItemsValue;
      updatedInvoice.addedItemsPaidCash = paidCash;
      updatedInvoice.addedItemsPaymentMode = payMode;

      // لقطة الأصناف الأصلية
      const originalItemsSnapshot = invoice.originalItemsSnapshot || (invoice.items || []).map(it => ({
        id: String(it.id),
        name: it.name,
        quantity: Number(it.quantity || 0),
        price: Number(it.price || 0)
      }));
      updatedInvoice.originalItemsSnapshot = originalItemsSnapshot;

      const originalItemMap = new Map();
      originalItemsSnapshot.forEach(it => {
        originalItemMap.set(String(it.id), Number(it.quantity || 0));
      });

      updatedInvoice.items = (updatedInvoice.items || []).map(item => {
        const origQty = originalItemMap.get(String(item.id));
        const currentQty = Number(item.quantity || 0);
        const isNewlyAdded = origQty === undefined;
        const isQtyIncreased = origQty !== undefined && currentQty > origQty;
        const itemRetQty = Number(item.returnedQuantity || 0);
        return {
          ...item,
          isAddedItem: Boolean(item.isAddedItem || isNewlyAdded),
          isQuantityIncreased: Boolean(item.isQuantityIncreased || isQtyIncreased),
          originalQuantity: origQty !== undefined ? origQty : (item.originalQuantity || currentQty),
          returnedQuantity: itemRetQty,
          netQuantity: Math.max(0, safeMath.subtract(currentQty, itemRetQty))
        };
      });

      // 3. تحديث مديونية العميل في سجل العملاء مباشرة بالقيمة الحقيقية المطلقة (بدون تراكم deltas)
      if (invoice.customer?.phone || invoice.customer?.id || invoice.customerId || invoice.customer?.name) {
        try {
          const customers = JSON.parse(localStorage.getItem('customers') || '[]');
          const cIndex = customers.findIndex(c => isSameCustomer(c, invoice.customer));
          if (cIndex !== -1) {
            customers[cIndex].debt = newTotalDebtAfterAddition;
            localStorage.setItem('customers', JSON.stringify(customers));
            databaseManager.update('customers', customers[cIndex]).catch(() => {});
            try { publish(EVENTS.CUSTOMERS_CHANGED, { type: 'update', customer: customers[cIndex], customers }); } catch (_) {}
          }
        } catch (e) {
          console.error("Error updating customer debt:", e);
        }
      }

      // 4. حفظ الفاتورة في كافة مخازن البيانات
      await persistInvoiceData(updatedInvoice, !silent);

    } catch (error) {
      console.error('Error updating invoice:', error);
      notifyError('خطأ في تحديث الفاتورة');
    }
  };

  // تحديد طريقة سداد الأصناف المضافة (على الحساب، كاش بالكامل، أو جزء كاش)
  const handleSetAddedItemsPayment = (mode, customAmount = null) => {
    if (!selectedInvoice) return;
    setAddedItemsPayMode(mode);
    if (mode === 'custom' && customAmount !== null) {
      setCustomCashAmountInput(String(customAmount));
    }
    soundManager.play('click');
    updateInvoiceItems(selectedInvoice.id, selectedInvoice.items, null, false, {
      mode,
      customCash: customAmount
    });
  };

  // تطبيق نسبة خصم موحدة على جميع أصناف الفاتورة دفعة واحدة
  const handleApplyDiscountToAll = (discountInput) => {
    if (!selectedInvoice || !Array.isArray(selectedInvoice.items) || selectedInvoice.items.length === 0) {
      notifyError('تنبيه', 'لا توجد أصناف في الفاتورة لتطبيق الخصم عليها');
      return;
    }

    const p = parseFloat(discountInput);
    const validDisc = isNaN(p) ? 0 : Math.min(100, Math.max(0, p));

    const updatedItems = selectedInvoice.items.map(item => {
      const price = Number(item.price) || 0;
      const qty = Number(item.quantity) || 0;
      const lineGross = safeMath.multiply(price, qty);
      const discAmt = validDisc !== 0 ? safeMath.calculatePercentage(lineGross, validDisc) : 0;
      const lineNet = safeMath.subtract(lineGross, discAmt);
      const returnedQty = Number(item.returnedQuantity || 0);

      return {
        ...item,
        itemDiscount: validDisc,
        discount: validDisc,
        discountPercentage: validDisc,
        lineGross,
        lineDiscountAmount: discAmt,
        total: lineNet,
        returnedQuantity: returnedQty,
        netQuantity: Math.max(0, safeMath.subtract(qty, returnedQty))
      };
    });

    soundManager.play('click');
    setEditingDiscount({});
    setInvoiceDiscountInput(null);
    updateInvoiceItems(selectedInvoice.id, updatedItems, { type: 'fixed', amount: 0, percentage: 0 }, false);
    notifySuccess(validDisc > 0 ? `تم تطبيق خصم ${validDisc}% على كافة أصناف الفاتورة بنجاح 🏷️` : 'تم إزالة الخصم من كافة أصناف الفاتورة بنجاح');
  };

  // التحكم في زيادة/نقصان الكمية
  const changeItemQty = (invoiceId, itemIndex, delta) => {
    if (!selectedInvoice) return;
    const items = [...selectedInvoice.items];
    const item = items[itemIndex];
    if (!item) return;

    const returnedQty = Number(item.returnedQuantity || 0);
    const newQty = item.quantity + delta;

    if (delta < 0 && returnedQty > 0 && newQty < returnedQty) {
      notifyError('صنف مرتبط بمرتجع', `لا يمكن تقليل كمية الصنف ("${item.name}") عن الكمية المرتجعة منه (${returnedQty} قطعة).`);
      return;
    }

    if (newQty <= 0) {
      deleteItemFromInvoice(invoiceId, itemIndex);
      return;
    }

    const price = Number(item.price) || 0;
    const disc = Number(item.itemDiscount ?? item.discount ?? 0);
    const lineGross = safeMath.multiply(price, newQty);
    const discAmt = disc !== 0 ? safeMath.calculatePercentage(lineGross, disc) : 0;

    items[itemIndex] = {
      ...item,
      quantity: newQty,
      lineGross,
      lineDiscountAmount: discAmt,
      total: safeMath.subtract(lineGross, discAmt),
      returnedQuantity: returnedQty,
      netQuantity: Math.max(0, safeMath.subtract(newQty, returnedQty))
    };
    updateInvoiceItems(invoiceId, items);
  };

  const updateItemQtyDirectly = (invoiceId, itemIndex, newQty) => {
    if (!selectedInvoice) return;
    const items = [...selectedInvoice.items];
    const item = items[itemIndex];
    if (!item) return;

    const returnedQty = Number(item.returnedQuantity || 0);
    const parsedQty = parseFloat(newQty);
    if (isNaN(parsedQty) || parsedQty <= 0) {
      deleteItemFromInvoice(invoiceId, itemIndex);
      return;
    }

    if (returnedQty > 0 && parsedQty < returnedQty) {
      notifyError('صنف مرتبط بمرتجع', `لا يمكن تقليل كمية الصنف ("${item.name}") عن الكمية المرتجعة منه (${returnedQty} قطعة).`);
      return;
    }

    const price = Number(item.price) || 0;
    const disc = Number(item.itemDiscount ?? item.discount ?? 0);
    const lineGross = safeMath.multiply(price, parsedQty);
    const discAmt = disc !== 0 ? safeMath.calculatePercentage(lineGross, disc) : 0;

    items[itemIndex] = {
      ...item,
      quantity: parsedQty,
      lineGross,
      lineDiscountAmount: discAmt,
      total: safeMath.subtract(lineGross, discAmt),
      returnedQuantity: returnedQty,
      netQuantity: Math.max(0, safeMath.subtract(parsedQty, returnedQty))
    };
    updateInvoiceItems(invoiceId, items, null, true);
  };

  const updateItemPriceDirectly = (invoiceId, itemIndex, newPrice) => {
    if (!selectedInvoice) return;
    const items = [...selectedInvoice.items];
    const item = items[itemIndex];
    if (!item) return;

    const price = parseFloat(newPrice) || 0;
    const qty = Number(item.quantity) || 0;
    const disc = Number(item.itemDiscount ?? item.discount ?? 0);
    const lineGross = safeMath.multiply(price, qty);
    const discAmt = disc !== 0 ? safeMath.calculatePercentage(lineGross, disc) : 0;
    const returnedQty = Number(item.returnedQuantity || 0);

    items[itemIndex] = {
      ...item,
      price,
      lineGross,
      lineDiscountAmount: discAmt,
      total: safeMath.subtract(lineGross, discAmt),
      returnedQuantity: returnedQty,
      netQuantity: Math.max(0, safeMath.subtract(qty, returnedQty))
    };
    updateInvoiceItems(invoiceId, items, null, true);
  };

  const updateItemDiscountDirectly = (invoiceId, itemIndex, newDiscount) => {
    if (!selectedInvoice) return;
    const items = [...selectedInvoice.items];
    const item = items[itemIndex];
    if (!item) return;

    const val = parseFloat(newDiscount);
    const validDisc = isNaN(val) ? 0 : Math.min(100, Math.max(-100, val));
    const price = Number(item.price) || 0;
    const qty = Number(item.quantity) || 0;
    const lineGross = safeMath.multiply(price, qty);
    const discAmt = validDisc !== 0 ? safeMath.calculatePercentage(lineGross, validDisc) : 0;
    const returnedQty = Number(item.returnedQuantity || 0);

    items[itemIndex] = {
      ...item,
      itemDiscount: validDisc,
      discount: validDisc,
      discountPercentage: validDisc,
      lineGross,
      lineDiscountAmount: discAmt,
      total: safeMath.subtract(lineGross, discAmt),
      returnedQuantity: returnedQty,
      netQuantity: Math.max(0, safeMath.subtract(qty, returnedQty))
    };
    updateInvoiceItems(invoiceId, items, null, true);
  };

  const updateInvoiceDiscount = (invoiceId, discountAmount) => {
    if (!selectedInvoice) return;
    const val = parseFloat(discountAmount);
    const validDisc = isNaN(val) || val < 0 ? 0 : val;
    updateInvoiceItems(invoiceId, selectedInvoice.items, { type: 'fixed', amount: validDisc, percentage: 0 });
  };

  // حذف منتج من الفاتورة
  const deleteItemFromInvoice = (invoiceId, itemIndex) => {
    if (!selectedInvoice) return;
    const itemToDelete = selectedInvoice.items[itemIndex];
    if (!itemToDelete) return;

    const returnedQty = Number(itemToDelete.returnedQuantity || 0);
    if (returnedQty > 0) {
      notifyError('صنف مرتبط بمرتجع', `لا يمكن حذف هذا الصنف ("${itemToDelete.name}") لوجود مرتجع مسجل عليه (${returnedQty} قطعة).`);
      return;
    }

    const items = selectedInvoice.items.filter((_, idx) => idx !== itemIndex);
    if (items.length === 0) {
      notifyError('لا يمكن حذف جميع الأصناف من الفاتورة. إذا كنت ترغب في إلغاء الفاتورة بالكامل، استخدم زر "حذف الفاتورة".');
      return;
    }
    updateInvoiceItems(invoiceId, items);
  };

  // إضافة منتج جديد للفاتورة مع دعم تطبيق الخصم
  const handleAddProductToInvoice = (invoiceId, product, customDiscount = null) => {
    if (!selectedInvoice) return;
    const items = [...selectedInvoice.items];
    const existingIndex = items.findIndex(it => it.id === product.id);
    const rawDisc = customDiscount !== null ? customDiscount : newProductDiscount;
    const parsedDisc = parseFloat(rawDisc);
    const discToApply = (!isNaN(parsedDisc) && parsedDisc >= -100 && parsedDisc <= 100) ? parsedDisc : 0;

    if (existingIndex !== -1) {
      const cur = items[existingIndex];
      const newQty = cur.quantity + 1;
      const targetDisc = discToApply !== 0 ? discToApply : (Number(cur.itemDiscount ?? cur.discount) || 0);
      const price = Number(cur.price) || 0;
      const lineGross = safeMath.multiply(price, newQty);
      const discAmt = targetDisc !== 0 ? safeMath.calculatePercentage(lineGross, targetDisc) : 0;
      const retQty = Number(cur.returnedQuantity || 0);

      items[existingIndex] = {
        ...cur,
        quantity: newQty,
        itemDiscount: targetDisc,
        discount: targetDisc,
        discountPercentage: targetDisc,
        lineGross,
        lineDiscountAmount: discAmt,
        total: safeMath.subtract(lineGross, discAmt),
        returnedQuantity: retQty,
        netQuantity: Math.max(0, safeMath.subtract(newQty, retQty))
      };
    } else {
      const price = Number(product.price) || 0;
      const lineGross = safeMath.multiply(price, 1);
      const discAmt = discToApply !== 0 ? safeMath.calculatePercentage(lineGross, discToApply) : 0;

      items.push({
        id: product.id,
        name: product.name,
        price: price,
        quantity: 1,
        itemDiscount: discToApply,
        discount: discToApply,
        discountPercentage: discToApply,
        category: product.category,
        unit: product.unit || 'قطعة',
        lineGross,
        lineDiscountAmount: discAmt,
        total: safeMath.subtract(lineGross, discAmt),
        returnedQuantity: 0,
        netQuantity: 1
      });
    }

    updateInvoiceItems(invoiceId, items);
    notifySuccess(discToApply > 0 ? `تم إضافة الصنف للفاتورة بخصم ${discToApply}%` : 'تم إضافة الصنف للفاتورة');
  };

  // معالج Enter للإضافة السريعة في مودال تعديل الفاتورة بالتقارير
  const handleProdSearchKeyDown = (e) => {
    if (e.key === 'Enter') {
      if (matchedProducts.length === 1) {
        handleAddProductToInvoice(selectedInvoice.id, matchedProducts[0]);
        setProdSearch('');
        soundManager.play('add');
      }
    }
  };

  // حذف الفاتورة بالكامل (حذف فيزيائي نهائي محلي وسحابي وتسجيل شاهد الحذف لمنع الإعادة)
  const handleDeleteInvoice = (invoiceId) => {
    const invoice = allSales.find(sale => String(sale.id) === String(invoiceId));
    if (!invoice) return;

    // فحص الصلاحيات الأمنية قبل إجراء أي تعديل
    const canDelete = user?.role === 'admin' || user?.role === 'manager' || (typeof hasPermission === 'function' && (hasPermission('delete_invoice') || hasPermission('delete_invoices') || hasPermission('delete_sales')));
    if (!canDelete) {
      console.error('[REPORTS DELETE ERROR] orderId:', invoiceId, 'code: 403', 'message: Unauthorized');
      notifyError('غير مصرح لك بحذف الفواتير. هذه الصلاحية للمدير أو الإدارة فقط.');
      return;
    }

    const confirmDelete = async () => {
      try {
        const strId = String(invoiceId);
        console.log('[REPORTS ORDER DELETE]', 'orderId:', strId);

        // 1. محاولة حذف الفاتورة سحابياً أولاً وحماية الصلاحيات
        if (isKeysConfigured && supabase) {
          const { error: cloudError } = await supabase.from('sales').delete().eq('id', strId);
          if (cloudError && (cloudError.code === '42501' || cloudError.status === 403 || cloudError.status === 401)) {
            console.error('[REPORTS DELETE ERROR] orderId:', strId, 'code:', cloudError.code || cloudError.status, 'message:', cloudError.message);
            notifyError('فشل حذف الفاتورة: تم رفض العملية بسبب صلاحيات السحاب.');
            return;
          }
        }

        // 2. تسجيل شاهد الحذف المستدام (Tombstone) لمنع إعادة استرجاع الفاتورة من السحاب
        if (syncManager && typeof syncManager.addDeletedTombstone === 'function') {
          syncManager.addDeletedTombstone('sales', strId);
        }

        // 3. إرجاع الكميات للمخزن
        (invoice.items || []).forEach(item => {
          adjustProductStock(item.id, -item.quantity);
        });

        // 4. حذف الفاتورة صراحة من قاعدة البيانات المحلية المستدامة (IndexedDB)
        await databaseManager.deletePhysical('sales', strId).catch(() => {});
        await databaseManager.delete('sales', strId).catch(() => {});

        // 5. إضافة أمر حذف في الـ Outbox للمزامنة المستدامة
        await databaseManager.addOutboxOp({
          store_name: 'sales',
          record_id: strId,
          operation_type: 'DELETE',
          payload: { id: strId }
        }).catch(() => {});

        // 6. إزالة الفاتورة من سجل المبيعات المحلي
        const sales = JSON.parse(localStorage.getItem('sales') || '[]');
        const updatedSales = sales.filter(sale => String(sale.id) !== strId);
        localStorage.setItem('sales', JSON.stringify(updatedSales));

        // 7. إزالة الفاتورة من الوردية النشطة
        const activeShift = JSON.parse(localStorage.getItem('activeShift') || 'null');
        if (activeShift) {
          activeShift.sales = (activeShift.sales || []).filter(sale => String(sale.id) !== strId);
          activeShift.totalSales = activeShift.sales.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
          activeShift.totalOrders = activeShift.sales.length;
          localStorage.setItem('activeShift', JSON.stringify(activeShift));
        }

        // 8. إزالة الفاتورة من الشفتات السابقة التاريخية
        try {
          const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
          const updatedShifts = shifts.map(shift => {
            if (Array.isArray(shift.sales)) {
              shift.sales = shift.sales.filter(s => String(s.id) !== strId);
              shift.totalSales = shift.sales.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
              shift.totalOrders = shift.sales.length;
            }
            return shift;
          });
          localStorage.setItem('shifts', JSON.stringify(updatedShifts));
        } catch (_) {}

        // 9. تحديث مديونية ومشتريات العميل بعد حذف الفاتورة
        if (invoice.customer?.phone || invoice.customer?.id || invoice.customerId || invoice.customer?.name) {
          try {
            const customers = JSON.parse(localStorage.getItem('customers') || '[]');
            const cIndex = customers.findIndex(c => isSameCustomer(c, invoice.customer));

            if (cIndex !== -1) {
              const targetCustomer = customers[cIndex];
              // حساب المديونية المتبقية الحقيقية من كافة الفواتير الأخرى المتبقية بدقة تامة وبدون تراكم
              const realRemainingDebt = getCustomerExternalSalesDebt(targetCustomer, strId, updatedSales);
              const remainingCustSales = updatedSales.filter(s => isSameCustomerRecord(s, targetCustomer));
              const realTotalSpent = remainingCustSales.reduce((sum, s) => safeMath.add(sum, Number(s.total || 0)), 0);
              const realOrders = remainingCustSales.length;

              targetCustomer.debt = realRemainingDebt;
              targetCustomer.totalSpent = realTotalSpent;
              targetCustomer.orders = realOrders;

              localStorage.setItem('customers', JSON.stringify(customers));
              await databaseManager.update('customers', targetCustomer).catch(() => {});
              try { publish(EVENTS.CUSTOMERS_CHANGED, { type: 'update', customer: targetCustomer, customers }); } catch (_) {}
            }
          } catch (e) {
            console.error("Error updating customer stats on delete invoice:", e);
          }
        }

        setAllSales(prev => prev.filter(s => String(s.id) !== strId));
        setShowInvoiceModal(false);
        setSelectedInvoice(null);
        closeConfirmModal();
        notifySuccess('تم حذف الفاتورة نهائياً بنجاح');
        if (backUrl) {
          navigate(backUrl);
          setBackUrl(null);
        }

        // إطلاق مزامنة خلفية لتأكيد الحذف صراحة
        syncManager.syncStore('sales').catch(() => {});
        try { publish(EVENTS.INVOICES_CHANGED, { type: 'delete', invoiceId: strId }); } catch (_) {}
      } catch (error) {
        console.error('[REPORTS DELETE ERROR] orderId:', invoiceId, 'code: 500', 'message:', error?.message || error);
        notifyError('خطأ في حذف الفاتورة');
      }
    };

    setConfirmModal({
      isOpen: true,
      title: 'حذف الفاتورة نهائياً',
      content: (
        <div className="text-right text-slate-700 space-y-1 mb-4">
          <p>رقم الفاتورة: <strong className="font-mono">#{invoice.id}</strong></p>
          <p>العميل: <strong>{invoice.customer?.name || 'غير حدد'}</strong></p>
          <p>المبلغ الإجمالي: <strong>{invoice.total} ج.م</strong></p>
        </div>
      ),
      message: 'تنبيه: سيتم مسح الفاتورة تماماً وإرجاع كافة المنتجات للمخازن، هذا الإجراء لا يمكن التراجع عنه!',
      onConfirm: confirmDelete
    });
  };

  const getInvoiceRemaining = (invoice) => {
    if (!invoice) return 0;
    const isRet = Boolean(
      invoice.isReturn || 
      invoice.type === 'return' || 
      String(invoice.id || '').startsWith('RET-') || 
      String(invoice.invoiceId || '').startsWith('RET-')
    );
    if (isRet) return 0;

    let baseTotal = Number(invoice.total || 0);
    if (invoice.returnedTotal && !invoice.settlements?.some(st => st.type === 'return_credit')) {
      baseTotal = Math.max(0, safeMath.subtract(baseTotal, Number(invoice.returnedTotal || 0)));
    }

    if (invoice.downPayment?.enabled) {
      return invoice.downPayment.remaining !== undefined 
        ? Number(invoice.downPayment.remaining) || 0 
        : Math.max(0, safeMath.subtract(baseTotal, Number(invoice.downPayment.amount || 0)));
    }
    if (invoice.paymentStatus === 'complete' && invoice.downPayment && invoice.downPayment.enabled === false &&
        invoice.downPayment.remaining !== undefined && Number(invoice.downPayment.remaining) <= 0) {
      return 0; // فاتورة مسددة بالكامل
    }
    if (invoice.paymentMethod === 'deferred' || invoice.paymentStatus === 'partial') {
      const settlementsSum = (invoice.settlements || []).reduce((sum, s) => sum + (Number(s.amount) || 0), 0) + 
                             (invoice.settlement ? Number(invoice.settlement.amount) || 0 : 0);
      return Math.max(0, safeMath.subtract(baseTotal, settlementsSum));
    }
    if (invoice.remaining !== undefined && Number(invoice.remaining) > 0) {
      return Number(invoice.remaining);
    }
    return 0;
  };

  // سداد المبلغ المتبقي (عربون)
  const handlePayRemaining = (invoiceId) => {
    let invoice = allSales.find(sale => String(sale.id) === String(invoiceId));
    
    // إذا لم تكن الفاتورة محملة في allSales بعد، نبحث عنها مباشرة في التخزين المؤقت والمحلي
    if (!invoice) {
      try {
        const rawSales = storageOptimizer.get('sales', JSON.parse(localStorage.getItem('sales') || '[]'));
        invoice = rawSales.find(s => String(s.id) === String(invoiceId));
      } catch (_) {}
    }
    if (!invoice) {
      try {
        const activeShift = storageOptimizer.get('activeShift', JSON.parse(localStorage.getItem('activeShift') || '{}'));
        invoice = (activeShift?.sales || []).find(s => String(s.id) === String(invoiceId));
      } catch (_) {}
    }

    if (!invoice) {
      notifyError('لم يتم العثور على الفاتورة رقم ' + invoiceId);
      return;
    }

    const calcRemaining = getInvoiceRemaining(invoice);

    if (calcRemaining <= 0) {
      notifyError('هذه الفاتورة مسددة بالكامل ولا يوجد مبلغ متبقي عليها');
      return;
    }

    setSettlementInvoiceId(invoice.id);
    setSettlementRemaining(Number(calcRemaining) || 0);
    setSettlementAmount(Number(calcRemaining) || 0);
    setSettlementMethod('cash');
    setShowSettlementModal(true);
  };

  const confirmPayRemaining = () => {
    try {
      const amountPaid = parseFloat(settlementAmount) || 0;
      if (amountPaid <= 0 || amountPaid > settlementRemaining) {
        notifyError('برجاء إدخال مبلغ صحيح لا يتجاوز المبلغ المتبقي');
        return;
      }
      
      const invoiceId = settlementInvoiceId;
      const customerInvoice = allSales.find(s => String(s.id) === String(invoiceId));
      const method = settlementMethod;
      const newRemaining = Math.max(0, safeMath.subtract(settlementRemaining, amountPaid));
      const isComplete = newRemaining <= 0;

      const activeShift = JSON.parse(localStorage.getItem('activeShift') || 'null');
      const activeShiftId = (activeShift && activeShift.status === 'active') ? activeShift.id : null;
      
      const settlementData = {
        method,
        amount: amountPaid,
        timestamp: new Date().toISOString(),
        shiftId: activeShiftId
      };

      const updateInvoiceData = (sale) => {
        const existingNonReturnSum = (sale.settlements || [])
          .filter(st => st && st.type !== 'return_credit')
          .reduce((sum, st) => safeMath.add(sum, Number(st.amount) || 0), 0);
        const preservedInitialDp = sale.initialDownPaymentAmount !== undefined
          ? Number(sale.initialDownPaymentAmount)
          : Math.max(0, safeMath.subtract(Number(sale.downPayment?.amount || 0), existingNonReturnSum));
        return {
          ...sale,
          initialDownPaymentAmount: preservedInitialDp,
          settlements: [...(sale.settlements || []), ...(sale.settlement ? [sale.settlement] : []), settlementData],
          settlement: undefined,
          downPayment: {
            ...sale.downPayment,
            remaining: newRemaining,
            amount: safeMath.add(Number(sale.downPayment?.amount || 0), amountPaid),
            enabled: !isComplete
          },
          paymentStatus: isComplete ? 'complete' : 'partial',
          updated_at: new Date().toISOString(),
          sync_status: 'pending'
        };
      };

      let foundInAllSales = false;
      const updatedSales = allSales.map(sale => {
        if (String(sale.id) === String(invoiceId) && (!customerInvoice || isSameInvoiceTransaction(sale, customerInvoice))) {
          foundInAllSales = true;
          return updateInvoiceData(sale);
        }
        return sale;
      });
      if (!foundInAllSales && selectedInvoice && String(selectedInvoice.id) === String(invoiceId)) {
        updatedSales.unshift(updateInvoiceData(selectedInvoice));
      }

      storageOptimizer.setImmediate('sales', updatedSales);
      localStorage.setItem('sales', JSON.stringify(updatedSales));
      
      // تحديث الوردية النشطة
      if (activeShift && Array.isArray(activeShift.sales)) {
        activeShift.sales = activeShift.sales.map(s => {
          if (String(s.id) === String(invoiceId) && (!customerInvoice || isSameInvoiceTransaction(s, customerInvoice))) {
            return {
...updateInvoiceData(s)
            };
          }
          return s;
        });
        storageOptimizer.setImmediate('activeShift', activeShift);
        localStorage.setItem('activeShift', JSON.stringify(activeShift));
      }

      // تحديث الشفتات السابقة
      try {
        const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
        const updatedShifts = shifts.map(shift => {
          const saleIdx = (shift.sales || []).findIndex(s => String(s.id) === String(invoiceId) && (!customerInvoice || isSameInvoiceTransaction(s, customerInvoice)));
          if (saleIdx !== -1) {
            shift.sales[saleIdx] = {
...updateInvoiceData(shift.sales[saleIdx])
            };
            shift.totalSales = shift.sales.reduce((sum, s) => sum + (Number(s.total) || 0), 0);
          }
          return shift;
        });
        localStorage.setItem('shifts', JSON.stringify(updatedShifts));
      } catch (err) {}

      // تحديث مديونية العميل في سجل العملاء
      if (customerInvoice && (customerInvoice.customer?.phone || customerInvoice.customer?.id || customerInvoice.customerId || customerInvoice.customer?.name)) {
        try {
          const customers = JSON.parse(localStorage.getItem('customers') || '[]');
          const cIndex = customers.findIndex(c => isSameCustomer(c, customerInvoice.customer));

          if (cIndex !== -1) {
            customers[cIndex].debt = Math.max(0, safeMath.subtract(customers[cIndex].debt || 0, amountPaid));
            localStorage.setItem('customers', JSON.stringify(customers));
            databaseManager.update('customers', customers[cIndex]).catch(() => {});
            try { publish(EVENTS.CUSTOMERS_CHANGED, { type: 'update', customer: customers[cIndex], customers }); } catch (_) {}
          }
        } catch (e) {
          console.error("Error updating customer debt in settlement:", e);
        }
      }

      const updatedSaleObj = updatedSales.find(s => String(s.id) === String(invoiceId));
      if (updatedSaleObj) {
        syncManager.markPending('sales', updatedSaleObj).catch(() => {});
        syncManager.syncStore('sales').catch(() => {});
      }

      setAllSales(updatedSales);
      setShowSettlementModal(false);
      setShowInvoiceModal(false);
      setSelectedInvoice(null);
      notifySuccess(isComplete ? 'تم سداد المبلغ المتبقي وإغلاق الفاتورة بنجاح' : `تم سداد ${amountPaid} بنجاح، المتبقي ${newRemaining}`);
      window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'sales' } }));
      window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'shift' } }));
      window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'customers' } }));
      if (backUrl) {
        navigate(backUrl);
        setBackUrl(null);
      }
      try { publish(EVENTS.INVOICES_CHANGED, { type: 'settled', invoiceId }); } catch (_) {}
    } catch (error) {
      console.error('Error paying remaining:', error);
      notifyError('خطأ في سداد المتبقي');
    }
  };

  // طباعة الفاتورة
  const reprintInvoice = async (invoice, options = {}) => {
    const showPreviousDebt = options.showPreviousDebt !== undefined
      ? options.showPreviousDebt
      : (invoice.showPreviousDebt !== undefined
        ? invoice.showPreviousDebt
        : showPreviousDebtInPrint);

    try {
      if (thermalPrinter && typeof thermalPrinter.printInvoice === 'function') {
        const ok = await thermalPrinter.printInvoice(invoice, { ...options, showPreviousDebt }).catch(() => false);
        if (ok) {
          notifySuccess('تمت الطباعة بنجاح عبر الطابعة الحرارية');
          return;
        }
      }
    } catch (_) {}

    // طباعة المتصفح عبر القالب الموحد الذي يدعم فواتير البيع والمرتجعات
    try {
      const storeInfo = JSON.parse(localStorage.getItem('storeInfo') || '{}');
      const printContent = generateInvoiceHtml(invoice, storeInfo, { isPdf: false, ...options, showPreviousDebt });
      const printWindow = window.open('', '_blank');
      if (printWindow) {
        printWindow.document.write(printContent);
        printWindow.document.close();
        notifySuccess('تم إرسال الفاتورة للطابعة');
        return;
      }
    } catch (_) {}

    printInvoiceBrowser(invoice, { ...options, showPreviousDebt });
  };

  // دوال طباعة وإرسال المرتجعات الفردية من سجل المرتجعات
  const handlePrintReturnEntry = (retEntry) => {
    const returnInv = {
      id: retEntry.id,
      invoiceId: retEntry.returnInvoiceId || retEntry.id,
      refInvoiceId: retEntry.refInvoiceId,
      type: 'return',
      isReturn: true,
      date: retEntry.timestamp || retEntry.date,
      timestamp: retEntry.timestamp || retEntry.date,
      customer: retEntry.customer || { name: 'عميل نقدي' },
      items: retEntry.items || [
        {
          id: retEntry.item?.id,
          name: retEntry.item?.name,
          quantity: retEntry.item?.quantity,
          price: retEntry.item?.unitPrice || (retEntry.amount / (retEntry.item?.quantity || 1)),
          unitPrice: retEntry.item?.unitPrice,
          total: retEntry.amount
        }
      ],
      subtotal: retEntry.amount,
      total: retEntry.amount,
      refundTotal: retEntry.amount,
      paymentMethod: retEntry.settlementMethod?.includes('حساب') || retEntry.refundMethod === 'deferred' ? 'deferred' : 'cash',
      refundMethod: retEntry.settlementMethod?.includes('حساب') || retEntry.refundMethod === 'deferred' ? 'deferred' : 'cash',
      settlementMethod: retEntry.settlementMethod || 'رد نقدي (كاش)',
      cashier: user?.username || 'المسؤول'
    };
    reprintInvoice(returnInv);
  };

  const handleWhatsAppReturnEntry = (retEntry) => {
    const returnInv = {
      id: retEntry.id,
      invoiceId: retEntry.returnInvoiceId || retEntry.id,
      refInvoiceId: retEntry.refInvoiceId,
      type: 'return',
      isReturn: true,
      date: retEntry.timestamp || retEntry.date,
      timestamp: retEntry.timestamp || retEntry.date,
      customer: retEntry.customer || { name: 'عميل نقدي' },
      items: retEntry.items || [
        {
          id: retEntry.item?.id,
          name: retEntry.item?.name,
          quantity: retEntry.item?.quantity,
          price: retEntry.item?.unitPrice || (retEntry.amount / (retEntry.item?.quantity || 1)),
          unitPrice: retEntry.item?.unitPrice,
          total: retEntry.amount
        }
      ],
      subtotal: retEntry.amount,
      total: retEntry.amount,
      refundTotal: retEntry.amount,
      paymentMethod: retEntry.settlementMethod?.includes('حساب') || retEntry.refundMethod === 'deferred' ? 'deferred' : 'cash',
      refundMethod: retEntry.settlementMethod?.includes('حساب') || retEntry.refundMethod === 'deferred' ? 'deferred' : 'cash',
      settlementMethod: retEntry.settlementMethod || 'رد نقدي (كاش)',
      cashier: user?.username || 'المسؤول'
    };
    const sInfo = (() => { try { return JSON.parse(localStorage.getItem('storeInfo') || '{}'); } catch (_) { return {}; } })();
    sendWhatsAppInvoice(returnInv, { notifySuccess, notifyError, storeInfo: sInfo });
  };

  // معالجات مودال فاتورة المرتجع
  const handleOpenReturnModal = (inv) => {
    // 1. منع عمل مرتجع من فاتورة هي مرتجع بالفعل
    if (inv.isReturn || inv.type === 'return') {
      notifyError('إجراء غير متاح', 'هذه الفاتورة هي فاتورة مرتجع بالفعل! لا يمكن عمل مرتجع من فاتورة مرتجع.');
      return;
    }

    // 2. فحص الكميات المرتجعة سابقاً من هذه الفاتورة
    const existingReturns = (() => {
      try { return JSON.parse(localStorage.getItem('returns') || '[]'); } catch (_) { return []; }
    })();
    const invoiceReturns = existingReturns.filter(ret => String(ret.refInvoiceId) === String(inv.id));
    const returnedQuantitiesByItem = {};
    invoiceReturns.forEach(ret => {
      const itemId = ret.item?.id;
      if (itemId) {
        returnedQuantitiesByItem[itemId] = safeMath.add(
          Number(returnedQuantitiesByItem[itemId] || 0),
          Number(ret.item?.quantity || 0)
        );
      }
    });

    (inv.items || []).forEach(it => {
      const prev = Number(returnedQuantitiesByItem[it.id] || 0);
      const onIt = Number(it.returnedQuantity || 0);
      if (onIt > prev) {
        returnedQuantitiesByItem[it.id] = onIt;
      }
    });

    const allItemsFullyReturned = (inv.items || []).every(item => {
      const returnedQty = Number(returnedQuantitiesByItem[item.id] || 0);
      return returnedQty >= Number(item.quantity || 0);
    });

    if (allItemsFullyReturned && (inv.items || []).length > 0) {
      notifyError('الفاتورة مسترجعة بالكامل', `تم إرجاع جميع أصناف الفاتورة رقم #${inv.id} بالكامل مسبقاً في مرتجعات سابقة.`);
      return;
    }

    // 3. فحص بيانات ومديونية العميل الحالية
    const customersList = (() => {
      try { return JSON.parse(localStorage.getItem('customers') || '[]'); } catch (_) { return []; }
    })();
    const currentCust = customersList.find(c => isSameCustomer(c, inv.customer));
    const currentDebt = Number(currentCust?.debt || 0);
    const isCashCust = !currentCust || !inv.customer?.name || inv.customer?.name === 'عميل نقدي' || inv.customer?.name === 'غير محدد';

    soundManager.play('openWindow');
    setReturnTargetInvoice(inv);
    setReturnPreviouslyReturnedQtys(returnedQuantitiesByItem);
    setReturnCustomerDebt(currentDebt);
    setReturnIsCashCustomer(isCashCust);
    setReturnCustomerObj(currentCust);

    const initialQtys = {};
    (inv.items || []).forEach(it => {
      initialQtys[it.id] = 0;
    });
    setReturnQuantities(initialQtys);

    // اختيار طريقة الرد المناسبة تلقائياً
    setReturnRefundMethod(currentDebt > 0 && !isCashCust ? 'debt_reduction' : 'cash');
    setShowReturnModal(true);
  };

  const handleReturnQtyChange = (itemId, maxQty, delta) => {
    setReturnQuantities(prev => {
      const current = Number(prev[itemId] || 0);
      const next = Math.max(0, Math.min(maxQty, current + delta));
      return { ...prev, [itemId]: next };
    });
  };

  const handleReturnQtyInput = (itemId, maxQty, val) => {
    const num = parseFloat(val);
    const safeVal = isNaN(num) ? 0 : Math.max(0, Math.min(maxQty, num));
    setReturnQuantities(prev => ({ ...prev, [itemId]: safeVal }));
  };

  const calculateReturnTotal = () => {
    if (!returnTargetInvoice || !returnTargetInvoice.items) return 0;
    return returnTargetInvoice.items.reduce((sum, item) => {
      const qty = Number(returnQuantities[item.id] || 0);
      if (qty <= 0) return sum;
      const discPct = Number(item.itemDiscount ?? item.discount ?? item.discountPercentage) || 0;
      const grossPrice = Number(item.price || 0);
      const netUnitPrice = (item.total && item.quantity)
        ? safeMath.fromCents(Math.round(safeMath.toCents(Number(item.total)) / Number(item.quantity)))
        : (discPct !== 0 ? safeMath.subtract(grossPrice, safeMath.calculatePercentage(grossPrice, discPct)) : grossPrice);
      return safeMath.add(sum, safeMath.multiply(qty, netUnitPrice));
    }, 0);
  };

  const handleConfirmReturnInvoice = async () => {
    if (!returnTargetInvoice) return;
    const returnTotal = calculateReturnTotal();
    if (returnTotal <= 0) {
      notifyError('تنبيه', 'يرجى تحديد كمية صنف واحد على الأقل لإرجاعه');
      return;
    }

    // ── فحص حالات الأخطاء والمديونية عند اختيار الخصم من الحساب ──
    if (returnRefundMethod === 'debt_reduction') {
      if (returnIsCashCustomer || !returnCustomerObj) {
        notifyError('العميل غير مسجل', 'لا يمكن الخصم من الحساب لعميل نقدي ليس له ملف مسجل. يرجى اختيار (رد نقدي كاش).');
        return;
      }

      if (returnCustomerDebt <= 0) {
        notifyError('لا توجد مديونية للخصم منها', `العميل "${returnCustomerObj.name}" ليس عليه أي مديونية سابقة (المديونية الحالية: 0 ج.م). الحساب خالص، يرجى اختيار (رد نقدي كاش).`);
        return;
      }
    }

    try {
      const returnInvoiceId = getNextReturnId();
      const activeShift = JSON.parse(localStorage.getItem('activeShift') || 'null');

      // 1. إعادة المنتجات المرتجعة للمخزن (+Stock)
      const currentProducts = JSON.parse(localStorage.getItem('products') || '[]');
      let productsModified = false;
      const updatedProducts = currentProducts.map(p => {
        const rQty = Number(returnQuantities[p.id] || 0);
        if (rQty > 0) {
          productsModified = true;
          return {
            ...p,
            stock: safeMath.add(Number(p.stock || 0), rQty)
          };
        }
        return p;
      });
      if (productsModified) {
        localStorage.setItem('products', JSON.stringify(updatedProducts));
        try { storageOptimizer.setImmediate('products', updatedProducts); } catch (_) {}
        for (const p of updatedProducts) {
          if (Number(returnQuantities[p.id] || 0) > 0) {
            databaseManager.update('products', p).catch(() => {});
          }
        }
        try { publish(EVENTS.PRODUCTS_CHANGED, { type: 'stock_update_after_return', products: updatedProducts }); } catch (_) {}
        try { window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'products' } })); } catch (_) {}
      }

      // 2. حسابات التسوية والمديونية الدقيقة
      let prevDebt = returnCustomerDebt;
      let newDebt = prevDebt;
      let debtDeducted = 0;
      let cashRefundFromDrawer = 0;

      if (returnRefundMethod === 'debt_reduction') {
        if (prevDebt >= returnTotal) {
          debtDeducted = returnTotal;
          cashRefundFromDrawer = 0;
          newDebt = safeMath.subtract(prevDebt, returnTotal);
        } else {
          // تسوية مركبة: تصفية المديونية بالكامل + رد الفارق نقداً
          debtDeducted = prevDebt;
          cashRefundFromDrawer = safeMath.subtract(returnTotal, prevDebt);
          newDebt = 0;
        }

        if (returnCustomerObj) {
          const customers = JSON.parse(localStorage.getItem('customers') || '[]');
          const cIdx = customers.findIndex(c => isSameCustomer(c, returnCustomerObj));
          const updatedCustomer = {
            ...returnCustomerObj,
            debt: newDebt,
            totalSpent: Math.max(0, safeMath.subtract(returnCustomerObj.totalSpent || 0, returnTotal)),
            lastVisit: getCurrentDate().split('T')[0]
          };
          if (cIdx !== -1) {
            customers[cIdx] = updatedCustomer;
          } else {
            customers.push(updatedCustomer);
          }
          localStorage.setItem('customers', JSON.stringify(customers));
          databaseManager.update('customers', updatedCustomer).catch(() => {});
          try { publish(EVENTS.CUSTOMERS_CHANGED, { type: 'update', customer: updatedCustomer, customers }); } catch (_) {}
        }
      } else {
        // رد نقدي بالكامل
        cashRefundFromDrawer = returnTotal;
        debtDeducted = 0;
        newDebt = prevDebt;
      }

      // 3. تجهيز حركات المرتجع الفردية وسجل المرتجعات
      const returnedItemsList = (returnTargetInvoice.items || [])
        .filter(it => Number(returnQuantities[it.id] || 0) > 0)
        .map(it => {
          const q = Number(returnQuantities[it.id] || 0);
          const p = Number(it.price || 0);
          const discPct = Number(it.itemDiscount ?? it.discount ?? it.discountPercentage) || 0;
          const netUnitPrice = (it.total && it.quantity)
            ? safeMath.fromCents(Math.round(safeMath.toCents(Number(it.total)) / Number(it.quantity)))
            : (discPct !== 0 ? safeMath.subtract(p, safeMath.calculatePercentage(p, discPct)) : p);
          const lineTotal = safeMath.multiply(q, netUnitPrice);
          return {
            id: it.id,
            name: it.name,
            quantity: q,
            price: p,
            unitPrice: p,
            itemDiscount: discPct,
            netUnitPrice: netUnitPrice,
            total: lineTotal
          };
        });

      const returnEntries = returnedItemsList.map(it => ({
        id: `RET_${Date.now()}_${it.id}_${Math.random().toString(36).substr(2, 6)}`,
        timestamp: getCurrentDate(),
        date: getCurrentDate(),
        refInvoiceId: returnTargetInvoice.id,
        returnInvoiceId: returnInvoiceId,
        customer: returnCustomerObj || returnTargetInvoice.customer || { name: 'عميل نقدي' },
        item: {
          id: it.id,
          name: it.name,
          quantity: it.quantity,
          unitPrice: it.price,
          netUnitPrice: it.netUnitPrice,
          itemDiscount: it.itemDiscount
        },
        amount: it.total,
        settlementMethod: returnRefundMethod === 'debt_reduction'
          ? (cashRefundFromDrawer > 0 ? `خصم مديونية (${debtDeducted} ج.م) + كاش (${cashRefundFromDrawer} ج.م)` : 'خصم من مديونية العميل')
          : 'رد نقدي (كاش)',
        shiftId: activeShift?.id || null
      }));

      try {
        const existingReturns = JSON.parse(localStorage.getItem('returns') || '[]');
        localStorage.setItem('returns', JSON.stringify([...existingReturns, ...returnEntries]));
        for (const ret of returnEntries) {
          databaseManager.add('returns', ret).catch(() => {});
        }
        try { publish(EVENTS.RETURNS_CHANGED, { type: 'create', returns: returnEntries }); } catch (_) {}
      } catch (_) {}

      // 4. تحديث الوردية النشطة (المبالغ المصروفة كاش فقط من الدرج)
      if (activeShift && activeShift.status === 'active') {
        const updatedShift = {
          ...activeShift,
          returns: [...(activeShift.returns || []), ...returnEntries],
          totalRefunds: safeMath.add(activeShift.totalRefunds || 0, cashRefundFromDrawer),
          lastActivity: getCurrentDate(),
          updated_at: new Date().toISOString()
        };
        localStorage.setItem('activeShift', JSON.stringify(updatedShift));
        try { window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'shift' } })); } catch (_) {}
      }

      // 5. تجهيز وتحديث الفاتورة الأصلية (تثبيت الكميات المرتجعة، صافي الفاتورة، وتعديل المديونية)
      const updatedOriginalInvoice = { ...returnTargetInvoice };

      // تحديث كميات الأصناف المرتجعة والصافية في الفاتورة الأصلية
      updatedOriginalInvoice.items = (updatedOriginalInvoice.items || []).map(it => {
        const rQty = Number(returnQuantities[it.id] || 0);
        if (rQty > 0) {
          const prevRetQty = Number(it.returnedQuantity || 0);
          const newRetQty = safeMath.add(prevRetQty, rQty);
          return {
            ...it,
            returnedQuantity: newRetQty,
            netQuantity: Math.max(0, safeMath.subtract(Number(it.quantity || 0), newRetQty))
          };
        }
        return it;
      });

      const currentReturnedTotal = safeMath.add(Number(updatedOriginalInvoice.returnedTotal || 0), returnTotal);
      updatedOriginalInvoice.returnedTotal = currentReturnedTotal;
      updatedOriginalInvoice.netTotal = Math.max(0, safeMath.subtract(Number(updatedOriginalInvoice.total || 0), currentReturnedTotal));
      updatedOriginalInvoice.hasReturns = true;
      updatedOriginalInvoice.returnInvoices = [...(updatedOriginalInvoice.returnInvoices || []), returnInvoiceId];

      // إذا تم خصم قيمة من مديونية العميل، نخصمها من الرصيد المتبقي على هذه الفاتورة بحد أقصى المتبقي عليها مع تسجيل قيد return_credit لمنع الخصم المزدوج
      if (debtDeducted > 0) {
        if (updatedOriginalInvoice.downPayment && updatedOriginalInvoice.downPayment.enabled) {
          const curRemaining = Number(updatedOriginalInvoice.downPayment.remaining || 0);
          const appliedOnThisInv = Math.min(curRemaining, debtDeducted);
          const newRemaining = Math.max(0, safeMath.subtract(curRemaining, appliedOnThisInv));
          updatedOriginalInvoice.downPayment = {
            ...updatedOriginalInvoice.downPayment,
            remaining: newRemaining,
            enabled: newRemaining > 0
          };
          if (appliedOnThisInv > 0) {
            const returnCreditSettlement = {
              id: `SET-RET-${returnInvoiceId}`,
              returnInvoiceId: returnInvoiceId,
              date: getCurrentDate(),
              timestamp: getCurrentDate(),
              amount: appliedOnThisInv,
              method: 'debt_reduction',
              type: 'return_credit',
              note: `خصم مرتجع فاتورة #${returnInvoiceId}`
            };
            updatedOriginalInvoice.settlements = [...(updatedOriginalInvoice.settlements || []), returnCreditSettlement];
          }
          if (newRemaining <= 0) {
            updatedOriginalInvoice.paymentStatus = 'complete';
          }
        } else if (updatedOriginalInvoice.paymentMethod === 'deferred' || updatedOriginalInvoice.paymentStatus === 'partial') {
          const prevSettlementsSum = (updatedOriginalInvoice.settlements || []).reduce((sum, st) => safeMath.add(sum, Number(st.amount) || 0), 0)
            + (updatedOriginalInvoice.settlement ? Number(updatedOriginalInvoice.settlement.amount) || 0 : 0);
          const curRemaining = Math.max(0, safeMath.subtract(Number(updatedOriginalInvoice.total || 0), prevSettlementsSum));
          const appliedOnThisInv = Math.min(curRemaining, debtDeducted);
          if (appliedOnThisInv > 0) {
            const returnCreditSettlement = {
              id: `SET-RET-${returnInvoiceId}`,
              returnInvoiceId: returnInvoiceId,
              date: getCurrentDate(),
              timestamp: getCurrentDate(),
              amount: appliedOnThisInv,
              method: 'debt_reduction',
              type: 'return_credit',
              note: `خصم مرتجع فاتورة #${returnInvoiceId}`
            };
            updatedOriginalInvoice.settlements = [...(updatedOriginalInvoice.settlements || []), returnCreditSettlement];
          }
          const totalSettlements = safeMath.add(prevSettlementsSum, appliedOnThisInv);
          if (safeMath.subtract(Number(updatedOriginalInvoice.total || 0), totalSettlements) <= 0) {
            updatedOriginalInvoice.paymentStatus = 'complete';
          }
        }
      }

      // 6. إنشاء فاتورة المرتجع وحفظها في المبيعات
      const returnSale = {
        id: returnInvoiceId,
        invoiceId: returnInvoiceId,
        refInvoiceId: returnTargetInvoice.id,
        type: 'return',
        isReturn: true,
        date: getCurrentDate(),
        timestamp: getCurrentDate(),
        items: returnedItemsList,
        subtotal: returnTotal,
        total: returnTotal,
        refundTotal: returnTotal,
        paymentMethod: returnRefundMethod === 'debt_reduction' ? 'debt_reduction' : 'cash',
        refundMethod: returnRefundMethod === 'debt_reduction' ? 'debt_reduction' : 'cash',
        customer: returnCustomerObj || returnTargetInvoice.customer || { name: 'عميل نقدي' },
        cashier: user?.username || 'المسؤول',
        settlementMethod: returnRefundMethod === 'debt_reduction'
          ? (cashRefundFromDrawer > 0 
              ? `خصم مديونية (${debtDeducted.toLocaleString('en-US')} ج.م) + رد نقدي (${cashRefundFromDrawer.toLocaleString('en-US')} ج.م)`
              : 'خصم من مديونية العميل بالكامل')
          : 'رد نقدي (كاش)',
        debtDeducted,
        cashRefunded: cashRefundFromDrawer,
        customerPreviousDebt: prevDebt,
        customerNewTotalDebt: newDebt,
        shiftId: activeShift?.id || null
      };

      const currentSales = JSON.parse(localStorage.getItem('sales') || '[]');
      const origSaleIdx = currentSales.findIndex(s => String(s.id) === String(updatedOriginalInvoice.id) || (s.invoiceId && String(s.invoiceId) === String(updatedOriginalInvoice.id)));
      if (origSaleIdx !== -1) {
        currentSales[origSaleIdx] = updatedOriginalInvoice;
      }
      const updatedSalesList = [returnSale, ...currentSales];
      localStorage.setItem('sales', JSON.stringify(updatedSalesList));
      try { storageOptimizer.setImmediate('sales', updatedSalesList); } catch (_) {}
      const nowReturnIso = new Date().toISOString();
      const stampedReturnSale = { ...returnSale, updated_at: nowReturnIso, sync_status: 'pending' };
      const stampedOrigInv = { ...updatedOriginalInvoice, updated_at: nowReturnIso, sync_status: 'pending' };
      await syncManager.markPending('sales', stampedReturnSale).catch(() => databaseManager.add('sales', stampedReturnSale).catch(() => {}));
      await syncManager.markPending('sales', stampedOrigInv).catch(() => databaseManager.update('sales', stampedOrigInv).catch(() => {}));
      syncManager.syncStore('sales').catch(() => {});

      // تحديث الفاتورة الأصلية في الوردية النشطة إذا كانت بها
      if (activeShift && Array.isArray(activeShift.sales)) {
        const shIdx = activeShift.sales.findIndex(s => String(s.id) === String(updatedOriginalInvoice.id));
        if (shIdx !== -1) {
          activeShift.sales[shIdx] = updatedOriginalInvoice;
          localStorage.setItem('activeShift', JSON.stringify(activeShift));
        }
      }

      // تحديث الفاتورة الأصلية في الشفتات المؤرشفة إن وجدت
      try {
        const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
        let shiftModified = false;
        shifts.forEach(sh => {
          if (Array.isArray(sh.sales)) {
            const sIdx = sh.sales.findIndex(s => String(s.id) === String(updatedOriginalInvoice.id));
            if (sIdx !== -1) {
              sh.sales[sIdx] = updatedOriginalInvoice;
              shiftModified = true;
            }
          }
        });
        if (shiftModified) {
          localStorage.setItem('shifts', JSON.stringify(shifts));
          shifts.forEach(sh => databaseManager.update('shifts', sh).catch(() => {}));
        }
      } catch (_) {}

      setAllSales(prev => [returnSale, ...prev.map(s => String(s.id) === String(updatedOriginalInvoice.id) ? updatedOriginalInvoice : s)]);
      if (selectedInvoice && String(selectedInvoice.id) === String(updatedOriginalInvoice.id)) {
        setSelectedInvoice(updatedOriginalInvoice);
      }
      setShowReturnModal(false);
      soundManager.play('success');

      if (returnRefundMethod === 'debt_reduction') {
        if (cashRefundFromDrawer > 0) {
          notifySuccess('تم إصدار فاتورة المرتجع', `تم تصفية مديونية العميل بالكامل (${debtDeducted.toLocaleString('en-US')} ج.م) وصرف الفارق (${cashRefundFromDrawer.toLocaleString('en-US')} ج.م) كاش من الدرج.`);
        } else {
          notifySuccess('تم إصدار فاتورة المرتجع', `تم خصم ${debtDeducted.toLocaleString('en-US')} ج.م من حساب العميل. المديونية المتبقية: ${newDebt.toLocaleString('en-US')} ج.م.`);
        }
      } else {
        notifySuccess('تم إصدار فاتورة المرتجع', `تم إتمام المرتجع وصرف مبلغ ${returnTotal.toLocaleString('en-US')} ج.م نقداً من الدرج للعميل.`);
      }

      // طباعة الفاتورة تلقائياً
      reprintInvoice(returnSale);

    } catch (err) {
      console.error('Error confirming return invoice:', err);
      notifyError('خطأ أثناء إتمام المرتجع');
    }
  };

  const printInvoiceBrowser = (invoice, options = {}) => {
    try {
      const storeInfo = JSON.parse(localStorage.getItem('storeInfo') || '{}');
      const posSettings = JSON.parse(localStorage.getItem('pos-settings') || '{}');
      const showPreviousDebt = options.showPreviousDebt !== undefined
        ? options.showPreviousDebt
        : (invoice.showPreviousDebt !== undefined
          ? invoice.showPreviousDebt
          : (storeInfo.showPreviousDebtOnInvoice ?? posSettings.showPreviousDebtOnInvoice ?? true));
      const subtotal = invoice.subtotal || 0;
      const total = invoice.total || 0;
      const discountAmount = invoice.discountAmount || 0;
      const taxAmount = invoice.taxAmount || 0;
      const remainingAmount = invoice.downPayment?.remaining || 0;
      const invoiceId = invoice.id;
      const addedItemsAmount = Number(invoice.addedItemsAmount || 0);
      const addedItemsPaidCash = Number(invoice.addedItemsPaidCash || 0);
      
      const logoSrc = storeInfo.logo || '';
      const currentDate = formatDate(invoice.date || invoice.timestamp || new Date());
      const cashierName = invoice.cashier || user?.username || 'غير محدد';
      const paymentMethodText = invoice.paymentMethod === 'cash' ? '💵 نقدي' : invoice.paymentMethod === 'wallet' ? '📱 محفظة إلكترونية' : invoice.paymentMethod === 'instapay' ? '💳 انستا باي' : invoice.paymentMethod === 'deferred' ? '⏳ آجل' : '💵 نقدي';
      const customerName = invoice.customer?.name || 'عميل نقدي';
      const customerPhone = invoice.customer?.phone || 'غير محدد';
      const itemsArr = invoice.items || [];

      let invoiceUnpaidAmount = 0;
      if (invoice.paymentMethod === 'deferred') {
        invoiceUnpaidAmount = total;
      } else if (invoice.downPayment?.enabled) {
        invoiceUnpaidAmount = parseFloat(invoice.downPayment.remaining) || 0;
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

      const returnsList = (() => {
        try { return JSON.parse(localStorage.getItem('returns') || '[]'); } catch (_) { return []; }
      })();
      const invoiceReturns = returnsList.filter(ret => String(ret.refInvoiceId) === String(invoiceId));
      const totalReturnedAmount = invoiceReturns.reduce((sum, ret) => sum + (Number(ret.amount) || 0), 0);
      const isReturnPrint = Boolean(invoice.isReturn || invoice.type === 'return' || invoice.type === 'refund' || String(invoiceId).startsWith('RET-'));
      const pf = getInvoicePrintFontSizes();

      const printContent = `
        <!DOCTYPE html>
        <html dir="rtl" lang="ar">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>${isReturnPrint ? 'فاتورة مرتجع' : 'فاتورة بيع'} - ${invoiceId}</title>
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
                      <span class="invoice-badge">${isReturnPrint ? '🔄 فاتورة مرتجع' : 'فاتورة بيع'}</span>
                      <span class="invoice-number-title">${isReturnPrint ? 'رقم المرتجع' : 'رقم الفاتورة'}: #${invoiceId}</span>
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
                  <td style="border: none; padding: 2px 0; width: 25%;">${customerPhone && customerPhone !== 'غير محدد' ? `<span style="color: #475569; font-weight: 800;">الهاتف:</span> <strong class="direction-ltr">${customerPhone}</strong>` : ''}</td>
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

              const hasDownPayment = invoice.downPayment?.enabled && (Number(invoice.downPayment?.amount) || 0) > 0;
              const hasRemaining = hasDownPayment && remainingAmount > 0;
              const isDeferred = invoice.paymentMethod === 'deferred' 
                || invoice.paymentMethod === 'آجل' 
                || (invoice.refundMethod === 'deferred')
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
                        <tr style="color: #F97316; font-weight: 800;">
                          <td class="label" style="color: #F97316;">قيمة المرتجعات:</td>
                          <td class="value">-${totalReturnedAmount.toLocaleString('en-US')} ج.م</td>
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

      const printWindow = window.open('', '_blank');
      if (printWindow) {
        printWindow.document.write(printContent);
        printWindow.document.close();
        notifySuccess('تم إرسال الفاتورة للطابعة');
      } else {
        notifyError('فشل فتح نافذة الطباعة');
      }
    } catch (error) {
      console.error(error);
      notifyError('حدث خطأ أثناء الطباعة');
    }
  };

  // فلترة الفواتير المعروضة
  const filteredInvoices = React.useMemo(() => {
    let result = [...allSales];

    // فلترة حسب التبويب
    if (activeTab === 'partial') {
      result = result.filter(inv => (inv.downPayment?.enabled && (inv.downPayment?.remaining || 0) > 0) || (inv.paymentMethod === 'deferred' && inv.paymentStatus !== 'complete'));
    } else if (activeTab === 'returns') {
      // المرتجعات المسجلة
      try {
        const activeReturns = JSON.parse(localStorage.getItem('returns') || '[]');
        const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
        const historicalReturns = shifts.flatMap(shift => shift.returns || []);

        const returnsMap = new Map();
        [...historicalReturns, ...activeReturns].forEach(ret => {
          if (ret && ret.id) {
            returnsMap.set(ret.id, ret);
          }
        });

        const returns = Array.from(returnsMap.values()).sort((a, b) => {
          const ta = safeParseDate(a.date || a.timestamp).getTime();
          const tb = safeParseDate(b.date || b.timestamp).getTime();
          return tb - ta;
        });

        return returns.filter(ret => {
          if (!searchTerm.trim()) return true;
          const query = searchTerm.toLowerCase();
          
          const dateObj = safeParseDate(ret.date || ret.timestamp);
          let dateMatches = false;
          let isTodayInvoice = false;
          
          if (!isNaN(dateObj.getTime())) {
            const dayStr = String(dateObj.getDate()).padStart(2, '0');
            const monthStr = String(dateObj.getMonth() + 1).padStart(2, '0');
            const yearStr = String(dateObj.getFullYear());
            const formattedShort1 = `${dayStr}/${monthStr}/${yearStr}`; // DD/MM/YYYY
            const formattedShort2 = `${yearStr}-${monthStr}-${dayStr}`; // YYYY-MM-DD
            dateMatches = formattedShort1.includes(query) || formattedShort2.includes(query);

            const todayObj = new Date();
            isTodayInvoice = dateObj.getDate() === todayObj.getDate() &&
                             dateObj.getMonth() === todayObj.getMonth() &&
                             dateObj.getFullYear() === todayObj.getFullYear();
          }

          const isTodayQuery = query === 'اليوم' || query === 'today';

          return (
            String(ret.refInvoiceId).toLowerCase().includes(query) ||
            (ret.customer?.name || '').toLowerCase().includes(query) ||
            (ret.customer?.phone || '').includes(query) ||
            dateMatches ||
            (isTodayQuery && isTodayInvoice)
          );
        }).sort((a, b) => safeParseDate(b.date || b.timestamp).getTime() - safeParseDate(a.date || a.timestamp).getTime());
      } catch (_) {
        return [];
      }
    }

    // فلترة حسب طريقة الدفع
    if (paymentFilter !== 'all' && activeTab !== 'returns') {
      result = result.filter(inv => inv.paymentMethod === paymentFilter);
    }

    // فلترة حسب الفترة الزمنية
    if (periodFilter !== 'all' && activeTab !== 'returns') {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      result = result.filter(inv => {
        const d = safeParseDate(inv.date || inv.timestamp || inv.created_at);
        if (!d || isNaN(d.getTime())) return true; // الحفاظ على إظهار الفواتير إذا كان التاريخ غير محدد
        switch (periodFilter) {
          case 'day':
            return d >= today;
          case 'week':
            const w = new Date(today); w.setDate(w.getDate() - 7); return d >= w;
          case 'month':
            return d >= monthStart || d >= new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);
          default:
            return true;
        }
      });
    }

    // فلترة حسب البحث (رقم الفاتورة، اسم العميل، الهاتف، تاريخ اليوم، تاريخ مخصص)
    if (searchTerm.trim() && activeTab !== 'returns') {
      const query = searchTerm.toLowerCase();
      result = result.filter(inv => {
        const dateObj = safeParseDate(inv.date || inv.timestamp);
        let dateMatches = false;
        let isTodayInvoice = false;
        
        if (!isNaN(dateObj.getTime())) {
          const dayStr = String(dateObj.getDate()).padStart(2, '0');
          const monthStr = String(dateObj.getMonth() + 1).padStart(2, '0');
          const yearStr = String(dateObj.getFullYear());
          const formattedShort1 = `${dayStr}/${monthStr}/${yearStr}`; // DD/MM/YYYY
          const formattedShort2 = `${yearStr}-${monthStr}-${dayStr}`; // YYYY-MM-DD
          dateMatches = formattedShort1.includes(query) || formattedShort2.includes(query);

          const todayObj = new Date();
          isTodayInvoice = dateObj.getDate() === todayObj.getDate() &&
                           dateObj.getMonth() === todayObj.getMonth() &&
                           dateObj.getFullYear() === todayObj.getFullYear();
        }

        const isTodayQuery = query === 'اليوم' || query === 'today';

        return (
          (inv.customer?.name || '').toLowerCase().includes(query) ||
          (inv.customer?.phone || '').includes(query) ||
          String(inv.id).toLowerCase().includes(query) ||
          dateMatches ||
          (isTodayQuery && isTodayInvoice)
        );
      });
    }

    return result;
  }, [allSales, activeTab, searchTerm, paymentFilter, periodFilter]);

  const getPaymentMethodText = (method) => {
    switch (method) {
      case 'cash': return 'نقداً';
      case 'wallet': return 'محفظة إلكترونية';
      case 'instapay': return 'انستا باي';
      case 'deferred': return 'آجل';
      default: return method || 'غير محدد';
    }
  };

  if (!hasReportsAccess) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center" dir="rtl">
        <div className="glass-card p-8 text-center max-w-md mx-4">
          <h2 className="text-2xl font-bold text-slate-800 mb-4">غير مصرح لك</h2>
          <p className="text-slate-600 mb-6">ليس لديك صلاحية للوصول إلى صفحة الفواتير والتقارير.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 relative pb-12" dir="rtl">
      {/* الخلفية والمؤثرات */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-blue-500/5 rounded-full filter blur-3xl"></div>
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-purple-500/5 rounded-full filter blur-3xl"></div>
      </div>

      <div className="container mx-auto px-4 py-8 relative z-10 space-y-6">
        {/* رأس الصفحة */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
              <Receipt className="h-7 w-7 text-blue-600" />
              إدارة الفواتير والمبيعات
            </h1>
            <p className="text-slate-500 text-sm mt-1">البحث عن الفواتير، إجراء المرتجعات، وتعديل الأصناف وقيم المبيعات فورياً</p>
          </div>
          <div className="flex gap-2 mt-4 md:mt-0">
            <button
              onClick={() => { soundManager.play('update'); loadSalesData(); notifySuccess('تم تحديث البيانات'); }}
              className="px-4 py-2 bg-white text-slate-700 rounded-xl border border-slate-300 hover:bg-slate-50 font-bold text-sm shadow-sm cursor-pointer flex items-center gap-2"
            >
              تحديث
            </button>
          </div>
        </div>

        {/* أدوات البحث والفلاتر */}
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row gap-4 justify-between items-stretch md:items-center">
          {/* شريط البحث الموحد */}
          <div className="relative flex-1">
            <Search className="absolute right-3 top-1/2 transform -translate-y-1/2 text-slate-400 h-5 w-5" />
            <input
              type="text"
              placeholder="البحث برقم الفاتورة، اسم العميل، أو رقم الهاتف..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pr-10 pl-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-transparent transition-all"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {/* تصفية طريقة الدفع */}
            {activeTab !== 'returns' && (
              <select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-slate-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-transparent cursor-pointer"
              >
                <option value="all">كل طرق الدفع</option>
                <option value="cash">نقداً</option>
                <option value="wallet">محفظة إلكترونية</option>
                <option value="instapay">انستا باي</option>
                <option value="deferred">آجل</option>
              </select>
            )}

            {/* تصفية الفترة */}
            {activeTab !== 'returns' && (
              <select
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
                className="px-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-slate-700 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-transparent cursor-pointer"
              >
                <option value="all">كل الأوقات</option>
                <option value="day">اليوم</option>
                <option value="week">آخر 7 أيام</option>
                <option value="month">هذا الشهر</option>
              </select>
            )}
          </div>
        </div>

        {/* تبويبات الأقسام */}
        <div className="flex gap-2 border-b border-slate-200 pb-px">
          {[
            { id: 'all', label: 'كل الفواتير' },
            { id: 'partial', label: 'الفواتير غير المكتملة (متبقي عربون)' },
            { id: 'returns', label: 'سجل المرتجعات' }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => { soundManager.play('click'); setActiveTab(tab.id); }}
              className={`px-6 py-3 font-bold text-sm transition-all border-b-2 cursor-pointer ${activeTab === tab.id
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* جدول الفواتير */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200">
                  {activeTab !== 'returns' ? (
                    <>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm">رقم الفاتورة</th>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm">اسم العميل</th>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm">التاريخ والوقت</th>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm">طريقة الدفع</th>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm">قيمة الفاتورة</th>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm text-center">الإجراءات</th>
                    </>
                  ) : (
                    <>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm">تاريخ المرتجع</th>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm">رقم الفاتورة الأصلي</th>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm">اسم العميل</th>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm">المنتج المرتجع</th>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm">الكمية المرتجعة</th>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm">المبلغ المرتجع</th>
                      <th className="px-6 py-4 text-slate-600 font-bold text-sm text-center">الإجراءات</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={activeTab === 'returns' ? 7 : 6} className="px-6 py-12 text-center">
                      <div className="max-w-md mx-auto space-y-3">
                        <div className="w-12 h-12 bg-amber-100 text-amber-600 rounded-2xl flex items-center justify-center mx-auto shadow-xs">
                          <Search className="w-6 h-6" />
                        </div>
                        <h4 className="text-base font-bold text-slate-800">
                          {searchTerm.trim() ? `لم يتم العثور على فواتير تطابق "${searchTerm}"` : 'لا توجد فواتير مطابقة للفلترة الحالية'}
                        </h4>
                        <p className="text-xs text-slate-500 leading-relaxed">
                          {searchTerm.trim()
                            ? 'قد يكون العميل المختار ليس لديه فواتير سابقة مسجلة في هذا القسم، أو تم إدخال رقم فاتورة غير موجود. يمكنك إجراء مرتجع بضاعة مباشر بدون فاتورة أصلية أو مسح البحث.'
                            : 'لا توجد فواتير مسجلة في هذه الفترة الزمنية أو طريقة الدفع المحددة.'}
                        </p>
                        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                          {searchTerm.trim() && (
                            <button
                              type="button"
                              onClick={() => setSearchTerm('')}
                              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
                            >
                              إلغاء البحث وإظهار الكل
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              soundManager.play('click');
                              navigate('/pos', { state: { returnMode: true } });
                            }}
                            className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                          >
                            <RotateCcw className="w-4 h-4" />
                            <span>الذهاب لنقطة البيع - وضع المرتجع المباشر</span>
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  filteredInvoices.map((inv, idx) => {
                    if (activeTab !== 'returns') {
                      const isInvReturn = Boolean(inv.isReturn || inv.type === 'return' || String(inv.id).startsWith('RET-') || String(inv.invoiceId).startsWith('RET-'));
                      const remaining = inv.downPayment?.remaining || 0;
                      return (
                        <tr key={`${inv.id}-${inv.timestamp || idx}`} className={`transition-colors ${isInvReturn ? 'bg-amber-50/30 hover:bg-amber-50/60' : 'hover:bg-slate-50/50'}`}>
                          <td className="px-6 py-4 font-mono font-bold text-sm">
                            {isInvReturn ? (
                              <span className="inline-flex items-center gap-1 bg-amber-100 text-amber-800 text-xs px-2.5 py-1 rounded-lg border border-amber-300">
                                🔄 مرتجع #{inv.id}
                              </span>
                            ) : (
                              <span className="text-slate-800">{inv.id}</span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-slate-700 text-sm font-semibold">
                            {inv.customer?.name && inv.customer?.name !== 'غير محدد' ? (
                              <button
                                onClick={() => {
                                  soundManager.play('click');
                                  navigate(`/customers/${inv.customer?.id || inv.customerId || inv.customer?.phone || inv.customer.name}`);
                                }}
                                className="text-blue-600 hover:text-blue-800 hover:underline font-bold text-sm cursor-pointer inline-flex items-center gap-1.5 transition-colors text-right"
                                title="انقر لفتح ملف العميل وطلباته وحسابه"
                              >
                                <User className="h-3.5 w-3.5 inline text-blue-500 shrink-0" />
                                <span>{inv.customer.name}</span>
                              </button>
                            ) : (
                              <span className="text-slate-400">عميل نقدي</span>
                            )}
                          </td>
                          <td className="px-6 py-4 text-slate-500 text-xs">{formatDateTime(inv.timestamp || inv.date)}</td>
                          <td className="px-6 py-4 text-slate-700 text-sm font-semibold">
                            {isInvReturn ? (
                              <span className="text-amber-800 font-bold">
                                {inv.paymentMethod === 'debt_reduction' || inv.refundMethod === 'debt_reduction' ? '⏳ خصم من الحساب' : '💵 رد نقدي (كاش)'}
                              </span>
                            ) : (
                              <>
                                {getPaymentMethodText(inv.paymentMethod)}
                                {inv.downPayment?.enabled && remaining > 0 && (
                                  <span className="mr-2 inline-block bg-yellow-100 text-yellow-800 text-[10px] px-2 py-0.5 rounded-full font-bold">
                                    متبقي عربون
                                  </span>
                                )}
                              </>
                            )}
                          </td>
                          <td className={`px-6 py-4 font-extrabold text-sm ${isInvReturn ? 'text-amber-700' : 'text-blue-600'}`}>
                            {isInvReturn ? '-' : ''}{Number(inv.total || 0).toLocaleString('en-US')} ج.م
                            {!isInvReturn && Number(inv.returnedTotal || 0) > 0 && (
                              <div className="text-[11px] text-amber-600 font-bold mt-0.5">
                                (مسترجع: -{Number(inv.returnedTotal).toLocaleString('en-US')} | الصافي: {(inv.netTotal !== undefined ? Number(inv.netTotal) : Math.max(0, safeMath.subtract(inv.total, inv.returnedTotal))).toLocaleString('en-US')} ج.م)
                              </div>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex gap-2 justify-center items-center">
                              {/* زر فتح وتعديل الفاتورة */}
                              <button
                                onClick={() => { 
                                  soundManager.play('openWindow'); 
                                  const liveBalances = getCustomerLiveBalances(inv, allSales);
                                  const cleanedInv = {
                                    ...inv,
                                    customerPreviousDebt: liveBalances.previousDebt,
                                    customerNewTotalDebt: liveBalances.newTotalDebt
                                  };
                                  setEditingQty({});
                                  setEditingPrice({});
                                  setEditingDiscount({});
                                  setInvoiceDiscountInput(null);
                                  setNewProductDiscount('0');
                                  setSelectedInvoice(cleanedInv); 
                                  setAddedItemsPayMode(inv.addedItemsPaymentMode || 'deferred');
                                  setCustomCashAmountInput(inv.addedItemsPaidCash ? String(inv.addedItemsPaidCash) : '');
                                  setShowPreviousDebtInPrint(getDefaultShowPreviousDebt());
                                  setInvoicePaidCashInput(null);
                                  setShowInvoiceModal(true); 
                                }}
                                className={`px-4 py-2.5 border rounded-xl text-sm font-bold cursor-pointer flex items-center gap-2 transition-all duration-200 ${
                                  isInvReturn ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100' : 'bg-blue-50 text-blue-600 border border-blue-200 hover:bg-blue-100'
                                }`}
                              >
                                <Eye className="h-5 w-5" />
                                {isInvReturn ? 'عرض المرتجع' : 'عرض وتعديل'}
                              </button>

                              {/* زر سداد المتبقي */}
                              {!isInvReturn && (((inv.downPayment?.enabled && remaining > 0) || (inv.paymentMethod === 'deferred' && inv.paymentStatus !== 'complete'))) ? (
                                <button
                                  onClick={() => handlePayRemaining(inv.id)}
                                  className="px-4 py-2.5 bg-green-50 text-green-600 border border-green-200 rounded-xl text-sm font-bold hover:bg-green-100 cursor-pointer flex items-center gap-2 transition-all duration-200"
                                >
                                  <Banknote className="h-5 w-5" />
                                  سداد المتبقي
                                </button>
                              ) : (
                                <button
                                  className="px-4 py-2.5 bg-green-50 text-green-600 border border-green-200 rounded-xl text-sm font-bold invisible pointer-events-none flex items-center gap-2"
                                  aria-hidden="true"
                                >
                                  <Banknote className="h-5 w-5" />
                                  سداد المتبقي
                                </button>
                              )}

                              {/* زر عمل مرتجع من الفاتورة - مخفي تماماً لفواتير المرتجع */}
                              {!isInvReturn ? (
                                <button
                                  onClick={() => handleOpenReturnModal(inv)}
                                  className="p-3 bg-amber-50 text-amber-600 border border-amber-200 rounded-xl hover:bg-amber-100 hover:text-amber-700 cursor-pointer min-w-[42px] min-h-[42px] flex items-center justify-center transition-all duration-200"
                                  title="عمل فاتورة مرتجع من هذه الفاتورة"
                                >
                                  <RotateCcw className="h-5 w-5" />
                                </button>
                              ) : (
                                <div className="w-[42px] h-[42px]" />
                              )}

                              {/* زر الطباعة */}
                              <button
                                onClick={() => reprintInvoice(inv)}
                                className="p-3 bg-slate-50 text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-100 cursor-pointer min-w-[42px] min-h-[42px] flex items-center justify-center transition-all duration-200"
                                title="طباعة الفاتورة"
                              >
                                <Printer className="h-5 w-5" />
                              </button>

                              {/* زر إرسال واتساب */}
                              <button
                                onClick={() => {
                                  const sInfo = (() => { try { return JSON.parse(localStorage.getItem('storeInfo') || '{}'); } catch (_) { return {}; } })();
                                  sendWhatsAppInvoice(inv, { notifySuccess, notifyError, storeInfo: sInfo });
                                }}
                                className="p-3 bg-emerald-50 text-emerald-600 border border-emerald-200 rounded-xl hover:bg-emerald-100 hover:text-emerald-700 cursor-pointer min-w-[42px] min-h-[42px] flex items-center justify-center transition-all duration-200"
                                title="إرسال الفاتورة عبر واتساب"
                              >
                                <WhatsAppIcon className="h-5 w-5 fill-current text-[#25D366]" />
                              </button>

                              {/* زر الحذف */}
                              <button
                                onClick={() => handleDeleteInvoice(inv.id)}
                                className="p-3 bg-red-50 text-red-600 border border-red-200 rounded-xl hover:bg-red-100 cursor-pointer min-w-[42px] min-h-[42px] flex items-center justify-center transition-all duration-200"
                                title="حذف الفاتورة"
                              >
                                <Trash2 className="h-5 w-5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    } else {
                      // تبويب المرتجعات
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50/50 transition-colors">
                          <td className="px-6 py-4 text-slate-500 text-xs">{formatDateTime(inv.timestamp)}</td>
                          <td className="px-6 py-4 font-mono font-bold text-slate-800 text-sm">{inv.refInvoiceId}</td>
                          <td className="px-6 py-4 text-slate-700 text-sm font-semibold">{inv.customer?.name || 'غير محدد'}</td>
                          <td className="px-6 py-4 text-slate-800 text-sm">{inv.item?.name}</td>
                          <td className="px-6 py-4 text-slate-800 text-sm font-bold">{inv.item?.quantity}</td>
                          <td className="px-6 py-4 text-red-600 font-extrabold text-sm">-{Number(inv.amount || 0).toLocaleString('en-US')} ج.م</td>
                          <td className="px-6 py-4">
                            <div className="flex gap-2 justify-center items-center">
                              {/* زر طباعة المرتجع */}
                              <button
                                onClick={() => handlePrintReturnEntry(inv)}
                                className="p-2.5 bg-slate-50 text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-100 cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center transition-all duration-200"
                                title="طباعة إيصال المرتجع"
                              >
                                <Printer className="h-4 w-4" />
                              </button>

                              {/* زر إرسال واتساب للمرتجع */}
                              <button
                                onClick={() => handleWhatsAppReturnEntry(inv)}
                                className="p-2.5 bg-emerald-50 text-emerald-600 border border-emerald-200 rounded-xl hover:bg-emerald-100 hover:text-emerald-700 cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center transition-all duration-200"
                                title="إرسال إيصال المرتجع عبر واتساب"
                              >
                                <WhatsAppIcon className="h-4 w-4 fill-current text-[#25D366]" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    }
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* مودال تفاصيل وتعديل الفاتورة */}
      {showInvoiceModal && selectedInvoice && (
        <div
          className="fixed inset-0 bg-black/60 flex items-center justify-center z-[9999] backdrop-blur-sm p-4 overflow-y-auto"
        >
          <div className={`bg-white rounded-2xl w-full flex flex-col overflow-hidden shadow-2xl border border-slate-200 transition-all duration-300 ${showPOSGrid ? 'max-w-[98vw] h-[96vh]' : 'max-w-4xl max-h-[90vh]'}`}>
            {/* رأس المودال */}
            <div className={`p-4 md:p-6 border-b border-slate-200 flex justify-between items-center bg-slate-50 shrink-0 ${showPOSGrid ? 'py-2.5 px-4' : ''}`}>
              <div className="text-right">
                <h3 className="text-lg font-bold text-slate-800">
                  {(selectedInvoice.isReturn || selectedInvoice.type === 'return' || String(selectedInvoice.id).startsWith('RET-') || String(selectedInvoice.invoiceId).startsWith('RET-'))
                    ? '🔄 تفاصيل فاتورة المرتجع'
                    : showPOSGrid ? '🏪 تعديل الفاتورة وإضافة منتجات من نقطة البيع' : 'تفاصيل وتعديل الفاتورة'}
                </h3>
                <p className="text-slate-500 text-xs mt-0.5">
                  رقم: <span className="font-mono font-bold text-slate-700 bg-slate-200/60 px-2 py-0.5 rounded">#{selectedInvoice.id}</span>
                  <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full mr-2">✓ يتم الحفظ تلقائياً</span> | 
                  العميل: <span className="font-bold text-blue-700">{selectedInvoice.customer?.name || 'غير محدد'}</span>
                  {selectedInvoice.customer?.phone && (
                    <span className="font-mono text-slate-500 font-bold text-xs mr-1 bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200">
                      📞 {selectedInvoice.customer.phone}
                    </span>
                  )} | 
                  التاريخ: {formatDateTime(selectedInvoice.timestamp || selectedInvoice.date)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {showPOSGrid && (
                  <button
                    onClick={() => { soundManager.play('click'); setShowPOSGrid(false); }}
                    className="px-3.5 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-xl font-bold text-xs md:text-sm cursor-pointer flex items-center gap-1.5 transition-all shadow-xs"
                  >
                    <span>⬅️ العودة للبيانات الكاملة</span>
                  </button>
                )}
                <button
                  onClick={handleCloseInvoiceModal}
                  className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 rounded-xl cursor-pointer"
                >
                  <X className="h-6 w-6" />
                </button>
              </div>
            </div>

            {/* محتوى المودال القابل للتمرير */}
            <div className="p-6 overflow-y-auto flex-1 custom-scrollbar">
              <div className={showPOSGrid ? "grid grid-cols-1 lg:grid-cols-12 gap-6 items-start h-full" : "space-y-6"}>
                
                {/* العمود الأيمن: بيانات الفاتورة والأصناف */}
                <div className={showPOSGrid ? "lg:col-span-4 xl:col-span-3 space-y-3 overflow-y-auto max-h-[83vh] pr-1 text-right custom-scrollbar flex flex-col" : "space-y-6 text-right"}>
                  {!showPOSGrid && (
                    <>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* بيانات العميل */}
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 text-right space-y-2">
                      <div className="flex justify-between items-center border-b border-slate-200 pb-1.5 mb-2">
                        <h4 className="text-sm font-bold text-slate-800">معلومات العميل</h4>
                        {selectedInvoice.customer?.name && selectedInvoice.customer?.name !== 'غير محدد' && (
                          <button
                            onClick={() => {
                              soundManager.play('openWindow');
                              setShowInvoiceModal(false);
                              navigate(`/customers/${selectedInvoice.customer?.id || selectedInvoice.customerId || selectedInvoice.customer?.phone || selectedInvoice.customer?.name}`);
                            }}
                            className="text-xs bg-blue-100 hover:bg-blue-200 text-blue-800 font-bold px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer shadow-2xs"
                            title="فتح صفحة العميل، طلباته السابقة، وحسابه"
                          >
                            <User className="h-3.5 w-3.5" />
                            <span>كشف حساب العميل</span>
                          </button>
                        )}
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-500">الاسم:</span>
                        <span className="font-semibold text-slate-800">{selectedInvoice.customer?.name || 'غير محدد'}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-500">الهاتف:</span>
                        <span className="font-semibold text-slate-800">{selectedInvoice.customer?.phone || 'غير محدد'}</span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-500">الكاشير المسئول:</span>
                        <span className="font-semibold text-slate-800">{selectedInvoice.cashier || 'غير محدد'}</span>
                      </div>
                    </div>

                    {/* تفاصيل السداد */}
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 text-right space-y-2">
                      <h4 className="text-sm font-bold text-slate-800 border-b border-slate-200 pb-1.5 mb-2">بيانات الدفع والحساب</h4>
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-500">طريقة الدفع الأساسية:</span>
                        <span className="font-semibold text-slate-800">{getPaymentMethodText(selectedInvoice.paymentMethod)}</span>
                      </div>
                      {selectedInvoice.downPayment?.enabled && (
                        <div className="pt-2 border-t border-slate-200 space-y-1">
                          <div className="flex justify-between text-sm text-yellow-800">
                            <span>العربون المدفوع:</span>
                            <span className="font-bold">{selectedInvoice.downPayment.amount}</span>
                          </div>
                          <div className="flex justify-between text-sm text-red-600">
                            <span>المبلغ المتبقي:</span>
                            <span className="font-bold">{Number(selectedInvoice.downPayment.remaining || 0).toFixed(2)}</span>
                          </div>
                        </div>
                      )}
                      {selectedInvoice.paymentMethod === 'deferred' && (
                        <div className="pt-2 border-t border-slate-200 space-y-1">
                          <div className="flex justify-between text-sm text-yellow-800">
                            <span>إجمالي المبالغ المسددة:</span>
                            <span className="font-bold">
                              {((selectedInvoice.settlements || []).reduce((sum, s) => sum + (Number(s.amount) || 0), 0) + (selectedInvoice.settlement ? Number(selectedInvoice.settlement.amount) || 0 : 0)).toFixed(2)}
                            </span>
                          </div>
                          <div className="flex justify-between text-sm text-red-600">
                            <span>المبلغ المتبقي المستحق:</span>
                            <span className="font-bold">
                              {getInvoiceRemaining(selectedInvoice).toFixed(2)}
                            </span>
                          </div>
                        </div>
                      )}
                      {(() => {
                        const liveBalances = getCustomerLiveBalances(selectedInvoice, allSales);
                        const dispPrev = Number(liveBalances.previousDebt || 0);
                        const dispNew = Number(liveBalances.newTotalDebt || 0);
                        const hasDebt = dispPrev > 0 || dispNew > 0;
                        if (!hasDebt) return null;

                        return (
                          <div className="pt-2 border-t border-slate-200 space-y-1">
                            <div className="flex justify-between text-sm text-slate-700">
                              <span className="text-slate-500 font-medium">
                                الحساب السابق للعميل:
                              </span>
                              <span className="font-bold text-slate-800">
                                {dispPrev.toLocaleString('en-US')}
                              </span>
                            </div>
                            {dispNew > 0 && (
                              <div className="flex justify-between text-sm text-red-600 font-bold">
                                <span>إجمالي حساب العميل المستحق:</span>
                                <span>{dispNew.toLocaleString('en-US')}</span>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                      {(selectedInvoice.settlements || (selectedInvoice.settlement ? [selectedInvoice.settlement] : [])).length > 0 && (
                        <div className="pt-2 border-t border-slate-200 space-y-1">
                          <h5 className="text-xs font-bold text-slate-600 mb-1 border-b pb-1">سجل السداد:</h5>
                          {(selectedInvoice.settlements || (selectedInvoice.settlement ? [selectedInvoice.settlement] : [])).map((s, idx) => (
                            <div key={idx} className="flex justify-between text-xs text-green-700">
                              <span>سداد ({s.method === 'cash' ? 'نقداً' : s.method === 'wallet' ? 'محفظة' : s.method === 'instapay' ? 'انستا باي' : 'آجل'}):</span>
                              <span className="font-bold">{s.amount}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* إضافة صنف جديد للفاتورة مع إمكانية تحديد الخصم */}
                  <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/20 text-right flex flex-col md:flex-row justify-between items-center gap-4">
                    <div className="flex-1 w-full relative">
                      <h4 className="text-sm font-bold text-slate-800 mb-2">إضافة صنف جديد للفاتورة:</h4>
                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <div className="relative flex-1">
                          <div className="absolute right-3 top-1/2 transform -translate-y-1/2 text-slate-400">
                            <Search className="h-5 w-5" />
                          </div>
                          <input
                            ref={prodSearchInputRef}
                            type="text"
                            placeholder="اضغط هنا لعرض كافة المنتجات أو ابحث بالاسم/الباركود... (اضغط Enter للإضافة)"
                            value={prodSearch}
                            onChange={(e) => setProdSearch(e.target.value)}
                            onKeyDown={handleProdSearchKeyDown}
                            onFocus={() => setIsInputFocused(true)}
                            onBlur={() => setTimeout(() => setIsInputFocused(false), 250)}
                            className="w-full pr-10 pl-4 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:border-transparent transition-all text-sm font-medium"
                          />
                          {isInputFocused && matchedProducts.length > 0 && (
                            <div className="absolute top-full right-0 left-0 bg-white text-slate-800 rounded-xl shadow-xl z-[10005] mt-1.5 border border-slate-300 max-h-60 overflow-y-auto text-right">
                              {matchedProducts.map(prod => (
                                <div
                                  key={prod.id}
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    handleAddProductToInvoice(selectedInvoice.id, prod);
                                    setProdSearch('');
                                  }}
                                  className="p-3 hover:bg-blue-50 border-b border-slate-100 flex justify-between items-center cursor-pointer text-xs md:text-sm font-semibold"
                                >
                                  <div className="flex flex-col text-right">
                                    <span className="text-slate-800">{prod.name}</span>
                                    <span className="text-slate-400 text-[10px] mt-0.5">{prod.category || 'عام'}</span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    {parseFloat(newProductDiscount) > 0 && (
                                      <span className="text-orange-600 text-xs font-bold bg-orange-50 px-2 py-0.5 rounded border border-orange-200">
                                        خصم {newProductDiscount}%
                                      </span>
                                    )}
                                    <span className="text-blue-600 font-extrabold">{prod.price}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* حقل تحديد وتطبيق الخصم على الفاتورة بالكامل */}
                        <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-orange-300 shadow-xs shrink-0" title="أدخل نسبة الخصم واضغط 'تطبيق على الفاتورة' أو اضغط Enter لتطبيقها على كافة الأصناف دفعة واحدة">
                          <span className="text-xs font-bold text-slate-700 whitespace-nowrap">الخصم (%):</span>
                          <div className="relative flex items-center">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.5"
                              value={newProductDiscount}
                              onChange={(e) => setNewProductDiscount(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleApplyDiscountToAll(newProductDiscount);
                                }
                              }}
                              placeholder="0"
                              className="w-14 text-center font-black text-orange-600 text-sm focus:outline-none bg-orange-50/70 border border-orange-300 rounded-lg py-1 px-1 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none focus:ring-2 focus:ring-orange-400"
                            />
                            <span className="text-xs font-extrabold text-orange-500 mr-1">%</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleApplyDiscountToAll(newProductDiscount)}
                            className="px-2.5 py-1 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 active:scale-95 text-white rounded-lg text-xs font-black shadow-xs hover:shadow transition-all cursor-pointer flex items-center gap-1 whitespace-nowrap"
                            title="تطبيق نسبة الخصم هذه على كافة أصناف الفاتورة دفعة واحدة وحساب الفرق المالي"
                          >
                            <span>⚡ تطبيق ع الفاتورة</span>
                          </button>
                        </div>

                        {/* خيار تحديد سداد الأصناف المضافة: كاش أم على الحساب */}
                        <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-slate-300 shadow-xs shrink-0" title="تحديد هل الأصناف المضافة ستدفع كاش أم تضاف على الحساب / المتبقي">
                          <span className="text-xs font-bold text-slate-600 whitespace-nowrap">سداد الإضافة:</span>
                          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                            <button
                              type="button"
                              onClick={() => handleSetAddedItemsPayment('deferred', 0)}
                              className={`px-2.5 py-1 rounded-md text-xs font-bold transition-all cursor-pointer ${
                                (selectedInvoice.addedItemsPaymentMode || 'deferred') === 'deferred'
                                  ? 'bg-amber-500 text-white shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                              title="تضاف على الحساب السابق / المتبقي للعميل"
                            >
                              ⏳ على الحساب
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const addAmt = Number(selectedInvoice.addedItemsAmount || 0);
                                handleSetAddedItemsPayment('cash', addAmt);
                              }}
                              className={`px-2.5 py-1 rounded-md text-xs font-bold transition-all cursor-pointer ${
                                selectedInvoice.addedItemsPaymentMode === 'cash'
                                  ? 'bg-emerald-600 text-white shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                              title="مدفوعة كاش بالكامل ويسجل المبلغ في الدرج"
                            >
                              💵 كاش
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                    
                    <div className="shrink-0 w-full md:w-auto self-end">
                      <button
                        onClick={() => {
                          soundManager.play('click');
                          setShowPOSGrid(!showPOSGrid);
                        }}
                        className={`w-full md:w-auto px-5 py-2.5 rounded-xl font-bold border shadow-sm transition-all cursor-pointer text-sm flex items-center justify-center gap-2 ${
                          showPOSGrid 
                            ? 'bg-blue-600 border-blue-600 text-white hover:bg-blue-700' 
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>🏪 تصفح من نقطة البيع</span>
                      </button>
                    </div>
                  </div>
                    </>
                  )}

                  {showPOSGrid && (
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-blue-50/80 border border-blue-200 p-2 rounded-xl shrink-0">
                      <span className="text-xs font-bold text-slate-800">🛒 أصناف الفاتورة ({(selectedInvoice.items || []).length})</span>
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5" title="تحديد هل الأصناف المضافة ستدفع كاش أم تضاف على الحساب">
                          <span className="text-xs font-bold text-slate-600">سداد الإضافة:</span>
                          <div className="flex items-center bg-white p-0.5 rounded-lg border border-slate-300">
                            <button
                              type="button"
                              onClick={() => handleSetAddedItemsPayment('deferred', 0)}
                              className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all cursor-pointer ${
                                (selectedInvoice.addedItemsPaymentMode || 'deferred') === 'deferred'
                                  ? 'bg-amber-500 text-white'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              ⏳ على الحساب
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const addAmt = Number(selectedInvoice.addedItemsAmount || 0);
                                handleSetAddedItemsPayment('cash', addAmt);
                              }}
                              className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all cursor-pointer ${
                                selectedInvoice.addedItemsPaymentMode === 'cash'
                                  ? 'bg-emerald-600 text-white'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              💵 كاش
                            </button>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 bg-white border border-orange-300 rounded-lg px-2 py-0.5" title="نسبة الخصم - اضغط تطبيق لتطبيقها على جميع أصناف الفاتورة">
                          <span className="text-xs font-bold text-slate-700">خصم:</span>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="0.5"
                            value={newProductDiscount}
                            onChange={(e) => setNewProductDiscount(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleApplyDiscountToAll(newProductDiscount);
                              }
                            }}
                            placeholder="0"
                            className="w-10 text-center font-black text-orange-600 text-xs focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                          <span className="text-xs font-extrabold text-orange-500">%</span>
                          <button
                            type="button"
                            onClick={() => handleApplyDiscountToAll(newProductDiscount)}
                            className="px-1.5 py-0.5 bg-orange-500 hover:bg-orange-600 active:scale-95 text-white rounded text-[10px] font-bold cursor-pointer transition-all shrink-0"
                            title="تطبيق على كافة الأصناف الحالية بالفاتورة"
                          >
                            تطبيق
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* جدول أصناف الفاتورة */}
                  <div className="space-y-3">
                    <h4 className="text-base font-bold text-slate-800 text-right">أصناف الفاتورة</h4>
                    {showPOSGrid ? (
                      /* عرض مضغوط بنفس شكل سلة نقطة البيع (السعر - الخصم % - العدد) */
                      <div className="space-y-2">
                        {(selectedInvoice.items || []).length === 0 && (
                          <div className="text-center text-slate-400 text-sm py-6 border border-dashed border-slate-200 rounded-xl">لا توجد أصناف</div>
                        )}
                        {(selectedInvoice.items || []).map((item, idx) => {
                          const qtyValue = editingQty[item.id] !== undefined ? editingQty[item.id] : item.quantity;
                          const priceValue = editingPrice[item.id] !== undefined ? editingPrice[item.id] : item.price;
                          const rawDisc = item.itemDiscount ?? item.discount ?? 0;
                          const discValue = editingDiscount[item.id] !== undefined ? editingDiscount[item.id] : (Number(rawDisc) ? rawDisc : '');
                          const activeDisc = Number(rawDisc) || 0;
                          const lineGross = safeMath.multiply(item.price, item.quantity);
                          const discAmt = safeMath.calculatePercentage(lineGross, activeDisc);
                          const lineNet = item.total !== undefined ? Number(item.total) : safeMath.subtract(lineGross, discAmt);
                          return (
                            <div
                              key={idx}
                              className={`rounded-xl border p-2 transition-all duration-200 ${
                                activeDisc > 0
                                  ? 'border-orange-200 bg-orange-50/60 shadow-sm'
                                  : 'border-slate-200 bg-white hover:bg-blue-50/30'
                              }`}
                            >
                              {/* الاسم + شارات + حذف */}
                              <div className="flex items-start justify-between gap-2 mb-1.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold text-slate-800 leading-snug">{renderProductTitleAndSize(item.name)}</span>
                                  {Number(item.returnedQuantity || 0) > 0 && (
                                    <span className="bg-amber-100 text-amber-800 text-[9px] font-black px-1.5 py-0.5 rounded border border-amber-300">
                                      مرتجع منه: {item.returnedQuantity}
                                    </span>
                                  )}
                                  {item.isAddedItem && (
                                    <span className="bg-emerald-100 text-emerald-800 text-[9px] font-black px-1.5 py-0.5 rounded border border-emerald-300">
                                      + إضافة جديدة
                                    </span>
                                  )}
                                  {item.isQuantityIncreased && item.originalQuantity !== undefined && item.quantity > item.originalQuantity && (
                                    <span className="bg-blue-100 text-blue-800 text-[9px] font-black px-1.5 py-0.5 rounded border border-blue-300">
                                      زيادة (الأصل: {item.originalQuantity})
                                    </span>
                                  )}
                                </div>
                                <button
                                  onClick={() => {
                                    if (Number(item.returnedQuantity || 0) > 0) {
                                      notifyError('صنف مرتبط بمرتجع', `لا يمكن حذف هذا الصنف لوجود مرتجع مسجل عليه (${item.returnedQuantity} قطعة).`);
                                      return;
                                    }
                                    soundManager.play('delete');
                                    deleteItemFromInvoice(selectedInvoice.id, idx);
                                  }}
                                  disabled={Number(item.returnedQuantity || 0) > 0}
                                  className={`p-1 rounded-lg transition-all flex-shrink-0 ${
                                    Number(item.returnedQuantity || 0) > 0
                                      ? 'text-slate-300 opacity-40 cursor-not-allowed'
                                      : 'text-slate-400 hover:text-red-500 hover:bg-red-50 cursor-pointer'
                                  }`}
                                  title={Number(item.returnedQuantity || 0) > 0 ? `مرتبط بمرتجع (${item.returnedQuantity} قطعة) - لا يمكن حذفه` : 'حذف هذا البند بالكامل'}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>

                              {/* السعر - الخصم % - العدد */}
                              <div className="grid grid-cols-[2.2fr_1.3fr_1.7fr] gap-1.5 items-end">
                                <div className="flex flex-col gap-0.5">
                                  <span className="text-[9px] font-black text-slate-500 text-right pr-1">السعر</span>
                                  <input
                                    type="number"
                                    value={priceValue}
                                    onFocus={(e) => e.target.select()}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      setEditingPrice(prev => ({ ...prev, [item.id]: val }));
                                      const parsed = parseFloat(val);
                                      if (!isNaN(parsed) && parsed >= 0) {
                                        updateItemPriceDirectly(selectedInvoice.id, idx, parsed);
                                      }
                                    }}
                                    onBlur={() => {
                                      const parsed = parseFloat(priceValue);
                                      if (isNaN(parsed) || parsed < 0) {
                                        updateItemPriceDirectly(selectedInvoice.id, idx, item.price);
                                      }
                                      setEditingPrice(prev => {
                                        const copy = { ...prev };
                                        delete copy[item.id];
                                        return copy;
                                      });
                                    }}
                                    className="w-full text-center bg-white border border-slate-300 text-slate-800 font-bold py-1 px-1 rounded-md text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                  />
                                </div>

                                <div className="flex flex-col gap-0.5">
                                  <span className="text-[9px] font-black text-slate-500 text-right pr-1">الخصم %</span>
                                  <div className="relative flex items-center">
                                    <input
                                      type="number"
                                      min="-100"
                                      max="100"
                                      step="0.5"
                                      value={discValue}
                                      onFocus={(e) => e.target.select()}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setEditingDiscount(prev => ({ ...prev, [item.id]: val }));
                                        const n = parseFloat(val);
                                        if (!isNaN(n)) {
                                          if (n > 100) {
                                            notifyError('الحد الأقصى للخصم 100%');
                                          } else if (n < -100) {
                                            notifyError('الحد الأقصى للزيادة 100%');
                                          } else {
                                            updateItemDiscountDirectly(selectedInvoice.id, idx, n);
                                          }
                                        } else if (val === '' || val === '0') {
                                          updateItemDiscountDirectly(selectedInvoice.id, idx, 0);
                                        }
                                      }}
                                      onBlur={() => {
                                        const n = parseFloat(discValue);
                                        if (isNaN(n) || n < -100) updateItemDiscountDirectly(selectedInvoice.id, idx, 0);
                                        else if (n > 100) updateItemDiscountDirectly(selectedInvoice.id, idx, 100);
                                        setEditingDiscount(prev => {
                                          const copy = { ...prev };
                                          delete copy[item.id];
                                          return copy;
                                        });
                                      }}
                                      placeholder="0"
                                      className={`w-full text-center font-bold py-1 pl-3 pr-1 rounded-md text-xs border focus:outline-none focus:ring-2 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                        activeDisc > 0
                                          ? 'bg-orange-50 border-orange-300 text-orange-700 focus:ring-orange-300'
                                          : 'bg-white border-slate-300 text-slate-700 focus:ring-blue-500'
                                      }`}
                                    />
                                    <span className={`absolute left-1 text-[9px] font-black pointer-events-none ${activeDisc > 0 ? 'text-orange-400' : 'text-slate-300'}`}>%</span>
                                  </div>
                                </div>

                                <div className="flex flex-col gap-0.5">
                                  <span className="text-[9px] font-black text-slate-500 text-center">العدد</span>
                                  <div className="flex items-center gap-0.5 bg-white border border-slate-300 rounded-md p-0.5">
                                    <button
                                      onClick={() => {
                                        if (Number(item.returnedQuantity || 0) > 0 && item.quantity <= Number(item.returnedQuantity || 0)) {
                                          notifyError('صنف مرتبط بمرتجع', `لا يمكن تقليل كمية الصنف عن الكمية المرتجعة منه (${item.returnedQuantity} قطعة).`);
                                          return;
                                        }
                                        soundManager.play('delete');
                                        changeItemQty(selectedInvoice.id, idx, -1);
                                      }}
                                      disabled={Number(item.returnedQuantity || 0) > 0 && item.quantity <= Number(item.returnedQuantity || 0)}
                                      className={`w-5 h-5 rounded flex items-center justify-center transition-colors flex-shrink-0 text-xs font-bold ${
                                        Number(item.returnedQuantity || 0) > 0 && item.quantity <= Number(item.returnedQuantity || 0)
                                          ? 'bg-slate-100 text-slate-300 cursor-not-allowed opacity-50'
                                          : 'bg-slate-100 hover:bg-red-50 text-slate-600 hover:text-red-500 cursor-pointer'
                                      }`}
                                      title={Number(item.returnedQuantity || 0) > 0 && item.quantity <= Number(item.returnedQuantity || 0) ? `الحد الأدنى هو الكمية المرتجعة (${item.returnedQuantity})` : 'إنقاص قطعة واحدة'}
                                    >
                                      -
                                    </button>
                                    <input
                                      type="number"
                                      value={qtyValue}
                                      onFocus={(e) => e.target.select()}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setEditingQty(prev => ({ ...prev, [item.id]: val }));
                                        const parsed = parseFloat(val);
                                        const retQty = Number(item.returnedQuantity || 0);
                                        if (!isNaN(parsed) && parsed > 0 && parsed >= retQty) {
                                          updateItemQtyDirectly(selectedInvoice.id, idx, parsed);
                                        }
                                      }}
                                      onBlur={() => {
                                        const parsed = parseFloat(qtyValue);
                                        const retQty = Number(item.returnedQuantity || 0);
                                        const minValid = Math.max(1, retQty);
                                        if (isNaN(parsed) || parsed < minValid) {
                                          if (retQty > 0 && parsed < retQty) {
                                            notifyError('صنف مرتبط بمرتجع', `لا يمكن تقليل كمية الصنف عن الكمية المرتجعة منه (${retQty} قطعة).`);
                                          }
                                          updateItemQtyDirectly(selectedInvoice.id, idx, item.quantity);
                                        }
                                        setEditingQty(prev => {
                                          const copy = { ...prev };
                                          delete copy[item.id];
                                          return copy;
                                        });
                                      }}
                                      className="w-full min-w-0 text-center font-bold text-slate-800 text-xs focus:outline-none bg-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                    />
                                    <button
                                      onClick={() => { soundManager.play('add'); changeItemQty(selectedInvoice.id, idx, 1); }}
                                      className="bg-slate-100 hover:bg-green-50 text-slate-600 hover:text-green-500 w-5 h-5 rounded flex items-center justify-center transition-colors flex-shrink-0 text-xs font-bold cursor-pointer"
                                      title="إضافة قطعة واحدة"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>
                              </div>

                              {/* ملخص الحساب */}
                              <div className="flex justify-between items-center mt-1.5 pt-1 border-t border-slate-200/60 text-[11px]">
                                <div>
                                  {activeDisc > 0 && (
                                    <span className="text-orange-600 font-bold bg-orange-100/80 px-1.5 py-0.5 rounded text-[10px]">
                                      خصم: -{discAmt.toLocaleString('en-US')} ج
                                    </span>
                                  )}
                                </div>
                                <div className="font-extrabold text-blue-600 text-xs">
                                  {lineNet.toLocaleString('en-US')}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                    <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                      <table className="w-full text-right border-collapse">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200">
                            <th className="px-4 py-3 text-slate-600 font-bold text-xs">اسم الصنف والمقاس</th>
                            <th className="px-3 py-3 text-slate-600 font-bold text-xs text-center">الكمية بالفاتورة</th>
                            <th className="px-3 py-3 text-slate-600 font-bold text-xs text-center">سعر الوحدة</th>
                            <th className="px-3 py-3 text-slate-600 font-bold text-xs text-center">الخصم (%)</th>
                            <th className="px-3 py-3 text-slate-600 font-bold text-xs text-center">بعد الخصم</th>
                            <th className="px-3 py-3 text-slate-600 font-bold text-xs text-center">إجمالي الصنف</th>
                            <th className="px-3 py-3 text-slate-600 font-bold text-xs text-center">الإجراءات</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {(selectedInvoice.items || []).map((item, idx) => {
                            const qtyValue = editingQty[item.id] !== undefined ? editingQty[item.id] : item.quantity;
                            const priceValue = editingPrice[item.id] !== undefined ? editingPrice[item.id] : item.price;
                            const discValue = editingDiscount[item.id] !== undefined ? editingDiscount[item.id] : (item.itemDiscount ?? item.discount ?? 0);
                            const discPct = Number(discValue) || 0;
                            const lineGross = safeMath.multiply(item.price, item.quantity);
                            const discAmt = safeMath.calculatePercentage(lineGross, discPct);
                            const lineNet = item.total !== undefined ? Number(item.total) : safeMath.subtract(lineGross, discAmt);
                            const netUnitPrice = item.quantity > 0 ? safeMath.fromCents(Math.round(safeMath.toCents(lineNet) / item.quantity)) : safeMath.subtract(item.price, safeMath.calculatePercentage(item.price, discPct));
                            return (
                              <tr key={idx} className={`hover:bg-slate-50/50 transition-colors ${item.isAddedItem ? 'bg-emerald-50/30' : ''}`}>
                                <td className="px-4 py-3 text-sm">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span>{renderProductTitleAndSize(item.name)}</span>
                                    {Number(item.returnedQuantity || 0) > 0 && (
                                      <span className="bg-amber-100 text-amber-800 text-[10px] font-black px-2 py-0.5 rounded-md border border-amber-300">
                                        مرتجع منه: {item.returnedQuantity}
                                      </span>
                                    )}
                                    {item.isAddedItem && (
                                      <span className="bg-emerald-100 text-emerald-800 text-[10px] font-black px-2 py-0.5 rounded-md border border-emerald-300">
                                        + إضافة جديدة
                                      </span>
                                    )}
                                    {item.isQuantityIncreased && item.originalQuantity !== undefined && item.quantity > item.originalQuantity && (
                                      <span className="bg-blue-100 text-blue-800 text-[10px] font-black px-2 py-0.5 rounded-md border border-blue-300">
                                        زيادة كمية (الأصل: {item.originalQuantity})
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-3 py-3 text-center">
                                  <div className="flex justify-center items-center gap-1.5">
                                    <button
                                      onClick={() => {
                                        if (Number(item.returnedQuantity || 0) > 0 && item.quantity <= Number(item.returnedQuantity || 0)) {
                                          notifyError('صنف مرتبط بمرتجع', `لا يمكن تقليل كمية الصنف عن الكمية المرتجعة منه (${item.returnedQuantity} قطعة).`);
                                          return;
                                        }
                                        soundManager.play('delete');
                                        changeItemQty(selectedInvoice.id, idx, -1);
                                      }}
                                      disabled={Number(item.returnedQuantity || 0) > 0 && item.quantity <= Number(item.returnedQuantity || 0)}
                                      className={`w-7 h-7 rounded-full text-base flex items-center justify-center transition-colors ${
                                        Number(item.returnedQuantity || 0) > 0 && item.quantity <= Number(item.returnedQuantity || 0)
                                          ? 'bg-slate-100 text-slate-300 cursor-not-allowed opacity-50'
                                          : 'bg-slate-100 hover:bg-red-50 hover:text-red-600 text-slate-600 font-bold cursor-pointer'
                                      }`}
                                      title={Number(item.returnedQuantity || 0) > 0 && item.quantity <= Number(item.returnedQuantity || 0) ? `الحد الأدنى هو الكمية المرتجعة (${item.returnedQuantity})` : 'إنقاص قطعة واحدة'}
                                    >
                                      -
                                    </button>
                                    <input
                                      type="number"
                                      value={qtyValue}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setEditingQty(prev => ({ ...prev, [item.id]: val }));
                                        const parsed = parseFloat(val);
                                        const retQty = Number(item.returnedQuantity || 0);
                                        if (!isNaN(parsed) && parsed > 0 && parsed >= retQty) {
                                          updateItemQtyDirectly(selectedInvoice.id, idx, parsed);
                                        }
                                      }}
                                      onBlur={() => {
                                        const parsed = parseFloat(qtyValue);
                                        const retQty = Number(item.returnedQuantity || 0);
                                        const minValid = Math.max(1, retQty);
                                        if (isNaN(parsed) || parsed < minValid) {
                                          if (retQty > 0 && parsed < retQty) {
                                            notifyError('صنف مرتبط بمرتجع', `لا يمكن تقليل كمية الصنف عن الكمية المرتجعة منه (${retQty} قطعة).`);
                                          }
                                          updateItemQtyDirectly(selectedInvoice.id, idx, item.quantity);
                                        }
                                        setEditingQty(prev => {
                                          const copy = { ...prev };
                                          delete copy[item.id];
                                          return copy;
                                        });
                                      }}
                                      className="w-12 text-center bg-slate-100 border border-slate-200 text-slate-800 font-bold py-1 px-1 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 focus:bg-white transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                    />
                                    <button
                                      onClick={() => { soundManager.play('add'); changeItemQty(selectedInvoice.id, idx, 1); }}
                                      className="w-7 h-7 rounded-full bg-slate-100 hover:bg-blue-50 hover:text-blue-600 text-slate-600 font-bold text-base flex items-center justify-center transition-colors cursor-pointer"
                                      title="إضافة قطعة واحدة"
                                    >
                                      +
                                    </button>
                                  </div>
                                </td>
                                <td className="px-3 py-3 text-slate-700 text-sm font-semibold">
                                  <div className="flex items-center justify-center gap-1">
                                    <input
                                      type="number"
                                      value={priceValue}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setEditingPrice(prev => ({ ...prev, [item.id]: val }));
                                        const parsed = parseFloat(val);
                                        if (!isNaN(parsed) && parsed >= 0) {
                                          updateItemPriceDirectly(selectedInvoice.id, idx, parsed);
                                        }
                                      }}
                                      onBlur={() => {
                                        const parsed = parseFloat(priceValue);
                                        if (isNaN(parsed) || parsed < 0) {
                                          updateItemPriceDirectly(selectedInvoice.id, idx, item.price);
                                        }
                                        setEditingPrice(prev => {
                                          const copy = { ...prev };
                                          delete copy[item.id];
                                          return copy;
                                        });
                                      }}
                                      className="w-16 text-center bg-slate-50 border border-slate-200 text-slate-800 font-bold py-1 px-1 rounded text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 focus:bg-white transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                    />
                                  </div>
                                </td>
                                {/* الخصم (%) */}
                                <td className="px-3 py-3 text-center">
                                  <div className="flex items-center justify-center gap-1">
                                    <input
                                      type="number"
                                      min="-100"
                                      max="100"
                                      step="0.5"
                                      value={discValue}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setEditingDiscount(prev => ({ ...prev, [item.id]: val }));
                                        const parsed = parseFloat(val);
                                        if (!isNaN(parsed) && parsed >= -100 && parsed <= 100) {
                                          updateItemDiscountDirectly(selectedInvoice.id, idx, parsed);
                                        } else if (val === '' || val === '0') {
                                          updateItemDiscountDirectly(selectedInvoice.id, idx, 0);
                                        }
                                      }}
                                      onBlur={() => {
                                        const parsed = parseFloat(discValue);
                                        if (isNaN(parsed) || parsed < -100 || parsed > 100) {
                                          updateItemDiscountDirectly(selectedInvoice.id, idx, 0);
                                        }
                                        setEditingDiscount(prev => {
                                          const copy = { ...prev };
                                          delete copy[item.id];
                                          return copy;
                                        });
                                      }}
                                      placeholder="0"
                                      className={`w-14 text-center font-bold py-1 px-1 rounded text-sm border focus:outline-none focus:ring-2 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                                        discPct > 0
                                          ? 'bg-orange-50 border-orange-300 text-orange-700 font-black focus:ring-orange-300'
                                          : 'bg-slate-50 border-slate-200 text-slate-700 focus:ring-blue-400'
                                      }`}
                                    />
                                    <span className={`text-xs font-bold ${discPct > 0 ? 'text-orange-600' : 'text-slate-400'}`}>%</span>
                                  </div>
                                </td>
                                <td className="px-3 py-3 text-center text-xs font-bold">
                                  <span className={discPct > 0 ? 'text-orange-600 bg-orange-50 px-1.5 py-0.5 rounded border border-orange-200' : 'text-slate-700'}>
                                    {netUnitPrice.toLocaleString('en-US')}
                                  </span>
                                </td>
                                <td className="px-3 py-3 text-center text-blue-600 text-sm font-bold">{lineNet.toLocaleString('en-US')}</td>
                                <td className="px-3 py-3 text-center">
                                  <button
                                    onClick={() => {
                                      if (Number(item.returnedQuantity || 0) > 0) {
                                        notifyError('صنف مرتبط بمرتجع', `لا يمكن حذف هذا الصنف لوجود مرتجع مسجل عليه (${item.returnedQuantity} قطعة).`);
                                        return;
                                      }
                                      soundManager.play('delete');
                                      deleteItemFromInvoice(selectedInvoice.id, idx);
                                    }}
                                    disabled={Number(item.returnedQuantity || 0) > 0}
                                    className={`p-2 rounded-xl min-w-[34px] min-h-[34px] flex items-center justify-center transition-all duration-200 ${
                                      Number(item.returnedQuantity || 0) > 0
                                        ? 'text-slate-300 opacity-40 cursor-not-allowed'
                                        : 'text-red-500 hover:text-red-700 hover:bg-red-50 cursor-pointer'
                                    }`}
                                    title={Number(item.returnedQuantity || 0) > 0 ? `مرتبط بمرتجع (${item.returnedQuantity} قطعة) - لا يمكن حذفه` : 'حذف هذا البند بالكامل'}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    )}
                  </div>

                  {/* صندوق اختيار تسوية الأصناف المضافة */}
                  {Number(selectedInvoice.addedItemsAmount) > 0 && (
                    <div className="bg-gradient-to-r from-emerald-50 via-teal-50 to-blue-50 border-2 border-emerald-300 rounded-2xl p-4 space-y-3 text-right shadow-sm">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 pb-2 border-b border-emerald-200/80">
                        <span className="font-black text-sm text-emerald-950 flex items-center gap-1.5">
                          <span>📦</span>
                          <span>طريقة سداد الأصناف المضافة حديثاً (+{Number(selectedInvoice.addedItemsAmount).toLocaleString('en-US')} ج.م):</span>
                        </span>
                        <span className="text-xs font-bold text-slate-600">
                          {selectedInvoice.addedItemsPaymentMode === 'cash' 
                            ? '🟢 مدفوعة كاش بالكامل (في الدرج - لا تزيد الدَّين)'
                            : selectedInvoice.addedItemsPaymentMode === 'custom'
                            ? '🔵 جزء كاش وجزء على الحساب'
                            : '🟠 تضاف على الحساب السابق / المتبقي'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => handleSetAddedItemsPayment('deferred', 0)}
                          className={`p-3 rounded-xl border-2 text-xs font-bold transition-all text-center flex flex-col items-center justify-center gap-1 cursor-pointer ${
                            (selectedInvoice.addedItemsPaymentMode || 'deferred') === 'deferred'
                              ? 'bg-amber-500 text-white border-amber-600 shadow-md ring-2 ring-amber-300'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <span className="text-sm">⏳ تضاف على الحساب / المتبقي</span>
                          <span className="text-[10px] opacity-90 font-medium">(تزيد مديونية العميل)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSetAddedItemsPayment('cash', Number(selectedInvoice.addedItemsAmount || 0))}
                          className={`p-3 rounded-xl border-2 text-xs font-bold transition-all text-center flex flex-col items-center justify-center gap-1 cursor-pointer ${
                            selectedInvoice.addedItemsPaymentMode === 'cash'
                              ? 'bg-emerald-600 text-white border-emerald-700 shadow-md ring-2 ring-emerald-300'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <span className="text-sm">💵 مدفوعة كاش بالكامل</span>
                          <span className="text-[10px] opacity-90 font-medium">(سداد نقدي في الدرج)</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSetAddedItemsPayment('custom', selectedInvoice.addedItemsPaidCash || 0)}
                          className={`p-3 rounded-xl border-2 text-xs font-bold transition-all text-center flex flex-col items-center justify-center gap-1 cursor-pointer ${
                            selectedInvoice.addedItemsPaymentMode === 'custom'
                              ? 'bg-blue-600 text-white border-blue-700 shadow-sm ring-2 ring-blue-300'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <span className="text-sm">✏️ سداد جزء كاش والباقي آجل</span>
                          <span className="text-[10px] opacity-90 font-medium">(تحديد مبلغ نقدي)</span>
                        </button>
                      </div>

                      {selectedInvoice.addedItemsPaymentMode === 'custom' && (
                        <div className="flex flex-wrap items-center gap-2 bg-white/90 p-2.5 rounded-xl border border-blue-200 mt-1">
                          <span className="text-xs font-bold text-slate-700">المبلغ المدفوع كاش الآن:</span>
                          <div className="flex items-center gap-1 bg-white border border-emerald-400 rounded-lg px-2 py-1">
                            <input
                              type="number"
                              min="0"
                              max={Number(selectedInvoice.addedItemsAmount || 0)}
                              value={customCashAmountInput !== '' ? customCashAmountInput : (selectedInvoice.addedItemsPaidCash || '')}
                              onChange={(e) => setCustomCashAmountInput(e.target.value)}
                              onBlur={() => {
                                const amt = Math.max(0, Math.min(Number(selectedInvoice.addedItemsAmount || 0), parseFloat(customCashAmountInput) || 0));
                                handleSetAddedItemsPayment('custom', amt);
                                setCustomCashAmountInput(String(amt));
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const amt = Math.max(0, Math.min(Number(selectedInvoice.addedItemsAmount || 0), parseFloat(customCashAmountInput) || 0));
                                  handleSetAddedItemsPayment('custom', amt);
                                  setCustomCashAmountInput(String(amt));
                                }
                              }}
                              placeholder="0"
                              className="w-24 text-center font-black text-emerald-600 text-sm focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                          </div>
                          <span className="text-xs text-amber-800 font-bold mr-auto">
                            (المتبقي يضاف لحساب العميل: {Math.max(0, Number(selectedInvoice.addedItemsAmount || 0) - (selectedInvoice.addedItemsPaidCash || 0)).toLocaleString('en-US')})
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ملخص المبالغ */}
                  <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-right space-y-2.5">


                    {/* خصم إضافي عام على الفاتورة */}
                    <div className="flex justify-between items-center text-sm py-1.5 border-y border-slate-200/70">
                      <div className="flex items-center gap-2">
                        <span className="text-slate-700 font-bold">خصم إضافي على الفاتورة:</span>
                        <div className="flex items-center bg-white border border-slate-300 rounded-lg px-2 py-1 shadow-2xs">
                          <input
                            type="number"
                            min="0"
                            value={invoiceDiscountInput !== null ? invoiceDiscountInput : (selectedInvoice.discountAmount || 0)}
                            onChange={(e) => setInvoiceDiscountInput(e.target.value)}
                            onBlur={() => {
                              const val = parseFloat(invoiceDiscountInput);
                              if (!isNaN(val) && val >= 0) {
                                updateInvoiceDiscount(selectedInvoice.id, val);
                              }
                              setInvoiceDiscountInput(null);
                            }}
                            className="w-20 text-center font-black text-red-600 text-sm focus:outline-none bg-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            placeholder="0"
                          />
                        </div>
                      </div>
                      {selectedInvoice.discountAmount > 0 && (
                        <span className="text-red-600 font-bold">-{Number(selectedInvoice.discountAmount).toLocaleString('en-US')}</span>
                      )}
                    </div>

                    {selectedInvoice.taxAmount > 0 && (
                      <div className="flex justify-between text-sm text-slate-600">
                        <span>الضريبة:</span>
                        <span className="font-semibold text-slate-800">+{selectedInvoice.taxAmount}</span>
                      </div>
                    )}
                    <div className="flex justify-between items-center text-lg font-bold text-slate-800 pt-1">
                      <span>{(selectedInvoice.isReturn || selectedInvoice.type === 'return' || String(selectedInvoice.id).startsWith('RET-') || String(selectedInvoice.invoiceId).startsWith('RET-')) ? 'إجمالي المبلغ المسترد للعميل:' : 'الإجمالي النهائي للمبيعات:'}</span>
                      <span className={`${(selectedInvoice.isReturn || selectedInvoice.type === 'return' || String(selectedInvoice.id).startsWith('RET-') || String(selectedInvoice.invoiceId).startsWith('RET-')) ? 'text-amber-600' : 'text-blue-600'} font-extrabold text-xl`}>
                        {(selectedInvoice.isReturn || selectedInvoice.type === 'return' || String(selectedInvoice.id).startsWith('RET-') || String(selectedInvoice.invoiceId).startsWith('RET-')) ? '-' : ''}{Number(selectedInvoice.total || 0).toLocaleString('en-US')}
                      </span>
                    </div>

                    {!(selectedInvoice.isReturn || selectedInvoice.type === 'return' || String(selectedInvoice.id).startsWith('RET-') || String(selectedInvoice.invoiceId).startsWith('RET-')) && Number(selectedInvoice.returnedTotal || 0) > 0 && (
                      <div className="pt-2 border-t border-amber-200 space-y-1 bg-amber-50/50 p-2.5 rounded-xl">
                        <div className="flex justify-between text-sm text-amber-800 font-bold">
                          <span>قيمة الأصناف المسترجعة من الفاتورة:</span>
                          <span>-{Number(selectedInvoice.returnedTotal).toLocaleString('en-US')}</span>
                        </div>
                        <div className="flex justify-between text-base text-emerald-800 font-black">
                          <span>صافي الفاتورة بعد المرتجع:</span>
                          <span>{(selectedInvoice.netTotal !== undefined ? Number(selectedInvoice.netTotal) : Math.max(0, safeMath.subtract(Number(selectedInvoice.total || 0), Number(selectedInvoice.returnedTotal || 0)))).toLocaleString('en-US')}</span>
                        </div>
                      </div>
                    )}

                    {/* خانة المدفوع نقداً وتعديل العربون / المتبقي */}
                    {!(selectedInvoice.isReturn || selectedInvoice.type === 'return' || String(selectedInvoice.id).startsWith('RET-') || String(selectedInvoice.invoiceId).startsWith('RET-')) && (() => {
                      const netInvoiceTotal = (selectedInvoice.returnedTotal && Number(selectedInvoice.returnedTotal) > 0)
                        ? (selectedInvoice.netTotal !== undefined ? Number(selectedInvoice.netTotal) : Math.max(0, safeMath.subtract(Number(selectedInvoice.total || 0), Number(selectedInvoice.returnedTotal || 0))))
                        : Number(selectedInvoice.total || 0);

                      const currentPaidCash = getCurrentCashPaid(selectedInvoice);
                      const currentRemainingDebt = Math.max(0, safeMath.subtract(netInvoiceTotal, currentPaidCash));

                      return (
                        <div className="pt-2.5 border-t border-slate-200/80 space-y-2">
                          <div className="flex justify-between items-center bg-white p-2.5 rounded-xl border border-slate-300 shadow-2xs">
                            <div className="flex items-center gap-2">
                              <Banknote className="h-5 w-5 text-emerald-600" />
                              <span className="text-slate-800 font-bold text-sm">المدفوع نقداً:</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="number"
                                min="0"
                                max={netInvoiceTotal}
                                value={invoicePaidCashInput !== null ? invoicePaidCashInput : currentPaidCash}
                                onChange={(e) => setInvoicePaidCashInput(e.target.value)}
                                onBlur={() => {
                                  const val = invoicePaidCashInput;
                                  if (val !== null && val !== '') {
                                    handleUpdateCashPaid(val);
                                  }
                                  setInvoicePaidCashInput(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.target.blur();
                                  }
                                }}
                                className="w-24 text-center font-black text-emerald-700 bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-base focus:ring-2 focus:ring-emerald-500 focus:bg-white focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                placeholder="0"
                              />
                            </div>
                          </div>

                          {currentRemainingDebt > 0 && (
                            <div className="flex justify-between items-center bg-red-50 p-2.5 rounded-xl border border-red-200 text-red-700 font-bold text-sm">
                              <span>⏳ المبلغ المتبقي المستحق (آجل):</span>
                              <span className="font-black text-base">{currentRemainingDebt.toLocaleString('en-US')}</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* الحساب السابق وإجمالي الحساب بعد الإضافة */}
                    {(() => {
                      const liveBalances = getCustomerLiveBalances(selectedInvoice, allSales);
                      const dispPrev = Number(liveBalances.previousDebt || 0);
                      const dispNew = Number(liveBalances.newTotalDebt || 0);
                      const hasDebt = dispPrev > 0 || dispNew > 0;
                      if (!hasDebt) return null;

                      return (
                        <div className="pt-2 border-t-2 border-slate-300 space-y-1">
                          <div className="flex justify-between text-sm text-slate-700">
                            <span className="text-slate-600 font-medium">
                              الحساب السابق للعميل:
                            </span>
                            <span className="font-bold text-slate-800">
                              {dispPrev.toLocaleString('en-US')}
                            </span>
                          </div>
                          {dispNew > 0 && (
                            <div className="flex justify-between text-base text-slate-900 font-black bg-blue-50/60 p-2 rounded-lg border border-blue-200">
                              <span>إجمالي الحساب النهائي المستحق:</span>
                              <span className="text-blue-700 font-black text-lg">{dispNew.toLocaleString('en-US')}</span>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* العمود الأيسر: شبكة منتجات نقطة البيع */}
                {showPOSGrid && (
                  <div className="lg:col-span-8 xl:col-span-9 bg-slate-50 rounded-2xl border border-slate-200 p-2 h-[83vh] overflow-y-auto flex flex-col custom-scrollbar text-right">
                    <div className="flex-1 min-h-0">
                      <ProductGrid
                        selectedCategory={editSelectedCategory}
                        onCategoryChange={setEditSelectedCategory}
                        onAddToCart={(product) => handleAddProductToInvoice(selectedInvoice.id, product, newProductDiscount)}
                        categories={editCategories}
                        setCategories={setEditCategories}
                        products={editProducts}
                        setProducts={setEditProducts}
                        productImages={editProductImages || {}}
                        setProductImages={setEditProductImages}
                      />
                    </div>
                  </div>
                )}

              </div>
            </div>

            {/* تذييل المودال (العمليات) */}
            <div className="p-4 md:p-6 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <label className="flex items-center gap-2.5 px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl cursor-pointer hover:bg-slate-100/80 transition-colors select-none text-slate-700 text-sm font-bold shadow-xs">
                <input
                  type="checkbox"
                  checked={showPreviousDebtInPrint}
                  onChange={(e) => setShowPreviousDebtInPrint(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                />
                <span>إظهار الحساب السابق عند الطباعة</span>
              </label>

              <div className="flex flex-wrap gap-2 justify-end">
                <button
                  onClick={async () => {
                    soundManager.play('success');
                    await persistInvoiceData(selectedInvoice, true);
                  }}
                  className="px-6 py-3 bg-emerald-600 text-white rounded-xl font-bold text-base shadow-sm hover:bg-emerald-700 cursor-pointer flex items-center gap-2 transition-all duration-200"
                  title="حفظ كافة التعديلات على الفاتورة وتثبيتها بشكل دائم"
                >
                  <Save className="h-5 w-5" />
                  حفظ التعديلات
                </button>

                <button
                  onClick={() => reprintInvoice(selectedInvoice, { showPreviousDebt: showPreviousDebtInPrint })}
                  className="px-6 py-3 bg-blue-600 text-white rounded-xl font-bold text-base shadow-sm hover:bg-blue-700 cursor-pointer flex items-center gap-2 transition-all duration-200"
                >
                  <Printer className="h-5 w-5" />
                  طباعة الفاتورة
                </button>

                <button
                  onClick={() => {
                    const sInfo = (() => { try { return JSON.parse(localStorage.getItem('storeInfo') || '{}'); } catch (_) { return {}; } })();
                    sendWhatsAppInvoice(selectedInvoice, { 
                      notifySuccess, 
                      notifyError, 
                      storeInfo: sInfo,
                      showPreviousDebt: showPreviousDebtInPrint 
                    });
                  }}
                  className="px-6 py-3 bg-[#25D366] hover:bg-[#20bd5a] text-white rounded-xl font-bold text-base shadow-sm hover:shadow-md cursor-pointer flex items-center gap-2 transition-all duration-200"
                  title="إرسال الفاتورة عبر واتساب"
                >
                  <WhatsAppIcon className="h-5 w-5 fill-current" />
                  إرسال واتساب
                </button>

                {!(selectedInvoice.isReturn || selectedInvoice.type === 'return' || String(selectedInvoice.id).startsWith('RET-') || String(selectedInvoice.invoiceId).startsWith('RET-')) && (
                  <button
                    onClick={() => {
                      const targetInv = selectedInvoice;
                      setShowInvoiceModal(false);
                      setSelectedInvoice(null);
                      handleOpenReturnModal(targetInv);
                    }}
                    className="px-6 py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold text-base shadow-sm cursor-pointer flex items-center gap-2 transition-all duration-200"
                    title="عمل فاتورة مرتجع من هذه الفاتورة"
                  >
                    <RotateCcw className="h-5 w-5" />
                    عمل مرتجع من الفاتورة
                  </button>
                )}

                <button
                  onClick={() => handleDeleteInvoice(selectedInvoice.id)}
                  className="px-6 py-3 bg-red-600 text-white rounded-xl font-bold text-base shadow-sm hover:bg-red-700 cursor-pointer flex items-center gap-2 transition-all duration-200"
                >
                  <Trash2 className="h-5 w-5" />
                  حذف الفاتورة بالكامل
                </button>

                <button
                  onClick={handleCloseInvoiceModal}
                  className="px-5 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl font-bold text-sm cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* مودال اختيار طريقة سداد العربون */}
      {showSettlementModal && (
        <div className="fixed inset-0 z-[10010] flex items-center justify-center bg-black bg-opacity-50">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm text-right border border-slate-200 shadow-2xl">
            <h3 className="text-slate-800 text-lg font-bold mb-2">تسوية المبلغ المتبقي</h3>
            <p className="text-slate-600 text-sm mb-4">إجمالي المبلغ المتبقي: <strong className="text-red-600 font-extrabold text-base">{settlementRemaining} ج.م</strong></p>
            
            <div className="mb-4">
              <label className="block text-xs font-semibold text-slate-500 mb-1">المبلغ المراد سداده:</label>
              <input 
                type="number" 
                value={settlementAmount} 
                onChange={(e) => setSettlementAmount(e.target.value)}
                className="w-full border border-slate-300 rounded-lg p-2 text-slate-800 focus:ring-2 focus:ring-blue-500 font-bold"
                placeholder="أدخل المبلغ..."
                min="0.1"
                step="0.1"
              />
            </div>

            <label className="block text-xs font-semibold text-slate-500 mb-2">اختر طريقة السداد:</label>
            <div className="grid grid-cols-2 gap-2 mb-6">
              {[
                { value: 'cash', label: 'نقداً' },
                { value: 'wallet', label: 'محفظة إلكترونية' },
                { value: 'instapay', label: 'انستا باي' },
                { value: 'deferred', label: 'آجل' }
              ].map(opt => (
                <button
                  key={opt.value}
                  onClick={() => setSettlementMethod(opt.value)}
                  className={`py-2 px-3 rounded-xl border-2 font-bold text-xs transition-all cursor-pointer ${settlementMethod === opt.value
                    ? 'border-blue-600 bg-blue-50 text-blue-600'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300'
                    }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => { setShowSettlementModal(false); setSettlementInvoiceId(null); }}
                className="flex-1 bg-slate-200 hover:bg-slate-300 text-slate-700 py-2.5 rounded-xl font-bold text-xs cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={confirmPayRemaining}
                className="flex-1 bg-green-600 hover:bg-green-700 text-white py-2.5 rounded-xl font-bold text-xs cursor-pointer"
              >
                تأكيد سداد {settlementAmount || 0} ج.م
              </button>
            </div>
          </div>
        </div>
      )}

      {/* نافذة تأكيد الحذف */}
      {confirmModal.isOpen && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4" style={{ zIndex: 100000 }}>
          <div className="bg-white rounded-2xl p-6 w-full max-w-md text-center border border-slate-200 shadow-2xl">
            <div className="w-16 h-16 bg-red-100 rounded-full mx-auto mb-4 flex items-center justify-center">
              <Trash2 className="h-8 w-8 text-red-600" />
            </div>
            <h3 className="text-xl font-bold text-slate-800 mb-2">{confirmModal.title}</h3>
            {confirmModal.content}
            <p className="text-red-500 font-bold text-sm mb-6">{confirmModal.message}</p>
            <div className="flex gap-3">
              <button
                onClick={confirmModal.onConfirm}
                className="flex-1 bg-red-600 hover:bg-red-700 text-white px-6 py-2.5 rounded-xl font-bold text-xs cursor-pointer"
              >
                تأكيد الحذف
              </button>
              <button
                onClick={closeConfirmModal}
                className="flex-1 bg-slate-200 hover:bg-slate-300 text-slate-700 px-6 py-2.5 rounded-xl font-bold text-xs cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* مودال إصدار فاتورة مرتجع */}
      {showReturnModal && returnTargetInvoice && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-[10020] backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl border border-slate-200 text-right">
            {/* Header */}
            <div className="p-5 border-b border-slate-200 flex justify-between items-center bg-amber-50/80">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-sm">
                  <RotateCcw className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-800">إصدار فاتورة مرتجع مبيعات</h3>
                  <p className="text-xs text-slate-500">
                    أصل الفاتورة: <strong className="font-mono text-slate-700">#{returnTargetInvoice.id}</strong> | 
                    العميل: <strong className="text-slate-700">{returnTargetInvoice.customer?.name || 'عميل نقدي'}</strong>
                  </p>
                </div>
              </div>
              <button
                onClick={() => { soundManager.play('closeWindow'); setShowReturnModal(false); }}
                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 rounded-xl cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto custom-scrollbar">
              {/* Product items table */}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-2">
                  حدد الأصناف والكميات المراد إرجاعها:
                </label>
                <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
                  <div className="grid grid-cols-12 bg-slate-100 p-3 text-xs font-bold text-slate-700">
                    <div className="col-span-5">اسم المنتج والكميات</div>
                    <div className="col-span-2 text-center">الكمية الأصلية</div>
                    <div className="col-span-2 text-center">سعر الوحدة</div>
                    <div className="col-span-3 text-center">الكمية المرتجعة</div>
                  </div>
                  {(returnTargetInvoice.items || []).map((it) => {
                    const currentReturnQty = Number(returnQuantities[it.id] || 0);
                    const originalQty = Number(it.quantity || 0);
                    const prevReturned = Number(returnPreviouslyReturnedQtys[it.id] || 0);
                    const maxReturnableQty = Math.max(0, safeMath.subtract(originalQty, prevReturned));
                    const isFullyReturned = maxReturnableQty <= 0;

                    return (
                      <div key={it.id} className={`grid grid-cols-12 items-center p-3 text-sm ${isFullyReturned ? 'bg-slate-50/70 opacity-60' : 'hover:bg-slate-50/60'}`}>
                        <div className="col-span-5 text-right space-y-0.5">
                          <div className="font-bold text-slate-800 truncate" title={it.name}>
                            {it.name}
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {isFullyReturned ? (
                              <span className="text-[10px] bg-red-100 text-red-700 font-bold px-1.5 py-0.2 rounded">
                                ✓ مسترجع بالكامل مسبقاً
                              </span>
                            ) : prevReturned > 0 ? (
                              <span className="text-[10px] bg-amber-100 text-amber-800 font-bold px-1.5 py-0.2 rounded">
                                مسترجع سابقاً: {prevReturned} | المتاح: {maxReturnableQty}
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-400">
                                متاح للإرجاع: {maxReturnableQty}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="col-span-2 text-center font-bold text-slate-600">
                          {originalQty}
                        </div>
                        <div className="col-span-2 text-center">
                          {(() => {
                            const discPct = Number(it.itemDiscount ?? it.discount ?? it.discountPercentage) || 0;
                            const grossPrice = Number(it.price || 0);
                            const netUnitPrice = (it.total && it.quantity)
                              ? safeMath.fromCents(Math.round(safeMath.toCents(Number(it.total)) / Number(it.quantity)))
                              : (discPct !== 0 ? safeMath.subtract(grossPrice, safeMath.calculatePercentage(grossPrice, discPct)) : grossPrice);
                            return (
                              <div>
                                <div className="font-bold text-slate-800 text-xs md:text-sm">
                                  {netUnitPrice.toLocaleString('en-US')} ج.م
                                </div>
                                {discPct > 0 && (
                                  <span className="text-[10px] text-orange-600 font-semibold block">
                                    خصم {discPct}% (الأصل: {grossPrice})
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                        <div className="col-span-3 flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleReturnQtyChange(it.id, maxReturnableQty, -1)}
                            disabled={currentReturnQty <= 0 || isFullyReturned}
                            className="w-8 h-8 rounded-lg bg-slate-200 hover:bg-slate-300 disabled:opacity-30 disabled:cursor-not-allowed font-bold text-slate-700 flex items-center justify-center cursor-pointer transition-all"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            min="0"
                            max={maxReturnableQty}
                            value={currentReturnQty}
                            disabled={isFullyReturned}
                            onChange={(e) => handleReturnQtyInput(it.id, maxReturnableQty, e.target.value)}
                            className="w-14 text-center font-bold border border-slate-300 rounded-lg py-1 text-slate-800 focus:ring-2 focus:ring-amber-500 text-sm disabled:bg-slate-100 disabled:cursor-not-allowed"
                          />
                          <button
                            type="button"
                            onClick={() => handleReturnQtyChange(it.id, maxReturnableQty, 1)}
                            disabled={currentReturnQty >= maxReturnableQty || isFullyReturned}
                            className="w-8 h-8 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 disabled:opacity-30 disabled:cursor-not-allowed font-bold flex items-center justify-center cursor-pointer transition-all"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Settlement method choice */}
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
                <label className="block text-xs font-bold text-slate-600 mb-2.5">
                  طريقة تسوية المرتجع للعميل:
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setReturnRefundMethod('cash')}
                    className={`p-3 rounded-xl border-2 font-bold text-xs flex flex-col items-center gap-1 transition-all cursor-pointer ${
                      returnRefundMethod === 'cash'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-800 shadow-xs'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <span className="text-base">💵</span>
                    <span>رد نقدي (كاش من الدرج)</span>
                    <span className="text-[10px] text-slate-400 font-normal">صرف فوري من درج النقدية</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (returnIsCashCustomer || !returnCustomerObj) {
                        notifyError('العميل غير مسجل', 'لا يمكن الخصم من الحساب لعميل نقدي ليس له ملف مسجل. يرجى اختيار (رد نقدي كاش).');
                        return;
                      }
                      if (returnCustomerDebt <= 0) {
                        notifyError('لا توجد مديونية للخصم منها', `العميل "${returnCustomerObj?.name}" ليس عليه أي مديونية سابقة (المديونية: 0 ج.م). الحساب خالص، يرجى اختيار (رد نقدي كاش).`);
                        return;
                      }
                      setReturnRefundMethod('debt_reduction');
                    }}
                    className={`p-3 rounded-xl border-2 font-bold text-xs flex flex-col items-center gap-1 transition-all cursor-pointer ${
                      returnRefundMethod === 'debt_reduction'
                        ? 'border-amber-500 bg-amber-50 text-amber-800 shadow-xs'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    <span className="text-base">⏳</span>
                    <span>خصم من حساب العميل</span>
                    {returnIsCashCustomer || !returnCustomerObj ? (
                      <span className="text-[10px] text-amber-600 font-bold bg-amber-100 px-2 py-0.5 rounded-full">عميل نقدي (غير متاح)</span>
                    ) : returnCustomerDebt <= 0 ? (
                      <span className="text-[10px] text-slate-500 font-bold bg-slate-100 px-2 py-0.5 rounded-full">المديونية: 0 ج.م (خالص)</span>
                    ) : (
                      <span className="text-[10px] text-amber-700 font-bold bg-amber-100 px-2 py-0.5 rounded-full">مديونية سابقة: {returnCustomerDebt.toLocaleString('en-US')} ج</span>
                    )}
                  </button>
                </div>
              </div>

              {/* Refund calculation banner */}
              {(() => {
                const total = calculateReturnTotal();
                const isDebtMethod = returnRefundMethod === 'debt_reduction';
                const debt = returnCustomerDebt || 0;
                const isCompound = isDebtMethod && debt > 0 && total > debt;
                const cashPortion = isCompound ? safeMath.subtract(total, debt) : 0;
                const debtPortion = isCompound ? debt : (isDebtMethod ? total : 0);

                return (
                  <div className="bg-amber-500/10 border border-amber-300 rounded-xl p-4 space-y-2">
                    <div className="flex justify-between items-center">
                      <div>
                        <span className="text-xs text-amber-800 font-bold block">إجمالي قيمة المرتجع المستحقة:</span>
                        <span className="text-[11px] text-slate-600">
                          {!isDebtMethod && 'سيتم صرف كامل المبلغ نقداً من الدرج للعميل.'}
                          {isDebtMethod && !isCompound && `سيتم خصم كامل المبلغ (${total.toLocaleString('en-US')} ج.م) من مديونية العميل.`}
                          {isCompound && `تسوية مركبة: تصفية مديونية العميل بالكامل (${debt.toLocaleString('en-US')} ج.م) + صرف الفارق المتبقي (${cashPortion.toLocaleString('en-US')} ج.م) نقداً من الدرج.`}
                        </span>
                      </div>
                      <div className="text-2xl font-black text-amber-600 font-mono">
                        {total.toLocaleString('en-US')} ج.م
                      </div>
                    </div>

                    {isCompound && total > 0 && (
                      <div className="pt-2 border-t border-amber-200/60 grid grid-cols-2 gap-2 text-xs">
                        <div className="bg-white/80 p-2 rounded-lg border border-amber-200">
                          <span className="text-slate-500 block text-[10px]">خصم من مديونية العميل:</span>
                          <strong className="text-amber-800 font-bold">{debtPortion.toLocaleString('en-US')} ج.م (تصبح 0)</strong>
                        </div>
                        <div className="bg-white/80 p-2 rounded-lg border border-emerald-300">
                          <span className="text-emerald-700 block text-[10px]">رد نقدي من درج الكاشير:</span>
                          <strong className="text-emerald-700 font-bold">{cashPortion.toLocaleString('en-US')} ج.م</strong>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex gap-3">
              <button
                type="button"
                onClick={() => setShowReturnModal(false)}
                className="flex-1 py-3 px-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl text-sm transition-all cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleConfirmReturnInvoice}
                disabled={calculateReturnTotal() <= 0}
                className="flex-[2] py-3 px-4 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2 shadow-md hover:shadow-lg transition-all cursor-pointer"
              >
                <RotateCcw className="w-5 h-5" />
                <span>تأكيد واستخراج فاتورة المرتجع ({calculateReturnTotal().toLocaleString('en-US')} ج.م)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Reports;
