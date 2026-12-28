import React, { useState, useEffect } from 'react';
import {
  Plus,
  Search,
  Edit,
  Trash2,
  User,
  Phone,
  Mail,
  Calendar,
  DollarSign,
  ShoppingCart,
  Star,
  Filter,
  Download,
  Upload,
  FileText
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import soundManager from '../utils/soundManager.js';
import { formatDate, formatTimeOnly, getCurrentDate, getLocalDateString } from '../utils/dateUtils.js';
import databaseManager from '../utils/database';
import syncManager from '../utils/syncManager.js';
import { publish, subscribe, EVENTS } from '../utils/observerManager';
import safeMath from '../utils/safeMath.js';
import { supabase, isKeysConfigured } from '../utils/supabaseClient';

const Suppliers = () => {
  const navigate = useNavigate();
  const [suppliers, setSuppliers] = useState([]);

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('الكل');
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [newSupplier, setNewSupplier] = useState({
    name: '',
    phone: '',
    email: '',
    address: ''
  });

  const statuses = ['الكل', 'نشط', 'VIP', 'جديد', 'غير نشط'];

  // تحميل الموردين المحفوظين لضمان عدم التصفير بعد نهاية الوردية
  useEffect(() => {
    const loadSuppliers = () => {
      try {
        const savedSuppliers = JSON.parse(localStorage.getItem('suppliers') || '[]');
        const isSeeded = localStorage.getItem('suppliers_seeded') === 'true';
        if (savedSuppliers.length > 0 || isSeeded) {
          setSuppliers(savedSuppliers);
        } else {
          // بيانات أولية لموردي Elking - مستخرجة من قاعدة AlmodeerBNK
          const today = new Date().toISOString().split('T')[0];
          const defaultSuppliers = [
            {
              id: 1001, name: 'شركة Br للأدوات الصحية',
              phone: '', email: '', address: '',
              totalSpent: 0, orders: 0,
              lastVisit: today, joinDate: today, status: 'نشط'
            },
            {
              id: 1002, name: 'شركة الأهرام',
              phone: '', email: '', address: '',
              totalSpent: 0, orders: 0,
              lastVisit: today, joinDate: today, status: 'نشط'
            },
            {
              id: 1003, name: 'شركة الشريف للأدوات الصحية',
              phone: '', email: '', address: '',
              totalSpent: 0, orders: 0,
              lastVisit: today, joinDate: today, status: 'نشط'
            },
            {
              id: 1004, name: 'بولي مستورد (مواسير وتوصيلات)',
              phone: '', email: '', address: '',
              totalSpent: 0, orders: 0,
              lastVisit: today, joinDate: today, status: 'نشط'
            },
            {
              id: 1005, name: 'سمارت هوم (مواسير وبوش)',
              phone: '', email: '', address: '',
              totalSpent: 0, orders: 0,
              lastVisit: today, joinDate: today, status: 'نشط'
            },
            {
              id: 1006, name: 'روكسي (خلاطات ولوازم)',
              phone: '', email: '', address: '',
              totalSpent: 0, orders: 0,
              lastVisit: today, joinDate: today, status: 'نشط'
            },
            {
              id: 1007, name: 'إنفيت (مواسير وكوع)',
              phone: '', email: '', address: '',
              totalSpent: 0, orders: 0,
              lastVisit: today, joinDate: today, status: 'نشط'
            },
            {
              id: 1008, name: 'دلتل (مواسير بولي)',
              phone: '', email: '', address: '',
              totalSpent: 0, orders: 0,
              lastVisit: today, joinDate: today, status: 'جديد'
            },
            {
              id: 1009, name: 'مورد أطقم صيني',
              phone: '', email: '', address: '',
              totalSpent: 0, orders: 0,
              lastVisit: today, joinDate: today, status: 'جديد'
            }
          ];
          setSuppliers(defaultSuppliers);
          localStorage.setItem('suppliers', JSON.stringify(defaultSuppliers));
          localStorage.setItem('suppliers_seeded', 'true');
        }
      } catch (error) {
        console.error('خطأ في تحميل الموردين:', error);
        setSuppliers([]);
      }
    };

    loadSuppliers();

    // مراقبة التغييرات المحلية ومزامنة الأجهزة
    const handleStorageChange = (e) => {
      const target = e?.detail?.table || e?.detail?.type || e?.key;
      if (!target || target === 'suppliers' || target === 'supplier_supplies' || target === 'supplier_payments') {
        loadSuppliers();
      }
    };

    window.addEventListener('storage', handleStorageChange);
    window.addEventListener('realtimeDataUpdate', handleStorageChange);
    window.addEventListener('dataUpdated', handleStorageChange);
    window.addEventListener('databaseSyncTrigger', handleStorageChange);
    const unsubInvoices = typeof subscribe === 'function' ? subscribe(EVENTS.SUPPLIERS_CHANGED, loadSuppliers) : null;

    return () => {
      window.removeEventListener('storage', handleStorageChange);
      window.removeEventListener('realtimeDataUpdate', handleStorageChange);
      window.removeEventListener('dataUpdated', handleStorageChange);
      window.removeEventListener('databaseSyncTrigger', handleStorageChange);
      if (typeof unsubInvoices === 'function') unsubInvoices();
    };
  }, []);

  const filteredSuppliers = suppliers.filter(supplier => {
    if (!supplier) return false;
    const q = (searchTerm || '').toLowerCase();
    const matchesSearch = String(supplier.name || '').toLowerCase().includes(q) ||
      String(supplier.phone || '').includes(searchTerm || '') ||
      String(supplier.email || '').toLowerCase().includes(q);
    const matchesStatus = selectedStatus === 'الكل' || supplier.status === selectedStatus;
    return matchesSearch && matchesStatus;
  });

  const handleAddSupplier = async () => {
    const cleanName = String(newSupplier.name || '').trim();
    if (!cleanName) {
      soundManager.play('error');
      alert('يرجى إدخال اسم المورد');
      return;
    }
    soundManager.play('save');
    const nowIso = new Date().toISOString();
    const todayLocal = getLocalDateString();
    const supplier = {
      id: String(Date.now()),
      ...newSupplier,
      name: cleanName,
      phone: String(newSupplier.phone || '').trim(),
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
    const updatedSuppliers = [...suppliers, supplier];
    setSuppliers(updatedSuppliers);

    // 1. التحديث الفوري في IndexedDB وحفظ LocalStorage
    await databaseManager.update('suppliers', supplier).catch(err => console.error('خطأ تحديث المورد في IDB:', err));
    localStorage.setItem('suppliers', JSON.stringify(updatedSuppliers));

    // 2. الإدراج المباشر في سحابة Supabase
    if (isKeysConfigured && supabase) {
      try {
        const { error: supErr } = await supabase.from('suppliers').upsert({
          id: supplier.id,
          value: supplier,
          updated_at: nowIso
        });
        if (!supErr) {
          supplier.sync_status = 'synced';
          delete supplier._isNewLocally;
          await databaseManager.update('suppliers', supplier);
        }
      } catch (err) {
        console.warn('⚠️ Direct cloud supplier insert warning:', err);
      }
    }

    // 3. المزامنة الفورية للسحابة (suppliers من جداول JSONB المحلية)
    await syncManager.syncLocalStorageStore('suppliers').catch(err => console.warn('مزامنة المورد خلفياً:', err));

    publish(EVENTS.SUPPLIERS_CHANGED, {
      type: 'create',
      supplier: supplier,
      suppliers: updatedSuppliers
    });

    setNewSupplier({
      name: '',
      phone: '',
      email: '',
      address: ''
    });
    setShowAddModal(false);
  };

  const handleEditSupplier = (supplier) => {
    setEditingSupplier(supplier);
    setNewSupplier({
      name: supplier.name,
      phone: supplier.phone,
      email: supplier.email,
      address: supplier.address
    });
    setShowAddModal(true);
  };

  const handleUpdateSupplier = async () => {
    if (!editingSupplier) return;
    const cleanName = String(newSupplier.name || '').trim();
    if (!cleanName) {
      soundManager.play('error');
      alert('يرجى إدخال اسم المورد');
      return;
    }
    soundManager.play('save');
    const nowIso = new Date().toISOString();
    const updatedSupplier = {
      ...editingSupplier,
      ...newSupplier,
      name: cleanName,
      phone: String(newSupplier.phone || '').trim(),
      id: String(editingSupplier.id),
      sync_status: 'pending',
      updated_at: nowIso
    };
    const updatedSuppliers = suppliers.map(c => String(c.id) === String(editingSupplier.id) ? updatedSupplier : c);
    setSuppliers(updatedSuppliers);

    // 1. التحديث الفوري في IndexedDB وحفظ LocalStorage
    await databaseManager.update('suppliers', updatedSupplier).catch(err => console.error('خطأ تعديل المورد في IDB:', err));
    localStorage.setItem('suppliers', JSON.stringify(updatedSuppliers));

    // 2. التحديث المباشر في سحابة Supabase
    if (isKeysConfigured && supabase) {
      try {
        const { error: supErr } = await supabase.from('suppliers').upsert({
          id: updatedSupplier.id,
          value: updatedSupplier,
          updated_at: nowIso
        });
        if (!supErr) {
          updatedSupplier.sync_status = 'synced';
          await databaseManager.update('suppliers', updatedSupplier);
        }
      } catch (err) {
        console.warn('⚠️ Direct cloud supplier update warning:', err);
      }
    }

    // 3. المزامنة الفورية للسحابة (suppliers من جداول JSONB المحلية)
    await syncManager.syncLocalStorageStore('suppliers').catch(err => console.warn('مزامنة تعديل المورد خلفياً:', err));

    publish(EVENTS.SUPPLIERS_CHANGED, {
      type: 'update',
      supplier: updatedSupplier,
      suppliers: updatedSuppliers
    });

    setEditingSupplier(null);
    setNewSupplier({
      name: '',
      phone: '',
      email: '',
      address: ''
    });
    setShowAddModal(false);
  };

  const handleDeleteSupplier = async (id) => {
    const targetIdStr = String(id);
    const nowIso = new Date().toISOString();
    if (window.confirm('هل أنت متأكد من حذف هذا المورد؟')) {
      const updatedSuppliers = suppliers.filter(c => String(c.id) !== targetIdStr);
      setSuppliers(updatedSuppliers);

      // 1. تسجيل شاهد الحذف بالطابع الزمني وحذفه من IndexedDB والـ Outbox
      syncManager.addDeletedTombstone('suppliers', targetIdStr, nowIso);
      await databaseManager.delete('suppliers', targetIdStr).catch(() => {});
      await databaseManager.addOutboxOp({
        store_name: 'suppliers',
        record_id: targetIdStr,
        operation_type: 'DELETE',
        payload: { id: targetIdStr }
      }).catch(() => {});
      localStorage.setItem('suppliers', JSON.stringify(updatedSuppliers));

      // 2. الحذف المباشر من Supabase Cloud
      if (isKeysConfigured && supabase) {
        try {
          await supabase.from('suppliers').delete().eq('id', targetIdStr);
          await databaseManager.deletePhysical('suppliers', targetIdStr);
        } catch (cloudErr) {
          console.warn('⚠️ Direct cloud supplier delete warning:', cloudErr);
        }
      }

      syncManager.syncLocalStorageStore('suppliers').catch(err => console.warn('مزامنة حذف المورد خلفياً:', err));

      // تنظيف التوريدات والمدفوعات المرتبطة بالمورد المحذوف
      try {
        const allSupplies = JSON.parse(localStorage.getItem('supplier_supplies') || '[]');
        localStorage.setItem('supplier_supplies', JSON.stringify(allSupplies.filter(s => String(s?.supplierId) !== targetIdStr)));
        const allPayments = JSON.parse(localStorage.getItem('supplier_payments') || '[]');
        localStorage.setItem('supplier_payments', JSON.stringify(allPayments.filter(p => String(p?.supplierId) !== targetIdStr)));
      } catch (_) {}

      publish(EVENTS.SUPPLIERS_CHANGED, {
        type: 'delete',
        supplierId: targetIdStr,
        suppliers: updatedSuppliers
      });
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

  const topSuppliers = [...suppliers]
    .sort((a, b) => Number(b?.totalSpent || 0) - Number(a?.totalSpent || 0))
    .slice(0, 5);

  // الاشتراك في أحداث تغيير الموردين من صفحات أخرى
  useEffect(() => {
    const reloadSuppliers = () => {
      const savedSuppliers = JSON.parse(localStorage.getItem('suppliers') || '[]');
      setSuppliers(savedSuppliers);
      console.log('🔄 تم إعادة تحميل الموردين:', savedSuppliers.length);
    };

    // الاشتراك في أحداث تغيير الموردين
    const unsubscribe = subscribe(EVENTS.SUPPLIERS_CHANGED, (payload) => {
      console.log('📨 استقبال حدث تغيير الموردين:', payload);
      reloadSuppliers();
    });

    // الاشتراك في أحداث استيراد البيانات
    const unsubscribeImport = subscribe(EVENTS.DATA_IMPORTED, (payload) => {
      if (payload.includes?.('suppliers')) {
        console.log('📨 استقبال حدث استيراد الموردين');
        reloadSuppliers();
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
              إدارة الموردين
            </h1>
            <p className="text-slate-600 text-xs md:text-xs lg:text-sm xl:text-sm font-medium">إدارة موردي Elking للأدوات الصحية</p>
          </div>
          <button
            onClick={() => { soundManager.play('openWindow'); setShowAddModal(true); }}
            className="btn-primary flex items-center px-3 md:px-4 py-2 md:py-3 text-xs md:text-xs lg:text-sm font-semibold"
          >
            <Plus className="h-4 w-4 md:h-5 md:w-5 mr-2 md:mr-3" />
            إضافة مورد جديد
          </button>
        </div>

        {/* Stats Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-4 gap-3 md:gap-4 lg:gap-6 xl:gap-8">
          <div className="glass-card hover-lift animate-fadeInUp group cursor-pointer p-4 md:p-6 lg:p-8" style={{ animationDelay: '0.1s' }}>
            <div className="flex items-center justify-between mb-4 md:mb-6">
              <div className="flex-1">
                <p className="text-xs md:text-sm font-medium text-slate-600 mb-1 md:mb-2 uppercase tracking-wide">إجمالي الموردين</p>
                <p className="text-2xl md:text-3xl lg:text-4xl font-bold text-slate-800 mb-2 md:mb-3">{suppliers.length}</p>
                <div className="flex items-center text-xs md:text-sm">
                  <span className="text-blue-300 font-medium">موردون مسجلون</span>
                </div>
              </div>
              <div className="p-3 md:p-4 lg:p-5 bg-gradient-to-r from-blue-500 to-indigo-500 rounded-2xl md:rounded-3xl group-hover:scale-110 transition-transform duration-300 shadow-lg">
                <User className="h-6 w-6 md:h-8 md:w-8 lg:h-10 lg:w-10 text-slate-800" />
              </div>
            </div>
          </div>

          <div className="glass-card hover-lift animate-fadeInUp group cursor-pointer p-4 md:p-6 lg:p-8" style={{ animationDelay: '0.2s' }}>
            <div className="flex items-center justify-between mb-4 md:mb-6">
              <div className="flex-1">
                <p className="text-xs md:text-sm font-medium text-slate-600 mb-1 md:mb-2 uppercase tracking-wide">موردين VIP</p>
                <p className="text-2xl md:text-3xl lg:text-4xl font-bold text-slate-800 mb-2 md:mb-3">
                  {suppliers.filter(c => c.status === 'VIP').length}
                </p>
                <div className="flex items-center text-xs md:text-sm">
                  <span className="text-slate-500 font-medium">موردون مميزون</span>
                </div>
              </div>
              <div className="p-3 md:p-4 lg:p-5 bg-gradient-to-r from-purple-500 to-violet-500 rounded-2xl md:rounded-3xl group-hover:scale-110 transition-transform duration-300 shadow-lg">
                <Star className="h-6 w-6 md:h-8 md:w-8 lg:h-10 lg:w-10 text-slate-800" />
              </div>
            </div>
          </div>

          <div className="glass-card hover-lift animate-fadeInUp group cursor-pointer p-4 md:p-6 lg:p-8" style={{ animationDelay: '0.3s' }}>
            <div className="flex items-center justify-between mb-4 md:mb-6">
              <div className="flex-1">
                <p className="text-xs md:text-sm font-medium text-slate-600 mb-1 md:mb-2 uppercase tracking-wide">متوسط قيمة المشتريات</p>
                <p className="text-2xl md:text-3xl lg:text-4xl font-bold text-slate-800 mb-2 md:mb-3">
                  {Math.round(suppliers.reduce((total, c) => safeMath.add(total, c.totalSpent), 0) / (suppliers.length || 1)).toLocaleString('en-US')} ج.م
                </p>
                <div className="flex items-center text-xs md:text-sm">
                  <span className="text-green-300 font-medium">متوسط المشتريات</span>
                </div>
              </div>
              <div className="p-3 md:p-4 lg:p-5 bg-gradient-to-r from-green-500 to-emerald-500 rounded-2xl md:rounded-3xl group-hover:scale-110 transition-transform duration-300 shadow-lg">
                <DollarSign className="h-6 w-6 md:h-8 md:w-8 lg:h-10 lg:w-10 text-slate-800" />
              </div>
            </div>
          </div>

          <div className="glass-card hover-lift animate-fadeInUp group cursor-pointer p-4 md:p-6 lg:p-8" style={{ animationDelay: '0.4s' }}>
            <div className="flex items-center justify-between mb-4 md:mb-6">
              <div className="flex-1">
                <p className="text-xs md:text-sm font-medium text-slate-600 mb-1 md:mb-2 uppercase tracking-wide">موردون جدد هذا الشهر</p>
                <p className="text-2xl md:text-3xl lg:text-4xl font-bold text-slate-800 mb-2 md:mb-3">
                  {suppliers.filter(c => c.status === 'جديد').length}
                </p>
                <div className="flex items-center text-xs md:text-sm">
                  <span className="text-orange-300 font-medium">موردون جدد</span>
                </div>
              </div>
              <div className="p-3 md:p-4 lg:p-5 bg-gradient-to-r from-orange-500 to-amber-500 rounded-2xl md:rounded-3xl group-hover:scale-110 transition-transform duration-300 shadow-lg">
                <Calendar className="h-6 w-6 md:h-8 md:w-8 lg:h-10 lg:w-10 text-slate-800" />
              </div>
            </div>
          </div>
        </div>

        {/* Top Suppliers */}
        <div className="glass-card hover-lift animate-fadeInUp mb-4 md:mb-6" style={{ animationDelay: '0.5s' }}>
          <div className="flex items-center justify-between mb-4 md:mb-6">
            <h3 className="text-lg font-bold text-slate-800">أفضل الموردين</h3>
            <div className="p-2 bg-gradient-to-r from-purple-500 to-violet-500 rounded-lg">
              <Star className="h-6 w-6 text-slate-800" />
            </div>
          </div>
          <div className="space-y-3">
            {topSuppliers.map((supplier, index) => (
              <div key={supplier.id} className="flex items-center justify-between p-4 bg-white bg-opacity-10 rounded-lg hover:bg-opacity-20 transition-all duration-300">
                <div className="flex items-center">
                  <div className="w-10 h-10 bg-gradient-to-r from-purple-500 to-indigo-500 rounded-full flex items-center justify-center mr-4 shadow-lg">
                    <span className="text-white font-bold text-sm">{index + 1}</span>
                  </div>
                  <div>
                    <p className="font-bold text-slate-800 text-lg">{supplier.name}</p>
                    <div className="flex items-center space-x-2 mt-1">
                      <Phone className="h-3 w-3 text-green-600" />
                      <p className="text-sm text-green-800 font-medium bg-green-100 px-2 py-0.5 rounded-full">{supplier.phone || 'بدون هاتف'}</p>
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-bold text-emerald-700 bg-emerald-100 px-3 py-1 rounded-full">
                    {Number(supplier?.totalSpent || 0).toLocaleString('en-US')} ج.م
                  </div>
                  <div className="text-xs text-orange-800 bg-orange-100 px-2 py-1 rounded-full mt-1">
                    {Number(supplier?.orders || 0)} طلب
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Filters */}
        <div className="glass-card hover-lift animate-fadeInUp mb-4 md:mb-6" style={{ animationDelay: '0.6s' }}>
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
              <Filter className="absolute right-3 top-1/2 transform -translate-y-1/2 text-purple-400 h-5 w-5" />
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

            <button
              onClick={() => {
                soundManager.play('save');
                const headers = ['الاسم', 'الهاتف', 'البريد الإلكتروني', 'العنوان', 'إجمالي المشتريات', 'عدد الطلبات', 'الحالة'];
                const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
                const rows = filteredSuppliers.map(s => [
                  s.name || '', s.phone || '', s.email || '', s.address || '',
                  Number(s.totalSpent || 0), Number(s.orders || 0), s.status || ''
                ].map(esc).join(','));
                const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\n');
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `الموردين_${getLocalDateString()}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="bg-gradient-to-r from-gray-600 to-gray-700 text-white px-4 py-3 rounded-lg hover:from-gray-700 hover:to-gray-800 transition-all duration-300 flex items-center gap-2 border border-gray-500 border-opacity-30 cursor-pointer"
            >
              <Download className="h-5 w-5" />
              تصدير CSV
            </button>
          </div>
        </div>

        {/* Suppliers Table */}
        <div className="glass-card animate-fadeInUp overflow-hidden table-enhanced" style={{ animationDelay: '0.7s' }}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gradient-to-r from-gray-800 to-gray-900">
                <tr>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-medium text-blue-300 uppercase tracking-wider">المورد</th>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-medium text-green-300 uppercase tracking-wider">معلومات الاتصال</th>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-medium text-emerald-300 uppercase tracking-wider">إجمالي المشتريات</th>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-medium text-orange-300 uppercase tracking-wider">عدد الطلبات</th>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-medium text-cyan-300 uppercase tracking-wider">آخر زيارة</th>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-medium text-slate-500 uppercase tracking-wider">الحالة</th>
                  <th className="px-4 md:px-6 py-3 text-right text-xs font-medium text-slate-600 uppercase tracking-wider">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white divide-opacity-20">
                {filteredSuppliers.map((supplier) => (
                  <tr key={supplier.id} className="hover:bg-white hover:bg-opacity-10 transition-colors">
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        <div className="w-10 h-10 bg-gradient-to-r from-blue-500 to-indigo-500 rounded-full flex items-center justify-center ml-3 shadow-lg">
                          <User className="h-5 w-5 text-slate-800" />
                        </div>
                        <div>
                          <div className="text-sm font-bold text-slate-800">{supplier.name}</div>
                          <div className="text-xs text-blue-300 bg-blue-500 bg-opacity-20 px-2 py-1 rounded-full inline-block mt-1">
                            انضم: {supplier.joinDate}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <div className="space-y-2">
                        <div className="flex items-center space-x-2">
                          <Phone className="h-4 w-4 text-green-400" />
                          <div className="text-sm font-semibold text-green-300 bg-green-500 bg-opacity-20 px-2 py-1 rounded-full">
                            {supplier.phone}
                          </div>
                        </div>
                        <div className="flex items-center space-x-2">
                          <Mail className="h-4 w-4 text-purple-400" />
                          <div className="text-sm font-medium text-slate-500 bg-purple-500 bg-opacity-20 px-2 py-1 rounded-full">
                            {supplier.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <div className="text-sm font-bold text-emerald-700 bg-emerald-100 px-3 py-1 rounded-full inline-block">
                        {Number(supplier?.totalSpent || 0).toLocaleString('en-US')} ج.م
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <div className="text-sm font-semibold text-orange-700 bg-orange-100 px-3 py-1 rounded-full inline-block">
                        {Number(supplier?.orders || 0)} طلب
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <div className="text-sm font-medium text-cyan-300 bg-cyan-500 bg-opacity-20 px-3 py-1 rounded-full inline-block">
                        {supplier.lastVisit}
                      </div>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap">
                      <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${getStatusColor(supplier.status)}`}>
                        {supplier.status}
                      </span>
                    </td>
                    <td className="px-4 md:px-6 py-4 whitespace-nowrap text-sm font-medium">
                      <div className="flex space-x-2">
                        <button
                          onClick={() => { soundManager.play('update'); handleEditSupplier(supplier); }}
                          className="text-blue-400 hover:text-blue-300 transition-colors p-2 hover:bg-blue-500 hover:bg-opacity-20 rounded-lg"
                          title="تعديل المورد"
                        >
                          <Edit className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => { soundManager.play('openWindow'); navigate(`/suppliers/${supplier.id}`); }}
                          className="text-emerald-400 hover:text-emerald-300 transition-colors p-2 hover:bg-emerald-500 hover:bg-opacity-20 rounded-lg"
                          title="عرض التفاصيل والتوريدات"
                        >
                          <FileText className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => { soundManager.play('delete'); handleDeleteSupplier(supplier.id); }}
                          className="text-red-400 hover:text-red-300 transition-colors p-2 hover:bg-red-500 hover:bg-opacity-20 rounded-lg"
                          title="حذف المورد"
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

      {/* Add/Edit Supplier Modal - خارج الكارد الرئيسي تماماً */}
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
            className="bg-white p-6 w-full max-w-md mx-4 animate-fadeInUp"
            style={{
              position: 'relative',
              zIndex: 10000,
              border: '1px solid #e2e8f0',
              borderRadius: '16px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
              maxHeight: '90vh',
              overflowY: 'auto'
            }}
          >
            <h2 className="text-xl font-bold text-slate-800 mb-4">
              {editingSupplier ? 'تعديل بيانات المورد' : 'إضافة مورد جديد'}
            </h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">اسم المورد</label>
                <input
                  type="text"
                  value={newSupplier.name}
                  onChange={(e) => setNewSupplier({ ...newSupplier, name: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">رقم الهاتف</label>
                <input
                  type="tel"
                  value={newSupplier.phone}
                  onChange={(e) => setNewSupplier({ ...newSupplier, phone: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">البريد الإلكتروني</label>
                <input
                  type="email"
                  value={newSupplier.email}
                  onChange={(e) => setNewSupplier({ ...newSupplier, email: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-600 mb-1">العنوان</label>
                <textarea
                  value={newSupplier.address}
                  onChange={(e) => setNewSupplier({ ...newSupplier, address: e.target.value })}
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
                  setEditingSupplier(null);
                  setNewSupplier({
                    name: '',
                    phone: '',
                    email: '',
                    address: ''
                  });
                }}
                className="px-4 py-2 text-slate-600 hover:text-slate-800 transition-colors"
              >
                إلغاء
              </button>
              <button
                onClick={() => { editingSupplier ? handleUpdateSupplier() : handleAddSupplier(); }}
                className="btn-primary px-4 py-2"
              >
                {editingSupplier ? 'تحديث' : 'إضافة'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Suppliers;
