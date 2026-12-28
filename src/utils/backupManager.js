// نظام النسخ الاحتياطية التلقائية
import databaseManager from './database.js';
import { getCurrentDate } from './dateUtils.js';
import encryptionManager from './encryption.js';

class BackupManager {
  constructor() {
    this.backupInterval = null;
    this.autoBackupEnabled = true;
    this.backupFrequency = 7 * 24 * 60 * 60 * 1000; // 7 أيام (أسبوعياً)
    this.maxBackups = 10; // أقصى عدد نسخ احتياطية
    this.isBackingUp = false;
  }

  // تهيئة نظام النسخ الاحتياطية
  async init() {
    try {
      // تحميل إعدادات النسخ الاحتياطية
      await this.loadSettings();
      
      // بدء النسخ الاحتياطية التلقائية الأسبوعية
      if (this.autoBackupEnabled) {
        await this.checkWeeklyBackup();
        this.startAutoBackup();
      }

      // تنظيف النسخ القديمة
      await this.cleanupOldBackups();

      console.log('تم تهيئة نظام النسخ الاحتياطية الأسبوعية بنجاح');
    } catch (error) {
      console.error('خطأ في تهيئة نظام النسخ الاحتياطية:', error);
    }
  }

  // فحص موعد النسخ الاحتياطي الأسبوعي وتنفيذه تلقائياً
  async checkWeeklyBackup() {
    try {
      if (!this.autoBackupEnabled || this.isBackingUp) return false;

      const DEFAULT_WEEK_MS = 7 * 24 * 60 * 60 * 1000; // 7 أيام
      const MIN_INTERVAL_MS = 60 * 60 * 1000; // أقل قيمة مقبولة ساعة (قيم قديمة بالدقائق مثل 30 تُعامل كغير صالحة)
      const rawFreq = Number(this.backupFrequency);
      const intervalMs = Number.isFinite(rawFreq) && rawFreq >= MIN_INTERVAL_MS ? rawFreq : DEFAULT_WEEK_MS;
      let lastTime = 0;
      try {
        const stored = localStorage.getItem('last_weekly_backup_timestamp');
        if (stored) lastTime = Number(stored);
      } catch (_) {}

      const now = Date.now();
      // إذا مرّت المدة المحددة في الإعدادات أو لم يتم عمل نسخة احتياطية من قبل
      if (!lastTime || (now - lastTime) >= intervalMs) {
        console.log('⏰ حان موعد النسخ الاحتياطي التلقائي، جاري إنشاء النسخة...');
        await this.createAutoBackup('weekly');
        return true;
      }
      return false;
    } catch (err) {
      console.warn('خطأ أثناء فحص النسخ الاحتياطي الأسبوعي:', err);
      return false;
    }
  }

  // تحميل إعدادات النسخ الاحتياطية
  async loadSettings() {
    try {
      const settings = await databaseManager.get('settings', 'backup_settings');
      if (settings) {
        this.autoBackupEnabled = settings.autoBackupEnabled !== false;
        const savedFreq = Number(settings.backupFrequency);
        this.backupFrequency = Number.isFinite(savedFreq) && savedFreq >= 60 * 60 * 1000 ? savedFreq : 7 * 24 * 60 * 60 * 1000;
        this.maxBackups = settings.maxBackups || 10;
      }
    } catch (error) {
      console.warn('خطأ في تحميل إعدادات النسخ الاحتياطية:', error);
    }
  }

  // حفظ إعدادات النسخ الاحتياطية
  async saveSettings() {
    try {
      const settings = {
        key: 'backup_settings',
        autoBackupEnabled: this.autoBackupEnabled,
        backupFrequency: this.backupFrequency,
        maxBackups: this.maxBackups,
        lastUpdated: getCurrentDate()
      };

      await databaseManager.update('settings', settings);
    } catch (error) {
      console.error('خطأ في حفظ إعدادات النسخ الاحتياطية:', error);
    }
  }

  // بدء النسخ الاحتياطية التلقائية الأسبوعية
  startAutoBackup() {
    if (this.backupInterval) {
      clearInterval(this.backupInterval);
    }

    // فحص دوري كل ساعة للتأكد من مرور أسبوع
    this.backupInterval = setInterval(async () => {
      if (!this.isBackingUp) {
        await this.checkWeeklyBackup();
      }
    }, 60 * 60 * 1000);

    console.log('تم بدء جدولة النسخ الاحتياطي الأسبوعي التلقائي');
  }

