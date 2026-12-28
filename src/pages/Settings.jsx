import React, { useState, useEffect } from 'react';
import {
  User, Shield, Printer, Globe, Database, Bell, Palette, Monitor, Smartphone, Download, Upload, Save, RefreshCw, AlertTriangle, CheckCircle, XCircle, Store, Clock, Plus, Edit, Trash2, Eye, EyeOff, Key, Mail, Phone
} from 'lucide-react';
import DataManager from '../components/DataManager';
import soundManager from '../utils/soundManager.js';
import databaseManager from '../utils/database';
import syncManager from '../utils/syncManager.js';
import { hashPassword } from '../utils/security.js';
import { publish, subscribe, EVENTS } from '../utils/observerManager';
import { formatDate, formatTimeOnly, getCurrentDate } from '../utils/dateUtils.js';
import StoreSettings from '../components/StoreSettings';
import ShiftManager from '../components/ShiftManager';
import BackupManager from '../components/BackupManager';
import { applyTheme, applyPrimaryColor, adjustColor } from '../utils/themeUtils';
import { DEFAULT_PRINT_FONT_SETTINGS, PRINT_PAPER_SIZES, getInvoicePrintFontSizes } from '../utils/printSettings.js';

const Settings = () => {
  const [activeTab, setActiveTab] = useState('store');

  // إعادة تحميل الإعدادات والمستخدمين عند حدوث تحديث خارجي (مزامنة سحابية)
  useEffect(() => {
    const reloadAllSettings = () => {
      try {
        const savedSettings = {
          ...JSON.parse(localStorage.getItem('system-settings') || '{}'),
          ...JSON.parse(localStorage.getItem('pos-settings') || '{}')
        };
        const savedStoreInfo = JSON.parse(localStorage.getItem('storeInfo') || '{}');
        setSettings(prev => ({
          ...prev,
          ...savedSettings,
          companyName: savedStoreInfo.storeName || savedSettings.companyName || 'الأمين للأدوات الصحية',
          companyAddress: savedStoreInfo.storeAddress || savedSettings.companyAddress || 'طريق القناطر - الحادثة بجوار ماركت سلسبيل',
          companyPhone: savedStoreInfo.storePhone || savedSettings.companyPhone || '01017856684 | 01200054511 | 01125291815',
          companyEmail: savedStoreInfo.storeEmail || savedSettings.companyEmail || '',
          taxEnabled: savedStoreInfo.taxEnabled !== undefined ? savedStoreInfo.taxEnabled : savedSettings.taxEnabled !== undefined ? savedSettings.taxEnabled : false,
          taxRate: savedStoreInfo.taxRate ?? savedSettings.taxRate ?? 15,
          taxName: savedStoreInfo.taxName || savedSettings.taxName || 'ضريبة القيمة المضافة',
          inventoryEnabled: savedStoreInfo.inventoryEnabled !== undefined ? savedStoreInfo.inventoryEnabled : (savedSettings.inventoryEnabled !== undefined ? savedSettings.inventoryEnabled : true)
        }));
      } catch (_) {}

      try {
        const savedUsers = JSON.parse(localStorage.getItem('users') || '[]');
        if (savedUsers.length > 0) {
          setUsers(savedUsers);
        }
      } catch (_) {}
    };

    const handleDataUpdated = (e) => {
      const type = e.detail?.type;
      if (type === 'pos-settings' || type === 'storeInfo' || type === 'users' || type === 'system-settings') {
        console.log(`⚙️ [Settings] Reloading settings due to sync update for: ${type}`);
        reloadAllSettings();
      }
    };

    const handleStorage = (e) => {
      if (!e.key || ['pos-settings', 'storeInfo', 'users', 'system-settings'].includes(e.key)) {
        reloadAllSettings();
      }
    };

    window.addEventListener('dataUpdated', handleDataUpdated);
    window.addEventListener('realtimeDataUpdate', handleDataUpdated);
    window.addEventListener('databaseSyncTrigger', handleDataUpdated);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('dataUpdated', handleDataUpdated);
      window.removeEventListener('realtimeDataUpdate', handleDataUpdated);
      window.removeEventListener('databaseSyncTrigger', handleDataUpdated);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);
  const [users, setUsers] = useState(() => {
    const savedUsers = JSON.parse(localStorage.getItem('users') || '[]');
    return savedUsers.length > 0 ? savedUsers : [
      {
        id: 1,
        name: 'admin',
        email: 'admin@admin.com',
        phone: '01000000000',
        role: 'admin',
        status: 'active',
        password: hashPassword('admin'),
        createdAt: getCurrentDate(),
        lastLogin: getCurrentDate()
      }
    ];
  });
  const [showAddUserModal, setShowAddUserModal] = useState(false);
  const [showEditUserModal, setShowEditUserModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [newUser, setNewUser] = useState({
    name: '',
    email: '',
    phone: '',
    role: 'cashier',
    password: ''
  });
  const [settings, setSettings] = useState(() => {
    const savedSettings = {
      ...JSON.parse(localStorage.getItem('system-settings') || '{}'),
      ...JSON.parse(localStorage.getItem('pos-settings') || '{}')
    };
    const savedStoreInfo = JSON.parse(localStorage.getItem('storeInfo') || '{}');

    return {
      // إعدادات عامة
      companyName: savedStoreInfo.storeName || savedSettings.companyName || 'الأمين للأدوات الصحية',
      companyAddress: savedStoreInfo.storeAddress || savedSettings.companyAddress || 'طريق القناطر - الحادثة بجوار ماركت سلسبيل',
      companyPhone: savedStoreInfo.storePhone || savedSettings.companyPhone || '01017856684 | 01200054511 | 01125291815',
      companyEmail: savedStoreInfo.storeEmail || savedSettings.companyEmail || '',
      currency: savedSettings.currency || 'EGP',
      language: savedSettings.language || 'ar',
      timezone: savedSettings.timezone || 'Africa/Cairo',
      taxEnabled: savedStoreInfo.taxEnabled !== undefined ? savedStoreInfo.taxEnabled : savedSettings.taxEnabled !== undefined ? savedSettings.taxEnabled : false,
      taxRate: savedStoreInfo.taxRate ?? savedSettings.taxRate ?? 15,
      taxName: savedStoreInfo.taxName || savedSettings.taxName || 'ضريبة القيمة المضافة',

      // إعدادات المستخدمين
      allowRegistration: savedSettings.allowRegistration !== undefined ? savedSettings.allowRegistration : true,
      requireEmailVerification: savedSettings.requireEmailVerification !== undefined ? savedSettings.requireEmailVerification : true,
      defaultRole: savedSettings.defaultRole || 'cashier',

      // إعدادات الطابعة والفواتير
      paperSize: savedSettings.paperSize || savedStoreInfo.paperSize || DEFAULT_PRINT_FONT_SETTINGS.paperSize,
      printProductFontSize: Number(savedSettings.printProductFontSize ?? savedStoreInfo.printProductFontSize ?? DEFAULT_PRINT_FONT_SETTINGS.printProductFontSize),
      printInvoiceFontSize: Number(savedSettings.printInvoiceFontSize ?? savedStoreInfo.printInvoiceFontSize ?? DEFAULT_PRINT_FONT_SETTINGS.printInvoiceFontSize),
      showPreviousDebtOnInvoice: savedSettings.showPreviousDebtOnInvoice !== undefined
        ? savedSettings.showPreviousDebtOnInvoice
        : (savedStoreInfo.showPreviousDebtOnInvoice !== undefined ? savedStoreInfo.showPreviousDebtOnInvoice : true),

      // إعدادات النسخ الاحتياطي
      autoBackup: savedSettings.autoBackup !== undefined ? savedSettings.autoBackup : true,
      backupFrequency: savedSettings.backupFrequency || 'weekly',
      backupLocation: savedSettings.backupLocation || 'local',

      // إعدادات الإشعارات
      emailNotifications: savedSettings.emailNotifications !== undefined ? savedSettings.emailNotifications : true,
      smsNotifications: savedSettings.smsNotifications !== undefined ? savedSettings.smsNotifications : false,
      lowStockAlerts: savedSettings.lowStockAlerts !== undefined ? savedSettings.lowStockAlerts : true,
      salesReports: savedSettings.salesReports !== undefined ? savedSettings.salesReports : true,

      // إعدادات المظهر
      theme: savedSettings.theme || 'light',
      primaryColor: savedSettings.primaryColor || '#8B5CF6',
      sidebarCollapsed: savedSettings.sidebarCollapsed !== undefined ? savedSettings.sidebarCollapsed : false,

      // إعدادات الأصوات
      soundsEnabled: savedSettings.soundsEnabled !== undefined ? savedSettings.soundsEnabled : true,
      soundVolume: savedSettings.soundVolume !== undefined ? savedSettings.soundVolume : 0.7,
      clickSounds: savedSettings.clickSounds !== undefined ? savedSettings.clickSounds : true,
      notificationSounds: savedSettings.notificationSounds !== undefined ? savedSettings.notificationSounds : true,
      systemSounds: savedSettings.systemSounds !== undefined ? savedSettings.systemSounds : true,

      // إعدادات النظام
      maintenanceMode: savedSettings.maintenanceMode !== undefined ? savedSettings.maintenanceMode : false,
      debugMode: savedSettings.debugMode !== undefined ? savedSettings.debugMode : false,
      analyticsEnabled: savedSettings.analyticsEnabled !== undefined ? savedSettings.analyticsEnabled : true,
      // المخزون
      inventoryEnabled: savedStoreInfo.inventoryEnabled !== undefined ? savedStoreInfo.inventoryEnabled : (savedSettings.inventoryEnabled !== undefined ? savedSettings.inventoryEnabled : true)
    };
  });

  const tabs = [
    { id: 'store', name: 'إعدادات المتجر', icon: Store },
    { id: 'printer', name: 'الطباعة والفواتير', icon: Printer },
    { id: 'users', name: 'المستخدمين', icon: User },
    { id: 'backup', name: 'النسخ الاحتياطي', icon: Database },
    { id: 'data', name: 'إدارة البيانات', icon: Database },
    { id: 'appearance', name: 'المظهر', icon: Palette },
    { id: 'sounds', name: 'الأصوات', icon: Bell }
  ];

  const handleSettingChange = (key, value) => {
    // نبني الإعدادات الجديدة أولاً ثم نحدّث الـ state والـ localStorage معاً بنفس الكائن
    setSettings(prev => {
      const updatedSettings = { ...prev, [key]: value };

      // حفظ فوري في localStorage بالقيمة الصحيحة ومزامنة system-settings حتى لا تستبدل القيم الأحدث
      localStorage.setItem('pos-settings', JSON.stringify(updatedSettings));
      try {
        const sysSettings = JSON.parse(localStorage.getItem('system-settings') || '{}');
        if (sysSettings && typeof sysSettings === 'object' && Object.prototype.hasOwnProperty.call(sysSettings, key)) {
          localStorage.setItem('system-settings', JSON.stringify({ ...sysSettings, [key]: value }));
        }
      } catch (_) {}

      // تزامن storeInfo عند الحاجة
      if (key === 'inventoryEnabled') {
        try {
          const storeInfo = JSON.parse(localStorage.getItem('storeInfo') || '{}');
          localStorage.setItem('storeInfo', JSON.stringify({ ...storeInfo, inventoryEnabled: !!value }));
        } catch (_) { }
      }
      if (['companyName', 'companyAddress', 'companyPhone', 'companyEmail', 'taxEnabled', 'taxRate', 'taxName', 'paperSize', 'printProductFontSize', 'printInvoiceFontSize', 'showPreviousDebtOnInvoice'].includes(key)) {
        try {
          const storeInfo = JSON.parse(localStorage.getItem('storeInfo') || '{}');
          const storeKey = {
            companyName: 'storeName',
            companyAddress: 'storeAddress',
            companyPhone: 'storePhone',
            companyEmail: 'storeEmail',
          }[key] || key;
          localStorage.setItem('storeInfo', JSON.stringify({ ...storeInfo, [storeKey]: value }));
        } catch (_) { }
      }

      return updatedSettings;
    });

    // تطبيق التغييرات الفورية على واجهة المستخدم (لا تحتاج قراءة الـ state)
    applySettingEffect(key, value);
    try { publish(EVENTS.SETTINGS_CHANGED, { key, value }); } catch (_) { }
  };

  // تطبيق تأثيرات جانبية فورية (ليست حفظ - الحفظ يتم في handleSettingChange)
  const applySettingEffect = (key, value) => {
    try {
      if (key === 'theme') applyTheme(value);
      if (key === 'primaryColor') applyPrimaryColor(value);
      if (key === 'sidebarCollapsed') applySidebarCollapse(value);
      if (key === 'soundsEnabled') soundManager.setEnabled(value);
      if (key === 'soundVolume') soundManager.setVolume(value);
      document.documentElement.setAttribute(`data-${key}`, value);
    } catch (error) {
      console.error('خطأ في تطبيق الإعداد:', error);
    }
  };

  // تطبيق التغييرات فورياً على النظام (legacy - kept for compatibility)
  const applySettingChange = applySettingEffect;



  // تطبيق طي القائمة الجانبية
  const applySidebarCollapse = (collapsed) => {
    const sidebar = document.querySelector('.sidebar');
    if (sidebar) {
      if (collapsed) {
        sidebar.classList.add('collapsed');
      } else {
        sidebar.classList.remove('collapsed');
      }
    }
  };

  // إعادة تعيين المظهر للألوان الأساسية (فاتح + بنفسجي) مع الحفظ الفعلي في pos-settings
  const resetAppearanceToDefault = () => {
    try {
      const defaultAppearance = {
        theme: 'light',
        primaryColor: '#8B5CF6',
        sidebarCollapsed: false
      };

      setSettings(prev => {
        const updatedSettings = { ...prev, ...defaultAppearance };
        localStorage.setItem('pos-settings', JSON.stringify(updatedSettings));
        try {
          const sysSettings = JSON.parse(localStorage.getItem('system-settings') || '{}');
          localStorage.setItem('system-settings', JSON.stringify({ ...sysSettings, ...defaultAppearance }));
        } catch (_) {}
        return updatedSettings;
      });

      applyTheme(defaultAppearance.theme);
      applyPrimaryColor(defaultAppearance.primaryColor);
      applySidebarCollapse(defaultAppearance.sidebarCollapsed);

      document.documentElement.setAttribute('data-theme', defaultAppearance.theme);
      document.documentElement.setAttribute('data-primaryColor', defaultAppearance.primaryColor);
      document.documentElement.setAttribute('data-sidebarCollapsed', String(defaultAppearance.sidebarCollapsed));

      soundManager.play('success');
      alert('تم إعادة تعيين المظهر للألوان الأساسية بنجاح!');
    } catch (error) {
      console.error('خطأ في إعادة تعيين المظهر:', error);
      soundManager.play('error');
      alert('حدث خطأ في إعادة تعيين المظهر!');
    }
  };

  // دوال إدارة المستخدمين
  const addUser = () => {
    // التحقق من صحة البيانات
    if (!newUser.name || !newUser.email || !newUser.phone || !newUser.password) {
      soundManager.play('error');
      alert('يرجى ملء جميع الحقول المطلوبة');
      return;
    }

    // التحقق من صحة البريد الإلكتروني
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(newUser.email)) {
      soundManager.play('error');
      alert('يرجى إدخال بريد إلكتروني صحيح');
      return;
    }

    // التحقق من صحة رقم الهاتف
    const phoneRegex = /^[0-9]{10,15}$/;
    if (!phoneRegex.test(newUser.phone.replace(/\s/g, ''))) {
      soundManager.play('error');
      alert('يرجى إدخال رقم هاتف صحيح (10-15 رقم)');
      return;
    }

    // التحقق من قوة كلمة المرور
    if (newUser.password.length < 6) {
      soundManager.play('error');
      alert('كلمة المرور يجب أن تكون 6 أحرف على الأقل');
      return;
    }

    // التحقق من عدم تكرار البريد الإلكتروني
    const emailExists = users.some(user => user.email.toLowerCase() === newUser.email.toLowerCase());
    if (emailExists) {
      soundManager.play('error');
      alert('البريد الإلكتروني مستخدم بالفعل');
      return;
    }

    // التحقق من عدم تكرار اسم المستخدم
    const nameExists = users.some(user => user.name.toLowerCase() === newUser.name.toLowerCase());
    if (nameExists) {
      soundManager.play('error');
      alert('اسم المستخدم مستخدم بالفعل');
      return;
    }

    const user = {
      id: Date.now(),
      ...newUser,
      status: 'active',
      createdAt: getCurrentDate(),
      lastLogin: null,
      // تشفير كلمة المرور بـ SHA-256 (يدعم العربية وكل الرموز بدون تعطل btoa)
      password: hashPassword(newUser.password)
    };

    const updatedUsers = [...users, user];
    setUsers(updatedUsers);
    localStorage.setItem('users', JSON.stringify(updatedUsers));
    setNewUser({ name: '', email: '', phone: '', role: 'cashier', password: '' });
    setShowAddUserModal(false);
    soundManager.play('save');
    alert('تم إضافة المستخدم بنجاح!');
  };

  const editUser = () => {
    // التحقق من صحة البيانات
    if (!editingUser.name || !editingUser.email || !editingUser.phone) {
      soundManager.play('error');
      alert('يرجى ملء جميع الحقول المطلوبة');
      return;
    }

    // التحقق من صحة البريد الإلكتروني
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(editingUser.email)) {
      soundManager.play('error');
      alert('يرجى إدخال بريد إلكتروني صحيح');
      return;
    }

    // التحقق من صحة رقم الهاتف
    const phoneRegex = /^[0-9]{10,15}$/;
    if (!phoneRegex.test(editingUser.phone.replace(/\s/g, ''))) {
      soundManager.play('error');
      alert('يرجى إدخال رقم هاتف صحيح (10-15 رقم)');
      return;
    }

    // منع تغيير دور المستخدم admin
    if (editingUser.name === 'admin' && editingUser.role !== 'admin') {
      soundManager.play('error');
      alert('لا يمكن تغيير دور المستخدم الرئيسي (admin)!');
      return;
    }

    // التحقق من عدم تكرار البريد الإلكتروني (باستثناء المستخدم الحالي)
    const emailExists = users.some(user =>
      user.email.toLowerCase() === editingUser.email.toLowerCase() && user.id !== editingUser.id
    );
    if (emailExists) {
      soundManager.play('error');
      alert('البريد الإلكتروني مستخدم بالفعل من قبل مستخدم آخر');
      return;
    }

    // التحقق من عدم تكرار اسم المستخدم (باستثناء المستخدم الحالي)
    const nameExists = users.some(user =>
      user.name.toLowerCase() === editingUser.name.toLowerCase() && user.id !== editingUser.id
    );
    if (nameExists) {
      soundManager.play('error');
      alert('اسم المستخدم مستخدم بالفعل من قبل مستخدم آخر');
      return;
    }

    // التحقق من كلمة المرور الجديدة إذا تم إدخالها
    if (editingUser.newPassword && editingUser.newPassword.length < 6) {
      soundManager.play('error');
      alert('كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
      return;
    }

    // إنشاء المستخدم المحدث
    const updatedUser = {
      ...editingUser,
      // تحديث كلمة المرور بـ SHA-256 إذا تم إدخال كلمة جديدة
      password: editingUser.newPassword ? hashPassword(editingUser.newPassword) : editingUser.password,
      // إزالة newPassword من البيانات المحفوظة
      newPassword: undefined
    };

    const updatedUsers = users.map(user =>
      user.id === editingUser.id ? updatedUser : user
    );

    setUsers(updatedUsers);
    localStorage.setItem('users', JSON.stringify(updatedUsers));
    setShowEditUserModal(false);
    setEditingUser(null);
    soundManager.play('save');
    alert('تم تحديث المستخدم بنجاح!');
  };

  const deleteUser = async (userId) => {
    const userToDelete = users.find(user => user.id === userId);

    // منع حذف المستخدم admin
    if (userToDelete && userToDelete.name === 'admin' && userToDelete.role === 'admin') {
      soundManager.play('error');
      alert('لا يمكن حذف المستخدم الرئيسي (admin)!');
      return;
    }

    // التحقق من وجود مستخدمين آخرين
    const activeUsers = users.filter(user => user.status === 'active' && user.id !== userId);
    if (activeUsers.length === 0) {
      soundManager.play('error');
      alert('لا يمكن حذف آخر مستخدم نشط في النظام!');
      return;
    }

    const confirmMessage = `هل أنت متأكد من حذف المستخدم "${userToDelete?.name}"؟\n\nهذا الإجراء لا يمكن التراجع عنه.`;
    if (window.confirm(confirmMessage)) {
      const targetIdStr = String(userId);
      const updatedUsers = users.filter(user => String(user.id) !== targetIdStr);
      setUsers(updatedUsers);
      syncManager.addDeletedTombstone('users', targetIdStr);
      await databaseManager.delete('users', targetIdStr);
      localStorage.setItem('users', JSON.stringify(updatedUsers));
      syncManager.syncStore('users').catch(err => console.warn('مزامنة حذف مستخدم خلفياً:', err));
      soundManager.play('delete');
      alert('تم حذف المستخدم بنجاح!');
    }
  };

  const toggleUserStatus = (userId) => {
    const userToToggle = users.find(user => user.id === userId);

    // منع إلغاء تفعيل المستخدم admin
    if (userToToggle && userToToggle.name === 'admin' && userToToggle.role === 'admin') {
      soundManager.play('error');
      alert('لا يمكن إلغاء تفعيل المستخدم الرئيسي (admin)!');
      return;
    }

    // التحقق من وجود مستخدمين نشطين آخرين عند إلغاء التفعيل
    if (userToToggle.status === 'active') {
      const activeUsers = users.filter(user => user.status === 'active' && user.id !== userId);
      if (activeUsers.length === 0) {
        soundManager.play('error');
        alert('لا يمكن إلغاء تفعيل آخر مستخدم نشط في النظام!');
        return;
      }
    }

    const updatedUsers = users.map(user =>
      user.id === userId
        ? { ...user, status: user.status === 'active' ? 'inactive' : 'active' }
        : user
    );

    setUsers(updatedUsers);
    localStorage.setItem('users', JSON.stringify(updatedUsers));
    soundManager.play('update');
  };

  const openEditModal = (user) => {
    setEditingUser({ ...user });
    setShowEditUserModal(true);
  };

  // إعادة تعيين المستخدمين الافتراضيين
  const resetToDefaultUsers = () => {
    if (window.confirm('هل أنت متأكد من إعادة تعيين جميع المستخدمين إلى الافتراضيين؟\n\nسيتم حذف جميع المستخدمين الحاليين!')) {
      const defaultUsers = [
        {
          id: 1,
          name: 'admin',
          email: 'admin@admin.com',
          phone: '01000000000',
          role: 'admin',
          status: 'active',
          password: hashPassword('admin'),
          createdAt: getCurrentDate(),
          lastLogin: new Date().toISOString()
        }
      ];

      setUsers(defaultUsers);
      localStorage.setItem('users', JSON.stringify(defaultUsers));
      soundManager.play('save');
      alert('تم إعادة تعيين المستخدمين بنجاح!');
    }
  };

  // ضمان وجود المستخدم admin دائماً
  const ensureAdminUser = () => {
    const adminExists = users.some(user => user.name === 'admin' && user.role === 'admin');
    if (!adminExists) {
      const adminUser = {
        id: 1,
        name: 'admin',
        email: 'admin@admin.com',
        phone: '01000000000',
        role: 'admin',
        status: 'active',
        password: hashPassword('admin'),
        createdAt: getCurrentDate(),
        lastLogin: getCurrentDate()
      };
      setUsers([adminUser, ...users]);
      localStorage.setItem('users', JSON.stringify([adminUser, ...users]));
    }
  };

  // مسح جميع المستخدمين غير الافتراضيين وإعادة تعيين النظام بأمان بدون سباق IndexedDB
  const clearAndResetUsers = async () => {
    if (window.confirm('هل أنت متأكد من مسح جميع المستخدمين وإعادة تعيين النظام؟\n\nسيتم حذف جميع المستخدمين الحاليين وإعادة إنشاء المستخدم الافتراضي (admin)!')) {
      const defaultAdmin = {
        id: 1,
        name: 'admin',
        email: 'admin@admin.com',
        phone: '01000000000',
        role: 'admin',
        status: 'active',
        password: hashPassword('admin'),
        createdAt: getCurrentDate(),
        lastLogin: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };

      // حذف المستخدمين الآخرين صراحةً مع شواهد الحذف بدون حذف admin (id: 1)
      for (const u of users) {
        if (u && String(u.id) !== '1') {
          syncManager.addDeletedTombstone('users', String(u.id));
          await databaseManager.delete('users', String(u.id)).catch(() => {});
        }
      }
      await databaseManager.update('users', defaultAdmin).catch(() => {});

      const defaultUsers = [defaultAdmin];
      setUsers(defaultUsers);
      localStorage.setItem('users', JSON.stringify(defaultUsers));
      soundManager.play('save');
      alert('تم مسح وإعادة تعيين جميع المستخدمين بنجاح!\n\nيمكنك الآن تسجيل الدخول بحساب المدير الافتراضي.');
    }
  };

  // تشغيل الدالة عند تحميل المكون
  React.useEffect(() => {
    // حفظ المستخدمين الافتراضيين في localStorage إذا لم تكن موجودة
    const savedUsers = JSON.parse(localStorage.getItem('users') || '[]');
    if (savedUsers.length === 0) {
      localStorage.setItem('users', JSON.stringify(users));
    }
    ensureAdminUser();
  }, []);

  const saveSettings = () => {
    try {
      // حفظ الإعدادات العامة
      localStorage.setItem('pos-settings', JSON.stringify(settings));
      try {
        const storeInfo = JSON.parse(localStorage.getItem('storeInfo') || '{}');
        storeInfo.showPreviousDebtOnInvoice = settings.showPreviousDebtOnInvoice !== false;
        storeInfo.paperSize = settings.paperSize || DEFAULT_PRINT_FONT_SETTINGS.paperSize;
        storeInfo.printProductFontSize = settings.printProductFontSize ?? DEFAULT_PRINT_FONT_SETTINGS.printProductFontSize;
        storeInfo.printInvoiceFontSize = settings.printInvoiceFontSize ?? DEFAULT_PRINT_FONT_SETTINGS.printInvoiceFontSize;
        localStorage.setItem('storeInfo', JSON.stringify(storeInfo));
      } catch (_) {}
      try { publish(EVENTS.SETTINGS_CHANGED, { type: 'save_all', settings }); } catch (_) { }

      // إرسال إشارة لحفظ إعدادات المتجر داخل مكون StoreSettings (الهاتف، العنوان، ...)
      const evt = new Event('save-store-settings');
      window.dispatchEvent(evt);

      alert('تم حفظ الإعدادات بنجاح!');
    } catch (error) {
      console.error('خطأ في حفظ الإعدادات:', error);
      alert('حدث خطأ في حفظ الإعدادات!');
    }
  };

  const resetSettings = () => {
    if (window.confirm('هل أنت متأكد من إعادة تعيين جميع الإعدادات؟')) {
      const defaultSettings = {
        companyName: 'الأمين للأدوات الصحية',
        companyAddress: 'طريق القناطر - الحادثة بجوار ماركت سلسبيل',
        companyPhone: '01017856684 | 01200054511 | 01125291815',
        companyEmail: '',
        currency: 'EGP',
        language: 'ar',
        timezone: 'Africa/Cairo',
        taxEnabled: false,
        taxRate: 15,
        taxName: 'ضريبة القيمة المضافة',
        allowRegistration: true,
        requireEmailVerification: true,
        defaultRole: 'cashier',
        paperSize: DEFAULT_PRINT_FONT_SETTINGS.paperSize,
        printProductFontSize: DEFAULT_PRINT_FONT_SETTINGS.printProductFontSize,
        printInvoiceFontSize: DEFAULT_PRINT_FONT_SETTINGS.printInvoiceFontSize,
        showPreviousDebtOnInvoice: true,
        autoBackup: true,
        backupFrequency: 'weekly',
        backupLocation: 'local',
        theme: 'light',
        primaryColor: '#8B5CF6',
        sidebarCollapsed: false,
        soundsEnabled: true,
        soundVolume: 0.7,
        clickSounds: true,
        notificationSounds: true,
        systemSounds: true,
        inventoryEnabled: false
      };
      setSettings(defaultSettings);
      localStorage.setItem('pos-settings', JSON.stringify(defaultSettings));
      try {
        const existingStore = JSON.parse(localStorage.getItem('storeInfo') || '{}');
        localStorage.setItem('storeInfo', JSON.stringify({
          ...existingStore,
          storeName: defaultSettings.companyName,
          companyName: defaultSettings.companyName,
          storeAddress: defaultSettings.companyAddress,
          companyAddress: defaultSettings.companyAddress,
          storePhone: defaultSettings.companyPhone,
          companyPhone: defaultSettings.companyPhone,
          storeEmail: defaultSettings.companyEmail,
          companyEmail: defaultSettings.companyEmail,
          paperSize: defaultSettings.paperSize,
          printProductFontSize: defaultSettings.printProductFontSize,
          printInvoiceFontSize: defaultSettings.printInvoiceFontSize,
          showPreviousDebtOnInvoice: defaultSettings.showPreviousDebtOnInvoice
        }));
      } catch (_) {}
      applyTheme(defaultSettings.theme);
      applyPrimaryColor(defaultSettings.primaryColor);
      applySidebarCollapse(defaultSettings.sidebarCollapsed);
      soundManager.setEnabled(defaultSettings.soundsEnabled);
      soundManager.setVolume(defaultSettings.soundVolume);
      alert('تم إعادة تعيين وحفظ الإعدادات الافتراضية بنجاح!');
    }
  };

  const exportSettings = () => {
    const dataStr = JSON.stringify(settings, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,' + encodeURIComponent(dataStr);
    const exportFileDefaultName = 'pos-settings.json';

    const linkElement = document.createElement('a');
    linkElement.setAttribute('href', dataUri);
    linkElement.setAttribute('download', exportFileDefaultName);
    linkElement.click();
  };

  const importSettings = (event) => {
    const file = event.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const parsed = JSON.parse(e.target.result);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('صيغة غير صالحة');
          }
          const merged = { ...settings, ...parsed };
          setSettings(merged);
          localStorage.setItem('pos-settings', JSON.stringify(merged));
          try {
            const storeInfo = JSON.parse(localStorage.getItem('storeInfo') || '{}');
            localStorage.setItem('storeInfo', JSON.stringify({
              ...storeInfo,
              paperSize: merged.paperSize || DEFAULT_PRINT_FONT_SETTINGS.paperSize,
              printProductFontSize: merged.printProductFontSize ?? DEFAULT_PRINT_FONT_SETTINGS.printProductFontSize,
              printInvoiceFontSize: merged.printInvoiceFontSize ?? DEFAULT_PRINT_FONT_SETTINGS.printInvoiceFontSize,
              showPreviousDebtOnInvoice: merged.showPreviousDebtOnInvoice !== false
            }));
          } catch (_) {}
          if (merged.theme) applyTheme(merged.theme);
          if (merged.primaryColor) applyPrimaryColor(merged.primaryColor);
          if (merged.soundsEnabled !== undefined) soundManager.setEnabled(merged.soundsEnabled);
          if (merged.soundVolume !== undefined) soundManager.setVolume(merged.soundVolume);
          alert('تم استيراد وحفظ الإعدادات بنجاح!');
        } catch (error) {
          alert('خطأ في ملف الإعدادات!');
        }
      };
      reader.readAsText(file);
    }
    event.target.value = '';
  };

  const renderGeneralSettings = () => (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <label className="block text-sm font-medium text-[var(--text-secondary)] mb-2">اسم الشركة</label>
          <input
            type="text"
            value={settings.companyName}
            onChange={(e) => handleSettingChange('companyName', e.target.value)}
            className="input-modern w-full px-3 py-2 text-right"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-[var(--text-secondary)] mb-2">هاتف الشركة</label>
          <input
            type="tel"
            value={settings.companyPhone}
            onChange={(e) => handleSettingChange('companyPhone', e.target.value)}
            className="input-modern w-full px-3 py-2 text-right"
          />
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-[var(--text-secondary)] mb-2">عنوان الشركة</label>
        <textarea
          value={settings.companyAddress}
          onChange={(e) => handleSettingChange('companyAddress', e.target.value)}
          rows={3}
          className="input-modern w-full px-3 py-2 text-right"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div>
          <label className="block text-sm font-medium text-[var(--text-secondary)] mb-2">العملة</label>
          <select
            value={settings.currency}
            onChange={(e) => handleSettingChange('currency', e.target.value)}
            className="input-modern w-full px-3 py-2 text-right"
          >
            <option value="EGP">جنيه مصري (EGP)</option>
            <option value="SAR">ريال سعودي (SAR)</option>
            <option value="USD">دولار أمريكي (USD)</option>
            <option value="EUR">يورو (EUR)</option>
            <option value="AED">درهم إماراتي (AED)</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-[var(--text-secondary)] mb-2">اللغة</label>
          <select
            value={settings.language}
            onChange={(e) => handleSettingChange('language', e.target.value)}
            className="input-modern w-full px-3 py-2 text-right"
          >
            <option value="ar">العربية</option>
            <option value="en">English</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-[var(--text-secondary)] mb-2">المنطقة الزمنية</label>
          <select
            value={settings.timezone}
            onChange={(e) => handleSettingChange('timezone', e.target.value)}
            className="input-modern w-full px-3 py-2 text-right"
          >
            <option value="Africa/Cairo">القاهرة (GMT+2)</option>
            <option value="Asia/Riyadh">الرياض (GMT+3)</option>
            <option value="Asia/Dubai">دبي (GMT+4)</option>
            <option value="Europe/London">لندن (GMT+0)</option>
            <option value="America/New_York">نيويورك (GMT-5)</option>
          </select>
        </div>
      </div>
    </div>
  );


  const renderPrinterSettings = () => {
    const previewFonts = getInvoicePrintFontSizes(settings);
    const productPresets = [
      { label: 'صغير', value: 10 },
      { label: 'متوسط', value: 12 },
      { label: 'كبير (موصى به)', value: 13 },
      { label: 'كبير جداً', value: 15 },
      { label: 'ضخم', value: 18 }
    ];

    return (
    <div className="space-y-6">
      {/* التحكم في حجم خط الطباعة والفواتير */}
      <div className="p-5 rounded-2xl border border-indigo-200 bg-white shadow-sm space-y-5" style={{ direction: 'rtl' }}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center">
              <Printer className="h-5 w-5 text-indigo-600" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-800">حجم خط الطباعة في الفاتورة</h3>
              <p className="text-xs text-slate-500">تحكم في حجم خط اسم المنتج وبياناته وباقي نصوص الفاتورة المطبوعة (ينطبق على كل الفواتير فوراً)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              soundManager.play('click');
              handleSettingChange('printProductFontSize', DEFAULT_PRINT_FONT_SETTINGS.printProductFontSize);
              handleSettingChange('printInvoiceFontSize', DEFAULT_PRINT_FONT_SETTINGS.printInvoiceFontSize);
            }}
            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
          >
            استعادة الافتراضي ({DEFAULT_PRINT_FONT_SETTINGS.printProductFontSize} / {DEFAULT_PRINT_FONT_SETTINGS.printInvoiceFontSize})
          </button>
        </div>

        {/* 1. حجم خط اسم المنتج وبياناته */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-sm font-bold text-slate-800">حجم خط اسم المنتج وبياناته (الكمية، السعر، الإجمالي)</label>
            <span className="px-3 py-1 rounded-full bg-indigo-600 text-white text-xs font-extrabold font-mono">
              {previewFonts.productFont} px
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {productPresets.map((preset) => {
              const active = Number(previewFonts.productFont) === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => {
                    soundManager.play('click');
                    handleSettingChange('printProductFontSize', preset.value);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50 hover:border-indigo-300'
                  }`}
                >
                  {preset.label} ({preset.value})
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleSettingChange('printProductFontSize', Math.max(9, Number(previewFonts.productFont) - 0.5))}
              className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-black text-lg flex items-center justify-center cursor-pointer"
              title="تصغير"
            >
              −
            </button>
            <input
              type="range"
              min="9"
              max="22"
              step="0.5"
              value={previewFonts.productFont}
              onChange={(e) => handleSettingChange('printProductFontSize', parseFloat(e.target.value))}
              className="flex-1 accent-indigo-600 cursor-pointer"
            />
            <button
              type="button"
              onClick={() => handleSettingChange('printProductFontSize', Math.min(22, Number(previewFonts.productFont) + 0.5))}
              className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-black text-lg flex items-center justify-center cursor-pointer"
              title="تكبير"
            >
              +
            </button>
          </div>
        </div>

        {/* 2. حجم الخط العام لباقي الفاتورة */}
        <div className="space-y-2.5 pt-3 border-t border-slate-100">
          <div className="flex items-center justify-between">
            <label className="text-sm font-bold text-slate-800">حجم الخط العام لباقي الفاتورة (العنوان، العميل، الإجماليات)</label>
            <span className="px-3 py-1 rounded-full bg-slate-700 text-white text-xs font-extrabold font-mono">
              {previewFonts.baseFont} px
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => handleSettingChange('printInvoiceFontSize', Math.max(8, Number(previewFonts.baseFont) - 0.5))}
              className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-black text-lg flex items-center justify-center cursor-pointer"
              title="تصغير"
            >
              −
            </button>
            <input
              type="range"
              min="8"
              max="18"
              step="0.5"
              value={previewFonts.baseFont}
              onChange={(e) => handleSettingChange('printInvoiceFontSize', parseFloat(e.target.value))}
              className="flex-1 accent-slate-700 cursor-pointer"
            />
            <button
              type="button"
              onClick={() => handleSettingChange('printInvoiceFontSize', Math.min(18, Number(previewFonts.baseFont) + 0.5))}
              className="w-9 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-black text-lg flex items-center justify-center cursor-pointer"
              title="تكبير"
            >
              +
            </button>
          </div>
        </div>

        {/* 3. معاينة فورية لشكل الفاتورة المطبوعة */}
        <div className="pt-3 border-t border-slate-100">
          <div className="text-xs font-bold text-slate-500 mb-2">👁️ معاينة فورية لشكل الطباعة:</div>
          <div className="bg-white border-2 border-slate-300 rounded-xl p-4 text-black shadow-inner overflow-x-auto" style={{ direction: 'rtl', fontFamily: 'Almarai, Arial, sans-serif' }}>
            <div style={{ fontSize: `${previewFonts.storeTitleFont}px`, fontWeight: 900, marginBottom: '2px' }}>
              {settings.companyName || 'الأمين للأدوات الصحية'}
            </div>
            <div style={{ fontSize: `${previewFonts.baseFont}px`, fontWeight: 800, marginBottom: '8px', color: '#334155' }}>
              العميل: <strong style={{ fontSize: `${previewFonts.customerNameFont}px`, color: '#000' }}>أحمد محمد</strong> — طريقة الدفع: <strong>نقداً</strong>
            </div>
            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '8px' }}>
              <thead>
                <tr>
                  <th style={{ backgroundColor: '#000', color: '#fff', border: '1.5px solid #000', padding: '5px 6px', fontSize: `${previewFonts.tableHeaderFont}px`, fontWeight: 900, textAlign: 'center', width: '7%' }}>م</th>
                  <th style={{ backgroundColor: '#000', color: '#fff', border: '1.5px solid #000', padding: '5px 6px', fontSize: `${previewFonts.tableHeaderFont}px`, fontWeight: 900, textAlign: 'right' }}>بيان المنتجات</th>
                  <th style={{ backgroundColor: '#000', color: '#fff', border: '1.5px solid #000', padding: '5px 6px', fontSize: `${previewFonts.tableHeaderFont}px`, fontWeight: 900, textAlign: 'center', width: '12%' }}>الكمية</th>
                  <th style={{ backgroundColor: '#000', color: '#fff', border: '1.5px solid #000', padding: '5px 6px', fontSize: `${previewFonts.tableHeaderFont}px`, fontWeight: 900, textAlign: 'center', width: '16%' }}>سعر الوحدة</th>
                  <th style={{ backgroundColor: '#000', color: '#fff', border: '1.5px solid #000', padding: '5px 6px', fontSize: `${previewFonts.tableHeaderFont}px`, fontWeight: 900, textAlign: 'center', width: '18%' }}>الإجمالي</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ border: '1px solid #000', padding: '5px 6px', fontSize: `${previewFonts.productFont}px`, fontWeight: 900, textAlign: 'center' }}>1</td>
                  <td style={{ border: '1px solid #000', padding: '5px 6px', fontSize: `${previewFonts.productNameFont}px`, fontWeight: 900 }}>متر مواسير 1.5 بوصه 3مم سمارت</td>
                  <td style={{ border: '1px solid #000', padding: '5px 6px', fontSize: `${previewFonts.productFont}px`, fontWeight: 900, textAlign: 'center' }}>2</td>
                  <td style={{ border: '1px solid #000', padding: '5px 6px', fontSize: `${previewFonts.productFont}px`, fontWeight: 900, textAlign: 'center' }}>84.25</td>
                  <td style={{ border: '1px solid #000', padding: '5px 6px', fontSize: `${previewFonts.productFont}px`, fontWeight: 900, textAlign: 'center' }}>168.5</td>
                </tr>
              </tbody>
            </table>
            <div style={{ display: 'flex', justifyContent: 'flex-end', fontSize: `${previewFonts.totalRowFont}px`, fontWeight: 900 }}>
              إجمالي الفاتورة: 168.5 ج.م
            </div>
          </div>
        </div>
      </div>

      {/* حجم ورق الطباعة وخيارات الفاتورة */}
      <div className="p-5 rounded-2xl border border-slate-200 bg-white shadow-sm space-y-5" style={{ direction: 'rtl' }}>
        <div className="space-y-2">
          <label className="block text-sm font-bold text-slate-800">حجم ورق الطباعة</label>
          <p className="text-xs text-slate-500">اختر مقاس الورق المستخدم في الطابعة (يُطبَّق تلقائياً عند طباعة أي فاتورة)</p>
          <select
            value={previewFonts.paperSize}
            onChange={(e) => {
              soundManager.play('click');
              handleSettingChange('paperSize', e.target.value);
            }}
            className="input-modern appearance-none w-full md:w-1/2 px-3 py-2.5 text-right font-bold text-slate-800 bg-white cursor-pointer"
          >
            {PRINT_PAPER_SIZES.map((p) => (
              <option key={p.value} value={p.value} className="bg-white text-slate-800">
                {p.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-xl">
          <div>
            <h4 className="font-bold text-slate-800 text-sm">إظهار الحساب السابق للعميل</h4>
            <p className="text-xs text-slate-500 mt-0.5">طباعة رصيد الحساب السابق والمديونية الإجمالية على الفاتورة المطبوعة</p>
          </div>
          <label className="relative inline-flex items-center cursor-pointer">
            <input
              type="checkbox"
              checked={settings.showPreviousDebtOnInvoice !== false}
              onChange={(e) => handleSettingChange('showPreviousDebtOnInvoice', e.target.checked)}
              className="sr-only peer"
            />
            <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
          </label>
        </div>
      </div>
    </div>
    );
  };

  const renderUserSettings = () => {
    const activeUsers = users.filter(user => user.status === 'active').length;
    const inactiveUsers = users.filter(user => user.status === 'inactive').length;
    const adminUsers = users.filter(user => user.role === 'admin').length;
    const managerUsers = users.filter(user => user.role === 'manager').length;
    const cashierUsers = users.filter(user => user.role === 'cashier').length;

    return (
      <div className="space-y-6">
        {/* Header */}
        <div className="flex justify-between items-center">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">إدارة المستخدمين</h2>
          <div className="flex space-x-3">
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                soundManager.play('delete');
                clearAndResetUsers();
              }}
              className="bg-red-600 bg-opacity-20 text-[var(--text-primary)] px-4 py-2 rounded-lg hover:bg-opacity-30 transition-all duration-200 flex items-center border border-red-500 border-opacity-30 min-h-[40px] cursor-pointer"
              style={{
                pointerEvents: 'auto',
                zIndex: 10,
                position: 'relative'
              }}
              title="مسح جميع المستخدمين وإعادة تعيين النظام"
            >
              <Trash2 className="h-4 w-4 mr-2" />
              مسح وإعادة تعيين
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                soundManager.play('refresh');
                resetToDefaultUsers();
              }}
              className="bg-orange-600 bg-opacity-20 text-[var(--text-primary)] px-4 py-2 rounded-lg hover:bg-opacity-30 transition-all duration-200 flex items-center border border-orange-500 border-opacity-30 min-h-[40px] cursor-pointer"
              style={{
                pointerEvents: 'auto',
                zIndex: 10,
                position: 'relative'
              }}
              title="إعادة تعيين المستخدمين الافتراضيين"
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              إعادة تعيين
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                soundManager.play('openWindow');
                setShowAddUserModal(true);
              }}
              className="bg-green-600 bg-opacity-20 text-[var(--text-primary)] px-4 py-2 rounded-lg hover:bg-opacity-30 transition-all duration-200 flex items-center border border-green-500 border-opacity-30 min-h-[40px] cursor-pointer"
              style={{
                pointerEvents: 'auto',
                zIndex: 10,
                position: 'relative'
              }}
            >
              <Plus className="h-4 w-4 mr-2" />
              إضافة مستخدم
            </button>
          </div>
        </div>

        {/* User Statistics */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          <div className="glass-card p-4 text-center">
            <div className="text-2xl font-bold text-[var(--text-primary)]">{users.length}</div>
            <div className="text-sm text-[var(--text-secondary)]">إجمالي المستخدمين</div>
          </div>
          <div className="glass-card p-4 text-center">
            <div className="text-2xl font-bold text-green-400">{activeUsers}</div>
            <div className="text-sm text-[var(--text-secondary)]">نشط</div>
          </div>
          <div className="glass-card p-4 text-center">
            <div className="text-2xl font-bold text-red-400">{inactiveUsers}</div>
            <div className="text-sm text-[var(--text-secondary)]">غير نشط</div>
          </div>
          <div className="glass-card p-4 text-center">
            <div className="text-2xl font-bold text-yellow-400">{managerUsers}</div>
            <div className="text-sm text-[var(--text-secondary)]">مدير</div>
          </div>
          <div className="glass-card p-4 text-center">
            <div className="text-2xl font-bold text-blue-400">{cashierUsers}</div>
            <div className="text-sm text-[var(--text-secondary)]">كاشير</div>
          </div>
        </div>

        {/* Users Table */}
        <div className="glass-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-white bg-opacity-10">
                <tr>
                  <th className="px-6 py-3 text-right text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">المستخدم</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">البريد الإلكتروني</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">الهاتف</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">الدور</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">الحالة</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">آخر دخول</th>
                  <th className="px-6 py-3 text-right text-xs font-medium text-[var(--text-secondary)] uppercase tracking-wider">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white divide-opacity-10">
                {users.map((user) => (
                  <tr key={user.id} className="hover:bg-white hover:bg-opacity-5">
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        <div className="flex-shrink-0 h-10 w-10">
                          <div className={`h-10 w-10 rounded-full flex items-center justify-center ${user.name === 'admin' && user.role === 'admin'
                            ? 'bg-gradient-to-r from-red-500 to-pink-500'
                            : 'bg-gradient-to-r from-purple-500 to-blue-500'
                            }`}>
                            <User className="h-5 w-5 text-[var(--text-primary)]" />
                          </div>
                        </div>
                        <div className="mr-4">
                          <div className={`text-sm font-medium ${user.name === 'admin' && user.role === 'admin'
                            ? 'text-red-300 font-bold'
                            : 'text-[var(--text-primary)]'
                            }`}>
                            {user.name}
                            {user.name === 'admin' && user.role === 'admin' && (
                              <span className="ml-2 text-xs bg-red-500 bg-opacity-30 px-2 py-1 rounded-full">رئيسي</span>
                            )}
                          </div>
                          <div className="text-sm text-[var(--text-secondary)]">ID: {user.id}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        <Mail className="h-4 w-4 text-[var(--text-secondary)] mr-2" />
                        <div className="text-sm text-[var(--text-primary)]">{user.email}</div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        <Phone className="h-4 w-4 text-[var(--text-secondary)] mr-2" />
                        <div className="text-sm text-[var(--text-primary)]">{user.phone}</div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${user.role === 'admin'
                        ? 'bg-red-100 text-red-800'
                        : user.role === 'manager'
                          ? 'bg-yellow-100 text-yellow-800'
                          : 'bg-green-100 text-green-800'
                        }`}>
                        {user.role === 'admin' ? 'مدير عام' : user.role === 'manager' ? 'مدير متجر' : 'كاشير'}
                      </span>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <button
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          soundManager.play('update');
                          toggleUserStatus(user.id);
                        }}
                        className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full transition-all duration-200 min-h-[30px] cursor-pointer ${user.status === 'active'
                          ? 'bg-green-100 text-green-800 hover:bg-green-200'
                          : 'bg-red-100 text-red-800 hover:bg-red-200'
                          }`}
                        style={{
                          pointerEvents: 'auto',
                          zIndex: 10,
                          position: 'relative'
                        }}
                      >
                        {user.status === 'active' ? 'نشط' : 'غير نشط'}
                      </button>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-[var(--text-secondary)]">
                      {user.lastLogin ? formatDate(user.lastLogin) : 'لم يسجل دخول'}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium">
                      <div className="flex space-x-2">
                        {!(user.name === 'admin' && user.role === 'admin') ? (
                          <>
                            <button
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                soundManager.play('update');
                                openEditModal(user);
                              }}
                              className="text-blue-400 hover:text-blue-300 transition-all duration-200 p-2 hover:bg-blue-500 hover:bg-opacity-20 rounded-lg min-w-[35px] min-h-[35px] flex items-center justify-center cursor-pointer"
                              title="تعديل"
                              style={{
                                pointerEvents: 'auto',
                                zIndex: 10,
                                position: 'relative'
                              }}
                            >
                              <Edit className="h-4 w-4" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                soundManager.play('delete');
                                deleteUser(user.id);
                              }}
                              className="text-red-400 hover:text-red-300 transition-all duration-200 p-2 hover:bg-red-500 hover:bg-opacity-20 rounded-lg min-w-[35px] min-h-[35px] flex items-center justify-center cursor-pointer"
                              title="حذف"
                              style={{
                                pointerEvents: 'auto',
                                zIndex: 10,
                                position: 'relative'
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        ) : (
                          <span className="text-gray-500 text-xs">مستخدم محمي</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    );
  };

  const renderBackupSettings = () => (
    <BackupManager />
  );

  const renderNotificationSettings = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between p-4 bg-white bg-opacity-10 rounded-lg">
        <div>
          <h4 className="font-medium text-[var(--text-primary)]">إشعارات البريد الإلكتروني</h4>
          <p className="text-sm text-[var(--text-secondary)]">إرسال إشعارات عبر البريد الإلكتروني</p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={settings.emailNotifications}
            onChange={(e) => handleSettingChange('emailNotifications', e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-white bg-opacity-20 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
        </label>
      </div>

      <div className="flex items-center justify-between p-4 bg-white bg-opacity-10 rounded-lg">
        <div>
          <h4 className="font-medium text-[var(--text-primary)]">إشعارات الرسائل النصية</h4>
          <p className="text-sm text-[var(--text-secondary)]">إرسال إشعارات عبر الرسائل النصية</p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={settings.smsNotifications}
            onChange={(e) => handleSettingChange('smsNotifications', e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-white bg-opacity-20 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
        </label>
      </div>

      <div className="flex items-center justify-between p-4 bg-white bg-opacity-10 rounded-lg">
        <div>
          <h4 className="font-medium text-[var(--text-primary)]">تنبيهات المخزون المنخفض</h4>
          <p className="text-sm text-[var(--text-secondary)]">إشعار عند انخفاض مخزون المنتجات</p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={settings.lowStockAlerts}
            onChange={(e) => handleSettingChange('lowStockAlerts', e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-white bg-opacity-20 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
        </label>
      </div>

      <div className="flex items-center justify-between p-4 bg-white bg-opacity-10 rounded-lg">
        <div>
          <h4 className="font-medium text-[var(--text-primary)]">تقارير المبيعات</h4>
          <p className="text-sm text-[var(--text-secondary)]">إرسال تقارير المبيعات الدورية</p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={settings.salesReports}
            onChange={(e) => handleSettingChange('salesReports', e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-white bg-opacity-20 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
        </label>
      </div>
    </div>
  );

  const renderAppearanceSettings = () => (
    <div className="space-y-6">
      <div>
        <label className="block text-sm font-medium text-[var(--text-secondary)] mb-2">المظهر</label>
        <div className="grid grid-cols-2 gap-4">
          <button
            onClick={() => { soundManager.play('click'); handleSettingChange('theme', 'light'); }}
            className={`p-4 rounded-lg border-2 flex flex-col items-center transition-all ${settings.theme === 'light'
              ? 'border-purple-600 bg-purple-600 text-white shadow-md'
              : 'border-slate-200 border-opacity-50 bg-white bg-opacity-5 text-slate-500 hover:bg-opacity-10'
              }`}
          >
            <Monitor className="h-6 w-6 mb-2" />
            <span className="text-sm font-medium">فاتح</span>
          </button>
          <button
            onClick={() => { soundManager.play('click'); handleSettingChange('theme', 'dark'); }}
            className={`p-4 rounded-lg border-2 flex flex-col items-center transition-all ${settings.theme === 'dark'
              ? 'border-purple-600 bg-purple-600 text-white shadow-md'
              : 'border-slate-200 border-opacity-50 bg-white bg-opacity-5 text-slate-500 hover:bg-opacity-10'
              }`}
          >
            <Monitor className="h-6 w-6 mb-2" />
            <span className="text-sm font-medium">داكن</span>
          </button>
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-[var(--text-secondary)] mb-2">اللون الأساسي</label>
        <div className="flex space-x-3 mb-4">
          {['#8B5CF6', '#3B82F6', '#10B981', '#F59E0B', '#EF4444'].map(color => (
            <button
              key={color}
              onClick={() => { soundManager.play('click'); handleSettingChange('primaryColor', color); }}
              className={`w-12 h-12 rounded-lg border-2 ${settings.primaryColor === color ? 'border-white' : 'border-white border-opacity-30'
                }`}
              style={{ backgroundColor: color }}
            />
          ))}
        </div>

        {/* زر إعادة تعيين المظهر */}
        <button
          onClick={() => {
            soundManager.play('click');
            resetAppearanceToDefault();
          }}
          className="w-full p-3 bg-gray-600 bg-opacity-20 hover:bg-opacity-30 text-[var(--text-primary)] rounded-lg border border-gray-500 border-opacity-30 flex items-center justify-center space-x-2 transition-all duration-200"
        >
          <RefreshCw className="h-4 w-4" />
          <span className="text-sm font-medium">إعادة تعيين المظهر للألوان الأساسية</span>
        </button>
      </div>

      <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-lg">
        <div>
          <h4 className="font-medium text-[var(--text-primary)]">طي القائمة الجانبية</h4>
          <p className="text-sm text-[var(--text-secondary)]">تصغير القائمة الجانبية لتوسيع مساحة العمل</p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={settings.sidebarCollapsed}
            onChange={(e) => handleSettingChange('sidebarCollapsed', e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
        </label>
      </div>
    </div>
  );

  const renderSoundSettings = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-lg">
        <div>
          <h4 className="font-medium text-[var(--text-primary)]">تفعيل الأصوات</h4>
          <p className="text-sm text-[var(--text-secondary)]">تشغيل الأصوات في جميع العمليات</p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(settings.soundsEnabled)}
            onChange={(e) => {
              const nextVal = e.target.checked;
              handleSettingChange('soundsEnabled', nextVal);
              if (nextVal) setTimeout(() => soundManager.play('click'), 0);
            }}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
        </label>
      </div>

      {settings.soundsEnabled && (
        <>
          <div>
            <label className="block text-sm font-medium text-[var(--text-secondary)] mb-2">
              مستوى الصوت: {Math.round((Number(settings.soundVolume) || 0) * 100)}%
            </label>
            <input
              type="range"
              min="0"
              max="1"
              step="0.1"
              value={Number(settings.soundVolume) || 0}
              onChange={(e) => {
                const vol = parseFloat(e.target.value);
                handleSettingChange('soundVolume', vol);
                setTimeout(() => soundManager.play('click'), 0);
              }}
              className="w-full h-2 bg-slate-200 rounded-lg cursor-pointer accent-purple-600"
            />
          </div>

          <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-lg">
            <div>
              <h4 className="font-medium text-[var(--text-primary)]">أصوات النقر</h4>
              <p className="text-sm text-[var(--text-secondary)]">أصوات النقر على الأزرار والحقول</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settings.clickSounds)}
                onChange={(e) => {
                  const nextVal = e.target.checked;
                  handleSettingChange('clickSounds', nextVal);
                  if (nextVal) setTimeout(() => soundManager.play('click'), 0);
                }}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
            </label>
          </div>

          <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-lg">
            <div>
              <h4 className="font-medium text-[var(--text-primary)]">أصوات الإشعارات</h4>
              <p className="text-sm text-[var(--text-secondary)]">أصوات النجاح والخطأ والإشعارات</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settings.notificationSounds)}
                onChange={(e) => {
                  handleSettingChange('notificationSounds', e.target.checked);
                }}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
            </label>
          </div>

          <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-lg">
            <div>
              <h4 className="font-medium text-[var(--text-primary)]">أصوات النظام</h4>
              <p className="text-sm text-[var(--text-secondary)]">أصوات العمليات والطباعة والحفظ</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(settings.systemSounds)}
                onChange={(e) => {
                  handleSettingChange('systemSounds', e.target.checked);
                }}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-300 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
            </label>
          </div>

          <div className="p-4 bg-blue-50 rounded-lg border border-blue-200">
            <h4 className="font-bold text-blue-800 mb-2">🎵 اختبار الأصوات</h4>
            <div className="flex gap-2">
              <button
                onClick={() => soundManager.play('click')}
                className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg text-sm cursor-pointer"
              >
                نقر
              </button>
              <button
                onClick={() => soundManager.play('success')}
                className="px-4 py-1.5 bg-green-600 hover:bg-green-700 text-white font-semibold rounded-lg text-sm cursor-pointer"
              >
                نجاح
              </button>
              <button
                onClick={() => soundManager.play('error')}
                className="px-4 py-1.5 bg-red-600 hover:bg-red-700 text-white font-semibold rounded-lg text-sm cursor-pointer"
              >
                خطأ
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );

  const renderSystemSettings = () => (
    <div className="space-y-6">
      <div className="flex items-center justify-between p-4 bg-white bg-opacity-10 rounded-lg">
        <div>
          <h4 className="font-medium text-[var(--text-primary)]">تفعيل إدارة المخزون</h4>
          <p className="text-sm text-[var(--text-secondary)]">عند الإلغاء يمكن البيع دون قيود المخزون</p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={settings.inventoryEnabled}
            onChange={(e) => handleSettingChange('inventoryEnabled', e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-white bg-opacity-20 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
        </label>
      </div>
      <div className="flex items-center justify-between p-4 bg-white bg-opacity-10 rounded-lg">
        <div>
          <h4 className="font-medium text-[var(--text-primary)]">وضع الصيانة</h4>
          <p className="text-sm text-[var(--text-secondary)]">إيقاف النظام مؤقتاً للصيانة</p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={settings.maintenanceMode}
            onChange={(e) => handleSettingChange('maintenanceMode', e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-white bg-opacity-20 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
        </label>
      </div>

      <div className="flex items-center justify-between p-4 bg-white bg-opacity-10 rounded-lg">
        <div>
          <h4 className="font-medium text-[var(--text-primary)]">وضع التطوير</h4>
          <p className="text-sm text-[var(--text-secondary)]">عرض معلومات إضافية للمطورين</p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={settings.debugMode}
            onChange={(e) => handleSettingChange('debugMode', e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-white bg-opacity-20 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
        </label>
      </div>

      <div className="flex items-center justify-between p-4 bg-white bg-opacity-10 rounded-lg">
        <div>
          <h4 className="font-medium text-[var(--text-primary)]">التحليلات</h4>
          <p className="text-sm text-[var(--text-secondary)]">جمع بيانات الاستخدام لتحسين النظام</p>
        </div>
        <label className="relative inline-flex items-center cursor-pointer">
          <input
            type="checkbox"
            checked={settings.analyticsEnabled}
            onChange={(e) => handleSettingChange('analyticsEnabled', e.target.checked)}
            className="sr-only peer"
          />
          <div className="w-11 h-6 bg-white bg-opacity-20 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-purple-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
        </label>
      </div>

      <div className="bg-yellow-500 bg-opacity-20 border border-yellow-500 border-opacity-30 rounded-lg p-4">
        <div className="flex items-center">
          <AlertTriangle className="h-5 w-5 text-yellow-300 mr-2" />
          <div>
            <h4 className="font-medium text-yellow-200">تنبيه مهم</h4>
            <p className="text-sm text-yellow-300 mt-1">
              تغيير هذه الإعدادات قد يؤثر على أداء النظام. تأكد من فهمك للعواقب قبل التغيير.
            </p>
          </div>
        </div>
      </div>
    </div>
  );


  const renderTabContent = () => {
    switch (activeTab) {
      case 'store': return <StoreSettings />;
      case 'printer': return renderPrinterSettings();
      case 'users': return renderUserSettings();
      case 'backup': return renderBackupSettings();
      case 'data': return <DataManager />;
      case 'notifications': return renderNotificationSettings();
      case 'appearance': return renderAppearanceSettings();
      case 'sounds': return renderSoundSettings();
      case 'system': return renderSystemSettings();
      default: return <StoreSettings />;
    }
  };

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
            <h1 className="text-sm md:text-base lg:text-lg xl:text-xl font-bold text-[var(--text-primary)] mb-2 md:mb-3">
              الإعدادات
            </h1>
            <p className="text-[var(--text-secondary)] text-xs md:text-xs lg:text-sm xl:text-sm font-medium">إدارة إعدادات {settings.companyName || 'الأمين للأدوات الصحية'}</p>
          </div>
          <div className="flex flex-col sm:flex-row space-y-3 sm:space-y-0 sm:space-x-3">
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                soundManager.play('save');
                saveSettings();
              }}
              className="btn-primary flex items-center px-3 md:px-4 py-2 md:py-3 text-xs md:text-xs lg:text-sm font-semibold min-h-[40px] cursor-pointer"
              style={{
                pointerEvents: 'auto',
                zIndex: 10,
                position: 'relative'
              }}
            >
              <Save className="h-4 w-4 md:h-5 md:w-5 mr-2" />
              حفظ الإعدادات
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 md:gap-6">
          {/* Tabs */}
          <div className="lg:col-span-1">
            <div className="glass-card hover-lift animate-fadeInLeft p-4" style={{ animationDelay: '0.1s' }}>
              <nav className="space-y-2">
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        soundManager.play('click');
                        setActiveTab(tab.id);
                      }}
                      className={`w-full flex items-center p-3 rounded-lg transition-all duration-200 min-h-[50px] cursor-pointer ${activeTab === tab.id
                        ? 'bg-purple-600 text-white shadow-md'
                        : 'text-[var(--text-secondary)] hover:bg-purple-50 hover:text-purple-600'
                        }`}
                      style={{
                        pointerEvents: 'auto',
                        zIndex: 10,
                        position: 'relative'
                      }}
                    >
                      <Icon className="h-5 w-5 mr-3" />
                      <span className="font-medium">{tab.name}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Import/Export */}
            <div className="glass-card hover-lift animate-fadeInLeft p-4 mt-4 md:mt-6" style={{ animationDelay: '0.2s' }}>
              <h3 className="font-bold text-[var(--text-primary)] mb-4">إدارة الإعدادات</h3>
              <div className="space-y-3">
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    soundManager.play('save');
                    exportSettings();
                  }}
                  className="w-full bg-blue-600 bg-opacity-20 text-[var(--text-primary)] px-4 py-2 rounded-lg hover:bg-opacity-30 transition-all duration-200 flex items-center justify-center border border-blue-500 border-opacity-30 min-h-[40px] cursor-pointer"
                  style={{
                    pointerEvents: 'auto',
                    zIndex: 10,
                    position: 'relative'
                  }}
                >
                  <Download className="h-4 w-4 mr-2" />
                  تصدير الإعدادات
                </button>
                <label className="w-full bg-green-600 bg-opacity-20 text-[var(--text-primary)] px-4 py-2 rounded-lg hover:bg-opacity-30 transition-all duration-200 flex items-center justify-center cursor-pointer border border-green-500 border-opacity-30 min-h-[40px]"
                  style={{
                    pointerEvents: 'auto',
                    zIndex: 10,
                    position: 'relative'
                  }}
                >
                  <Upload className="h-4 w-4 mr-2" />
                  استيراد الإعدادات
                  <input
                    type="file"
                    accept=".json"
                    onChange={importSettings}
                    className="hidden"
                  />
                </label>
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    soundManager.play('warning');
                    resetSettings();
                  }}
                  className="w-full bg-red-600 bg-opacity-20 text-[var(--text-primary)] px-4 py-2 rounded-lg hover:bg-opacity-30 transition-all duration-200 flex items-center justify-center border border-red-500 border-opacity-30 min-h-[40px] cursor-pointer"
                  style={{
                    pointerEvents: 'auto',
                    zIndex: 10,
                    position: 'relative'
                  }}
                >
                  <RefreshCw className="h-4 w-4 mr-2" />
                  إعادة تعيين
                </button>
              </div>
            </div>
          </div>

          {/* Content */}
          <div className="lg:col-span-3">
            <div className="glass-card hover-lift animate-fadeInRight p-4 md:p-6" style={{ animationDelay: '0.3s' }}>
              {renderTabContent()}
            </div>
          </div>
        </div>
      </div>

      {/* Add User Modal - خارج الكارد الرئيسي تماماً */}
      {showAddUserModal && (
        <div
          className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-[9999] backdrop-blur-sm"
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
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold text-slate-800">إضافة مستخدم جديد</h3>
              <button
                onClick={() => { soundManager.play('closeWindow'); setShowAddUserModal(false); }}
                className="text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
              >
                <XCircle className="h-6 w-6" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">الاسم</label>
                <input
                  type="text"
                  value={newUser.name}
                  onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                  placeholder="اسم المستخدم"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">البريد الإلكتروني</label>
                <input
                  type="email"
                  value={newUser.email}
                  onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                  placeholder="example@store.com"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">الهاتف</label>
                <input
                  type="tel"
                  value={newUser.phone}
                  onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                  placeholder="01234567890"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">كلمة المرور</label>
                <input
                  type="password"
                  value={newUser.password}
                  onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                  placeholder="كلمة المرور (6 أحرف على الأقل)"
                />
                {newUser.password && (
                  <div className="mt-2">
                    <div className="flex items-center space-x-2">
                      <div className="flex-1 bg-gray-700 rounded-full h-2">
                        <div
                          className={`h-2 rounded-full transition-all duration-300 ${newUser.password.length < 6
                            ? 'bg-red-500 w-1/3'
                            : newUser.password.length < 8
                              ? 'bg-yellow-500 w-2/3'
                              : 'bg-green-500 w-full'
                            }`}
                        ></div>
                      </div>
                      <span className={`text-xs ${newUser.password.length < 6
                        ? 'text-red-400'
                        : newUser.password.length < 8
                          ? 'text-yellow-400'
                          : 'text-green-400'
                        }`}>
                        {newUser.password.length < 6
                          ? 'ضعيفة'
                          : newUser.password.length < 8
                            ? 'متوسطة'
                            : 'قوية'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">الدور</label>
                <select
                  value={newUser.role}
                  onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                >
                  <option value="cashier">كاشير</option>
                  <option value="manager">مدير متجر</option>
                  <option value="admin">مدير عام</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => { soundManager.play('closeWindow'); setShowAddUserModal(false); }}
                className="px-4 py-2 text-slate-600 hover:text-slate-900 font-semibold transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={() => { addUser(); }}
                className="bg-green-600 hover:bg-green-700 text-white font-bold px-5 py-2 rounded-lg transition-colors cursor-pointer"
              >
                إضافة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit User Modal - خارج الكارد الرئيسي تماماً */}
      {showEditUserModal && editingUser && (
        <div
          className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center z-[9999] backdrop-blur-sm"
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
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold text-slate-800">تعديل المستخدم</h3>
              <button
                onClick={() => { soundManager.play('closeWindow'); setShowEditUserModal(false); }}
                className="text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
              >
                <XCircle className="h-6 w-6" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-1">الاسم</label>
                <input
                  type="text"
                  value={editingUser.name}
                  onChange={(e) => setEditingUser({ ...editingUser, name: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">البريد الإلكتروني</label>
                <input
                  type="email"
                  value={editingUser.email}
                  onChange={(e) => setEditingUser({ ...editingUser, email: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">الهاتف</label>
                <input
                  type="tel"
                  value={editingUser.phone}
                  onChange={(e) => setEditingUser({ ...editingUser, phone: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">الدور</label>
                <select
                  value={editingUser.role}
                  onChange={(e) => setEditingUser({ ...editingUser, role: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                >
                  <option value="cashier">كاشير</option>
                  <option value="manager">مدير متجر</option>
                  <option value="admin">مدير عام</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-[var(--text-secondary)] mb-1">كلمة المرور الجديدة (اختياري)</label>
                <input
                  type="password"
                  value={editingUser.newPassword || ''}
                  onChange={(e) => setEditingUser({ ...editingUser, newPassword: e.target.value })}
                  className="input-modern w-full px-3 py-2 text-right"
                  placeholder="اتركها فارغة للحفاظ على كلمة المرور الحالية"
                />
                {editingUser.newPassword && (
                  <div className="mt-2">
                    <div className="flex items-center space-x-2">
                      <div className="flex-1 bg-gray-700 rounded-full h-2">
                        <div
                          className={`h-2 rounded-full transition-all duration-300 ${editingUser.newPassword.length < 6
                            ? 'bg-red-500 w-1/3'
                            : editingUser.newPassword.length < 8
                              ? 'bg-yellow-500 w-2/3'
                              : 'bg-green-500 w-full'
                            }`}
                        ></div>
                      </div>
                      <span className={`text-xs ${editingUser.newPassword.length < 6
                        ? 'text-red-400'
                        : editingUser.newPassword.length < 8
                          ? 'text-yellow-400'
                          : 'text-green-400'
                        }`}>
                        {editingUser.newPassword.length < 6
                          ? 'ضعيفة'
                          : editingUser.newPassword.length < 8
                            ? 'متوسطة'
                            : 'قوية'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => { soundManager.play('closeWindow'); setShowEditUserModal(false); }}
                className="px-4 py-2 text-slate-600 hover:text-slate-900 font-semibold transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={() => { editUser(); }}
                className="bg-blue-600 hover:bg-blue-700 text-white font-bold px-5 py-2 rounded-lg transition-colors cursor-pointer"
              >
                حفظ التغييرات
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Settings;
