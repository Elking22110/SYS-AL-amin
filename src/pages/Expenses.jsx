import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Search, Trash2, Edit, X, Filter, FileText, Check, DollarSign } from 'lucide-react';
import soundManager from '../utils/soundManager';
import { getCurrentDate, getLocalDateString } from '../utils/dateUtils';
import databaseManager from '../utils/database';
import syncManager from '../utils/syncManager.js';
import safeMath from '../utils/safeMath';
import { useNotifications } from '../components/NotificationSystem';
import { supabase, isKeysConfigured } from '../utils/supabaseClient';

const Expenses = () => {
    const [expenses, setExpenses] = useState([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterType, setFilterType] = useState('all'); // all, labor, general, other
    const [showAddModal, setShowAddModal] = useState(false);
    const { notifySuccess, notifyError } = useNotifications();

    // نموذج إضافة/تعديل مصروف
    const [formData, setFormData] = useState({
        id: null,
        type: 'labor', // labor, general, other
        amount: '',
        description: '',
        date: getLocalDateString(),
    });

    const expenseTypes = {
        labor: 'يوميات عمالة',
        general: 'مصروفات نثريات',
        other: 'مصروفات أخرى'
    };

    useEffect(() => {
        const loadExpenses = () => {
            try {
                const storedExpenses = JSON.parse(localStorage.getItem('expenses') || '[]');
                setExpenses(storedExpenses);
            } catch (error) {
                console.error("Error loading expenses:", error);
                setExpenses([]);
            }
        };

        loadExpenses();

        const handleSync = (e) => {
            const target = e?.detail?.table || e?.detail?.type || e?.key;
            if (!target || target === 'expenses') {
                loadExpenses();
            }
        };

        window.addEventListener('storage', handleSync);
        window.addEventListener('realtimeDataUpdate', handleSync);
        window.addEventListener('dataUpdated', handleSync);
        window.addEventListener('databaseSyncTrigger', handleSync);

        return () => {
            window.removeEventListener('storage', handleSync);
            window.removeEventListener('realtimeDataUpdate', handleSync);
            window.removeEventListener('dataUpdated', handleSync);
            window.removeEventListener('databaseSyncTrigger', handleSync);
        };
    }, []);

    const saveExpenses = (newExpenses) => {
        try {
            localStorage.setItem('expenses', JSON.stringify(newExpenses));
            setExpenses(newExpenses);
            // Notify other parts of the app if needed (e.g. Dashboard)
            window.dispatchEvent(new Event('storage'));
        } catch (error) {
            console.error("Error saving expenses:", error);
            notifyError('خطأ', 'حدث خطأ أثناء حفظ المصروفات');
        }
    };

    const handleInputChange = (e) => {
        const { name, value } = e.target;
        setFormData(prev => ({
            ...prev,
            [name]: value
        }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        soundManager.play('click');

        if (!formData.amount || Number(formData.amount) <= 0) {
            notifyError('تنبيه', 'برجاء إدخال مبلغ صحيح أكبر من الصفر');
            return;
        }

        if (!formData.description.trim()) {
            notifyError('تنبيه', 'برجاء إدخال بيان/وصف للمصروف');
            return;
        }

        const isNew = !formData.id;
        const targetIdStr = String(formData.id || Date.now());
        const nowIso = new Date().toISOString();

        const newExpense = {
            ...formData,
            amount: Number(formData.amount),
            id: targetIdStr,
            updated_at: nowIso,
            sync_status: 'pending'
        };
        if (isNew) {
            newExpense._isNewLocally = true;
            newExpense.created_at = nowIso;
        }

        let updatedExpenses;
        if (formData.id) {
            // وضع التعديل
            updatedExpenses = expenses.map(exp => String(exp.id) === targetIdStr ? newExpense : exp);
            notifySuccess('نجاح', 'تم تعديل المصروف بنجاح');
        } else {
            // إضافة جديدة
            updatedExpenses = [newExpense, ...expenses];
            notifySuccess('نجاح', 'تم تسجيل المصروف بنجاح');
        }

        // 1. التحديث الفوري في IndexedDB وحفظ LocalStorage
        await databaseManager.update('expenses', newExpense).catch(err => console.error('خطأ تسجيل المصروف في IDB:', err));
        saveExpenses(updatedExpenses);

        // 2. الكتابة المباشرة في سحابة Supabase
        if (isKeysConfigured && supabase) {
            try {
                const { error: expErr } = await supabase.from('expenses').upsert({
                    id: targetIdStr,
                    value: newExpense,
                    updated_at: nowIso
                });
                if (!expErr) {
                    newExpense.sync_status = 'synced';
                    delete newExpense._isNewLocally;
                    await databaseManager.update('expenses', newExpense);
                }
            } catch (err) {
                console.warn('⚠️ Direct cloud expense upsert warning:', err);
            }
        }

        // 3. المزامنة الفورية للسحابة (expenses من جداول JSONB المحلية)
        await syncManager.syncLocalStorageStore('expenses').catch(err => console.warn('مزامنة المصروف خلفياً:', err));

        closeModal();
    };

    const handleDelete = async (id) => {
        soundManager.play('delete');
        const targetIdStr = String(id);
        const nowIso = new Date().toISOString();
        if (window.confirm('هل أنت متأكد من حذف هذا المصروف؟')) {
            const updatedExpenses = expenses.filter(exp => String(exp.id) !== targetIdStr);
            
            // 1. تسجيل شاهد الحذف بالطابع الزمني وحذفه من IndexedDB والـ Outbox
            syncManager.addDeletedTombstone('expenses', targetIdStr, nowIso);
            await databaseManager.delete('expenses', targetIdStr).catch(() => {});
            await databaseManager.addOutboxOp({
                store_name: 'expenses',
                record_id: targetIdStr,
                operation_type: 'DELETE',
                payload: { id: targetIdStr }
            }).catch(() => {});
            saveExpenses(updatedExpenses);

            // 2. الحذف المباشر من Supabase Cloud
            if (isKeysConfigured && supabase) {
                try {
                    await supabase.from('expenses').delete().eq('id', targetIdStr);
                    await databaseManager.deletePhysical('expenses', targetIdStr);
                } catch (cloudErr) {
                    console.warn('⚠️ Direct cloud expense delete warning:', cloudErr);
                }
            }

            syncManager.syncLocalStorageStore('expenses').catch(err => console.warn('مزامنة حذف المصروف خلفياً:', err));

            notifySuccess('نجاح', 'تم حذف المصروف بنجاح');
        }
    };

    const openEditModal = (expense) => {
        soundManager.play('click');
        setFormData(expense);
        setShowAddModal(true);
    };

    const closeModal = () => {
        soundManager.play('closeWindow');
        setShowAddModal(false);
        setFormData({
            id: null,
            type: 'labor',
            amount: '',
            description: '',
            date: getLocalDateString(),
        });
    };

    // تصفية وبحث
    const filteredExpenses = useMemo(() => {
        const q = String(searchTerm || '').toLowerCase();
        return expenses.filter(exp => {
            if (!exp) return false;
            const matchesSearch = String(exp.description || '').toLowerCase().includes(q);
            const matchesType = filterType === 'all' || exp.type === filterType;
            return matchesSearch && matchesType;
        });
    }, [expenses, searchTerm, filterType]);

    // حساب الإجماليات
    const totals = useMemo(() => {
        return filteredExpenses.reduce((acc, curr) => {
            return safeMath.add(acc, curr.amount);
        }, 0);
    }, [filteredExpenses]);

    return (
        <div className="p-4 md:p-6 lg:p-8 animate-fadeIn h-full flex flex-col">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-800 flex items-center">
                        <DollarSign className="w-8 h-8 mr-3 text-purple-400" />
                        المصروفات اليومية والعمالة
                    </h1>
                    <p className="text-slate-500 mt-1">تتبع وإدارة مصاريف العمالة والمصروفات النثرية</p>
                </div>

                <button
                    onClick={() => { soundManager.play('click'); setShowAddModal(true); }}
                    className="bg-purple-600 hover:bg-purple-700 text-white font-bold px-6 py-2.5 rounded-lg flex items-center transition-colors shadow-lg shadow-purple-900/20 cursor-pointer"
                >
                    <Plus className="w-5 h-5 ml-2" />
                    إضافة مصروف جديد
                </button>
            </div>

            {/* لوحة الإحصائيات والبحث */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 mb-6">
                <div className="md:col-span-8 glass-card p-4 rounded-xl flex flex-col md:flex-row gap-4 items-center">
                    <div className="relative flex-1 w-full">
                        <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 w-5 h-5" />
                        <input
                            type="text"
                            placeholder="ابحث في المصروفات (بالبيان)..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full bg-white text-slate-800 rounded-lg pl-4 pr-10 py-2.5 border border-slate-300 focus:border-purple-500 focus:ring-1 focus:ring-purple-500 outline-none transition-all"
                        />
                    </div>
                    <div className="relative w-full md:w-48">
                        <Filter className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 w-5 h-5 pointer-events-none" />
                        <select
                            value={filterType}
                            onChange={(e) => setFilterType(e.target.value)}
                            className="w-full bg-white text-slate-800 rounded-lg pl-4 pr-10 py-2.5 border border-slate-300 outline-none appearance-none cursor-pointer"
                        >
                            <option value="all">كل المصروفات</option>
                            <option value="labor">يوميات عمالة</option>
                            <option value="general">نثريات</option>
                            <option value="other">أخرى</option>
                        </select>
                    </div>
                </div>

                <div className="md:col-span-4 glass-card p-4 rounded-xl bg-white border border-red-200 flex flex-col justify-center items-center shadow-sm">
                    <p className="text-sm font-semibold text-slate-600 mb-1">إجمالي المصروفات المعروضة</p>
                    <p className="text-3xl font-extrabold text-red-600">{Number(totals || 0).toLocaleString('en-US')} ج.م</p>
                </div>
            </div>

            {/* جدول المصروفات */}
            <div className="glass-card flex-1 overflow-hidden relative rounded-xl border border-slate-300/50">
                <div className="overflow-x-auto h-full custom-scrollbar">
                    <table className="w-full text-right text-sm">
                        <thead className="text-xs text-slate-500 uppercase bg-white/90 sticky top-0 z-10 backdrop-blur-sm">
                            <tr>
                                <th className="px-6 py-4 font-semibold">تاريخ المصروف</th>
                                <th className="px-6 py-4 font-semibold">بند المصروف</th>
                                <th className="px-6 py-4 font-semibold">المبلغ (ج.م)</th>
                                <th className="px-6 py-4 font-semibold w-2/5">البيان / الملاحظات</th>
                                <th className="px-6 py-4 font-semibold text-center">الإجراءات</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-700/50 text-slate-600">
                            {filteredExpenses.length > 0 ? (
                                filteredExpenses.map((expense) => (
                                    <tr key={expense.id} className="hover:bg-gray-700/30 transition-colors group">
                                        <td className="px-6 py-4 whitespace-nowrap">{expense.date}</td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <span className={`px-3 py-1 rounded-full text-xs font-bold ${expense.type === 'labor' ? 'bg-orange-500/20 text-orange-400 border border-orange-500/30' :
                                                expense.type === 'general' ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' :
                                                    'bg-gray-500/20 text-slate-500 border border-gray-500/30'
                                                }`}>
                                                {expenseTypes[expense.type]}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 whitespace-nowrap">
                                            <span className="font-bold text-red-600">{Number(expense.amount || 0).toLocaleString('en-US')}</span>
                                        </td>
                                        <td className="px-6 py-4 font-medium text-slate-800">{expense.description}</td>
                                        <td className="px-6 py-4 whitespace-nowrap text-center">
                                            <div className="flex justify-center gap-2">
                                                <button
                                                    onClick={() => openEditModal(expense)}
                                                    className="p-2 bg-blue-50 hover:bg-blue-600 rounded-lg text-blue-600 hover:text-white border border-blue-200 transition-colors cursor-pointer"
                                                    title="تعديل"
                                                >
                                                    <Edit className="w-4 h-4" />
                                                </button>
                                                <button
                                                    onClick={() => handleDelete(expense.id)}
                                                    className="p-2 bg-red-50 hover:bg-red-600 rounded-lg text-red-600 hover:text-white border border-red-200 transition-colors cursor-pointer"
                                                    title="حذف"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            ) : (
                                <tr>
                                    <td colSpan="5" className="px-6 py-12 text-center text-gray-500">
                                        <div className="flex flex-col items-center justify-center">
                                            <FileText className="w-12 h-12 mb-3 text-gray-600" />
                                            <p>لا توجد مصروفات مسجلة بهذا التصنيف.</p>
                                            {searchTerm && <p className="text-sm mt-1">جرب تغيير شروط البحث.</p>}
                                        </div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* نافذة إضافة/تعديل مصروف */}
            {showAddModal && (
                <div className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center z-50 p-4">
                    <div className="bg-slate-50 border border-slate-300 rounded-2xl p-6 w-full max-w-md shadow-2xl animate-scaleIn relative">
                        <button
                            onClick={closeModal}
                            className="absolute top-4 left-4 p-2 bg-white hover:bg-red-500 hover:text-slate-800 rounded-full text-slate-500 transition-colors"
                        >
                            <X className="w-4 h-4" />
                        </button>

                        <h2 className="text-xl font-bold text-slate-800 mb-6 pr-2 border-r-4 border-purple-500">
                            {formData.id ? 'تعديل المصروف' : 'تسجيل مصروف جديد'}
                        </h2>

                        <form onSubmit={handleSubmit} className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-slate-600 mb-1">بند المصروف <span className="text-red-500">*</span></label>
                                <select
                                    name="type"
                                    value={formData.type}
                                    onChange={handleInputChange}
                                    className="w-full bg-white text-slate-800 rounded-lg p-3 border border-slate-300 focus:border-purple-500 outline-none"
                                    required
                                >
                                    <option value="labor">يوميات عمالة</option>
                                    <option value="general">مصروفات نثريات</option>
                                    <option value="other">أخرى</option>
                                </select>
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-slate-600 mb-1">المبلغ (ج.م) <span className="text-red-500">*</span></label>
                                <input
                                    type="number"
                                    name="amount"
                                    min="0"
                                    step="any"
                                    value={formData.amount}
                                    onChange={handleInputChange}
                                    className="w-full bg-white text-slate-800 rounded-lg p-3 border border-slate-300 focus:border-purple-500 outline-none direction-ltr font-bold text-lg text-left"
                                    placeholder="0.00"
                                    required
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-slate-600 mb-1">التاريخ</label>
                                <input
                                    type="date"
                                    name="date"
                                    value={formData.date}
                                    onChange={handleInputChange}
                                    className="w-full bg-white text-slate-800 rounded-lg p-3 border border-slate-300 focus:border-purple-500 outline-none direction-ltr"
                                />
                            </div>

                            <div>
                                <label className="block text-sm font-medium text-slate-600 mb-1">البيان / الملاحظات <span className="text-red-500">*</span></label>
                                <textarea
                                    name="description"
                                    value={formData.description}
                                    onChange={handleInputChange}
                                    className="w-full bg-white text-slate-800 rounded-lg p-3 border border-slate-300 focus:border-purple-500 outline-none min-h-[100px] resize-y"
                                    placeholder="اكتب بيان المصروف هنا..."
                                    required
                                ></textarea>
                            </div>

                            <div className="pt-4 flex gap-3">
                                <button
                                    type="button"
                                    onClick={closeModal}
                                    className="flex-1 px-4 py-3 bg-white hover:bg-slate-200 text-slate-800 rounded-lg transition-colors font-medium border border-slate-300"
                                >
                                    إلغاء
                                </button>
                                <button
                                    type="submit"
                                    className="flex-2 px-4 py-3 bg-purple-600 hover:bg-purple-700 text-white rounded-lg transition-colors font-bold flex items-center justify-center flex-[2] cursor-pointer"
                                >
                                    <Check className="w-5 h-5 ml-2" />
                                    {formData.id ? 'حفظ التعديلات' : 'حفظ المصروف'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Expenses;
