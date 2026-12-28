const fs = require('fs');
const path = require('path');

const p = path.join(process.env.APPDATA, 'pos-system-modern-ui', 'Partitions', 'default', 'Local Storage', 'leveldb');
if (!fs.existsSync(p)) {
  console.log('Path does not exist:', p);
  process.exit(0);
}

const files = fs.readdirSync(p);
for (const f of files) {
  if (f.endsWith('.log') || f.endsWith('.ldb')) {
    const buf = fs.readFileSync(path.join(p, f));
    const str = buf.toString('latin1');
    
    // search for 3510
    let pos = 0;
    while ((pos = str.indexOf('3510', pos)) !== -1) {
      console.log('=== Found 3510 at offset', pos, 'in', f);
      console.log(str.slice(Math.max(0, pos - 150), pos + 250));
      pos += 4;
    }

    // search for 4000
    pos = 0;
    while ((pos = str.indexOf('4000', pos)) !== -1) {
      const snippet = str.slice(Math.max(0, pos - 100), pos + 200);
      if (snippet.includes('downPayment') || snippet.includes('remaining') || snippet.includes('customer')) {
        console.log('=== Found 4000 invoice snippet in', f);
        console.log(snippet);
      }
      pos += 4;
    }
  }
}