  // إيقاف النسخ الاحتياطية التلقائية
  stopAutoBackup() {
    if (this.backupInterval) {
      clearInterval(this.backupInterval);
      this.backupInterval = null;
    }
    console.log('تم إيقاف النسخ الاحتياطية التلقائية');
  }

  // إنشاء نسخة احتياطية تلقائية (أسبوعية)
  async createAutoBackup(type = 'weekly') {
    if (this.isBackingUp) return null;
    try {
      this.isBackingUp = true;
      
      await databaseManager.init();
      const backup = await databaseManager.createBackup(type);
      
      // تشفير النسخة الاحتياطية وحفظها في IndexedDB
      const encryptedBackup = encryptionManager.encryptObject(backup);
      await databaseManager.update('backups', {
        ...backup,
        encrypted: true,
        encryptedData: encryptedBackup
      });

      // حفظ نسخة حقيقية على القرص في مجلد Documents داخل نظام Electron
      if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.saveWeeklyBackupFile === 'function') {
        try {
          await window.electronAPI.saveWeeklyBackupFile(backup);
        } catch (fileErr) {
          console.warn('تعذر حفظ ملف النسخة الأسبوعية على القرص:', fileErr);
        }
      }

      try {
        localStorage.setItem('last_weekly_backup_timestamp', String(Date.now()));
      } catch (_) {}

      console.log('✅ تم إنشاء النسخة الاحتياطية الأسبوعية التلقائية بنجاح:', backup.id);
      
      // تنظيف النسخ القديمة
      await this.cleanupOldBackups();
      return backup;
      
    } catch (error) {
      console.error('خطأ في إنشاء النسخة الاحتياطية التلقائية:', error);
      return null;
    } finally {
      this.isBackingUp = false;
    }
  }

  // إنشاء نسخة احتياطية يدوية
  async createManualBackup(type = 'manual') {
    try {
      this.isBackingUp = true;
      
      // التأكد من تهيئة قاعدة البيانات أولاً
      await databaseManager.init();
      
      const backup = await databaseManager.createBackup(type);
      
      // تشفير النسخة الاحتياطية
      const encryptedBackup = encryptionManager.encryptObject(backup);
      
      // حفظ النسخة المشفرة
      await databaseManager.update('backups', {
        ...backup,
        encrypted: true,
        encryptedData: encryptedBackup
      });

      console.log('تم إنشاء نسخة احتياطية يدوية:', backup.id);
      return backup;
      
    } catch (error) {
      console.error('خطأ في إنشاء النسخة الاحتياطية اليدوية:', error);
      throw error;
    } finally {
      this.isBackingUp = false;
    }
  }

  // استعادة نسخة احتياطية
  async restoreBackup(backupId) {
    try {
      // التأكد من تهيئة قاعدة البيانات أولاً
      await databaseManager.init();
      
      const backup = await databaseManager.get('backups', backupId);
      if (!backup) {
        throw new Error('النسخة الاحتياطية غير موجودة');
      }

      let backupData = backup.data;
      
      // فك تشفير النسخة الاحتياطية إذا كانت مشفرة
      if (backup.encrypted && backup.encryptedData) {
        try {
          const decrypted = encryptionManager.decryptObject(backup.encryptedData);
          backupData = (decrypted && decrypted.data) ? decrypted.data : (decrypted || backup.data);
        } catch (decryptError) {
          console.error('خطأ في فك تشفير النسخة الاحتياطية:', decryptError);
          backupData = backup.data;
        }
      }

      // فك التغليف إذا كانت البيانات داخل كائن data
      if (backupData && backupData.data && typeof backupData.data === 'object' && !Array.isArray(backupData.data)) {
        backupData = backupData.data;
      }

      // التحقق من صحة بيانات النسخة الاحتياطية
      if (!backupData || typeof backupData !== 'object') {
        throw new Error('بيانات النسخة الاحتياطية غير صحيحة');
      }

      // استعادة البيانات الشاملة
      await databaseManager.importData(backupData);
      
      console.log('✅ تم استعادة النسخة الاحتياطية بنجاح:', backupId);
      return true;
      
    } catch (error) {
      console.error('خطأ في استعادة النسخة الاحتياطية:', error);
      throw error;
    }
  }

  // تصدير نسخة احتياطية كاملة قابلة للاستعادة على أي جهاز
  async exportBackup(backupId) {
    try {
      const backup = await databaseManager.get('backups', backupId);
      if (!backup) {
        throw new Error('النسخة الاحتياطية غير موجودة');
      }

      let backupData = backup.data;
      
      // فك تشفير النسخة الاحتياطية إذا كانت مشفرة
      if (backup.encrypted && backup.encryptedData) {
        try {
          const decrypted = encryptionManager.decryptObject(backup.encryptedData);
          backupData = (decrypted && decrypted.data) ? decrypted.data : (decrypted || backup.data);
        } catch (_) {
          backupData = backup.data;
        }
      }

      // فك التغليف لضمان تصدير هيكل بيانات نظيف
      if (backupData && backupData.data && typeof backupData.data === 'object' && !Array.isArray(backupData.data)) {
        backupData = backupData.data;
      }

      const exportPayload = {
        metadata: {
          backupId,
          exportDate: getCurrentDate(),
          version: '2.0',
          system: 'SIS AL AMEEN POS',
          totalProducts: (backupData.products || backupData.localStorage?.products || []).length,
          totalCategories: (backupData.categories || backupData.localStorage?.productCategories || []).length
        },
        ...backupData
      };

      // إنشاء ملف JSON نظيف
      const jsonData = JSON.stringify(exportPayload, null, 2);
      const blob = new Blob([jsonData], { type: 'application/json' });
      
      // تحميل الملف
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup_${backupId}_${getCurrentDate().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      console.log('✅ تم تصدير النسخة الاحتياطية الشاملة:', backupId);
      return true;
      
    } catch (error) {
      console.error('خطأ في تصدير النسخة الاحتياطية:', error);
      throw error;
    }
  }

  // تصدير الإعدادات فقط
  async exportSettings() {
    try {
      const settingsData = await databaseManager.exportSettings();
      
      // تحويل البيانات إلى JSON
      const jsonData = JSON.stringify(settingsData, null, 2);
      
      // إنشاء ملف للتحميل
      const blob = new Blob([jsonData], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      
      // تحميل الملف
      const a = document.createElement('a');
      a.href = url;
      a.download = `settings_${getCurrentDate().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      
      console.log('تم تصدير الإعدادات بنجاح');
      return true;
      
    } catch (error) {
      console.error('خطأ في تصدير الإعدادات:', error);
      throw error;
    }
  }

  // استيراد الإعدادات
  async importSettings(file) {
    try {
      const text = await file.text();
      const settingsData = JSON.parse(text);
      
      await databaseManager.importSettings(settingsData);
      
      console.log('تم استيراد الإعدادات بنجاح');
      return true;
      
    } catch (error) {
      console.error('خطأ في استيراد الإعدادات:', error);
      throw error;
    }
  }

  // استيراد نسخة احتياطية
  async importBackup(file) {
    try {
      const text = await file.text();
      const importedJson = JSON.parse(text);
      
      // إذا كان الملف المصدر مغلفاً بـ { id, type, date, data } نستخرج البيانات الصافية
      const actualData = (importedJson && importedJson.data && typeof importedJson.data === 'object' && !Array.isArray(importedJson.data))
        ? importedJson.data
        : importedJson;

      const backup = {
        id: `imported_${Date.now()}`,
        type: 'imported',
        date: getCurrentDate(),
        metadata: {
          totalProducts: (actualData.products || actualData.localStorage?.products || []).length,
          totalCategories: (actualData.categories || actualData.localStorage?.productCategories || []).length,
          version: '2.0',
          system: 'SIS AL AMEEN POS'
        },
        data: actualData
      };

      // تشفير النسخة الاحتياطية
      const encryptedBackup = encryptionManager.encryptObject(backup);
      
      // حفظ النسخة المشفرة في جدول backups
      await databaseManager.add('backups', {
        ...backup,
        encrypted: true,
        encryptedData: encryptedBackup
      });

      console.log('✅ تم استيراد النسخة الاحتياطية بنجاح:', backup.id);
      return backup;
      
    } catch (error) {
      console.error('خطأ في استيراد النسخة الاحتياطية:', error);
      throw error;
    }
  }

  // تنظيف النسخ القديمة
  async cleanupOldBackups() {
    try {
      const backups = await databaseManager.getAll('backups');
      
      // ترتيب النسخ حسب التاريخ (الأحدث أولاً)
      backups.sort((a, b) => new Date(b.date) - new Date(a.date));
      
      // حذف النسخ الزائدة
      if (backups.length > this.maxBackups) {
        const toDelete = backups.slice(this.maxBackups);
        
        for (const backup of toDelete) {
          await databaseManager.delete('backups', backup.id);
        }
        
        console.log(`تم حذف ${toDelete.length} نسخة احتياطية قديمة`);
      }
      
    } catch (error) {
      console.error('خطأ في تنظيف النسخ القديمة:', error);
    }
  }

  // الحصول على قائمة النسخ الاحتياطية
  async getBackups() {
    try {
      const backups = await databaseManager.getAll('backups');
      return backups.sort((a, b) => new Date(b.date) - new Date(a.date));
    } catch (error) {
      console.error('خطأ في الحصول على قائمة النسخ الاحتياطية:', error);
      return [];
    }
  }

  // حذف نسخة احتياطية
  async deleteBackup(backupId) {
    try {
      await databaseManager.delete('backups', backupId);
      console.log('تم حذف النسخة الاحتياطية:', backupId);
      return true;
    } catch (error) {
      console.error('خطأ في حذف النسخة الاحتياطية:', error);
      throw error;
    }
  }

  // تحديث إعدادات النسخ الاحتياطية
  async updateSettings(settings) {
    try {
      this.autoBackupEnabled = settings.autoBackupEnabled ?? this.autoBackupEnabled;
      this.backupFrequency = settings.backupFrequency ?? this.backupFrequency;
      this.maxBackups = settings.maxBackups ?? this.maxBackups;

      await this.saveSettings();

      // إعادة تشغيل النسخ التلقائية إذا تم تفعيلها
      if (this.autoBackupEnabled) {
        this.startAutoBackup();
      } else {
        this.stopAutoBackup();
      }

      console.log('تم تحديث إعدادات النسخ الاحتياطية');
      return true;
    } catch (error) {
      console.error('خطأ في تحديث إعدادات النسخ الاحتياطية:', error);
      throw error;
    }
  }

  // الحصول على إحصائيات النسخ الاحتياطية
  async getStats() {
    try {
      const backups = await this.getBackups();
      const totalSize = backups.reduce((total, backup) => {
        return total + (backup.encryptedData ? backup.encryptedData.length : 0);
      }, 0);

      return {
        totalBackups: backups.length,
        totalSize: totalSize,
        lastBackup: backups.length > 0 ? backups[0].date : null,
        autoBackupEnabled: this.autoBackupEnabled,
        backupFrequency: this.backupFrequency,
        maxBackups: this.maxBackups
      };
    } catch (error) {
      console.error('خطأ في الحصول على إحصائيات النسخ الاحتياطية:', error);
      return null;
    }
  }

  // التحقق من صحة النسخة الاحتياطية
  async validateBackup(backupId) {
    try {
      const backup = await databaseManager.get('backups', backupId);
      if (!backup) {
        return { valid: false, error: 'النسخة الاحتياطية غير موجودة' };
      }

      // فك تشفير النسخة الاحتياطية
      let backupData = backup.data;
      if (backup.encrypted && backup.encryptedData) {
        try {
          const decrypted = encryptionManager.decryptObject(backup.encryptedData);
          backupData = (decrypted && decrypted.data) ? decrypted.data : (decrypted || backup.data);
        } catch (error) {
          return { valid: false, error: 'خطأ في فك تشفير النسخة الاحتياطية' };
        }
      }

      if (backupData && backupData.data && typeof backupData.data === 'object' && !Array.isArray(backupData.data)) {
        backupData = backupData.data;
      }

      // التحقق من وجود المنتجات والتصنيفات والعملاء والمبيعات
      const hasProducts = (Array.isArray(backupData?.products) && backupData.products.length > 0) ||
        (Array.isArray(backupData?.localStorage?.products) && backupData.localStorage.products.length > 0);
      const hasCategories = (Array.isArray(backupData?.categories) && backupData.categories.length > 0) ||
        (Array.isArray(backupData?.localStorage?.productCategories) && backupData.localStorage.productCategories.length > 0);
      const hasCustomers = (Array.isArray(backupData?.customers) && backupData.customers.length > 0) ||
        (Array.isArray(backupData?.localStorage?.customers) && backupData.localStorage.customers.length > 0);
      const hasSales = (Array.isArray(backupData?.sales) && backupData.sales.length > 0) ||
        (Array.isArray(backupData?.localStorage?.sales) && backupData.localStorage.sales.length > 0);

      return { 
        valid: true, 
        data: backupData,
        hasProducts,
        hasCategories,
        hasCustomers,
        hasSales
      };
    } catch (error) {
      console.error('خطأ في التحقق من صحة النسخة الاحتياطية:', error);
      return { valid: false, error: 'خطأ في التحقق من النسخة الاحتياطية' };
    }
  }
}

// إنشاء مثيل واحد من مدير النسخ الاحتياطية
const backupManager = new BackupManager();

export default backupManager;


