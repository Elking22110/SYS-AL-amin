// Cross-check: keys produced by Node crypto must validate with CryptoJS logic used in the app
const { execSync } = require('child_process');
const CryptoJS = require('crypto-js');
const out = execSync('node scripts/generate-lifetime-keys.cjs 10', { encoding: 'utf8' });
const keys = out.match(/SIS-LIFE-[A-Z0-9-]+/g);
const RE = /^SIS-LIFE-([A-Z0-9]{4})-([A-Z0-9]{4})-([A-F0-9]{4})-([A-F0-9]{4})$/;
const ok = (k) => { const m = k.match(RE); if (!m) return false;
  const e = CryptoJS.HmacSHA256(`SIS-LIFE-${m[1]}-${m[2]}`, 'SIS_ALAMEEN_LIFETIME_KEY_SECRET_2026').toString(CryptoJS.enc.Hex).substring(0, 8).toUpperCase();
  return e === m[3] + m[4]; };
console.log(keys.map(k => `${k} ${ok(k) ? 'VALID' : 'INVALID'}`).join('\n'));
console.log('tampered:', ok(keys[0].slice(0, -1) + (keys[0].endsWith('A') ? 'B' : 'A')) ? 'VALID(bad)' : 'REJECTED(good)');
