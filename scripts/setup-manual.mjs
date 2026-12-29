// 一键配人工确认收款：把收款码图片放进 qr-source/（alipay.* / wechat.*），运行 npm run setup-manual
// 自动复制到 qr/、生成随机 ADMIN_TOKEN、写入 .env.local（已有值不覆盖）。口令只打印这一次，请记好。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, 'qr-source'), dst = path.join(root, 'qr');
const find = (prefix) => fs.readdirSync(src, { withFileTypes: true }).find(e => e.isFile() && e.name.toLowerCase().startsWith(prefix));
let missing = false;
for (const [prefix, name] of [['alipay', 'MANUAL_ALIPAY_QR'], ['wechat', 'MANUAL_WECHAT_QR']]) {
  const f = src && fs.existsSync(src) ? find(prefix) : null;
  if (!f) { console.error(`FAIL 未找到 ${prefix} 收款码：请把支付宝/微信收款码图片（命名 alipay.png / wechat.png）放进 qr-source/。`); missing = true; }
  else { fs.mkdirSync(dst, { recursive: true }); fs.copyFileSync(path.join(src, f.name), path.join(dst, f.name)); console.log(`OK ${name} -> /qr/${f.name}`); }
}
if (missing) process.exit(1);
const envFile = path.join(root, '.env.local');
const env = {};
if (fs.existsSync(envFile)) for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) { const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/); if (m) env[m[1]] = m[2]; }
const set = (k, v) => { if (!env[k]) env[k] = v; };
set('MANUAL_ALIPAY_QR', '/qr/' + find('alipay').name);
set('MANUAL_WECHAT_QR', '/qr/' + find('wechat').name);
const freshToken = !env.ADMIN_TOKEN;
set('ADMIN_TOKEN', crypto.randomBytes(18).toString('hex'));
set('SITE_URL', 'http://localhost:3000');
fs.writeFileSync(envFile, Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\r\n') + '\r\n');
console.log('已写入 .env.local。现在运行 npm run dev，再打开 http://localhost:3000/mistake-box.html 点购买测试。');
if (freshToken) console.log('⚠️ ADMIN_TOKEN（只显示这一次，请记好）: ' + env.ADMIN_TOKEN);
