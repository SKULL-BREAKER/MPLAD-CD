const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const rootDir = path.resolve(__dirname, '..');
const dbPath = path.join(rootDir, 'demo.db');
const gzPath = path.join(rootDir, 'demo.db.gz');

if (!fs.existsSync(gzPath)) {
  console.log('[unpack-db] No demo.db.gz found, skipping.');
  process.exit(0);
}

const force = process.env.FORCE_UNPACK_DB === '1';
const exists = fs.existsSync(dbPath);
const existingSize = exists ? fs.statSync(dbPath).size : 0;

if (!force && exists && existingSize >= 1024 * 1024) {
  console.log(`[unpack-db] Using existing demo.db (${(existingSize / 1024 / 1024).toFixed(2)} MB).`);
  process.exit(0);
}

console.log('[unpack-db] Decompressing demo.db.gz -> demo.db...');
const gzData = fs.readFileSync(gzPath);
const raw = zlib.gunzipSync(gzData);
fs.writeFileSync(dbPath, raw);
console.log(`[unpack-db] Ready: demo.db (${(raw.length / 1024 / 1024).toFixed(2)} MB).`);
