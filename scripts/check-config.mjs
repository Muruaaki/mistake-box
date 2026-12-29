// 配置自检：读取 .env.local，校验支付宝/微信配置齐全与格式，不打印任何密钥内容。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const file = path.join(root, '.env.local');
if (!fs.existsSync(file)) { console.error('FAIL 缺少 .env.local：先执行 Copy-Item .env.example .env.local 并填写。'); process.exit(1); }
const env = {};
for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const keyValue = (name) => env[name] || (env[name + '_PATH'] ? fs.readFileSync(env[name + '_PATH'], 'utf8') : '');
let bad = 0;
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${msg}`); if (!ok) bad++; };
const pemOk = (name) => { const v = keyValue(name); return !v || /^-----BEGIN [A-Z ]+-----/.test(v); };

check(Boolean(env.ALIPAY_APP_ID), '支付宝 AppID 已填写');
check(Boolean(keyValue('ALIPAY_PRIVATE_KEY')), '支付宝私钥已填写（内容或 *_PATH）');
check(Boolean(keyValue('ALIPAY_PUBLIC_KEY')), '支付宝公钥已填写');
check(pemOk('ALIPAY_PRIVATE_KEY') && pemOk('ALIPAY_PUBLIC_KEY'), '支付宝密钥为 PEM 格式');
check(Boolean(env.WECHAT_MCH_ID), '微信商户号已填写');
check(Boolean(env.WECHAT_APP_ID), '微信 AppID 已填写');
check((env.WECHAT_API_V3_KEY || '').length === 32, '微信 APIv3 密钥为 32 位');
check(Boolean(keyValue('WECHAT_PRIVATE_KEY')), '微信商户私钥已填写');
check(pemOk('WECHAT_PRIVATE_KEY'), '微信私钥为 PEM 格式');
check(Boolean(env.WECHAT_MCH_SERIAL), '微信商户证书序列号已填写');
check(Boolean(keyValue('WECHAT_PLATFORM_CERT')), '微信平台证书已填写（回调验签需要）');
check(Boolean(env.SITE_URL), 'SITE_URL 已填写（上线时改为 https 域名）');
process.exit(bad ? 1 : 0);
