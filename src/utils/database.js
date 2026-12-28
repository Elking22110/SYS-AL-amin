// نظام قاعدة البيانات المحلية باستخدام IndexedDB
import { getCurrentDate } from './dateUtils.js';
import { traceProductObject, getTracedProductId } from './productTrace.js';
import storageOptimizer from './storageOptimizer.js';
import { invalidateCategoryCache } from './categoryService.js';
import { publish, EVENTS } from './observerManager.js';

const SYNCABLE_STORES = ['products', 'categories', 'customers', 'suppliers', 'expenses', 'sales', 'shifts', 'returns', 'users'];

// الحصول على كود المشروع من البيئة لتفادي تداخل البيانات بين المشاريع على نفس الدومين
const getProjectPrefix = () => {
  try {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
    const match = supabaseUrl.match(/https:\/\/([a-z0-9]+)\.supabase\.(co|net)/i);
    return match ? match[1] : 'default';
  } catch (_) {
    return 'default';
  }
};

class DatabaseManager {
  constructor() {
    this.db = null;
    const prefix = getProjectPrefix();
    // ✅ FIX #1: تعيين اسم قاعدة البيانات بشكل صريح — كان undefined مما يسبب فتح IDB باسم "undefined"
    this.dbName = `pos-system-${prefix}`;
    this.version = 10; // رُفع إلى 10 لإضافة جداول suppliers و expenses لضمان التكامل الشامل لجميع الكيانات
    // ✅ FIX #2: Singleton init guard — منع init() من الاستدعاء المتوازي أكثر من مرة واحدة
    this._initPromise = null;
  }

  // تهيئة قاعدة البيانات — محمية بـ Singleton Promise لمنع التنازع
  async init() {
    // ✅ FIX #2: إذا كانت قاعدة البيانات مفتوحة بالفعل، أعد المثيل الحالي فوراً
    if (this.db) {
      return this.db;
    }
    // ✅ FIX #2: إذا كانت عملية الفتح جارية بالفعل، انتظر نفس الـ Promise بدلاً من فتح نسخة جديدة
    if (this._initPromise) {
      return this._initPromise;
    }

    this._initPromise = new Promise((resolve, reject) => {
      console.log(`[DB] فتح قاعدة البيانات: "${this.dbName}" (v${this.version})`);
      const request = indexedDB.open(this.dbName, this.version);

      request.onerror = () => {
        console.error('خطأ في فتح قاعدة البيانات:', request.error);
        if (request.error && request.error.name === 'VersionError') {
          console.warn('⚠️ تم اكتشاف تعارض في إصدار قاعدة البيانات (نسخة قديمة نشطة). جاري إعادة تحميل الصفحة لتطبيق التحديثات...');
          setTimeout(() => {
            window.location.reload();
          }, 500);
        }
        reject(request.error);
      };

      request.onsuccess = () => {
        this.db = request.result;
        // ✅ إضافة معالج لإغلاق DB عند تحديث الإصدار من tab آخر
        this.db.onversionchange = () => {
          console.warn('[DB] تم طلب تحديث الإصدار من نافذة أخرى — إغلاق الاتصال الحالي');
          this.db.close();
          this.db = null;
          this._initPromise = null;
        };
        console.log(`[DB] ✅ تم فتح قاعدة البيانات "${this.dbName}" بنجاح (v${this.db.version})`);
        resolve(this.db);
      };

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        const oldVersion = event.oldVersion;
        const transaction = event.target.transaction;

        // ─── v6: إصلاح unique constraint على barcode في products ───
        if (db.objectStoreNames.contains('products')) {
          const productsStore = transaction.objectStore('products');
          if (productsStore.indexNames.contains('barcode')) {
            productsStore.deleteIndex('barcode');
          }
          productsStore.createIndex('barcode', 'barcode', { unique: false });
        }

        // ─── v7: إزالة unique constraint على email في users و customers ───
        if (oldVersion < 7) {
          if (db.objectStoreNames.contains('users')) {
            const usersStore = transaction.objectStore('users');
            if (usersStore.indexNames.contains('email')) {
              usersStore.deleteIndex('email');
              usersStore.createIndex('email', 'email', { unique: false });
              console.log('[DB v7] ✅ users.email: تم إزالة قيد unique بأمان – لا يوجد فقدان بيانات');
            }
          }
          if (db.objectStoreNames.contains('customers')) {
            const customersStore = transaction.objectStore('customers');
            if (customersStore.indexNames.contains('email')) {
              customersStore.deleteIndex('email');
              customersStore.createIndex('email', 'email', { unique: false });
              console.log('[DB v7] ✅ customers.email: تم إزالة قيد unique بأمان – لا يوجد فقدان بيانات');
            }
          }
        }

        // ─── v8: إزالة unique constraint على name في categories ───
        if (oldVersion < 8) {
          if (db.objectStoreNames.contains('categories')) {
            const categoriesStore = transaction.objectStore('categories');
            if (categoriesStore.indexNames.contains('name')) {
              categoriesStore.deleteIndex('name');
              categoriesStore.createIndex('name', 'name', { unique: false });
              console.log('[DB v8] ✅ categories.name: تم إزالة قيد unique بأمان');
            }
          }
        }

        // ─── v10: إضافة جداول suppliers و expenses لضمان الشمولية ───
        if (!db.objectStoreNames.contains('suppliers')) {
          const suppliersStore = db.createObjectStore('suppliers', { keyPath: 'id' });
          suppliersStore.createIndex('name', 'name', { unique: false });
          suppliersStore.createIndex('phone', 'phone', { unique: false });
          console.log('[DB v10] ✅ suppliers: تم إنشاء جدول الموردين بنجاح');
        }
        if (!db.objectStoreNames.contains('expenses')) {
          const expensesStore = db.createObjectStore('expenses', { keyPath: 'id' });
          expensesStore.createIndex('type', 'type', { unique: false });
          expensesStore.createIndex('date', 'date', { unique: false });
          console.log('[DB v10] ✅ expenses: تم إنشاء جدول المصروفات بنجاح');
        }

        // إنشاء جداول جديدة لو مش موجودة (للتثبيت الجديد)
        this.createStores(db);
      };
    });

