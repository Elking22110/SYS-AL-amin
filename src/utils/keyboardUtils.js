/**
 * keyboardUtils.js
 * 
 * وحدة معالجة لوحة المفاتيح والمدخلات الرقمية والباركود
 * 
 * الوظائف الأساسية:
 * 1. تحويل الأرقام العربية/الهندية (٠١٢٣٤٥٦٧٨٩) والفارسية (۰۱۲۳۴۵۶۷۸۹) إلى أرقام قياسية (0-9).
 * 2. ترجمة مدخلات الباركود والبحث المكتوبة بوضع لوحة المفاتيح الخاطئ (عربي <-> إنجليزي).
 * 3. حماية حقول الأرقام (type="number") بحيث تقبل الأرقام العربية وتكتبها فوراً كأرقام قياسية دون رفضها من المتصفح.
 * 4. دعم البحث المزدوج في المنتجات والباركود بغض النظر عن لغة الكيبورد (عربي أو إنجليزي).
 */

// جدول تحويل الحروف الإنجليزية إلى العربية (لوحة مفاتيح قياسية QWERTY)
const EN_TO_AR = {
  '`': 'ذ', '~': 'ّ',
  'q': 'ض', 'w': 'ص', 'e': 'ث', 'r': 'ق', 't': 'ف', 'y': 'غ', 'u': 'ع', 'i': 'ه', 'o': 'خ', 'p': 'ح', '[': 'ج', ']': 'د',
  'a': 'ش', 's': 'س', 'd': 'ي', 'f': 'ب', 'g': 'ل', 'h': 'ا', 'j': 'ت', 'k': 'ن', 'l': 'م', ';': 'ك', "'": 'ط',
  'z': 'ئ', 'x': 'ء', 'c': 'ؤ', 'v': 'ر', 'b': 'لا', 'n': 'ى', 'm': 'ة', ',': 'و', '.': 'ز', '/': 'ظ',
  'Q': 'َ', 'W': 'ً', 'E': 'ُ', 'R': 'ٌ', 'T': 'لإ', 'Y': 'إ', 'U': '‘', 'I': '÷', 'O': '×', 'P': '؛',
  'A': 'ِ', 'S': 'ٍ', 'D': ']', 'F': '[', 'G': 'لأ', 'H': 'أ', 'J': 'ـ', 'K': '،', 'L': '/',
  'Z': '~', 'X': 'ْ', 'C': '}', 'V': '{', 'B': 'لآ', 'N': 'آ', 'M': "'", '?': '؟'
};

// جدول تحويل الحروف العربية إلى الإنجليزية (لوحة مفاتيح قياسية QWERTY)
const AR_TO_EN = {
  'ذ': '`',
  'ض': 'q', 'ص': 'w', 'ث': 'e', 'ق': 'r', 'ف': 't', 'غ': 'y', 'ع': 'u', 'ه': 'i', 'خ': 'o', 'ح': 'p', 'ج': '[', 'د': ']',
  'ش': 'a', 'س': 's', 'ي': 'd', 'ب': 'f', 'ل': 'g', 'ا': 'h', 'ت': 'j', 'ن': 'k', 'م': 'l', 'ك': ';', 'ط': "'",
  'ئ': 'z', 'ء': 'x', 'ؤ': 'c', 'ر': 'v', 'لا': 'b', 'ى': 'n', 'ة': 'm', 'و': ',', 'ز': '.', 'ظ': '/',
  'َ': 'Q', 'ً': 'W', 'ُ': 'E', 'ٌ': 'R', 'لإ': 'T', 'إ': 'Y', '‘': 'U', '÷': 'I', '×': 'O', '؛': 'P',
  'ِ': 'A', 'ٍ': 'S', ']': 'D', '[': 'F', 'لأ': 'G', 'أ': 'H', 'ـ': 'J', '،': 'K', '/': 'L',
  '~': 'Z', 'ْ': 'X', '}': 'C', '{': 'V', 'لآ': 'B', 'آ': 'N', '؟': '?'
};

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const WESTERN_DIGITS = '0123456789';

/**
 * تحويل أي نص يحتوي على أرقام عربية أو فارسية أو فواصل إلى أرقام قياسية لاتينية
 */
