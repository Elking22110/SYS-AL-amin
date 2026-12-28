import React, { useState, useCallback, useMemo, useEffect } from 'react';
import { CreditCard, AlertCircle, CheckCircle } from 'lucide-react';
import { useNotifications } from '../NotificationSystem';
import soundManager from '../../utils/soundManager.js';
import safeMath from '../../utils/safeMath.js';
import { calculateCustomerTotalAccurateDebt } from '../../utils/customerUtils.js';

const PaymentManager = ({
  paymentMethod: parentPaymentMethod,
  setPaymentMethod: setParentPaymentMethod,
  downPayment,
  setDownPayment,
  getTotal,
  getRemainingAmount,
  onConfirmSale,
  isReturnMode = false,
  customerInfo = null
}) => {
  const { notifyError } = useNotifications();
  const [localPaymentMethod, setLocalPaymentMethod] = useState('cash');
  const paymentMethod = parentPaymentMethod !== undefined ? parentPaymentMethod : localPaymentMethod;
  const setPaymentMethod = setParentPaymentMethod || setLocalPaymentMethod;
  const [cashReceived, setCashReceived] = useState('');

  // عند الدخول لوضع المرتجع: إلغاء طرق الدفع غير المدعومة (محفظة/انستا باي) وتعطيل العربون
  useEffect(() => {
    if (isReturnMode) {
      if (paymentMethod !== 'cash' && paymentMethod !== 'deferred') {
        setPaymentMethod('cash');
      }
      if (downPayment?.enabled) {
        setDownPayment(prev => ({ ...prev, enabled: false }));
      }
      setCashReceived('');
    }
  }, [isReturnMode]);

  // إعادة تصفير المبلغ المستلم بعد إتمام الفاتورة (حين يصبح الإجمالي 0)
  useEffect(() => {
    if (!getTotal || getTotal <= 0) {
      setCashReceived('');
    }
  }, [getTotal]);

  // فحص بيانات ومديونية العميل بدقة حية
  const isRegisteredCustomer = Boolean(
    customerInfo?.name &&
    customerInfo.name.trim() !== '' &&
    customerInfo.name !== 'عميل نقدي' &&
    customerInfo.name !== 'غير محدد' &&
    (customerInfo.id || customerInfo.phone)
  );

  const customerDebt = useMemo(() => {
    if (!isRegisteredCustomer) return 0;
    try {
      const allSales = JSON.parse(localStorage.getItem('sales') || '[]');
      const accurate = calculateCustomerTotalAccurateDebt(customerInfo, allSales);
      if (accurate > 0) return accurate;
    } catch (_) {}
    return Number(customerInfo?.debt || 0);
  }, [customerInfo, isRegisteredCustomer]);

  // التحقق من صحة العربون
  const isDownPaymentValid = useMemo(() => {
    if (!downPayment.enabled) return true;

    const amount = parseFloat(downPayment.amount) || 0;
    const total = getTotal || 0;

    return amount > 0 && amount < total;
  }, [downPayment, getTotal]);

  // تحديث مبلغ العربون (الاحتفاظ بالنص الخام للسماح بكتابة الأرقام العشرية مثل 10.5 و 0.5)
  const updateDownPaymentAmount = useCallback((value) => {
    soundManager.play('downPayment');
    setDownPayment({
      ...downPayment,
      amount: value
    });
  }, [downPayment, setDownPayment]);

  // تطبيق نسبة سريعة للعربون
  const applyQuickPercentage = useCallback((percentage) => {
    const total = getTotal || 0;
    const amount = String(Number(safeMath.calculatePercentage(total, percentage).toFixed(2)));
    setDownPayment({ ...downPayment, amount });
  }, [getTotal, downPayment, setDownPayment]);

  // معالجة اختيار طريقة الدفع أو التسوية مع التنبيه الفوري
  const handleSelectPaymentMethod = (method) => {
    if (isReturnMode && method === 'deferred') {
      if (!isRegisteredCustomer) {
        notifyError('تنبيه العميل', 'يجب اختيار عميل مسجل من القائمة للخصم من حسابه، أو اختر الرد النقدي (كاش).');
      } else if (customerDebt <= 0) {
        notifyError('لا توجد مديونية', `العميل "${customerInfo.name}" ليس عليه مديونية سابقة (المديونية: 0 ج.م). يجب اختيار "رد نقدي (كاش)".`);
      }
    }
    setPaymentMethod(method);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-md p-4 text-right">
      <h2 className="text-base font-extrabold text-slate-800 mb-4 flex items-center gap-2">
        <CreditCard className={`h-5 w-5 ${isReturnMode ? 'text-orange-500' : 'text-blue-500'}`} />
        {isReturnMode ? 'إدارة تسوية المرتجع' : 'إدارة الدفع'}
      </h2>

      {/* طريقة الدفع أو التسوية */}
      <div className="mb-4">
        <label className="block text-slate-700 text-xs font-bold mb-2">
          {isReturnMode ? 'طريقة رد المبلغ:' : 'طريقة الدفع:'}
        </label>
        <div className="grid grid-cols-2 gap-2">
          {(isReturnMode ? [
            { value: 'cash', label: 'رد نقدي (كاش)', icon: '💵' },
            { 
              value: 'deferred', 
              label: isRegisteredCustomer && customerDebt > 0 
                ? `خصم من الحساب (${customerDebt.toLocaleString('en-US')} ج.م)` 
                : 'خصم من حساب العميل', 
              icon: '⏳' 
            }
          ] : [
            { value: 'cash', label: 'نقدي', icon: '💵' },
            { value: 'deferred', label: 'آجل', icon: '⏳' },
            { value: 'wallet', label: 'محفظة إلكترونية', icon: '📱' },
            { value: 'instapay', label: 'انستا باي', icon: '💳' },
          ]).map((method) => (
            <button
              key={method.value}
              onClick={() => handleSelectPaymentMethod(method.value)}
              className={`p-2 rounded-xl border-2 transition-all duration-200 flex items-center justify-center gap-1.5 cursor-pointer ${paymentMethod === method.value
                ? (isReturnMode ? 'border-orange-500 bg-orange-500/20 text-orange-700 font-bold' : 'border-blue-500 bg-blue-500 bg-opacity-20 text-blue-600 font-bold')
                : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-300 hover:bg-blue-50'
                }`}
            >
              <span className="text-base">{method.icon}</span>
              <span className="text-xs font-bold">{method.label}</span>
            </button>
          ))}
        </div>

        {/* تنبيهات وتوضيحات حالة العميل والمديونية في وضع المرتجع */}
        {isReturnMode && paymentMethod === 'deferred' && (
          <div className="mt-3">
            {!isRegisteredCustomer ? (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <span>⚠️</span>
                  <span>العميل غير محدد:</span>
                </div>
                <p className="text-[11px] text-amber-700 leading-relaxed">
                  الخصم من الحساب يتطلب اختيار عميل مسجل لديه حساب مديونية سابق. إذا كان العميل نقدي، يرجى اختيار <strong>"رد نقدي (كاش)"</strong>.
                </p>
              </div>
            ) : customerDebt <= 0 ? (
              <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <span>⚠️</span>
                  <span>العميل ليس عليه مديونية:</span>
                </div>
                <p className="text-[11px] text-amber-700 leading-relaxed">
                  مديونية العميل <strong>"{customerInfo.name}"</strong> الحالية هي (0 ج.م). الحساب خالص ولا توجد مديونية للخصم منها. يرجى اختيار <strong>"رد نقدي (كاش)"</strong>.
                </p>
              </div>
            ) : customerDebt >= (getTotal || 0) ? (
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 space-y-1">
                <div className="font-bold flex items-center gap-1.5">
                  <span>✓</span>
                  <span>سيتم خصم كامل المرتجع من مديونية العميل:</span>
                </div>
                <div className="text-[11px] text-emerald-700 flex justify-between font-semibold pt-0.5">
                  <span>المديونية السابقة: {customerDebt.toLocaleString('en-US')} ج.م</span>
                  <span>المديونية الجديدة: {Math.max(0, safeMath.subtract(customerDebt, getTotal || 0)).toLocaleString('en-US')} ج.م</span>
                </div>
              </div>
            ) : (
              <div className="p-2.5 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-blue-800">
                  <span>ℹ️</span>
                  <span>تسوية مركبة (تصفية المديونية + رد الفارق نقداً):</span>
                </div>
                <div className="text-[11px] text-blue-800 space-y-0.5 pt-0.5">
                  <div className="flex justify-between">
                    <span>خصم من المديونية:</span>
                    <strong>{customerDebt.toLocaleString('en-US')} ج.م (تصبح 0)</strong>
                  </div>
                  <div className="flex justify-between text-orange-700 font-bold">
                    <span>رد نقدي من الدرج للعميل:</span>
                    <strong>{safeMath.subtract(getTotal || 0, customerDebt).toLocaleString('en-US')} ج.م</strong>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* حساب الباقي للدفع النقدي (في البيع فقط وليس المرتجع) */}
      {!isReturnMode && paymentMethod === 'cash' && (
        <div className="mb-4 bg-blue-50/50 border border-blue-200 rounded-xl p-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label className="text-slate-700 text-xs font-bold shrink-0">المبلغ المستلم:</label>
            <div className="flex items-center gap-1.5 w-full justify-end">
              <button
                type="button"
                onClick={() => {
                  const amountToPay = downPayment.enabled ? (parseFloat(downPayment.amount) || 0) : (getTotal || 0);
                  setCashReceived(amountToPay.toString());
                }}
                className="bg-white hover:bg-slate-100 text-blue-600 text-[10px] py-1 px-1.5 rounded border border-blue-200 font-bold cursor-pointer shrink-0"
              >
                المبلغ بالضبط
              </button>
              <input
                type="number"
                value={cashReceived}
                onChange={(e) => setCashReceived(e.target.value)}
                placeholder="0.00"
                className="w-28 text-center bg-white border border-slate-300 text-slate-800 font-bold py-1 px-2 rounded-lg text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                min="0"
                step="any"
              />
            </div>
          </div>
          {cashReceived !== '' && (
            <div className="flex justify-between items-center text-xs font-bold pt-2 border-t border-blue-200/50">
              {(() => {
                const amountToPay = downPayment.enabled ? (parseFloat(downPayment.amount) || 0) : (getTotal || 0);
                const change = safeMath.subtract(parseFloat(cashReceived) || 0, amountToPay);
                if (change >= 0) {
                  return (
                    <>
                      <span className="text-green-600">💸 الباقي للعميل:</span>
                      <span className="text-green-600 text-sm font-extrabold">{change.toLocaleString('en-US')} ج.م</span>
                    </>
                  );
                } else {
                  return (
                    <>
                      <span className="text-red-500">⚠️ المتبقي على العميل:</span>
                      <span className="text-red-500 text-sm font-extrabold">{Math.abs(change).toLocaleString('en-US')} ج.م</span>
                    </>
                  );
                }
              })()}
            </div>
          )}
        </div>
      )}

      {/* العربون (في البيع العادي فقط) */}
      {!isReturnMode && (
      <div className="mb-4">
        <div className="flex items-center justify-between mb-2">
          <label className="text-slate-700 text-xs font-bold">العربون:</label>
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              soundManager.play('downPayment');
              const newEnabled = !downPayment.enabled;

              if (newEnabled && (!downPayment.amount || parseFloat(downPayment.amount) <= 0)) {
                notifyError('تحذير', 'يرجى إدخال مبلغ العربون بعد التفعيل');
              }

              setDownPayment({
                ...downPayment,
                enabled: newEnabled
              });
            }}
            className={`px-3 py-1 text-xs rounded-lg font-bold transition-all duration-200 cursor-pointer ${downPayment.enabled
              ? 'bg-green-500 hover:bg-green-600 text-white'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-300'
              }`}
          >
            {downPayment.enabled ? 'مفعل' : 'تفعيل العربون'}
          </button>
        </div>

        {downPayment.enabled && (
          <div className="space-y-3 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
            {/* مبلغ العربون */}
            <div>
              <label className="block text-[10px] font-bold text-slate-500 mb-1">
                مبلغ العربون (جنيه)
                {(!downPayment.amount || parseFloat(downPayment.amount) <= 0) && (
                  <span className="text-red-500 text-[10px] block">⚠️ يرجى إدخال مبلغ العربون</span>
                )}
              </label>
              <input
                type="number"
                value={downPayment.amount}
                onChange={(e) => updateDownPaymentAmount(e.target.value)}
                className={`input-modern w-full px-2.5 py-1 text-xs text-right border border-slate-300 rounded-lg ${(!downPayment.amount || parseFloat(downPayment.amount) <= 0)
                  ? 'border-red-500 bg-red-50'
                  : ''
                  }`}
                placeholder="0"
                min="0"
                step="0.01"
              />

              {/* أزرار النسب السريعة */}
              <div className="flex gap-1.5 mt-1.5">
                {[25, 50, 75].map(pct => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => applyQuickPercentage(pct)}
                    className="text-[10px] bg-white hover:bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-300 font-bold cursor-pointer"
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
      )}

      {/* ملخص الدفع */}
      {/* ملخص الحساب */}
      <div className={`border rounded-xl p-3 mb-4 text-xs space-y-2 ${isReturnMode ? 'bg-orange-50/50 border-orange-200' : 'bg-slate-50 border-slate-200'}`}>
        <h3 className={`font-bold border-b pb-1 mb-1 ${isReturnMode ? 'text-orange-800 border-orange-200' : 'text-slate-700 border-slate-200'}`}>
          {isReturnMode ? 'ملخص تسوية المرتجع:' : 'ملخص الحساب:'}
        </h3>

        <div className="space-y-1.5">
          <div className="flex justify-between">
            <span className={isReturnMode ? 'text-orange-700 font-bold' : 'text-slate-500'}>
              {isReturnMode ? 'إجمالي المبلغ المسترد للعميل:' : 'إجمالي الفاتورة:'}
            </span>
            <span className={`font-extrabold ${isReturnMode ? 'text-orange-700 text-sm' : 'text-slate-800'}`}>
              {(getTotal || 0).toLocaleString('en-US')} ج.م
            </span>
          </div>

          {!isReturnMode && downPayment.enabled && (
            <>
              <div className="flex justify-between">
                <span className="text-slate-500">العربون المدفوع:</span>
                <span className="text-green-600 font-bold">
                  {Number(downPayment.amount || 0).toLocaleString('en-US')} ج.م
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-red-500">المبلغ المتبقي:</span>
                <span className="text-red-600 font-bold">
                  {(getRemainingAmount || 0).toLocaleString('en-US')} ج.م
                </span>
              </div>
            </>
          )}

          {/* الحساب السابق وإجمالي الحساب المستحق على العميل طالما عليه مديونية */}
          {!isReturnMode && isRegisteredCustomer && customerDebt > 0 && (() => {
            const unpaidThisInvoice = downPayment.enabled 
              ? (getRemainingAmount || 0) 
              : (paymentMethod === 'deferred' ? (getTotal || 0) : 0);
            const totalRequiredDebt = safeMath.add(customerDebt, unpaidThisInvoice);

            return (
              <div className="mt-3 pt-2.5 border-t border-amber-200/80 space-y-1.5 bg-gradient-to-br from-amber-50 to-orange-50/60 p-2.5 rounded-xl border border-amber-300">
                <div className="flex justify-between items-center text-amber-950 font-bold text-xs">
                  <span className="flex items-center gap-1">
                    <span>⏳</span>
                    <span>الحساب السابق للعميل:</span>
                  </span>
                  <span className="text-red-600 font-black text-sm bg-white px-2 py-0.5 rounded border border-red-200 shadow-sm">
                    {customerDebt.toLocaleString('en-US')} ج.م
                  </span>
                </div>
                {paymentMethod === 'deferred' && (
                  <div className="flex justify-between items-center text-slate-600 text-[11px] font-semibold">
                    <span>+ المطلوب من هذه الفاتورة (آجل):</span>
                    <span className="font-bold text-slate-800">{(getTotal || 0).toLocaleString('en-US')} ج.م</span>
                  </div>
                )}
                {downPayment.enabled && (getRemainingAmount || 0) > 0 && (
                  <div className="flex justify-between items-center text-slate-600 text-[11px] font-semibold">
                    <span>+ متبقي بعد العربون:</span>
                    <span className="font-bold text-slate-800">{(getRemainingAmount || 0).toLocaleString('en-US')} ج.م</span>
                  </div>
                )}
                {paymentMethod !== 'deferred' && !downPayment.enabled && (
                  <div className="flex justify-between items-center text-emerald-700 text-[10px] font-bold">
                    <span>✓ الفاتورة الحالية مسددة بالكامل ({paymentMethod === 'cash' ? 'نقدي' : paymentMethod === 'wallet' ? 'محفظة' : 'انستا باي'})</span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-1.5 border-t border-amber-200/80 font-black text-xs text-slate-900">
                  <span className="flex items-center gap-1">
                    <span>💰</span>
                    <span>إجمالي الحساب المستحق:</span>
                  </span>
                  <span className="text-red-700 text-sm font-black bg-white px-2 py-0.5 rounded border border-red-300 shadow-sm">
                    {totalRequiredDebt.toLocaleString('en-US')} ج.م
                  </span>
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* زر إتمام البيع أو المرتجع */}
      <button
        onClick={() => onConfirmSale(paymentMethod)}
        disabled={!isReturnMode && !isDownPaymentValid}
        className={`w-full py-2.5 px-4 rounded-xl font-bold text-sm transition-all duration-300 cursor-pointer ${
          isReturnMode
            ? 'bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-600 hover:to-amber-700 text-white shadow-md hover:scale-[1.02]'
            : isDownPaymentValid
              ? 'bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600 text-white hover:scale-[1.02] shadow-md'
              : 'bg-slate-200 text-slate-400 cursor-not-allowed border border-slate-300'
        }`}
      >
        {isReturnMode ? (
          <div className="flex items-center justify-center gap-2">
            <span>🔄</span>
            <span>إتمام فاتورة المرتجع (استرداد {(getTotal || 0).toLocaleString('en-US')} ج.م)</span>
          </div>
        ) : isDownPaymentValid ? (
          <div className="flex items-center justify-center gap-2">
            <CheckCircle className="h-5 w-5" />
            إتمام البيع
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2">
            <AlertCircle className="h-5 w-5" />
            يرجى إكمال بيانات العربون
          </div>
        )}
      </button>
    </div>
  );
};

export default PaymentManager;
