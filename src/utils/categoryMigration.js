// نظام ترحيل الفئات (وضع الحفاظ على الفئات دون إعادة حقن الفئات الافتراضية القديمة)

export function runCategoryMigration() {
  try {
    // مسح علامات الترحيل القديمة لضمان نظافة localStorage
    const legacyFlags = [
      'categories_hierarchical_migration_v6',
      'categories_hierarchical_migration_v7',
      'categories_hierarchical_migration_v8',
      'categories_hierarchical_migration_v9',
      'categories_hierarchical_migration_v10',
      'categories_hierarchical_migration_v11',
      'categories_hierarchical_migration_v12',
      'categories_hierarchical_migration_v13',
      'categories_hierarchical_migration_v14',
      'categories_hierarchical_migration_v15',
      'categories_hierarchical_migration_v16',
      'categories_hierarchical_migration_v17',
      'categories_hierarchical_migration_v18',
      'categories_hierarchical_migration_v19',
      'categories_hierarchical_migration_v20',
      'categories_hierarchical_migration_v21',
      'categories_hierarchical_migration_v22',
      'categories_hierarchical_migration_v23',
      'categories_hierarchical_migration_v24'
    ];
    legacyFlags.forEach((flag) => localStorage.removeItem(flag));

    const migrationFlag = localStorage.getItem('categories_hierarchical_migration_v25');
    if (migrationFlag === 'true') {
      return;
    }

    // تعيين علامة الترحيل فقط دون الكتابة فوق فئات المستخدم بالقيم الافتراضية
    localStorage.setItem('categories_hierarchical_migration_v25', 'true');
    console.log('[CategoryMigration] Migration v25 initialized (INSERT-ONLY mode).');
  } catch (error) {
    console.error('Error during category migration v25:', error);
  }
}
