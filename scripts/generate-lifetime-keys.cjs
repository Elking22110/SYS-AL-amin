#!/usr/bin/env node
/**
 * 🔑 مولّد أكواد التفعيل مدى الحياة — SIS AL AMEEN POS
 *
 * الاستخدام:
 *   node scripts/generate-lifetime-keys.cjs          ← يولد 10 أكواد
 *   node scripts/generate-lifetime-keys.cjs 25       ← يولد 25 كود
 *
 * ⚠️ السر هنا لازم يطابق LIFETIME_KEY_SECRET في src/utils/licenseManager.js
 */
const crypto = require('crypto');

const LIFETIME_KEY_SECRET = 'SIS_ALAMEEN_LIFETIME_KEY_SECRET_2026';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // بدون O/0/I/1 لتجنب اللخبطة

function randomGroup() {
  const bytes = crypto.randomBytes(4);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

function generateKey() {
  const body = `SIS-LIFE-${randomGroup()}-${randomGroup()}`;
  const sig = crypto.createHmac('sha256', LIFETIME_KEY_SECRET).update(body).digest('hex').substring(0, 8).toUpperCase();
  return `${body}-${sig.substring(0, 4)}-${sig.substring(4, 8)}`;
}

const count = Math.max(1, parseInt(process.argv[2], 10) || 10);
const keys = new Set();
while (keys.size < count) keys.add(generateKey());

console.log(`\n🔑 أكواد تفعيل مدى الحياة (${count}):\n`);
[...keys].forEach((k, i) => console.log(`${String(i + 1).padStart(3, ' ')}. ${k}`));
console.log('');
