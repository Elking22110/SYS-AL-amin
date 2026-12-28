const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const os = require('os');
const path = require('path');

const downloads = path.join(os.homedir(), 'Downloads');
const f2 = path.join(downloads, 'backup_backup_1791464001006_2026-10-08.json');

if (!fs.existsSync(f2)) {
  console.error('Backup file not found at:', f2);
  process.exit(1);
}

const backup = JSON.parse(fs.readFileSync(f2, 'utf8'));
const products = backup.products || backup.data?.products || [];
const categories = backup.categories || backup.data?.categories || [];

console.log(`Loaded ${products.length} products and ${categories.length} categories from restored backup.`);

const url = 'https://akkjkjbnhafmolpvoiln.supabase.co';
const key = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFra2pramJuaGFmbW9scHZvaWxuIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQxNDAxMjcsImV4cCI6MjA5OTcxNjEyN30.ZM8XrstSbziMpgVUozw2mNo05u_9vVtbuOz8wtbJa2w';
const supabase = createClient(url, key);

async function syncAll() {
  const now = new Date().toISOString();

  // 1. Sync Categories first (so parent_id and category references exist)
  console.log('Uploading categories to Supabase...');
  const catPayload = categories.map(c => ({
    id: String(c.id),
    name: c.name,
    parent_id: c.parentId || null,
    updated_at: now
  }));

  const catBatchSize = 100;
  for (let i = 0; i < catPayload.length; i += catBatchSize) {
    const chunk = catPayload.slice(i, i + catBatchSize);
    const { error } = await supabase.from('categories').upsert(chunk);
    if (error) {
      console.error(`Error uploading categories batch ${i}:`, error);
    } else {
      console.log(`Uploaded categories ${i + 1} to ${Math.min(i + catBatchSize, catPayload.length)}`);
    }
  }

  // 2. Sync Products in batches
  console.log('Uploading products to Supabase...');
  const prodPayload = products.map(p => {
    let imageVal = p.imagePath || p.image || null;
    const meta = {
      color: p.customColor || '',
      code: p.supplierCode || '',
      wp: Number(p.wholesalePrice || p.price || 0),
      so: p.sort_order ?? null,
      img: (typeof imageVal === 'string' && imageVal.startsWith('{')) ? (JSON.parse(imageVal).img || '') : (imageVal || '')
    };
    return {
      id: String(p.id),
      name: p.name,
      price: Number(p.price) || 0,
      cost: Number(p.costPrice || p.cost || 0),
      stock: Number(p.stock || 0),
      barcode: p.barcode || null,
      main_category_id: p.mainCategoryId || null,
      sub_category_id: p.subCategoryId || null,
      image_path: JSON.stringify(meta),
      updated_at: now
    };
  });

  const batchSize = 200;
  let successCount = 0;
  for (let i = 0; i < prodPayload.length; i += batchSize) {
    const chunk = prodPayload.slice(i, i + batchSize);
    const { error } = await supabase.from('products').upsert(chunk);
    if (error) {
      console.error(`Error uploading products batch ${i}:`, error);
    } else {
      successCount += chunk.length;
      console.log(`Uploaded products ${i + 1} to ${Math.min(i + batchSize, prodPayload.length)} (Total: ${successCount}/${prodPayload.length})`);
    }
  }

  console.log(`✅ Successfully synced ${successCount} products and ${categories.length} categories to Supabase with timestamp: ${now}`);
}

syncAll().catch(err => {
  console.error('Fatal sync error:', err);
  process.exit(1);
});
