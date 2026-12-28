import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  TrendingUp,
  Users,
  Package,
  DollarSign,
  ShoppingCart,
  AlertTriangle,
  Activity,
  RefreshCw,
  Clock,
  ArrowLeftRight,
  ShieldCheck
} from 'lucide-react';
import soundManager from '../utils/soundManager.js';
import emojiManager from '../utils/emojiManager.js';
import storageOptimizer from '../utils/storageOptimizer.js';
import { formatDate, formatTimeOnly, formatWeekday, formatDateTime, getCurrentDate, getLocalDateString, getLocalDateFormatted, formatDateToDDMMYYYY, safeParseDate } from '../utils/dateUtils.js';
import safeMath from '../utils/safeMath.js';
import syncManager from '../utils/syncManager.js';
import { ensureAlwaysOpenShift } from '../utils/permanentShift.js';

const Dashboard = () => {
  const navigate = useNavigate();
  const [activeShift, setActiveShift] = useState(null);
  const [stats, setStats] = useState({
    totalSales: 0,
    totalOrders: 0,
    totalCustomers: 0,
    totalProducts: 0
  });

  const [recentOrders, setRecentOrders] = useState([]);
  const [lowStockProducts, setLowStockProducts] = useState([]);
  const [deliveryNotifications, setDeliveryNotifications] = useState([]);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // تحليل البيانات الحقيقية لمبيعات اليوم (الوردية مفتوحة دائماً بدون إغلاق)
  const analyzeRealData = () => {
    try {
      const currentShift = ensureAlwaysOpenShift({ persist: true });
      setActiveShift(currentShift);

      const products = storageOptimizer.get('products', []) || [];
      const totalProducts = products.length;

      // المنتجات منخفضة المخزون - معطل بطلب من المستخدم
      const lowStock = [];

      // دمج كل الفواتير (مخزن المبيعات + الوردية الدائمة) وتصفية فواتير اليوم بدقة
      const todayString = getLocalDateString();
      const toLocalYMD = (val) => {
        if (!val) return '';
        const d = safeParseDate(val);
        if (!d || isNaN(d.getTime())) return '';
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      };
      const isReturnInv = (s) => Boolean(s?.isReturn || s?.type === 'return' || s?.type === 'refund' || String(s?.id || '').startsWith('RET-') || String(s?.invoiceId || '').startsWith('RET-'));

      const allSales = storageOptimizer.get('sales', []) || [];
      const fromShiftObj = Array.isArray(currentShift?.sales) ? currentShift.sales : [];

      const salesMap = new Map();
      [...fromShiftObj, ...allSales].forEach(s => {
        if (s && s.id && !s.isDebtPayment) salesMap.set(String(s.id), s);
      });
      const mergedSales = Array.from(salesMap.values());
      const todayAllEntries = mergedSales.filter(s => toLocalYMD(s.timestamp || s.date) === todayString);
      const todaySales = todayAllEntries.filter(s => !isReturnInv(s));
      const todayReturns = todayAllEntries.filter(s => isReturnInv(s));

      const grossTodaySales = todaySales.reduce((sum, sale) => safeMath.add(sum, sale.total || 0), 0);
      const totalTodayReturns = todayReturns.reduce((sum, ret) => safeMath.add(sum, ret.total || 0), 0);
      const totalSales = Math.max(0, safeMath.subtract(grossTodaySales, totalTodayReturns));
      const totalOrders = todaySales.length;

      // حساب عدد العملاء الفريدين اليوم
      const customerMap = new Map();
      todaySales.forEach(sale => {
        if (sale && sale.customer && sale.customer.name) {
          customerMap.set(sale.customer.name, true);
        }
      });
      const totalCustomers = customerMap.size;

      // طلبات الاستلام المقررة اليوم
      const deliveryOrders = mergedSales.filter(sale => {
        const hasDownPayment = sale && !isReturnInv(sale) && sale.downPayment && sale.downPayment.enabled;
        const isToday = sale && sale.downPayment?.deliveryDate === todayString;
        return hasDownPayment && isToday;
      });

      // آخر فواتير البيع المسجلة (بدون سدادات المديونية أو المرتجعات)
      const regularSalesOnly = mergedSales.filter(s => !isReturnInv(s));
      const recent = (todaySales.length > 0 ? todaySales : regularSalesOnly)
        .slice()
        .sort((a, b) => {
          const da = safeParseDate(a.timestamp || a.date)?.getTime() || 0;
          const db = safeParseDate(b.timestamp || b.date)?.getTime() || 0;
          return db - da;
        })
        .slice(0, 5)
        .map(sale => ({
          id: sale.id,
          customer: sale.customer?.name || 'عميل نقدي',
          amount: Number(sale.total || 0),
          time: formatTimeOnly(sale.timestamp || sale.date),
          paymentMethod: sale.paymentMethod,
          paymentStatus: sale.paymentStatus,
          hasRemaining: Boolean((sale.downPayment?.enabled && Number(sale.downPayment?.remaining ?? 0) > 0) || (sale.paymentMethod === 'deferred' && sale.paymentStatus !== 'complete'))
        }));

      setStats({
        totalSales,
        totalOrders,
        totalCustomers,
        totalProducts
      });

      setLowStockProducts(lowStock);
      setDeliveryNotifications(deliveryOrders);
      setRecentOrders(recent);
    } catch (error) {
      console.error('Error analyzing dashboard data:', error);
    }
  };

  const refreshData = () => {
    setIsRefreshing(true);
    soundManager.play('refresh');
    syncManager.triggerSync().catch(() => {});
    analyzeRealData();
    setTimeout(() => setIsRefreshing(false), 800);
  };

  useEffect(() => {
    analyzeRealData();

    const handleDashboardSync = () => {
      storageOptimizer.clearCache();
      analyzeRealData();
    };

    window.addEventListener('realtimeDataUpdate', handleDashboardSync);
    window.addEventListener('dataUpdated', handleDashboardSync);
    window.addEventListener('databaseSyncTrigger', handleDashboardSync);
    window.addEventListener('storage', handleDashboardSync);
    window.addEventListener('shiftStarted', handleDashboardSync);
    window.addEventListener('shiftEnded', handleDashboardSync);

    // تحديث أمان كل 60 ثانية كـ fallback مع الاعتماد على الأحداث الفورية
    const interval = setInterval(analyzeRealData, 60000);
    return () => {
      clearInterval(interval);
      window.removeEventListener('realtimeDataUpdate', handleDashboardSync);
      window.removeEventListener('dataUpdated', handleDashboardSync);
      window.removeEventListener('databaseSyncTrigger', handleDashboardSync);
      window.removeEventListener('storage', handleDashboardSync);
      window.removeEventListener('shiftStarted', handleDashboardSync);
      window.removeEventListener('shiftEnded', handleDashboardSync);
    };
  }, []);

  const getPaymentMethodText = (method) => {
    switch (method) {
      case 'cash': return 'نقداً';
      case 'wallet': return 'محفظة';
      case 'instapay': return 'انستا باي';
      case 'bank': return 'تحويل';
      case 'deferred': return 'آجل';
      case 'debt_reduction': return 'خصم مديونية';
      default: return method || 'غير محدد';
    }
  };

  const storeTitle = (() => {
    try {
      const info = JSON.parse(localStorage.getItem('storeInfo') || '{}');
      return info.storeName || info.companyName || 'الأمين للأدوات الصحية';
    } catch (_) {
      return 'الأمين للأدوات الصحية';
    }
  })();

  return (
    <div className="min-h-screen bg-slate-50 relative pb-12 overflow-x-hidden">
      {/* Background shapes */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-blue-500/5 rounded-full filter blur-3xl"></div>
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-purple-500/5 rounded-full filter blur-3xl"></div>
      </div>

      <div className="container mx-auto px-4 py-8 relative z-10 space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-800">{storeTitle}</h1>
            <p className="text-slate-500 text-sm mt-1">نظام إدارة المبيعات والمخزون اليومي السهل والمبسط</p>
          </div>
          <div className="flex items-center gap-3 mt-4 md:mt-0 text-right">
            <button
              onClick={refreshData}
              disabled={isRefreshing}
              className="p-2 bg-white text-slate-700 rounded-xl border border-slate-300 hover:bg-slate-50 shadow-sm cursor-pointer"
              title="تحديث البيانات"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
            <div>
              <div className="text-xs text-slate-500 font-semibold">تاريخ اليوم</div>
              <div className="text-slate-800 font-bold text-sm">{formatDateTime(getCurrentDate())}</div>
            </div>
          </div>
        </div>

        {/* حالة نقطة البيع — مفتوحة دائماً */}
        <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm text-right">
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl flex items-center justify-center bg-green-100 text-green-600">
                <Clock className="h-6 w-6" />
              </div>
              <div>
                <h3 className="font-bold text-slate-800 text-lg">
                  نقطة البيع نشطة ومفتوحة دائماً
                </h3>
                <p className="text-slate-500 text-xs mt-1">
                  النظام يعمل بشكل مستمر بدون الحاجة لفتح أو إغلاق ورديات.
                </p>
              </div>
            </div>
            <div>
              <button
                onClick={() => { soundManager.play('click'); navigate('/pos'); }}
                className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-sm shadow-sm transition-all cursor-pointer"
              >
                فتح نقطة البيع والبدء بالبيع
              </button>
            </div>
          </div>
        </div>

        {/* إحصائيات مبيعات اليوم */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm text-right space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-slate-500 text-xs font-bold uppercase">مبيعات اليوم</span>
              <div className="p-2 bg-blue-50 text-blue-600 rounded-lg"><DollarSign className="h-5 w-5" /></div>
            </div>
            <p className="text-2xl font-extrabold text-slate-800">{stats.totalSales.toLocaleString('en-US')} ج.م</p>
            <p className="text-xs text-slate-400">إجمالي قيمة الفواتير المصدرة اليوم</p>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm text-right space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-slate-500 text-xs font-bold uppercase">فواتير اليوم</span>
              <div className="p-2 bg-purple-50 text-purple-600 rounded-lg"><ShoppingCart className="h-5 w-5" /></div>
            </div>
            <p className="text-2xl font-extrabold text-slate-800">{stats.totalOrders.toLocaleString('en-US')}</p>
            <p className="text-xs text-slate-400">عدد عمليات البيع المكتملة اليوم</p>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm text-right space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-slate-500 text-xs font-bold uppercase">عملاء اليوم</span>
              <div className="p-2 bg-green-50 text-green-600 rounded-lg"><Users className="h-5 w-5" /></div>
            </div>
            <p className="text-2xl font-extrabold text-slate-800">{stats.totalCustomers}</p>
            <p className="text-xs text-slate-400">عدد العملاء الذين تم تسجيلهم اليوم</p>
          </div>

          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm text-right space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-slate-500 text-xs font-bold uppercase">إجمالي أصناف المحل</span>
              <div className="p-2 bg-orange-50 text-orange-600 rounded-lg"><Package className="h-5 w-5" /></div>
            </div>
            <p className="text-2xl font-extrabold text-slate-800">{stats.totalProducts.toLocaleString('en-US')}</p>
            <p className="text-xs text-slate-400">إجمالي المنتجات المسجلة بقاعدة البيانات</p>
          </div>
        </div>

        {/* الصف السفلي: التنبيهات والمعاملات الأخيرة */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          
          {/* تنبيهات الاستلام (عربونات تسليم اليوم) */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm text-right flex flex-col h-[400px]">
            <h4 className="font-bold text-slate-800 border-b border-slate-100 pb-3 mb-4 flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-blue-600" />
              طلبات استلام اليوم (عربونات متبقية)
            </h4>
            <div className="flex-1 overflow-y-auto space-y-3 custom-scrollbar">
              {deliveryNotifications.length > 0 ? (
                deliveryNotifications.map((order) => {
                  const remaining = order.downPayment?.remaining !== undefined
                    ? Number(order.downPayment.remaining)
                    : Math.max(0, safeMath.subtract(order.total || 0, order.downPayment?.amount || 0));
                  return (
                    <div key={order.id} className="p-3 bg-blue-50/50 rounded-xl border border-blue-100 space-y-1.5">
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-slate-800 text-sm">فاتورة #{order.id}</span>
                        <span className="bg-blue-100 text-blue-800 text-[10px] px-2 py-0.5 rounded-full font-bold">استلام اليوم</span>
                      </div>
                      <div className="text-xs text-slate-600">
                        <p>العميل: <strong>{order.customer?.name || 'غير محدد'}</strong></p>
                        <p>الهاتف: <strong className="font-mono">{order.customer?.phone || 'غير محدد'}</strong></p>
                        <p>المتبقي للسداد: <strong className="text-red-600">{remaining} ج.م</strong></p>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-16 text-slate-400">
                  <Package className="h-10 w-10 mx-auto mb-2 text-slate-300" />
                  <p className="text-xs font-semibold">لا توجد طلبات تسليم عربون مجدولة لليوم</p>
                </div>
              )}
            </div>
          </div>

          {/* تنبيهات نواقص المخزون */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm text-right flex flex-col h-[400px]">
            <h4 className="font-bold text-slate-800 border-b border-slate-100 pb-3 mb-4 flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-500" />
              تنبيهات نواقص المخزون
            </h4>
            <div className="flex-1 overflow-y-auto space-y-3 custom-scrollbar">
              {lowStockProducts.length > 0 ? (
                lowStockProducts.map((prod, idx) => (
                  <div key={idx} className="p-3 bg-red-50/40 rounded-xl border border-red-100 flex justify-between items-center text-sm">
                    <div>
                      <p className="font-bold text-slate-800">{prod.name}</p>
                      <p className="text-slate-500 text-xs mt-0.5">الحد الأدنى: {prod.minStock || 5}</p>
                    </div>
                    <div className="text-left">
                      <span className={`px-2.5 py-1 rounded-lg text-xs font-bold ${prod.stock === 0 ? 'bg-red-100 text-red-700' : 'bg-orange-100 text-orange-700'}`}>
                        {prod.stock === 0 ? 'منتهي' : `متبقي: ${prod.stock}`}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-16 text-slate-400">
                  <Package className="h-10 w-10 mx-auto mb-2 text-slate-300" />
                  <p className="text-xs font-semibold">كافة المنتجات بمخزون كافٍ وممتاز</p>
                </div>
              )}
            </div>
          </div>

          {/* آخر المبيعات */}
          <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm text-right flex flex-col h-[400px]">
            <h4 className="font-bold text-slate-800 border-b border-slate-100 pb-3 mb-4 flex items-center gap-2">
              <Activity className="h-5 w-5 text-purple-600" />
              آخر المبيعات
            </h4>
            <div className="flex-1 overflow-y-auto space-y-3 custom-scrollbar">
              {recentOrders.length > 0 ? (
                recentOrders.map((order, idx) => (
                  <div key={idx} className="p-3 bg-slate-50/70 rounded-xl border border-slate-200/50 flex justify-between items-center text-sm">
                    <div className="space-y-1">
                      <p className="font-bold text-slate-800">فاتورة #{order.id}</p>
                      <p className="text-slate-500 text-xs">الوقت: {order.time} | طريقة الدفع: {getPaymentMethodText(order.paymentMethod)}</p>
                    </div>
                    <div className="text-left space-y-1">
                      <p className="font-extrabold text-blue-600">{order.amount.toLocaleString('en-US')} ج.م</p>
                      <span className={`inline-block text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        order.hasRemaining ? 'bg-amber-100 text-amber-800' : 'bg-green-100 text-green-800'
                      }`}>
                        {order.hasRemaining ? 'متبقي للسداد' : 'مكتمل'}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-16 text-slate-400">
                  <ShoppingCart className="h-10 w-10 mx-auto mb-2 text-slate-300" />
                  <p className="text-xs font-semibold">لم يتم إصدار أي فواتير اليوم بعد</p>
                </div>
              )}
            </div>
          </div>

        </div>

      </div>
    </div>
  );
};

export default Dashboard;