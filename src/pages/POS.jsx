import React, { useEffect } from 'react';
import POSMain from '../components/POS/POSMain';
import { ensureAlwaysOpenShift } from '../utils/permanentShift.js';

const POS = () => {
  // نظام الورديات ملغى — ضمان وجود وردية مفتوحة دائماً وتفعيل نقطة البيع مباشرة
  useEffect(() => {
    try {
      ensureAlwaysOpenShift({ persist: true });
    } catch (_) {}
  }, []);

  return <POSMain />;
};

export default POS;