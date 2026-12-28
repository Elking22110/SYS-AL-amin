import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  ClipboardList,
  FileText,
  Search,
  Edit,
  Trash2,
  Eye,
  Printer,
  Banknote,
  User,
  Phone,
  Mail,
  Calendar,
  DollarSign,
  ShoppingCart,
  Star,
  Filter,
  Download,
  Upload
} from 'lucide-react';
import soundManager from '../utils/soundManager.js';
import { formatDate, formatTimeOnly, getCurrentDate, getLocalDateString } from '../utils/dateUtils.js';
import { publish, subscribe, EVENTS } from '../utils/observerManager';
import databaseManager from '../utils/database';
import syncManager from '../utils/syncManager.js';
import safeMath from '../utils/safeMath.js';
import storageOptimizer from '../utils/storageOptimizer.js';
import { supabase, isKeysConfigured } from '../utils/supabaseClient';
import { cleanPhone, isSameCustomer, filterCustomerInvoices } from '../utils/customerUtils.js';
import { useNotifications } from '../components/NotificationSystem';
import { parseSafeFloat } from '../utils/keyboardUtils.js';

const Customers = () => {
  const navigate = useNavigate();
  const { notifySuccess, notifyError } = useNotifications();
  const [customers, setCustomers] = useState([]);
  
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('الكل');
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [newCustomer, setNewCustomer] = useState({
    name: '',
    phone: '',
    email: '',
    address: '',
    type: 'عميل عادي',
    debt: 0
  });

  const [selectedType, setSelectedType] = useState('الكل');
  const [settlingCustomer, setSettlingCustomer] = useState(null);
  const [settleAmount, setSettleAmount] = useState('');

  const statuses = ['الكل', 'نشط', 'VIP', 'جديد', 'غير نشط'];

  // تحميل العملاء وتدقيق المديونيات الحقيقية ذاتياً من الفواتير لمنع أي تفاوت
  const loadCustomers = () => {
    try {
      const savedCustomers = JSON.parse(localStorage.getItem('customers') || '[]');
      const activeSales = storageOptimizer.get('sales', JSON.parse(localStorage.getItem('sales') || '[]'));
      const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
      const activeShift = storageOptimizer.get('activeShift', JSON.parse(localStorage.getItem('activeShift') || '{}'));
      const activeShiftSales = Array.isArray(activeShift?.sales) ? activeShift.sales : [];
      const historicalSales = shifts.flatMap(shift => (Array.isArray(shift.sales) ? shift.sales : []));

      const uniqueInvoicesMap = new Map();
      // نضع الأحدث (activeSales) أخيراً مع استبدال النسخ الأقدم حتى لا تعيد نسخ الوردية القديمة المديونية المسددة للخلف
      [...historicalSales, ...activeShiftSales, ...activeSales].forEach(inv => {
        if (inv && inv.id && !inv.isDebtPayment) {
          const idKey = String(inv.id);
          uniqueInvoicesMap.set(idKey, inv);
        }
      });
      const allInvoices = Array.from(uniqueInvoicesMap.values());

      const cleanPhone = (p) => p ? p.toString().trim().replace(/[\s\-\(\)\+]/g, '') : '';
      const isRet = (inv) => Boolean(inv.isReturn || inv.type === 'return' || String(inv.id).startsWith('RET-') || String(inv.invoiceId).startsWith('RET-'));

      const getInvRemaining = (inv) => {
        if (!inv || isRet(inv)) return 0;
        if (inv.downPayment?.enabled) {
          return inv.downPayment.remaining !== undefined 
            ? Number(inv.downPayment.remaining) 
            : Math.max(0, safeMath.subtract(inv.total || 0, inv.downPayment.amount || 0));
        }
        if (inv.paymentStatus === 'complete' && inv.downPayment && inv.downPayment.enabled === false &&
            inv.downPayment.remaining !== undefined && Number(inv.downPayment.remaining) <= 0) {
          return 0; // فاتورة مسددة بالكامل
        }
        if (inv.paymentMethod === 'deferred' || inv.paymentStatus === 'partial') {
          const invoiceSettlementsSum = (inv.settlements || []).reduce((s, x) => s + (Number(x.amount) || 0), 0) + 
                                        (inv.settlement ? Number(inv.settlement.amount) || 0 : 0);
          let baseTotal = Number(inv.total || 0);
          if (inv.returnedTotal && !inv.settlements?.some(st => st.type === 'return_credit')) {
            baseTotal = Math.max(0, safeMath.subtract(baseTotal, Number(inv.returnedTotal || 0)));
          }
          return Math.max(0, safeMath.subtract(baseTotal, invoiceSettlementsSum));
        }
        if (inv.remaining !== undefined && Number(inv.remaining) > 0) {
          return Number(inv.remaining);
        }
        return 0;
      };

      let hasAnyChanges = false;
      const updatedCustomers = savedCustomers.map(customer => {
        let status = customer.status;
        const custInvoices = allInvoices.filter(inv => isSameCustomer(inv, customer));

        let newDebt = Number(customer.debt || 0);
        let newTotalSpent = Number(customer.totalSpent || 0);

        if (custInvoices.length > 0) {
          const purchaseInvs = custInvoices.filter(inv => !isRet(inv));
          const returnInvs = custInvoices.filter(inv => isRet(inv));
          const totalPurchases = purchaseInvs.reduce((sum, inv) => sum + (Number(inv.total) || 0), 0);
          const totalReturns = returnInvs.reduce((sum, inv) => sum + (Number(inv.total) || 0), 0);
          newTotalSpent = Math.max(0, safeMath.subtract(totalPurchases, totalReturns));

          // فحص وتطبيق مبالغ المرتجعات التي تم تسويتها كـ (خصم من الحساب / تخفيض مديونية)
          const isDebtReductionReturn = (ret) => {
            if (!ret) return false;
            if (ret.debtDeducted !== undefined && Number(ret.debtDeducted) > 0) return true;
            if (ret.refundMethod === 'debt_reduction' || ret.paymentMethod === 'debt_reduction') return true;
            const sm = String(ret.settlementMethod || '').toLowerCase();
            return sm.includes('حساب') || sm.includes('مديونية') || sm.includes('debt');
          };

          const getReturnCreditAmount = (ret) => {
            if (!isDebtReductionReturn(ret)) return 0;
            if (ret.debtDeducted !== undefined && Number(ret.debtDeducted) > 0) {
              return Number(ret.debtDeducted);
            }
            return Number(ret.total || ret.amount || 0);
          };

          let unappliedReturnCredit = 0;
          returnInvs.forEach(ret => {
            const creditAmount = getReturnCreditAmount(ret);
            if (creditAmount <= 0) return;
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

          const baseRemaining = purchaseInvs.reduce((sum, inv) => sum + getInvRemaining(inv), 0);
          newDebt = Math.max(0, safeMath.subtract(baseRemaining, unappliedReturnCredit));
        }

        if (newTotalSpent >= 5000) {
          status = 'VIP';
        } else if (newTotalSpent >= 2000) {
          status = 'نشط';
        } else if (customer.orders === 1) {
          status = 'جديد';
        }

        if (Math.abs(Number(customer.debt || 0) - newDebt) > 0.01 ||
            Math.abs(Number(customer.totalSpent || 0) - newTotalSpent) > 0.01 ||
            customer.status !== status) {
          hasAnyChanges = true;
          return { ...customer, debt: newDebt, totalSpent: newTotalSpent, status };
        }

        return { ...customer, status };
      });

      if (hasAnyChanges) {
        localStorage.setItem('customers', JSON.stringify(updatedCustomers));
        updatedCustomers.forEach(c => databaseManager.update('customers', c).catch(() => {}));
      }

      setCustomers(updatedCustomers);
      console.log('تم تحميل وتدقيق مديونيات العملاء:', updatedCustomers.length, 'عميل');
    } catch (error) {
      console.error('خطأ في تحميل العملاء:', error);
      setCustomers([]);
    }
  };

  useEffect(() => {
    loadCustomers();
    // مزامنة سريعة خلفية لجلب أحدث بيانات العملاء من السحاب فور فتح الصفحة
    syncManager.syncStore('customers').catch(() => {});

    // مراقبة تغييرات العملاء محلياً وإقليمياً وميدانياً عبر الأجهزة
    const handleStorageChange = (e) => {
      const target = e?.detail?.table || e?.detail?.type || e?.key;
      if (!target || target === 'customers' || target === 'sales' || target === 'shifts' || target === 'activeShift') {
        loadCustomers();
      }
    };

    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('realtimeDataUpdate', handleStorageChange);
    window.addEventListener('dataUpdated', handleStorageChange);
    window.addEventListener('databaseSyncTrigger', handleStorageChange);
    const unsubCustomers = typeof subscribe === 'function' ? subscribe(EVENTS.CUSTOMERS_CHANGED, loadCustomers) : null;
    const unsubInvoices = typeof subscribe === 'function' ? subscribe(EVENTS.INVOICES_CHANGED, loadCustomers) : null;

    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('realtimeDataUpdate', handleStorageChange);
      window.removeEventListener('dataUpdated', handleStorageChange);
      window.removeEventListener('databaseSyncTrigger', handleStorageChange);
      if (typeof unsubCustomers === 'function') unsubCustomers();
      if (typeof unsubInvoices === 'function') unsubInvoices();
    };
  }, []);

  const filteredCustomers = customers.filter(customer => {
    if (!customer) return false;
    const q = (searchTerm || '').toLowerCase();
    const matchesSearch = String(customer.name || '').toLowerCase().includes(q) ||
      String(customer.phone || '').includes(searchTerm || '') ||
      String(customer.email || '').toLowerCase().includes(q);
    const matchesStatus = selectedStatus === 'الكل' || customer.status === selectedStatus;
    const matchesType = selectedType === 'الكل' || (customer.type || 'عميل عادي') === selectedType;
    return matchesSearch && matchesStatus && matchesType;
  });

  const handleAddCustomer = async () => {
    const cleanName = String(newCustomer.name || '').trim();
    const cleanPhoneVal = String(newCustomer.phone || '').trim();
    if (!cleanName || !cleanPhoneVal) {
      soundManager.play('error');
      notifyError('بيانات ناقصة', 'يرجى إدخال اسم العميل ورقم الهاتف');
      return;
    }

    const normalizedNewPhone = cleanPhone(cleanPhoneVal);
    const duplicatePhone = normalizedNewPhone && customers.some(c => cleanPhone(c?.phone) === normalizedNewPhone);
    if (duplicatePhone) {
      soundManager.play('error');
      notifyError('رقم هاتف مكرر', 'يوجد عميل مسجل بنفس رقم الهاتف بالفعل');
      return;
    }

    soundManager.play('save');
    const nowIso = new Date().toISOString();
    const todayLocal = getLocalDateString();
    const customer = {
      id: String(Date.now()),
      ...newCustomer,
      name: cleanName,
      phone: cleanPhoneVal,
      totalSpent: 0,
      orders: 0,
      lastVisit: todayLocal,
      joinDate: todayLocal,
      status: 'جديد',
      sync_status: 'pending',
      _isNewLocally: true,
      created_at: nowIso,
      updated_at: nowIso
    };

      // 1. التحديث الفوري في IndexedDB لحماية البيانات من الضياع
      await databaseManager.update('customers', customer).catch(err => console.error('خطأ إدراج عميل في IDB:', err));
      const updatedCustomers = [...customers, customer];
      setCustomers(updatedCustomers);
      localStorage.setItem('customers', JSON.stringify(updatedCustomers));

      // 2. الإدراج الصريح والمباشر في سحابة Supabase
      if (isKeysConfigured && supabase) {
        try {
          const { error: custErr } = await supabase.from('customers').insert({
            id: customer.id,
            name: customer.name,
            phone: customer.phone,
            email: customer.email || null,
            address: customer.address || null,
            type: customer.type || 'عميل عادي',
            debt: customer.debt || 0,
            updated_at: nowIso
          });
          if (!custErr) {
            customer.sync_status = 'synced';
            delete customer._isNewLocally;
            await databaseManager.update('customers', customer);
          }
        } catch (err) {
          console.warn('⚠️ Direct cloud customer insert warning:', err);
        }
      }

      // 3. المزامنة الفورية للسحابة
      await syncManager.syncStore('customers').catch(err => console.warn('مزامنة إضافة عميل خلفياً:', err));

      publish(EVENTS.CUSTOMERS_CHANGED, {
        type: 'create',
        customer: customer,
        customers: updatedCustomers
      });

      setNewCustomer({
        name: '',
        phone: '',
        email: '',
        address: '',
        type: 'عميل عادي',
        debt: 0
      });
      setShowAddModal(false);
  };

  const handleEditCustomer = (customer) => {
    setEditingCustomer(customer);
    setNewCustomer({
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      address: customer.address,
      type: customer.type || 'عميل عادي',
      debt: customer.debt || 0
    });
    setShowAddModal(true);
  };

  const handleUpdateCustomer = async () => {
    if (!editingCustomer) return;
    const cleanName = String(newCustomer.name || '').trim();
    const cleanPhoneVal = String(newCustomer.phone || '').trim();
    if (!cleanName || !cleanPhoneVal) {
      soundManager.play('error');
      notifyError('بيانات ناقصة', 'يرجى إدخال اسم العميل ورقم الهاتف');
      return;
    }

    const normalizedNewPhone = cleanPhone(cleanPhoneVal);
    const duplicatePhone = normalizedNewPhone && customers.some(c =>
      String(c?.id) !== String(editingCustomer.id) && cleanPhone(c?.phone) === normalizedNewPhone
    );
    if (duplicatePhone) {
      soundManager.play('error');
      notifyError('رقم هاتف مكرر', 'رقم الهاتف مستخدم بالفعل لعميل آخر');
      return;
    }

    soundManager.play('save');
    const nowIso = new Date().toISOString();
      const updatedCustomer = {
        ...editingCustomer,
        ...newCustomer,
        name: cleanName,
        phone: cleanPhoneVal,
        id: String(editingCustomer.id),
        sync_status: 'pending',
        updated_at: nowIso
      };

      // 1. التحديث الفوري في IndexedDB
      await databaseManager.update('customers', updatedCustomer).catch(err => console.error('خطأ تعديل عميل في IDB:', err));
      const updatedCustomers = customers.map(c => String(c.id) === String(editingCustomer.id) ? updatedCustomer : c);
      setCustomers(updatedCustomers);
      localStorage.setItem('customers', JSON.stringify(updatedCustomers));

      // 2. التحديث المباشر في Supabase Cloud
      if (isKeysConfigured && supabase) {
        try {
          const { error: custErr } = await supabase.from('customers').upsert({
            id: updatedCustomer.id,
            name: updatedCustomer.name,
            phone: updatedCustomer.phone,
            email: updatedCustomer.email || null,
            address: updatedCustomer.address || null,
            type: updatedCustomer.type || 'عميل عادي',
            debt: updatedCustomer.debt || 0,
            updated_at: nowIso
          });
          if (!custErr) {
            updatedCustomer.sync_status = 'synced';
            await databaseManager.update('customers', updatedCustomer);
          }
        } catch (err) {
          console.warn('⚠️ Direct cloud customer update warning:', err);
        }
      }

      // 3. المزامنة الفورية للسحابة
      await syncManager.syncStore('customers').catch(err => console.warn('مزامنة تعديل عميل خلفياً:', err));

      publish(EVENTS.CUSTOMERS_CHANGED, {
        type: 'update',
        customer: updatedCustomer,
        customers: updatedCustomers
      });

      setEditingCustomer(null);
      setNewCustomer({
        name: '',
        phone: '',
        email: '',
        address: '',
        type: 'عميل عادي',
        debt: 0
      });
      setShowAddModal(false);
  };

  const handleSettleDebt = () => {
    if (settlingCustomer && settleAmount) {
      const amount = parseSafeFloat(settleAmount);
      if (amount <= 0) {
        notifyError('مبلغ غير صحيح', 'يرجى إدخال مبلغ صحيح أكبر من الصفر');
        return;
      }
      
      const currentDebt = Number(settlingCustomer.debt || 0);
      if (amount > currentDebt) {
        soundManager.play('error');
        notifyError('مبلغ زائد', `مبلغ السداد (${amount.toLocaleString('en-US')} ج.م) أكبر من إجمالي المديونية (${currentDebt.toLocaleString('en-US')} ج.م)`);
        return;
      }
      const newDebt = Math.max(0, safeMath.subtract(currentDebt, amount));

      const updatedCustomer = {
        ...settlingCustomer,
        debt: newDebt
      };

      const updatedCustomers = customers.map(c => String(c.id) === String(settlingCustomer.id) ? updatedCustomer : c);
      setCustomers(updatedCustomers);
      localStorage.setItem('customers', JSON.stringify(updatedCustomers));
      databaseManager.update('customers', updatedCustomer).catch(() => {});
      syncManager.syncStore('customers').catch(() => {});

      // توزيع مبلغ السداد على فواتير العميل غير المسددة
      try {
        const allSales = storageOptimizer.get('sales', JSON.parse(localStorage.getItem('sales') || '[]'));
        let remainingToDistribute = amount;
        const cleanPhone = (p) => p ? p.toString().trim().replace(/[\s\-\(\)\+]/g, '') : '';
        const custPhoneClean = cleanPhone(settlingCustomer.phone);
        const custIdStr = String(settlingCustomer.id);
        const custNameClean = (settlingCustomer.name || '').trim().toLowerCase();

        const getInvRem = (inv) => {
          if (!inv) return 0;
          if (inv.isReturn || inv.type === 'return' || String(inv.id).startsWith('RET-')) return 0;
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
          return 0;
        };

        const custInvoices = allSales.filter(s => isSameCustomer(s, settlingCustomer))
          .sort((a, b) => new Date(a.date || a.timestamp).getTime() - new Date(b.date || b.timestamp).getTime());

        const updatedInvoiceById = new Map();

        custInvoices.forEach(inv => {
          if (remainingToDistribute <= 0) return;
          const invRem = getInvRem(inv);
          if (invRem <= 0) return;
          const payOnInv = Math.min(invRem, remainingToDistribute);
          const newInvRem = Math.max(0, safeMath.subtract(invRem, payOnInv));
          const isComplete = newInvRem <= 0;

          const settlementData = {
            method: 'cash',
            amount: payOnInv,
            timestamp: new Date().toISOString(),
            notes: 'سداد من قائمة العملاء'
          };

          const sIdx = allSales.findIndex(s => String(s.id) === String(inv.id));
          if (sIdx !== -1) {
            allSales[sIdx] = {
              ...allSales[sIdx],
              settlements: [...(allSales[sIdx].settlements || []), ...(allSales[sIdx].settlement ? [allSales[sIdx].settlement] : []), settlementData],
              settlement: undefined,
              downPayment: allSales[sIdx].downPayment ? {
                ...allSales[sIdx].downPayment,
                remaining: newInvRem,
                enabled: !isComplete
              } : {
                enabled: !isComplete,
                remaining: newInvRem,
                amount: 0
              },
              paymentStatus: isComplete ? 'complete' : 'partial'
            };
            updatedInvoiceById.set(String(inv.id), allSales[sIdx]);
            databaseManager.update('sales', allSales[sIdx]).catch(() => {});
          }

          remainingToDistribute = safeMath.subtract(remainingToDistribute, payOnInv);
        });

        storageOptimizer.setImmediate('sales', allSales);
        localStorage.setItem('sales', JSON.stringify(allSales));

        // تحديث نفس الفواتير المسددة داخل الورديات السابقة حتى لا تعود المديونية القديمة عند إعادة التحميل
        if (updatedInvoiceById.size > 0) {
          try {
            const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
            let shiftsChanged = false;
            const nextShifts = shifts.map(sh => {
              if (!sh || !Array.isArray(sh.sales)) return sh;
              let shModified = false;
              const nextSales = sh.sales.map(s => {
                const updatedInv = s && updatedInvoiceById.get(String(s.id));
                if (updatedInv) {
                  shModified = true;
                  return updatedInv;
                }
                return s;
              });
              if (shModified) {
                shiftsChanged = true;
                return { ...sh, sales: nextSales };
              }
              return sh;
            });
            if (shiftsChanged) {
              localStorage.setItem('shifts', JSON.stringify(nextShifts));
            }
          } catch (_) {}

          // تحديث نفس الفواتير داخل الوردية النشطة أيضاً
          try {
            const curShift = JSON.parse(localStorage.getItem('activeShift') || 'null');
            if (curShift && Array.isArray(curShift.sales)) {
              let changedInActive = false;
              curShift.sales = curShift.sales.map(s => {
                const updatedInv = s && updatedInvoiceById.get(String(s.id));
                if (updatedInv) {
                  changedInActive = true;
                  return updatedInv;
                }
                return s;
              });
              if (changedInActive) {
                storageOptimizer.setImmediate('activeShift', curShift);
                localStorage.setItem('activeShift', JSON.stringify(curShift));
              }
            }
          } catch (_) {}
        }

        window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'sales' } }));
      } catch (_) {}

      try {
        const activeShift = JSON.parse(localStorage.getItem('activeShift') || 'null');
        if (activeShift && activeShift.status === 'active') {
          const debtPaymentRecord = {
            id: 'DP-' + Date.now(),
            isDebtPayment: true,
            total: amount,
            paymentMethod: 'cash',
            timestamp: new Date().toISOString(),
            shiftId: activeShift.id,
            customer: settlingCustomer
          };
          const settlementEntry = {
            id: 'CUST-STL-' + Date.now(),
            customerId: settlingCustomer.id,
            customerName: settlingCustomer.name,
            customerPhone: settlingCustomer.phone,
            amount: amount,
            method: 'نقدي',
            notes: 'سداد من قائمة العملاء',
            timestamp: new Date().toISOString(),
            type: 'customer_debt_settlement'
          };
          activeShift.sales = [...(activeShift.sales || []), debtPaymentRecord];
          activeShift.customerSettlements = [...(activeShift.customerSettlements || []), settlementEntry];
          storageOptimizer.setImmediate('activeShift', activeShift);
          localStorage.setItem('activeShift', JSON.stringify(activeShift));
          window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'shift' } }));
        }
      } catch (err) {
        console.error('Error logging debt payment to shift:', err);
      }

      publish(EVENTS.CUSTOMERS_CHANGED, {
        type: 'update',
        customer: updatedCustomer,
        customers: updatedCustomers
      });
      window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'customers' } }));

      notifySuccess('تم سداد المديونية', `تم سداد مبلغ ${amount.toLocaleString('en-US')} ج.م. المديونية المتبقية: ${newDebt.toLocaleString('en-US')} ج.م`);
      setSettlingCustomer(null);
      setSettleAmount('');
    }
  };

  const handleDeleteCustomer = async (id) => {
    const targetIdStr = String(id);
    const nowIso = new Date().toISOString();
    if (window.confirm('هل أنت متأكد من حذف هذا العميل؟ سيؤدي ذلك أيضاً إلى حذف جميع فواتيره ومرتجعاه المرتبطة به لمنع أي تداخل.')) {
      const customerToDelete = customers.find(c => String(c.id) === targetIdStr);
      if (!customerToDelete) return;

      const cleanPhone = (p) => p ? p.toString().trim().replace(/[\s\-\(\)\+]/g, '') : '';
      const customerPhoneClean = cleanPhone(customerToDelete.phone);
      const currentCustId = customerToDelete.id;

      // 1. تسجيل شاهد الحذف بالطابع الزمني وحذفه فورياً من IndexedDB والـ Outbox
      syncManager.addDeletedTombstone('customers', targetIdStr, nowIso);
      await databaseManager.delete('customers', targetIdStr).catch(() => {});
      await databaseManager.addOutboxOp({
        store_name: 'customers',
        record_id: targetIdStr,
        operation_type: 'DELETE',
        payload: { id: targetIdStr }
      }).catch(() => {});

      const updatedCustomers = customers.filter(c => String(c.id) !== targetIdStr);
      setCustomers(updatedCustomers);
      localStorage.setItem('customers', JSON.stringify(updatedCustomers));

      // 2. الحذف المباشر من سحابة Supabase
      if (isKeysConfigured && supabase) {
        try {
          await supabase.from('customers').delete().eq('id', targetIdStr);
          await databaseManager.deletePhysical('customers', targetIdStr);
        } catch (cloudErr) {
          console.warn('⚠️ Direct cloud customer delete warning:', cloudErr);
        }
      }

      syncManager.syncStore('customers').catch(err => console.warn('مزامنة حذف العميل خلفياً:', err));

      // 2. تصفية وحذف فواتير العميل من المبيعات النشطة
      try {
        const activeSales = JSON.parse(localStorage.getItem('sales') || '[]');
        const updatedSales = activeSales.filter(inv => !isSameCustomer(inv, customerToDelete));
        storageOptimizer.setImmediate('sales', updatedSales);
        localStorage.setItem('sales', JSON.stringify(updatedSales));
        storageOptimizer.clearCache('activeShift');
      } catch (e) {
        console.error("Error deleting customer sales:", e);
      }

      // 3. تصفية وحذف فواتير العميل ومرتجعاه من الوردية النشطة
      try {
        const activeShift = JSON.parse(localStorage.getItem('activeShift') || 'null');
        if (activeShift) {
          if (Array.isArray(activeShift.sales)) {
            activeShift.sales = activeShift.sales.filter(inv => {
              if (!inv) return true;
              const invCustId = inv.customer?.id || inv.customerId || inv.customer_id;
              if (invCustId && currentCustId && invCustId.toString() === currentCustId.toString()) {
                return false;
              }
              const invPhoneClean = cleanPhone(inv.customer?.phone);
              if (invPhoneClean === customerPhoneClean && customerPhoneClean !== '') {
                return false;
              }
              return true;
            });
          }
          if (Array.isArray(activeShift.returns)) {
            activeShift.returns = activeShift.returns.filter(ret => {
              if (!ret) return true;
              const retCustId = ret.customer?.id || ret.customerId || ret.customer_id;
              if (retCustId && currentCustId && retCustId.toString() === currentCustId.toString()) {
                return false;
              }
              const retPhoneClean = cleanPhone(ret.customer?.phone);
              if (retPhoneClean === customerPhoneClean && customerPhoneClean !== '') {
                return false;
              }
              return true;
            });
          }
          // تسويات الديون
          if (Array.isArray(activeShift.customerSettlements)) {
            activeShift.customerSettlements = activeShift.customerSettlements.filter(settle => {
              const isMatch = (settle.customerId && currentCustId && settle.customerId.toString() === currentCustId.toString()) ||
                              (cleanPhone(settle.customerPhone) === customerPhoneClean && customerPhoneClean !== '');
              return !isMatch;
            });
          }
          // إعادة احتساب إجمالي مبيعات الوردية
          activeShift.totalSales = (activeShift.sales || []).reduce((sum, s) => sum + (Number(s.total) || 0), 0);
          activeShift.totalOrders = (activeShift.sales || []).length;
          localStorage.setItem('activeShift', JSON.stringify(activeShift));
        }
      } catch (e) {
        console.error("Error deleting customer from active shift:", e);
      }

      // 4. تصفية وحذف فواتير العميل ومرتجعاه من الشفتات السابقة
      try {
        const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
        const updatedShifts = shifts.map(shift => {
          if (Array.isArray(shift.sales)) {
            shift.sales = shift.sales.filter(inv => {
              if (!inv) return true;
              const invCustId = inv.customer?.id || inv.customerId || inv.customer_id;
              if (invCustId && currentCustId && invCustId.toString() === currentCustId.toString()) {
                return false;
              }
              const invPhoneClean = cleanPhone(inv.customer?.phone);
              if (invPhoneClean === customerPhoneClean && customerPhoneClean !== '') {
                return false;
              }
              return true;
            });
          }
          if (Array.isArray(shift.returns)) {
            shift.returns = shift.returns.filter(ret => {
              if (!ret) return true;
              const retCustId = ret.customer?.id || ret.customerId || ret.customer_id;
              if (retCustId && currentCustId && retCustId.toString() === currentCustId.toString()) {
                return false;
              }
              const retPhoneClean = cleanPhone(ret.customer?.phone);
              if (retPhoneClean === customerPhoneClean && customerPhoneClean !== '') {
                return false;
              }
              return true;
            });
          }
          if (Array.isArray(shift.customerSettlements)) {
            shift.customerSettlements = shift.customerSettlements.filter(settle => {
              const isMatch = (settle.customerId && currentCustId && settle.customerId.toString() === currentCustId.toString()) ||
                              (cleanPhone(settle.customerPhone) === customerPhoneClean && customerPhoneClean !== '');
              return !isMatch;
            });
          }
          shift.totalSales = (shift.sales || []).reduce((sum, s) => sum + (Number(s.total) || 0), 0);
          return shift;
        });
        localStorage.setItem('shifts', JSON.stringify(updatedShifts));
      } catch (e) {
        console.error("Error deleting customer from shifts:", e);
      }

      // 5. تصفية وحذف المرتجعات العامة
      try {
        const returns = JSON.parse(localStorage.getItem('returns') || '[]');
        const updatedReturns = returns.filter(ret => {
          if (!ret) return true;
          const retCustId = ret.customer?.id || ret.customerId || ret.customer_id;
          if (retCustId && currentCustId && retCustId.toString() === currentCustId.toString()) {
            return false;
          }
          const retPhoneClean = cleanPhone(ret.customer?.phone);
          if (retPhoneClean === customerPhoneClean && customerPhoneClean !== '') {
            return false;
          }
          return true;
        });
        localStorage.setItem('returns', JSON.stringify(updatedReturns));
      } catch (e) {
        console.error("Error deleting customer returns:", e);
      }

      // نشر حدث تغيير العملاء والفواتير والورديات
      publish(EVENTS.CUSTOMERS_CHANGED, {
        type: 'delete',
        customerId: id,
        customers: updatedCustomers
      });
      try { publish(EVENTS.INVOICES_CHANGED, { type: 'delete' }); } catch (_) {}
      try { window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'shift' } })); } catch (_) {}
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'VIP': return 'bg-purple-100 text-purple-800';
      case 'نشط': return 'bg-green-100 text-green-800';
      case 'جديد': return 'bg-blue-100 text-blue-800';
      case 'غير نشط': return 'bg-gray-100 text-gray-800';
      default: return 'bg-gray-100 text-gray-800';
    }
  };

  // الاشتراك في أحداث تغيير العملاء من صفحات أخرى
  useEffect(() => {
    const reloadCustomers = () => {
      loadCustomers();
    };

    // الاشتراك في أحداث تغيير العملاء
    const unsubscribe = subscribe(EVENTS.CUSTOMERS_CHANGED, (payload) => {
      console.log('📨 استقبال حدث تغيير العملاء:', payload);
      reloadCustomers();
    });

    // الاشتراك في أحداث استيراد البيانات
    const unsubscribeImport = subscribe(EVENTS.DATA_IMPORTED, (payload) => {
      if (payload.includes?.('customers')) {
        console.log('📨 استقبال حدث استيراد العملاء');
        reloadCustomers();
      }
    });

    return () => {
      unsubscribe();
      unsubscribeImport();
    };
  }, []);

  return (
    <div className="min-h-screen relative overflow-hidden">
      {/* Background Animation */}
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-purple-500 rounded-full mix-blend-multiply filter blur-3xl opacity-3 animate-float"></div>
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-blue-500 rounded-full mix-blend-multiply filter blur-3xl opacity-3 animate-float" style={{ animationDelay: '2s' }}></div>
        <div className="absolute top-40 left-40 w-96 h-96 bg-green-500 rounded-full mix-blend-multiply filter blur-3xl opacity-3 animate-float" style={{ animationDelay: '4s' }}></div>
      </div>

      <div className="relative z-10 p-4 md:p-6 lg:p-8 space-y-4 md:space-y-6 lg:space-y-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center animate-fadeInDown space-y-4 md:space-y-0">
          <div className="flex-1">
            <h1 className="text-sm md:text-base lg:text-lg xl:text-xl font-bold text-slate-900 mb-2 md:mb-3">
              إدارة العملاء
            </h1>
            <p className="text-slate-600 text-xs md:text-xs lg:text-sm xl:text-sm font-medium">إدارة بيانات عملاء Elking للأدوات الصحية</p>
          </div>
          <button
            onClick={() => { soundManager.play('openWindow'); setShowAddModal(true); }}
            className="btn-primary flex items-center px-3 md:px-4 py-2 md:py-3 text-xs md:text-xs lg:text-sm font-semibold"
          >
            <Plus className="h-4 w-4 md:h-5 md:w-5 mr-2 md:mr-3" />
            إضافة عميل جديد
          </button>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-4 gap-3 md:gap-4 lg:gap-6 xl:gap-8">
          <div className="glass-card p-4 md:p-6 lg:p-8">
            <div className="flex items-center justify-between mb-4 md:mb-6">
              <div className="flex-1">
                <p className="text-xs md:text-sm font-medium text-slate-600 mb-1 md:mb-2 uppercase tracking-wide">إجمالي العملاء</p>
                <p className="text-2xl md:text-3xl lg:text-4xl font-bold text-slate-800 mb-2 md:mb-3">{customers.length}</p>
                <div className="flex items-center text-xs md:text-sm">
                  <span className="text-blue-300 font-medium">عملاء مسجلون</span>
                </div>
              </div>
              <div className="p-3 md:p-4 lg:p-5 bg-gradient-to-r from-blue-500 to-indigo-500 rounded-2xl md:rounded-3xl shadow-lg">
                <User className="h-6 w-6 md:h-8 md:w-8 lg:h-10 lg:w-10 text-slate-800" />
              </div>
            </div>
          </div>

          <div className="glass-card p-4 md:p-6 lg:p-8">
            <div className="flex items-center justify-between mb-4 md:mb-6">
              <div className="flex-1">
                <p className="text-xs md:text-sm font-medium text-slate-600 mb-1 md:mb-2 uppercase tracking-wide">عملاء VIP</p>
                <p className="text-2xl md:text-3xl lg:text-4xl font-bold text-slate-800 mb-2 md:mb-3">
                  {customers.filter(c => c.status === 'VIP').length}
                </p>
                <div className="flex items-center text-xs md:text-sm">
                  <span className="text-slate-500 font-medium">عملاء مميزون</span>
                </div>
              </div>
              <div className="p-3 md:p-4 lg:p-5 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl md:rounded-3xl shadow-lg">
                <Star className="h-6 w-6 md:h-8 md:w-8 lg:h-10 lg:w-10 text-slate-800" />
              </div>
            </div>
          </div>

          <div className="glass-card p-4 md:p-6 lg:p-8">
            <div className="flex items-center justify-between mb-4 md:mb-6">
              <div className="flex-1">
                <p className="text-xs md:text-sm font-medium text-slate-600 mb-1 md:mb-2 uppercase tracking-wide">متوسط قيمة المشتريات</p>
                <p className="text-2xl md:text-3xl lg:text-4xl font-bold text-slate-800 mb-2 md:mb-3">
                  {Math.round(customers.reduce((total, c) => safeMath.add(total, c.totalSpent), 0) / (customers.length || 1)).toLocaleString('en-US')} ج.م
                </p>
                <div className="flex items-center text-xs md:text-sm">
                  <span className="text-green-300 font-medium">متوسط المشتريات</span>
                </div>
              </div>
              <div className="p-3 md:p-4 lg:p-5 bg-gradient-to-r from-green-500 to-emerald-500 rounded-2xl md:rounded-3xl shadow-lg">
                <DollarSign className="h-6 w-6 md:h-8 md:w-8 lg:h-10 lg:w-10 text-slate-800" />
              </div>
            </div>
          </div>

          <div className="glass-card p-4 md:p-6 lg:p-8">
            <div className="flex items-center justify-between mb-4 md:mb-6">
              <div className="flex-1">
                <p className="text-xs md:text-sm font-medium text-slate-600 mb-1 md:mb-2 uppercase tracking-wide">مديونيات العملاء المستحقة</p>
                <p className="text-2xl md:text-3xl lg:text-4xl font-bold text-red-400 mb-2 md:mb-3">
                  {customers.reduce((sum, c) => safeMath.add(sum, c.debt || 0), 0).toLocaleString('en-US')} ج.م
                </p>
                <div className="flex items-center text-xs md:text-sm">
                  <span className="text-red-300 font-medium">إجمالي ديون العملاء آجل</span>
                </div>
              </div>
              <div className="p-3 md:p-4 lg:p-5 bg-gradient-to-r from-red-500 to-rose-500 rounded-2xl md:rounded-3xl shadow-lg">
                <DollarSign className="h-6 w-6 md:h-8 md:w-8 lg:h-10 lg:w-10 text-slate-800" />
              </div>
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="glass-card mb-4 md:mb-6">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1 relative">
              <Search className="absolute right-3 top-1/2 transform -translate-y-1/2 text-blue-400 h-5 w-5" />
              <input
                type="text"
                placeholder="البحث بالاسم أو الهاتف أو البريد الإلكتروني..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pr-10 pl-4 py-3 text-right bg-white bg-opacity-10 border border-blue-500 border-opacity-30 rounded-lg text-slate-800 placeholder-blue-300 focus:outline-none focus:border-blue-400 focus:border-opacity-60"
              />
            </div>

            <div className="relative">
              <Filter className="absolute right-3 top-1/2 transform -translate-y-1/2 text-purple-600 h-5 w-5" />
              <select
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
                className="pr-10 pl-4 py-3 text-right appearance-none bg-white bg-opacity-10 border border-purple-500 border-opacity-30 rounded-lg text-slate-800 focus:outline-none focus:border-purple-400 focus:border-opacity-60"
              >
                {statuses.map(status => (
                  <option key={status} value={status}>{status}</option>
                ))}
              </select>
            </div>

            <div className="relative">
              <Filter className="absolute right-3 top-1/2 transform -translate-y-1/2 text-indigo-400 h-5 w-5" />
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="pr-10 pl-4 py-3 text-right appearance-none bg-white bg-opacity-10 border border-indigo-500 border-opacity-30 rounded-lg text-slate-800 focus:outline-none focus:border-indigo-400 focus:border-opacity-60"
              >
                {['الكل', 'عميل عادي', 'صنايعي', 'تاجر'].map(type => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
            </div>

            <button
              onClick={() => {
                soundManager.play('save');
                const headers = ['الاسم', 'النوع', 'الهاتف', 'البريد الإلكتروني', 'العنوان', 'المديونية', 'إجمالي المشتريات', 'تاريخ الانضمام'];
                const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                const rows = filteredCustomers.map(c => [
                  c.name || '', c.type || 'عميل عادي', c.phone || '', c.email || '', c.address || '',
                  Number(c.debt || 0), Number(c.totalSpent || 0), c.joinDate || ''
                ].map(esc).join(','));
                const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\n');
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `العملاء_${getLocalDateString()}.csv`;
                a.click();
                URL.revokeObjectURL(url);
                notifySuccess('تم التصدير', `تم تصدير ${filteredCustomers.length} عميل إلى ملف CSV`);
              }}
              className="bg-gradient-to-r from-gray-600 to-gray-700 text-white px-4 py-3 rounded-lg hover:from-gray-700 hover:to-gray-800 transition-all duration-300 flex items-center gap-2 border border-gray-500 border-opacity-30 cursor-pointer"
            >
              <Download className="h-5 w-5" />
              تصدير CSV
            </button>
          </div>
        </div>

        {/* Customers Table */}
        <div className="glass-card overflow-hidden table-enhanced">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-100 border-b border-slate-200">
                <tr>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-bold text-slate-800 uppercase tracking-wider">العميل</th>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-bold text-slate-800 uppercase tracking-wider">نوع العميل</th>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-bold text-slate-800 uppercase tracking-wider">معلومات الاتصال</th>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-bold text-slate-800 uppercase tracking-wider">المديونية</th>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-bold text-slate-800 uppercase tracking-wider">إجمالي المشتريات</th>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-bold text-slate-800 uppercase tracking-wider">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white divide-opacity-20">
                {filteredCustomers.map((customer) => (
                  <tr key={customer.id} className="hover:bg-white hover:bg-opacity-10 transition-colors">
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap text-right">
                      <div 
                        onClick={() => { soundManager.play('openWindow'); navigate(`/customers/${customer.id || customer.phone}`); }}
                        className="flex items-center space-x-3 space-x-reverse cursor-pointer group"
                        title="انقر لفتح ملف العميل وطلباته السابقة ومديونيته"
                      >
                        <div className="w-10 h-10 bg-gradient-to-r from-blue-500 to-indigo-500 rounded-full flex items-center justify-center shadow-lg">
                          <User className="h-5 w-5 text-white" />
                        </div>
                        <div>
                          <div className="text-sm font-bold text-slate-800 group-hover:text-blue-600 transition-colors flex items-center gap-1.5">
                            <span>{customer.name}</span>
                            <Eye className="h-3.5 w-3.5 text-blue-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                          </div>
                          <div className="text-xs text-blue-800 font-semibold bg-blue-500 bg-opacity-20 px-2 py-1 rounded-full inline-block mt-1">
                            انضم: {customer.joinDate}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap text-right">
                      <span className={`inline-flex px-2.5 py-1 text-xs font-bold rounded-full ${
                        customer.type === 'صنايعي' ? 'bg-orange-100 text-orange-800 border border-orange-200' :
                        customer.type === 'تاجر' ? 'bg-indigo-100 text-indigo-800 border border-indigo-200' :
                        'bg-slate-100 text-slate-800 border border-slate-200'
                      }`}>
                        {customer.type || 'عميل عادي'}
                      </span>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap text-right">
                      <div className="space-y-2">
                        <div className="flex items-center space-x-2 space-x-reverse">
                          <Phone className="h-4 w-4 text-green-600" />
                          <div className="text-sm font-semibold text-green-800 bg-green-500 bg-opacity-20 px-2 py-1 rounded-full">
                            {customer.phone}
                          </div>
                        </div>
                        <div className="flex items-center space-x-2 space-x-reverse">
                          <Mail className="h-4 w-4 text-purple-600" />
                          <div className="text-sm font-semibold text-purple-800 bg-purple-500 bg-opacity-20 px-2 py-1 rounded-full">
                            {customer.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap text-right">
                      <div className="flex items-center space-x-2 space-x-reverse">
                        <span className={`text-sm font-bold px-3 py-1 rounded-full ${
                          (customer.debt || 0) > 0 ? 'bg-red-100 text-red-800 border border-red-200' : 'bg-slate-100 text-slate-800 border border-slate-200'
                        }`}>
                          {(customer.debt || 0).toLocaleString('en-US')} ج.م
                        </span>
                        {(customer.debt || 0) > 0 && (
                          <button
                            onClick={() => { soundManager.play('openWindow'); setSettlingCustomer(customer); setSettleAmount(''); }}
                            className="text-xs bg-red-600 text-white font-extrabold px-2.5 py-1 rounded hover:bg-red-700 transition-colors cursor-pointer"
                            title="تسوية مديونية العميل"
                          >
                            سداد
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap text-right">
                      <div className="text-sm font-bold text-emerald-800 bg-emerald-500 bg-opacity-20 px-3 py-1 rounded-full inline-block">
                        {(customer.totalSpent || 0).toLocaleString('en-US')} ج.م
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap text-sm font-medium text-right">
                      <div className="flex space-x-2 space-x-reverse items-center">
                        <button
                          onClick={() => { soundManager.play('openWindow'); navigate(`/customers/${customer.id || customer.phone}`); }}
                          className="text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1.5 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-xs"
                          title="فتح صفحة العميل، طلباته السابقة، وحسابه"
                        >
                          <Eye className="h-4 w-4 text-emerald-600" />
                          <span>كشف الحساب والطلبات</span>
                        </button>
                        <button
                          onClick={() => { soundManager.play('update'); handleEditCustomer(customer); }}
                          className="text-blue-400 hover:text-blue-300 transition-colors p-2.5 hover:bg-blue-500 hover:bg-opacity-20 rounded-xl min-w-[38px] min-h-[38px] flex items-center justify-center cursor-pointer"
                          title="تعديل العميل"
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => { soundManager.play('delete'); handleDeleteCustomer(customer.id); }}
                          className="text-red-400 hover:text-red-300 transition-colors p-2.5 hover:bg-red-500 hover:bg-opacity-20 rounded-xl min-w-[38px] min-h-[38px] flex items-center justify-center cursor-pointer"
                          title="حذف العميل"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

      </div>

      {/* Add/Edit Customer Modal - خارج الكارد الرئيسي تماماً */}
      
      {/* نافذة تسوية المديونية */}
      {settlingCustomer && (
        <div className="fixed inset-0 bg-black bg-opacity-90 flex items-center justify-center z-[9999] backdrop-blur-sm">
          <div className="bg-white p-6 w-full max-w-sm mx-4 border border-slate-200 rounded-2xl shadow-2xl">
            <h3 className="text-lg font-bold text-slate-800 mb-2">سداد مديونية العميل</h3>
            <p className="text-slate-600 text-sm mb-4">العميل: <strong className="text-slate-800">{settlingCustomer.name}</strong></p>
            
            <div className="bg-slate-50 p-4 rounded-xl mb-4 border border-slate-200">
              <div className="flex justify-between items-center text-sm">
                <span className="text-slate-600 font-semibold">المديونية الحالية:</span>
                <span className="text-red-400 font-bold text-base">{(settlingCustomer.debt || 0).toLocaleString('en-US')} ج.م</span>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">المبلغ المدفوع (جنيه):</label>
                <input
                  type="number"
                  autoFocus
                  value={settleAmount}
                  onChange={(e) => setSettleAmount(e.target.value)}
                  className="input-modern w-full px-3 py-2 text-right"
                  placeholder="0.00"
                  min="0.01"
                  step="0.01"
                />
              </div>
            </div>

            <div className="flex justify-end space-x-3 mt-6">
              <button
                onClick={() => { soundManager.play('closeWindow'); setSettlingCustomer(null); setSettleAmount(''); }}
                className="px-4 py-2 text-slate-500 hover:text-slate-700 transition-colors font-semibold"
              >
                إلغاء
              </button>
              <button
                onClick={() => { soundManager.play('save'); handleSettleDebt(); }}
                className="btn-primary px-4 py-2"
                disabled={!settleAmount || parseFloat(settleAmount) <= 0}
              >
                تأكيد سداد
              </button>
            </div>
          </div>
        </div>
      )}

      {showAddModal && (
        <div
          className="fixed inset-0 bg-black bg-opacity-90 flex items-center justify-center z-[9999] backdrop-blur-sm"
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 9999
          }}
        >
          <div
            className="bg-white p-6 w-full max-w-md mx-4 animate-fadeInUp rounded-2xl shadow-2xl border border-slate-200"
            style={{
              position: 'relative',
              zIndex: 10000,
              maxHeight: '90vh',
              overflowY: 'auto'
            }}
          >

            <h2 className="text-xl font-bold text-slate-800 mb-4">
              {editingCustomer ? 'تعديل بيانات العميل' : 'إضافة عميل جديد'}
            </h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">اسم العميل</label>
                <input
                  type="text"
                  value={newCustomer.name}
                  onChange={(e) => setNewCustomer({ ...newCustomer, name: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">رقم الهاتف</label>
                <input
                  type="tel"
                  value={newCustomer.phone}
                  onChange={(e) => setNewCustomer({ ...newCustomer, phone: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">البريد الإلكتروني</label>
                <input
                  type="email"
                  value={newCustomer.email}
                  onChange={(e) => setNewCustomer({ ...newCustomer, email: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">تصنيف العميل</label>
                <select
                  value={newCustomer.type}
                  onChange={(e) => setNewCustomer({ ...newCustomer, type: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                >
                  <option value="عميل عادي">عميل عادي</option>
                  <option value="صنايعي">صنايعي</option>
                  <option value="تاجر">تاجر</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">المديونية الابتدائية (جنيه)</label>
                <input
                  type="number"
                  value={newCustomer.debt}
                  onChange={(e) => setNewCustomer({ ...newCustomer, debt: parseFloat(e.target.value) || 0 })}
                  className="input-modern w-full px-3 py-2 text-right"
                  min="0"
                  step="0.01"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">العنوان</label>
                <textarea
                  value={newCustomer.address}
                  onChange={(e) => setNewCustomer({ ...newCustomer, address: e.target.value })}
                  rows={3}
                  className="input-modern w-full px-3 py-2 text-right"
                />
              </div>
            </div>

            <div className="flex justify-end space-x-3 mt-6">
              <button
                onClick={() => {
                  soundManager.play('closeWindow');
                  setShowAddModal(false);
                  setEditingCustomer(null);
                  setNewCustomer({
                    name: '',
                    phone: '',
                    email: '',
                    address: '',
                    type: 'عميل عادي',
                    debt: 0
                  });
                }}
                className="px-4 py-2 text-slate-600 hover:text-slate-800 transition-colors"
              >
                إلغاء
              </button>
              <button
                onClick={() => { editingCustomer ? handleUpdateCustomer() : handleAddCustomer(); }}
                className="btn-primary px-4 py-2"
              >
                {editingCustomer ? 'تحديث' : 'إضافة'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Customers;