export function normalizeArabicDigits(str) {
  if (str === null || str === undefined) return '';
  const s = String(str);
  return s
    .replace(/[٠-٩]/g, d => WESTERN_DIGITS[ARABIC_DIGITS.indexOf(d)])
    .replace(/[۰-۹]/g, d => WESTERN_DIGITS[PERSIAN_DIGITS.indexOf(d)])
    .replace(/٫/g, '.');
}

/**
 * تحويل رقم آمن يدعم الأرقام المكتوبة بالعربية أو الإنجليزية والكسور العشرية
 */
export function parseSafeFloat(val, fallback = 0) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'number') return isNaN(val) ? fallback : val;
  const normalized = normalizeArabicDigits(String(val)).trim().replace(/,/g, '');
  const parsed = parseFloat(normalized);
  return isNaN(parsed) ? fallback : parsed;
}

/**
 * تحويل عدد صحيح آمن
 */
export function parseSafeInt(val, fallback = 0) {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'number') return isNaN(val) ? fallback : Math.floor(val);
  const normalized = normalizeArabicDigits(String(val)).trim().replace(/,/g, '');
  const parsed = parseInt(normalized, 10);
  return isNaN(parsed) ? fallback : parsed;
}

/**
 * ترجمة نص مكتوب بالعربي إلى المقابل الإنجليزي في الكيبورد (مثلاً شمز -> al.)
 * مفيد جداً عندما يقوم قارئ الباركود بقراءة كود إنجليزي بينما لغة الجهاز عربي
 */
export function transliterateArabicToEnglish(str) {
  if (!str) return '';
  let result = '';
  const normalized = normalizeArabicDigits(str);
  for (let i = 0; i < normalized.length; i++) {
    const char = normalized[i];
    result += AR_TO_EN[char] || char;
  }
  return result;
}

/**
 * ترجمة نص مكتوب بالإنجليزي إلى المقابل العربي في الكيبورد (مثلاً ;u; -> كوع)
 * مفيد عندما يكتب المستخدم اسم منتج بالعربي ونسي الكيبورد بالإنجليزي
 */
export function transliterateEnglishToArabic(str) {
  if (!str) return '';
  let result = '';
  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    result += EN_TO_AR[char] || char;
  }
  return result;
}

/**
 * توليد جميع صيغ البحث الممكنة لكلمة بحثية
 * تشمل:
 * 1. الكلمة الأصلية
 * 2. الكلمة بعد توحيد الأرقام (عربي <-> إنجليزي)
 * 3. الكلمة بعد ترجمة وضع لوحة المفاتيح (عربي -> إنجليزي أو إنجليزي -> عربي)
 */
