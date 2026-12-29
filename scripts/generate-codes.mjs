// 生成静态模式激活码（无后端 / GitHub Pages 专用）。
// 用法：node scripts/generate-codes.mjs [数量，默认 10]
// 明文码只写进 codes-local.txt（已 gitignore，买家付款后你手动发给他）；
// 仓库只收 activation-hashes.json（SHA-256 哈希），前端验哈希，不泄露码本身。
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const n = Number(process.argv[2] || 10);
if (!Number.isInteger(n) || n < 1 || n > 1000) { console.error('数量须为 1–1000 的整数'); process.exit(1); }
// 排除易混淆字符 0/O、1/I，12 位随机空间足够大，哈希白名单不可枚举。
const CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const pick = len => Array.from(randomBytes(len), b => CHARSET[b % CHARSET.length]).join('');
const sha256 = s => createHash('sha256').update(s).digest('hex');

const codes = Array.from({ length: n }, () => `MB-${pick(6)}-${pick(6)}`);
let store = { codes: [] };
if (existsSync('activation-hashes.json')) {
  try { store = JSON.parse(readFileSync('activation-hashes.json', 'utf8')); } catch {}
}
const seen = new Set(store.codes);
for (const c of codes) seen.add(sha256(c));
store.codes = [...seen].sort();
writeFileSync('activation-hashes.json', JSON.stringify(store, null, 2) + '\n');
writeFileSync('codes-local.txt', codes.join('\n') + '\n');
console.log('已生成 ' + n + ' 个激活码，哈希已写入 activation-hashes.json；明文见 codes-local.txt（勿提交）');
console.log(codes.join('\n'));
