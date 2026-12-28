import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
    ArrowRight,
    User,
    Phone,
    Mail,
    Calendar,
    DollarSign,
    ShoppingCart,
    CreditCard,
    FileText,
    Trash2,
    Eye,
    Printer,
    Banknote,
    ChevronDown,
    ChevronUp,
    Package,
    RotateCcw,
    X
} from 'lucide-react';
import soundManager from '../utils/soundManager.js';
import storageOptimizer from '../utils/storageOptimizer.js';
import { getInvoicePrintFontSizes } from '../utils/printSettings.js';
import { formatDate, getCurrentDate, safeParseDate } from '../utils/dateUtils.js';
import safeMath from '../utils/safeMath.js';
import { publish, subscribe, EVENTS } from '../utils/observerManager';
import thermalPrinter from '../utils/thermalPrinter.js';
import databaseManager from '../utils/database';
import WhatsAppIcon from '../components/common/WhatsAppIcon';
import { sendWhatsAppInvoice } from '../utils/whatsappSender';
import { isSameInvoiceTransaction } from '../utils/sequence.js';
import { cleanPhone, isSameCustomer } from '../utils/customerUtils.js';
import { useNotifications } from '../components/NotificationSystem';
import { parseSafeFloat } from '../utils/keyboardUtils.js';

