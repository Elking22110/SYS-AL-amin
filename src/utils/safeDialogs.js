/**
 * safeDialogs.js
 * 
 * منع تجمد نقرات الماوس والواجهة بسبب النوافذ المنبثقة المتزامنة (window.alert)
 * 
 * في بيئة Electron على Windows:
 * استدعاء window.alert() ينشئ نافذة Win32 modal متزامنة تعطل حلقة رسائل المتصفح (Chromium Message Loop).
 * إذا فقدت النافذة التركيز أو فتح تطبيق خارجي (مثل WhatsApp) أو نقر المستخدم خارجها،
 * تختفي النافذة خلف نافذة التطبيق المكبرة، ويبقى التطبيق متجمداً تماماً لا يقبل أي نقرات ماوس
 * حتى يتم إغلاق التطبيق وإعادة تشغيله ("السيستم ميقبلش اي ضغطات بالماوس غير لما يرستره").
 * 
 * هذا الملف يستبدل window.alert() بنظام تنبيهات خفيف وآمن داخل الواجهة يمنع أي تجمد نهائياً.
 */

if (typeof window !== 'undefined' && !window.__safeDialogsInstalled) {
  window.__safeDialogsInstalled = true;

  const nativeAlert = window.alert;
  window.__nativeAlert = nativeAlert;

  window.alert = (message) => {
    const text = String(message ?? '');
    console.warn('[SafeDialogs] window.alert تم تحويله لتنبيه آمن داخل الواجهة:', text);

    try {
      window.dispatchEvent(new CustomEvent('appNotification', {
        detail: {
          type: 'info',
          title: 'تنبيه',
          message: text,
          duration: 4500
        }
      }));
    } catch (_) {}
  };
}

/**
 * window.confirm / window.prompt:
 * لا يمكن استبدالهما بنافذة داخلية لأن الكود يعتمد على نتيجتهما المتزامنة (true/false أو النص).
 * لذلك نترك الحوار الأصلي كما هو، وبعد إغلاقه مباشرة نعيد تركيز الكتابة للنافذة عبر Electron،
 * لأن Electron على Windows يترك النافذة بدون تركيز كيبورد فتصبح كل الخانات غير قابلة للكتابة.
 */
if (typeof window !== 'undefined' && !window.__safeConfirmInstalled) {
  window.__safeConfirmInstalled = true;

  const refocusAfterDialog = () => {
    try {
      if (window.electronAPI && typeof window.electronAPI.refocusWindow === 'function') {
        const p = window.electronAPI.refocusWindow();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (_) {}
  };

  const nativeConfirm = window.confirm;
  window.__nativeConfirm = nativeConfirm;
  window.confirm = (message) => {
    let result = false;
    try {
      result = nativeConfirm.call(window, message);
    } finally {
      refocusAfterDialog();
    }
    return result;
  };

  const nativePrompt = window.prompt;
  window.__nativePrompt = nativePrompt;
  window.prompt = (message, defaultValue) => {
    let result = null;
    try {
      result = nativePrompt.call(window, message, defaultValue);
    } catch (err) {
      // في Electron دالة window.prompt غير مدعومة وترمي استثناء — نمنع تعطل الواجهة
      console.warn('[SafeDialogs] window.prompt غير مدعوم في هذه البيئة:', err?.message || err);
      result = null;
    } finally {
      refocusAfterDialog();
    }
    return result;
  };
}

export default true;
