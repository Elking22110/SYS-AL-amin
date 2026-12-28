// نظام معالجة الأخطاء المحسن
class ErrorHandler {
  constructor() {
    this.errorLog = [];
    this.maxLogSize = 100;
    this.notificationCallback = null;
    try {
      const saved = JSON.parse(localStorage.getItem('error_log') || '[]');
      if (Array.isArray(saved)) this.errorLog = saved.slice(-this.maxLogSize);
    } catch (_) {}
  }

  // تسجيل معالج الإشعارات
  setNotificationCallback(callback) {
    this.notificationCallback = callback;
  }

  // معالجة الأخطاء العامة
  handleError(error, context = '', severity = 'medium') {
    const safeError = error && typeof error === 'object' ? error : { message: String(error || 'خطأ غير معروف'), stack: '' };
    const errMsg = String(safeError.message || 'خطأ غير معروف');
    const errorEntry = {
      timestamp: new Date().toISOString(),
      message: errMsg,
      stack: safeError.stack || '',
      context,
      severity,
      userAgent: navigator.userAgent,
      url: window.location.href
    };

    // إضافة للـ log
    this.errorLog.push(errorEntry);
    if (this.errorLog.length > this.maxLogSize) {
      this.errorLog.shift(); // إزالة أقدم خطأ
    }

    // حفظ في localStorage
    try {
      localStorage.setItem('error_log', JSON.stringify(this.errorLog));
    } catch (e) {
      console.warn('لا يمكن حفظ سجل الأخطاء');
    }

    // إظهار إشعار للمستخدم
    if (this.notificationCallback) {
      this.showUserNotification(safeError, severity, context);
    }

    // طباعة في console للـ development
    if (import.meta.env?.DEV) {
      console.error(`[${severity.toUpperCase()}] ${context}:`, error);
    }
  }

  // إظهار إشعار للمستخدم
  showUserNotification(error, severity, context = '') {
    let message = 'حدث خطأ غير متوقع';
    let type = 'error';
    const errMsg = String(error?.message || error || '');
    const ctx = String(context || '');

    // تخصيص الرسالة حسب السياق ونوع الخطأ
    if (ctx === 'Network' || errMsg.includes('Network') || errMsg.includes('Failed to fetch')) {
      message = 'مشكلة في الاتصال بالإنترنت';
    } else if (ctx === 'Storage' || errMsg.includes('Storage') || errMsg.includes('QuotaExceeded')) {
      message = 'مشكلة في حفظ البيانات';
    } else if (ctx === 'Permission' || errMsg.includes('Permission')) {
      message = 'ليس لديك صلاحية لهذا الإجراء';
    }

    // تغيير نوع الإشعار حسب الخطورة
    if (severity === 'low') {
      type = 'warning';
    } else if (severity === 'high') {
      type = 'error';
    }

    this.notificationCallback(message, type);
  }

  // معالجة أخطاء الشبكة
  handleNetworkError(error) {
    this.handleError(error, 'Network', 'high');
  }

  // معالجة أخطاء التخزين
  handleStorageError(error) {
    this.handleError(error, 'Storage', 'medium');
  }

  // معالجة أخطاء التحقق من الصلاحيات
  handlePermissionError(error) {
    this.handleError(error, 'Permission', 'high');
  }

  // معالجة أخطاء التحقق من البيانات
  handleValidationError(error) {
    this.handleError(error, 'Validation', 'low');
  }

  // الحصول على سجل الأخطاء
  getErrorLog() {
    return this.errorLog;
  }

  // مسح سجل الأخطاء
  clearErrorLog() {
    this.errorLog = [];
    try {
      localStorage.removeItem('error_log');
    } catch (e) {
      console.warn('لا يمكن مسح سجل الأخطاء');
    }
  }

  // إحصائيات الأخطاء
  getErrorStats() {
    const stats = {
      total: this.errorLog.length,
      bySeverity: {},
      byContext: {},
      recent: this.errorLog.slice(-10)
    };

    this.errorLog.forEach(error => {
      // إحصائيات حسب الخطورة
      stats.bySeverity[error.severity] = (stats.bySeverity[error.severity] || 0) + 1;
      
      // إحصائيات حسب السياق
      stats.byContext[error.context] = (stats.byContext[error.context] || 0) + 1;
    });

    return stats;
  }

  // تصدير سجل الأخطاء
  exportErrorLog() {
    const data = {
      timestamp: new Date().toISOString(),
      stats: this.getErrorStats(),
      errors: this.errorLog
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `error-log-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
}

// إنشاء instance واحد للنظام
const errorHandler = new ErrorHandler();

// معالجة الأخطاء غير المعالجة
window.addEventListener('error', (event) => {
  const msg = String(event?.message || event?.error?.message || '');
  // تجاهل إشعارات المتصفح غير المؤثرة (مثل ResizeObserver أو أخطاء تحميل الصور الفارغة)
  if (!event?.error && (!msg || msg.includes('ResizeObserver'))) return;
  if (msg.includes('ResizeObserver loop')) return;
  errorHandler.handleError(event.error || new Error(msg), 'Unhandled', 'high');
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event?.reason;
  const err = reason instanceof Error ? reason : new Error(String(reason || 'Unhandled Promise Rejection'));
  errorHandler.handleError(err, 'Unhandled Promise Rejection', 'high');
});

export default errorHandler;
