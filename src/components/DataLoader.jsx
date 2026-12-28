import React, { useState, useEffect } from 'react';
import { DataValidator } from '../utils/dataValidation';
import databaseManager from '../utils/database';
import { supabase, isKeysConfigured } from '../utils/supabaseClient';
import syncManager from '../utils/syncManager';
import { ensureAlwaysOpenShift } from '../utils/permanentShift.js';
import { runLegacyMigration } from '../utils/legacyMigration';
import bundledProductsSeed from '../../public/products_seed.json';
import { ensureInitialized, reconcileAndFixDuplicateInvoices } from '../utils/sequence.js';
import backupManager from '../utils/backupManager.js';

const DataLoader = ({ children }) => {
  const [isLoading, setIsLoading] = useState(true);
  const [loadingMessage, setLoadingMessage] = useState('جاري تحميل البيانات...');

  useEffect(() => {
    const loadData = async () => {
      try {
        setLoadingMessage('جاري تهيئة قاعدة البيانات...');
        await databaseManager.init();
        await databaseManager.ensureStoresExist();

        // ── LEGACY DB MIGRATION ──────────────────────────────────────────────
        setLoadingMessage('جاري فحص بيانات التثبيت القديم...');
        let migResult = { migrationExecuted: false, migrationRequired: false, verificationPassed: false };
        try {
          migResult = await runLegacyMigration(databaseManager.db);
          if (migResult.migrationExecuted) {
            if (migResult.verificationPassed) {
              console.log('[DataLoader] ✅ Legacy migration succeeded:', migResult);
              setLoadingMessage('تم نقل بياناتك القديمة بنجاح...');
            } else {
              console.warn('[DataLoader] ⚠️ Legacy migration ran but verification failed — data preserved, will retry next launch');
            }
          } else if (migResult.migrationRequired && !migResult.migrationExecuted) {
            console.warn('[DataLoader] ⚠️ Migration required but did not execute — check logs');
          } else {
            console.log('[DataLoader] No legacy migration needed (fresh install or already done)');
          }
        } catch (migErr) {
          console.error('[DataLoader] Legacy migration encountered an error (non-fatal):', migErr);
        }

        // ----------------------------------------------------
        // WIPE OPERATIONAL DATA TRIGGER CHECK
        // ----------------------------------------------------
        const shouldWipe = localStorage.getItem('__wipe_operational_data_alamin__') === 'true';
        if (shouldWipe) {
          console.log('[DataLoader] Performing operational data wipe...');
          const db = databaseManager.db;
          const storesToClear = ['sales', 'customers', 'shifts', 'returns'];
          try {
            const transaction = db.transaction(storesToClear, 'readwrite');
            storesToClear.forEach(storeName => {
              try { transaction.objectStore(storeName).clear(); } catch (_) {}
            });
          } catch (_) {}

          const storesToClearLS = [
            'sales', 'customers', 'shifts', 'returns',
            'suppliers', 'supplier_supplies', 'supplier_payments', 'suppliers_seeded', 'expenses',
            'activeShift'
          ];
          storesToClearLS.forEach(key => {
            try { localStorage.removeItem(key); } catch (_) {}
          });
          localStorage.removeItem('__wipe_operational_data_alamin__');
          window.location.reload();
          return;
        }

        // ----------------------------------------------------
        // DETERMINISTIC DYNAMIC STARTUP STATE MACHINE
        // ----------------------------------------------------
        // Mark legacy catalog cleanup as completed (historical state marker only)
        try {
          localStorage.setItem('v62_canonical_catalog_reconciliation_2539', 'true');
          localStorage.setItem('v62_legacy_catalog_cleanup_completed', 'true');
        } catch (_) {}

        const existingProdsOnInit = await databaseManager.getAll('products');
        const localProductCount = Array.isArray(existingProdsOnInit) ? existingProdsOnInit.length : 0;
        const schemaVersion = Number(localStorage.getItem('app_data_schema_version') || 0);
        const cloudHydrationDone = localStorage.getItem('cloud_hydration_done');
        const hasSyncHistory = Object.keys(localStorage).some(k => k.startsWith('last_sync_'));

        const resolveStartupState = () => {
          if (localProductCount > 0 || schemaVersion >= 60) return 'READY_LOCAL';
          if (cloudHydrationDone) return 'ALREADY_SYNCED';
          if (hasSyncHistory) return 'ALREADY_SYNCED';
          if (migResult.migrationExecuted || migResult.migrationRequired) return 'POST_MIGRATION';
          return 'FIRST_INSTALL';
        };

        const startupState = resolveStartupState();
        console.log(`[DataLoader] Startup state: ${startupState} (products=${localProductCount}, schemaVersion=${schemaVersion}, migrationExecuted=${migResult.migrationExecuted})`);

        const HISTORICAL_PATCH_FLAGS = [
          'migration_sanitary_alamin_v20', 'patch_alamin_v21_products', 'patch_alamin_v22_aqua',
          'patch_alamin_v23_clean_category', 'patch_alamin_v24_clean_cats', 'patch_alamin_v25_faucets',
          'patch_alamin_v26_remaining', 'local_to_indexeddb_sync_migration_v3', 'db_status_sync_migration_v2',
          'sub_cat_fix_migration_v1', 'patch_company_codes_v23', 'patch_company_codes_v40_all',
          'patch_company_codes_v41_all_v2', 'patch_restore_deleted_products_v42', 'patch_sync_seed_v43',
          'patch_restore_deleted_v44', 'patch_ppr_rename_v45', 'patch_ahram_1inch_poly_v46',
          'patch_fix_zero_prices_v47', 'patch_ahram_1_5_poly_v48', 'patch_ahram_1_5_poly_v49',
          'patch_ahram_poly_cats_v50', 'patch_remove_kisel_ahram_v51', 'patch_ahram_poly2and3_v52'
        ];

        if (startupState === 'READY_LOCAL' || startupState === 'ALREADY_SYNCED') {
          HISTORICAL_PATCH_FLAGS.forEach(flag => {
            try { localStorage.setItem(flag, 'true'); } catch (_) {}
          });
          localStorage.setItem('app_data_schema_version', '60');
          console.log(`[DataLoader] ${startupState}: Production catalog active (${localProductCount} products). Skipping cloud hydration.`);

        } else if (startupState === 'POST_MIGRATION') {
          HISTORICAL_PATCH_FLAGS.forEach(flag => {
            try { localStorage.setItem(flag, 'true'); } catch (_) {}
          });
          localStorage.setItem('app_data_schema_version', '60');
          console.log('[DataLoader] POST_MIGRATION: Legacy DB had no products — skipping cloud hydration. Sync will converge incrementally.');

        } else {
          // FIRST_INSTALL — genuine first run with no data anywhere
          let pulledFromCloud = false;
          if (isKeysConfigured && supabase) {
            try {
              setLoadingMessage('جاري سحب كتالوج المنتجات من السحاب...');
              console.log('[DataLoader] FIRST_INSTALL: Pulling canonical products & categories from Supabase...');
              const { data: cloudProds, error: pErr } = await supabase.from('products').select('*');
              const { data: cloudCats, error: cErr } = await supabase.from('categories').select('*');

              if (!pErr && cloudProds && cloudProds.length > 0) {
                const mappedProds = cloudProds.map(p => {
                  const local = syncManager.mapCloudToLocal('products', p);
                  local.sync_status = 'synced';
                  return local;
                });
                const mappedCats = (cloudCats || []).map(c => {
                  const local = syncManager.mapCloudToLocal('categories', c);
                  local.sync_status = 'synced';
                  return local;
                });

                for (const p of mappedProds) {
                  await databaseManager.update('products', p);
                }
                for (const c of mappedCats) {
                  await databaseManager.update('categories', c);
                }

                window.__bypass_sync_proxy__ = true;
                localStorage.setItem('products', JSON.stringify(mappedProds));
                localStorage.setItem('productCategories', JSON.stringify(mappedCats));
                window.__bypass_sync_proxy__ = false;

                localStorage.setItem('cloud_hydration_done', new Date().toISOString());
                pulledFromCloud = true;
                console.log(`[DataLoader] FIRST_INSTALL Cloud Hydration SUCCESS: loaded ${mappedProds.length} products & ${mappedCats.length} categories.`);
              }
            } catch (err) {
              console.warn('[DataLoader] Cloud Hydration failed:', err);
            }
          }

          if (!pulledFromCloud) {
            setLoadingMessage('جاري استيراد البيانات الأولية...');
            try {
              const seedData = bundledProductsSeed;
              const categories = seedData.categories || [];
              const products = seedData.products || [];

              await databaseManager.importData({
                products: products,
                categories: categories,
                users: [
                  {
                    id: 'admin',
                    username: 'admin',
                    email: 'admin@alaminstore.com',
                    role: 'admin',
                    name: 'المدير العام'
                  }
                ]
              });
              window.__bypass_sync_proxy__ = true;
              localStorage.setItem('productCategories', JSON.stringify(categories));
              localStorage.setItem('products', JSON.stringify(products));
              window.__bypass_sync_proxy__ = false;
              console.log(`[DataLoader] Seed import complete (${products.length} products & ${categories.length} categories).`);
            } catch (err) {
              console.warn('[DataLoader] Seed import error:', err.message);
            }
          }

          HISTORICAL_PATCH_FLAGS.forEach(flag => {
            try { localStorage.setItem(flag, 'true'); } catch (_) {}
          });
          localStorage.setItem('app_data_schema_version', '60');
        }

        // ── GUARANTEED JULIET CHINESE CATALOG SYNCHRONIZATION ──
        try {
          const julietPatchKey = 'patch_juliet_chinese_single_subcat_v3';
          if (localStorage.getItem(julietPatchKey) !== 'true') {
            const seedData = bundledProductsSeed;
            const seedJulietProds = (seedData.products || []).filter(p => 
              String(p.mainCategoryId) === 'جوليت صيني' || 
              String(p.subCategoryId) === 'جوليت صيني' || 
              String(p.category) === 'جوليت صيني' ||
              (p.name && p.name.includes('جوليت')) ||
              String(p.id).startsWith('1500')
            );

            // 1. مزامنة التصنيفات لتكون مجموعة فرعية واحدة فقط: "جوليت صيني"
            let localCats = JSON.parse(localStorage.getItem('productCategories') || '[]');
            if (Array.isArray(localCats)) {
              localCats = localCats.filter(c => c.parentId !== 'جوليت صيني' && c.parentId !== 'sub_juliet_chinese');
              
              let mainJuliet = localCats.find(c => (c.id === 'جوليت صيني' || c.name === 'جوليت صيني') && !c.parentId);
              if (!mainJuliet) {
                mainJuliet = { id: 'جوليت صيني', name: 'جوليت صيني', parentId: null, description: 'أطقم صيني جوليت' };
                localCats.push(mainJuliet);
              }
              const singleSub = { id: 'sub_juliet_chinese', name: 'جوليت صيني', parentId: 'جوليت صيني' };
              localCats.push(singleSub);
              localStorage.setItem('productCategories', JSON.stringify(localCats));

              for (const c of localCats) {
                await databaseManager.update('categories', c).catch(() => {});
              }
            }

            // 2. دمج وتحديث الـ 26 منتجاً لجوليت صيني دون المساس بباقي المنتجات إطلاقاً
            let localProds = JSON.parse(localStorage.getItem('products') || '[]');
            if (Array.isArray(localProds)) {
              const seedMap = new Map(seedJulietProds.map(p => [String(p.id), p]));

              // تحديث الموجود
              localProds = localProds.map(p => {
                const s = seedMap.get(String(p.id));
                if (s) {
                  seedMap.delete(String(p.id));
                  return { ...p, ...s };
                }
                return p;
              });

              // إضافة الناقص من جوليت صيني فقط
              for (const missingJuliet of seedMap.values()) {
                localProds.push(missingJuliet);
              }

              localStorage.setItem('products', JSON.stringify(localProds));

              // تحديث قاعدة IndexedDB
              for (const jp of seedJulietProds) {
                await databaseManager.update('products', jp).catch(() => {});
              }
            }

            localStorage.setItem(julietPatchKey, 'true');
            console.log('[DataLoader] ✅ تم تحديث ومزامنة قسم جوليت صيني وفئته الفرعية بنجاح.');
          }
        } catch (julietErr) {
          console.warn('[DataLoader] تحذير أثناء مزامنة جوليت صيني:', julietErr);
        }

        // ── GUARANTEED TABEK BANYO & SINK CATALOG SYNCHRONIZATION ──
        try {
          const tabekPatchKey = 'patch_tabek_banyo_sink_cover_v1';
          if (localStorage.getItem(tabekPatchKey) !== 'true') {
            const seedData = bundledProductsSeed;
            const seedTabekProds = (seedData.products || []).filter(p => {
              const id = Number(p.id || 0);
              return (id >= 50093 && id <= 50112) || p.subCategoryId === 'طابق بانيو + حوض';
            });

            // 1. مزامنة التصنيفات لتكون الفئة الفرعية "طابق بانيو + حوض" تابعة لـ "غطاء بلاعات"
            let localCats = JSON.parse(localStorage.getItem('productCategories') || '[]');
            if (Array.isArray(localCats)) {
              let tabekCat = localCats.find(c => c.id === 'طابق بانيو + حوض' || c.name === 'طابق بانيو + حوض');
              if (tabekCat) {
                tabekCat.parentId = 'غطاء بلاعات';
              } else {
                tabekCat = { id: 'طابق بانيو + حوض', name: 'طابق بانيو + حوض', parentId: 'غطاء بلاعات' };
                localCats.push(tabekCat);
              }
              localStorage.setItem('productCategories', JSON.stringify(localCats));

              await databaseManager.update('categories', tabekCat).catch(() => {});
            }

            // 2. دمج وتحديث الـ 20 منتجاً لقسم "طابق بانيو + حوض" تحت "غطاء بلاعات"
            let localProds = JSON.parse(localStorage.getItem('products') || '[]');
            if (Array.isArray(localProds)) {
              const seedMap = new Map(seedTabekProds.map(p => [String(p.id), p]));

              // تحديث المنتجات الموجودة لتكون تحت غطاء بلاعات وطابق بانيو + حوض
              localProds = localProds.map(p => {
                const s = seedMap.get(String(p.id));
                if (s) {
                  seedMap.delete(String(p.id));
                  return { ...p, ...s, mainCategoryId: 'غطاء بلاعات', subCategoryId: 'طابق بانيو + حوض' };
                }
                return p;
              });

              // إضافة المنتجات الناقصة إن وجدت
              for (const missingTabek of seedMap.values()) {
                localProds.push({
                  ...missingTabek,
                  mainCategoryId: 'غطاء بلاعات',
                  subCategoryId: 'طابق بانيو + حوض'
                });
              }

              localStorage.setItem('products', JSON.stringify(localProds));

              // تحديث قاعدة IndexedDB
              for (const tp of seedTabekProds) {
                await databaseManager.update('products', {
                  ...tp,
                  mainCategoryId: 'غطاء بلاعات',
                  subCategoryId: 'طابق بانيو + حوض'
                }).catch(() => {});
              }
            }

            localStorage.setItem(tabekPatchKey, 'true');
            console.log('[DataLoader] ✅ تم تحديث ومزامنة قسم طابق بانيو + حوض تحت غطاء بلاعات بنجاح.');
          }
        } catch (tabekErr) {
          console.warn('[DataLoader] تحذير أثناء مزامنة طابق بانيو + حوض:', tabekErr);
        }

        setLoadingMessage('جاري التحقق من البيانات وتسلسل الفواتير...');
        try {
          ensureInitialized();
          reconcileAndFixDuplicateInvoices();
        } catch (seqErr) {
          console.warn('[DataLoader] Warning during sequence check:', seqErr);
        }

        // ── ترطيب وتغذية الذاكرة المحلية فورياً من قاعدة البيانات (IndexedDB -> localStorage) ──
        // هذا يضمن أن جميع الفواتير والورديات والعملاء متوفرة لحظياً عند فتح التطبيق بدون أي انتظار أو حاجة للإنترنت
        try {
          const storesToHydrate = [
            { idb: 'sales', ls: 'sales' },
            { idb: 'shifts', ls: 'shifts' },
            { idb: 'customers', ls: 'customers' },
            { idb: 'returns', ls: 'returns' },
            { idb: 'suppliers', ls: 'suppliers' },
            { idb: 'expenses', ls: 'expenses' }
          ];

          for (const s of storesToHydrate) {
            try {
              const idbData = await databaseManager.getAll(s.idb);
              if (Array.isArray(idbData) && idbData.length > 0) {
                const lsRaw = localStorage.getItem(s.ls);
                let lsData = [];
                try { lsData = lsRaw ? JSON.parse(lsRaw) : []; } catch (_) {}

                if (!Array.isArray(lsData) || lsData.length === 0) {
                  window.__bypass_sync_proxy__ = true;
                  localStorage.setItem(s.ls, JSON.stringify(idbData));
                  window.__bypass_sync_proxy__ = false;
                } else if (idbData.length > lsData.length) {
                  const map = new Map();
                  idbData.forEach(item => { if (item && item.id != null) map.set(String(item.id), item); });
                  lsData.forEach(item => { if (item && item.id != null) map.set(String(item.id), item); });
                  const merged = Array.from(map.values());
                  window.__bypass_sync_proxy__ = true;
                  localStorage.setItem(s.ls, JSON.stringify(merged));
                  window.__bypass_sync_proxy__ = false;
                }
              }
            } catch (_) {}
          }

          // ضمان وجود وردية مفتوحة دائماً تلقائياً عند بدء التشغيل (إلغاء نظام فتح/إغلاق الورديات)
          try {
            ensureAlwaysOpenShift({ persist: true, bypassSync: true });
          } catch (_) {}
        } catch (hydrateErr) {
          console.warn('[DataLoader] Local hydration warning:', hydrateErr);
        }

        // إتاحة واجهة المستخدم فوراً بدون أي حجب أو انتظار للسحاب
        setIsLoading(false);

        // ── تشغيل نظام النسخ الاحتياطي الأسبوعي التلقائي في الخلفية ──
        setTimeout(() => {
          backupManager.init().catch(err => {
            console.warn('[DataLoader] Weekly backup manager init note:', err);
          });
        }, 1000);

        // ── مزامنة خلفية هادئة تماماً وغير معطلة لواجهة المستخدم عند توفر الإنترنت ──
        if (window.navigator.onLine && isKeysConfigured && syncManager.isSyncAllowed()) {
          setTimeout(() => {
            syncManager.syncPriorityStoresFast().catch(err => {
              console.warn('[DataLoader] Background priority sync note:', err);
            });
          }, 300);
        }
      } catch (error) {
        console.error('[DataLoader] Error during loadData:', error);
        setIsLoading(false);
      }
    };

    loadData();
  }, []);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-violet-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <h2 className="text-xl font-bold text-white mb-2">SIS AL AMEEN - نظام الأمين</h2>
          <p className="text-slate-400">{loadingMessage}</p>
        </div>
      </div>
    );
  }

  return children;
};

export default DataLoader;
