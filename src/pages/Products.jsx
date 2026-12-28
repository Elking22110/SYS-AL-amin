import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Plus,
  Search,
  Edit,
  Trash2,
  Package,
  Filter,
  Download,
  Upload,
  Tag,
  AlertTriangle,
  FolderPlus,
  Image,
  Camera,
  X,
  Shield,
  Settings,
  RefreshCw
} from 'lucide-react';
import { useNotifications } from '../components/NotificationSystem';
import { ImageManager } from '../utils/imageManager';
import soundManager from '../utils/soundManager.js';
import emojiManager from '../utils/emojiManager.js';
import { formatDate, formatTimeOnly } from '../utils/dateUtils.js';
import { useAuth } from '../components/AuthProvider';
import { publish, subscribe, EVENTS } from '../utils/observerManager';
import safeMath from '../utils/safeMath.js';
import databaseManager from '../utils/database';
import storageOptimizer from '../utils/storageOptimizer.js';
import syncManager from '../utils/syncManager.js';
import { supabase, isKeysConfigured } from '../utils/supabaseClient';
import { invalidateCategoryCache } from '../utils/categoryService.js';
import { isUnresolvedProduct } from '../utils/unresolvedProducts.js';
import { useLongPressDrag } from '../hooks/useLongPressDrag.js';
import { calculateReorder, getNextSortOrder } from '../utils/reorderManager.js';
import { sortSubcategories, parseInchSize, getBrandRank, sortProductsByHistoricalOrder } from '../utils/subcategorySorter.js';


// دالة لتصحيح التنسيق وإزالة الرموز الزائدة وفك التداخل في أسماء المنتجات
const renderProductTitleAndSize = (name) => {
  if (!name) return null;

  let cleanName = name;

  // 1. إزالة الأصفار والرموز المعلقة في نهاية الاسم مثل ' 0 00', ' 0 0', ' 00 00'
  cleanName = cleanName.replace(/\s+0+(?:\s+0+)*\s*$/g, '');

  // 2. إزالة الشرطات الزائدة في بداية الاسم
  cleanName = cleanName.replace(/^[-\s]+/, '');

  // 3. تصحيح الكسور العكسية
  cleanName = cleanName.replace(/\b2\/1\b/g, '1/2');
  cleanName = cleanName.replace(/\b4\/3\b/g, '3/4');
  cleanName = cleanName.replace(/\b8\/1\b/g, '1/8');
  cleanName = cleanName.replace(/\b8\/3\b/g, '3/8');
  cleanName = cleanName.replace(/\b8\/5\b/g, '5/8');
  cleanName = cleanName.replace(/\b4\/1\b/g, '1/4');

  // 4. فك التصاق "مم" أو "سم" بالأرقام مثل "مم60جلبة" -> "60 مم جلبة"
  cleanName = cleanName.replace(/مم(\d+)/g, '$1 مم ');
  cleanName = cleanName.replace(/سم(\d+)/g, '$1 سم ');

  // 5. تنظيف المسافات الزائدة
  cleanName = cleanName.replace(/\s+/g, ' ').trim();

  return (
    <div className="flex flex-col text-right" style={{ direction: 'rtl' }}>
      <span className="font-bold text-slate-800 text-sm md:text-base leading-snug">
        {cleanName}
      </span>
    </div>
  );
};

