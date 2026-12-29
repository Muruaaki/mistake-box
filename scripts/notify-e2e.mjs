// 回调端到端模拟测试：本地生成密钥起服务器，模拟支付宝/微信回调，验证验签通过才发码。
// 不连真实网关（支付宝下单不调网关；微信下单需真实商户号，故微信只模拟回调并预置订单）。
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { alipaySign } from '../payments.js';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 3101, base = `http://localhost:${PORT}`;
const dataFile = path.join(root, 'data', 'orders.json');
const backup = fs.existsSync(dataFile) ? fs.readFileSync(dataFile) : null;

const alipayKeys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const platformKeys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const apiKey = '0123456789abcdef0123456789abcdef';
const pem = (k) => k.export({ type: 'pkcs8', format: 'pem' });
const pub = (k) => k.export({ type: 'spki', format: 'pem' });

const child = spawn(process.execPath, ['server.js'], {
  cwd: root, stdio: 'ignore',
  env: { ...process.env, PORT: String(PORT), SITE_URL: base,
    ALIPAY_APP_ID: 'TESTAPP', ALIPAY_PRIVATE_KEY: pem(alipayKeys.privateKey), ALIPAY_PUBLIC_KEY: pub(alipayKeys.publicKey),
    WECHAT_API_V3_KEY: apiKey, WECHAT_PLATFORM_CERT: pub(platformKeys.publicKey) },
});
let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); if (!ok) failures++; };
try {
  for (let i = 0; i < 20; i++) { try { if ((await fetch(base + '/mistake-box.html')).ok) break; } catch {} await wait(250); }

  // --- 支付宝：真实下单接口（只签名，不调网关）→ 模拟回调 ---
  const order = await fetch(base + '/api/create-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'alipay' }) }).then((r) => r.json());
  check('alipay create-order 200', !!order.out_trade_no, order.out_trade_no || '');
  const notify = { out_trade_no: order.out_trade_no, trade_status: 'TRADE_SUCCESS', trade_no: 'TEST2026', total_amount: '29.00', sign_type: 'RSA2' };
  notify.sign = alipaySign(notify, pem(alipayKeys.privateKey));
  const resp1 = await fetch(base + '/api/notify/alipay', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(notify) });
  check('alipay notify -> success', (await resp1.text()) === 'success');
  const status1 = await fetch(`${base}/api/order-status?out_trade_no=${order.out_trade_no}`).then((r) => r.json());
  check('alipay order PAID + license', status1.status === 'PAID' && /^MB-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(status1.license_code || ''), status1.license_code || '');

  // 篡改金额的回调必须被拒
  const bad = { ...notify, total_amount: '0.01' };
  const respBad = await fetch(base + '/api/notify/alipay', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(bad) });
  check('alipay tampered notify -> 400', respBad.status === 400, String(respBad.status));

  // --- 微信：预置 CREATED 订单 → 模拟加密+签名回调 ---
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  fs.writeFileSync(dataFile, JSON.stringify({ TESTWX001: { outTradeNo: 'TESTWX001', method: 'wechat', amountFen: 2900, licenseCode: 'MB-TEST-1234', status: 'CREATED' } }));
  const encNonce = 'wxnonce12345';
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(apiKey, 'utf8'), Buffer.from(encNonce, 'utf8'));
  cipher.setAAD(Buffer.from('transaction', 'utf8'));
  const ct = Buffer.concat([cipher.update(JSON.stringify({ trade_state: 'SUCCESS', out_trade_no: 'TESTWX001', amount: { total: 2900 } }), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  const raw = Buffer.from(JSON.stringify({ resource: { algorithm: 'AEAD_AES_256_GCM', ciphertext: ct.toString('base64'), associated_data: 'transaction', nonce: encNonce } }));
  const ts = '1700000000', nonce = 'notify-nonce';
  const sig = crypto.createSign('RSA-SHA256').update(Buffer.concat([Buffer.from(`${ts}\n${nonce}\n`), raw])).sign(pem(platformKeys.privateKey), 'base64');
  const resp2 = await fetch(base + '/api/notify/wechat', { method: 'POST', headers: { 'wechatpay-timestamp': ts, 'wechatpay-nonce': nonce, 'wechatpay-signature': sig, 'content-type': 'application/json' }, body: raw });
  check('wechat notify -> 200', resp2.status === 200, String(resp2.status));
  const status2 = await fetch(`${base}/api/order-status?out_trade_no=TESTWX001`).then((r) => r.json());
  check('wechat order PAID + license', status2.status === 'PAID' && status2.license_code === 'MB-TEST-1234', status2.license_code || '');
} finally {
  child.kill();
  if (backup) fs.writeFileSync(dataFile, backup); else fs.rmSync(dataFile, { force: true });
}
process.exit(failures ? 1 : 0);