const CustomerDetails = () => {
    const { id } = useParams();
    const navigate = useNavigate();
    const { notifySuccess, notifyError } = useNotifications();
    const [customer, setCustomer] = useState(null);
    const [purchaseInvoices, setPurchaseInvoices] = useState([]);
    const [returnInvoices, setReturnInvoices] = useState([]);
    const [invoices, setInvoices] = useState([]);
    const [payments, setPayments] = useState([]);
    const [activeTab, setActiveTab] = useState('invoices'); // 'invoices' | 'returns' | 'payments'
    const [expandedInvoiceId, setExpandedInvoiceId] = useState(null);
    const [expandedReturnId, setExpandedReturnId] = useState(null);
    
    // Settlement Modal state (تسوية عامة)
    const [showSettlementModal, setShowSettlementModal] = useState(false);
    const [settleAmount, setSettleAmount] = useState('');
    const [settlementMethod, setSettlementMethod] = useState('نقدي');
    const [settlementNotes, setSettlementNotes] = useState('');

    // Direct Invoice Settlement Modal state (سداد متبقي فاتورة محددة)
    const [invoiceToSettle, setInvoiceToSettle] = useState(null);
    const [invoiceSettleAmount, setInvoiceSettleAmount] = useState('');
    const [invoiceSettleMethod, setInvoiceSettleMethod] = useState('cash');

    const getInvoiceRemainingAmount = (inv) => {
        if (!inv) return 0;
        const isRet = Boolean(inv.isReturn || inv.type === 'return' || String(inv.id).startsWith('RET-') || String(inv.invoiceId).startsWith('RET-'));
        if (isRet) return 0; // فواتير المرتجع لا يوجد عليها متبقي مديونية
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

    const handleOpenInvoiceSettlement = (inv) => {
        soundManager.play('openWindow');
        const rem = getInvoiceRemainingAmount(inv);
        setInvoiceToSettle(inv);
        setInvoiceSettleAmount(rem > 0 ? String(rem) : '');
        setInvoiceSettleMethod('cash');
    };

    useEffect(() => {
        loadData();

        const handleSync = (e) => {
            const target = e?.detail?.table || e?.detail?.type || e?.key;
            if (!target || target === 'customers' || target === 'sales' || target === 'shifts' || target === 'active_shift' || target === 'activeShift' || target === 'shift') {
                loadData();
            }
        };

        window.addEventListener('storage', handleSync);
        window.addEventListener('realtimeDataUpdate', handleSync);
        window.addEventListener('dataUpdated', handleSync);
        window.addEventListener('databaseSyncTrigger', handleSync);

        const unsubCustomers = typeof subscribe === 'function' ? subscribe(EVENTS.CUSTOMERS_CHANGED, loadData) : null;
        const unsubInvoices = typeof subscribe === 'function' ? subscribe(EVENTS.INVOICES_CHANGED, loadData) : null;

        return () => {
            window.removeEventListener('storage', handleSync);
            window.removeEventListener('realtimeDataUpdate', handleSync);
            window.removeEventListener('dataUpdated', handleSync);
            window.removeEventListener('databaseSyncTrigger', handleSync);
            if (typeof unsubCustomers === 'function') unsubCustomers();
            if (typeof unsubInvoices === 'function') unsubInvoices();
        };
    }, [id]);

    const loadData = () => {
        try {
            // Load Customer Data
            const customersData = JSON.parse(localStorage.getItem('customers') || '[]');
            const decodedId = decodeURIComponent(id || '').trim();
            const currentCustomer = customersData.find(c => 
                (c.id && c.id.toString() === decodedId) ||
                (c.phone && c.phone.toString().trim() === decodedId) ||
                (c.name && c.name.toString().trim().toLowerCase() === decodedId.toLowerCase()) ||
                ((c.id || c.phone || '').toString() === id)
            );
            
            if (currentCustomer) {
                // Load Invoices matching this customer
                const activeSales = storageOptimizer.get('sales', JSON.parse(localStorage.getItem('sales') || '[]'));
                const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
                const activeShift = storageOptimizer.get('activeShift', JSON.parse(localStorage.getItem('activeShift') || '{}'));
                const activeShiftSales = Array.isArray(activeShift?.sales) ? activeShift.sales : [];
                const historicalSales = shifts.flatMap(shift => shift.sales || []);

                const cleanPhone = (p) => p ? p.toString().trim().replace(/[\s\-\(\)\+]/g, '') : '';
                const customerPhoneClean = cleanPhone(currentCustomer.phone);
                const currentCustId = currentCustomer.id;
                const customerNameClean = (currentCustomer.name || '').trim().toLowerCase();

                // Deduplicate invoices by id across activeSales, activeShiftSales, and historicalSales
                const uniqueInvoicesMap = new Map();
                [...historicalSales, ...activeShiftSales, ...activeSales].forEach(inv => {
                    if (inv && inv.id) {
                        const idKey = String(inv.id);
                        const existing = uniqueInvoicesMap.get(idKey);
                        if (!existing) {
                            uniqueInvoicesMap.set(idKey, inv);
                        } else if (isSameInvoiceTransaction(existing, inv)) {
                            uniqueInvoicesMap.set(idKey, { ...existing, ...inv });
                        } else {
                            // تصادم رقم الفاتورة بين عمليتين مختلفتين - نحتفظ بالاثنين لعدم فقدان أي فاتورة
                            uniqueInvoicesMap.set(`${idKey}__dup__${inv.date || ''}__${inv.total || Math.random()}`, inv);
                        }
                    }
                });

                const allInvoices = Array.from(uniqueInvoicesMap.values()).filter(inv => isSameCustomer(inv, currentCustomer));

                // --- 📊 إعادة احتساب وتصحيح مديونية ومشتريات العميل فوراً لتجنب أي عدم تطابق (Self-Healing Stats) ---
                const isRet = (inv) => Boolean(inv.isReturn || inv.type === 'return' || String(inv.id).startsWith('RET-') || String(inv.invoiceId).startsWith('RET-'));
                const purchaseInvoices = allInvoices.filter(inv => !isRet(inv) && !inv.isDebtPayment);
                const returnInvoices = allInvoices.filter(inv => isRet(inv));

                // 🔄 تطبيق وتوزيع مبالغ المرتجعات التي تم تسويتها كـ (خصم من الحساب / تخفيض مديونية) على فواتير الشراء غير المسددة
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

                let salesNeedsSave = false;
                const sortedPurchasesForCredit = [...purchaseInvoices].sort((a, b) => {
                    const ta = safeParseDate(a.date || a.timestamp).getTime();
                    const tb = safeParseDate(b.date || b.timestamp).getTime();
                    return ta - tb;
                });

                let totalUnappliedReturnCredit = 0;

                returnInvoices.forEach(ret => {
                    const creditAmount = getReturnCreditAmount(ret);
                    if (creditAmount <= 0) return;

                    // حساب المبلغ المطبق فعلياً من هذا المرتجع في تسويات فواتير الشراء حتى لا يضيع الفائض عند تجاوز رصيد فاتورة واحدة
                    const appliedCreditSum = purchaseInvoices.reduce((sum, p) => {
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

                    let remainingCredit = Math.max(0, safeMath.subtract(creditAmount, appliedCreditSum));
                    if (remainingCredit > 0) {

                        // 1. إذا كان المرتجع موجهاً لفاتورة محددة
                        if (ret.refInvoiceId) {
                            const targetInv = sortedPurchasesForCredit.find(p => String(p.id) === String(ret.refInvoiceId));
                            if (targetInv) {
                                const invRem = getInvoiceRemainingAmount(targetInv);
                                if (invRem > 0) {
                                    const payOnInv = Math.min(invRem, remainingCredit);
                                    const newInvRem = Math.max(0, safeMath.subtract(invRem, payOnInv));
                                    const isComplete = newInvRem <= 0;

                                    const stlEntry = {
                                        id: `SET-RET-${ret.id}`,
                                        returnInvoiceId: ret.id,
                                        date: ret.date || ret.timestamp || new Date().toISOString(),
                                        timestamp: ret.timestamp || ret.date || new Date().toISOString(),
                                        amount: payOnInv,
                                        method: 'debt_reduction',
                                        type: 'return_credit',
                                        note: `خصم مرتجع #${ret.id}`
                                    };

                                    targetInv.settlements = [...(targetInv.settlements || []), stlEntry];
                                    if (targetInv.downPayment?.enabled) {
                                        targetInv.downPayment.remaining = newInvRem;
                                        targetInv.downPayment.enabled = !isComplete;
                                    }
                                    targetInv.paymentStatus = isComplete ? 'complete' : 'partial';

                                    const sIdx = activeSales.findIndex(s => String(s.id) === String(targetInv.id));
                                    if (sIdx !== -1) {
                                        activeSales[sIdx] = { ...activeSales[sIdx], ...targetInv };
                                        databaseManager.update('sales', activeSales[sIdx]).catch(() => {});
                                    }
                                    remainingCredit = safeMath.subtract(remainingCredit, payOnInv);
                                    salesNeedsSave = true;
                                }
                            }
                        }

                        // 2. إذا تبقى رصيد أو كان المرتجع مرتجعاً عاماً/مباشراً بدون تحديد فاتورة
                        if (remainingCredit > 0) {
                            sortedPurchasesForCredit.forEach(targetInv => {
                                if (remainingCredit <= 0) return;
                                const invRem = getInvoiceRemainingAmount(targetInv);
                                if (invRem <= 0) return;

                                const payOnInv = Math.min(invRem, remainingCredit);
                                const newInvRem = Math.max(0, safeMath.subtract(invRem, payOnInv));
                                const isComplete = newInvRem <= 0;

                                const stlEntry = {
                                    id: `SET-RET-${ret.id}`,
                                    returnInvoiceId: ret.id,
                                    date: ret.date || ret.timestamp || new Date().toISOString(),
                                    timestamp: ret.timestamp || ret.date || new Date().toISOString(),
                                    amount: payOnInv,
                                    method: 'debt_reduction',
                                    type: 'return_credit',
                                    note: `خصم مرتجع #${ret.id}`
                                };

                                targetInv.settlements = [...(targetInv.settlements || []), stlEntry];
                                if (targetInv.downPayment?.enabled) {
                                    targetInv.downPayment.remaining = newInvRem;
                                    targetInv.downPayment.enabled = !isComplete;
                                }
                                targetInv.paymentStatus = isComplete ? 'complete' : 'partial';

                                const sIdx = activeSales.findIndex(s => String(s.id) === String(targetInv.id));
                                if (sIdx !== -1) {
                                    activeSales[sIdx] = { ...activeSales[sIdx], ...targetInv };
                                    databaseManager.update('sales', activeSales[sIdx]).catch(() => {});
                                }
                                remainingCredit = safeMath.subtract(remainingCredit, payOnInv);
                                salesNeedsSave = true;
                            });
                        }

                        if (remainingCredit > 0) {
                            totalUnappliedReturnCredit = safeMath.add(totalUnappliedReturnCredit, remainingCredit);
                        }
                    }
                });

                if (salesNeedsSave) {
                    storageOptimizer.setImmediate('sales', activeSales);
                    localStorage.setItem('sales', JSON.stringify(activeSales));
                    try { window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'sales' } })); } catch (_) {}
                }

                const calculatedOrders = purchaseInvoices.length;
                const totalPurchases = purchaseInvoices.reduce((sum, inv) => sum + (Number(inv.total) || 0), 0);
                const totalReturns = returnInvoices.reduce((sum, inv) => sum + (Number(inv.total) || 0), 0);
                const calculatedTotalSpent = Math.max(0, safeMath.subtract(totalPurchases, totalReturns));

                // حساب المديونية المتبقية من فواتير الشراء الآجلة فقط بدقة (مجموع متبقي فواتير العميل غير المسددة مطروحاً منها أي رصيد مرتجع فائض)
                const invoicesRemainingDebt = purchaseInvoices.reduce((sum, inv) => {
                    return sum + getInvoiceRemainingAmount(inv);
                }, 0);

                const calculatedDebt = purchaseInvoices.length > 0
                    ? Math.max(0, safeMath.subtract(invoicesRemainingDebt, totalUnappliedReturnCredit))
                    : Math.max(0, safeMath.subtract(Number(currentCustomer.debt || 0), totalUnappliedReturnCredit));

                // إذا كانت قيم العميل في قاعدة البيانات تختلف عن الحساب الفعلي، نقوم بتحديثها فوراً
                if (
                    Math.abs(Number(currentCustomer.debt || 0) - calculatedDebt) > 0.01 ||
                    Math.abs(Number(currentCustomer.totalSpent || 0) - calculatedTotalSpent) > 0.01 ||
                    Number(currentCustomer.orders || 0) !== calculatedOrders
                ) {
                    currentCustomer.debt = calculatedDebt;
                    currentCustomer.totalSpent = calculatedTotalSpent;
                    currentCustomer.orders = calculatedOrders;

                    const updatedCustomers = customersData.map(c => 
                        String(c.id) === String(currentCustomer.id) || (c.phone && c.phone === currentCustomer.phone) ? currentCustomer : c
                    );
                    localStorage.setItem('customers', JSON.stringify(updatedCustomers));
                    databaseManager.update('customers', currentCustomer).catch(() => {});
                    try { publish(EVENTS.CUSTOMERS_CHANGED, { type: 'update', customer: currentCustomer }); } catch (_) {}
                }

                setCustomer({ ...currentCustomer });
                
                // Sort by date descending (الأحدث أولاً)
                allInvoices.sort((a, b) => {
                    const tb = safeParseDate(b.date || b.timestamp).getTime();
                    const ta = safeParseDate(a.date || a.timestamp).getTime();
                    if (tb !== ta && !isNaN(tb) && !isNaN(ta)) return tb - ta;
                    return (Number(b.id) || 0) - (Number(a.id) || 0);
                });
                
                // Fallback for older invoices that lack paymentStatus
                const normalizedInvoices = allInvoices.map(inv => {
                    if (isRet(inv)) {
                        return { ...inv, paymentStatus: 'complete' };
                    }
                    if (inv.paymentStatus) return inv;
                    
                    // Determine status for legacy invoices
                    let status = 'complete';
                    const remaining = inv.downPayment?.remaining != null
                        ? Number(inv.downPayment.remaining)
                        : (inv.downPayment?.enabled ? safeMath.subtract(inv.total || 0, inv.downPayment.amount || 0) : 0);
                    
                    if (inv.paymentMethod === 'deferred' || remaining > 0) {
                        status = 'partial';
                    }
                    return { ...inv, paymentStatus: status };
                });

                const normPurchaseInvoices = normalizedInvoices.filter(inv => !isRet(inv));
                const normReturnInvoices = normalizedInvoices.filter(inv => isRet(inv)).map(inv => ({
                    ...inv,
                    paymentStatus: 'complete'
                }));

                setPurchaseInvoices(normPurchaseInvoices);
                setReturnInvoices(normReturnInvoices);
                setInvoices(normPurchaseInvoices);

                // Gather Customer Payments (سجل السداد)
                const pmtList = [];
                normalizedInvoices.forEach(inv => {
                    // 1. Down Payment (عربون الفاتورة الأصلي عند الإنشاء فقط)
                    const settlementsSum = (inv.settlements || []).reduce((s, x) => s + (Number(x.amount) || 0), 0) + 
                                           (inv.settlement ? Number(inv.settlement.amount) || 0 : 0);
                    let origDpAmount = 0;
                    if (inv.initialDownPayment !== undefined) {
                        origDpAmount = Number(inv.initialDownPayment) || 0;
                    } else if (inv.downPayment?.initialAmount !== undefined) {
                        origDpAmount = Number(inv.downPayment.initialAmount) || 0;
                    } else if (inv.downPayment && Number(inv.downPayment.amount) > 0) {
                        // إذا كانت الفاتورة مسجلة كـ deferred ومبلغ العربون يساوي تماماً مجموع السدادات، فهذا يعني أن المبلغ أضيف لاحقاً عبر السداد وليس عربوناً أولياً
                        if (inv.paymentMethod === 'deferred' && Math.abs(Number(inv.downPayment.amount) - settlementsSum) < 0.01) {
                            origDpAmount = 0;
                        } else {
                            origDpAmount = Math.max(0, safeMath.subtract(Number(inv.downPayment.amount), settlementsSum));
                        }
                    }

                    if (origDpAmount > 0) {
                        const dpMethod = inv.downPaymentMethod || (inv.paymentMethod === 'wallet' ? 'محفظة إلكترونية' : inv.paymentMethod === 'instapay' ? 'انستا باي' : 'نقدي');
                        pmtList.push({
                            id: `DP-${inv.id}`,
                            date: inv.date || inv.timestamp,
                            amount: origDpAmount,
                            method: dpMethod,
                            description: `عربون للفاتورة #${inv.id}`,
                            notes: inv.downPayment?.deliveryDate ? `تاريخ التسليم: ${inv.downPayment.deliveryDate}` : ''
                        });
                    }

                    // 2. Invoice Settlements (تسويات دفعات الفاتورة المتبقية وخصومات المرتجعات)
                    if (Array.isArray(inv.settlements)) {
                        inv.settlements.forEach((settle, sIdx) => {
                            const isReturnCredit = settle.type === 'return_credit' || settle.method === 'debt_reduction';
                            const settleMethod = isReturnCredit 
                                ? 'خصم مرتجع من الحساب' 
                                : (settle.method === 'cash' ? 'نقدي' : settle.method === 'wallet' ? 'محفظة إلكترونية' : settle.method === 'instapay' ? 'انستا باي' : (settle.method || 'نقدي'));
                            pmtList.push({
                                id: settle.id || `STL-INV-${inv.id}-${sIdx}`,
                                date: settle.timestamp || settle.date,
                                amount: parseFloat(settle.amount) || 0,
                                method: settleMethod,
                                description: isReturnCredit ? (settle.note || `خصم مرتجع للفاتورة #${inv.id}`) : `سداد متبقي للفاتورة #${inv.id}`,
                                notes: settle.notes || settle.note || ''
                            });
                        });
                    }
                    if (inv.settlement && typeof inv.settlement === 'object') {
                        const amt = parseFloat(inv.settlement.amount) || 0;
                        if (amt > 0) {
                            pmtList.push({
                                id: `STL-INV-OLD-${inv.id}`,
                                date: inv.settlement.timestamp || inv.settlement.date,
                                amount: amt,
                                method: inv.settlement.method === 'cash' ? 'نقدي' : (inv.settlement.method || 'نقدي'),
                                description: `سداد متبقي للفاتورة #${inv.id}`,
                                notes: inv.settlement.notes || ''
                            });
                        }
                    }
                });

                // 3. General Debt Settlements from shifts (منع التكرار مع ما هو مسجل في الفواتير بالفعل)
                const allShifts = [...shifts];
                if (activeShift && typeof activeShift === 'object' && Object.keys(activeShift).length > 0) {
                    allShifts.push(activeShift);
                }

                allShifts.forEach(shift => {
                    if (Array.isArray(shift.customerSettlements)) {
                        shift.customerSettlements.forEach(settle => {
                            const isMatch = isSameCustomer(settle, currentCustomer);
                            if (!isMatch) return;

                            // إذا كانت تسوية مرتبطة بفاتورة ومسجلة بالفعل تحت فواتير العميل، لا نكررها
                            if (settle.invoiceId || settle.type === 'invoice_settlement') return;

                            const settleAmt = parseFloat(settle.amount) || 0;
                            const settleTime = new Date(settle.timestamp || 0).getTime();
                            const isAlreadyInInvoices = normalizedInvoices.some(inv => 
                                (inv.settlements || []).some(s => {
                                    const sTime = new Date(s.timestamp || s.date || 0).getTime();
                                    return Math.abs(Number(s.amount || 0) - settleAmt) < 0.01 && 
                                           Math.abs(sTime - settleTime) < 120000;
                                })
                            );
                            if (isAlreadyInInvoices) return;

                            pmtList.push({
                                id: settle.id || `STL-GEN-${settle.timestamp}`,
                                date: settle.timestamp,
                                amount: settleAmt,
                                method: settle.method || 'نقدي',
                                description: 'سداد مديونية عامة (حساب العميل)',
                                notes: settle.notes || ''
                            });
                        });
                    }
                });

                // Deduplicate and Sort payments
                const uniquePaymentsMap = new Map();
                pmtList.forEach(pmt => {
                    const pmtTime = new Date(pmt.date || 0).getTime();
                    let isDuplicate = false;
                    for (const existing of uniquePaymentsMap.values()) {
                        const existingTime = new Date(existing.date || 0).getTime();
                        if (
                            (pmt.id && existing.id && pmt.id === existing.id) ||
                            (Math.abs(pmt.amount - existing.amount) < 0.01 && Math.abs(pmtTime - existingTime) < 15000)
                        ) {
                            isDuplicate = true;
                            break;
                        }
                    }
                    if (!isDuplicate) {
                        uniquePaymentsMap.set(pmt.id || `${pmt.amount}_${pmtTime}`, pmt);
                    }
                });
                const sortedPayments = Array.from(uniquePaymentsMap.values()).sort((a, b) => {
                    const tb = new Date(b.date).getTime();
                    const ta = new Date(a.date).getTime();
                    return tb - ta;
                });
                setPayments(sortedPayments);

            } else {
                setCustomer(null);
            }
        } catch (error) {
            console.error('Error loading customer details:', error);
        }
    };

    // Settlement logic for general customer debt
    const handleSettleDebt = () => {
        const amount = parseSafeFloat(settleAmount);
        
        if (!amount || amount <= 0) {
            notifyError('مبلغ غير صحيح', 'الرجاء إدخال مبلغ صحيح للسداد');
            return;
        }

        if (amount > (customer.debt || 0)) {
            notifyError('مبلغ زائد', 'مبلغ السداد أكبر من إجمالي المديونية');
            return;
        }

        try {
            const customersData = JSON.parse(localStorage.getItem('customers') || '[]');
            const index = customersData.findIndex(c => isSameCustomer(c, customer));
            
            if (index !== -1) {
                // Update debt
                const newDebt = Math.max(0, safeMath.subtract(customersData[index].debt || 0, amount));
                customersData[index].debt = newDebt;
                localStorage.setItem('customers', JSON.stringify(customersData));
                databaseManager.update('customers', customersData[index]).catch(() => {});
                setCustomer({ ...customersData[index], debt: newDebt });
                
                // توزيع مبلغ السداد على فواتير العميل غير المسددة بدءاً من الأقدم
                let remainingToDistribute = amount;
                const allSales = storageOptimizer.get('sales', JSON.parse(localStorage.getItem('sales') || '[]'));
                const sortedUnpaidInvoices = [...purchaseInvoices]
                    .filter(inv => getInvoiceRemainingAmount(inv) > 0)
                    .sort((a, b) => new Date(a.date || a.timestamp).getTime() - new Date(b.date || b.timestamp).getTime());

                const mappedMethod = settlementMethod === 'نقدي' ? 'cash'
                    : settlementMethod === 'محفظة إلكترونية' ? 'wallet'
                    : settlementMethod === 'تحويل بنكي' ? 'bank'
                    : settlementMethod === 'شيك' ? 'check'
                    : 'cash';
                const updatedInvoiceById = new Map();

                sortedUnpaidInvoices.forEach(inv => {
                    if (remainingToDistribute <= 0) return;
                    const invRem = getInvoiceRemainingAmount(inv);
                    const payOnInv = Math.min(invRem, remainingToDistribute);
                    const newInvRem = Math.max(0, safeMath.subtract(invRem, payOnInv));
                    const isComplete = newInvRem <= 0;

                    const settlementData = {
                        method: mappedMethod,
                        amount: payOnInv,
                        timestamp: new Date().toISOString(),
                        notes: settlementNotes || 'سداد من حساب العميل العام'
                    };

                    const updateInvoiceData = (sale) => ({
                        ...sale,
                        settlements: [...(sale.settlements || []), ...(sale.settlement ? [sale.settlement] : []), settlementData],
                        settlement: undefined,
                        downPayment: sale.downPayment ? {
                            ...sale.downPayment,
                            remaining: newInvRem,
                            enabled: !isComplete
                        } : {
                            enabled: !isComplete,
                            remaining: newInvRem,
                            amount: 0
                        },
                        paymentStatus: isComplete ? 'complete' : 'partial'
                    });

                    const sIdx = allSales.findIndex(s => String(s.id) === String(inv.id) && isSameInvoiceTransaction(s, inv));
                    if (sIdx !== -1) {
                        allSales[sIdx] = updateInvoiceData(allSales[sIdx]);
                        updatedInvoiceById.set(String(inv.id), allSales[sIdx]);
                        databaseManager.update('sales', allSales[sIdx]).catch(() => {});
                    } else {
                        const updatedCopy = updateInvoiceData(inv);
                        allSales.push(updatedCopy);
                        updatedInvoiceById.set(String(inv.id), updatedCopy);
                        databaseManager.update('sales', updatedCopy).catch(() => {});
                    }

                    remainingToDistribute = safeMath.subtract(remainingToDistribute, payOnInv);
                });

                storageOptimizer.setImmediate('sales', allSales);
                localStorage.setItem('sales', JSON.stringify(allSales));

                // تحديث نفس الفواتير المسددة داخل الورديات السابقة حتى لا تتضارب عند الرجوع لقائمة العملاء
                if (updatedInvoiceById.size > 0) {
                    try {
                        const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
                        let shiftsChanged = false;
                        const nextShifts = shifts.map(sh => {
                            if (!sh || !Array.isArray(sh.sales)) return sh;
                            let modified = false;
                            const nextSales = sh.sales.map(s => {
                                const upd = s && updatedInvoiceById.get(String(s.id));
                                if (upd && isSameInvoiceTransaction(s, upd)) {
                                    modified = true;
                                    return upd;
                                }
                                return s;
                            });
                            if (modified) {
                                shiftsChanged = true;
                                return { ...sh, sales: nextSales };
                            }
                            return sh;
                        });
                        if (shiftsChanged) {
                            localStorage.setItem('shifts', JSON.stringify(nextShifts));
                        }
                    } catch (_) {}
                }

                // Record the general settlement in activeShift (and update matching invoices inside it)
                const activeShift = JSON.parse(localStorage.getItem('activeShift') || 'null');
                if (activeShift && activeShift.status === 'active') {
                    const settlement = {
                        id: 'CUST-STL-' + Date.now(),
                        customerId: customer.id,
                        customerName: customer.name,
                        customerPhone: customer.phone,
                        amount: amount,
                        method: settlementMethod,
                        notes: settlementNotes,
                        timestamp: new Date().toISOString(),
                        type: 'customer_debt_settlement'
                    };
                    const debtPaymentRecord = {
                        id: 'DP-' + Date.now(),
                        isDebtPayment: true,
                        total: amount,
                        paymentMethod: mappedMethod,
                        timestamp: new Date().toISOString(),
                        shiftId: activeShift.id,
                        customer: customer
                    };

                    const syncedActiveSales = (activeShift.sales || []).map(s => {
                        const upd = s && updatedInvoiceById.get(String(s.id));
                        return (upd && isSameInvoiceTransaction(s, upd)) ? upd : s;
                    });
                    activeShift.sales = [...syncedActiveSales, debtPaymentRecord];
                    activeShift.customerSettlements = [...(activeShift.customerSettlements || []), settlement];
                    storageOptimizer.setImmediate('activeShift', activeShift);
                    localStorage.setItem('activeShift', JSON.stringify(activeShift));
                    window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'shift' } }));
                }

                window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'sales' } }));
                window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'customers' } }));
                publish(EVENTS.CUSTOMERS_CHANGED, { type: 'update', customer: customersData[index], customers: customersData });
                soundManager.play('save');
                notifySuccess('تم السداد بنجاح', `تم سداد مبلغ ${amount.toLocaleString('en-US')} ج.م بنجاح`);
                setShowSettlementModal(false);
                setSettleAmount('');
                setSettlementNotes('');
                loadData(); // refresh
            }
        } catch (error) {
            console.error('Error settling debt:', error);
            notifyError('خطأ في السداد', 'حدث خطأ أثناء السداد');
        }
    };

    const handleConfirmInvoiceSettlement = () => {
        if (!invoiceToSettle) return;
        const amount = parseSafeFloat(invoiceSettleAmount);
        const remaining = getInvoiceRemainingAmount(invoiceToSettle);

        if (amount <= 0 || amount > remaining) {
            notifyError('مبلغ غير صحيح', `برجاء إدخال مبلغ صحيح بين 1 و ${remaining.toLocaleString('en-US')} ج.م`);
            return;
        }

        try {
            const invId = invoiceToSettle.id;
            const newRemaining = Math.max(0, safeMath.subtract(remaining, amount));
            const isComplete = newRemaining <= 0;

            const activeShift = storageOptimizer.get('activeShift', JSON.parse(localStorage.getItem('activeShift') || 'null'));
            const activeShiftId = (activeShift && activeShift.status === 'active') ? activeShift.id : null;

            const settlementData = {
                method: invoiceSettleMethod === 'cash' ? 'cash' : invoiceSettleMethod === 'wallet' ? 'wallet' : 'instapay',
                amount: amount,
                timestamp: new Date().toISOString(),
                shiftId: activeShiftId
            };

            const updateInvoiceData = (sale) => ({
                ...sale,
                settlements: [...(sale.settlements || []), ...(sale.settlement ? [sale.settlement] : []), settlementData],
                settlement: undefined,
                downPayment: sale.downPayment ? {
                    ...sale.downPayment,
                    remaining: newRemaining,
                    enabled: !isComplete
                } : {
                    enabled: !isComplete,
                    remaining: newRemaining,
                    amount: 0
                },
                paymentStatus: isComplete ? 'complete' : 'partial'
            });

            // 1. تحديث المبيعات في sales
            const allSales = storageOptimizer.get('sales', JSON.parse(localStorage.getItem('sales') || '[]'));
            const updatedSales = allSales.map(s => {
                if (String(s.id) === String(invId) && isSameInvoiceTransaction(s, invoiceToSettle)) {
                    return updateInvoiceData(s);
                }
                return s;
            });
            storageOptimizer.setImmediate('sales', updatedSales);
            localStorage.setItem('sales', JSON.stringify(updatedSales));

            // 2. تحديث الوردية النشطة
            if (activeShift) {
                if (Array.isArray(activeShift.sales)) {
                    activeShift.sales = activeShift.sales.map(s => {
                        if (String(s.id) === String(invId) && isSameInvoiceTransaction(s, invoiceToSettle)) {
                            return updateInvoiceData(s);
                        }
                        return s;
                    });
                }
                // تسجيل السداد في customerSettlements للوردية
                const shiftSettlement = {
                    id: 'INV-STL-' + Date.now(),
                    invoiceId: invId,
                    customerId: customer?.id,
                    customerName: customer?.name,
                    customerPhone: customer?.phone,
                    amount: amount,
                    method: invoiceSettleMethod === 'cash' ? 'نقدي' : invoiceSettleMethod === 'wallet' ? 'محفظة إلكترونية' : 'انستا باي',
                    timestamp: new Date().toISOString(),
                    type: 'invoice_settlement'
                };
                activeShift.customerSettlements = [...(activeShift.customerSettlements || []), shiftSettlement];
                storageOptimizer.setImmediate('activeShift', activeShift);
                localStorage.setItem('activeShift', JSON.stringify(activeShift));
            }

            // 3. تحديث مديونية العميل في customers
            const customersData = JSON.parse(localStorage.getItem('customers') || '[]');
            const cIndex = customersData.findIndex(c => isSameCustomer(c, customer));

            if (cIndex !== -1) {
                const newDebt = Math.max(0, safeMath.subtract(customersData[cIndex].debt || 0, amount));
                customersData[cIndex].debt = newDebt;
                localStorage.setItem('customers', JSON.stringify(customersData));
                databaseManager.update('customers', customersData[cIndex]).catch(() => {});
                setCustomer(prev => ({ ...prev, ...customersData[cIndex], debt: newDebt }));
                try { publish(EVENTS.CUSTOMERS_CHANGED, { type: 'update', customer: customersData[cIndex], customers: customersData }); } catch (_) {}
            }

            // تحديث فواتير المشتريات في واجهة المستخدم فوراً
            setPurchaseInvoices(prev => prev.map(s => {
                if (String(s.id) === String(invId) && isSameInvoiceTransaction(s, invoiceToSettle)) {
                    return updateInvoiceData(s);
                }
                return s;
            }));
            setInvoices(prev => prev.map(s => {
                if (String(s.id) === String(invId) && isSameInvoiceTransaction(s, invoiceToSettle)) {
                    return updateInvoiceData(s);
                }
                return s;
            }));

            // 4. تحديث الشفتات السابقة إذا كانت الفاتورة فيها
            try {
                const shifts = JSON.parse(localStorage.getItem('shifts') || '[]');
                let shiftsModified = false;
                const updatedShifts = shifts.map(shift => {
                    const saleIdx = (shift.sales || []).findIndex(s => String(s.id) === String(invId) && isSameInvoiceTransaction(s, invoiceToSettle));
                    if (saleIdx !== -1) {
                        shift.sales[saleIdx] = updateInvoiceData(shift.sales[saleIdx]);
                        shiftsModified = true;
                    }
                    return shift;
                });
                if (shiftsModified) {
                    localStorage.setItem('shifts', JSON.stringify(updatedShifts));
                }
            } catch (_) {}

            // 5. تحديث IndexedDB
            const updatedSaleObj = updatedSales.find(s => String(s.id) === String(invId) && isSameInvoiceTransaction(s, invoiceToSettle));
            if (updatedSaleObj) {
                databaseManager.update('sales', updatedSaleObj).catch(() => {});
            }

            soundManager.play('save');
            setInvoiceToSettle(null);
            setInvoiceSettleAmount('');
            window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'sales' } }));
            window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'shift' } }));
            window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { type: 'customers' } }));
            try { publish(EVENTS.INVOICES_CHANGED, { type: 'settled', invoiceId: invId }); } catch (_) {}
            notifySuccess('تم سداد الفاتورة', `تم سداد مبلغ ${amount.toLocaleString('en-US')} ج.م للفاتورة #${invId} بنجاح! المتبقي: ${newRemaining.toLocaleString('en-US')} ج.م`);
            loadData();
        } catch (err) {
            console.error('Error settling invoice in CustomerDetails:', err);
            notifyError('خطأ في السداد', 'حدث خطأ أثناء سداد الفاتورة');
        }
    };

    const handlePrintInvoice = (invoice, options = {}) => {
        try {
            soundManager.play('click');
            const storeInfo = JSON.parse(localStorage.getItem('storeInfo') || '{}');
            const posSettings = JSON.parse(localStorage.getItem('pos-settings') || '{}');
            const showPreviousDebt = options.showPreviousDebt !== undefined
                ? options.showPreviousDebt
                : (invoice.showPreviousDebt !== undefined
                    ? invoice.showPreviousDebt
                    : (storeInfo.showPreviousDebtOnInvoice ?? posSettings.showPreviousDebtOnInvoice ?? true));

            thermalPrinter.printInvoice(invoice, { ...options, showPreviousDebt }).then((ok) => {
                if (!ok) {
                    printInvoiceBrowser(invoice, { ...options, showPreviousDebt });
                }
            }).catch(() => {
                printInvoiceBrowser(invoice, { ...options, showPreviousDebt });
            });
        } catch (_) {
            printInvoiceBrowser(invoice, options);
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
            const invoiceId = invoice.id;
            const logoSrc = storeInfo.logo || '';
            const currentDate = formatDate(invoice.date || invoice.timestamp || new Date());
            const paymentMethodText = invoice.paymentMethod === 'cash' ? '💵 نقدي' : invoice.paymentMethod === 'wallet' ? '📱 محفظة إلكترونية' : invoice.paymentMethod === 'instapay' ? '💳 انستا باي' : invoice.paymentMethod === 'deferred' ? '⏳ آجل' : '💵 نقدي';
            const customerName = invoice.customer?.name || customer?.name || 'عميل نقدي';
            const customerPhone = invoice.customer?.phone || customer?.phone || 'غير محدد';
            const itemsArr = invoice.items || [];
            const subtotal = invoice.subtotal || 0;
            const total = invoice.total || 0;
            const discountAmount = invoice.discountAmount || 0;
            const taxAmount = invoice.taxAmount || 0;
            const remainingAmount = invoice.downPayment?.remaining || 0;
            const addedItemsAmount = Number(invoice.addedItemsAmount || 0);
            const addedItemsPaidCash = Number(invoice.addedItemsPaidCash || 0);

            const invoiceUnpaidAmount = getInvoiceRemainingAmount(invoice);

            let previousDebt = 0;
            let newTotalDebt = 0;
            if (invoice.customerPreviousDebt !== undefined) {
                previousDebt = parseFloat(invoice.customerPreviousDebt || 0);
                newTotalDebt = parseFloat(invoice.customerNewTotalDebt || 0);
            } else {
                const currentTotalDebt = parseFloat(customer?.debt || 0);
                newTotalDebt = currentTotalDebt;
                previousDebt = Math.max(0, safeMath.subtract(currentTotalDebt, invoiceUnpaidAmount));
            }

            const pf = getInvoicePrintFontSizes();

            const printContent = `
              <!DOCTYPE html>
              <html dir="rtl" lang="ar">
              <head>
                <meta charset="UTF-8">
                <title>فاتورة بيع - ${invoiceId}</title>
                <link href="https://fonts.googleapis.com/css2?family=Almarai:wght@300;400;700;800&display=swap" rel="stylesheet">
                <style>
                  @page { size: ${pf.pageSizeCss}; margin: 4mm 6mm; }
                  body { font-family: 'Almarai', Arial, sans-serif; color: #000; background-color: #fff; margin: 0; padding: 0; direction: rtl; font-size: ${pf.baseFont}px; font-weight: 800; line-height: 1.3; }
                  .invoice-box { max-width: 100%; margin: 0 auto; padding: 0; }
                  .header-table { width: 100%; border-collapse: collapse; margin-bottom: 6px; }
                  .header-table td { vertical-align: middle; border: none; padding: 0; }
                  .logo { max-height: 35px; width: auto; margin-bottom: 4px; }
                  .store-title { font-size: ${pf.storeTitleFont}px; font-weight: 900; color: #000; margin-bottom: 2px; }
                  .store-subtitle { font-size: ${pf.storeSubtitleFont}px; font-weight: 900; color: #000; }
                  .details-card { background-color: #fff; border: 1.5px solid #000; border-radius: 4px; padding: 5px 8px; box-sizing: border-box; margin-bottom: 8px; }
                  .products-table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
                  .products-table th { background-color: #000 !important; color: #fff !important; border: 1.5px solid #000; padding: 5px 6px; font-size: ${pf.tableHeaderFont}px; font-weight: 900; text-align: right; }
                  .products-table td { border: 1px solid #000; padding: 5px 6px; font-size: ${pf.productFont}px; font-weight: 900; color: #000; }
                  .products-table .product-name-text { font-size: ${pf.productNameFont}px; font-weight: 900; }
                  .text-center { text-align: center !important; }
                  .summary-table-container { width: 100%; margin-top: 6px; }
                  .summary-table { width: 280px; margin-right: auto; border-collapse: collapse; }
                  .summary-table td { padding: 3px 6px; font-size: ${pf.summaryFont}px; border: none; color: #000; font-weight: 900; }
                  .summary-table .label { color: #000; font-weight: 900; text-align: right; }
                  .summary-table .value { color: #000; font-weight: 900; text-align: left; }
                  .summary-table .total-row td { border-top: 1.5px solid #000; padding-top: 4px; font-size: ${pf.totalRowFont}px; font-weight: 900; }
                  .master-print-table { width: 100%; border-collapse: collapse; border: none; }
                  .master-print-table > thead { display: table-header-group; }
                  .master-print-table > tfoot { display: table-footer-group; }
                  .master-print-table > tbody { display: table-row-group; }
                  .master-print-table > thead > tr > td,
                  .master-print-table > tfoot > tr > td,
                  .master-print-table > tbody > tr > td { border: none; padding: 0; }
                  .page-running-header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1.5px solid #000; padding-bottom: 4px; margin-bottom: 6px; font-size: ${pf.baseFont}px; font-weight: 900; }
                  .page-running-footer { display: flex; justify-content: space-between; align-items: center; border-top: 1px dotted #000; padding-top: 3px; margin-top: 6px; font-size: ${pf.footerFont}px; font-weight: 900; color: #000; }
                  .invoice-badge { background-color: #000; color: #fff !important; padding: 2px 8px; border-radius: 3px; font-size: ${pf.summaryFont}px; font-weight: 900; }
                  .invoice-number-title { font-size: ${pf.invoiceNumberFont}px; font-weight: 900; color: #000; border: 1.5px solid #000; padding: 1px 12px; border-radius: 3px; background-color: #fff; }
                  .invoice-date-title { font-size: ${pf.baseFont}px; font-weight: 900; color: #000; }
                  .footer-section { margin-top: 10px; border-top: 1px dotted #000; padding-top: 6px; text-align: center; font-size: ${pf.footerFont}px; font-weight: 900; color: #000; }
                  .signatures { margin-top: 15px; display: flex; justify-content: space-between; align-items: flex-end; padding: 0 15px; }
                  .sig-box { text-align: center; width: 130px; font-size: ${pf.footerFont}px; color: #000; font-weight: 900; }
                  .sig-line { border-bottom: 1px dotted #000; margin-bottom: 4px; height: 15px; }
                  @media print {
                    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; color: #000 !important; }
                    * { color: #000 !important; font-weight: 900 !important; }
                    .products-table th,
                    .invoice-badge { background-color: #000 !important; color: #fff !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                    .master-print-table > thead { display: table-header-group !important; }
                    .master-print-table > tfoot { display: table-footer-group !important; }
                    .products-table tr { page-break-inside: avoid; }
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
                            <span class="invoice-badge">فاتورة بيع</span>
                            <span class="invoice-number-title">رقم الفاتورة: #${invoiceId}</span>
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
                        <div class="store-subtitle">إدارة: ${storeInfo.managerName || storeInfo.storeDescription || 'محمد أمين'}</div>
                        <div class="store-subtitle">هاتف: ${storeInfo.companyPhone || storeInfo.storePhone || '01017856684 | 01200054511 | 01125291815'}</div>
                        <div class="store-subtitle">العنوان: ${storeInfo.companyAddress || storeInfo.storeAddress || 'طريق القناطر - الحادثة بجوار ماركت سلسبيل'}</div>
                      </td>
                    </tr>
                  </table>

                  <div class="details-card">
                    <table style="width: 100%; border-collapse: collapse; border: none; font-size: ${pf.baseFont}px; line-height: 1.4;">
                      <tr style="border: none;">
                        <td style="border: none; padding: 2px 0; width: 45%;"><span style="color: #475569; font-weight: 800;">العميل:</span> <strong style="font-size: ${pf.customerNameFont}px;">${customerName}</strong></td>
                        <td style="border: none; padding: 2px 0; width: 25%;">${customerPhone && customerPhone !== 'غير محدد' ? `<span style="color: #475569; font-weight: 800;">الهاتف:</span> <strong>${customerPhone}</strong>` : ''}</td>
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
                                  <span style="display: inline-block; padding: 1px 5px; background-color: #e2e8f0; border: 1px dashed #000; border-radius: 3px; font-size: ${pf.badgeFont}px; font-weight: 900; color: #000;">
                                    + إضافة جديدة
                                  </span>
                                ` : ''}
                                ${isQtyInc ? `
                                  <span style="display: inline-block; padding: 1px 5px; background-color: #e2e8f0; border: 1px dashed #000; border-radius: 3px; font-size: ${pf.badgeFont}px; font-weight: 900; color: #000;">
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
                            <tr class="total-row">
                              <td class="label">إجمالي الفاتورة:</td>
                              <td class="value">${total.toLocaleString('en-US')} ج.م</td>
                            </tr>
                          `}
                          ${showPreviousDebt && (previousDebt > 0 || isDeferred) ? `
                            ${previousDebt > 0 ? `
                              <tr style="border-top: 1.5px solid #000; padding-top: 4px;">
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
                              <td class="label" style="color: #000;">إجمالي الحساب النهائي المستحق:</td>
                              <td class="value" style="color: #000; border-bottom: 2px double #000;">${newTotalDebt.toLocaleString('en-US')} ج.م</td>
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
                    <div style="text-align: center; font-size: 7.5px; font-weight: 800; color: #000; padding: 0 6px; align-self: flex-end; margin-bottom: 2px;">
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
            }
        } catch (err) {
            console.error('Error printing browser invoice from CustomerDetails:', err);
        }
    };

    if (!customer) {
        return (
            <div className="min-h-screen relative flex items-center justify-center pt-20">
                <div className="absolute inset-0 overflow-hidden">
                    <div className="absolute -top-40 -right-40 w-96 h-96 bg-blue-500 rounded-full mix-blend-multiply filter blur-3xl opacity-3 animate-float"></div>
                </div>
                <div className="text-slate-800 text-xl font-bold bg-white p-8 rounded-2xl shadow-xl text-center space-y-4">
                    <div>جاري تحميل بيانات العميل... أو العميل غير موجود.</div>
                    <button
                        onClick={() => navigate('/customers')}
                        className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold transition-colors cursor-pointer"
                    >
                        العودة لقائمة العملاء
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen relative overflow-hidden pb-10">
            {/* Background Animation */}
            <div className="absolute inset-0 overflow-hidden">
                <div className="absolute -top-40 -right-40 w-96 h-96 bg-blue-500 rounded-full mix-blend-multiply filter blur-3xl opacity-3 animate-float"></div>
                <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-purple-500 rounded-full mix-blend-multiply filter blur-3xl opacity-3 animate-float" style={{ animationDelay: '2s' }}></div>
            </div>

            <div className="relative z-10 p-4 md:p-6 lg:p-8 space-y-4 md:space-y-6">

                {/* Header Navigation */}
                <div className="flex items-center space-x-4 mb-4 rtl:space-x-reverse">
                    <button
                        onClick={() => navigate('/customers')}
                        className="flex items-center text-blue-500 hover:text-slate-800 transition-colors bg-white bg-opacity-80 shadow-sm px-4 py-2 rounded-xl font-bold"
                    >
                        <ArrowRight className="h-5 w-5 ml-2" />
                        العودة للعملاء
                    </button>
                </div>

                {/* Customer Info Hero Details */}
                <div className="bg-white bg-opacity-90 backdrop-blur-md rounded-2xl border border-white/20 shadow-xl p-6 md:p-8 flex flex-col md:flex-row justify-between items-start md:items-center space-y-4 md:space-y-0">
                    <div className="flex items-center">
                        <div className="w-16 h-16 bg-gradient-to-br from-blue-500 to-cyan-500 rounded-full flex items-center justify-center ml-4 shadow-lg border-4 border-white">
                            <User className="h-8 w-8 text-white" />
                        </div>
                        <div>
                            <div className="flex items-center gap-3 mb-2">
                                <h1 className="text-2xl font-bold text-slate-800">{customer.name}</h1>
                                <span className={`text-xs font-bold px-3 py-1 rounded-full shadow-sm ${
                                    customer.status === 'VIP' ? 'bg-gradient-to-r from-amber-200 to-yellow-400 text-amber-900' :
                                    customer.status === 'نشط' ? 'bg-gradient-to-r from-emerald-200 to-green-400 text-emerald-900' :
                                    'bg-gradient-to-r from-slate-200 to-gray-300 text-slate-700'
                                }`}>
                                    {customer.status || 'عادي'}
                                </span>
                            </div>
                            <div className="flex flex-wrap items-center text-sm gap-3">
                                <span className="flex items-center text-slate-600 bg-slate-50 px-3 py-1 rounded-full border border-slate-100">
                                    <Phone className="h-4 w-4 ml-1 text-blue-500" /> {customer.phone}
                                </span>
                                {customer.email && (
                                    <span className="flex items-center text-slate-600 bg-slate-50 px-3 py-1 rounded-full border border-slate-100">
                                        <Mail className="h-4 w-4 ml-1 text-purple-500" /> {customer.email}
                                    </span>
                                )}
                                <span className="flex items-center text-slate-600 bg-slate-50 px-3 py-1 rounded-full border border-slate-100">
                                    <Calendar className="h-4 w-4 ml-1 text-green-500" /> {customer.joinDate || '-'}
                                </span>
                            </div>
                        </div>
                    </div>
                    <div className="flex flex-col items-end gap-2">
                        {customer.debt > 0 ? (
                            <button
                                onClick={() => { soundManager.play('openWindow'); setShowSettlementModal(true); }}
                                className="bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-white flex items-center px-5 py-2.5 rounded-xl font-bold shadow-lg shadow-green-500/30 transition-all cursor-pointer"
                            >
                                <CreditCard className="h-5 w-5 ml-2" />
                                سداد مديونية للعميل
                            </button>
                        ) : (
                            <div className="flex items-center gap-1.5 bg-emerald-50 text-emerald-800 border border-emerald-200 px-4 py-2 rounded-xl text-xs font-bold shadow-xs">
                                <span>✓</span>
                                <span>الحساب خالص (لا توجد مديونية مستحقة)</span>
                            </div>
                        )}
                    </div>
                </div>

                {/* Stat Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-6">
                    <div className="bg-white bg-opacity-90 backdrop-blur-md rounded-2xl p-6 border border-white/20 shadow-xl flex flex-col items-center justify-center relative overflow-hidden group">
                        <div className="absolute inset-0 bg-blue-500 opacity-0 group-hover:opacity-5 transition-opacity duration-300"></div>
                        <ShoppingCart className="h-10 w-10 text-blue-500 mb-2 filter drop-shadow-sm" />
                        <p className="text-sm text-slate-500 font-bold">إجمالي المشتريات كقيمة</p>
                        <h3 className="text-2xl lg:text-3xl font-black text-slate-800 mt-1">{(customer.totalSpent || 0).toLocaleString('en-US')} ج.م</h3>
                    </div>
                    
                    <div className={`bg-white bg-opacity-90 backdrop-blur-md rounded-2xl p-6 border border-white/20 shadow-xl flex flex-col items-center justify-center relative overflow-hidden group ${(customer.debt || 0) > 0 ? 'ring-2 ring-red-400/50' : ''}`}>
                        <div className="absolute inset-0 bg-red-500 opacity-0 group-hover:opacity-5 transition-opacity duration-300"></div>
                        <DollarSign className={`h-10 w-10 mb-2 filter drop-shadow-sm ${(customer.debt || 0) > 0 ? 'text-red-500' : 'text-slate-400'}`} />
                        <p className="text-sm text-slate-500 font-bold">إجمالي المديونية (المتبقي)</p>
                        <h3 className={`text-2xl lg:text-3xl font-black mt-1 ${(customer.debt || 0) > 0 ? 'text-red-600' : 'text-slate-800'}`}>{(customer.debt || 0).toLocaleString('en-US')} ج.م</h3>
                    </div>
                    
                    <div className="bg-white bg-opacity-90 backdrop-blur-md rounded-2xl p-6 border border-white/20 shadow-xl flex flex-col items-center justify-center relative overflow-hidden group">
                        <div className="absolute inset-0 bg-purple-500 opacity-0 group-hover:opacity-5 transition-opacity duration-300"></div>
                        <FileText className="h-10 w-10 text-purple-500 mb-2 filter drop-shadow-sm" />
                        <p className="text-sm text-slate-500 font-bold">عدد فواتير المشتريات</p>
                        <h3 className="text-2xl lg:text-3xl font-black text-slate-800 mt-1">{purchaseInvoices.length} فاتورة</h3>
                        {returnInvoices.length > 0 && (
                            <span className="text-xs text-amber-700 font-bold mt-1 bg-amber-50 px-2.5 py-0.5 rounded-full border border-amber-200">
                                🔄 {returnInvoices.length} فاتورة مرتجع
                            </span>
                        )}
                    </div>
                </div>

                {/* Tabs Selector */}
                <div className="flex flex-wrap md:flex-nowrap border-b border-slate-200 bg-white bg-opacity-70 p-2 rounded-2xl backdrop-blur-md shadow-md gap-2">
                    <button
                        onClick={() => { soundManager.play('tab'); setActiveTab('invoices'); }}
                        className={`flex-1 py-3 px-5 rounded-xl font-bold text-sm transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer ${
                            activeTab === 'invoices'
                                ? 'bg-gradient-to-r from-blue-500 to-indigo-600 text-white shadow-md'
                                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-800'
                        }`}
                    >
                        <FileText className="h-5 w-5" />
                        <span>فواتير المشتريات ({purchaseInvoices.length})</span>
                    </button>
                    <button
                        onClick={() => { soundManager.play('tab'); setActiveTab('returns'); }}
                        className={`flex-1 py-3 px-5 rounded-xl font-bold text-sm transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer ${
                            activeTab === 'returns'
                                ? 'bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-md'
                                : 'text-slate-600 hover:bg-amber-50 hover:text-amber-800'
                        }`}
                    >
                        <RotateCcw className="h-5 w-5" />
                        <span>فواتير المرتجعات ({returnInvoices.length})</span>
                    </button>
                    <button
                        onClick={() => { soundManager.play('tab'); setActiveTab('payments'); }}
                        className={`flex-1 py-3 px-5 rounded-xl font-bold text-sm transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer ${
                            activeTab === 'payments'
                                ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-md'
                                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-800'
                        }`}
                    >
                        <Banknote className="h-5 w-5" />
                        <span>سجل السداد والمدفوعات ({payments.length})</span>
                    </button>
                </div>

                {/* Content Area */}
                {activeTab === 'invoices' && (
                    <div className="bg-white bg-opacity-90 backdrop-blur-md rounded-2xl border border-white/20 shadow-xl overflow-hidden">
                        <div className="p-5 bg-gradient-to-r from-slate-50 to-white border-b border-slate-100 flex justify-between items-center">
                            <h2 className="text-lg font-bold text-slate-800 flex items-center">
                                <FileText className="h-5 w-5 ml-2 text-blue-500" />
                                فواتير المشتريات ({purchaseInvoices.length})
                            </h2>
                            <button
                                type="button"
                                onClick={() => {
                                    soundManager.play('click');
                                    navigate('/pos', { state: { selectedCustomer: customer } });
                                }}
                                className="px-3.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold rounded-xl flex items-center gap-1.5 border border-blue-200 transition-all cursor-pointer shadow-xs"
                            >
                                <ShoppingCart className="w-3.5 h-3.5" />
                                <span>فاتورة بيع جديدة</span>
                            </button>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-right border-collapse">
                                <thead>
                                    <tr className="bg-slate-50/80 border-b border-slate-200">
                                        <th className="px-4 py-4 text-slate-600 font-bold text-sm">رقم الفاتورة</th>
                                        <th className="px-4 py-4 text-slate-600 font-bold text-sm">التاريخ والوقت</th>
                                        <th className="px-4 py-4 text-slate-600 font-bold text-sm">طريقة الدفع</th>
                                        <th className="px-4 py-4 text-slate-600 font-bold text-sm">حالة الدفع</th>
                                        <th className="px-4 py-4 text-slate-600 font-bold text-sm">قيمة الفاتورة</th>
                                        <th className="px-4 py-4 text-slate-600 font-bold text-sm">المتبقي (مديونية)</th>
                                        <th className="px-4 py-4 text-slate-600 font-bold text-sm text-center">أصناف الفاتورة</th>
                                        <th className="px-4 py-4 text-slate-600 font-bold text-sm text-center">الإجراءات</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {purchaseInvoices.length === 0 ? (
                                        <tr>
                                            <td colSpan="8" className="px-6 py-12 text-center">
                                                <div className="max-w-md mx-auto space-y-3">
                                                    <div className="w-12 h-12 bg-blue-100 text-blue-600 rounded-2xl flex items-center justify-center mx-auto shadow-xs">
                                                        <ShoppingCart className="w-6 h-6" />
                                                    </div>
                                                    <h4 className="text-base font-bold text-slate-800">
                                                        لا توجد فواتير أو مشتريات مسجلة لهذا العميل حتى الآن
                                                    </h4>
                                                    <p className="text-xs text-slate-500 leading-relaxed">
                                                        العميل مسجل في النظام ولكن لم يتم إصدار أي فواتير بيع سابقة له بعد. يمكنك بدء عملية بيع جديدة له بنقطة البيع.
                                                    </p>
                                                    <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                soundManager.play('click');
                                                                navigate('/pos', { state: { selectedCustomer: customer } });
                                                            }}
                                                            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all shadow-sm cursor-pointer"
                                                        >
                                                            <ShoppingCart className="w-4 h-4" />
                                                            <span>إنشاء فاتورة بيع جديدة للعميل</span>
                                                        </button>
                                                    </div>
                                                </div>
                                            </td>
                                        </tr>
                                    ) : (
                                        purchaseInvoices.map((inv, idx) => {
                                            const invRemaining = getInvoiceRemainingAmount(inv);
                                            const isExpanded = expandedInvoiceId === inv.id;

                                            return (
                                                <React.Fragment key={inv.id || idx}>
                                                    <tr className={`transition-colors ${isExpanded ? 'bg-blue-50/50' : 'hover:bg-blue-50/30'}`}>
                                                        <td className="px-4 py-4 font-mono font-bold text-sm">
                                                            <div className="flex items-center gap-1.5">
                                                                <span className="text-slate-800 font-black">#{inv.id}</span>
                                                                {inv.hasReturns && (
                                                                    <span className="inline-block bg-amber-100 text-amber-800 border border-amber-200 text-[10px] px-1.5 py-0.5 rounded font-bold">
                                                                        (مسترجع {inv.returnedTotal || 0} ج.م)
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="px-4 py-4 text-slate-500 text-xs font-medium">{formatDate(inv.date || inv.timestamp)}</td>
                                                        <td className="px-4 py-4 text-slate-700 text-sm font-semibold">
                                                            {inv.paymentMethod === 'cash' ? 'نقدي' : inv.paymentMethod === 'deferred' ? 'آجل' : inv.paymentMethod === 'wallet' ? 'محفظة' : 'انستا باي'}
                                                            {inv.downPayment?.enabled && invRemaining > 0 && (
                                                                <span className="mr-2 inline-block bg-yellow-100 text-yellow-800 text-[10px] px-2 py-0.5 rounded-full font-bold">
                                                                    متبقي عربون
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-4 text-slate-700 text-sm">
                                                            <span className={`text-xs font-bold px-2 py-1 rounded ${
                                                                inv.paymentStatus === 'complete' || invRemaining === 0 ? 'bg-emerald-100 text-emerald-700' :
                                                                inv.paymentStatus === 'partial' ? 'bg-yellow-100 text-yellow-700' :
                                                                'bg-red-100 text-red-700'
                                                            }`}>
                                                                {inv.paymentStatus === 'complete' || invRemaining === 0 ? 'مكتمل' : inv.paymentStatus === 'partial' ? 'جزئي' : 'معلق'}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-4 font-extrabold text-sm text-blue-600">
                                                            {(inv.total || 0).toLocaleString('en-US')} ج.م
                                                            {Number(inv.returnedTotal || 0) > 0 && (
                                                                <div className="text-[11px] text-amber-600 font-bold mt-0.5">
                                                                    (الصافي: {(inv.netTotal !== undefined ? Number(inv.netTotal) : Math.max(0, safeMath.subtract(inv.total, inv.returnedTotal))).toLocaleString('en-US')} ج.م)
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-4 text-sm font-bold">
                                                            {invRemaining > 0 ? (
                                                                <span className="inline-block bg-red-100 text-red-700 border border-red-200 px-2.5 py-1 rounded-lg text-xs font-extrabold">
                                                                    {invRemaining.toLocaleString('en-US')} ج.م
                                                                </span>
                                                            ) : (
                                                                <span className="inline-block bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-lg text-xs font-bold">
                                                                    خالص (مسدد)
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-4 text-center">
                                                            <button
                                                                onClick={() => setExpandedInvoiceId(isExpanded ? null : inv.id)}
                                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all inline-flex items-center justify-center gap-1 cursor-pointer border ${
                                                                    isExpanded 
                                                                        ? 'bg-blue-600 text-white border-blue-600 shadow-sm' 
                                                                        : 'bg-slate-50 hover:bg-blue-50 text-slate-700 border-slate-200'
                                                                }`}
                                                                title="عرض المنتجات المشتراة في هذه الفاتورة"
                                                            >
                                                                <Package className="h-3.5 w-3.5" />
                                                                <span>{(inv.items || []).length} صنف</span>
                                                                {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                                            </button>
                                                        </td>
                                                        <td className="px-4 py-4">
                                                            <div className="flex gap-2 justify-center items-center">
                                                                <button
                                                                    onClick={() => {
                                                                        navigate('/reports', { state: { openInvoiceId: inv.id, targetInvoice: inv, from: `/customers/${id}` } });
                                                                    }}
                                                                    className="px-3 py-2 bg-blue-50 text-blue-600 border border-blue-200 hover:bg-blue-100 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-all duration-200 shadow-xs"
                                                                    title="عرض وتعديل تفاصيل الفاتورة"
                                                                >
                                                                    <Eye className="h-4 w-4" />
                                                                    <span>عرض وتعديل</span>
                                                                </button>

                                                                {/* زر سداد المتبقي - يظهر فقط إذا كان هناك متبقي */}
                                                                {invRemaining > 0 && (
                                                                    <button
                                                                        onClick={() => handleOpenInvoiceSettlement(inv)}
                                                                        className="px-3 py-2 bg-green-50 text-green-600 border border-green-200 rounded-xl text-xs font-bold hover:bg-green-100 cursor-pointer flex items-center gap-1.5 transition-all duration-200 shadow-xs"
                                                                        title="سداد المتبقي من الفاتورة مباشرة"
                                                                    >
                                                                        <Banknote className="h-4 w-4" />
                                                                        <span>سداد</span>
                                                                    </button>
                                                                )}

                                                                {/* زر عمل مرتجع من الفاتورة */}
                                                                <button
                                                                    onClick={() => {
                                                                        navigate('/reports', { state: { returnInvoiceId: inv.id, targetInvoice: inv, from: `/customers/${id}` } });
                                                                    }}
                                                                    className="p-2.5 bg-amber-50 text-amber-600 border border-amber-200 rounded-xl hover:bg-amber-100 hover:text-amber-700 cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center transition-all duration-200"
                                                                    title="عمل فاتورة مرتجع من هذه الفاتورة"
                                                                >
                                                                    <RotateCcw className="h-4 w-4" />
                                                                </button>

                                                                {/* زر الطباعة */}
                                                                <button
                                                                    onClick={() => handlePrintInvoice(inv)}
                                                                    className="p-2.5 bg-slate-50 text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-100 cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center transition-all duration-200"
                                                                    title="طباعة الفاتورة"
                                                                >
                                                                    <Printer className="h-4 w-4" />
                                                                </button>

                                                                {/* زر إرسال واتساب */}
                                                                <button
                                                                    onClick={() => {
                                                                        const sInfo = (() => { try { return JSON.parse(localStorage.getItem('storeInfo') || '{}'); } catch (_) { return {}; } })();
                                                                        sendWhatsAppInvoice(inv, {
                                                                            notifySuccess: (msg) => notifySuccess('واتساب', msg),
                                                                            notifyError: (msg) => notifyError('خطأ واتساب', msg),
                                                                            storeInfo: sInfo
                                                                        });
                                                                    }}
                                                                    className="p-2.5 bg-emerald-50 text-emerald-600 border border-emerald-200 rounded-xl hover:bg-emerald-100 hover:text-emerald-700 cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center transition-all duration-200"
                                                                    title="إرسال الفاتورة عبر واتساب"
                                                                >
                                                                    <WhatsAppIcon className="h-4 w-4 fill-current text-[#25D366]" />
                                                                </button>

                                                                {/* زر الحذف */}
                                                                <button
                                                                    onClick={() => {
                                                                        navigate('/reports', { state: { deleteInvoiceId: inv.id, from: `/customers/${id}` } });
                                                                    }}
                                                                    className="p-2.5 bg-red-50 text-red-600 border border-red-200 rounded-xl hover:bg-red-100 cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center transition-all duration-200"
                                                                    title="حذف الفاتورة"
                                                                >
                                                                    <Trash2 className="h-4 w-4" />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>

                                                    {/* تفاصيل أصناف الفاتورة عند النقر على عرض الأصناف */}
                                                    {isExpanded && (
                                                        <tr className="bg-slate-50/90 border-b border-blue-100">
                                                            <td colSpan="8" className="p-4">
                                                                <div className="bg-white rounded-xl border border-blue-200 p-4 shadow-sm">
                                                                    <div className="flex justify-between items-center mb-3 border-b pb-2">
                                                                        <h5 className="font-bold text-xs text-slate-800 flex items-center gap-2">
                                                                            <Package className="h-4 w-4 text-blue-600" />
                                                                            قائمة الأصناف المشتراة في الفاتورة #{inv.id}
                                                                        </h5>
                                                                        <span className="text-xs text-slate-500 font-semibold">
                                                                            عدد الأصناف: {(inv.items || []).length} صنف
                                                                        </span>
                                                                    </div>
                                                                    <table className="w-full text-right text-xs">
                                                                        <thead className="bg-slate-100/70 text-slate-600 font-bold border-b border-slate-200">
                                                                            <tr>
                                                                                <th className="p-2.5">#</th>
                                                                                <th className="p-2.5">اسم الصنف / المنتج</th>
                                                                                <th className="p-2.5 text-center">الكمية</th>
                                                                                <th className="p-2.5 text-center">سعر الوحدة</th>
                                                                                <th className="p-2.5 text-center">الخصم</th>
                                                                                <th className="p-2.5 text-center">الإجمالي بعد الخصم</th>
                                                                            </tr>
                                                                        </thead>
                                                                        <tbody className="divide-y divide-slate-100">
                                                                            {(inv.items || []).map((item, itmIdx) => {
                                                                                const itemPrice = Number(item.price || 0);
                                                                                const itemQty = Number(item.quantity || 0);
                                                                                const itemRetQty = Number(item.returnedQuantity || 0);
                                                                                const itemNetQty = Math.max(0, safeMath.subtract(itemQty, itemRetQty));
                                                                                const itemDisc = Number(item.itemDiscount || item.discount || 0);
                                                                                const effectiveQty = itemRetQty > 0 ? itemNetQty : itemQty;
                                                                                const itemGross = safeMath.multiply(itemPrice, effectiveQty);
                                                                                const itemTotal = safeMath.subtract(itemGross, safeMath.calculatePercentage(itemGross, itemDisc));
                                                                                return (
                                                                                    <tr key={itmIdx} className="hover:bg-blue-50/30">
                                                                                        <td className="p-2.5 text-slate-400 font-mono">{itmIdx + 1}</td>
                                                                                        <td className="p-2.5 font-bold text-slate-800">
                                                                                            <div className="flex items-center gap-2 flex-wrap">
                                                                                                <span>{item.name || 'منتج غير محدد'}</span>
                                                                                                {itemRetQty > 0 && (
                                                                                                    <span className="text-[10px] bg-red-100 text-red-700 font-bold px-2 py-0.5 rounded-full border border-red-200">
                                                                                                        مسترجع {itemRetQty}
                                                                                                    </span>
                                                                                                )}
                                                                                            </div>
                                                                                        </td>
                                                                                        <td className="p-2.5 text-center font-bold text-blue-600">
                                                                                            {itemRetQty > 0 ? (
                                                                                                <span>{itemNetQty} <span className="text-[10px] text-slate-400 line-through">({itemQty})</span></span>
                                                                                            ) : (
                                                                                                <span>{itemQty}</span>
                                                                                            )}
                                                                                        </td>
                                                                                        <td className="p-2.5 text-center font-medium">{itemPrice.toLocaleString('en-US')} ج.م</td>
                                                                                        <td className="p-2.5 text-center font-bold text-orange-600">
                                                                                            {itemDisc > 0 ? `${itemDisc}%` : '-'}
                                                                                        </td>
                                                                                        <td className="p-2.5 text-center font-extrabold text-slate-900">{itemTotal.toLocaleString('en-US')} ج.م</td>
                                                                                    </tr>
                                                                                );
                                                                            })}
                                                                        </tbody>
                                                                    </table>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Return Invoices Tab */}
                {activeTab === 'returns' && (
                    <div className="bg-white bg-opacity-90 backdrop-blur-md rounded-2xl border border-white/20 shadow-xl overflow-hidden">
                        <div className="p-5 bg-gradient-to-r from-amber-50 to-orange-50/50 border-b border-amber-100 flex justify-between items-center">
                            <h2 className="text-lg font-bold text-amber-900 flex items-center">
                                <RotateCcw className="h-5 w-5 ml-2 text-amber-600" />
                                فواتير المرتجعات ({returnInvoices.length})
                            </h2>
                            {returnInvoices.length > 0 && (
                                <div className="text-xs font-bold text-amber-800 bg-amber-100/80 px-3 py-1 rounded-full border border-amber-200 shadow-xs">
                                    إجمالي قيمة المرتجعات: -{returnInvoices.reduce((s, inv) => s + (Number(inv.total) || 0), 0).toLocaleString('en-US')} ج.م
                                </div>
                            )}
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-right border-collapse">
                                <thead>
                                    <tr className="bg-amber-50/60 border-b border-amber-200/80 text-amber-900">
                                        <th className="px-4 py-4 font-bold text-sm">رقم فاتورة المرتجع</th>
                                        <th className="px-4 py-4 font-bold text-sm">الفاتورة الأصلية</th>
                                        <th className="px-4 py-4 font-bold text-sm">التاريخ والوقت</th>
                                        <th className="px-4 py-4 font-bold text-sm">طريقة الرد والتسوية</th>
                                        <th className="px-4 py-4 font-bold text-sm">قيمة المرتجع</th>
                                        <th className="px-4 py-4 font-bold text-sm text-center">الأصناف المرتجعة</th>
                                        <th className="px-4 py-4 font-bold text-sm text-center">الإجراءات</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {returnInvoices.length === 0 ? (
                                        <tr>
                                            <td colSpan="7" className="px-6 py-12 text-center">
                                                <div className="max-w-md mx-auto space-y-3">
                                                    <div className="w-12 h-12 bg-amber-100 text-amber-600 rounded-2xl flex items-center justify-center mx-auto shadow-xs">
                                                        <RotateCcw className="w-6 h-6" />
                                                    </div>
                                                    <h4 className="text-base font-bold text-slate-800">
                                                        لا توجد أي فواتير مرتجعات لهذا العميل
                                                    </h4>
                                                    <p className="text-xs text-slate-500 leading-relaxed">
                                                        كافة مشتريات العميل مسجلة بشكل نظامي ولم يتم إجراء أي مرتجع بضاعة له حتى الآن.
                                                    </p>
                                                </div>
                                            </td>
                                        </tr>
                                    ) : (
                                        returnInvoices.map((inv, idx) => {
                                            const isExpanded = expandedReturnId === inv.id;
                                            const isDebtReduction = (inv.debtDeducted !== undefined && Number(inv.debtDeducted) > 0)
                                                || inv.refundMethod === 'debt_reduction'
                                                || inv.paymentMethod === 'debt_reduction'
                                                || /حساب|مديونية|debt/i.test(String(inv.settlementMethod || ''));
                                            
                                            return (
                                                <React.Fragment key={inv.id || idx}>
                                                    <tr className={`transition-colors ${isExpanded ? 'bg-amber-50/60' : 'hover:bg-amber-50/30'}`}>
                                                        <td className="px-4 py-4 font-mono font-bold text-sm">
                                                            <span className="inline-block bg-amber-100 text-amber-900 border border-amber-300 px-2.5 py-1 rounded-lg text-xs font-black shadow-xs">
                                                                🔄 #{inv.id}
                                                            </span>
                                                        </td>
                                                        <td className="px-4 py-4 text-sm font-bold">
                                                            {inv.refInvoiceId ? (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        const target = purchaseInvoices.find(p => String(p.id) === String(inv.refInvoiceId));
                                                                        if (target) {
                                                                            setActiveTab('invoices');
                                                                            setExpandedInvoiceId(target.id);
                                                                        } else {
                                                                            navigate('/reports', { state: { openInvoiceId: inv.refInvoiceId, from: `/customers/${id}` } });
                                                                        }
                                                                    }}
                                                                    className="inline-flex items-center gap-1 text-blue-600 hover:text-blue-800 hover:underline font-mono cursor-pointer"
                                                                    title="عرض الفاتورة الأصلية المسترجع منها"
                                                                >
                                                                    <FileText className="w-3.5 h-3.5" />
                                                                    <span>#{inv.refInvoiceId}</span>
                                                                </button>
                                                            ) : (
                                                                <span className="text-slate-400 text-xs font-semibold">مرتجع مباشر</span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-4 text-slate-500 text-xs font-medium">
                                                            {formatDate(inv.date || inv.timestamp)}
                                                        </td>
                                                        <td className="px-4 py-4 text-sm">
                                                            {isDebtReduction ? (
                                                                <span className="inline-flex items-center gap-1 bg-purple-50 text-purple-700 border border-purple-200 px-2.5 py-1 rounded-lg text-xs font-bold">
                                                                    <span>💳</span>
                                                                    <span>خصم من حساب العميل (تخفيض مديونية)</span>
                                                                </span>
                                                            ) : (
                                                                <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-1 rounded-lg text-xs font-bold">
                                                                    <span>💵</span>
                                                                    <span>رد نقدي كاش للعميل</span>
                                                                </span>
                                                            )}
                                                        </td>
                                                        <td className="px-4 py-4 font-black text-sm text-amber-700">
                                                            -{(inv.total || 0).toLocaleString('en-US')} ج.م
                                                        </td>
                                                        <td className="px-4 py-4 text-center">
                                                            <button
                                                                onClick={() => setExpandedReturnId(isExpanded ? null : inv.id)}
                                                                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all inline-flex items-center justify-center gap-1 cursor-pointer border ${
                                                                    isExpanded 
                                                                        ? 'bg-amber-600 text-white border-amber-600 shadow-sm' 
                                                                        : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-200'
                                                                }`}
                                                                title="عرض الأصناف المرتجعة"
                                                            >
                                                                <Package className="h-3.5 w-3.5" />
                                                                <span>{(inv.items || []).length} صنف مرتجع</span>
                                                                {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                                            </button>
                                                        </td>
                                                        <td className="px-4 py-4">
                                                            <div className="flex gap-2 justify-center items-center">
                                                                {/* زر عرض تفاصيل المرتجع */}
                                                                <button
                                                                    onClick={() => {
                                                                        navigate('/reports', { state: { openInvoiceId: inv.id, targetInvoice: inv, from: `/customers/${id}` } });
                                                                    }}
                                                                    className="px-3 py-2 bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 rounded-xl text-xs font-bold cursor-pointer flex items-center gap-1.5 transition-all duration-200 shadow-xs"
                                                                    title="عرض تفاصيل فاتورة المرتجع"
                                                                >
                                                                    <Eye className="h-4 w-4" />
                                                                    <span>عرض المرتجع</span>
                                                                </button>

                                                                {/* زر طباعة إيصال المرتجع */}
                                                                <button
                                                                    onClick={() => handlePrintInvoice(inv)}
                                                                    className="p-2.5 bg-slate-50 text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-100 cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center transition-all duration-200"
                                                                    title="طباعة إيصال المرتجع"
                                                                >
                                                                    <Printer className="h-4 w-4" />
                                                                </button>

                                                                {/* زر إرسال واتساب */}
                                                                <button
                                                                    onClick={() => {
                                                                        const sInfo = (() => { try { return JSON.parse(localStorage.getItem('storeInfo') || '{}'); } catch (_) { return {}; } })();
                                                                        sendWhatsAppInvoice(inv, {
                                                                            notifySuccess: (msg) => notifySuccess('واتساب', msg),
                                                                            notifyError: (msg) => notifyError('خطأ واتساب', msg),
                                                                            storeInfo: sInfo
                                                                        });
                                                                    }}
                                                                    className="p-2.5 bg-emerald-50 text-emerald-600 border border-emerald-200 rounded-xl hover:bg-emerald-100 hover:text-emerald-700 cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center transition-all duration-200"
                                                                    title="إرسال إشعار المرتجع عبر واتساب"
                                                                >
                                                                    <WhatsAppIcon className="h-4 w-4 fill-current text-[#25D366]" />
                                                                </button>

                                                                {/* زر حذف المرتجع */}
                                                                <button
                                                                    onClick={() => {
                                                                        navigate('/reports', { state: { deleteInvoiceId: inv.id, from: `/customers/${id}` } });
                                                                    }}
                                                                    className="p-2.5 bg-red-50 text-red-600 border border-red-200 rounded-xl hover:bg-red-100 cursor-pointer min-w-[38px] min-h-[38px] flex items-center justify-center transition-all duration-200"
                                                                    title="حذف فاتورة المرتجع"
                                                                >
                                                                    <Trash2 className="h-4 w-4" />
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>

                                                    {/* تفاصيل أصناف المرتجع المنسدلة */}
                                                    {isExpanded && (
                                                        <tr className="bg-amber-50/50 border-b border-amber-200">
                                                            <td colSpan="7" className="p-4">
                                                                <div className="bg-white rounded-xl border border-amber-200 p-4 shadow-sm">
                                                                    <div className="flex justify-between items-center mb-3 border-b border-amber-100 pb-2">
                                                                        <h5 className="font-bold text-xs text-amber-900 flex items-center gap-2">
                                                                            <Package className="h-4 w-4 text-amber-600" />
                                                                            الأصناف المرتجعة في الفاتورة #{inv.id}
                                                                        </h5>
                                                                        <span className="text-xs text-slate-500 font-semibold">
                                                                            عدد الأصناف المرتجعة: {(inv.items || []).length} صنف
                                                                        </span>
                                                                    </div>
                                                                    <table className="w-full text-right text-xs">
                                                                        <thead className="bg-amber-50/80 text-amber-900 font-bold border-b border-amber-200">
                                                                            <tr>
                                                                                <th className="p-2.5">#</th>
                                                                                <th className="p-2.5">اسم الصنف المسترجع</th>
                                                                                <th className="p-2.5 text-center">الكمية المرتجعة</th>
                                                                                <th className="p-2.5 text-center">سعر الوحدة</th>
                                                                                <th className="p-2.5 text-center">إجمالي المرتجع</th>
                                                                            </tr>
                                                                        </thead>
                                                                        <tbody className="divide-y divide-slate-100">
                                                                            {(inv.items || []).map((item, itmIdx) => {
                                                                                const itemPrice = Number(item.price || 0);
                                                                                const itemQty = Number(item.quantity || item.returnedQuantity || 0);
                                                                                const itemTotal = safeMath.multiply(itemPrice, itemQty);
                                                                                return (
                                                                                    <tr key={itmIdx} className="hover:bg-amber-50/30">
                                                                                        <td className="p-2.5 text-slate-400 font-mono">{itmIdx + 1}</td>
                                                                                        <td className="p-2.5 font-bold text-slate-800">{item.name || 'منتج غير محدد'}</td>
                                                                                        <td className="p-2.5 text-center font-bold text-amber-700">{itemQty}</td>
                                                                                        <td className="p-2.5 text-center font-medium">{itemPrice.toLocaleString('en-US')} ج.م</td>
                                                                                        <td className="p-2.5 text-center font-black text-amber-800">{itemTotal.toLocaleString('en-US')} ج.م</td>
                                                                                    </tr>
                                                                                );
                                                                            })}
                                                                        </tbody>
                                                                    </table>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

                {/* Payments Tab */}
                {activeTab === 'payments' && (
                    <div className="bg-white bg-opacity-90 backdrop-blur-md rounded-2xl border border-white/20 shadow-xl overflow-hidden">
                        <div className="p-5 bg-gradient-to-r from-slate-50 to-white border-b border-slate-100 flex justify-between items-center">
                            <h2 className="text-lg font-bold text-slate-800 flex items-center">
                                <Banknote className="h-5 w-5 ml-2 text-blue-500" />
                                سجل السداد والمدفوعات
                            </h2>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full text-right border-collapse border-spacing-0">
                                <thead>
                                    <tr className="bg-slate-50/80 border-b border-slate-200">
                                        <th className="px-6 py-4 text-slate-600 font-bold text-sm">التاريخ والوقت</th>
                                        <th className="px-6 py-4 text-slate-600 font-bold text-sm">بيان الدفعة</th>
                                        <th className="px-6 py-4 text-slate-600 font-bold text-sm">طريقة الدفع</th>
                                        <th className="px-6 py-4 text-slate-600 font-bold text-sm">المبلغ المدفوع</th>
                                        <th className="px-6 py-4 text-slate-600 font-bold text-sm">ملاحظات</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100">
                                    {payments.length === 0 ? (
                                        <tr>
                                            <td colSpan="5" className="px-6 py-12 text-center text-slate-500 font-medium">لا توجد مدفوعات مسجلة لهذا العميل حتى الآن.</td>
                                        </tr>
                                    ) : (
                                        payments.map((pmt, idx) => (
                                            <tr key={idx} className="hover:bg-blue-50/30 transition-colors">
                                                <td className="px-6 py-4 text-slate-500 text-xs font-medium">
                                                    {formatDate(pmt.date)}
                                                </td>
                                                <td className="px-6 py-4 text-slate-800 text-sm font-semibold">
                                                    {pmt.description}
                                                </td>
                                                <td className="px-6 py-4 text-slate-700 text-sm font-semibold">
                                                    {pmt.method}
                                                </td>
                                                <td className="px-6 py-4 text-emerald-600 font-extrabold text-sm">
                                                    {(pmt.amount || 0).toLocaleString('en-US')} ج.م
                                                </td>
                                                <td className="px-6 py-4 text-slate-500 text-xs">
                                                    {pmt.notes || '-'}
                                                </td>
                                            </tr>
                                        ))
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}

            </div>

            {/* General Settle Debt Modal */}
            {showSettlementModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[9999]">
                    <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl">
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="text-xl font-bold text-slate-800">تسوية مديونية العميل</h3>
                        </div>
                        
                        <div className="bg-red-50 p-4 rounded-xl mb-6 border border-red-100">
                            <p className="text-red-600 text-sm mb-1 font-bold">إجمالي المديونية الحالية</p>
                            <p className="text-3xl font-black text-red-700">
                                {Number(customer.debt || 0).toLocaleString('en-US')} <span className="text-lg">ج.م</span>
                            </p>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm font-bold text-slate-700 mb-1">المبلغ المراد سداده <span className="text-red-500">*</span></label>
                                <input
                                    type="number"
                                    min="1"
                                    max={customer.debt || 0}
                                    value={settleAmount}
                                    onChange={(e) => setSettleAmount(e.target.value)}
                                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-lg font-bold focus:ring-2 focus:ring-blue-500 outline-none"
                                    placeholder="أدخل المبلغ..."
                                    autoFocus
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-bold text-slate-700 mb-1">طريقة الدفع</label>
                                <select
                                    value={settlementMethod}
                                    onChange={(e) => setSettlementMethod(e.target.value)}
                                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl font-semibold focus:ring-2 focus:ring-blue-500 outline-none"
                                >
                                    <option value="نقدي">نقدي</option>
                                    <option value="تحويل بنكي">تحويل بنكي</option>
                                    <option value="شيك">شيك</option>
                                    <option value="محفظة إلكترونية">محفظة إلكترونية</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-sm font-bold text-slate-700 mb-1">ملاحظات (اختياري)</label>
                                <textarea
                                    value={settlementNotes}
                                    onChange={(e) => setSettlementNotes(e.target.value)}
                                    className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
                                    placeholder="اكتب أي تفاصيل إضافية..."
                                    rows="2"
                                />
                            </div>
                        </div>

                        <div className="flex gap-3 mt-6">
                            <button
                                onClick={handleSettleDebt}
                                className="flex-1 bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-xl transition-colors shadow-lg shadow-green-200"
                            >
                                تأكيد السداد
                            </button>
                            <button
                                onClick={() => setShowSettlementModal(false)}
                                className="px-6 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors"
                            >
                                إلغاء
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Invoice Settlement Modal (سداد متبقي فاتورة محددة) */}
            {invoiceToSettle && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[9999] p-4">
                    <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl border border-slate-100">
                        <div className="flex justify-between items-center mb-5 pb-3 border-b border-slate-100">
                            <div>
                                <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                                    <Banknote className="h-6 w-6 text-emerald-600" />
                                    سداد متبقي الفاتورة #{invoiceToSettle.id}
                                </h3>
                                <p className="text-xs text-slate-500 mt-0.5">
                                    تاريخ الفاتورة: {formatDate(invoiceToSettle.date || invoiceToSettle.timestamp)}
                                </p>
                            </div>
                            <button
                                onClick={() => { soundManager.play('closeWindow'); setInvoiceToSettle(null); }}
                                className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                            >
                                <X className="h-5 w-5" />
                            </button>
                        </div>
                        
                        <div className="grid grid-cols-2 gap-3 mb-5">
                            <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-center">
                                <span className="text-xs text-slate-500 font-bold block mb-1">إجمالي الفاتورة</span>
                                <span className="text-lg font-black text-slate-800">
                                    {Number(invoiceToSettle.total || 0).toLocaleString('en-US')} <span className="text-xs">ج.م</span>
                                </span>
                            </div>
                            <div className="bg-amber-50 p-3 rounded-xl border border-amber-200 text-center">
                                <span className="text-xs text-amber-700 font-bold block mb-1">المتبقي حالياً</span>
                                <span className="text-lg font-black text-amber-800">
                                    {getInvoiceRemainingAmount(invoiceToSettle).toLocaleString('en-US')} <span className="text-xs">ج.م</span>
                                </span>
                            </div>
                        </div>

                        <div className="space-y-4">
                            <div>
                                <div className="flex justify-between items-center mb-1">
                                    <label className="text-sm font-bold text-slate-700">المبلغ المدفوع الآن <span className="text-red-500">*</span></label>
                                    <button
                                        type="button"
                                        onClick={() => setInvoiceSettleAmount(String(getInvoiceRemainingAmount(invoiceToSettle)))}
                                        className="text-xs text-emerald-600 hover:text-emerald-700 font-bold hover:underline cursor-pointer"
                                    >
                                        سداد كامل المتبقي
                                    </button>
                                </div>
                                <div className="relative">
                                    <input
                                        type="number"
                                        min="1"
                                        max={getInvoiceRemainingAmount(invoiceToSettle)}
                                        value={invoiceSettleAmount}
                                        onChange={(e) => setInvoiceSettleAmount(e.target.value)}
                                        className="w-full pr-4 pl-12 py-3 bg-slate-50 border border-slate-300 rounded-xl text-lg font-black text-slate-800 focus:ring-2 focus:ring-emerald-500 focus:bg-white outline-none transition-all"
                                        placeholder="0"
                                        autoFocus
                                    />
                                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">ج.م</span>
                                </div>
                            </div>

                            <div>
                                <label className="block text-sm font-bold text-slate-700 mb-2">طريقة الدفع</label>
                                <div className="grid grid-cols-3 gap-2">
                                    {[
                                        { id: 'cash', label: '💵 نقدي' },
                                        { id: 'wallet', label: '📱 محفظة' },
                                        { id: 'instapay', label: '💳 انستا باي' }
                                    ].map(m => (
                                        <button
                                            key={m.id}
                                            type="button"
                                            onClick={() => setInvoiceSettleMethod(m.id)}
                                            className={`py-2.5 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                                invoiceSettleMethod === m.id
                                                    ? 'bg-emerald-50 border-emerald-500 text-emerald-700 shadow-xs'
                                                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                                            }`}
                                        >
                                            {m.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <div className="flex flex-col gap-2 mt-6">
                            <div className="flex gap-2">
                                <button
                                    onClick={handleConfirmInvoiceSettlement}
                                    className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 rounded-xl transition-all shadow-md shadow-emerald-200 cursor-pointer flex items-center justify-center gap-2"
                                >
                                    <Banknote className="h-5 w-5" />
                                    <span>تأكيد السداد وحفظ</span>
                                </button>
                                <button
                                    onClick={() => { soundManager.play('closeWindow'); setInvoiceToSettle(null); }}
                                    className="px-5 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition-colors cursor-pointer"
                                >
                                    إلغاء
                                </button>
                            </div>
                            <button
                                type="button"
                                onClick={() => {
                                    const targetId = invoiceToSettle.id;
                                    setInvoiceToSettle(null);
                                    navigate('/reports', { state: { settleInvoiceId: targetId, from: `/customers/${id}` } });
                                }}
                                className="text-center text-xs text-blue-600 hover:text-blue-800 hover:underline font-semibold py-1 cursor-pointer"
                            >
                                أو إدارة الفاتورة في شاشة التقارير والمبيعات ↗
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CustomerDetails;