// مكون إدارة وتعديل الفئات بشكل هرمي متدرج (Drill-Down)
const CategoryDrillDownModal = ({
  categories,
  products,
  editingCategory,
  editCategoryForm,
  setEditingCategory,
  setEditCategoryForm,
  handleUpdateCategorySubmit,
  handleDeleteCategory,
  soundManager,
  onClose,
  onAddProduct,
  inventoryEnabled = false
}) => {
  const [drillMain, setDrillMain] = useState(null);
  const [drillSub, setDrillSub] = useState(null);

  const mainGroups = categories.filter(c => !c.parentId);
  const subGroups = drillMain
    ? categories.filter(c => String(c.parentId) === String(drillMain.id) || c.parentId === drillMain.name)
    : [];
  const subProducts = drillSub
    ? products.filter(p => {
        const cat = p.category || '';
        const subId = String(p.subCategoryId || p.sub_category_id || '');
        const mainId = String(p.mainCategoryId || p.main_category_id || '');
        const drillSubId = String(drillSub.id || '');
        const drillSubName = String(drillSub.name || '');
        return subId === drillSubId || subId === drillSubName ||
               cat === drillSubName || cat === drillSubId ||
               (drillSubName === 'كيسيل برتقالي' && (subId === '1785526252019' || p.name?.includes('مدفون')));
      })
    : [];

  return (
    <div
      className="fixed inset-0 bg-black/80 flex items-center justify-center z-[9999] backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl mx-4 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
        style={{ backgroundColor: 'rgba(15,23,42,0.98)', border: '1px solid rgba(99,102,241,0.25)', maxHeight: '88vh' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-700/60 bg-slate-900/60" style={{ direction: 'rtl' }}>
          {/* Breadcrumb */}
          <div className="flex items-center gap-2 text-sm font-bold text-slate-300">
            <button
              onClick={() => { setDrillMain(null); setDrillSub(null); }}
              className={`hover:text-blue-400 transition-colors ${!drillMain ? 'text-blue-400' : 'text-slate-400'}`}
            >
              📂 المجاميع الرئيسية
            </button>
            {drillMain && (
              <>
                <span className="text-slate-600">‹</span>
                <button
                  onClick={() => setDrillSub(null)}
                  className={`hover:text-indigo-400 transition-colors ${!drillSub ? 'text-indigo-400' : 'text-slate-400'}`}
                >
                  🏷️ {drillMain.name}
                </button>
              </>
            )}
            {drillSub && (
              <>
                <span className="text-slate-600">›</span>
                <span className="text-emerald-400">📦 {drillSub.name}</span>
              </>
            )}
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-white transition-all"
          >
            ✕
          </button>
        </div>

        {/* Content */}
        <div className="overflow-y-auto p-6 flex-1" style={{ direction: 'rtl' }}>

          {/* LEVEL 1 — Main Groups */}
          {!drillMain && (
            <div>
              <p className="text-xs text-slate-500 mb-4 text-right">اختر مجموعة رئيسية لعرض الفئات الفرعية الخاصة بها</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {mainGroups.map((cat, i) => {
                  const childCount = categories.filter(c => String(c.parentId) === String(cat.id) || c.parentId === cat.name).length;
                  const productCount = products.filter(p => {
                    const cc = p.category || '';
                    const mId = String(p.mainCategoryId || p.main_category_id || '');
                    const sId = String(p.subCategoryId || p.sub_category_id || '');
                    const isDirectMatch = cc === cat.name || cc === String(cat.id) || mId === String(cat.id) || mId === cat.name;
                    const isSubMatch = categories.some(sub =>
                      (String(sub.parentId) === String(cat.id) || sub.parentId === cat.name) &&
                      (cc === sub.name || cc === String(sub.id) || sId === String(sub.id) || sId === sub.name || (sub.name === 'كيسيل برتقالي' && sId === '1785526252019'))
                    );
                    return isDirectMatch || isSubMatch;
                  }).length;
                  return (
                    <div
                      key={`${cat.id || cat.name}-${i}`}
                      onClick={() => { setDrillMain(cat); setDrillSub(null); }}
                      className="group relative flex flex-col items-start text-right p-4 rounded-xl border border-slate-700 hover:border-blue-500 bg-slate-800/60 hover:bg-slate-800 transition-all duration-200 cursor-pointer"
                    >
                      <span className="font-bold text-sm text-white mb-1 leading-tight text-right w-full">{cat.name}</span>
                      <div className="flex gap-2 mt-2">
                        <span className="text-[10px] bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded-full font-semibold">
                          {childCount} فرعية
                        </span>
                        <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-semibold">
                          {productCount} منتج
                        </span>
                      </div>
                      <div className="flex gap-1 mt-3 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={e => { e.stopPropagation(); soundManager.play('openWindow'); setEditingCategory(cat); setEditCategoryForm({ name: cat.name, parentId: '' }); }}
                          className="p-1.5 bg-blue-500/20 hover:bg-blue-500/40 rounded text-blue-300 transition-colors"
                          title="تعديل"
                        >
                          عدل
                        </button>
                        <button
                          onClick={e => { e.stopPropagation(); soundManager.play('delete'); handleDeleteCategory(cat.name); }}
                          className="p-1.5 bg-red-500/20 hover:bg-red-500/40 rounded text-red-300 transition-colors"
                          title="حذف"
                        >
                          احذف
                        </button>
                      </div>
                    </div>
                  );
                })}
                {mainGroups.length === 0 && (
                  <div className="col-span-full py-12 text-center text-slate-500 text-sm">لا توجد مجاميع رئيسية</div>
                )}
              </div>
            </div>
          )}

          {/* LEVEL 2 — Subcategories of selected main group */}
          {drillMain && !drillSub && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <p className="text-xs text-slate-500">اختر فئة فرعية لعرض منتجاتها</p>
                <span className="text-xs text-slate-400 bg-slate-800 px-2 py-1 rounded">
                  {subGroups.length} فئة فرعية
                </span>
              </div>
              {subGroups.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-sm">لا توجد فئات فرعية لهذه المجموعة</div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {subGroups.map((sub, i) => {
                    const pCount = products.filter(p => {
                      const cc = p.category || '';
                      const sId = p.subCategoryId || '';
                      return cc === sub.name || cc === sub.id || sId === sub.id || sId === sub.name;
                    }).length;
                    return (
                      <div
                        key={`${sub.id || sub.name}-${i}`}
                        onClick={() => setDrillSub(sub)}
                        className="group relative flex flex-col items-start text-right p-4 rounded-xl border border-slate-700 hover:border-indigo-500 bg-slate-800/60 hover:bg-slate-800 transition-all duration-200 cursor-pointer"
                      >
                        <span className="font-bold text-sm text-white mb-1 leading-tight text-right w-full">🏷️ {sub.name}</span>
                        <span className="text-[10px] bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full font-semibold mt-2">
                          {pCount} منتج
                        </span>
                        <div className="flex gap-1 mt-3 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            onClick={e => { e.stopPropagation(); soundManager.play('openWindow'); setEditingCategory(sub); setEditCategoryForm({ name: sub.name, parentId: sub.parentId || '' }); }}
                            className="p-1.5 bg-blue-500/20 hover:bg-blue-500/40 rounded text-blue-300 transition-colors"
                            title="تعديل"
                          >
                            عدل
                          </button>
                          <button
                            onClick={e => { e.stopPropagation(); soundManager.play('delete'); handleDeleteCategory(sub.name); }}
                            className="p-1.5 bg-red-500/20 hover:bg-red-500/40 rounded text-red-300 transition-colors"
                            title="حذف"
                          >
                            احذف
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* LEVEL 3 — Products in selected subcategory */}
          {drillMain && drillSub && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <p className="text-xs text-slate-500">المنتجات في هذه الفئة الفرعية</p>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400 bg-slate-800 px-2 py-1 rounded">
                    {subProducts.length} منتج
                  </span>
                  {onAddProduct && (
                    <button
                      onClick={() => {
                        soundManager.play('openWindow');
                        onAddProduct(drillMain, drillSub);
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold rounded-lg transition-all duration-200 shadow-lg shadow-emerald-900/30"
                    >
                      <span className="text-base leading-none">+</span>
                      إضافة منتج هنا
                    </button>
                  )}
                </div>
              </div>
              {subProducts.length === 0 ? (
                <div className="py-10 text-center">
                  <div className="text-slate-500 text-sm mb-4">لا توجد منتجات في هذه الفئة الفرعية</div>
                  {onAddProduct && (
                    <button
                      onClick={() => {
                        soundManager.play('openWindow');
                        onAddProduct(drillMain, drillSub);
                      }}
                      className="inline-flex items-center gap-2 px-5 py-3 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-sm font-bold rounded-xl transition-all duration-200 shadow-lg shadow-emerald-900/40"
                    >
                      <span className="text-lg leading-none">+</span>
                      أضف أول منتج في "{drillSub.name}"
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {subProducts.map((p, i) => (
                    <div
                      key={`${p.id}-${i}`}
                      className="flex items-center justify-between p-3 rounded-xl border border-slate-700 bg-slate-800/60 text-right"
                    >
                      <div className="flex-1 min-w-0 pr-3">
                        <div className="font-bold text-sm text-white truncate text-right">{p.name}</div>
                        <div className="flex items-center gap-2 mt-1 justify-start">
                          {(p.supplierCode || p.barcode || p.sku) ? (
                            <div className="flex items-center gap-1 flex-wrap">
                              {p.supplierCode && (
                                <span className="text-[9px] px-1 py-0.5 rounded bg-blue-500/20 text-blue-300 font-mono border border-blue-500/30" title="كود المورد">
                                  🏷 {p.supplierCode}
                                </span>
                              )}
                              {p.barcode && (
                                <span className="text-[9px] px-1 py-0.5 rounded bg-purple-500/20 text-purple-300 font-mono border border-purple-500/30" title="كود المدير">
                                  {p.barcode}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-500 font-mono">—</span>
                          )}
                          <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                            !inventoryEnabled ? 'bg-slate-500/20 text-slate-400 border border-slate-500/30'
                            : (p.stock ?? 0) > 5 ? 'bg-green-500/20 text-green-400'
                            : (p.stock ?? 0) > 0 ? 'bg-orange-500/20 text-orange-400'
                            : 'bg-red-500/20 text-red-400'
                          }`}>مخزون: {!inventoryEnabled ? '0' : (p.stock ?? 0)}</span>
                        </div>
                      </div>
                      <div className="text-left shrink-0 pl-3">
                        <div className="font-black text-emerald-400 text-base">{Number(p.price || 0).toLocaleString('ar-EG')}</div>
                        <div className="text-[10px] text-emerald-600 font-bold">ج.م</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Edit form inline */}
          {editingCategory && (
            <div className="mt-6 p-5 bg-slate-800 rounded-xl border border-blue-500/30">
              <h4 className="text-sm font-bold text-blue-300 mb-4 text-right">✏️ تعديل: {editingCategory.name}</h4>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1 text-right">الاسم الجديد</label>
                  <input
                    type="text"
                    value={editCategoryForm.name}
                    onChange={e => setEditCategoryForm({ ...editCategoryForm, name: e.target.value })}
                    className="input-modern w-full font-bold text-right"
                    placeholder="أدخل الاسم الجديد"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1 text-right">المجموعة الأب</label>
                  <select
                    value={editCategoryForm.parentId || ''}
                    onChange={e => setEditCategoryForm({ ...editCategoryForm, parentId: e.target.value })}
                    className="input-modern w-full appearance-none bg-slate-800 border-slate-700 text-white font-bold"
                  >
                    <option value="" className="bg-slate-800 text-white">-- مجموعة رئيسية (بدون أب) --</option>
                    {categories
                      .filter(c => !c.parentId && c.id !== editingCategory.id)
                      .map((mc, idx) => (
                        <option key={`${mc.id || mc.name}-${idx}`} value={mc.id || mc.name} className="bg-slate-800 text-white">
                          {mc.name}
                        </option>
                      ))
                    }
                  </select>
                </div>
                <div className="flex justify-end gap-3 pt-2">
                  <button
                    onClick={() => { soundManager.play('closeWindow'); setEditingCategory(null); }}
                    className="px-4 py-2 text-slate-400 hover:text-white text-sm transition-colors"
                  >
                    إلغاء
                  </button>
                  <button
                    onClick={() => { soundManager.play('save'); handleUpdateCategorySubmit(); }}
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold rounded-lg transition-colors"
                  >
                    حفظ التعديلات
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const Products = () => {
  const { user, hasPermission } = useAuth();
  const {
    notifyProductAdded,
    notifyProductUpdated,
    notifyProductDeleted,
    notifyCategoryAdded,
    notifyCategoryUpdated,
    notifyCategoryDeleted,
    notifyValidationError,
    notifyDuplicateError,
    notifySuccess,
    notifyError
  } = useNotifications();

  const hasProductsAccess = user?.role === 'admin' || hasPermission('manage_products');
  const [products, setProducts] = useState([]);
  const [inventoryEnabled, setInventoryEnabled] = useState(false);

  useEffect(() => {
    const checkInventorySetting = () => {
      setInventoryEnabled(false); // Disabled completely as requested by the user
    };
    checkInventorySetting();
    window.addEventListener('storage', checkInventorySetting);
    const handleSettingsUpdated = () => checkInventorySetting();
    window.addEventListener('settingsUpdated', handleSettingsUpdated);
    return () => {
      window.removeEventListener('storage', checkInventorySetting);
      window.removeEventListener('settingsUpdated', handleSettingsUpdated);
    };
  }, []);

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedMainCategory, setSelectedMainCategory] = useState('الكل');
  const [selectedSubCategory, setSelectedSubCategory] = useState('الكل');
  const [showAddModal, setShowAddModal] = useState(false);
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);
  const [showManageCategoriesModal, setShowManageCategoriesModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [editCategoryForm, setEditCategoryForm] = useState({ name: '', parentId: '' });
  const [newCategoryType, setNewCategoryType] = useState('main'); // 'main' or 'sub'
  const [editingProduct, setEditingProduct] = useState(null);
  const productNameInputRef = useRef(null);

  // حالات مستورد الأسعار الجماعي
  const [showBulkPriceModal, setShowBulkPriceModal] = useState(false);
  const [bulkInputText, setBulkInputText] = useState('');
  const [bulkUpdateFields, setBulkUpdateFields] = useState({ price: true, costPrice: true });
  const [bulkPreview, setBulkPreview] = useState([]);
  const [bulkImportMessage, setBulkImportMessage] = useState('');
  const [isParsingPdf, setIsParsingPdf] = useState(false);

  // تركيز تلقائي على اسم المنتج عند فتح المودال وإلغاء أي سحب معلق
  useEffect(() => {
    if (showAddModal) {
      if (typeof window.__cancelDrag === 'function') {
        try { window.__cancelDrag(); } catch (_) {}
      }
      const timer = setTimeout(() => {
        if (productNameInputRef.current) {
          productNameInputRef.current.focus();
          try { productNameInputRef.current.select(); } catch (_) {}
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [showAddModal, editingProduct]);

  const categoryNameInputRef = useRef(null);
  useEffect(() => {
    if (showAddCategoryModal) {
      if (typeof window.__cancelDrag === 'function') {
        try { window.__cancelDrag(); } catch (_) {}
      }
      const timer = setTimeout(() => {
        if (categoryNameInputRef.current) {
          categoryNameInputRef.current.focus();
          try { categoryNameInputRef.current.select(); } catch (_) {}
        }
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [showAddCategoryModal, newCategoryType]);
  const [newProduct, setNewProduct] = useState({
    name: '',
    price: '',
    category: '',
    mainCategoryId: '',
    subCategoryId: '',
    stock: '',
    minStock: '',
    barcode: '',
    supplierCode: '',
    wholesalePrice: '',
    customColor: ''
  });
  const [productImages, setProductImages] = useState({});
  const [selectedImage, setSelectedImage] = useState(null);
  const [showImageModal, setShowImageModal] = useState(false);
  const [renameCategoryModal, setRenameCategoryModal] = useState({ isOpen: false, oldName: '', newName: '' });
  // تعريف الفئات قبل أي استخدام لها في callbacks
  const [categories, setCategories] = useState([]);

  const selectedCategory = selectedSubCategory !== 'الكل' ? selectedSubCategory : selectedMainCategory;
  const setSelectedCategory = (val) => {
    if (val === 'الكل') {
      setSelectedMainCategory('الكل');
      setSelectedSubCategory('الكل');
    } else {
      const cat = categories.find(c => c.name === val);
      if (cat) {
        if (!cat.parentId) {
          setSelectedMainCategory(val);
          setSelectedSubCategory('الكل');
        } else {
          const parent = categories.find(p => String(p.id) === String(cat.parentId) || p.name === cat.parentId);
          if (parent) {
            setSelectedMainCategory(parent.name);
          }
          setSelectedSubCategory(val);
        }
      } else {
        setSelectedMainCategory(val);
        setSelectedSubCategory('الكل');
      }
    }
  };

  // مُحدّث فوري للحالة من التخزين المحلي
  const forceReloadProductsAndCategories = React.useCallback(() => {
    try {
      const savedProducts = JSON.parse(localStorage.getItem('products') || '[]');
      setProducts(Array.isArray(savedProducts) ? savedProducts : []);
    } catch (_) {
      setProducts([]);
    }
    try {
      const savedCategories = JSON.parse(localStorage.getItem('productCategories') || '[]');
      setCategories(Array.isArray(savedCategories) ? savedCategories : []);
    } catch (_) {
      setCategories([]);
    }
  }, [setProducts, setCategories]);

  // التحقق من صحة اسم المنتج
  const validateProductName = (name) => {
    if (!name || name.trim().length === 0) {
      return { isValid: false, message: 'اسم المنتج مطلوب' };
    }
    if (name.trim().length < 2) {
      return { isValid: false, message: 'اسم المنتج يجب أن يكون أكثر من حرفين' };
    }
    if (name.trim().length > 100) {
      return { isValid: false, message: 'اسم المنتج يجب أن يكون أقل من 100 حرف' };
    }
    return { isValid: true, message: '' };
  };

  // التحقق من صحة السعر
  const validatePrice = (price) => {
    if (!price || price === '') {
      return { isValid: false, message: 'السعر مطلوب' };
    }
    const numPrice = parseFloat(price);
    if (isNaN(numPrice)) {
      return { isValid: false, message: 'السعر يجب أن يكون رقماً صحيحاً' };
    }
    if (numPrice <= 0) {
      return { isValid: false, message: 'السعر يجب أن يكون أكبر من صفر' };
    }
    if (numPrice > 999999) {
      return { isValid: false, message: 'السعر كبير جداً (أكثر من 999,999)' };
    }
    return { isValid: true, message: '' };
  };

  // التحقق من صحة المخزون
  const validateStock = (stock) => {
    if (!stock || stock === '') {
      return { isValid: false, message: 'المخزون مطلوب' };
    }
    const numStock = parseInt(stock);
    if (isNaN(numStock)) {
      return { isValid: false, message: 'المخزون يجب أن يكون رقماً صحيحاً' };
    }
    if (numStock < 0) {
      return { isValid: false, message: 'المخزون لا يمكن أن يكون سالباً' };
    }
    if (numStock > 99999) {
      return { isValid: false, message: 'المخزون كبير جداً (أكثر من 99,999)' };
    }
    return { isValid: true, message: '' };
  };

  // التحقق من صحة الحد الأدنى للمخزون
  const validateMinStock = (minStock, stock) => {
    if (!minStock || minStock === '') {
      return { isValid: false, message: 'الحد الأدنى للمخزون مطلوب' };
    }
    const numMinStock = parseInt(minStock);
    const numStock = parseInt(stock);
    if (isNaN(numMinStock)) {
      return { isValid: false, message: 'الحد الأدنى للمخزون يجب أن يكون رقماً صحيحاً' };
    }
    if (numMinStock < 0) {
      return { isValid: false, message: 'الحد الأدنى للمخزون لا يمكن أن يكون سالباً' };
    }
    if (numMinStock > numStock) {
      return { isValid: false, message: 'الحد الأدنى للمخزون لا يمكن أن يكون أكبر من المخزون الحالي' };
    }
    return { isValid: true, message: '' };
  };
  const [newCategory, setNewCategory] = useState({
    name: '',
    description: '',
    parentId: ''
  });


  // تحميل البيانات من localStorage عند بدء التطبيق (بدون بيانات افتراضية)
  useEffect(() => {
    try {
      const savedProducts = JSON.parse(localStorage.getItem('products') || '[]');
      const productsArr = Array.isArray(savedProducts) ? savedProducts : [];
      setProducts(productsArr);
    } catch (_) {
      setProducts([]);
    }
    try {
      const savedCategories = JSON.parse(localStorage.getItem('productCategories') || '[]');
      const catsArr = Array.isArray(savedCategories) ? savedCategories : [];
      setCategories(catsArr);
    } catch (_) {
      setCategories([]);
    }
  }, []);

  // تمت إزالة هجرة البيانات المستوردة من هنا ونقلها إلى DataLoader.jsx لتشغيلها عند بدء تشغيل التطبيق بالكامل وليس عند زيارة هذه الصفحة فقط.

  // بذرة بيانات أساسية - أدوات صحية (مرة واحدة فقط إذا كانت القوائم فارغة)
  useEffect(() => {
    try {
      const savedProducts = JSON.parse(localStorage.getItem('products') || '[]');
      const savedCategories = JSON.parse(localStorage.getItem('productCategories') || '[]');
      if ((Array.isArray(savedProducts) && savedProducts.length > 0) || (Array.isArray(savedCategories) && savedCategories.length > 0)) {
        return;
      }

      const sanitaryCategories = [
        { name: 'خلاطات وصنابير', description: 'خلاطات حمام ومطبخ - جميع الماركات والأحجام' },
        { name: 'أطباق توواليت', description: 'أطباق توواليت صيني وأوروبي' },
        { name: 'أحواض', description: 'أحواض حمام وغسيل' },
        { name: 'شاور وكابينات', description: 'وحدات استحمام وكابينات زجاجية' },
        { name: 'أنابيب وتوصيلات', description: 'مواسير PVC وتوصيلات' },
        { name: 'عدد ومستلزمات', description: 'أدوات سباكة وعدد صيانة' },
        { name: 'أطقم حمام', description: 'أطقم حمام كاملة صيني وأوروبي' },
        { name: 'خزانات مياه', description: 'خزانات مياه أرضية وعلوية' }
      ];

      localStorage.setItem('productCategories', JSON.stringify(sanitaryCategories));
      localStorage.setItem('products', JSON.stringify([]));
      setCategories(sanitaryCategories);
      setProducts([]);
      try { publish(EVENTS.CATEGORIES_CHANGED, { type: 'seed', count: sanitaryCategories.length }); } catch (_) {}
    } catch (_) {}
  }, [setProducts, setCategories]);

  // (تم استبدال seed النايلون القديم بـ seed أدوات صحية في الـ useEffect أعلاه)

  // تعطيل المزامنة التلقائية للفئات - الفئات الرئيسية الـ 24 فقط هي المعتمدة
  // useEffect(() => {
  //   try {
  //     const categoryNameSet = new Set((categories || []).map(c => c && c.name));
  //     const missing = Array.from(new Set((products || []).map(p => p && p.category).filter(Boolean)))
  //       .filter(name => !categoryNameSet.has(name))
  //       .map(name => ({ name, description: '' }));
  //     if (missing.length > 0) {
  //       const merged = [...categories, ...missing];
  //       setCategories(merged);
  //       try { localStorage.setItem('productCategories', JSON.stringify(merged)); } catch (_) { }
  //       try { publish(EVENTS.CATEGORIES_CHANGED, { type: 'sync_from_products', added: missing.length }); } catch (_) { }
  //     }
  //   } catch (_) { }
  // }, [products]);

  // تحميل صور المنتجات الموجودة
  useEffect(() => {
    // تحميل صور المنتجات الموجودة بدلاً من حذفها
    const savedImages = JSON.parse(localStorage.getItem('productImages') || '{}');
    setProductImages(savedImages);
    console.log('تم تحميل صور المنتجات الموجودة:', Object.keys(savedImages).length, 'صورة');
  }, []);

  // إدارة صور المنتجات
  const handleImageUpload = async (productId, file) => {
    try {
      const imageData = await ImageManager.saveProductImage(productId, file);
      setProductImages(prev => ({
        ...prev,
        [productId]: imageData
      }));
      return imageData;
    } catch (error) {
      console.error('خطأ في رفع الصورة:', error);
      return null;
    }
  };

  const handleImageDelete = (productId) => {
    ImageManager.deleteProductImage(productId);
    setProductImages(prev => {
      const newImages = { ...prev };
      delete newImages[productId];
      return newImages;
    });
  };

  const openImageModal = (productId) => {
    setSelectedImage(productId);
    setShowImageModal(true);
  };

  const closeImageModal = () => {
    setShowImageModal(false);
    setSelectedImage(null);
  };

  // إضافة فئة جديدة
  const handleAddCategory = async () => {
    try {
      const trimmedName = String(newCategory.name || '').trim();
      if (!trimmedName) {
        notifyValidationError('اسم الفئة', 'اسم الفئة مطلوب ولا يمكن أن يكون فارغاً');
        return;
      }

      // التحقق من عدم وجود فئة بنفس الاسم
      const categoryExists = categories.some(cat => cat && cat.name === trimmedName);
      if (categoryExists) {
        notifyDuplicateError(trimmedName, 'فئة');
        return;
      }

      if (newCategoryType === 'sub' && !newCategory.parentId) {
        notifyValidationError('المجموعة الرئيسية', 'يرجى اختيار المجموعة الرئيسية لهذه المجموعة الفرعية');
        return;
      }

      const catId = Date.now().toString();
      const nowIso = new Date().toISOString();
      const categoryToAdd = {
        id: catId,
        name: trimmedName,
        description: newCategory.description || '',
        parentId: newCategoryType === 'sub' ? newCategory.parentId : null,
        sync_status: 'pending',
        _isNewLocally: true,
        created_at: nowIso,
        updated_at: nowIso
      };

      // 1. الحفظ الفوري في IndexedDB لحماية البيانات المحلية من الاستبدال
      await databaseManager.update('categories', categoryToAdd).catch(err => console.error('Error saving category to DB:', err));

      const updatedCategories = [...categories, categoryToAdd];
      setCategories(updatedCategories);

      // 2. الحفظ في localStorage وإبطال الكاش
      try { localStorage.setItem('productCategories', JSON.stringify(updatedCategories)); } catch (lsErr) { console.warn('LS productCategories warning:', lsErr); }
      storageOptimizer.clearCache();
      try { invalidateCategoryCache(); } catch (_) {}

      // 3. الإدراج الصريح والمباشر في سحابة Supabase
      if (isKeysConfigured && supabase) {
        try {
          const { error: catErr } = await supabase.from('categories').insert({
            id: catId,
            name: trimmedName,
            parent_id: categoryToAdd.parentId || null,
            updated_at: nowIso
          });
          if (!catErr) {
            categoryToAdd.sync_status = 'synced';
            delete categoryToAdd._isNewLocally;
            await databaseManager.update('categories', categoryToAdd).catch(() => {});
          }
        } catch (err) {
          console.warn('⚠️ [Products] Direct cloud category insert warning:', err);
        }
      }

      // 4. تشغيل مزامنة السحابة خلفياً
      syncManager.syncStore('categories').catch(err => console.warn('Background sync category create:', err));

      // إرسال إشارات التحديث
      window.dispatchEvent(new CustomEvent('categoriesUpdated', {
        detail: {
          action: 'added',
          category: categoryToAdd,
          categories: updatedCategories
        }
      }));

      try {
        publish(EVENTS.CATEGORIES_CHANGED, {
          type: 'create',
          category: categoryToAdd,
          categories: updatedCategories
        });
      } catch (_) {}

      const addedCategoryName = trimmedName;
      setNewCategory({ name: '', description: '', parentId: '' });
      setNewCategoryType('main');
      setShowAddCategoryModal(false);

      notifyCategoryAdded(addedCategoryName);
    } catch (err) {
      console.error('❌ [Products] handleAddCategory error:', err);
      notifyError('إضافة فئة', 'تعذر حفظ الفئة الجديدة، يرجى المحاولة مرة أخرى');
    }
  };

  // حذف فئة
  const handleDeleteCategory = async (categoryName) => {
    if (categoryName === 'الكل') {
      notifyError('حذف فئة', 'لا يمكن حذف فئة "الكل"');
      return;
    }


    // التحقق من وجود فئات فرعية أو منتجات مرتبطة بهذه الفئة (عبر الاسم أو المعرف الرئيسي/الفرعي)
    const targetCatObj = categories.find(cat => cat && (cat.name === categoryName || String(cat.id) === String(categoryName)));
    const targetCatIdStr = targetCatObj?.id ? String(targetCatObj.id) : String(categoryName);
    const childSubCats = categories.filter(c => c && c.parentId && (String(c.parentId) === targetCatIdStr || c.parentId === categoryName));
    if (childSubCats.length > 0) {
      notifyError('حذف فئة', `لا يمكن حذف هذه الفئة لأنها تحتوي على ${childSubCats.length} فئة فرعية. يرجى حذف الفئات الفرعية أولاً.`);
      return;
    }

    const productsInCategory = products.filter(product =>
      product && (
        product.category === categoryName ||
        String(product.mainCategoryId || product.main_category_id || '') === targetCatIdStr ||
        product.mainCategoryId === categoryName ||
        String(product.subCategoryId || product.sub_category_id || '') === targetCatIdStr ||
        product.subCategoryId === categoryName
      )
    );
    if (productsInCategory.length > 0) {
      notifyError('حذف فئة', `لا يمكن حذف هذه الفئة لأنها تحتوي على ${productsInCategory.length} منتج. يرجى نقل المنتجات إلى فئة أخرى أولاً.`);
      return;
    }

    if (window.confirm(`هل أنت متأكد من حذف فئة "${categoryName}"؟`)) {
      const targetCat = categories.find(cat => cat.name === categoryName || String(cat.id) === String(categoryName));
      const targetIdStr = targetCat && targetCat.id ? String(targetCat.id) : String(categoryName);

      syncManager.addDeletedTombstone('categories', targetIdStr);
      if (targetCat && targetCat.id) {
        databaseManager.delete('categories', targetIdStr).catch(err => console.error('Error creating category deletion tombstone:', err));
      }

      const updatedCategories = categories.filter(cat => cat.name !== categoryName && String(cat.id) !== String(categoryName));
      setCategories(updatedCategories);

      localStorage.setItem('productCategories', JSON.stringify(updatedCategories));
      storageOptimizer.clearCache();

      if (isKeysConfigured && supabase && targetIdStr) {
        try {
          await supabase.from('categories').delete().eq('id', targetIdStr);
          await databaseManager.deletePhysical('categories', targetIdStr);
        } catch (err) {
          console.warn('⚠️ [Products] Direct cloud category delete warning:', err);
        }
      }

      syncManager.syncStore('categories').catch(err => console.warn('Background sync category delete:', err));

      publish(EVENTS.CATEGORIES_CHANGED, {
        type: 'delete',
        categoryName: categoryName,
        categories: updatedCategories
      });

      notifyCategoryDeleted(categoryName);
    }
  };

  const handleUpdateCategorySubmit = async () => {
    try {
      if (!editingCategory) return;
      const newName = String(editCategoryForm.name || '').trim();
      if (!newName) {
        notifyValidationError('اسم الفئة', 'اسم الفئة مطلوب');
        return;
      }
      
      const oldName = editingCategory.name;
      const catIdStr = String(editingCategory.id || editingCategory.name);

      // التحقق من عدم التكرار
      const duplicate = categories.some(c => c && String(c.id || c.name) !== catIdStr && c.name === newName);
      if (duplicate) {
        notifyDuplicateError(newName, 'فئة');
        return;
      }
      
      const nowIso = new Date().toISOString();

      const targetCategoryObj = {
        ...editingCategory,
        id: catIdStr,
        name: newName,
        parentId: editCategoryForm.parentId || null,
        sync_status: 'pending',
        updated_at: nowIso
      };

      // 1. الحفظ الفوري للتعديل في IndexedDB
      await databaseManager.update('categories', targetCategoryObj).catch(err => console.error('Error updating category in DB:', err));

      const updatedCategories = categories.map(c => {
        if (!c) return c;
        if (String(c.id || c.name) === catIdStr) {
          return targetCategoryObj;
        }
        if (String(c.parentId) === catIdStr || c.parentId === oldName) {
          return { ...c, parentId: catIdStr || newName };
        }
        return c;
      });

      let updatedProducts = products;
      if (oldName !== newName || catIdStr) {
        updatedProducts = products.map(p => {
          if (!p) return p;
          let isMain = String(p.mainCategoryId || '') === catIdStr || p.mainCategoryId === oldName;
          let isSub = String(p.subCategoryId || '') === catIdStr || p.subCategoryId === oldName;
          let matchesName = p.category === oldName;

          let mainId = p.mainCategoryId;
          let subId = p.subCategoryId;
          let catName = p.category;

          if (isMain) mainId = editingCategory.id || catIdStr;
          if (isSub) subId = editingCategory.id || catIdStr;
          if (matchesName || isSub) catName = newName;

          return {
            ...p,
            mainCategoryId: mainId,
            subCategoryId: subId,
            category: catName
          };
        });
      }

      setCategories(updatedCategories);
      try { localStorage.setItem('productCategories', JSON.stringify(updatedCategories)); } catch (lsErr) { console.warn('LS categories warning:', lsErr); }

      setProducts(updatedProducts);
      try { localStorage.setItem('products', JSON.stringify(updatedProducts)); } catch (lsErr) { console.warn('LS products warning:', lsErr); }
      storageOptimizer.clearCache();
      try { invalidateCategoryCache(); } catch (_) {}

      // 2. التحديث المباشر في سحابة Supabase Cloud
      if (isKeysConfigured && supabase) {
        try {
          const { error: catErr } = await supabase.from('categories').upsert({
            id: catIdStr,
            name: newName,
            parent_id: targetCategoryObj.parentId || null,
            updated_at: nowIso
          });
          if (!catErr) {
            targetCategoryObj.sync_status = 'synced';
            await databaseManager.update('categories', targetCategoryObj).catch(() => {});
          }
        } catch (err) {
          console.warn('⚠️ [Products] Direct cloud category update warning:', err);
        }
      }

      // 3. تشغيل مزامنة السحابة
      syncManager.syncStore('categories').catch(err => console.warn('Background sync category update:', err));

      try { publish(EVENTS.CATEGORIES_CHANGED, { type: 'update', from: oldName, to: newName, categories: updatedCategories }); } catch (_) {}
      try { publish(EVENTS.PRODUCTS_CHANGED, { type: 'bulk_update_category', from: oldName, to: newName, products: updatedProducts }); } catch (_) {}
      
      window.dispatchEvent(new CustomEvent('categoriesUpdated', { detail: { action: 'updated', categories: updatedCategories } }));
      window.dispatchEvent(new CustomEvent('productsUpdated', { detail: { action: 'updated', products: updatedProducts } }));

      setEditingCategory(null);
      notifySuccess('تعديل الفئة', 'تم تعديل الفئة بنجاح');
    } catch (err) {
      console.error('❌ [Products] handleUpdateCategorySubmit error:', err);
      notifyError('تعديل الفئة', 'تعذر حفظ تعديل الفئة، يرجى المحاولة مرة أخرى');
    }
  };

  // تنفيذ إعادة تسمية الفئة المحددة عبر نافذة داخلية (بدلاً من window.prompt غير المدعوم في Electron)
  const handleConfirmRenameCategory = async () => {
    try {
      const oldName = renameCategoryModal.oldName;
      const newName = String(renameCategoryModal.newName || '').trim();
      if (!oldName || !newName || newName === oldName) {
        setRenameCategoryModal({ isOpen: false, oldName: '', newName: '' });
        return;
      }
      if (categories.some(c => c && c.name === newName)) {
        notifyDuplicateError(newName, 'فئة');
        return;
      }

      const catToEdit = categories.find(c => c && c.name === oldName);
      if (!catToEdit) {
        setRenameCategoryModal({ isOpen: false, oldName: '', newName: '' });
        return;
      }
      const catIdStr = String(catToEdit.id || catToEdit.name);
      const isMainCat = !catToEdit.parentId;
      const nowIso = new Date().toISOString();

      const updatedCategoryObj = {
        ...catToEdit,
        id: catIdStr,
        name: newName,
        updated_at: nowIso
      };

      const changedSubCats = [];
      const updatedCategories = categories.map(c => {
        if (!c) return c;
        if (c.name === oldName || String(c.id || c.name) === catIdStr) {
          return updatedCategoryObj;
        }
        if (isMainCat && (String(c.parentId) === catIdStr || c.parentId === oldName)) {
          const nextParentId = String(c.parentId) === catIdStr && catToEdit.id ? catIdStr : newName;
          const updatedSub = { ...c, parentId: nextParentId, updated_at: nowIso };
          changedSubCats.push(updatedSub);
          return updatedSub;
        }
        return c;
      });

      setCategories(updatedCategories);
      await syncManager.markPending('categories', updatedCategoryObj).catch(err => console.error('خطأ حفظ تعديل الفئة:', err));
      for (const sub of changedSubCats) {
        await syncManager.markPending('categories', sub).catch(() => {});
      }
      try { localStorage.setItem('productCategories', JSON.stringify(updatedCategories)); } catch (lsErr) { console.warn('LS categories warning:', lsErr); }

      const updatedProductsLocal = await Promise.all(products.map(async p => {
        if (!p) return p;
        const isProductInMain = isMainCat && (String(p.mainCategoryId || '') === catIdStr || p.mainCategoryId === oldName || p.category === oldName);
        const isProductInSub = !isMainCat && (String(p.subCategoryId || '') === catIdStr || p.subCategoryId === oldName || p.category === oldName);

        if (isProductInMain || isProductInSub) {
          const up = {
            ...p,
            category: !isMainCat ? newName : (p.category === oldName ? newName : p.category),
            mainCategoryId: isMainCat ? (p.mainCategoryId ? (String(p.mainCategoryId) === catIdStr ? catIdStr : newName) : newName) : p.mainCategoryId,
            updated_at: nowIso
          };
          await syncManager.markPending('products', up).catch(err => console.error('خطأ تحديث منتج تكتيكي:', err));
          return up;
        }
        return p;
      }));

      setProducts(updatedProductsLocal);
      try { localStorage.setItem('products', JSON.stringify(updatedProductsLocal)); } catch (lsErr) { console.warn('LS products warning:', lsErr); }
      storageOptimizer.clearCache();
      try { invalidateCategoryCache(); } catch (_) {}

      syncManager.syncStore('categories').catch(err => console.warn('مزامنة الفئات خلفياً:', err));
      syncManager.syncStore('products').catch(err => console.warn('مزامنة المنتجات خلفياً:', err));

      try { publish(EVENTS.CATEGORIES_CHANGED, { type: 'update', from: oldName, to: newName, categories: updatedCategories }); } catch (_) {}
      try { publish(EVENTS.PRODUCTS_CHANGED, { type: 'bulk_update_category', from: oldName, to: newName }); } catch (_) {}

      window.dispatchEvent(new CustomEvent('categoriesUpdated', {
        detail: {
          action: 'updated',
          oldCategory: oldName,
          newCategory: newName,
          categories: updatedCategories
        }
      }));

      setRenameCategoryModal({ isOpen: false, oldName: '', newName: '' });
      notifyCategoryUpdated(oldName, newName);
      if (isMainCat) {
        setSelectedMainCategory(newName);
      } else {
        setSelectedSubCategory(newName);
      }
    } catch (err) {
      console.error('❌ [Products] handleConfirmRenameCategory error:', err);
      notifyError('تعديل الفئة', 'تعذر تعديل اسم الفئة، يرجى المحاولة مرة أخرى');
    }
  };

  // تحميل الفئات المحفوظة بدون إدخال بيانات افتراضية
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('productCategories') || '[]');
      setCategories(Array.isArray(saved) ? saved : []);
    } catch (_) {
      setCategories([]);
    }
  }, []);

  const [visibleCount, setVisibleCount] = useState(100);

  useEffect(() => {
    setVisibleCount(100);
  }, [searchTerm, selectedMainCategory, selectedSubCategory]);

  const resolveProductCategories = React.useCallback((product) => {
    const mainIdVal = product.mainCategoryId || product.main_category_id || '';
    const subIdVal = product.subCategoryId || product.sub_category_id || '';
    const catName = product.category || '';

    let mainCat = null;
    let subCat = null;

    if (mainIdVal) {
      mainCat = categories.find(c => (!c.parentId && !c.parent_id) && (String(c.id) === String(mainIdVal) || c.name === mainIdVal));
    }
    if (subIdVal) {
      subCat = categories.find(c => String(c.id) === String(subIdVal) || c.name === subIdVal);
      if (subCat && !mainCat && (subCat.parentId || subCat.parent_id)) {
        const pId = subCat.parentId || subCat.parent_id;
        mainCat = categories.find(c => String(c.id) === String(pId) || c.name === pId);
      }
    }
    if (!mainCat && catName) {
      const matchedCat = categories.find(c => c.name === catName || String(c.id) === String(catName));
      if (matchedCat) {
        if (matchedCat.parentId || matchedCat.parent_id) {
          subCat = matchedCat;
          const pId = matchedCat.parentId || matchedCat.parent_id;
          mainCat = categories.find(c => String(c.id) === String(pId) || c.name === pId);
        } else {
          mainCat = matchedCat;
        }
      }
    }

    const mainName = mainCat ? mainCat.name : (mainIdVal || catName || 'غير مصنف');
    const mainId = mainCat ? (mainCat.id || mainCat.name) : mainIdVal;

    let subName = subCat ? subCat.name : (subIdVal || 'عام');
    let subId = subCat ? (subCat.id || subCat.name) : subIdVal;

    if (mainName === 'كيسيل' && (subIdVal === '1785526252019' || subName === 'كيسيل برتقالي' || (product.name && product.name.includes('مدفون')))) {
      subName = 'كيسيل برتقالي';
      subId = '1785526252019';
    }

    return { mainName, mainId, subName, subId };
  }, [categories]);

  // ⚡ الفلترة محفوظة (memo) — كانت بتتعاد مع كل حرف بيتكتب في نافذة إضافة/تعديل المنتج
  const filteredProducts = React.useMemo(() => {
    const term = searchTerm.toLowerCase();

    // البحث عن الفئة المختارة مرة واحدة بدل ما يتعاد لكل منتج
    let targetMainId = null;
    if (selectedMainCategory !== 'الكل') {
      const targetMainCat = categories.find(c => (!c.parentId && !c.parent_id) && c.name === selectedMainCategory);
      targetMainId = targetMainCat ? targetMainCat.id : selectedMainCategory;
    }
    let targetSubId = null;
    let targetSubName = null;
    if (selectedSubCategory !== 'الكل') {
      const targetSubCat = categories.find(c => c.name === selectedSubCategory || String(c.id) === selectedSubCategory);
      targetSubId = targetSubCat ? targetSubCat.id : selectedSubCategory;
      targetSubName = targetSubCat ? targetSubCat.name : selectedSubCategory;
    }

    return products.filter(product => {
      if (!product) return false;
      const matchesSearch = 
        String(product.name || '').toLowerCase().includes(term) ||
        String(product.id || '').includes(term) ||
        (product.barcode && String(product.barcode).includes(term)) ||
        (product.supplierCode && String(product.supplierCode).includes(term)) ||
        (product.sku && String(product.sku).includes(term));
      if (!matchesSearch) return false;

      const { mainName, mainId, subName, subId } = resolveProductCategories(product);

      // 1. تصفية الفئة الرئيسية
      let matchesMain = true;
      if (selectedMainCategory !== 'الكل') {
        matchesMain = (
          mainName === selectedMainCategory ||
          String(mainId) === String(targetMainId) ||
          String(product.mainCategoryId || product.main_category_id) === String(targetMainId) ||
          (product.mainCategoryId || product.main_category_id) === selectedMainCategory ||
          product.category === selectedMainCategory
        );
      }
      if (!matchesMain) return false;

      // 2. تصفية الفئة الفرعية
      let matchesSub = true;
      if (selectedSubCategory !== 'الكل') {
        matchesSub = (
          subName === targetSubName ||
          String(subId) === String(targetSubId) ||
          String(product.subCategoryId || product.sub_category_id) === String(targetSubId) ||
          (product.subCategoryId || product.sub_category_id) === targetSubName ||
          product.category === targetSubName
        );
      }

      return matchesSub;
    });
  }, [products, searchTerm, selectedMainCategory, selectedSubCategory, categories, resolveProductCategories]);

  const sortedFilteredProducts = React.useMemo(() => {
    return sortProductsByHistoricalOrder(filteredProducts, selectedMainCategory);
  }, [filteredProducts, selectedMainCategory]);

  const displayedProducts = React.useMemo(
    () => sortedFilteredProducts.slice(0, visibleCount),
    [sortedFilteredProducts, visibleCount]
  );

  // معالج إعادة الترتيب لسحب المنتجات بالضغط المطول في جدول المنتجات
  const handleReorderProducts = React.useCallback(async (fromIdx, toIdx) => {
    const { updatedProducts } = calculateReorder(displayedProducts, fromIdx, toIdx);
    if (!updatedProducts || updatedProducts.length === 0) return;

    const updatedMap = new Map(updatedProducts.map(p => [String(p.id), p]));
    const newAllProducts = products.map(p => updatedMap.get(String(p.id)) || p);

    setProducts(newAllProducts);
    localStorage.setItem('products', JSON.stringify(newAllProducts));
    storageOptimizer.clearCache('products');

    const nowIso = new Date().toISOString();

    await Promise.all(
      updatedProducts.map(async (p) => {
        const payload = { ...p, sync_status: 'pending', updated_at: nowIso };
        await syncManager.markPending('products', payload).catch(err => console.error('Reorder IDB error:', err));
      })
    );

    if (isKeysConfigured && supabase) {
      try {
        const cloudPayloads = updatedProducts.map(p => {
          const rawImg = p.image_path || p.imagePath || null;
          let meta = (typeof rawImg === 'string' && rawImg.startsWith('{')) ? JSON.parse(rawImg) : { img: rawImg || '' };
          meta.so = Number(p.sort_order);
          if (p.customColor) meta.color = p.customColor;
          if (p.supplierCode) meta.code = p.supplierCode;

          return {
            id: String(p.id),
            name: p.name,
            price: Number(p.price || 0),
            cost: Number(p.costPrice || p.cost || 0),
            stock: Number(p.stock || 0),
            barcode: p.barcode || null,
            main_category_id: p.mainCategoryId || p.main_category_id || null,
            sub_category_id: p.subCategoryId || p.sub_category_id || null,
            image_path: JSON.stringify(meta),
            updated_at: nowIso
          };
        });

        const { error } = await supabase.from('products').upsert(cloudPayloads);
        if (!error) {
          await Promise.all(updatedProducts.map(async (p) => {
            p.sync_status = 'synced';
            delete p._isNewLocally;
            await databaseManager.update('products', p);
          }));
        }
      } catch (cloudErr) {
        console.warn('⚠️ [ProductsPage] Cloud reorder upsert warning:', cloudErr);
      }
    }

    syncManager.syncStore('products').catch(err => console.warn('Cloud sync reorder warning:', err));
    window.dispatchEvent(new CustomEvent('productsUpdated', { detail: { action: 'reordered', products: newAllProducts } }));
    try { publish(EVENTS.PRODUCTS_CHANGED, { type: 'reorder', products: newAllProducts }); } catch (_) {}
  }, [displayedProducts, products, setProducts]);

  const {
    dragState,
    containerRef,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    cancelDrag,
    shouldSuppressClick
  } = useLongPressDrag({
    items: displayedProducts,
    onReorder: handleReorderProducts,
    longPressDelay: 600
  });

  const getProductCategoryDisplay = React.useCallback((product) => {
    const { mainName, subName } = resolveProductCategories(product);
    if (mainName && subName && subName !== 'عام') {
      return `${mainName} ➔ ${subName}`;
    }
    return mainName || product.category || 'غير مصنف';
  }, [resolveProductCategories]);

  // الحصول على قائمة الفئات للفلترة بشكل هرمي
  const hierarchicalCategoryOptions = React.useMemo(() => {
    const options = [{ value: 'الكل', label: 'الكل' }];
    const mainCats = categories.filter(c => !c.parentId);
    const subCats = categories.filter(c => c.parentId);

    mainCats.forEach(main => {
      options.push({ value: main.name, label: main.name, isMain: true });
      const subs = subCats.filter(sub => String(sub.parentId) === String(main.id) || String(sub.parentId) === String(main.name));
      subs.forEach(sub => {
        options.push({ value: sub.name, label: `  — ${sub.name}`, isMain: false });
      });
    });

    const matchedNames = new Set(options.map(o => o.value));
    categories.forEach(cat => {
      if (!matchedNames.has(cat.name)) {
        options.push({ value: cat.name, label: cat.parentId ? `  — ${cat.name}` : cat.name, isMain: !cat.parentId });
      }
    });

    return options;
  }, [categories]);

  const orderedCategories = React.useMemo(() => {
    const list = [];
    const mainCats = categories.filter(c => !c.parentId);
    const subCats = categories.filter(c => c.parentId);

    mainCats.forEach(main => {
      list.push({ ...main, isMain: true, parentName: null });
      const subs = subCats.filter(sub => String(sub.parentId) === String(main.id) || String(sub.parentId) === String(main.name));
      subs.forEach(sub => {
        list.push({ ...sub, isMain: false, parentName: main.name });
      });
    });

    const matchedIds = new Set(list.map(c => c.id));
    categories.forEach(cat => {
      if (!matchedIds.has(cat.id)) {
        const parentName = cat.parentId ? (categories.find(c => String(c.id) === String(cat.parentId) || c.name === cat.parentId)?.name || cat.parentId) : null;
        list.push({ ...cat, isMain: !cat.parentId, parentName });
      }
    });

    return list;
  }, [categories]);

  const handleParseBulkPricesFromText = (textToParse) => {
    if (!textToParse.trim()) {
      setBulkPreview([]);
      setBulkImportMessage('برجاء إدخال بيانات أولاً');
      return;
    }

    const lines = textToParse.split('\n');
    const matches = [];
    let matchCount = 0;
    let unchangedCount = 0;
    let notFoundCount = 0;

    lines.forEach(line => {
      const cleaned = line.trim();
      if (!cleaned) return;

      // تقسيم ذكي بالتوكنز والـ Fallback المتطور لمنع تداخل التصاق الأرقام بالنصوص في الـ PDF
      let parts = [];
      
      // 1. محاولة استخراج كود الصنف المكون من 5 إلى 15 رقم متتالي (حتى لو كان ملتصقاً بنص)
      const codeMatch = cleaned.match(/(\d{5,15})/);
      if (codeMatch) {
        const codeToken = codeMatch[1];
        // إزالة الكود من السطر لتجنب التداخل مع تحليل السعر والتكلفة
        const remaining = cleaned.replace(codeToken, '').trim();
        
        // استخلاص السعر والتكلفة من نهاية السطر المتبقي
        const tokens = remaining.split(/\s+/);
        const numericTokens = [];
        for (let i = tokens.length - 1; i >= 0; i--) {
          const t = tokens[i];
          if (/^\d+(\.\d+)?$/.test(t)) {
            numericTokens.push({ val: t, idx: i });
          }
        }
        
        if (numericTokens.length > 0) {
          // إذا وجدنا رقمين متجاورين في نهاية السطر، فالأول سعر والثاني تكلفة
          if (numericTokens.length >= 2 && numericTokens[0].idx === numericTokens[1].idx + 1) {
            parts = [codeToken, numericTokens[1].val, numericTokens[0].val];
          } else {
            parts = [codeToken, numericTokens[0].val, ''];
          }
        }
      }
      
      // 2. fallback متطور إذا لم تنجح طريقة الـ Regex (للحفاظ على مطابقة الأسماء الملصقة بأسعار)
      if (parts.length < 2) {
        let rawParts = cleaned.split('\t');
        if (rawParts.length < 2) rawParts = cleaned.split(/\s{2,}/);
        if (rawParts.length < 2) rawParts = cleaned.split(',');
        
        if (rawParts.length >= 2) {
          const codeVal = rawParts[0].replace(/[^\d]/g, '');
          const priceVal = rawParts[1].replace(/[^\d.]/g, '');
          if (/^\d{5,15}$/.test(codeVal) && parseFloat(priceVal) > 0) {
            parts = [codeVal, priceVal, rawParts[2] ? rawParts[2].replace(/[^\d.]/g, '') : ''];
          }
        } else {
          // إذا لم تكن هناك فواصل، نبحث عن رقم عشري/صحيح في نهاية السطر ونعتبر ما قبله هو المعرّف/الاسم
          const matchPriceEnd = cleaned.match(/(.*?)\s+(\d+(?:\.\d+)?)\s*$/);
          if (matchPriceEnd) {
            parts = [matchPriceEnd[1].trim(), matchPriceEnd[2], ''];
          }
        }
      }

      if (parts.length >= 2) {
        const codeToken = parts[0].trim();
        const priceToken = parts[1];
        const costToken = parts[2] || '';

        const newPriceVal = parseFloat(priceToken);
        const newCostVal = costToken ? parseFloat(costToken) : NaN;

        if (codeToken && !isNaN(newPriceVal)) {
          // البحث عن كافة المنتجات المطابقة بالباركود أو كود المورد
          let matchedProds = products.filter(p =>
            p && (
              (p.barcode && String(p.barcode).trim() === codeToken) ||
              (p.supplierCode && String(p.supplierCode).trim() === codeToken)
            )
          );

          // المطابقة الصارمة بالباركود وأكواد الموردين فقط

          if (matchedProds.length > 0) {
            matchedProds.forEach(found => {
              // توحيد الحروف العربية (أ/إ/آ ← ا ، ى ← ي ، ة ← ه) لتفادي اختلاف الكتابة
              const normalizeAr = (v) => String(v || '')
                .toLowerCase()
                .replace(/[أإآ]/g, 'ا')
                .replace(/ى/g, 'ي')
                .replace(/ة/g, 'ه');

              // ترجمة معرفات الفئات (حتى لو أرقام) لأسماء الفئات الحقيقية + قراءة كل صيغ الحقول
              let resolvedMain = '';
              let resolvedSub = '';
              try {
                const resolved = resolveProductCategories(found);
                resolvedMain = resolved.mainName || '';
                resolvedSub = resolved.subName || '';
              } catch (_) {}

              const categoryText = normalizeAr([
                found.mainCategoryId,
                found.main_category_id,
                found.subCategoryId,
                found.sub_category_id,
                found.category,
                resolvedMain,
                resolvedSub,
                found.name
              ].filter(Boolean).join(' | '));

              const allowedKeywords = ['br', 'بي ار', 'بولي', 'بلاكور', 'smart', 'سمارت', 'اسمارت', 'كيسيل', 'كيسل', 'متنوع'];
              const isBROrSmart = allowedKeywords.some(k => categoryText.includes(normalizeAr(k)));

              if (isBROrSmart) {
                const oldPrice = Number(found.price) || 0;
                const oldCost = Number(found.costPrice ?? found.cost) || 0;
                const resolvedNewCost = !isNaN(newCostVal) ? newCostVal : oldCost;
                const priceChanged = bulkUpdateFields.price ? Math.abs(oldPrice - newPriceVal) >= 0.01 : false;
                const costChanged = bulkUpdateFields.costPrice && !isNaN(newCostVal) ? Math.abs(oldCost - resolvedNewCost) >= 0.01 : false;
                const isUnchanged = !priceChanged && !costChanged;
                if (isUnchanged) {
                  unchangedCount++;
                } else {
                  matchCount++;
                }

                matches.push({
                  product: found,
                  code: codeToken,
                  oldPrice: oldPrice,
                  oldCostPrice: oldCost,
                  newPrice: newPriceVal,
                  newCostPrice: resolvedNewCost,
                  status: isUnchanged ? 'no_change' : 'match'
                });
              } else {
                matches.push({
                  product: found,
                  code: codeToken,
                  oldPrice: found.price || 0,
                  oldCostPrice: found.costPrice || 0,
                  newPrice: newPriceVal,
                  newCostPrice: !isNaN(newCostVal) ? newCostVal : found.costPrice || 0,
                  status: 'excluded_category'
                });
              }
            });
          } else {
            notFoundCount++;
            matches.push({
              product: null,
              code: codeToken,
              oldPrice: 0,
              oldCostPrice: 0,
              newPrice: newPriceVal,
              newCostPrice: !isNaN(newCostVal) ? newCostVal : 0,
              status: 'not_found'
            });
          }
        }
      }
    });

    setBulkPreview(matches);
    const excludedCount = matches.filter(m => m.status === 'excluded_category').length;
    setBulkImportMessage(
      `📊 تحليل القائمة: سيتم تحديث ${matchCount} منتج | ⏭️ ${unchangedCount} بدون تغيير | ⚠️ ${notFoundCount} غير موجود بالسيستم.` +
      (excludedCount > 0 ? ` | 🚫 ${excludedCount} مستبعد (فئة أخرى).` : '')
    );
  };

  const handleParseBulkPrices = () => {
    handleParseBulkPricesFromText(bulkInputText);
  };

  const handlePdfUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setIsParsingPdf(true);
    setBulkImportMessage('⏳ جاري تحميل محرك الـ PDF وتحليل الصفحات... برجاء الانتظار');
    
    try {
      // 1. تحميل PDF.js وديناميكياً
      const pdfjsLib = await new Promise((resolve, reject) => {
        if (window.pdfjsLib) {
          resolve(window.pdfjsLib);
          return;
        }
        const script = document.createElement('script');
        script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.min.js';
        script.onload = () => {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.worker.min.js';
          resolve(window.pdfjsLib);
        };
        script.onerror = () => reject(new Error('Failed to load PDF.js'));
        document.head.appendChild(script);
      });

      // 2. قراءة الملف
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const buffer = event.target.result;
          const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
          let extractedText = '';
          
          for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            
            // تجميع النص حسب إحداثيات السطر لمنع تداخل النصوص والكسور
            const items = textContent.items;
            const linesMap = {};
            items.forEach(item => {
              const y = Math.round(item.transform[5]);
              if (!linesMap[y]) linesMap[y] = [];
              linesMap[y].push(item);
            });
            
            const sortedY = Object.keys(linesMap).map(Number).sort((a, b) => b - a);
            sortedY.forEach(y => {
              const lineItems = linesMap[y].sort((a, b) => a.transform[4] - b.transform[4]);
              const lineStr = lineItems.map(item => item.str).join(' ');
              extractedText += lineStr + '\n';
            });
          }

          setBulkInputText(extractedText);
          setIsParsingPdf(false);
          // تحليل فوري بعد القراءة
          setTimeout(() => {
            handleParseBulkPricesFromText(extractedText);
          }, 100);
        } catch (err) {
          console.error(err);
          setIsParsingPdf(false);
          setBulkImportMessage('❌ حدث خطأ أثناء تحليل ملف الـ PDF. تأكد من أن الملف سليم.');
        }
      };
      reader.readAsArrayBuffer(file);
    } catch (err) {
      console.error(err);
      setIsParsingPdf(false);
      setBulkImportMessage('❌ فشل تحميل محرك قراءة الـ PDF. تأكد من الاتصال بالإنترنت.');
    }
  };

  const handleApplyBulkPrices = async () => {
    const matchedItems = bulkPreview.filter(m => m.status === 'match');
    const matchedCount = matchedItems.length;
    if (matchedCount === 0) {
      notifyError('تحديث الأسعار', 'لم يتم العثور على أي منتجات مطابقة لتحديث أسعارها');
      return;
    }

    // حفظ نسخة احتياطية للتراجع قبل تطبيق الأسعار
    localStorage.setItem('products_backup_before_bulk', JSON.stringify(products));

    let autoLinkedCount = 0;
    const bulkNowIso = new Date().toISOString();
    const changedProducts = [];
    const updatedProducts = products.map(p => {
      const match = bulkPreview.find(m => m.status === 'match' && m.product && m.product.id === p.id);
      if (match) {
        const updated = { ...p };
        if (bulkUpdateFields.price) {
          updated.price = match.newPrice;
        }
        if (bulkUpdateFields.costPrice) {
          updated.costPrice = match.newCostPrice;
          updated.cost = match.newCostPrice;
        }
        // تحديث تاريخ التعديل حتى لا تعتبر المزامنة نسخة السحاب القديمة أحدث
        updated.updated_at = bulkNowIso;
        // ربط كود المورد تلقائياً بحقل supplierCode المخصص للمورد
        // (حقل barcode محجوز لكود المدير AL.XXXX لا نكتب فوقه)
        // المرات الجاية ستتطابق بـ supplierCode مباشرة بدقة 100%
        const codeIsNumeric = /^\d{5,15}$/.test(match.code);
        if (codeIsNumeric && !p.supplierCode) {
          updated.supplierCode = match.code;
          autoLinkedCount++;
        }
        changedProducts.push(updated);
        return updated;
      }
      return p;
    });

    // حفظ سجل التغييرات في قاعدة البيانات
    const logEntries = matchedItems.map(m => ({
      code: m.code,
      product_name: m.product.name,
      old_price: m.oldPrice,
      new_price: m.newPrice,
      change_percent: m.oldPrice > 0 ? parseFloat((((m.newPrice - m.oldPrice) / m.oldPrice) * 100).toFixed(2)) : 0,
      cashier: user?.username || 'مدير'
    }));

    if (isKeysConfigured && supabase) {
      try {
        const { error } = await supabase.from('price_logs').insert(logEntries);
        if (error) {
          console.warn('⚠️ فشل حفظ السجل في جدول price_logs، سيتم الحفظ محلياً:', error);
          const localLogs = JSON.parse(localStorage.getItem('price_update_logs') || '[]');
          localStorage.setItem('price_update_logs', JSON.stringify([...localLogs, ...logEntries]));
        }
      } catch (err) {
        console.error('❌ خطأ أثناء حفظ السجل بالداتابيز:', err);
        const localLogs = JSON.parse(localStorage.getItem('price_update_logs') || '[]');
        localStorage.setItem('price_update_logs', JSON.stringify([...localLogs, ...logEntries]));
      }
    } else {
      const localLogs = JSON.parse(localStorage.getItem('price_update_logs') || '[]');
      localStorage.setItem('price_update_logs', JSON.stringify([...localLogs, ...logEntries]));
    }

    setProducts(updatedProducts);
    localStorage.setItem('products', JSON.stringify(updatedProducts));
    storageOptimizer.clearCache();

    // حفظ المنتجات المعدلة في IndexedDB كـ pending ثم رفعها للسحابة (نفس مسار تعديل المنتج الفردي)
    await Promise.all(
      changedProducts.map(p =>
        syncManager.markPending('products', p).catch(err => console.error('خطأ حفظ تحديث السعر في IDB:', err))
      )
    );
    await syncManager.syncStore('products').catch(err => console.warn('مزامنة تحديث الأسعار خلفياً:', err));

    // إرسال الإشارات لتحديث المزامنة ونقاط البيع
    window.dispatchEvent(new CustomEvent('productsUpdated', {
      detail: {
        action: 'updated',
        products: updatedProducts
      }
    }));

    publish(EVENTS.PRODUCTS_CHANGED, {
      type: 'update_bulk',
      products: updatedProducts
    });

    notifyProductUpdated(`تحديث جماعي لأسعار ${matchedCount} منتج`);
    setShowBulkPriceModal(false);
    setBulkInputText('');
    setBulkPreview([]);
    setBulkImportMessage('');
    const autoLinkMsg = autoLinkedCount > 0 ? ` وتم ربط كود المورد تلقائياً بـ ${autoLinkedCount} منتج.` : '';
    notifySuccess('تحديث الأسعار', `تم تحديث أسعار ${matchedCount} منتج بنجاح ومزامنتها وأرشفتها!${autoLinkMsg} تم حفظ نسخة احتياطية للتراجع عنها.`);
  };

  const handleRollbackPrices = async () => {
    try {
      const backupDataStr = localStorage.getItem('products_backup_before_bulk');
      if (!backupDataStr) {
        notifyError('استعادة الأسعار', 'لا توجد نسخة احتياطية للتراجع عنها');
        return;
      }
      const backupProducts = JSON.parse(backupDataStr);
      if (!Array.isArray(backupProducts)) {
        notifyError('استعادة الأسعار', 'بيانات النسخة الاحتياطية غير صالحة');
        return;
      }

      const nowIso = new Date().toISOString();
      const prevById = new Map(products.map(p => [String(p?.id), p]));
      const stampedBackup = backupProducts.map(bp => {
        const cur = prevById.get(String(bp?.id));
        const changed = !cur || Number(cur.price) !== Number(bp.price) || Number(cur.costPrice ?? cur.cost ?? 0) !== Number(bp.costPrice ?? bp.cost ?? 0);
        return changed ? { ...bp, updated_at: nowIso, sync_status: 'pending' } : bp;
      });

      setProducts(stampedBackup);
      localStorage.setItem('products', JSON.stringify(stampedBackup));
      localStorage.removeItem('products_backup_before_bulk');
      storageOptimizer.clearCache();

      // مزامنة التراجع مع IndexedDB والسحابة حتى لا تعيده المزامنة للخلف
      const changedRecords = stampedBackup.filter(p => p.sync_status === 'pending');
      for (const rec of changedRecords) {
        await syncManager.markPending('products', rec).catch(() => {});
      }
      if (changedRecords.length > 0) {
        syncManager.syncStore('products').catch(() => {});
      }

      // إرسال الإشارات لتحديث المزامنة ونقاط البيع
      window.dispatchEvent(new CustomEvent('productsUpdated', {
        detail: {
          action: 'updated',
          products: stampedBackup
        }
      }));

      publish(EVENTS.PRODUCTS_CHANGED, {
        type: 'update_bulk_rollback',
        products: stampedBackup
      });

      notifySuccess('استعادة الأسعار', '⏪ تم التراجع واستعادة الأسعار السابقة ومزامنتها بنجاح!');
    } catch (err) {
      console.error(err);
      notifyError('خطأ', 'حدث خطأ أثناء استعادة النسخة الاحتياطية');
    }
  };

  const handleAddProduct = async () => {
    try {
      const trimmedProdName = String(newProduct.name || '').trim();
      // التحقق من صحة البيانات
      if (!trimmedProdName) {
        notifyValidationError('اسم المنتج', 'اسم المنتج مطلوب ولا يمكن أن يكون فارغاً');
        return;
      }

      if (!newProduct.price || parseFloat(newProduct.price) <= 0) {
        notifyValidationError('السعر', 'السعر مطلوب ويجب أن يكون أكبر من صفر');
        return;
      }

      // التحقق من عدم تكرار اسم المنتج (محمي ضد الأسماء الفارغة)
      const existingProduct = products.find(p => p && p.name && String(p.name).trim().toLowerCase() === trimmedProdName.toLowerCase());
      if (existingProduct) {
        notifyDuplicateError(trimmedProdName, 'منتج');
        return;
      }

      // التحقق من عدم تكرار الباركود عند إدخال باركود جديد
      const barcodeStr = (newProduct.barcode || '').toString().trim();
      if (barcodeStr) {
        const existingBarcodeProduct = products.find(p => p && p.barcode && String(p.barcode).trim().toLowerCase() === barcodeStr.toLowerCase());
        if (existingBarcodeProduct) {
          notifyValidationError('الباركود', 'هذا الباركود مرتبط بمنتج موجود بالفعل.');
          return;
        }
      }

      // التحقق من اختيار المجموعة الرئيسية
      if (!newProduct.mainCategoryId) {
        notifyValidationError('المجموعة الرئيسية', 'يرجى اختيار المجموعة الرئيسية');
        return;
      }

      if (inventoryEnabled) {
        if (newProduct.stock === '' || isNaN(parseInt(newProduct.stock))) {
          notifyValidationError('المخزون', 'يرجى إدخال كمية المخزون (إدارة المخزون مفعّلة)');
          return;
        }
        if (parseInt(newProduct.stock) < 0) {
          notifyValidationError('المخزون', 'المخزون لا يمكن أن يكون سالباً');
          return;
        }
        if (newProduct.minStock === '' || isNaN(parseInt(newProduct.minStock))) {
          notifyValidationError('الحد الأدنى', 'يرجى إدخال الحد الأدنى للمخزون');
          return;
        }
        if (parseInt(newProduct.minStock) < 0) {
          notifyValidationError('الحد الأدنى', 'الحد الأدنى لا يمكن أن يكون سالباً');
          return;
        }
        if (parseInt(newProduct.minStock) > parseInt(newProduct.stock)) {
          notifyValidationError('الحد الأدنى', 'الحد الأدنى لا يمكن أن يكون أكبر من المخزون الحالي');
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const addMainCatObj = categories.find(c => c && (String(c.id) === String(newProduct.mainCategoryId) || c.name === newProduct.mainCategoryId));
      const addSubCatObj = newProduct.subCategoryId ? categories.find(c => c && (String(c.id) === String(newProduct.subCategoryId) || c.name === newProduct.subCategoryId)) : null;
      const finalCategoryName = addSubCatObj ? addSubCatObj.name : (addMainCatObj ? addMainCatObj.name : (newProduct.category || ''));
      const subProds = products.filter(p => p && String(p.subCategoryId || p.category) === String(newProduct.subCategoryId || finalCategoryName));
      const nextSort = getNextSortOrder(subProds);

      const product = {
        id: String(Date.now()),
        ...newProduct,
        name: trimmedProdName,
        category: finalCategoryName,
        price: parseFloat(newProduct.price),
        wholesalePrice: newProduct.wholesalePrice !== '' && newProduct.wholesalePrice !== undefined && !isNaN(parseFloat(newProduct.wholesalePrice)) ? parseFloat(newProduct.wholesalePrice) : parseFloat(newProduct.price),
        stock: newProduct.stock !== '' && newProduct.stock !== undefined && !isNaN(parseInt(newProduct.stock)) ? parseInt(newProduct.stock) : 0,
        minStock: newProduct.minStock !== '' && newProduct.minStock !== undefined && !isNaN(parseInt(newProduct.minStock)) ? parseInt(newProduct.minStock) : 0,
        sort_order: nextSort,
        sync_status: 'pending',
        _isNewLocally: true,
        created_at: nowIso,
        updated_at: nowIso
      };
      const updatedProducts = [...products, product];
      setProducts(updatedProducts);

      // 1. التحديث الفوري في IndexedDB وحفظ LocalStorage
      await databaseManager.update('products', product).catch(err => console.error('خطأ تحديث قاعدة البيانات للمنتج:', err));
      try { localStorage.setItem('products', JSON.stringify(updatedProducts)); } catch (lsErr) { console.warn('LS products warning:', lsErr); }
      storageOptimizer.clearCache();

      // 2. الإدراج المباشر والصريح في سحابة Supabase
      if (isKeysConfigured && supabase) {
        try {
          let imageVal = product.imagePath || product.image_path || null;
          if (product.customColor || product.supplierCode || product.wholesalePrice) {
            let existingImg = imageVal || '';
            if (typeof imageVal === 'string' && imageVal.startsWith('{')) {
              try { existingImg = JSON.parse(imageVal).img || ''; } catch (_) { existingImg = ''; }
            }
            imageVal = JSON.stringify({
              color: product.customColor || '',
              code: product.supplierCode || '',
              wp: product.wholesalePrice || 0,
              img: existingImg
            });
          }

          const { error: prodErr } = await supabase.from('products').insert({
            id: product.id,
            name: product.name,
            price: product.price,
            cost: product.costPrice || product.cost || 0,
            stock: product.stock,
            barcode: product.barcode || null,
            main_category_id: product.mainCategoryId || null,
            sub_category_id: product.subCategoryId || null,
            sort_order: product.sort_order,
            image_path: imageVal,
            updated_at: nowIso
          });
          if (!prodErr) {
            product.sync_status = 'synced';
            delete product._isNewLocally;
            await databaseManager.update('products', product).catch(() => {});
          }
        } catch (err) {
          console.warn('⚠️ [Products] Direct cloud product insert warning:', err);
        }
      }

      // 3. تشغيل مزامنة السحابة خلفياً
      await syncManager.syncStore('products').catch(err => console.warn('مزامنة الإضافة خلفياً:', err));

      // إرسال إشارة لتحديث نقطة البيع فورياً
      window.dispatchEvent(new CustomEvent('productsUpdated', {
        detail: {
          action: 'added',
          product: product,
          products: updatedProducts
        }
      }));

      // نشر حدث تغيير المنتجات
      try {
        publish(EVENTS.PRODUCTS_CHANGED, {
          type: 'create',
          product: product,
          products: updatedProducts
        });
      } catch (_) {}

      setNewProduct({
        name: '',
        price: '',
        category: '',
        mainCategoryId: '',
        subCategoryId: '',
        stock: '',
        minStock: '',
        barcode: '',
        supplierCode: '',
        wholesalePrice: '',
        customColor: ''
      });
      setShowAddModal(false);

      // إشعار نجاح الإضافة
      notifyProductAdded(product.name);
    } catch (err) {
      console.error('❌ [Products] handleAddProduct error:', err);
      notifyError('إضافة منتج', 'تعذر حفظ المنتج الجديد، يرجى المحاولة مرة أخرى');
    }
  };

  const handleEditProduct = (product) => {
    setEditingProduct(product);

    let mainId = '';
    let subId = '';
    let categoryName = product.category || '';

    // البحث عن الفئة الرئيسية والفرعية سواء بالمعرف ID أو الاسم Name
    if (product.mainCategoryId) {
      const foundMain = categories.find(c => String(c.id) === String(product.mainCategoryId) || c.name === product.mainCategoryId);
      if (foundMain) {
        mainId = foundMain.id || foundMain.name;
      }
    }

    if (product.subCategoryId) {
      const foundSub = categories.find(c => String(c.id) === String(product.subCategoryId) || c.name === product.subCategoryId);
      if (foundSub) {
        subId = foundSub.id || foundSub.name;
        if (!mainId && foundSub.parentId) {
          const parentCat = categories.find(c => String(c.id) === String(foundSub.parentId) || c.name === foundSub.parentId);
          if (parentCat) {
            mainId = parentCat.id || parentCat.name;
          }
        }
      }
    }

    // Fallback بأسماء الفئات لمنتجات قديمة
    if (!mainId && categoryName) {
      const matchedCat = categories.find(c => c.name === categoryName || String(c.id) === String(categoryName));
      if (matchedCat) {
        if (matchedCat.parentId) {
          subId = matchedCat.id || matchedCat.name;
          const parentCat = categories.find(c => String(c.id) === String(matchedCat.parentId) || c.name === matchedCat.parentId);
          if (parentCat) {
            mainId = parentCat.id || parentCat.name;
          } else {
            mainId = matchedCat.parentId;
          }
        } else {
          mainId = matchedCat.id || matchedCat.name;
        }
      }
    }

    setNewProduct({
      ...product,
      name: product.name || '',
      price: product.price !== undefined ? product.price : '',
      wholesalePrice: product.wholesalePrice !== undefined ? product.wholesalePrice : '',
      stock: product.stock !== undefined ? product.stock : '',
      minStock: product.minStock !== undefined ? product.minStock : '',
      barcode: product.barcode || '',
      supplierCode: product.supplierCode || '',
      customColor: product.customColor || '',
      mainCategoryId: mainId,
      subCategoryId: subId,
      category: categoryName
    });

    setShowAddModal(true);
  };

  const handleUpdateProduct = async () => {
    try {
      if (!editingProduct) return;

      const trimmedName = String(newProduct.name || '').trim();
      if (!trimmedName) {
        notifyValidationError('اسم المنتج', 'اسم المنتج مطلوب ولا يمكن أن يكون فارغاً');
        return;
      }

      // التحقق من عدم تكرار الباركود عند تعديل منتج موجود
      const barcodeStr = (newProduct.barcode || '').toString().trim();
      if (barcodeStr) {
        const existingBarcodeProduct = products.find(p => 
          p &&
          String(p.id) !== String(editingProduct.id) && 
          p.barcode && 
          String(p.barcode).trim().toLowerCase() === barcodeStr.toLowerCase()
        );
        if (existingBarcodeProduct) {
          notifyValidationError('الباركود', 'هذا الباركود مرتبط بمنتج موجود بالفعل.');
          return;
        }
      }

      if (newProduct.price === '' || newProduct.price === null || newProduct.price === undefined || isNaN(parseFloat(newProduct.price)) || parseFloat(newProduct.price) < 0) {
        notifyValidationError('السعر', 'يرجى إدخال سعر صحيح للمنتج');
        return;
      }

      if (!newProduct.mainCategoryId) {
        notifyValidationError('المجموعة الرئيسية', 'يرجى اختيار المجموعة الرئيسية للمنتج');
        return;
      }

      if (inventoryEnabled) {
        if (newProduct.stock === '' || isNaN(parseInt(newProduct.stock))) {
          notifyValidationError('المخزون', 'يرجى إدخال كمية المخزون (إدارة المخزون مفعّلة)');
          return;
        }
        if (parseInt(newProduct.stock) < 0) {
          notifyValidationError('المخزون', 'المخزون لا يمكن أن يكون سالباً');
          return;
        }
        if (newProduct.minStock === '' || isNaN(parseInt(newProduct.minStock))) {
          notifyValidationError('الحد الأدنى', 'يرجى إدخال الحد الأدنى للمخزون');
          return;
        }
        if (parseInt(newProduct.minStock) < 0) {
          notifyValidationError('الحد الأدنى', 'الحد الأدنى لا يمكن أن يكون سالباً');
          return;
        }
        if (parseInt(newProduct.minStock) > parseInt(newProduct.stock)) {
          notifyValidationError('الحد الأدنى', 'الحد الأدنى لا يمكن أن يكون أكبر من المخزون الحالي');
          return;
        }
      }

      // استخراج الفئة الرئيسية والفرعية بدقة
      const mainCatObj = categories.find(c => c && (String(c.id) === String(newProduct.mainCategoryId) || c.name === newProduct.mainCategoryId));
      const subCatObj = newProduct.subCategoryId ? categories.find(c => c && (String(c.id) === String(newProduct.subCategoryId) || c.name === newProduct.subCategoryId)) : null;

      const finalCategoryName = subCatObj ? subCatObj.name : (mainCatObj ? mainCatObj.name : newProduct.category || '');

      const nowIso = new Date().toISOString();
      const targetIdStr = String(editingProduct.id);

      const updatedProduct = {
        ...editingProduct,
        ...newProduct,
        id: targetIdStr,
        name: trimmedName,
        price: parseFloat(newProduct.price),
        wholesalePrice: newProduct.wholesalePrice === '' ? 0 : (newProduct.wholesalePrice !== undefined && !isNaN(parseFloat(newProduct.wholesalePrice)) ? parseFloat(newProduct.wholesalePrice) : (editingProduct && editingProduct.wholesalePrice !== undefined ? editingProduct.wholesalePrice : 0)),
        mainCategoryId: mainCatObj ? (mainCatObj.id || mainCatObj.name) : newProduct.mainCategoryId,
        subCategoryId: subCatObj ? (subCatObj.id || subCatObj.name) : (newProduct.subCategoryId || null),
        category: finalCategoryName,
        stock: newProduct.stock !== '' && newProduct.stock !== undefined && !isNaN(parseInt(newProduct.stock)) ? parseInt(newProduct.stock) : (editingProduct && editingProduct.stock !== undefined ? editingProduct.stock : 0),
        minStock: newProduct.minStock !== '' && newProduct.minStock !== undefined && !isNaN(parseInt(newProduct.minStock)) ? parseInt(newProduct.minStock) : (editingProduct && editingProduct.minStock !== undefined ? editingProduct.minStock : 0),
        updated_at: nowIso
      };

      // مطابقة المعرفات بنص صريح لضمان التحديث في القائمة
      const updatedProducts = products.map(p => p && String(p.id) === targetIdStr ? updatedProduct : p);
      setProducts(updatedProducts);

      // 1. التحديث الصريح لـ IndexedDB من خلال syncManager (الجهة الوحيدة المسموح لها بتعيين pending)
      await syncManager.markPending('products', updatedProduct).catch(err => console.error('خطأ حفظ تعديل المنتج في IDB:', err));

      // 2. الحفظ في LocalStorage وتفريغ الكاش
      try { localStorage.setItem('products', JSON.stringify(updatedProducts)); } catch (lsErr) { console.warn('LS products warning:', lsErr); }
      storageOptimizer.clearCache();

      // 3. المزامنة السحابية الفورية بعد التأكد من حفظ الحالة المحلية
      await syncManager.syncStore('products').catch(err => console.warn('مزامنة التعديل خلفياً:', err));

      // إرسال إشارة لتحديث نقطة البيع والصفحات فورياً
      window.dispatchEvent(new CustomEvent('productsUpdated', {
        detail: {
          action: 'updated',
          product: updatedProduct,
          products: updatedProducts
        }
      }));

      // نشر حدث تغيير المنتجات
      try {
        publish(EVENTS.PRODUCTS_CHANGED, {
          type: 'update',
          product: updatedProduct,
          products: updatedProducts
        });
      } catch (_) {}

      setEditingProduct(null);
      setNewProduct({
        name: '',
        price: '',
        category: '',
        mainCategoryId: '',
        subCategoryId: '',
        stock: '',
        minStock: '',
        barcode: '',
        supplierCode: '',
        wholesalePrice: '',
        customColor: ''
      });
      setShowAddModal(false);

      // إشعار نجاح التحديث
      notifyProductUpdated(updatedProduct.name);
    } catch (err) {
      console.error('❌ [Products] handleUpdateProduct error:', err);
      notifyError('تحديث المنتج', 'تعذر حفظ تعديلات المنتج، يرجى المحاولة مرة أخرى');
    }
  };

  const handleDeleteProduct = async (id) => {
    try {
      const targetIdStr = String(id);
      const product = products.find(p => p && String(p.id) === targetIdStr);
      if (window.confirm('هل أنت متأكد من حذف هذا المنتج؟')) {
        const updatedProducts = products.filter(p => p && String(p.id) !== targetIdStr);
        setProducts(updatedProducts);

        // 1. تسجيل شاهد الحذف وسجل الحذف محلياً وسحابياً فوراً
        syncManager.addDeletedTombstone('products', targetIdStr);
        await databaseManager.delete('products', targetIdStr).catch(err => console.error('IDB delete product error:', err));

        // 2. الحفظ في LocalStorage وتفريغ الكاش
        try { localStorage.setItem('products', JSON.stringify(updatedProducts)); } catch (lsErr) { console.warn('LS products warning:', lsErr); }
        storageOptimizer.clearCache();

        // 3. الحذف المباشر الصريح من سحابة Supabase للتأكد من التنفيذ الفوري
        if (isKeysConfigured && supabase) {
          try {
            await supabase.from('products').delete().eq('id', targetIdStr);
            await databaseManager.deletePhysical('products', targetIdStr).catch(() => {});
          } catch (cloudErr) {
            console.warn('⚠️ [Products] Direct cloud delete warning:', cloudErr);
          }
        }

        // 4. المزامنة الفورية مع السحابة لتأكيد التزامن مع باقي الأجهزة
        syncManager.syncStore('products').catch(err => console.warn('مزامنة الحذف خلفياً:', err));

        // إرسال إشارة لتحديث نقطة البيع فورياً
        window.dispatchEvent(new CustomEvent('productsUpdated', {
          detail: {
            action: 'deleted',
            product: product,
            products: updatedProducts
          }
        }));

        // نشر حدث تغيير المنتجات
        try {
          publish(EVENTS.PRODUCTS_CHANGED, {
            type: 'delete',
            productId: targetIdStr,
            products: updatedProducts
          });
        } catch (_) {}

        // إشعار نجاح الحذف
        if (product) notifyProductDeleted(product.name);
      }
    } catch (err) {
      console.error('❌ [Products] handleDeleteProduct error:', err);
      notifyError('حذف المنتج', 'تعذر حذف المنتج، يرجى المحاولة مرة أخرى');
    }
  };

  const lowStockProducts = inventoryEnabled ? products.filter(p => p.stock <= p.minStock) : [];

  // الاشتراك في أحداث تغيير المنتجات من صفحات أخرى
  useEffect(() => {
    const reloadProducts = () => {
      const savedProducts = JSON.parse(localStorage.getItem('products') || '[]');
      setProducts(savedProducts);
    };

    const reloadCategories = () => {
      const savedCategories = JSON.parse(localStorage.getItem('productCategories') || '[]');
      setCategories(savedCategories);
    };

    const unsubscribe = subscribe(EVENTS.PRODUCTS_CHANGED, () => {
      reloadProducts();
    });

    const unsubscribeCategories = subscribe(EVENTS.CATEGORIES_CHANGED, () => {
      reloadCategories();
    });

    const unsubscribeImport = subscribe(EVENTS.DATA_IMPORTED, (payload) => {
      if (payload.includes?.('products')) {
        reloadProducts();
      }
      if (payload.includes?.('categories')) {
        reloadCategories();
      }
    });

    return () => {
      unsubscribe();
      unsubscribeCategories();
      unsubscribeImport();
    };
  }, []);

  // الاستماع لتغييرات التخزين المحلية وأحداث Realtime القادمة من الأجهزة الأخرى
  useEffect(() => {
    const handleReload = (e) => {
      const target = e?.detail?.table || e?.detail?.type || e?.key;
      if (!target || target === 'products' || target === 'categories' || target === 'productCategories') {
        try {
          const savedProducts = JSON.parse(localStorage.getItem('products') || '[]');
          setProducts(savedProducts);
          const savedCategories = JSON.parse(localStorage.getItem('productCategories') || '[]');
          setCategories(savedCategories);
        } catch (err) {
          console.error('[Products] Failed to reload state from localStorage:', err);
        }
      }
    };

    window.addEventListener('storage', handleReload);
    window.addEventListener('realtimeDataUpdate', handleReload);
    window.addEventListener('dataUpdated', handleReload);

    return () => {
      window.removeEventListener('storage', handleReload);
      window.removeEventListener('realtimeDataUpdate', handleReload);
      window.removeEventListener('dataUpdated', handleReload);
    };
  }, []);

  if (!hasProductsAccess) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-purple-50 to-blue-50 flex items-center justify-center" dir="rtl">
        <div className="glass-card p-8 text-center max-w-md mx-4">
          <div className="w-20 h-20 bg-red-100 rounded-full mx-auto mb-6 flex items-center justify-center">
            <Shield className="h-10 w-10 text-red-600" />
          </div>
          <h2 className="text-2xl font-bold text-slate-800 mb-4">غير مصرح لك</h2>
          <p className="text-slate-600 mb-6">
            ليس لديك صلاحية للوصول إلى صفحة المنتجات. يرجى التواصل مع المدير.
          </p>
          <div className="text-sm text-slate-500">
            دورك الحالي: {user?.role === 'admin' ? 'مدير عام' : user?.role === 'manager' ? 'مدير' : 'كاشير'}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen relative overflow-hidden" dir="rtl">
      {/* Background Animation */}
      <div className="absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 -right-40 w-96 h-96 bg-purple-500 rounded-full mix-blend-multiply filter blur-3xl opacity-5 animate-float"></div>
        <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-blue-500 rounded-full mix-blend-multiply filter blur-3xl opacity-5 animate-float" style={{ animationDelay: '2s' }}></div>
        <div className="absolute top-40 left-40 w-96 h-96 bg-green-500 rounded-full mix-blend-multiply filter blur-3xl opacity-5 animate-float" style={{ animationDelay: '4s' }}></div>
      </div>

      <div className="relative z-10 p-3 md:p-4 lg:p-6 xl:p-8 space-y-3 md:space-y-4 lg:space-y-6 xl:space-y-8 max-w-full overflow-x-hidden">
        {/* Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center space-y-4 md:space-y-0">
          <div className="flex-1">
            <h1 className="text-sm md:text-base lg:text-lg xl:text-xl font-bold text-slate-900 mb-2 md:mb-3">
              إدارة المنتجات
            </h1>
            <p className="text-slate-600 text-xs md:text-xs lg:text-sm xl:text-sm font-medium">إدارة مخزون الأدوات الصحية - Elking</p>
          </div>
          <div className="flex space-x-2">
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                soundManager.play('openWindow');
                setShowAddModal(true);
              }}
              className="btn-primary flex items-center px-3 md:px-4 py-2 md:py-3 text-xs md:text-xs lg:text-sm font-semibold min-h-[40px] cursor-pointer"
              style={{
                pointerEvents: 'auto',
                zIndex: 10,
                position: 'relative'
              }}
            >
              <Plus className="h-4 w-4 md:h-5 md:w-5 mr-2 md:mr-3" />
              إضافة منتج جديد
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                soundManager.play('openWindow');
                setShowAddCategoryModal(true);
              }}
              className="bg-gradient-to-r from-purple-600 to-purple-500 hover:from-purple-700 hover:to-purple-600 text-slate-800 px-3 md:px-4 py-2 md:py-3 rounded-lg text-xs md:text-xs lg:text-sm font-semibold transition-all duration-300 flex items-center min-h-[40px] cursor-pointer"
              style={{
                pointerEvents: 'auto',
                zIndex: 10,
                position: 'relative'
              }}
            >
              <FolderPlus className="h-4 w-4 md:h-5 md:w-5 mr-2 md:mr-3" />
              إضافة فئة جديدة
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                soundManager.play('openWindow');
                setShowBulkPriceModal(true);
              }}
              className="bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-700 hover:to-amber-600 text-white px-3 md:px-4 py-2 md:py-3 rounded-lg text-xs md:text-xs lg:text-sm font-semibold transition-all duration-300 flex items-center min-h-[40px] cursor-pointer"
              style={{
                pointerEvents: 'auto',
                zIndex: 10,
                position: 'relative'
              }}
            >
              <RefreshCw className="h-4 w-4 md:h-5 md:w-5 mr-2 md:mr-3" />
              تحديث الأسعار الجماعي ⚡
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setShowManageCategoriesModal(true);
              }}
              className="bg-gradient-to-r from-blue-600 to-indigo-500 hover:from-blue-700 hover:to-indigo-600 text-slate-800 px-3 md:px-4 py-2 md:py-3 rounded-lg text-xs md:text-xs lg:text-sm font-semibold transition-all duration-300 flex items-center min-h-[40px] cursor-pointer"
              style={{
                pointerEvents: 'auto',
                zIndex: 10,
                position: 'relative'
              }}
            >
              <Settings className="h-4 w-4 md:h-5 md:w-5 mr-2 md:mr-3" />
              إدارة الفئات
            </button>
          </div>
        </div>

        {/* زر التراجع عن التعديل الجماعي في حالة وجود نسخة احتياطية */}
        {localStorage.getItem('products_backup_before_bulk') && (
          <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-2xl flex flex-col md:flex-row justify-between items-start md:items-center gap-3 text-right">
            <div>
              <h4 className="font-bold text-amber-300 text-sm flex items-center gap-1.5">
                ⚠️ هل تريد التراجع عن التحديث الجماعي الأخير للأسعار؟
              </h4>
              <p className="text-slate-400 text-xs mt-1">
                تم حفظ نسخة احتياطية تلقائياً لأسعارك قبل إجراء التحديث الجماعي الأخير لمنتجات BR وسمارت. يمكنك استعادتها الآن بضغطة زر.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  soundManager.play('click');
                  handleRollbackPrices();
                }}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                ↩️ تراجع واستعادة الأسعار السابقة
              </button>
              <button
                onClick={() => {
                  soundManager.play('click');
                  localStorage.removeItem('products_backup_before_bulk');
                  // إجبار المكون على إعادة الرسم لإخفاء الشريط
                  setProducts([...products]);
                }}
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                تجاهل وتأكيد الأسعار
              </button>
            </div>
          </div>
        )}

        {/* Stats Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-4 ipad-grid ipad-pro-grid gap-3 md:gap-4 lg:gap-6 xl:gap-8 mb-6">
          <div className="glass-card group p-4 md:p-6 lg:p-8">
            <div className="flex items-center justify-between mb-4 md:mb-6">
              <div className="flex-1">
                <p className="text-xs font-medium text-slate-600 mb-1 uppercase tracking-wide">إجمالي المنتجات</p>
                <p className="text-lg md:text-xl lg:text-2xl font-bold text-slate-800 mb-2">{products.length}</p>
                <div className="flex items-center text-xs">
                  <span className="text-blue-700 font-semibold">منتجات متاحة</span>
                </div>
              </div>
              <div className="p-2 md:p-3 lg:p-4 bg-gradient-to-r from-blue-500 to-indigo-500 rounded-xl md:rounded-2xl shadow-lg">
                <Package className="h-4 w-4 md:h-5 md:w-5 lg:h-6 lg:w-6 text-white" />
              </div>
            </div>
          </div>

          <div className="glass-card group p-4 md:p-6 lg:p-8">
            <div className="flex items-center justify-between mb-4 md:mb-6">
              <div className="flex-1">
                <p className="text-xs font-medium text-slate-600 mb-1 uppercase tracking-wide">قيمة المخزون</p>
                <p className="text-lg md:text-xl lg:text-2xl font-bold text-slate-800 mb-2">
                  {products.reduce((total, p) => safeMath.add(total, safeMath.multiply(p.price, p.stock)), 0).toLocaleString('en-US')} ج.م
                </p>
                <div className="flex items-center text-xs">
                  <span className="text-emerald-700 font-semibold">قيمة المخزون</span>
                </div>
              </div>
              <div className="p-2 md:p-3 lg:p-4 bg-gradient-to-r from-green-500 to-emerald-500 rounded-xl md:rounded-2xl shadow-lg">
                <Tag className="h-4 w-4 md:h-5 md:w-5 lg:h-6 lg:w-6 text-white" />
              </div>
            </div>
          </div>

          <div className="glass-card group p-6 md:p-8 lg:p-10 xl:p-12 col-span-2">
            <div className="flex items-center justify-between mb-6 md:mb-8">
              <div className="flex-1">
                <p className="text-sm md:text-base font-medium text-slate-600 mb-2 uppercase tracking-wide">منخفضة المخزون</p>
                <p className="text-2xl md:text-3xl lg:text-4xl xl:text-5xl font-bold text-slate-800 mb-4">{lowStockProducts.length}</p>
                <div className="flex items-center text-sm md:text-base">
                  <span className="text-orange-300 font-medium">تحتاج إعادة تموين</span>
                </div>
                {lowStockProducts.length > 0 && (
                  <div className="mt-4 text-sm md:text-base text-orange-200 max-h-32 md:max-h-40 overflow-y-auto">
                    {lowStockProducts.map(product => (
                      <div key={product.id} className="truncate mb-1">
                        {emojiManager.getProductEmoji(product)} {product.name}: {product.stock}/{product.minStock}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="p-4 md:p-5 lg:p-6 xl:p-8 bg-gradient-to-r from-orange-500 to-amber-500 rounded-xl md:rounded-2xl shadow-lg">
                <AlertTriangle className="h-6 w-6 md:h-8 md:w-8 lg:h-10 lg:w-10 xl:h-12 xl:w-12 text-slate-800" />
              </div>
            </div>
          </div>

        </div>

        {/* Filters */}
        <div className="glass-card p-4 md:p-6 mb-6 relative z-10">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1 relative">
              <Search className="absolute right-3 md:right-4 top-1/2 transform -translate-y-1/2 text-blue-300 h-5 w-5 md:h-6 md:w-6" />
              <input
                type="text"
                placeholder="البحث بالاسم..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="input-modern w-full pr-12 md:pr-14 pl-3 md:pl-4 py-3 md:py-4 text-base md:text-lg text-right font-medium"
              />
            </div>

            <div className="relative min-w-[180px]">
              <Filter className="absolute right-3 md:right-4 top-1/2 transform -translate-y-1/2 text-blue-300 h-5 w-5 md:h-6 md:w-6" />
              <select
                value={selectedMainCategory}
                onChange={(e) => {
                  setSelectedMainCategory(e.target.value);
                  setSelectedSubCategory('الكل');
                }}
                className="input-modern pr-12 md:pr-14 pl-3 md:pl-4 py-3 md:py-4 text-base md:text-lg text-right font-medium appearance-none bg-white border-slate-400 text-slate-800 w-full"
              >
                <option value="الكل" className="bg-white text-slate-800">الكل (رئيسي)</option>
                {categories.filter(c => !c.parentId).map((cat, idx) => (
                  <option key={`${cat.id || cat.name}-${idx}`} value={cat.name} className="bg-white text-slate-800">
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative min-w-[180px]">
              <select
                value={selectedSubCategory}
                onChange={(e) => setSelectedSubCategory(e.target.value)}
                className="input-modern pr-6 pl-3 md:pl-4 py-3 md:py-4 text-base md:text-lg text-right font-medium appearance-none bg-white border-slate-400 text-slate-800 w-full"
              >
                <option value="الكل" className="bg-white text-slate-800">الكل (فرعي)</option>
                {categories
                  .filter(c => {
                    if (!c.parentId) return false;
                    if (selectedMainCategory === 'الكل') return true;
                    const parent = categories.find(p => String(p.id) === String(c.parentId) || p.name === c.parentId);
                    return parent && parent.name === selectedMainCategory;
                  })
                  .map((cat, idx) => (
                    <option key={`${cat.id || cat.name}-${idx}`} value={cat.name} className="bg-white text-slate-800">
                      {cat.name}
                    </option>
                  ))
                }
              </select>
            </div>

            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (selectedCategory === 'الكل' || !selectedCategory) { return; }
                soundManager.play('openWindow');
                setRenameCategoryModal({
                  isOpen: true,
                  oldName: selectedCategory,
                  newName: selectedCategory
                });
              }}
              disabled={selectedCategory === 'الكل' || !selectedCategory}
              className={`btn-primary flex items-center px-4 md:px-6 py-3 md:py-4 text-sm md:text-base font-semibold min-h-[50px] cursor-pointer ${selectedCategory === 'الكل' || !selectedCategory ? 'opacity-50 cursor-not-allowed' : ''}`}
              style={{
                pointerEvents: selectedCategory === 'الكل' || !selectedCategory ? 'none' : 'auto',
                zIndex: 10,
                position: 'relative'
              }}
            >
              <Edit className="h-5 w-5 md:h-6 md:w-6 mr-2" />
              تعديل الفئة
            </button>

            <button
              onClick={async (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (selectedCategory === 'الكل' || !selectedCategory) { return; }
                
                const catToDelete = categories.find(c => c.name === selectedCategory);
                if (!catToDelete) return;
                const catIdStr = String(catToDelete.id || catToDelete.name);
                const isMainCat = !catToDelete.parentId;

                let subCatsToDelete = [];
                let productsToDelete = [];

                if (isMainCat) {
                  subCatsToDelete = categories.filter(c => c.parentId && (String(c.parentId) === catIdStr || c.parentId === selectedCategory));
                  const subCatIdsSet = new Set(subCatsToDelete.map(s => String(s.id || s.name)));
                  const subCatNamesSet = new Set(subCatsToDelete.map(s => s.name));

                  productsToDelete = products.filter(p => 
                    String(p.mainCategoryId) === catIdStr || 
                    p.mainCategoryId === selectedCategory ||
                    (p.subCategoryId && subCatIdsSet.has(String(p.subCategoryId))) ||
                    (p.category && subCatNamesSet.has(p.category)) ||
                    p.category === selectedCategory
                  );

                  if (!window.confirm(`سيتم حذف المجموعة الرئيسية "${selectedCategory}" مع ${subCatsToDelete.length} مجموعة فرعية و ${productsToDelete.length} منتج تابع لها. هل تريد المتابعة؟`)) return;
                } else {
                  productsToDelete = products.filter(p => 
                    String(p.subCategoryId) === catIdStr || 
                    p.subCategoryId === selectedCategory || 
                    p.category === selectedCategory
                  );

                  if (!window.confirm(`سيتم حذف المجموعة الفرعية "${selectedCategory}" مع ${productsToDelete.length} منتج تابع لها. هل تريد المتابعة؟`)) return;
                }

                // 1. حذف كافة المنتجات التابعة صراحة وإنشاء شواهد الحذف (Tombstones)
                const deleteProdIdsSet = new Set(productsToDelete.map(p => String(p.id)));
                const remainingProducts = products.filter(p => !deleteProdIdsSet.has(String(p.id)));
                setProducts(remainingProducts);

                for (const p of productsToDelete) {
                  const pIdStr = String(p.id);
                  syncManager.addDeletedTombstone('products', pIdStr);
                  await databaseManager.delete('products', pIdStr).catch(() => {});
                  if (isKeysConfigured && supabase) {
                    try { await supabase.from('products').delete().eq('id', pIdStr); } catch (_) {}
                  }
                }
                try { localStorage.setItem('products', JSON.stringify(remainingProducts)); } catch (_) {}
                try { publish(EVENTS.PRODUCTS_CHANGED, { type: 'bulk_delete_by_category', categoryName: selectedCategory, products: remainingProducts }); } catch (_) { }

                // 2. حذف الفئات والفرعيات صراحة من IndexedDB وإعداد الشواهد
                const deleteCatIdsSet = new Set([catIdStr, ...subCatsToDelete.map(s => String(s.id || s.name))]);
                const deleteCatNamesSet = new Set([selectedCategory, ...subCatsToDelete.map(s => s.name)]);
                
                const updatedCategories = categories.filter(c => c && !deleteCatIdsSet.has(String(c.id)) && !deleteCatNamesSet.has(c.name));
                setCategories(updatedCategories);
                
                syncManager.addDeletedTombstone('categories', catIdStr);
                await databaseManager.delete('categories', catIdStr).catch(() => {});
                if (isKeysConfigured && supabase) {
                  try { await supabase.from('categories').delete().eq('id', catIdStr); } catch (_) {}
                }
                for (const sub of subCatsToDelete) {
                  const subIdStr = String(sub.id || sub.name);
                  syncManager.addDeletedTombstone('categories', subIdStr);
                  await databaseManager.delete('categories', subIdStr).catch(() => {});
                  if (isKeysConfigured && supabase) {
                    try { await supabase.from('categories').delete().eq('id', subIdStr); } catch (_) {}
                  }
                }
                try { localStorage.setItem('productCategories', JSON.stringify(updatedCategories)); } catch (_) {}
                storageOptimizer.clearCache();

                // 3. المزامنة الفورية للسحابة لإرسال أوامر DELETE النهائية
                syncManager.syncStore('products').catch(err => console.warn('مزامنة حذف المنتجات خلفياً:', err));
                syncManager.syncStore('categories').catch(err => console.warn('مزامنة حذف الفئة خلفياً:', err));

                try { publish(EVENTS.CATEGORIES_CHANGED, { type: 'delete', categoryName: selectedCategory, categories: updatedCategories }); } catch (_) { }

                notifyCategoryDeleted(selectedCategory);
                if (isMainCat) {
                  setSelectedMainCategory('الكل');
                  setSelectedSubCategory('الكل');
                } else {
                  setSelectedSubCategory('الكل');
                }
              }}
              disabled={selectedCategory === 'الكل' || !selectedCategory}
              className={`bg-gradient-to-r from-red-600 to-pink-600 text-white px-4 md:px-6 py-3 md:py-4 rounded-2xl md:rounded-3xl hover:from-red-700 hover:to-pink-700 transition-all duration-300 flex items-center text-sm md:text-base font-semibold shadow-lg min-h-[50px] cursor-pointer ${selectedCategory === 'الكل' || !selectedCategory ? 'opacity-50 cursor-not-allowed' : ''}`}
              style={{
                pointerEvents: selectedCategory === 'الكل' || !selectedCategory ? 'none' : 'auto',
                zIndex: 10,
                position: 'relative'
              }}
            >
              <Trash2 className="h-5 w-5 md:h-6 md:w-6 mr-2" />
              حذف الفئة
            </button>
          </div>
        </div>

        {/* معالج إعادة الترتيب لسحب المنتجات بالضغط المطول في جدول المنتجات */}
        {(() => {
          return null;
        })()}


        
        {/* Products Table */}
        <div className="glass-card overflow-hidden relative z-0 mt-6" style={{ transform: 'none', transition: 'none' }}>
          <div className="overflow-x-auto">
            <table className="w-full select-none" ref={containerRef} data-reorder-container="true">
              <thead className="bg-white bg-opacity-10">
                <tr>
                  <th className="px-4 md:px-6 py-3 md:py-4 text-right text-xs md:text-sm font-semibold text-slate-600 uppercase tracking-wider">المنتج</th>
                  <th className="px-4 md:px-6 py-3 md:py-4 text-right text-xs md:text-sm font-semibold text-slate-600 uppercase tracking-wider">السعر</th>
                  <th className="px-4 md:px-6 py-3 md:py-4 text-right text-xs md:text-sm font-semibold text-slate-600 uppercase tracking-wider">المخزون</th>
                  <th className="px-4 md:px-6 py-3 md:py-4 text-right text-xs md:text-sm font-semibold text-slate-600 uppercase tracking-wider">التصنيف</th>
                  <th className="px-4 md:px-6 py-3 md:py-4 text-right text-xs md:text-sm font-semibold text-slate-600 uppercase tracking-wider">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white divide-opacity-10">
                {selectedCategory === '' && (
                  <tr>
                    <td colSpan="5" className="px-6 py-8 text-center text-blue-300 text-sm">
                      اختر فئة من الفلترة لعرض المنتجات
                    </td>
                  </tr>
                )}
                {displayedProducts.map((product, index) => {
                  const isUnresolved = isUnresolvedProduct(product);
                  const isItemDragging = dragState.isDragging && dragState.draggedIndex === index;
                  const isItemTarget = dragState.isDragging && dragState.targetIndex === index;

                  let trClass = "transition-colors cursor-pointer ";
                  if (isUnresolved) {
                    trClass += "bg-emerald-500/10 border-r-4 border-r-emerald-500 hover:bg-emerald-500/20";
                  } else {
                    trClass += "hover:bg-white hover:bg-opacity-5";
                  }

                  if (isItemDragging) {
                    trClass += dragState.isOverValid ? " bg-blue-500/20 border-blue-500 ring-2 ring-blue-500" : " bg-red-500/20 border-red-500 ring-2 ring-red-500 opacity-60";
                  } else if (isItemTarget && dragState.isOverValid) {
                    trClass += " bg-emerald-500/20 border-emerald-500 ring-2 ring-emerald-500";
                  }

                  return (
                    <tr
                      key={product.id}
                      data-reorder-index={index}
                      onPointerDown={(e) => handlePointerDown(e, index, product)}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={cancelDrag}
                      onClick={(e) => {
                        if (shouldSuppressClick() || dragState.isDragging) {
                          e.preventDefault();
                          e.stopPropagation();
                          return;
                        }
                      }}
                      className={trClass}
                    >
                      <td className="px-4 md:px-6 py-3 md:py-4 whitespace-nowrap">
                            <div className="text-sm md:text-base font-semibold text-slate-800 text-right" style={{ direction: 'rtl', unicodeBidi: 'plaintext' }}>
                              <div className="flex items-center flex-wrap gap-1.5">
                                <span className="ml-2 shrink-0">{emojiManager.getProductEmoji(product)}</span>
                                {renderProductTitleAndSize(product.name)}
                                {(product.supplierCode || product.barcode) && (
                                  <span className="mr-2 text-[11px] font-mono text-blue-400 font-bold bg-blue-500/10 px-2 py-0.5 rounded border border-blue-500/20 shrink-0">
                                    🏷 {product.supplierCode || product.barcode}
                                  </span>
                                )}
                                {isUnresolved && (
                                  <span className="mr-2 inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 shrink-0">
                                    🟢 مراجعة فنية
                                  </span>
                                )}
                              </div>
                            </div>
                      </td>
                      <td className="px-4 md:px-6 py-3 md:py-4 whitespace-nowrap text-sm md:text-base text-slate-800 font-semibold">{Number(product.price || 0).toLocaleString('en-US')} ج.م</td>
                      <td className="px-4 md:px-6 py-3 md:py-4 whitespace-nowrap">
                        <span className={`inline-flex px-2 md:px-3 py-1 md:py-2 text-xs md:text-sm font-semibold rounded-full ${
                          !inventoryEnabled ? 'bg-slate-100 text-slate-600 border border-slate-300'
                          : product.stock <= product.minStock
                          ? 'bg-red-100 text-red-700 border border-red-300'
                          : 'bg-green-100 text-green-700 border border-green-300'
                          }`}>
                          {!inventoryEnabled ? '0' : product.stock}
                        </span>
                      </td>
                      <td className="px-4 md:px-6 py-3 md:py-4 whitespace-nowrap text-sm md:text-base text-blue-700 font-semibold">{getProductCategoryDisplay(product)}</td>
                      <td className="px-4 md:px-6 py-3 md:py-4 whitespace-nowrap text-sm font-medium">
                        <div className="flex space-x-2 md:space-x-3">
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              soundManager.play('update');
                              handleEditProduct(product);
                            }}
                            className="p-3 bg-blue-500 bg-opacity-20 rounded-xl hover:bg-opacity-30 text-blue-300 hover:text-blue-200 min-w-[46px] min-h-[46px] flex items-center justify-center cursor-pointer"
                            style={{
                              pointerEvents: 'auto',
                              zIndex: 10,
                              position: 'relative'
                            }}
                          >
                            <Edit className="h-5 w-5 md:h-6 md:w-6" />
                          </button>
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              soundManager.play('delete');
                              handleDeleteProduct(product.id);
                            }}
                            className="p-3 bg-red-500 bg-opacity-20 rounded-xl hover:bg-opacity-30 text-red-300 hover:text-red-200 min-w-[46px] min-h-[46px] flex items-center justify-center cursor-pointer"
                            style={{
                              pointerEvents: 'auto',
                              zIndex: 10,
                              position: 'relative'
                            }}
                          >
                            <Trash2 className="h-5 w-5 md:h-6 md:w-6" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredProducts.length > visibleCount && (
            <div className="flex justify-center p-4 border-t border-white border-opacity-10">
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  // حفظ موضع الـ scroll الحالي من حاوية المحتوى الرئيسية (وليس القائمة الجانبية)
                  const scrollY = window.scrollY;
                  const scrollContainer = e.currentTarget.closest('[data-scroll-container]') ||
                    e.currentTarget.closest('.overflow-y-auto') ||
                    document.querySelector('[style*="overflow"]');
                  const containerScrollTop = scrollContainer ? scrollContainer.scrollTop : 0;
                  setVisibleCount(prev => prev + 100);
                  // إعادة موضع الـ scroll بعد إعادة الرسم مباشرةً
                  requestAnimationFrame(() => {
                    window.scrollTo({ top: scrollY, behavior: 'instant' });
                    if (scrollContainer) scrollContainer.scrollTop = containerScrollTop;
                  });
                }}
                className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-3 rounded-lg font-bold cursor-pointer"
              >
                عرض المزيد (+100 منتج) — المعروض حالياً {visibleCount} من أصل {filteredProducts.length}
              </button>
            </div>
          )}
        </div>

        {/* Floating Drag Preview Overlay */}
        {dragState.isDragging && dragState.draggedIndex !== null && displayedProducts[dragState.draggedIndex] && (
          <div
            className={`fixed top-0 left-0 pointer-events-none z-[99999] shadow-2xl rounded-xl p-3 bg-slate-900/95 text-white border-2 ${dragState.isOverValid ? 'border-blue-500 ring-4 ring-blue-500/30' : 'border-red-500 ring-4 ring-red-500/30'} flex flex-col justify-between select-none`}
            style={{
              transform: `translate3d(${dragState.pointerPos.x - (dragState.grabOffset?.x || 0)}px, ${dragState.pointerPos.y - (dragState.grabOffset?.y || 0)}px, 0px)`,
              width: `${dragState.cardDimensions?.width || 260}px`,
              height: `${dragState.cardDimensions?.height || 60}px`,
              willChange: 'transform',
              pointerEvents: 'none'
            }}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-blue-400">🖐️ إعادة ترتيب المنتج</span>
              <span className={`text-[10px] ${dragState.isOverValid ? 'bg-blue-900 text-blue-200' : 'bg-red-900 text-red-200'} px-2 py-0.5 rounded font-mono font-bold`}>
                {dragState.isOverValid ? 'سحب صالح' : 'غير صالح'}
              </span>
            </div>
            <div className="font-bold text-slate-100 text-sm truncate text-right mt-1">
              {displayedProducts[dragState.draggedIndex].name}
            </div>
          </div>
        )}

      </div>

      {/* Add/Edit Product Modal - خارج الكارد الرئيسي تماماً */}
      {showAddModal && (
        <div
          className="fixed inset-0 bg-black bg-opacity-90 flex items-center justify-center z-[9999] backdrop-blur-sm"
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
            className="glass-card p-6 md:p-8 w-full max-w-md mx-4 animate-fadeInUp"
            style={{
              position: 'relative',
              zIndex: 10000,
              backgroundColor: 'rgba(17, 24, 39, 0.95)',
              backdropFilter: 'blur(20px)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '16px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)',
              maxHeight: '90vh',
              overflowY: 'auto'
            }}
          >
            <h2 className="text-xl md:text-2xl font-bold text-slate-800 mb-4 md:mb-6 bg-gradient-to-r from-white via-blue-200 to-indigo-300 bg-clip-text text-transparent">
              {editingProduct ? 'تعديل المنتج' : 'إضافة منتج جديد'}
            </h2>

             <div className="space-y-4 md:space-y-5">
              <div>
                <label className="block text-sm md:text-base font-semibold text-purple-200 mb-2">اسم المنتج</label>
                <input
                  ref={productNameInputRef}
                  type="text"
                  value={newProduct.name}
                  onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                  className="input-modern w-full px-3 md:px-4 py-3 md:py-4 text-base md:text-lg text-right font-medium"
                  placeholder="أدخل اسم المنتج"
                />
              </div>

              {/* حقل كود المورد الموحد */}
              <div>
                <label className="block text-sm font-semibold text-purple-200 mb-2">
                  كود المورد (الكود الأصلي)
                  <span className="text-slate-400 font-normal text-xs mr-1">— الكود المعتمد في السيستم</span>
                </label>
                <input
                  type="text"
                  value={newProduct.supplierCode || newProduct.barcode || ''}
                  onChange={(e) => setNewProduct({ ...newProduct, supplierCode: e.target.value, barcode: e.target.value })}
                  className="input-modern w-full px-3 md:px-4 py-2.5 text-sm text-right font-mono"
                  placeholder="مثال: 333060007"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm md:text-base font-semibold text-purple-200 mb-2">السعر (قطاعي)</label>
                  <input
                    type="number"
                    value={newProduct.price}
                    onChange={(e) => setNewProduct({ ...newProduct, price: e.target.value })}
                    className="input-modern w-full px-3 md:px-4 py-3 md:py-4 text-base md:text-lg text-right font-medium"
                    placeholder="0.00"
                  />
                </div>
                <div>
                  <label className="block text-sm md:text-base font-semibold text-purple-200 mb-2">سعر الجملة</label>
                  <input
                    type="number"
                    value={newProduct.wholesalePrice || ''}
                    onChange={(e) => setNewProduct({ ...newProduct, wholesalePrice: e.target.value })}
                    className="input-modern w-full px-3 md:px-4 py-3 md:py-4 text-base md:text-lg text-right font-medium"
                    placeholder="0.00 (اختياري)"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm md:text-base font-semibold text-purple-200 mb-2">المجموعة الرئيسية</label>
                <select
                  value={newProduct.mainCategoryId || ''}
                  onChange={(e) => {
                    const mId = e.target.value;
                    const mainCat = categories.find(c => String(c.id) === String(mId) || c.name === mId);
                    setNewProduct({
                      ...newProduct,
                      mainCategoryId: mId,
                      subCategoryId: '',
                      category: mainCat ? mainCat.name : ''
                    });
                  }}
                  className="input-modern w-full px-3 md:px-4 py-3 md:py-4 text-base md:text-lg text-right font-medium appearance-none border-slate-700 font-bold"
                  style={{ backgroundColor: '#1e293b', color: '#f1f5f9' }}
                >
                  <option value="" style={{ backgroundColor: '#1e293b', color: '#f1f5f9' }}>-- اختر مجموعة رئيسية --</option>
                  {categories.filter(c => !c.parentId).map((mainCat, idx) => (
                    <option key={`${mainCat.id || mainCat.name}-${idx}`} value={mainCat.id || mainCat.name} style={{ backgroundColor: '#1e293b', color: '#f1f5f9' }}>
                      {mainCat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm md:text-base font-semibold text-purple-200 mb-2">المجموعة الفرعية (اختياري)</label>
                <select
                  value={newProduct.subCategoryId || ''}
                  onChange={(e) => {
                    const sId = e.target.value;
                    const subCat = categories.find(c => String(c.id) === String(sId) || c.name === sId);
                    setNewProduct({
                      ...newProduct,
                      subCategoryId: sId,
                      category: subCat ? subCat.name : (categories.find(c => String(c.id) === String(newProduct.mainCategoryId))?.name || '')
                    });
                  }}
                  disabled={!newProduct.mainCategoryId}
                  className="input-modern w-full px-3 md:px-4 py-3 md:py-4 text-base md:text-lg text-right font-medium appearance-none border-slate-700 font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                  style={{ backgroundColor: '#1e293b', color: '#f1f5f9' }}
                >
                  <option value="" style={{ backgroundColor: '#1e293b', color: '#f1f5f9' }}>-- بدون (مجموعة رئيسية فقط) --</option>
                  {(() => {
                    const selectedMainObj = categories.find(c => c && (String(c.id) === String(newProduct.mainCategoryId) || c.name === newProduct.mainCategoryId));
                    return categories
                      .filter(c => c && c.parentId && (
                        String(c.parentId) === String(newProduct.mainCategoryId) ||
                        (selectedMainObj && (String(c.parentId) === String(selectedMainObj.id) || c.parentId === selectedMainObj.name))
                      ))
                      .map((subCat, idx) => (
                        <option key={`${subCat.id || subCat.name}-${idx}`} value={subCat.id || subCat.name} style={{ backgroundColor: '#1e293b', color: '#f1f5f9' }}>
                          {subCat.name}
                        </option>
                      ));
                  })()}
                </select>
              </div>

              {inventoryEnabled && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm md:text-base font-semibold text-purple-200 mb-2">المخزون</label>
                    <input
                      type="number"
                      value={newProduct.stock}
                      onChange={(e) => setNewProduct({ ...newProduct, stock: e.target.value })}
                      className="input-modern w-full px-3 md:px-4 py-3 md:py-4 text-base md:text-lg text-right font-medium"
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label className="block text-sm md:text-base font-semibold text-purple-200 mb-2">الحد الأدنى</label>
                    <input
                      type="number"
                      value={newProduct.minStock}
                      onChange={(e) => setNewProduct({ ...newProduct, minStock: e.target.value })}
                      className="input-modern w-full px-3 md:px-4 py-3 md:py-4 text-base md:text-lg text-right font-medium"
                      placeholder="0"
                    />
                  </div>
                </div>
              )}

              {/* لون مخصص للكارت في نقطة البيع */}
              <div>
                <label className="block text-sm md:text-base font-semibold text-purple-200 mb-2">
                  لون مخصص للكارت في نقطة البيع
                  <span className="text-slate-400 font-normal text-xs mr-2">— اختياري</span>
                </label>
                <div className="flex flex-wrap gap-2 mb-2">
                  {[
                    { color: '', label: 'بدون', bg: 'bg-slate-600 border-slate-500' },
                    { color: '#1E293B', label: 'أسود', bg: 'bg-slate-800 border-slate-600' },
                    { color: '#854D0E', label: 'بني', bg: 'bg-amber-800 border-amber-600' },
                    { color: '#1E40AF', label: 'كحلي', bg: 'bg-blue-800 border-blue-600' },
                    { color: '#15803D', label: 'أخضر', bg: 'bg-green-700 border-green-500' },
                    { color: '#DC2626', label: 'أحمر', bg: 'bg-red-600 border-red-400' },
                    { color: '#6D28D9', label: 'بنفسجي', bg: 'bg-purple-700 border-purple-500' },
                    { color: '#F97316', label: 'برتقالي', bg: 'bg-orange-500 border-orange-400' },
                  ].map(({ color, label, bg }) => (
                    <button
                      key={color || 'none'}
                      type="button"
                      onClick={() => setNewProduct({ ...newProduct, customColor: color })}
                      className={`flex flex-col items-center gap-1 px-2 py-1.5 rounded-lg border-2 transition-all cursor-pointer ${
                        newProduct.customColor === color
                          ? 'border-blue-400 ring-2 ring-blue-400 scale-105'
                          : 'border-transparent hover:border-slate-500'
                      }`}
                      title={label}
                    >
                      <span className={`w-7 h-7 rounded-md ${bg} border block`} style={color ? { backgroundColor: color } : {}} />
                      <span className="text-[9px] text-slate-400 font-medium">{label}</span>
                    </button>
                  ))}
                  {/* اختيار لون مخصص */}
                  <label className="flex flex-col items-center gap-1 px-2 py-1.5 rounded-lg border-2 border-transparent hover:border-slate-500 cursor-pointer transition-all">
                    <input
                      type="color"
                      value={newProduct.customColor || '#111827'}
                      onChange={(e) => setNewProduct({ ...newProduct, customColor: e.target.value })}
                      className="w-7 h-7 rounded-md cursor-pointer border-0 bg-transparent p-0"
                      title="لون مخصص"
                    />
                    <span className="text-[9px] text-slate-400 font-medium">مخصص</span>
                  </label>
                </div>
                {newProduct.customColor && (
                  <div
                    className="flex items-center justify-between p-2 rounded-lg text-white text-xs font-bold"
                    style={{ backgroundColor: newProduct.customColor }}
                  >
                    <span>معاينة الكارت</span>
                    <span className="font-black text-sm">{Number(newProduct.price || 0).toLocaleString('ar-EG')} ج.م</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end space-x-3 md:space-x-4 mt-6 md:mt-8">
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  soundManager.play('closeWindow');
                  setShowAddModal(false);
                  setEditingProduct(null);
                  setNewProduct({
                    name: '',
                    price: '',
                    category: '',
                    mainCategoryId: '',
                    subCategoryId: '',
                    stock: '',
                    minStock: '',
                    barcode: '',
                    supplierCode: '',
                    wholesalePrice: '',
                    customColor: ''
                  });
                }}
                className="px-4 md:px-6 py-2 md:py-3 text-blue-300 hover:text-blue-200 font-semibold transition-colors duration-300 min-h-[40px] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  soundManager.play('save');
                  editingProduct ? handleUpdateProduct() : handleAddProduct();
                }}
                className="btn-primary px-4 md:px-6 py-2 md:py-3 text-sm md:text-base font-semibold min-h-[40px] cursor-pointer"
              >
                {editingProduct ? 'تحديث المنتج' : 'إضافة المنتج'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Category Modal - خارج الكارد الرئيسي تماماً */}
      {showAddCategoryModal && (
        <div
          className="fixed inset-0 bg-black bg-opacity-90 flex items-center justify-center z-[9999] backdrop-blur-sm"
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 9999 }}
        >
          <div
            className="glass-card p-6 w-full max-w-md mx-4 animate-fadeInUp"
            style={{
              position: 'relative',
              zIndex: 10000,
              backgroundColor: 'rgba(17, 24, 39, 0.97)',
              backdropFilter: 'blur(20px)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '20px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)',
              maxHeight: '90vh',
              overflowY: 'auto'
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-6" style={{ direction: 'rtl' }}>
              <h3 className="text-xl font-bold" style={{ background: 'linear-gradient(to left, #a78bfa, #60a5fa)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                إضافة فئة جديدة
              </h3>
              <button
                onClick={() => {
                  soundManager.play('closeWindow');
                  setShowAddCategoryModal(false);
                  setNewCategory({ name: '', description: '', parentId: '' });
                  setNewCategoryType('sub');
                }}
                className="p-2 rounded-lg hover:bg-slate-700 text-slate-400 hover:text-white transition-all"
              >
                ✕
              </button>
            </div>

            <div className="space-y-5" style={{ direction: 'rtl' }}>

              {/* Step 1 — نوع الفئة */}
              <div>
                <label className="block text-sm font-semibold text-purple-300 mb-3">نوع الفئة</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => { setNewCategoryType('sub'); setNewCategory({ ...newCategory, parentId: '' }); }}
                    className={`py-3 px-4 rounded-xl font-bold text-sm transition-all duration-200 border-2 ${
                      newCategoryType === 'sub'
                        ? 'border-indigo-500 bg-indigo-500/20 text-indigo-300'
                        : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    🏷️ مجموعة فرعية
                  </button>
                  <button
                    onClick={() => { setNewCategoryType('main'); setNewCategory({ ...newCategory, parentId: '' }); }}
                    className={`py-3 px-4 rounded-xl font-bold text-sm transition-all duration-200 border-2 ${
                      newCategoryType === 'main'
                        ? 'border-blue-500 bg-blue-500/20 text-blue-300'
                        : 'border-slate-700 bg-slate-800/60 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    📂 مجموعة رئيسية
                  </button>
                </div>
              </div>

              {/* Step 2 — اختر المجموعة الرئيسية (للفرعية فقط) */}
              {newCategoryType === 'sub' && (
                <div>
                  <label className="block text-sm font-semibold text-purple-300 mb-2">
                    المجموعة الرئيسية <span className="text-red-400">*</span>
                  </label>
                  <select
                    value={newCategory.parentId || ''}
                    onChange={(e) => setNewCategory({ ...newCategory, parentId: e.target.value })}
                    className="input-modern w-full appearance-none font-bold"
                    style={{ backgroundColor: '#1e293b', color: '#f1f5f9', border: '1px solid #334155' }}
                  >
                    <option value="" style={{ backgroundColor: '#1e293b', color: '#94a3b8' }}>-- اختر مجموعة رئيسية --</option>
                    {categories.filter(c => !c.parentId).map(mainCat => (
                      <option key={mainCat.id || mainCat.name} value={mainCat.id || mainCat.name} style={{ backgroundColor: '#1e293b', color: '#f1f5f9' }}>
                        {mainCat.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Step 3 — اسم الفئة */}
              <div>
                <label className="block text-sm font-semibold text-purple-300 mb-2">
                  {newCategoryType === 'sub' ? 'اسم الفئة الفرعية' : 'اسم المجموعة الرئيسية'} <span className="text-red-400">*</span>
                </label>
                <input
                  ref={categoryNameInputRef}
                  type="text"
                  value={newCategory.name}
                  onChange={(e) => setNewCategory({ ...newCategory, name: e.target.value })}
                  className="input-modern w-full font-bold text-lg select-text"
                  placeholder={newCategoryType === 'sub' ? 'مثال: قطع ١/٢ بوصة' : 'مثال: قطع اكوا استار'}
                  style={{ pointerEvents: 'auto', userSelect: 'text' }}
                />
              </div>

              {/* معاينة */}
              {newCategory.name && (
                <div className="rounded-xl p-4" style={{ backgroundColor: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.2)' }}>
                  <p className="text-xs text-slate-500 mb-2 font-semibold">معاينة:</p>
                  <div className="flex items-center gap-2 flex-wrap" style={{ direction: 'rtl' }}>
                    {newCategoryType === 'sub' && newCategory.parentId && (
                      <>
                        <span className="text-blue-400 font-bold text-sm">
                          📂 {categories.find(c => String(c.id) === String(newCategory.parentId) || c.name === newCategory.parentId)?.name || '...'}
                        </span>
                        <span className="text-slate-600">›</span>
                      </>
                    )}
                    <span className="text-indigo-300 font-bold text-sm">
                      {newCategoryType === 'sub' ? '🏷️' : '📂'} {newCategory.name}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Buttons */}
            <div className="flex justify-end gap-3 mt-6" style={{ direction: 'rtl' }}>
              <button
                onClick={() => {
                  soundManager.play('closeWindow');
                  setShowAddCategoryModal(false);
                  setNewCategory({ name: '', description: '', parentId: '' });
                  setNewCategoryType('sub');
                }}
                className="px-5 py-2.5 text-slate-400 hover:text-white text-sm font-semibold transition-colors"
              >
                إلغاء
              </button>
              <button
                onClick={() => { soundManager.play('save'); handleAddCategory(); }}
                className="px-6 py-2.5 rounded-xl text-sm font-bold transition-all duration-200 text-white"
                style={{ background: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)', boxShadow: '0 4px 15px rgba(99,102,241,0.4)' }}
              >
                ✓ إضافة الفئة
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Price Update Modal - خارج الكارد الرئيسي تماماً */}
      {showBulkPriceModal && (
        <div
          className="fixed inset-0 bg-black bg-opacity-95 flex items-center justify-center z-[9999] backdrop-blur-sm"
          style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 9999 }}
        >
          <div
            className="glass-card p-6 w-full max-w-5xl mx-4 animate-fadeInUp"
            style={{
              position: 'relative',
              zIndex: 10000,
              backgroundColor: 'rgba(15, 23, 42, 0.98)',
              backdropFilter: 'blur(20px)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '24px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.9)',
              maxHeight: '92vh',
              overflowY: 'auto'
            }}
          >
            {/* Header */}
            <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-800" style={{ direction: 'rtl' }}>
              <h3 className="text-xl font-bold flex items-center gap-2" style={{ background: 'linear-gradient(to left, #fbbf24, #f59e0b)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
                ⚡ تحديث الأسعار الجماعي الذكي (Excel / PDF)
              </h3>
              <button
                onClick={() => {
                  soundManager.play('closeWindow');
                  setShowBulkPriceModal(false);
                  setBulkInputText('');
                  setBulkPreview([]);
                  setBulkImportMessage('');
                }}
                className="p-2 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition-all cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-6" style={{ direction: 'rtl' }}>
              {/* تعليمات الاستخدام */}
              <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 text-xs md:text-sm text-amber-200">
                <p className="font-bold mb-1">💡 طريقة الاستخدام الذكية:</p>
                <ul className="list-disc list-inside space-y-1">
                  <li><strong>الطريقة الأسهل:</strong> ارفع ملف الـ PDF الخاص بأسعار المورد مباشرة، وسيقوم النظام بقراءته واستخراج البيانات تلقائياً.</li>
                  <li><strong>نسخ ولصق:</strong> يمكنك أيضاً نسخ أعمدة الأكواد والأسعار من ملف Excel ولصقها في المربع أدناه.</li>
                </ul>
              </div>

              {/* مدخل النص والمربع والخيارات */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-2">
                  <div className="flex justify-between items-center">
                    <label className="block text-sm font-semibold text-slate-300">الصق جدول البيانات هنا (أو سيتم ملؤه تلقائياً عند رفع PDF):</label>
                    {isParsingPdf && (
                      <span className="text-xs text-amber-400 font-bold animate-pulse">⏳ جاري المعالجة...</span>
                    )}
                  </div>
                  <textarea
                    value={bulkInputText}
                    onChange={(e) => setBulkInputText(e.target.value)}
                    disabled={isParsingPdf}
                    className="w-full h-48 p-4 rounded-xl border border-slate-700 bg-slate-900 text-slate-100 font-mono text-sm focus:border-amber-500 focus:outline-none placeholder-slate-600 resize-none disabled:opacity-50"
                    placeholder={`مثال:\n331010001\t177.25\n331010002\t269.75`}
                  />
                </div>

                <div className="space-y-4 bg-slate-900/50 p-4 rounded-2xl border border-slate-800">
                  <h4 className="text-sm font-bold text-slate-200 mb-2 border-b border-slate-800 pb-2">⚙️ خيارات ومصدر الملف</h4>

                  {/* رفع ملف PDF */}
                  <div className="space-y-2">
                    <label className="block text-xs font-bold text-slate-400">ملف الأسعار للمورد (PDF):</label>
                    <label className="flex items-center justify-center gap-2 py-3 px-4 bg-blue-600/80 hover:bg-blue-600 text-white rounded-xl font-bold text-sm shadow-md transition-all duration-200 cursor-pointer w-full text-center border border-blue-500/30">
                      📂 رفع ملف PDF مباشرة
                      <input
                        type="file"
                        accept=".pdf"
                        onChange={handlePdfUpload}
                        disabled={isParsingPdf}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <hr className="border-slate-800" />
                  
                  {/* تحديد الأعمدة المراد تحديثها */}
                  <div className="space-y-3">
                    <label className="block text-xs font-bold text-slate-400">الحقول المراد تحديثها:</label>
                    <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bulkUpdateFields.price}
                        onChange={(e) => setBulkUpdateFields({ ...bulkUpdateFields, price: e.target.checked })}
                        className="rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0"
                      />
                      تحديث سعر البيع الحالي
                    </label>
                    <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bulkUpdateFields.costPrice}
                        onChange={(e) => setBulkUpdateFields({ ...bulkUpdateFields, costPrice: e.target.checked })}
                        className="rounded border-slate-700 bg-slate-900 text-amber-500 focus:ring-0"
                      />
                      تحديث سعر التكلفة/الشراء
                    </label>
                  </div>

                  <button
                    onClick={() => { soundManager.play('click'); handleParseBulkPrices(); }}
                    disabled={isParsingPdf}
                    className="w-full py-3 bg-slate-800 hover:bg-slate-700 text-amber-400 border border-amber-500/30 rounded-xl text-sm font-bold transition-all duration-200 cursor-pointer flex items-center justify-center gap-2"
                  >
                    معاينة وتحليل الأسعار 🔍
                  </button>
                </div>
              </div>

              {/* رسالة التحليل */}
              {bulkImportMessage && (
                <div className={`p-4 rounded-xl text-sm font-bold ${bulkPreview.filter(m => m.status === 'match').length > 0 ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-300' : 'bg-amber-500/10 border border-amber-500/20 text-amber-300'}`}>
                  {bulkImportMessage}
                </div>
              )}

              {/* جدول المعاينة */}
              {bulkPreview.length > 0 && (
                <div className="space-y-2">
                  <label className="block text-sm font-semibold text-slate-300">📊 معاينة ومقارنة الأسعار ونسبة الزيادة:</label>
                  <div className="border border-slate-800 rounded-2xl overflow-hidden max-h-72 overflow-y-auto">
                    <table className="w-full text-right text-xs md:text-sm text-slate-300">
                      <thead className="bg-slate-900 sticky top-0 z-10 text-slate-400 font-semibold border-b border-slate-800">
                        <tr>
                          <th className="p-3">كود الصنف</th>
                          <th className="p-3">اسم المنتج بالسيستم</th>
                          {bulkUpdateFields.price && <th className="p-3 text-center">سعر البيع (القديم 👈 الجديد)</th>}
                          <th className="p-3 text-center">نسبة التغيير</th>
                          <th className="p-3 text-center">الحالة</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {bulkPreview.map((item, idx) => {
                          const oldP = item.oldPrice || 0;
                          const newP = item.newPrice || 0;
                          const changePct = oldP > 0 ? (((newP - oldP) / oldP) * 100) : 0;
                          
                          return (
                            <tr key={idx} className="hover:bg-slate-900/50 transition-colors">
                              <td className="p-3 font-mono font-bold text-slate-400">{item.code}</td>
                              <td className="p-3 font-bold text-slate-200">
                                {item.product ? (
                                  <div className="flex flex-col">
                                    <span>{item.product.name}</span>
                                    <span className="text-[10px] text-slate-500 font-mono">الفئة: {getProductCategoryDisplay(item.product)}</span>
                                  </div>
                                ) : (
                                  <span className="text-slate-500 italic">غير مسجل بالنظام</span>
                                )}
                              </td>
                              {bulkUpdateFields.price && (
                                <td className="p-3 text-center font-bold">
                                  {item.product ? (
                                    <>
                                      <span className="text-slate-500 line-through text-xs ml-1.5">{Number(item.oldPrice || 0).toFixed(2)}</span>
                                      <span className="text-emerald-400">{Number(item.newPrice || 0).toFixed(2)} جنيه</span>
                                    </>
                                  ) : (
                                    <span className="text-slate-600">—</span>
                                  )}
                                </td>
                              )}
                              <td className="p-3 text-center font-extrabold font-mono">
                                {item.product && item.status !== 'excluded_category' ? (
                                  changePct > 0 ? (
                                    <span className="text-rose-400">+{changePct.toFixed(2)}% 📈</span>
                                  ) : changePct < 0 ? (
                                    <span className="text-emerald-400">{changePct.toFixed(2)}% 📉</span>
                                  ) : (
                                    <span className="text-slate-500">0.00%</span>
                                  )
                                ) : (
                                  <span className="text-slate-600">—</span>
                                )}
                              </td>
                              <td className="p-3 text-center">
                                <span className={`inline-block px-2.5 py-1 rounded-full text-[11px] font-bold ${
                                  item.status === 'match' ? 'bg-emerald-500/10 text-emerald-400' :
                                  item.status === 'no_change' ? 'bg-slate-500/10 text-slate-400' :
                                  item.status === 'excluded_category' ? 'bg-amber-500/10 text-amber-400' :
                                  'bg-rose-500/10 text-rose-400'
                                }`}>
                                  {item.status === 'match' ? '✅ سيتم التحديث' :
                                   item.status === 'no_change' ? '⏭️ لا تغيير' :
                                   item.status === 'excluded_category' ? '⚠️ مستبعد (فئة أخرى)' :
                                   '❌ غير مسجل'}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            {/* Buttons */}
            <div className="flex justify-end gap-3 mt-8 pt-4 border-t border-slate-800" style={{ direction: 'rtl' }}>
              <button
                onClick={() => {
                  soundManager.play('closeWindow');
                  setShowBulkPriceModal(false);
                  setBulkInputText('');
                  setBulkPreview([]);
                  setBulkImportMessage('');
                }}
                className="px-5 py-2.5 text-slate-400 hover:text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                onClick={() => { soundManager.play('save'); handleApplyBulkPrices(); }}
                disabled={bulkPreview.filter(m => m.status === 'match').length === 0 || isParsingPdf}
                className="px-6 py-2.5 rounded-xl text-sm font-bold transition-all duration-200 text-white disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                style={{ background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)', boxShadow: '0 4px 15px rgba(245,158,11,0.4)' }}
              >
                ✓ اعتماد تطبيق الزيادات
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Image Modal - خارج الكارد الرئيسي تماماً */}
      {showImageModal && selectedImage && (
        <div
          className="fixed inset-0 bg-black bg-opacity-90 flex items-center justify-center z-[9999] backdrop-blur-sm"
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
            className="glass-card p-6 w-full max-w-2xl mx-4 animate-fadeInUp"
            style={{
              position: 'relative',
              zIndex: 10000,
              backgroundColor: 'rgba(17, 24, 39, 0.95)',
              backdropFilter: 'blur(20px)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '16px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)',
              maxHeight: '90vh',
              overflowY: 'auto'
            }}
          >
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-xl font-bold text-white">صورة المنتج</h2>
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  soundManager.play('closeWindow');
                  closeImageModal();
                }}
                className="p-2 bg-slate-700 rounded-full hover:bg-slate-600 transition-colors duration-300 min-w-[40px] min-h-[40px] cursor-pointer"
              >
                <X className="h-5 w-5 text-white" />
              </button>
            </div>

            <div className="text-center">
              {productImages[selectedImage] ? (
                <img
                  src={productImages[selectedImage]}
                  alt="صورة المنتج"
                  className="max-w-full max-h-96 mx-auto rounded-lg shadow-lg"
                />
              ) : (
                <img
                  src={ImageManager.getDefaultImage(products.find(p => p.id === selectedImage)?.category || 'إكسسوارات')}
                  alt="صورة المنتج الافتراضية"
                  className="max-w-full max-h-96 mx-auto rounded-lg shadow-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Manage Categories Modal - Drill-Down 3-Level */}
      {showManageCategoriesModal && (
        <CategoryDrillDownModal
          categories={categories}
          products={products}
          editingCategory={editingCategory}
          editCategoryForm={editCategoryForm}
          setEditingCategory={setEditingCategory}
          setEditCategoryForm={setEditCategoryForm}
          handleUpdateCategorySubmit={handleUpdateCategorySubmit}
          handleDeleteCategory={handleDeleteCategory}
          soundManager={soundManager}
          onClose={() => { soundManager.play('closeWindow'); setShowManageCategoriesModal(false); setEditingCategory(null); }}
          onAddProduct={(mainCat, subCat) => {
            // إغلاق modal إدارة الفئات وفتح modal إضافة المنتج مع تحديد الفئة مسبقاً
            setShowManageCategoriesModal(false);
            setEditingProduct(null);
            setNewProduct({
              name: '',
              price: '',
              category: subCat ? subCat.name : (mainCat ? mainCat.name : ''),
              mainCategoryId: mainCat ? (mainCat.id || mainCat.name) : '',
              subCategoryId: subCat ? (subCat.id || subCat.name) : '',
              stock: '',
              minStock: '',
              barcode: '',
              supplierCode: '',
              wholesalePrice: '',
              customColor: ''
            });
            setShowAddModal(true);
          }}
        />
      )}

      {/* نافذة تعديل اسم الفئة (داخلية عبر Portal بدلاً من window.prompt غير المدعوم في Electron) */}
      {renameCategoryModal.isOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[99999] flex items-center justify-center bg-slate-900/60 backdrop-blur-[2px] p-4"
          style={{ direction: 'rtl' }}
          onClick={() => setRenameCategoryModal({ isOpen: false, oldName: '', newName: '' })}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 w-full max-w-md"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center">
                  <Edit className="h-4 w-4 text-blue-600" />
                </div>
                <h3 className="text-lg font-extrabold text-slate-800">تعديل اسم الفئة</h3>
              </div>
              <button
                type="button"
                onClick={() => setRenameCategoryModal({ isOpen: false, oldName: '', newName: '' })}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500 mb-3">
              الاسم الحالي: <strong className="text-slate-700">{renameCategoryModal.oldName}</strong>
            </p>
            <input
              type="text"
              autoFocus
              value={renameCategoryModal.newName}
              onChange={(e) => setRenameCategoryModal(prev => ({ ...prev, newName: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  soundManager.play('save');
                  handleConfirmRenameCategory();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setRenameCategoryModal({ isOpen: false, oldName: '', newName: '' });
                }
              }}
              className="w-full px-4 py-3 rounded-xl border border-slate-300 text-slate-800 font-bold text-base focus:border-blue-500 focus:outline-none mb-5"
              placeholder="أدخل اسم الفئة الجديد"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  soundManager.play('closeWindow');
                  setRenameCategoryModal({ isOpen: false, oldName: '', newName: '' });
                }}
                className="w-full py-2.5 px-4 rounded-xl text-sm font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  soundManager.play('save');
                  handleConfirmRenameCategory();
                }}
                className="w-full py-2.5 px-4 rounded-xl text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-colors cursor-pointer"
              >
                حفظ الاسم الجديد
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default Products;
