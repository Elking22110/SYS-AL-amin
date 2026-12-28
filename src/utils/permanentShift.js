import storageOptimizer from './storageOptimizer.js';
import { getCurrentDate } from './dateUtils.js';

export const PERMANENT_SHIFT_ID = 'SHIFT_ALWAYS_OPEN';

/**
 * يضمن وجود وردية نشطة ومفتوحة دائماً في النظام بدون الحاجة لفتح أو إغلاق ورديات يدوياً.
 * إذا كانت هناك وردية نشطة حالياً يتم الحفاظ عليها بجميع مبيعاتها دون أي تعديل.
 */
export function ensureAlwaysOpenShift({ persist = true, bypassSync = false } = {}) {
  try {
    const raw = localStorage.getItem('activeShift');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.id && parsed.status === 'active') {
        return parsed;
      }
    }
  } catch (_) {}

  // التحقق من وجود وردية نشطة مسبقاً في قائمة الورديات
  try {
    const shiftsRaw = localStorage.getItem('shifts');
    const shifts = shiftsRaw ? JSON.parse(shiftsRaw) : [];
    const existingActive = Array.isArray(shifts)
      ? shifts.find(s => s && s.id && s.status === 'active')
      : null;
    if (existingActive) {
      if (persist) {
        if (bypassSync) window.__bypass_sync_proxy__ = true;
        try {
          storageOptimizer.setImmediate('activeShift', existingActive);
        } finally {
          if (bypassSync) window.__bypass_sync_proxy__ = false;
        }
      }
      return existingActive;
    }
  } catch (_) {}

  let userObj = {};
  try {
    userObj = JSON.parse(localStorage.getItem('user') || '{}') || {};
  } catch (_) {}

  const nowIso = new Date().toISOString();
  const permanentShift = {
    id: PERMANENT_SHIFT_ID,
    userId: userObj.id || 'system',
    userName: userObj.username || userObj.name || 'النظام',
    startTime: getCurrentDate(),
    endTime: null,
    status: 'active',
    isPermanent: true,
    sales: [],
    returns: [],
    totalSales: 0,
    totalOrders: 0,
    cashDrawer: {
      openingAmount: 0,
      closingAmount: 0,
      expectedAmount: 0
    },
    notes: 'وردية مفتوحة دائماً',
    updated_at: nowIso
  };

  if (persist) {
    if (bypassSync) window.__bypass_sync_proxy__ = true;
    try {
      storageOptimizer.setImmediate('activeShift', permanentShift);
    } finally {
      if (bypassSync) window.__bypass_sync_proxy__ = false;
    }
  }

  return permanentShift;
}

export default ensureAlwaysOpenShift;
