import React, { useState, useEffect } from 'react';
import { 
  Database, 
  Download, 
  Upload, 
  RefreshCw, 
  Trash2, 
  Clock, 
  Shield,
  AlertTriangle,
  CheckCircle,
  XCircle,
  Settings,
  HardDrive
} from 'lucide-react';
import backupManager from '../utils/backupManager.js';
import { useNotifications } from './NotificationSystem';
import { formatDate } from '../utils/dateUtils.js';

const BackupManager = () => {
  const { notifySuccess, notifyError } = useNotifications();
  const [backups, setBackups] = useState([]);
  const [stats, setStats] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState({
    autoBackupEnabled: true,
    backupFrequency: 30,
    maxBackups: 10
  });

  // تحميل البيانات
  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setIsLoading(true);
      const [backupsData, statsData] = await Promise.all([
        backupManager.getBackups(),
        backupManager.getStats()
      ]);
      setBackups(backupsData);
      setStats(statsData);
      if (statsData) {
        setSettings({
          autoBackupEnabled: statsData.autoBackupEnabled !== false,
          backupFrequency: statsData.backupFrequency || 7 * 24 * 60 * 60 * 1000,
          maxBackups: statsData.maxBackups || 10
        });
      }
    } catch (error) {
      console.error('خطأ في تحميل البيانات:', error);
      notifyError('خطأ في تحميل البيانات', 'حدث خطأ أثناء تحميل النسخ الاحتياطية');
    } finally {
      setIsLoading(false);
    }
  };

  // إنشاء نسخة احتياطية يدوية
  const createManualBackup = async () => {
    try {
      setIsLoading(true);
      await backupManager.createManualBackup('manual');
      await loadData();
      notifySuccess('تم إنشاء النسخة الاحتياطية', 'تم حفظ النسخة الاحتياطية بنجاح');
    } catch (error) {
      console.error('خطأ في إنشاء النسخة احتياطية:', error);
      notifyError('خطأ في إنشاء النسخة الاحتياطية', 'حدث خطأ أثناء إنشاء النسخة الاحتياطية');
    } finally {
      setIsLoading(false);
    }
  };

  // استعادة نسخة احتياطية
  const restoreBackup = async (backupId) => {
    try {
      const confirmed = window.confirm('هل أنت متأكد من استعادة هذه النسخة الاحتياطية؟ سيتم استبدال جميع البيانات الحالية.');
      if (!confirmed) return;

      setIsLoading(true);
      await backupManager.restoreBackup(backupId);
      await loadData();
      notifySuccess('تم استعادة النسخة الاحتياطية', 'تم استعادة جميع البيانات والمنتجات والأصناف بنجاح');
    } catch (error) {
      console.error('خطأ في استعادة النسخة احتياطية:', error);
      notifyError('خطأ في استعادة النسخة الاحتياطية', 'حدث خطأ أثناء استعادة النسخة الاحتياطية');
    } finally {
      setIsLoading(false);
    }
  };

  // تصدير نسخة احتياطية
  const exportBackup = async (backupId) => {
    try {
      await backupManager.exportBackup(backupId);
      notifySuccess('تم تصدير النسخة الاحتياطية', 'تم تحميل ملف النسخة الاحتياطية');
    } catch (error) {
      console.error('خطأ في تصدير النسخة الاحتياطية:', error);
      notifyError('خطأ في تصدير النسخة الاحتياطية', 'حدث خطأ أثناء تصدير النسخة الاحتياطية');
    }
  };

  // استيراد نسخة احتياطية
  const importBackup = async (event) => {
    try {
      const file = event.target.files?.[0];
      if (!file) return;

      await backupManager.importBackup(file);
      await loadData();
      notifySuccess('تم استيراد النسخة للقائمة', 'تمت إضافة النسخة الاحتياطية للقائمة — اضغط على زر "استعادة" لتطبيقها');
    } catch (error) {
      console.error('خطأ في استيراد النسخة احتياطية:', error);
      notifyError('خطأ في استيراد النسخة الاحتياطية', 'حدث خطأ أثناء استيراد النسخة الاحتياطية');
    } finally {
      event.target.value = '';
    }
  };

  // حذف نسخة احتياطية
  const deleteBackup = async (backupId) => {
    try {
      const confirmed = window.confirm('هل أنت متأكد من حذف هذه النسخة الاحتياطية؟');
      if (!confirmed) return;

      await backupManager.deleteBackup(backupId);
      await loadData();
      notifySuccess('تم حذف النسخة الاحتياطية', 'تم حذف النسخة الاحتياطية بنجاح');
    } catch (error) {
      console.error('خطأ في حذف النسخة الاحتياطية:', error);
      notifyError('خطأ في حذف النسخة الاحتياطية', 'حدث خطأ أثناء حذف النسخة الاحتياطية');
    }
  };

  // تحديث الإعدادات
  const updateSettings = async () => {
    try {
      await backupManager.updateSettings(settings);
      setShowSettings(false);
      await loadData();
      notifySuccess('تم تحديث الإعدادات', 'تم حفظ إعدادات النسخ الاحتياطية');
    } catch (error) {
      console.error('خطأ في تحديث الإعدادات:', error);
      notifyError('خطأ في تحديث الإعدادات', 'حدث خطأ أثناء تحديث الإعدادات');
    }
  };


  // تنسيق الحجم
  const formatSize = (bytes) => {
    if (bytes === 0) return '0 بايت';
    const k = 1024;
    const sizes = ['بايت', 'كيلوبايت', 'ميجابايت', 'جيجابايت'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  return (
    <div className="space-y-6">
      {/* العنوان والإحصائيات */}
      <div className="glass-card hover-lift animate-fadeInUp">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center space-x-3">
            <div className="p-3 bg-gradient-to-r from-blue-500 to-indigo-500 rounded-lg">
              <Database className="h-6 w-6 text-white" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-800">إدارة النسخ الاحتياطية</h2>
              <p className="text-slate-600">إدارة وحماية بيانات النظام</p>
            </div>
          </div>
          <button
            onClick={() => setShowSettings(!showSettings)}
            className="p-2 bg-white bg-opacity-10 rounded-lg hover:bg-opacity-20 transition-colors"
            title="إعدادات النسخ الاحتياطية"
          >
            <Settings className="h-5 w-5 text-slate-800" />
          </button>
        </div>

        {/* الإحصائيات */}
        {stats && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-white bg-opacity-10 rounded-lg p-4">
              <div className="flex items-center space-x-3">
                <HardDrive className="h-5 w-5 text-blue-400" />
                <div>
                  <p className="text-sm text-slate-600">إجمالي النسخ</p>
                  <p className="text-lg font-bold text-slate-800">{stats.totalBackups}</p>
                </div>
              </div>
            </div>
            <div className="bg-white bg-opacity-10 rounded-lg p-4">
              <div className="flex items-center space-x-3">
                <Shield className="h-5 w-5 text-green-400" />
                <div>
                  <p className="text-sm text-slate-600">الحجم الإجمالي</p>
                  <p className="text-lg font-bold text-slate-800">{formatSize(stats.totalSize)}</p>
                </div>
              </div>
            </div>
            <div className="bg-white bg-opacity-10 rounded-lg p-4">
              <div className="flex items-center space-x-3">
                <Clock className="h-5 w-5 text-orange-400" />
                <div>
                  <p className="text-sm text-slate-600">آخر نسخة</p>
                  <p className="text-sm font-medium text-slate-800">
                    {stats.lastBackup ? formatDate(stats.lastBackup) : 'لا توجد'}
                  </p>
                </div>
              </div>
            </div>
            <div className="bg-white bg-opacity-10 rounded-lg p-4">
              <div className="flex items-center space-x-3">
                <RefreshCw className="h-5 w-5 text-purple-400" />
                <div>
                  <p className="text-sm text-slate-600">النسخ التلقائي</p>
                  <p className="text-sm font-medium text-slate-800">
                    {stats.autoBackupEnabled
                      ? (settings.backupFrequency === 24 * 60 * 60 * 1000 ? 'مفعل (يومياً)' : settings.backupFrequency === 30 * 24 * 60 * 60 * 1000 ? 'مفعل (شهرياً)' : 'مفعل (أسبوعياً)')
                      : 'معطل'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* إعدادات النسخ الاحتياطية */}
      {showSettings && (
        <div className="glass-card hover-lift animate-fadeInUp">
          <h3 className="text-lg font-bold text-slate-800 mb-4">إعدادات النسخ الاحتياطية</h3>
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <label className="text-slate-800 font-medium">النسخ التلقائي الأسبوعي</label>
              <button
                onClick={() => setSettings({...settings, autoBackupEnabled: !settings.autoBackupEnabled})}
                className={`w-12 h-6 rounded-full transition-colors ${
                  settings.autoBackupEnabled ? 'bg-green-500' : 'bg-gray-500'
                }`}
              >
                <div className={`w-5 h-5 bg-white rounded-full transition-transform ${
                  settings.autoBackupEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}></div>
              </button>
            </div>
            <div>
              <label className="block text-slate-800 mb-2 font-medium">تكرار النسخ الاحتياطي التلقائي</label>
              <select
                value={settings.backupFrequency}
                onChange={(e) => setSettings({...settings, backupFrequency: parseInt(e.target.value)})}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
              >
                <option value={7 * 24 * 60 * 60 * 1000}>أسبوعياً (كل 7 أيام - موصى به)</option>
                <option value={24 * 60 * 60 * 1000}>يومياً (كل 24 ساعة)</option>
                <option value={30 * 24 * 60 * 60 * 1000}>شهرياً (كل 30 يوماً)</option>
              </select>
              <p className="text-xs text-slate-500 mt-1">يتم حفظ نسخة احتياطية تلقائياً في قاعدة البيانات وعلى قرص الجهاز بمجلد المستندات (Documents) دون إيقاف شغلك.</p>
            </div>
            <div>
              <label className="block text-slate-800 mb-2 font-medium">أقصى عدد نسخ محفوظة</label>
              <input
                type="number"
                value={settings.maxBackups}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  setSettings({...settings, maxBackups: Number.isFinite(val) && val > 0 ? Math.min(50, val) : 1});
                }}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg text-slate-800 font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
                min="1"
                max="50"
              />
            </div>
            <div className="flex gap-3">
              <button
                onClick={updateSettings}
                className="px-4 py-2 bg-blue-600 text-white font-bold rounded-lg hover:bg-blue-700 transition-colors cursor-pointer"
              >
                حفظ الإعدادات
              </button>
              <button
                onClick={() => setShowSettings(false)}
                className="px-4 py-2 bg-slate-600 text-white font-semibold rounded-lg hover:bg-slate-700 transition-colors cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* أزرار الإجراءات */}
      <div className="glass-card hover-lift animate-fadeInUp">
        <div className="flex flex-wrap gap-4">
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              createManualBackup();
            }}
            disabled={isLoading}
            className="flex items-center gap-2 px-6 py-3 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 transition-colors min-h-[50px] cursor-pointer"
            style={{ 
              pointerEvents: 'auto',
              zIndex: 10,
              position: 'relative'
            }}
          >
            <Database className="h-5 w-5" />
            <span className="font-semibold">إنشاء نسخة احتياطية</span>
          </button>
          <label 
            className="flex items-center gap-2 px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors cursor-pointer min-h-[50px]"
            style={{ 
              pointerEvents: 'auto',
              zIndex: 10,
              position: 'relative'
            }}
          >
            <Upload className="h-5 w-5" />
            <span className="font-semibold">استيراد نسخة احتياطية</span>
            <input
              type="file"
              accept=".json"
              onChange={importBackup}
              className="hidden"
            />
          </label>
          <button
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              loadData();
            }}
            disabled={isLoading}
            className="flex items-center gap-2 px-6 py-3 bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:opacity-50 transition-colors min-h-[50px] cursor-pointer"
            style={{ 
              pointerEvents: 'auto',
              zIndex: 10,
              position: 'relative'
            }}
          >
            <RefreshCw className={`h-5 w-5 ${isLoading ? 'animate-spin' : ''}`} />
            <span className="font-semibold">تحديث</span>
          </button>
        </div>
      </div>

      {/* قائمة النسخ الاحتياطية */}
      <div className="glass-card hover-lift animate-fadeInUp">
        <h3 className="text-lg font-bold text-slate-800 mb-4">النسخ الاحتياطية</h3>
        {isLoading ? (
          <div className="flex items-center justify-center py-8">
            <RefreshCw className="h-8 w-8 text-slate-800 animate-spin" />
            <span className="mr-3 text-slate-800">جاري التحميل...</span>
          </div>
        ) : backups.length === 0 ? (
          <div className="text-center py-8 text-slate-500">
            <Database className="h-16 w-16 mx-auto mb-4 opacity-50" />
            <p>لا توجد نسخ احتياطية</p>
          </div>
        ) : (
          <div className="space-y-3">
            {backups.map((backup) => (
              <div key={backup.id} className="bg-white bg-opacity-10 rounded-lg p-4">
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="flex items-center space-x-3 mb-2">
                      <div className="p-2 bg-blue-500 bg-opacity-20 rounded-lg">
                        <Database className="h-4 w-4 text-blue-400" />
                      </div>
                      <div>
                        <h4 className="font-semibold text-slate-800">
                          {(backup.type === 'auto' || backup.type === 'weekly') ? 'نسخة تلقائية' : 
                           backup.type === 'manual' ? 'نسخة يدوية' : 
                           backup.type === 'imported' ? 'نسخة مستوردة' : 'نسخة احتياطية'}
                        </h4>
                        <p className="text-sm text-slate-600">{formatDate(backup.date)}</p>
                      </div>
                    </div>
                    <div className="flex items-center space-x-4 text-sm text-slate-500">
                      <span>الحجم: {formatSize(backup.encryptedData ? backup.encryptedData.length : (backup.data ? JSON.stringify(backup.data).length : 0))}</span>
                      <span>مشفرة: {backup.encrypted ? 'نعم' : 'لا'}</span>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        exportBackup(backup.id);
                      }}
                      className="p-3 text-blue-400 hover:text-blue-300 hover:bg-blue-500 hover:bg-opacity-20 rounded-lg transition-colors min-h-[40px] min-w-[40px] cursor-pointer"
                      style={{ 
                        pointerEvents: 'auto',
                        zIndex: 10,
                        position: 'relative'
                      }}
                      title="تصدير"
                    >
                      <Download className="h-5 w-5" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        restoreBackup(backup.id);
                      }}
                      className="p-3 text-green-400 hover:text-green-300 hover:bg-green-500 hover:bg-opacity-20 rounded-lg transition-colors min-h-[40px] min-w-[40px] cursor-pointer"
                      style={{ 
                        pointerEvents: 'auto',
                        zIndex: 10,
                        position: 'relative'
                      }}
                      title="استعادة"
                    >
                      <RefreshCw className="h-5 w-5" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        deleteBackup(backup.id);
                      }}
                      className="p-3 text-red-400 hover:text-red-300 hover:bg-red-500 hover:bg-opacity-20 rounded-lg transition-colors min-h-[40px] min-w-[40px] cursor-pointer"
                      style={{ 
                        pointerEvents: 'auto',
                        zIndex: 10,
                        position: 'relative'
                      }}
                      title="حذف"
                    >
                      <Trash2 className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default BackupManager;