export function getSearchWordVariants(word) {
  if (!word) return [];
  const clean = word.trim().toLowerCase();
  if (!clean) return [];

  const variants = new Set();
  variants.add(clean);

  // 1. معالجة الأرقام
  const numNorm = normalizeArabicDigits(clean);
  if (numNorm !== clean) {
    variants.add(numNorm);
  }

  // 2. إذا كانت الكلمة تحتوي على حروف عربية، نترجمها إلى إنجليزي (مثل شمز -> al.)
  if (/[\u0600-\u06FF]/.test(clean)) {
    const enTrans = transliterateArabicToEnglish(clean).toLowerCase();
    if (enTrans && enTrans !== clean) {
      variants.add(enTrans);
    }
  }

  // 3. إذا كانت الكلمة تحتوي على حروف إنجليزية أو رموز، نترجمها إلى عربي (مثل ;u; -> كوع)
  if (/[a-zA-Z;'/.,\[\]`]/.test(clean)) {
    const arTrans = transliterateEnglishToArabic(clean).toLowerCase();
    if (arTrans && arTrans !== clean) {
      variants.add(arTrans);
    }
  }

  return Array.from(variants);
}

/**
 * التحقق مما إذا كان النص المركب يطابق استعلام البحث بجميع أشكاله
 */
export function matchesSearchKeywords(combinedText, searchQuery) {
  if (!searchQuery || !searchQuery.trim()) return true;
  if (!combinedText) return false;

  const textLower = combinedText.toLowerCase();
  const textNormalized = normalizeArabicDigits(textLower);

  const keywords = searchQuery.trim().split(/\s+/).filter(Boolean);

  // يجب أن تتطابق كل كلمة بحثية (بأي من صيغها) داخل النص
  return keywords.every(kw => {
    const variants = getSearchWordVariants(kw);
    return variants.some(v => textLower.includes(v) || textNormalized.includes(v));
  });
}

function setNativeInputValue(element, value) {
  const valueSetter = Object.getOwnPropertyDescriptor(element, 'value')?.set;
  const prototype = Object.getPrototypeOf(element);
  const prototypeValueSetter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;

  if (prototypeValueSetter && valueSetter !== prototypeValueSetter) {
    prototypeValueSetter.call(element, value);
  } else if (valueSetter) {
    valueSetter.call(element, value);
  } else {
    element.value = value;
  }
}

/**
 * حارس إدخال الأرقام العالمي (Global Input Number Guard)
 * يضمن:
 * 1. إذا كان الحقل type="number" وضغط المستخدم رقماً عربياً (٠-٩)، يتم إدراجه كـ 0-9 فوراً دون أن يرفضه المتصفح.
 * 2. إذا ضغط فاصلة عشرية عربية (٫ أو ،)، يتم إدراجها كنقطة عشرية (.).
 * 3. عند لصق نص يحتوي على أرقام عربية في أي حقل رقمي، يتم توحيدها لأرقام قياسية تلقائياً.
 * ملاحظة هامة: لا نتدخل في حقول type="tel" أو type="text" لضمان تدفق الكتابة الطبيعي وعدم تشويش React.
 */
export function initGlobalKeyboardGuard() {
  if (typeof document === 'undefined' || window.__globalKeyboardGuardInstalled) return;
  window.__globalKeyboardGuardInstalled = true;

  document.addEventListener('keydown', (e) => {
    const target = e.target;
    if (!target || !(target instanceof HTMLInputElement)) return;

    const isNumInput = target.type === 'number';
    if (!isNumInput) return; // حصر الحارس على حقول number التي يرفض فيها المتصفح الأرقام غير القياسية

    // 1. التعامل مع الأرقام العربية
    const arabicIdx = ARABIC_DIGITS.indexOf(e.key);
    const persianIdx = PERSIAN_DIGITS.indexOf(e.key);
    const matchedIdx = arabicIdx !== -1 ? arabicIdx : persianIdx;

    if (matchedIdx !== -1) {
      const westernDigit = WESTERN_DIGITS[matchedIdx];

      e.preventDefault();
      const start = target.selectionStart ?? target.value.length;
      const end = target.selectionEnd ?? target.value.length;
      const val = target.value;
      const nextVal = val.slice(0, start) + westernDigit + val.slice(end);

      setNativeInputValue(target, nextVal);
      try {
        target.setSelectionRange(start + 1, start + 1);
      } catch (_) {}

      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (e.key === '٫' || e.key === '،' || e.key === ',') {
      // الفاصلة العشرية في حقول الأرقام
      e.preventDefault();
      if (!target.value.includes('.')) {
        const start = target.selectionStart ?? target.value.length;
        const end = target.selectionEnd ?? target.value.length;
        const val = target.value;
        const nextVal = val.slice(0, start) + '.' + val.slice(end);

        setNativeInputValue(target, nextVal);
        try {
          target.setSelectionRange(start + 1, start + 1);
        } catch (_) {}

        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  }, true);

  // معالجة اللصق (Paste)
  document.addEventListener('paste', (e) => {
    const target = e.target;
    if (!target || !(target instanceof HTMLInputElement)) return;
    if (target.type !== 'number') return;

    const clipboardText = e.clipboardData?.getData('text');
    if (clipboardText && /[٠-٩۰-۹٫]/.test(clipboardText)) {
      const normalized = normalizeArabicDigits(clipboardText);

      if (isNaN(Number(normalized))) {
        return;
      }

      e.preventDefault();
      const start = target.selectionStart ?? target.value.length;
      const end = target.selectionEnd ?? target.value.length;
      const val = target.value;
      const nextVal = val.slice(0, start) + normalized + val.slice(end);

      setNativeInputValue(target, nextVal);
      try {
        target.setSelectionRange(start + normalized.length, start + normalized.length);
      } catch (_) {}

      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, true);
}

export default {
  normalizeArabicDigits,
  parseSafeFloat,
  parseSafeInt,
  transliterateArabicToEnglish,
  transliterateEnglishToArabic,
  getSearchWordVariants,
  matchesSearchKeywords,
  initGlobalKeyboardGuard
};
