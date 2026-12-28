import React, { useState, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ShoppingCart, Trash2, Plus, Minus, X, Tag, Percent } from 'lucide-react';
import { useNotifications } from '../NotificationSystem';
import soundManager from '../../utils/soundManager.js';
import errorHandler from '../../utils/errorHandler.js';
import safeMath from '../../utils/safeMath.js';
import { invoiceEngine } from '../../utils/invoice/index.js';
import { formatMoney, formatQuantity, formatPercentage } from '../../utils/formatters.js';
import { calculateCustomerTotalAccurateDebt, cleanPhone } from '../../utils/customerUtils.js';
import { normalizeArabicDigits, parseSafeFloat } from '../../utils/keyboardUtils.js';

const CartManager = ({
  cart,
  setCart,
  onUpdateQuantity,
  onRemoveFromCart,
  lastAddedTrigger,
  getTotal,
  getDiscountAmount,
  getTaxAmount,
  getRemainingAmount,
  discounts,
  setDiscounts,
  taxes,
  setTaxes,
  downPayment,
  setDownPayment,
  customerInfo,
  setCustomerInfo,
  onOpenDiscountModal,
  onOpenTaxModal,
  isReturnMode = false,
  setIsReturnMode = () => {}
}) => {
  const { notifySuccess, notifyError } = useNotifications();
  const [editingQty, setEditingQty] = useState({});
  const [editingPrice, setEditingPrice] = useState({});
  const [editingDiscount, setEditingDiscount] = useState({});
  const [customerSuggestions, setCustomerSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  // التركيز التلقائي وتحديد النص لحقل العدد للصنف المضاف حديثاً
  React.useEffect(() => {
    if (lastAddedTrigger && lastAddedTrigger.id) {
      const targetIndex = cart.findIndex(item => String(item.id) === lastAddedTrigger.id);
      if (targetIndex !== -1) {
        setTimeout(() => {
          const qtyInput = document.querySelector(`[data-field-type="qty"][data-item-index="${targetIndex}"]`);
          if (qtyInput) {
            qtyInput.focus();
            qtyInput.select();
          }
        }, 50);
      }
    }
  }, [lastAddedTrigger]);

  // حساب الإجمالي الفرعي مع خصومات الأصناف
  const getSubtotal = useMemo(() => {
    return cart.reduce((sum, item) => {
      const linePrice = safeMath.multiply(item.price, item.quantity);
      const itemDisc = Number(item.itemDiscount) || 0;
      const discAmt = safeMath.multiply(linePrice, itemDisc / 100);
      return safeMath.add(sum, safeMath.subtract(linePrice, discAmt));
    }, 0);
  }, [cart]);

  // تحديث سعر المنتج
  const updatePrice = useCallback((id, newPrice) => {
    setCart(prevCart => prevCart.map(item =>
      item.id === id ? { ...item, price: parseFloat(newPrice) || 0 } : item
    ));
  }, [setCart]);

  // تحديث خصم / زيادة الصنف المفرد (%)
  const updateItemDiscount = useCallback((id, rawVal) => {
    const val = parseFloat(rawVal);
    if (isNaN(val) || val < -100) {
      setCart(prev => prev.map(item => item.id === id ? { ...item, itemDiscount: 0 } : item));
      return;
    }
    if (val > 100) {
      notifyError('خصم خاطئ', 'نسبة الخصم / الزيادة يجب أن تكون بين -100% و 100%');
      setCart(prev => prev.map(item => item.id === id ? { ...item, itemDiscount: 100 } : item));
      return;
    }
    setCart(prev => prev.map(item => item.id === id ? { ...item, itemDiscount: val } : item));
  }, [setCart, notifyError]);

  // تحديث الكمية
  const updateQuantity = useCallback((id, newQuantity) => {
    if (newQuantity <= 0) {
      onRemoveFromCart(id);
    } else {
      onUpdateQuantity(id, newQuantity);
    }
  }, [onUpdateQuantity, onRemoveFromCart]);

  // التنقل بالأسهم لأعلى وأسفل بين حقول نفس النوع عبر المنتجات
  const handleKeyDown = useCallback((e, fieldType, currentIndex) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextInput = document.querySelector(`[data-field-type="${fieldType}"][data-item-index="${currentIndex + 1}"]`);
      if (nextInput) {
        nextInput.focus();
        nextInput.select();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevInput = document.querySelector(`[data-field-type="${fieldType}"][data-item-index="${currentIndex - 1}"]`);
      if (prevInput) {
        prevInput.focus();
        prevInput.select();
      }
    }
  }, []);

  // حذف منتج (الصوت يُشغَّل داخل POSMain.removeFromCart لمنع تكراره مرتين)
  const removeFromCart = useCallback((id) => {
    onRemoveFromCart(id);
  }, [onRemoveFromCart]);

  // مسح السلة
  // ملاحظة: لا نستخدم window.confirm لأنه في Electron يفقد النافذة تركيز الكتابة بعد إغلاقه
  // فتصبح كل الخانات غير قابلة للكتابة — نستخدم نافذة تأكيد داخلية بدلاً منه
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const clearCart = useCallback(() => {
    if (cart.length === 0) return;
    setShowClearConfirm(true);
  }, [cart.length]);

  const confirmClearCart = useCallback(() => {
    setShowClearConfirm(false);
    soundManager.play('delete');
    setEditingQty({});
    setEditingPrice({});
    setEditingDiscount({});
    setCart([]);
    notifySuccess('تم مسح السلة', 'تم حذف جميع المنتجات من السلة');
  }, [setCart, notifySuccess]);

  // تنظيف المسودات المؤقتة للكمية/السعر/الخصم عند إفراغ السلة (مثل بعد إتمام البيع)
  React.useEffect(() => {
    if (cart.length === 0) {
      setEditingQty({});
      setEditingPrice({});
      setEditingDiscount({});
    }
  }, [cart.length]);

  // إغلاق نافذة تأكيد مسح السلة بزر Esc ومنع اختصارات نقطة البيع أثناء فتحها
  React.useEffect(() => {
    if (!showClearConfirm) return;
    const onModalKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setShowClearConfirm(false);
      } else if (e.key === 'F8') {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onModalKeyDown, true);
    return () => window.removeEventListener('keydown', onModalKeyDown, true);
  }, [showClearConfirm]);

  // التمرير التلقائي لأسفل السلة عند إضافة منتج جديد
  React.useEffect(() => {
    const container = document.getElementById('cart-items-container');
    if (container) {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: 'smooth'
      });
    }
  }, [cart.length]);

  // إزالة الخصم الكلي
  const removeDiscount = useCallback(() => {
    setDiscounts({ type: 'percentage', percentage: '', fixed: '' });
    notifySuccess('تم إزالة الخصم', 'تم إزالة الخصم من الفاتورة');
  }, [setDiscounts, notifySuccess]);

  // إزالة الضريبة (مع الحفاظ على بنية vat و name لإعادة الفتح بدون أخطاء)
  const removeTax = useCallback(() => {
    setTaxes(prev => ({ ...prev, enabled: false }));
    notifySuccess('تم إزالة الضريبة', 'تم إزالة الضريبة من الفاتورة');
  }, [setTaxes, notifySuccess]);

  // البحث في العملاء وتحديث بيانات العميل بدقة تامة
  const handleCustomerSearch = useCallback((value, field) => {
    // توحيد الأرقام المكتوبة وحذف الرموز وعلامات التنصيص نهائياً إذا كان الحقل هاتف
    const cleanVal = field === 'phone' 
      ? normalizeArabicDigits(value).replace(/[^\d+]/g, '') 
      : value;

    let updatedInfo = {
      ...(customerInfo || {}),
      [field]: cleanVal
    };

    const normPhone = cleanPhone(field === 'phone' ? cleanVal : (updatedInfo.phone || ''));
    const trimmedName = (field === 'name' ? cleanVal : (updatedInfo.name || '')).trim().toLowerCase();

    // فحص ما إذا كان المدخل يطابق تماماً عميلاً مسجلاً لجلب مديونيته الحية
    // شرط المطابقة التلقائية الصارمة:
    // - للهاتف: يجب كتابة رقم هاتف مكتمل لا يقل عن 8 أرقام (حتى لا يتم اختيار أي عميل بمجرد كتابة 0 أو 01)
    // - للاسم: يجب كتابة اسم مكتمل لا يقل عن 3 أحرف
    try {
      const savedCustomers = JSON.parse(localStorage.getItem('customers') || '[]');
      const allSales = JSON.parse(localStorage.getItem('sales') || '[]');

      let exactMatch = null;
      if (field === 'phone' && normPhone.length >= 8) {
        exactMatch = savedCustomers.find(c => cleanPhone(c.phone) === normPhone);
      } else if (field === 'name' && trimmedName.length >= 3) {
        exactMatch = savedCustomers.find(c => c.name && c.name.trim().toLowerCase() === trimmedName);
      }

      if (exactMatch) {
        const liveDebt = calculateCustomerTotalAccurateDebt(exactMatch, allSales);
        updatedInfo = {
          ...updatedInfo,
          id: exactMatch.id,
          name: exactMatch.name,
          phone: exactMatch.phone || updatedInfo.phone,
          type: exactMatch.type || 'عميل عادي',
          debt: liveDebt > 0 ? liveDebt : Number(exactMatch.debt || 0)
        };
      } else {
        // عند تغيير أو مسح الحقل دون وجود تطابق تام، نفصل المعرف القديم لتجنب ربط الفاتورة بعميل خاطئ
        delete updatedInfo.id;
        delete updatedInfo.debt;
        delete updatedInfo.type;
      }
    } catch (_) {}

    // تفريغ الكائن إذا كان الحقلان فارغين
    if (!updatedInfo.name?.trim() && !updatedInfo.phone?.trim()) {
      updatedInfo = { name: '', phone: '' };
    }

    setCustomerInfo(updatedInfo);

    // قائمة اقتراحات العملاء (تظهر فقط عند كتابة جزء ذي دلالة):
    // - للهاتف: لا نظهر اقتراحات إلا بعد كتابة 3 أرقام على الأقل (لتفادي إظهار كل العملاء عند كتابة 0)
    // - للاسم: لا نظهر اقتراحات إلا بعد كتابة حرفين على الأقل
    try {
      const savedCustomers = JSON.parse(localStorage.getItem('customers') || '[]');
      const allSales = JSON.parse(localStorage.getItem('sales') || '[]');
      let matches = [];

      if (field === 'phone' && normPhone.length >= 3) {
        matches = savedCustomers.filter(c => {
          const cp = cleanPhone(c.phone);
          return cp && cp.includes(normPhone);
        });
      } else if (field === 'name' && trimmedName.length >= 2) {
        matches = savedCustomers.filter(c => {
          return c.name && c.name.trim().toLowerCase().includes(trimmedName);
        });
      }

      if (matches.length > 0) {
        const enriched = matches.slice(0, 5).map(c => {
          const liveDebt = calculateCustomerTotalAccurateDebt(c, allSales);
          return {
            ...c,
            debt: liveDebt > 0 ? liveDebt : Number(c.debt || 0)
          };
        });
        setCustomerSuggestions(enriched);
        setShowSuggestions(true);
      } else {
        setCustomerSuggestions([]);
        setShowSuggestions(false);
      }
    } catch (err) {
      console.error(err);
      setCustomerSuggestions([]);
      setShowSuggestions(false);
    }
  }, [customerInfo, setCustomerInfo]);

  // اختيار عميل من القائمة
  const selectCustomer = useCallback((customer) => {
    try {
      const allSales = JSON.parse(localStorage.getItem('sales') || '[]');
      const liveDebt = calculateCustomerTotalAccurateDebt(customer, allSales);
      setCustomerInfo({
        id: customer.id,
        name: customer.name || '',
        phone: customer.phone || '',
        type: customer.type || 'عميل عادي',
        debt: liveDebt > 0 ? liveDebt : Number(customer.debt || 0)
      });
    } catch (_) {
      setCustomerInfo({
        id: customer.id,
        name: customer.name || '',
        phone: customer.phone || '',
        type: customer.type || 'عميل عادي',
        debt: customer.debt || 0
      });
    }
    setCustomerSuggestions([]);
    setShowSuggestions(false);
  }, [setCustomerInfo]);

  return (
    <div className="w-full bg-white border border-slate-200 rounded-2xl shadow-lg pb-4">

      {/* ── Header & Mode Switcher ── */}
      <div className={`px-4 py-3 border-b transition-colors flex flex-col gap-2 ${
        isReturnMode 
          ? 'bg-gradient-to-l from-orange-100/90 via-amber-50 to-white border-orange-200' 
          : 'bg-gradient-to-l from-blue-50 to-white border-slate-100'
      }`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1 bg-slate-100/90 p-1 rounded-xl border border-slate-200">
            <button
              onClick={() => setIsReturnMode(false)}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                !isReturnMode 
                  ? 'bg-blue-600 text-white shadow-sm' 
                  : 'text-slate-600 hover:text-slate-800'
              }`}
            >
              🛒 بيع جديد
            </button>
            <button
              onClick={() => setIsReturnMode(true)}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                isReturnMode 
                  ? 'bg-orange-600 text-white shadow-sm' 
                  : 'text-slate-600 hover:text-orange-600'
              }`}
            >
              🔄 فاتورة مرتجع
            </button>
          </div>

          <div className="flex items-center gap-2">
            {cart.length > 0 && (
              <span className={`text-white text-xs font-bold rounded-full w-5 h-5 flex items-center justify-center ${
                isReturnMode ? 'bg-orange-500' : 'bg-blue-500'
              }`}>
                {cart.length}
              </span>
            )}
            {cart.length > 0 && (
              <button
                onClick={clearCart}
                className="text-red-400 hover:text-red-500 hover:bg-red-50 transition-all p-1.5 rounded-lg cursor-pointer"
                title="مسح السلة"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {isReturnMode && (
          <div className="bg-orange-50 border border-orange-200 rounded-lg px-2.5 py-1 text-[11px] font-bold text-orange-800 flex items-center gap-1.5">
            <span>🔄</span>
            <span>وضع فاتورة المرتجع: تعود الأصناف للمخزن ويُسترد المبلغ للعميل.</span>
          </div>
        )}
      </div>

      {/* ── Items List ── */}
      <div 
        id="cart-items-container" 
        className="px-3 py-2 space-y-2 overflow-y-auto max-h-[38vh] xl:max-h-[46vh] custom-scrollbar text-right"
      >
        {cart.length === 0 ? (
          <div className="text-center py-12">
            <ShoppingCart className="h-14 w-14 text-slate-200 mx-auto mb-3" />
            <p className="text-slate-400 font-medium">السلة فارغة</p>
            <p className="text-slate-300 text-xs mt-1">أضف منتجات للبدء</p>
          </div>
        ) : (
          cart.map((item, index) => {
            const qtyValue = editingQty[item.id] !== undefined ? editingQty[item.id] : item.quantity;
            const priceValue = editingPrice[item.id] !== undefined ? editingPrice[item.id] : item.price;
            const discValue = editingDiscount[item.id] !== undefined ? editingDiscount[item.id] : (item.itemDiscount || '');
            const activeDisc = Number(item.itemDiscount) || 0;
            const lineRaw = safeMath.multiply(item.price, item.quantity);
            const discAmt = safeMath.multiply(lineRaw, activeDisc / 100);
            const lineNet = safeMath.subtract(lineRaw, discAmt);

            return (
              <div
                key={item.id}
                className={`rounded-xl border p-2 transition-all duration-200 ${
                  activeDisc > 0
                    ? 'border-orange-200 bg-orange-50/60 shadow-sm'
                    : 'border-slate-200 bg-slate-50 hover:bg-blue-50/30'
                }`}
              >
                {/* Row 1: Name + Remove */}
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <h4 className="font-bold text-slate-800 text-xs leading-snug line-clamp-2">
                    {item.name}
                  </h4>
                  <button
                    onClick={() => removeFromCart(item.id)}
                    className="text-slate-400 hover:text-red-500 hover:bg-red-50 p-0.5 rounded-lg transition-all flex-shrink-0"
                    title="حذف المنتج"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Three Fields Grid (Price, Discount %, Quantity) */}
                <div className="grid grid-cols-[2.2fr_1.3fr_1.7fr] gap-1.5 items-end">
                  
                  {/* Price Input (السعر) */}
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[9px] font-black text-slate-500 text-right pr-1">السعر</span>
                    <input
                      type="number"
                      value={priceValue}
                      data-field-type="price"
                      data-item-index={index}
                      onKeyDown={(e) => handleKeyDown(e, 'price', index)}
                      onFocus={(e) => e.target.select()}
                      onClick={(e) => e.target.select()}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditingPrice(prev => ({ ...prev, [item.id]: val }));
                        const parsed = parseSafeFloat(val, NaN);
                        if (!isNaN(parsed) && parsed >= 0) {
                          updatePrice(item.id, parsed);
                        }
                      }}
                      onBlur={() => {
                        const parsed = parseSafeFloat(priceValue, NaN);
                        if (isNaN(parsed) || parsed < 0) {
                          updatePrice(item.id, item.price);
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

                  {/* Discount Input (الخصم %) */}
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[9px] font-black text-slate-500 text-right pr-1">الخصم %</span>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        min="-100"
                        max="100"
                        step="0.5"
                        value={discValue}
                        data-field-type="discount"
                        data-item-index={index}
                        onKeyDown={(e) => handleKeyDown(e, 'discount', index)}
                        onFocus={(e) => e.target.select()}
                        onClick={(e) => e.target.select()}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditingDiscount(prev => ({ ...prev, [item.id]: val }));
                          const n = parseSafeFloat(val, NaN);
                          if (!isNaN(n)) {
                            if (n > 100) {
                              notifyError('خصم خاطئ', 'الحد الأقصى للخصم 100%');
                            } else if (n < -100) {
                              notifyError('زيادة خاطئة', 'الحد الأقصى للزيادة 100%');
                            } else {
                              updateItemDiscount(item.id, n);
                            }
                          } else if (val === '' || val === '0') {
                            updateItemDiscount(item.id, 0);
                          }
                        }}
                        onBlur={() => {
                          const n = parseSafeFloat(discValue, NaN);
                          if (isNaN(n) || n < -100) updateItemDiscount(item.id, 0);
                          else if (n > 100) updateItemDiscount(item.id, 100);
                          setEditingDiscount(prev => {
                            const copy = { ...prev };
                            delete copy[item.id];
                            return copy;
                          });
                        }}
                        placeholder="0"
                        className={`w-full text-center font-bold py-1 pl-4 pr-1 rounded-md text-xs border focus:outline-none focus:ring-2 transition-all [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
                          activeDisc > 0
                            ? 'bg-orange-50 border-orange-300 text-orange-700 focus:ring-orange-300'
                            : activeDisc < 0
                              ? 'bg-emerald-50 border-emerald-300 text-emerald-700 focus:ring-emerald-300'
                              : 'bg-white border-slate-300 text-slate-700 focus:ring-blue-500'
                        }`}
                      />
                      <Percent className={`absolute left-1 h-2.5 w-2.5 pointer-events-none ${activeDisc > 0 ? 'text-orange-400' : activeDisc < 0 ? 'text-emerald-500' : 'text-slate-300'}`} />
                    </div>
                  </div>

                  {/* Quantity Input (العدد) */}
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[9px] font-black text-slate-500 text-center">العدد</span>
                    <div className="flex items-center gap-0.5 bg-white border border-slate-300 rounded-md p-0.5">
                      <button
                        onClick={() => updateQuantity(item.id, item.quantity - 1)}
                        className="bg-slate-100 hover:bg-red-50 text-slate-600 hover:text-red-500 w-4 h-4 rounded flex items-center justify-center transition-colors flex-shrink-0"
                      >
                        <Minus className="h-2 w-2" />
                      </button>
                      <input
                        type="number"
                        value={qtyValue}
                        data-field-type="qty"
                        data-item-index={index}
                        onKeyDown={(e) => handleKeyDown(e, 'qty', index)}
                        onFocus={(e) => e.target.select()}
                        onClick={(e) => e.target.select()}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditingQty(prev => ({ ...prev, [item.id]: val }));
                          const parsed = parseSafeFloat(val, NaN);
                          if (!isNaN(parsed) && parsed > 0) {
                            updateQuantity(item.id, parsed);
                          }
                        }}
                        onBlur={() => {
                          const parsed = parseSafeFloat(qtyValue, NaN);
                          if (isNaN(parsed) || parsed <= 0) {
                            updateQuantity(item.id, 1);
                          }
                          setEditingQty(prev => {
                            const copy = { ...prev };
                            delete copy[item.id];
                            return copy;
                          });
                        }}
                        className="w-full text-center font-bold text-slate-800 text-xs focus:outline-none bg-transparent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <button
                        onClick={() => updateQuantity(item.id, item.quantity + 1)}
                        className="bg-slate-100 hover:bg-green-50 text-slate-600 hover:text-green-500 w-4 h-4 rounded flex items-center justify-center transition-colors flex-shrink-0"
                      >
                        <Plus className="h-2 w-2" />
                      </button>
                    </div>
                  </div>

                </div>

                {/* Calculation Summary Footer */}
                {(activeDisc !== 0 || item.quantity > 1) && (
                  <div className="flex justify-between items-center mt-1.5 pt-1 border-t border-slate-200/60 text-[11px]">
                    <div className="text-slate-400">
                      {activeDisc > 0 && (
                        <span className="text-orange-600 font-bold bg-orange-100/80 px-1.5 py-0.5 rounded text-[10px]">
                          خصم: -{discAmt.toLocaleString()} ج
                        </span>
                      )}
                      {activeDisc < 0 && (
                        <span className="text-emerald-700 font-bold bg-emerald-100/80 px-1.5 py-0.5 rounded text-[10px]">
                          زيادة: +{Math.abs(discAmt).toLocaleString()} ج
                        </span>
                      )}
                    </div>
                    <div className="font-extrabold text-slate-900 text-xs">
                      {lineNet.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* ── Summary ── */}
      {cart.length > 0 && (
        <div className="border-t border-slate-100 px-5 py-4 space-y-2.5 bg-slate-50/80">

          {/* خصومات الأصناف */}
          {(() => {
            const totalItemDisc = cart.reduce((sum, item) => {
              const line = safeMath.multiply(item.price, item.quantity);
              return safeMath.add(sum, safeMath.multiply(line, (Number(item.itemDiscount) || 0) / 100));
            }, 0);
            return totalItemDisc !== 0 ? (
              <div className="flex justify-between items-center text-sm">
                <span className={`flex items-center gap-1.5 font-medium ${totalItemDisc > 0 ? 'text-orange-600' : 'text-emerald-700'}`}>
                  <Tag className="h-3.5 w-3.5" />
                  {totalItemDisc > 0 ? 'خصومات الأصناف:' : 'زيادة على الأصناف:'}
                </span>
                <span className={`font-bold ${totalItemDisc > 0 ? 'text-orange-600' : 'text-emerald-700'}`}>
                  {totalItemDisc > 0 ? '-' : '+'}{Math.abs(totalItemDisc).toLocaleString('en-US', { maximumFractionDigits: 2 })} جنيه
                </span>
              </div>
            ) : null;
          })()}

          {/* المجموع الفرعي */}
          <div className="flex justify-between items-center text-sm">
            <span className="text-slate-500">المجموع الفرعي:</span>
            <span className="text-slate-700 font-semibold">
              {getSubtotal.toLocaleString('en-US', { maximumFractionDigits: 2 })} جنيه
            </span>
          </div>

          {/* الخصم الكلي */}
          <div className="flex justify-between items-center text-sm">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">الخصم:</span>
              {getDiscountAmount > 0 && (
                <button onClick={removeDiscount} className="text-red-300 hover:text-red-500 transition-colors" title="إزالة الخصم">
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-red-500 font-semibold">
                -{getDiscountAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} جنيه
              </span>
              <button
                onClick={() => onOpenDiscountModal && onOpenDiscountModal()}
                className="text-[10px] bg-blue-100 hover:bg-blue-200 text-blue-700 px-2 py-0.5 rounded-md font-semibold transition-all"
              >
                تعديل
              </button>
            </div>
          </div>

          {/* الضريبة */}
          {taxes.enabled && (
            <div className="flex justify-between items-center text-sm">
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">{taxes.name}:</span>
                <button onClick={removeTax} className="text-red-300 hover:text-red-500 transition-colors" title="إزالة الضريبة">
                  <X className="h-3 w-3" />
                </button>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-purple-600 font-semibold">
                  +{getTaxAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })} جنيه
                </span>
                <button
                  onClick={() => onOpenTaxModal && onOpenTaxModal()}
                  className="text-[10px] bg-purple-100 hover:bg-purple-200 text-purple-700 px-2 py-0.5 rounded-md font-semibold transition-all"
                >
                  تعديل
                </button>
              </div>
            </div>
          )}

          {/* العربون */}
          {downPayment.enabled && (
            <div className="flex justify-between items-center text-sm">
              <span className="text-slate-500">العربون:</span>
              <span className="text-blue-600 font-semibold">
                {Number(downPayment.amount || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })} جنيه
              </span>
            </div>
          )}

          {/* الإجمالي */}
          <div className="flex justify-between items-center pt-3 border-t border-slate-200 mt-1">
            <span className="text-slate-800 font-extrabold text-base">
              {downPayment.enabled ? 'المتبقي:' : 'الإجمالي:'}
            </span>
            <span className="text-blue-700 font-extrabold text-xl tracking-tight">
              {getRemainingAmount.toLocaleString('en-US', { maximumFractionDigits: 2 })}
              <span className="text-sm text-slate-500 font-normal mr-1">جنيه</span>
            </span>
          </div>

          {/* أزرار الخصم والضريبة */}
          <div className="flex gap-2 pt-1">
            <button
              onClick={() => onOpenDiscountModal && onOpenDiscountModal()}
              className="flex-1 flex items-center justify-center gap-1.5 bg-gradient-to-l from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white text-sm py-2 rounded-xl font-bold shadow-sm transition-all hover:shadow-md active:scale-95"
            >
              <Tag className="h-3.5 w-3.5" />
              خصم كلي
            </button>
            <button
              onClick={() => onOpenTaxModal && onOpenTaxModal()}
              className="flex-1 flex items-center justify-center gap-1.5 bg-gradient-to-l from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600 text-white text-sm py-2 rounded-xl font-bold shadow-sm transition-all hover:shadow-md active:scale-95"
            >
              <Percent className="h-3.5 w-3.5" />
              {taxes.enabled ? 'تعديل الضريبة' : 'ضريبة'}
            </button>
          </div>
        </div>
      )}

      {/* ── Customer Info ── */}
      {cart.length > 0 && (
        <div className="px-4 pb-4 relative">
          <div className="bg-white border border-slate-200 rounded-xl p-3 shadow-sm">
            <h4 className="text-xs font-bold text-slate-500 mb-2 flex items-center gap-1.5 uppercase tracking-wide">
              <span>👤</span> بيانات العميل
            </h4>
            <div className="grid grid-cols-2 gap-2 relative">
              <input
                id="customer-name-input"
                type="text"
                autoComplete="off"
                spellCheck="false"
                autoCorrect="off"
                value={customerInfo?.name || ''}
                onChange={(e) => handleCustomerSearch(e.target.value, 'name')}
                onFocus={() => { if (customerSuggestions.length > 0) setShowSuggestions(true); }}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 250)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    document.getElementById('customer-phone-input')?.focus();
                  } else if (e.key === 'Escape') {
                    setShowSuggestions(false);
                  }
                }}
                placeholder="اسم العميل"
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:bg-white text-xs transition-all"
              />
              <input
                id="customer-phone-input"
                type="tel"
                inputMode="tel"
                autoComplete="off"
                spellCheck="false"
                autoCorrect="off"
                value={customerInfo?.phone || ''}
                onChange={(e) => handleCustomerSearch(e.target.value, 'phone')}
                onFocus={() => { if (customerSuggestions.length > 0) setShowSuggestions(true); }}
                onBlur={() => setTimeout(() => setShowSuggestions(false), 250)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setShowSuggestions(false);
                  } else if (e.key === 'Enter' && showSuggestions && customerSuggestions.length > 0) {
                    e.preventDefault();
                    selectCustomer(customerSuggestions[0]);
                  }
                }}
                placeholder="رقم الهاتف"
                className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:bg-white text-xs transition-all"
              />
            </div>

            {/* اقتراحات العملاء */}
            {showSuggestions && customerSuggestions.length > 0 && (
              <div className="absolute z-50 left-4 right-4 mt-1 bg-white border border-blue-200 shadow-2xl rounded-xl max-h-44 overflow-y-auto">
                {customerSuggestions.map((cust, idx) => (
                  <div
                    key={idx}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectCustomer(cust);
                    }}
                    className="p-2.5 border-b border-slate-50 hover:bg-blue-50 cursor-pointer flex flex-col transition-colors last:border-0"
                  >
                    <div className="flex justify-between items-center">
                      <span className="font-semibold text-sm text-slate-800">{cust.name}</span>
                      <span className="text-xs text-slate-600 font-mono font-bold bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                        📞 {cust.phone || 'بدون هاتف'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center mt-1">
                      <span className="text-[10px] bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded-md">{cust.type || 'عميل عادي'}</span>
                      {Number(cust.debt) > 0 && (
                        <span className="text-[10px] bg-red-100 text-red-600 px-1.5 py-0.5 rounded-md font-bold">
                          مديونية سابقة: {Number(cust.debt).toLocaleString('en-US')} ج
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(customerInfo?.name || customerInfo?.phone) && (
              <div className="mt-2 flex items-center justify-between gap-2 text-xs bg-blue-50 border border-blue-100 text-blue-800 p-2 rounded-lg flex-wrap">
                <span className="font-semibold">👤 {customerInfo.name || 'عميل محدد'}</span>
                {customerInfo.phone && <span className="text-slate-500 font-mono text-[11px]">{customerInfo.phone}</span>}
                <span className="bg-blue-200 text-blue-800 px-1.5 py-0.5 rounded text-[10px]">
                  {customerInfo.type || 'عميل عادي'}
                </span>
                {Number(customerInfo.debt || 0) > 0 ? (
                  <span className="text-red-700 font-extrabold bg-red-50 border border-red-300 px-2 py-0.5 rounded-lg text-[11px] shadow-sm flex items-center gap-1">
                    <span>⏳ مديونية سابقة:</span>
                    <span>{Number(customerInfo.debt).toLocaleString('en-US')}</span>
                  </span>
                ) : (
                  <span className="text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded text-[10px]">
                    الحساب خالص (0 ج)
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setCustomerInfo({ name: '', phone: '' });
                    setCustomerSuggestions([]);
                    setShowSuggestions(false);
                  }}
                  className="text-slate-400 hover:text-red-600 p-0.5 rounded transition-colors mr-auto"
                  title="مسح وإلغاء تحديد العميل"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            {!customerInfo?.name && !customerInfo?.phone && (
              <p className="text-slate-400 text-[10px] mt-1.5 flex items-center gap-1">
                <span>ℹ️</span> اختياري: اكتب اسم أو هاتف العميل لتسجيل الفاتورة باسمه ومتابعة حسابه
              </p>
            )}
          </div>
        </div>
      )}

      {/* نافذة تأكيد مسح السلة عبر Portal خارج السلة حتى تظهر فوق كل الشاشة */}
      {showClearConfirm && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-4"
          style={{ direction: 'rtl' }}
          onClick={() => setShowClearConfirm(false)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 w-full max-w-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col items-center text-center">
              <div className="w-12 h-12 rounded-full bg-red-50 border border-red-100 flex items-center justify-center mb-3">
                <Trash2 className="h-6 w-6 text-red-500" />
              </div>
              <h3 className="text-lg font-extrabold text-slate-800 mb-1.5">مسح السلة بالكامل</h3>
              <p className="text-sm text-slate-500 mb-6">
                هل تريد حذف جميع المنتجات ({cart.length}) من السلة الحالية؟
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setShowClearConfirm(false)}
                className="w-full py-2.5 px-4 rounded-xl text-sm font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                autoFocus
                onClick={confirmClearCart}
                className="w-full py-2.5 px-4 rounded-xl text-sm font-bold text-white bg-red-600 hover:bg-red-700 shadow-sm transition-colors cursor-pointer"
              >
                نعم، امسح السلة
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default CartManager;
