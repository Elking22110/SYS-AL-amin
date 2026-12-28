/**
 * 🖱️ منع تغيير قيم حقول الأرقام بعجلة الماوس
 *
 * المتصفح يغيّر قيمة <input type="number"> عند التمرير بالبكرة لو الحقل محدد (focused).
 * هنا بنلغي ده على مستوى النظام كله، وبدل ما الرقم يتغير بنحرك الصفحة/النافذة اللي فيها الحقل
 * عشان التمرير يفضل شغال طبيعي.
 *
 * المستمع يُضاف على الحقل فقط أثناء التحديد (وليس على document) حتى لا يؤثر على سلاسة التمرير في باقي النظام.
 */

const isNumberInput = (el) => el instanceof HTMLInputElement && el.type === 'number';

const canScrollInDirection = (node, dy) => {
  if (!dy) return true;
  if (dy > 0) {
    return node.scrollTop + node.clientHeight < node.scrollHeight - 1;
  }
  return node.scrollTop > 0;
};

const findScrollableParent = (el, dy = 0) => {
  let node = el?.parentElement;
  let fallback = null;
  while (node && node !== document.body && node !== document.documentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if (/(auto|scroll|overlay)/.test(overflowY) && node.scrollHeight > node.clientHeight) {
      if (!fallback) fallback = node;
      if (canScrollInDirection(node, dy)) return node;
    }
    node = node.parentElement;
  }
  return document.scrollingElement || document.documentElement || fallback;
};

const handleWheel = (e) => {
  e.preventDefault(); // يمنع تغيير الرقم
  let dy = e.deltaY;
  let dx = e.deltaX;
  const scroller = findScrollableParent(e.currentTarget, dy);
  if (!scroller) return;
  if (e.deltaMode === 1) { dy *= 16; dx *= 16; }                 // سطور
  else if (e.deltaMode === 2) { dy *= scroller.clientHeight; }    // صفحات
  scroller.scrollBy({ top: dy, left: dx });
};

if (typeof document !== 'undefined' && !window.__numberWheelGuardInstalled) {
  window.__numberWheelGuardInstalled = true;

  document.addEventListener('focusin', (e) => {
    if (isNumberInput(e.target)) {
      e.target.addEventListener('wheel', handleWheel, { passive: false });
    }
  });

  document.addEventListener('focusout', (e) => {
    if (isNumberInput(e.target)) {
      e.target.removeEventListener('wheel', handleWheel);
    }
  });
}

export default true;