    // ✅ FIX #2: في حال فشل الفتح، نسمح بالمحاولة مرة أخرى لاحقاً
    this._initPromise.catch(() => {
      this._initPromise = null;
    });

    return this._initPromise;
  }

  // إنشاء جداول البيانات
  createStores(db) {
    console.log('إنشاء جداول قاعدة البيانات...');
    // جدول المنتجات
    if (!db.objectStoreNames.contains('products')) {
      const productsStore = db.createObjectStore('products', { keyPath: 'id' });
      productsStore.createIndex('name', 'name', { unique: false });
      productsStore.createIndex('category', 'category', { unique: false });
      productsStore.createIndex('barcode', 'barcode', { unique: false });
    }

    // جدول التصنيفات
    if (!db.objectStoreNames.contains('categories')) {
      const categoriesStore = db.createObjectStore('categories', { keyPath: 'id' });
      categoriesStore.createIndex('name', 'name', { unique: false });
    }

    // جدول العملاء
    if (!db.objectStoreNames.contains('customers')) {
      const customersStore = db.createObjectStore('customers', { keyPath: 'id' });
      customersStore.createIndex('name', 'name', { unique: false });
      customersStore.createIndex('phone', 'phone', { unique: true });
      customersStore.createIndex('email', 'email', { unique: false }); // unique: false – البريد ليس مفتاح تعريفي
    }

    // جدول المبيعات
    if (!db.objectStoreNames.contains('sales')) {
      const salesStore = db.createObjectStore('sales', { keyPath: 'id' });
      salesStore.createIndex('date', 'date', { unique: false });
      salesStore.createIndex('customerId', 'customerId', { unique: false });
      salesStore.createIndex('shiftId', 'shiftId', { unique: false });
    }

    // جدول الورديات
    if (!db.objectStoreNames.contains('shifts')) {
      const shiftsStore = db.createObjectStore('shifts', { keyPath: 'id' });
      shiftsStore.createIndex('startTime', 'startTime', { unique: false });
      shiftsStore.createIndex('status', 'status', { unique: false });
    }

    // جدول المرتجعات
    if (!db.objectStoreNames.contains('returns')) {
      const returnsStore = db.createObjectStore('returns', { keyPath: 'id' });
      returnsStore.createIndex('saleId', 'saleId', { unique: false });
      returnsStore.createIndex('date', 'date', { unique: false });
    }

    // جدول المستخدمين
    if (!db.objectStoreNames.contains('users')) {
      const usersStore = db.createObjectStore('users', { keyPath: 'id' });
      usersStore.createIndex('username', 'username', { unique: true });
      usersStore.createIndex('email', 'email', { unique: false }); // unique: false – البريد غير مستخدم كمعرف
    }

    // جدول الإعدادات
    if (!db.objectStoreNames.contains('settings')) {
      db.createObjectStore('settings', { keyPath: 'key' });
    }

    // جدول النسخ الاحتياطية
    if (!db.objectStoreNames.contains('backups')) {
      const backupsStore = db.createObjectStore('backups', { keyPath: 'id' });
      backupsStore.createIndex('date', 'date', { unique: false });
      backupsStore.createIndex('type', 'type', { unique: false });
    }

    // جدول الموردين
    if (!db.objectStoreNames.contains('suppliers')) {
      const suppliersStore = db.createObjectStore('suppliers', { keyPath: 'id' });
      suppliersStore.createIndex('name', 'name', { unique: false });
      suppliersStore.createIndex('phone', 'phone', { unique: false });
    }

    // جدول المصروفات
    if (!db.objectStoreNames.contains('expenses')) {
      const expensesStore = db.createObjectStore('expenses', { keyPath: 'id' });
      expensesStore.createIndex('type', 'type', { unique: false });
      expensesStore.createIndex('date', 'date', { unique: false });
    }

    // جدول الـ Outbox للمزايدات والتغييرات الآمنة
    if (!db.objectStoreNames.contains('sync_outbox')) {
      const outboxStore = db.createObjectStore('sync_outbox', { keyPath: 'operation_id' });
      outboxStore.createIndex('status', 'status', { unique: false });
      outboxStore.createIndex('record_id', 'record_id', { unique: false });
      outboxStore.createIndex('store_name', 'store_name', { unique: false });
    }
    console.log('تم إنشاء جميع جداول قاعدة البيانات بنجاح');
  }

  // إنشاء الجداول المفقودة
  async ensureStoresExist(targetStoreName) {
    if (!this.db) {
      await this.init();
    }

    const requiredStores = ['products', 'categories', 'customers', 'suppliers', 'expenses', 'sales', 'shifts', 'returns', 'users', 'settings', 'backups', 'sync_outbox'];
    if (targetStoreName && !requiredStores.includes(targetStoreName)) {
      requiredStores.push(targetStoreName);
    }
    const missingStores = requiredStores.filter(storeName => !this.db.objectStoreNames.contains(storeName));

    if (missingStores.length > 0) {
      console.log('[DB] جداول مفقودة، جاري ترقية الإصدار:', missingStores);
      const currentVersion = this.db.version || this.version;
      // ✅ إغلاق نظيف مع مسح الـ Singleton guard لإتاحة إعادة الفتح
      this.db.close();
      this.db = null;
      this._initPromise = null;
      this.version = currentVersion + 1;
      await this.init();
    }
  }

  // إشعار نظام المزامنة بحدوث تعديل محلي
  triggerSyncEvent(storeName) {
    try {
      window.dispatchEvent(new CustomEvent('databaseSyncTrigger', { detail: { storeName } }));
    } catch (_) {}
  }

  // إضافة بيانات
  async add(storeName, data) {
    // التأكد من تهيئة قاعدة البيانات
    if (!this.db) {
      await this.init();
    }

    if (data && data.id !== undefined && data.id !== null) {
      data.id = String(data.id);
    }

    if (SYNCABLE_STORES.includes(storeName)) {
      data.updated_at = data.updated_at || new Date().toISOString();
    }

    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject(new Error('قاعدة البيانات غير مهيأة'));
        return;
      }

      const transaction = this.db.transaction([storeName], 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.add(data);

      request.onsuccess = () => {
        resolve(request.result);
        this.triggerSyncEvent(storeName);
      };
      request.onerror = () => reject(request.error);
    });
  }

  // تحديث بيانات
  async update(storeName, data) {
    // التأكد من تهيئة قاعدة البيانات
    if (!this.db) {
      await this.init();
    }

    if (data && data.id !== undefined && data.id !== null) {
      data.id = String(data.id);
    }

    let oldRecord = null;
    const traceId = getTracedProductId();
    if (storeName === 'products' && traceId && data?.id === traceId) {
      try { oldRecord = await this.get(storeName, data.id); } catch (_) {}
    }

    if (SYNCABLE_STORES.includes(storeName)) {
      data.updated_at = data.updated_at || new Date().toISOString();
    }

    if (storeName === 'products' && traceId && data?.id === traceId) {
      traceProductObject('databaseManager', 'update()', oldRecord, data, { file: 'database.js', fn: 'update' });
    }

    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject(new Error('قاعدة البيانات غير مهيأة'));
        return;
      }

      const transaction = this.db.transaction([storeName], 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.put(data);

      request.onsuccess = () => {
        resolve(request.result);
        this.triggerSyncEvent(storeName);
      };
      request.onerror = () => reject(request.error);
    });
  }

  // حذف بيانات (حذف مؤقت للمزامنة Soft Delete)
  async delete(storeName, id) {
    // التأكد من تهيئة قاعدة البيانات
    if (!this.db) {
      await this.init();
    }

    if (id !== undefined && id !== null) {
      id = String(id);
    }

    if (SYNCABLE_STORES.includes(storeName)) {
      try {
        let record = await this.get(storeName, id);
        if (!record) {
          record = { id: String(id) };
        }
        record.sync_status = 'deleted';
        record.updated_at = new Date().toISOString();
        
        return new Promise((resolve, reject) => {
          const transaction = this.db.transaction([storeName], 'readwrite');
          const store = transaction.objectStore(storeName);
          const request = store.put(record);
          request.onsuccess = () => {
            resolve(request.result);
            this.triggerSyncEvent(storeName);
          };
          request.onerror = () => reject(request.error);
        });
      } catch (err) {
        console.error('خطأ في أرشفة الحذف المزامنة:', err);
      }
    }

    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject(new Error('قاعدة البيانات غير مهيأة'));
        return;
      }

      const transaction = this.db.transaction([storeName], 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.delete(id);

      request.onsuccess = () => {
        const numId = Number(id);
        if (typeof id === 'string' && !isNaN(numId) && String(numId) === id) {
          store.delete(numId);
        } else if (typeof id === 'number') {
          store.delete(String(id));
        }
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    });
  }

  // الحذف الفعلي والنهائي محلياً (يستخدمه محرك المزامنة حصراً)
  async deletePhysical(storeName, id) {
    if (!this.db) {
      await this.init();
    }

    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject(new Error('قاعدة البيانات غير مهيأة'));
        return;
      }

      const transaction = this.db.transaction([storeName], 'readwrite');
      const store = transaction.objectStore(storeName);
      const request = store.delete(id);

      request.onsuccess = () => {
        const numId = Number(id);
        if (typeof id === 'string' && !isNaN(numId) && String(numId) === id) {
          store.delete(numId);
        } else if (typeof id === 'number') {
          store.delete(String(id));
        }
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    });
  }

  // الحصول على بيانات (تتخطي السجلات المحذوفة soft-delete)
  async get(storeName, id) {
    // التأكد من تهيئة قاعدة البيانات
    if (!this.db) {
      await this.init();
    }

    if (id !== undefined && id !== null) {
      id = String(id);
    }

    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject(new Error('قاعدة البيانات غير مهيأة'));
        return;
      }

      const transaction = this.db.transaction([storeName], 'readonly');
      const store = transaction.objectStore(storeName);
      const request = store.get(id);

      request.onsuccess = () => {
        const result = request.result;
        const traceId = getTracedProductId();
        if (storeName === 'products' && traceId && String(id) === traceId && result) {
          traceProductObject('databaseManager', 'get()', null, result, { file: 'database.js', fn: 'get', readOnly: true });
        }
        if (result) {
          if (result.sync_status === 'deleted') {
            resolve(null);
          } else {
            resolve(result);
          }
          return;
        }

        // إذا لم يعثر عليه، وكان المعرف نصاً يمثل رقماً، نجرب البحث الرقمي
        const numId = Number(id);
        if (typeof id === 'string' && !isNaN(numId) && String(numId) === id) {
          const retryRequest = store.get(numId);
          retryRequest.onsuccess = () => {
            const retryResult = retryRequest.result;
            if (retryResult && retryResult.sync_status === 'deleted') {
              resolve(null);
            } else {
              resolve(retryResult || null);
            }
          };
          retryRequest.onerror = () => reject(retryRequest.error);
        } else if (typeof id === 'number') {
          // وإذا كان رقماً، نجرب البحث النصي
          const retryRequest = store.get(String(id));
          retryRequest.onsuccess = () => {
            const retryResult = retryRequest.result;
            if (retryResult && retryResult.sync_status === 'deleted') {
              resolve(null);
            } else {
              resolve(retryResult || null);
            }
          };
          retryRequest.onerror = () => reject(retryRequest.error);
        } else {
          resolve(null);
        }
      };
      request.onerror = () => reject(request.error);
    });
  }

  // الحصول على جميع البيانات (تتخطي السجلات المحذوفة soft-delete)
  async getAll(storeName) {
    // التأكد من تهيئة قاعدة البيانات
    if (!this.db) {
      await this.init();
    }

    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject(new Error('قاعدة البيانات غير مهيأة'));
        return;
      }

      const transaction = this.db.transaction([storeName], 'readonly');
      const store = transaction.objectStore(storeName);
      const request = store.getAll();

      request.onsuccess = () => {
        const result = request.result || [];
        if (SYNCABLE_STORES.includes(storeName)) {
          resolve(result.filter(item => item && item.sync_status !== 'deleted'));
        } else {
          resolve(result);
        }
      };
      request.onerror = () => reject(request.error);
    });
  }

  // الحصول على كل شيء للمزامنة (بما فيه المحذوف soft-delete)
  async getAllForSync(storeName) {
    if (!this.db) {
      await this.init();
    }

    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject(new Error('قاعدة البيانات غير مهيأة'));
        return;
      }

      const transaction = this.db.transaction([storeName], 'readonly');
      const store = transaction.objectStore(storeName);
      const request = store.getAll();

      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
    });
  }

  // البحث في البيانات
  async search(storeName, indexName, value) {
    // التأكد من تهيئة قاعدة البيانات
    if (!this.db) {
      await this.init();
    }

    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject(new Error('قاعدة البيانات غير مهيأة'));
        return;
      }

      const transaction = this.db.transaction([storeName], 'readonly');
      const store = transaction.objectStore(storeName);
      const index = store.index(indexName);
      const request = index.getAll(value);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // الحصول على البيانات بفلترة
  async getByRange(storeName, indexName, range) {
    // التأكد من تهيئة قاعدة البيانات
    if (!this.db) {
      await this.init();
    }

    return new Promise((resolve, reject) => {
      if (!this.db) {
        reject(new Error('قاعدة البيانات غير مهيأة'));
        return;
      }

      const transaction = this.db.transaction([storeName], 'readonly');
      const store = transaction.objectStore(storeName);
      const index = store.index(indexName);
      const request = index.getAll(range);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  // تجميع جميع المنتجات بشكل شامل ومطابق بين IndexedDB و LocalStorage لضمان عدم سقوط أي منتج
  async getComprehensiveProducts() {
    let idbProducts = [];
    try {
      idbProducts = await this.getAll('products');
    } catch (e) {
      console.warn('تعذر جلب المنتجات من IndexedDB:', e);
    }

    let lsProducts = [];
    try {
      const rawLs = localStorage.getItem('products');
      lsProducts = rawLs ? JSON.parse(rawLs) : [];
    } catch (e) {
      console.warn('تعذر جلب المنتجات من localStorage:', e);
    }

    const mergedMap = new Map();
    if (Array.isArray(idbProducts)) {
      idbProducts.forEach(p => {
        if (p && (p.id !== undefined && p.id !== null)) mergedMap.set(String(p.id), p);
      });
    }
    if (Array.isArray(lsProducts)) {
      lsProducts.forEach(p => {
        if (p && (p.id !== undefined && p.id !== null)) {
          const sid = String(p.id);
          const existing = mergedMap.get(sid);
          if (!existing) {
            mergedMap.set(sid, p);
          } else {
            const pTime = p.updated_at ? new Date(p.updated_at).getTime() : 0;
            const eTime = existing.updated_at ? new Date(existing.updated_at).getTime() : 0;
            if (pTime > eTime) {
              mergedMap.set(sid, { ...existing, ...p });
            }
          }
        }
      });
    }

    return Array.from(mergedMap.values());
  }

  // تجميع جميع التصنيفات والأصناف الفرعية بشكل شامل ومطابق
  async getComprehensiveCategories() {
    let idbCategories = [];
    try {
      idbCategories = await this.getAll('categories');
    } catch (e) {
      console.warn('تعذر جلب التصنيفات من IndexedDB:', e);
    }

    let lsCategories = [];
    try {
      const raw = localStorage.getItem('productCategories') || localStorage.getItem('categories');
      lsCategories = raw ? JSON.parse(raw) : [];
    } catch (e) {
      console.warn('تعذر جلب التصنيفات من localStorage:', e);
    }

    const mergedMap = new Map();
    if (Array.isArray(idbCategories)) {
      idbCategories.forEach(c => {
        if (c && (c.id !== undefined && c.id !== null)) mergedMap.set(String(c.id), c);
      });
    }
    if (Array.isArray(lsCategories)) {
      lsCategories.forEach(c => {
        if (c && (c.id !== undefined && c.id !== null)) {
          const sid = String(c.id);
          if (!mergedMap.has(sid)) {
            mergedMap.set(sid, c);
          }
        }
      });
    }

    return Array.from(mergedMap.values());
  }

  // تجميع كائن localStorage الاحتياطي الشامل
  getLocalStorageBackupData(comprehensiveProducts = [], comprehensiveCategories = []) {
    return {
      products: comprehensiveProducts,
      productCategories: comprehensiveCategories,
      categories: comprehensiveCategories,
      productImages: JSON.parse(localStorage.getItem('productImages') || '{}'),
      customers: JSON.parse(localStorage.getItem('customers') || '[]'),
      suppliers: JSON.parse(localStorage.getItem('suppliers') || '[]'),
      supplier_supplies: JSON.parse(localStorage.getItem('supplier_supplies') || '[]'),
      supplier_payments: JSON.parse(localStorage.getItem('supplier_payments') || '[]'),
      expenses: JSON.parse(localStorage.getItem('expenses') || '[]'),
      sales: JSON.parse(localStorage.getItem('sales') || '[]'),
      shifts: JSON.parse(localStorage.getItem('shifts') || '[]'),
      activeShift: JSON.parse(localStorage.getItem('activeShift') || 'null'),
      returns: JSON.parse(localStorage.getItem('returns') || '[]'),
      users: JSON.parse(localStorage.getItem('users') || '[]'),
      storeInfo: JSON.parse(localStorage.getItem('storeInfo') || '{}'),
      posSettings: JSON.parse(localStorage.getItem('pos-settings') || '{}'),
      systemSettings: JSON.parse(localStorage.getItem('system-settings') || '{}'),
      manufacturing_waste: JSON.parse(localStorage.getItem('manufacturing_waste') || '[]'),
      notifications: JSON.parse(localStorage.getItem('notifications') || '[]'),
      price_update_logs: JSON.parse(localStorage.getItem('price_update_logs') || '[]')
    };
  }

  // إنشاء نسخة احتياطية شاملة لجميع المنتجات والأصناف وكافة الجداول
  async createBackup(type = 'full') {
    try {
      if (!this.db) {
        await this.init();
      }
      await this.ensureStoresExist();

      const [completeProducts, completeCategories] = await Promise.all([
        this.getComprehensiveProducts(),
        this.getComprehensiveCategories()
      ]);

      const backupData = {
        id: `backup_${Date.now()}`,
        type,
        date: getCurrentDate(),
        metadata: {
          totalProducts: completeProducts.length,
          totalCategories: completeCategories.length,
          version: '2.0',
          system: 'SIS AL AMEEN POS'
        },
        data: {}
      };

      // نسخ جميع الجداول من IndexedDB
      const defaultStores = ['products', 'categories', 'customers', 'suppliers', 'expenses', 'sales', 'shifts', 'returns', 'users', 'settings'];
      const dbStores = this.db ? Array.from(this.db.objectStoreNames).filter(s => s !== 'backups' && s !== 'sync_outbox') : [];
      const stores = Array.from(new Set([...defaultStores, ...dbStores]));

      for (const store of stores) {
        if (store === 'products') {
          backupData.data.products = completeProducts;
        } else if (store === 'categories') {
          backupData.data.categories = completeCategories;
        } else {
          try {
            const idbItems = await this.getAll(store);
            let lsItems = [];
            try {
              const rawLs = localStorage.getItem(store);
              if (rawLs) lsItems = JSON.parse(rawLs);
            } catch (_) {}

            if (Array.isArray(lsItems) && lsItems.length > 0) {
              const mergedMap = new Map();
              (idbItems || []).forEach(item => {
                if (item) {
                  const key = String(item.id ?? item.invoiceId ?? item.shiftId ?? item.key ?? JSON.stringify(item));
                  mergedMap.set(key, item);
                }
              });
              lsItems.forEach(item => {
                if (item) {
                  const key = String(item.id ?? item.invoiceId ?? item.shiftId ?? item.key ?? JSON.stringify(item));
                  if (!mergedMap.has(key)) {
                    mergedMap.set(key, item);
                  }
                }
              });
              backupData.data[store] = Array.from(mergedMap.values());
            } else {
              backupData.data[store] = idbItems || [];
            }
          } catch (error) {
            console.warn(`خطأ في نسخ جدول ${store}:`, error);
            backupData.data[store] = [];
          }
        }
      }

      // نسخ بيانات localStorage الشاملة مع صور المنتجات وكافة الإعدادات
      backupData.data.localStorage = this.getLocalStorageBackupData(completeProducts, completeCategories);

      // حفظ النسخة الاحتياطية في جدول backups
      await this.add('backups', backupData);

      console.log(`✅ تم إنشاء نسخة احتياطية شاملة بنجاح (${backupData.id}) - عدد المنتجات: ${completeProducts.length}، الأصناف: ${completeCategories.length}`);
      return backupData;
    } catch (error) {
      console.error('خطأ في إنشاء النسخة الاحتياطية:', error);
      throw error;
    }
  }

  // استعادة نسخة احتياطية
  async restoreBackup(backupId) {
    try {
      const backup = await this.get('backups', backupId);
      if (!backup) {
        throw new Error('النسخة الاحتياطية غير موجودة');
      }

      const payload = (backup.data && typeof backup.data === 'object' && !Array.isArray(backup.data))
        ? backup.data
        : backup;

      return await this.importData(payload);
    } catch (error) {
      console.error('خطأ في استعادة النسخة الاحتياطية:', error);
      throw error;
    }
  }

  // الحصول على قائمة النسخ الاحتياطية
  async getBackups() {
    return await this.getAll('backups');
  }

  // حذف نسخة احتياطية
  async deleteBackup(backupId) {
    return await this.delete('backups', backupId);
  }

  // تصدير البيانات الشاملة
  async exportData() {
    if (!this.db) {
      await this.init();
    }
    await this.ensureStoresExist();

    const [completeProducts, completeCategories] = await Promise.all([
      this.getComprehensiveProducts(),
      this.getComprehensiveCategories()
    ]);

    const exportData = {
      metadata: {
        exportDate: getCurrentDate(),
        version: '2.0',
        system: 'SIS AL AMEEN POS',
        totalProducts: completeProducts.length,
        totalCategories: completeCategories.length
      },
      products: completeProducts,
      categories: completeCategories
    };

    // تصدير جميع جداول IndexedDB
    const defaultStores = ['customers', 'suppliers', 'expenses', 'sales', 'shifts', 'returns', 'users', 'settings'];
    const dbStores = this.db ? Array.from(this.db.objectStoreNames).filter(s => s !== 'backups' && s !== 'sync_outbox' && s !== 'products' && s !== 'categories') : [];
    const stores = Array.from(new Set([...defaultStores, ...dbStores]));

    for (const store of stores) {
      try {
        const idbItems = await this.getAll(store);
        let lsItems = [];
        try {
          const rawLs = localStorage.getItem(store);
          if (rawLs) lsItems = JSON.parse(rawLs);
        } catch (_) {}

        if (Array.isArray(lsItems) && lsItems.length > 0) {
          const mergedMap = new Map();
          (idbItems || []).forEach(item => {
            if (item) {
              const key = String(item.id ?? item.invoiceId ?? item.shiftId ?? item.key ?? JSON.stringify(item));
              mergedMap.set(key, item);
            }
          });
          lsItems.forEach(item => {
            if (item) {
              const key = String(item.id ?? item.invoiceId ?? item.shiftId ?? item.key ?? JSON.stringify(item));
              if (!mergedMap.has(key)) {
                mergedMap.set(key, item);
              }
            }
          });
          exportData[store] = Array.from(mergedMap.values());
        } else {
          exportData[store] = idbItems || [];
        }
      } catch (error) {
        console.warn(`خطأ في تصدير جدول ${store}:`, error);
        exportData[store] = [];
      }
    }

    // تصدير بيانات localStorage
    exportData.localStorage = this.getLocalStorageBackupData(completeProducts, completeCategories);

    return exportData;
  }

  // تصدير الإعدادات فقط
  async exportSettings() {
    const settingsData = {
      metadata: {
        exportDate: getCurrentDate(),
        version: '1.0',
        system: 'POS System',
        type: 'settings_only'
      },
      settings: await this.getAll('settings'),
      localStorage: {
        storeInfo: JSON.parse(localStorage.getItem('storeInfo') || '{}'),
        posSettings: JSON.parse(localStorage.getItem('pos-settings') || '{}'),
        systemSettings: JSON.parse(localStorage.getItem('system-settings') || '{}')
      }
    };

    return settingsData;
  }

  // استيراد الإعدادات فقط
  async importSettings(data) {
    try {
      // التأكد من تهيئة قاعدة البيانات
      if (!this.db) {
        await this.init();
      }

      // استيراد إعدادات IndexedDB
      if (data.settings && data.settings.length > 0) {
        const transaction = this.db.transaction(['settings'], 'readwrite');
        const store = transaction.objectStore('settings');

        // مسح الإعدادات الموجودة
        await new Promise((resolve, reject) => {
          const clearRequest = store.clear();
          clearRequest.onsuccess = () => resolve();
          clearRequest.onerror = () => reject(clearRequest.error);
        });

        // إضافة الإعدادات الجديدة
        for (const setting of data.settings) {
          await new Promise((resolve, reject) => {
            const request = store.put(setting);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(request.error);
          });
        }
      }

      // استيراد إعدادات localStorage مع تصحيح أسماء المفاتيح المُصدَّرة (posSettings -> pos-settings)
      if (data.localStorage) {
        const keyAliasMap = {
          posSettings: 'pos-settings',
          systemSettings: 'system-settings'
        };
        for (const [key, value] of Object.entries(data.localStorage)) {
          try {
            const targetKey = keyAliasMap[key] || key;
            localStorage.setItem(targetKey, typeof value === 'string' ? value : JSON.stringify(value));
            console.log(`تم استيراد إعداد ${targetKey} إلى localStorage`);
          } catch (error) {
            console.warn(`خطأ في استيراد إعداد ${key}:`, error);
          }
        }
      }

      console.log('تم استيراد الإعدادات بنجاح');
      return true;
    } catch (error) {
      console.error('خطأ في استيراد الإعدادات:', error);
      throw error;
    }
  }

  // استيراد البيانات الشاملة مع استعادة دقيقة لكل المنتجات والأصناف والجداول
  async importData(rawData) {
    if (typeof window !== 'undefined') {
      window.__bypass_sync_proxy__ = true;
    }

    try {
      if (!rawData || typeof rawData !== 'object') {
        throw new Error('بيانات الاستيراد غير صالحة');
      }

      // التأكد من تهيئة قاعدة البيانات
      if (!this.db) {
        await this.init();
      }

      // التأكد من وجود جميع الجداول المطلوبة
      await this.ensureStoresExist();

      // فك التغليف إذا كانت البيانات داخل كائن data
      const data = (rawData.data && typeof rawData.data === 'object' && !Array.isArray(rawData.data))
        ? { ...rawData.data }
        : { ...rawData };

      // 1. استخراج المنتجات والتصنيفات الشاملة من أي مكان وردت فيه في النسخة الاحتياطية
      let sourceProducts = [];
      if (Array.isArray(data.products) && data.products.length > 0) {
        sourceProducts = data.products;
      } else if (data.localStorage && Array.isArray(data.localStorage.products) && data.localStorage.products.length > 0) {
        sourceProducts = data.localStorage.products;
      }

      let sourceCategories = [];
      if (Array.isArray(data.categories) && data.categories.length > 0) {
        sourceCategories = data.categories;
      } else if (data.localStorage && Array.isArray(data.localStorage.productCategories) && data.localStorage.productCategories.length > 0) {
        sourceCategories = data.localStorage.productCategories;
      } else if (data.localStorage && Array.isArray(data.localStorage.categories) && data.localStorage.categories.length > 0) {
        sourceCategories = data.localStorage.categories;
      }

      // ضمان توفر المنتجات والتصنيفات في بيانات الجداول
      if (sourceProducts.length > 0) {
        data.products = sourceProducts;
      }
      if (sourceCategories.length > 0) {
        data.categories = sourceCategories;
      }

      // 2. استخراج وتوحيد كافة الجداول التشغيلية (المبيعات، الورديات، العملاء، المرتجعات، الموردين، المصروفات، المستخدمين، الإعدادات)
      const allKnownStores = ['sales', 'customers', 'shifts', 'returns', 'suppliers', 'expenses', 'users', 'settings', 'supplier_supplies', 'supplier_payments', 'manufacturing_waste', 'price_update_logs'];
      for (const sName of allKnownStores) {
        let rootItems = Array.isArray(data[sName]) ? data[sName] : [];
        let lsItems = (data.localStorage && Array.isArray(data.localStorage[sName])) ? data.localStorage[sName] : [];
        if (rootItems.length === 0 && lsItems.length > 0) {
          data[sName] = lsItems;
        } else if (rootItems.length > 0 && lsItems.length > 0) {
          const merged = new Map();
          rootItems.forEach(it => {
            if (it) {
              const k = String(it.id ?? it.invoiceId ?? it.shiftId ?? it.key ?? JSON.stringify(it));
              merged.set(k, it);
            }
          });
          lsItems.forEach(it => {
            if (it) {
              const k = String(it.id ?? it.invoiceId ?? it.shiftId ?? it.key ?? JSON.stringify(it));
              if (!merged.has(k)) merged.set(k, it);
            }
          });
          data[sName] = Array.from(merged.values());
        }
      }

      // 3. استيراد بيانات IndexedDB
      const PROTECTED_STORES = new Set(['sales', 'customers', 'shifts', 'returns', 'users']);
      const now = new Date().toISOString();

      for (const [storeName, items] of Object.entries(data)) {
        // تخطي metadata و localStorage و جداول النظام
        if (storeName === 'metadata' || storeName === 'localStorage' || storeName === 'backups' || storeName === 'sync_outbox') {
          continue;
        }

        // التحقق من وجود الجدول قبل محاولة الوصول إليه
        if (!this.db.objectStoreNames.contains(storeName)) {
          console.warn(`الجدول ${storeName} غير موجود، سيتم تخطيه`);
          continue;
        }

        if (Array.isArray(items) && items.length > 0) {
          const transaction = this.db.transaction([storeName], 'readwrite');
          const store = transaction.objectStore(storeName);

          if (PROTECTED_STORES.has(storeName)) {
            // جداول العمليات المحمية: نستخدم put (upsert) مع حماية التزامن السحابي
            for (const item of items) {
              const stampedItem = {
                ...item,
                sync_status: 'pending',
                updated_at: item.updated_at || now
              };
              await new Promise((resolve) => {
                const request = store.put(stampedItem);
                request.onsuccess = () => resolve();
                request.onerror = () => resolve(); // تجاهل الخطأ للمتابعة
              });
            }
          } else {
            // جداول الكتالوج (المنتجات، الأصناف، الموردين، المصروفات، الإعدادات): مسح وإعادة بناء كاملة
            await new Promise((resolve, reject) => {
              const clearRequest = store.clear();
              clearRequest.onsuccess = () => resolve();
              clearRequest.onerror = () => reject(clearRequest.error);
            });

            for (const item of items) {
              const stampedItem = (storeName === 'products' || storeName === 'categories')
                ? { ...item, updated_at: now, sync_status: 'pending' }
                : item;
              await new Promise((resolve, reject) => {
                const request = store.put(stampedItem);
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
              });
            }
          }
        }
      }

      // 3. استيراد بيانات localStorage
      if (data.localStorage && typeof data.localStorage === 'object') {
        console.log('استيراد بيانات localStorage...');
        const PROTECTED_LOCAL_KEYS = new Set(['sis_al_ameen_license_activation', 'auth_token']);
        const keyAliasMap = {
          posSettings: 'pos-settings',
          systemSettings: 'system-settings'
        };

        for (const [key, value] of Object.entries(data.localStorage)) {
          const targetKey = keyAliasMap[key] || key;
          // الحفاظ على ترخيص الجهاز وتفعيله الحالي إن وجد
          if (PROTECTED_LOCAL_KEYS.has(targetKey) && localStorage.getItem(targetKey)) {
            console.log(`تم تخطي استبدال ${targetKey} للحفاظ على ترخيص الجهاز`);
            continue;
          }

          try {
            localStorage.setItem(targetKey, typeof value === 'string' ? value : JSON.stringify(value));
            console.log(`تم استيراد ${targetKey} إلى localStorage`);
          } catch (error) {
            console.warn(`خطأ في استيراد ${targetKey} إلى localStorage:`, error);
          }
        }
      }

      // تأكيد كتابة المنتجات والتصنيفات في localStorage
      if (sourceProducts.length > 0) {
        try {
          localStorage.setItem('products', JSON.stringify(sourceProducts));
        } catch (e) {
          console.warn('خطأ في كتابة products إلى localStorage:', e);
        }
      }
      if (sourceCategories.length > 0) {
        try {
          localStorage.setItem('productCategories', JSON.stringify(sourceCategories));
          localStorage.setItem('categories', JSON.stringify(sourceCategories));
        } catch (e) {
          console.warn('خطأ في كتابة categories إلى localStorage:', e);
        }
      }

      // تأكيد كتابة كافة الجداول التشغيلية (العملاء، المبيعات، الورديات، المرتجعات، المصروفات، الموردين) في localStorage
      const operationalStoresToMirror = ['customers', 'sales', 'shifts', 'returns', 'suppliers', 'expenses', 'users'];
      for (const opStore of operationalStoresToMirror) {
        if (Array.isArray(data[opStore]) && data[opStore].length > 0) {
          try {
            localStorage.setItem(opStore, JSON.stringify(data[opStore]));
          } catch (e) {
            console.warn(`خطأ في كتابة ${opStore} إلى localStorage:`, e);
          }
        }
      }

      // 4. مسح الكاشات وإشعار كل الشاشات للتحديث الفوري بدون الحاجة لإعادة تشغيل
      try {
        storageOptimizer.clearCache();
      } catch (_) {}
      try {
        invalidateCategoryCache();
      } catch (_) {}

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('productsUpdated'));
        window.dispatchEvent(new CustomEvent('categoriesUpdated'));
        window.dispatchEvent(new CustomEvent('customersUpdated'));
        window.dispatchEvent(new CustomEvent('salesUpdated'));
        window.dispatchEvent(new CustomEvent('shiftsUpdated'));
        window.dispatchEvent(new CustomEvent('dataUpdated', { detail: { table: 'all' } }));
        window.dispatchEvent(new CustomEvent('realtimeDataUpdate', { detail: { type: 'products' } }));
        window.dispatchEvent(new CustomEvent('realtimeDataUpdate', { detail: { type: 'categories' } }));
        window.dispatchEvent(new CustomEvent('realtimeDataUpdate', { detail: { type: 'customers' } }));
        window.dispatchEvent(new CustomEvent('realtimeDataUpdate', { detail: { type: 'sales' } }));
        window.dispatchEvent(new CustomEvent('databaseSyncTrigger', { detail: { storeName: 'products' } }));
        window.dispatchEvent(new CustomEvent('databaseSyncTrigger', { detail: { storeName: 'categories' } }));
        window.dispatchEvent(new CustomEvent('databaseSyncTrigger', { detail: { storeName: 'customers' } }));
        window.dispatchEvent(new CustomEvent('databaseSyncTrigger', { detail: { storeName: 'sales' } }));
      }

      try {
        publish(EVENTS.DATA_IMPORTED, ['products', 'categories', 'customers', 'sales', 'shifts', 'returns', 'users', 'settings', 'suppliers', 'expenses']);
      } catch (_) {}

      console.log(`✅ تم استيراد جميع البيانات بنجاح: ${sourceProducts.length} منتج، ${sourceCategories.length} صنف`);
      return true;
    } catch (error) {
      console.error('خطأ في استيراد البيانات:', error);
      throw error;
    } finally {
      if (typeof window !== 'undefined') {
        window.__bypass_sync_proxy__ = false;
      }
    }
  }

  // ─── OUTBOX PATTERN HELPERS FOR SAFE MUTATION LOCKDOWN ───
  async addOutboxOp(op) {
    if (!this.db) await this.init();
    if (!op || !op.store_name || !op.record_id) return null;

    const fullOp = {
      operation_id: op.operation_id || `op_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      store_name: String(op.store_name),
      record_id: String(op.record_id),
      operation_type: op.operation_type || 'UPDATE', // 'CREATE' | 'UPDATE' | 'DELETE'
      payload: op.payload || {},
      created_at: op.created_at || new Date().toISOString(),
      base_version: op.base_version || 1,
      attempt_count: op.attempt_count || 0,
      status: 'pending' // 'pending' | 'in_progress' | 'completed' | 'failed'
    };

    return new Promise((resolve, reject) => {
      if (!this.db.objectStoreNames.contains('sync_outbox')) {
        resolve(fullOp);
        return;
      }
      const tx = this.db.transaction(['sync_outbox'], 'readwrite');
      const store = tx.objectStore('sync_outbox');
      const req = store.put(fullOp);
      req.onsuccess = () => resolve(fullOp);
      req.onerror = () => reject(req.error);
    });
  }

  async getPendingOutboxOps(storeName = null) {
    if (!this.db) await this.init();
    return new Promise((resolve, reject) => {
      if (!this.db.objectStoreNames.contains('sync_outbox')) {
        resolve([]);
        return;
      }
      const tx = this.db.transaction(['sync_outbox'], 'readonly');
      const store = tx.objectStore('sync_outbox');
      const req = store.getAll();
      req.onsuccess = () => {
        let ops = req.result || [];
        ops = ops.filter(op => op.status === 'pending' || op.status === 'failed');
        if (storeName) {
          ops = ops.filter(op => op.store_name === storeName);
        }
        resolve(ops);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async markOutboxCompleted(opId) {
    if (!this.db || !opId) return;
    return new Promise((resolve, reject) => {
      if (!this.db.objectStoreNames.contains('sync_outbox')) {
        resolve();
        return;
      }
      const tx = this.db.transaction(['sync_outbox'], 'readwrite');
      const store = tx.objectStore('sync_outbox');
      const req = store.delete(String(opId));
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  // إحصائيات قاعدة البيانات
  async getStats() {
    const stats = {};
    const stores = ['products', 'categories', 'customers', 'sales', 'shifts', 'returns', 'users'];

    for (const store of stores) {
      try {
        const data = await this.getAll(store);
        stats[store] = data.length;
      } catch (error) {
        stats[store] = 0;
      }
    }

    return stats;
  }

  // تنظيف قاعدة البيانات - معطل لحماية البيانات
  async cleanup() {
    try {
      // تم تعطيل هذه الوظيفة لحماية البيانات من الحذف التلقائي
      console.log('⚠️ تم تعطيل تنظيف قاعدة البيانات لحماية البيانات');
      throw new Error('تم تعطيل تنظيف قاعدة البيانات لحماية البيانات');
    } catch (error) {
      console.error('خطأ في تنظيف قاعدة البيانات:', error);
      throw error;
    }
  }
}

// إنشاء مثيل واحد من مدير قاعدة البيانات
const databaseManager = new DatabaseManager();

export default databaseManager;