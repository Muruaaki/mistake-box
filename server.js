// 错题盒后端（零依赖 Node）——大陆支付：支付宝（电脑网站）+ 微信支付（Native 扫码）
// 本地：复制 .env.example 为 .env.local，填商户配置后 npm run dev
// 上线：部署到境内服务器（见 DEPLOY.md），把 SITE_URL / 回调地址改成你的 HTTPS 域名。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { alipaySign, verifyAlipay, verifyWechatNotify, decryptWechatResource, wechatNativeSignature } from './payments.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(root, 'data', 'orders.json');

try {
  for (const line of fs.readFileSync(path.join(root, '.env.local'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
} catch { /* 无 .env.local 时支付接口返回 501，页面会明确提示 */ }

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
const missing = (names) => names.filter((n) => !process.env[n]);
const configured = (pairs) => pairs.every(([name, pathName]) => Boolean(process.env[name] || (pathName && process.env[pathName])));
const paymentStatus = () => ({
  alipay: configured([['ALIPAY_APP_ID'], ['ALIPAY_PRIVATE_KEY', 'ALIPAY_PRIVATE_KEY_PATH'], ['ALIPAY_PUBLIC_KEY', 'ALIPAY_PUBLIC_KEY_PATH']]),
  wechat: configured([['WECHAT_MCH_ID'], ['WECHAT_APP_ID'], ['WECHAT_API_V3_KEY'], ['WECHAT_PRIVATE_KEY', 'WECHAT_PRIVATE_KEY_PATH'], ['WECHAT_MCH_SERIAL']]),
});
const readKey = (envName, pathEnvName) => process.env[envName] || (process.env[pathEnvName] && fs.readFileSync(process.env[pathEnvName], 'utf8'));
const randomCode = () => {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const part = () => Array.from({ length: 4 }, () => c[Math.floor(Math.random() * c.length)]).join('');
  return `MB-${part()}-${part()}`;
};
const newOutTradeNo = () => `MB${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
const origin = () => process.env.SITE_URL || `http://localhost:${PORT}`;

// ---------- 订单存储（本地 JSON 文件；上线后可换数据库，接口不变） ----------
const loadOrders = () => { try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { return {}; } };
const saveOrders = (orders) => { fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true }); fs.writeFileSync(DATA_FILE, JSON.stringify(orders, null, 2)); };
const createOrder = (method) => {
  const orders = loadOrders();
  const outTradeNo = newOutTradeNo();
  orders[outTradeNo] = { outTradeNo, method, amountFen: 2900, licenseCode: randomCode(), status: 'CREATED', createdAt: new Date().toISOString() };
  saveOrders(orders);
  return orders[outTradeNo];
};
const markPaid = (outTradeNo) => {
  const orders = loadOrders(); const o = orders[outTradeNo];
  if (o) { o.status = 'PAID'; o.paidAt = new Date().toISOString(); saveOrders(orders); }
  return o;
};

// 商户号未批下来时的兜底：个人收款码 + 人工确认。钱先到个人账户，管理员核对到账后才发码。
const manualOrder = (channel, qrEnv) => {
  const qr = process.env[qrEnv];
  if (!qr) return null;
  const order = createOrder(`manual-${channel}`);
  return { status: 200, body: { method: 'manual', channel, out_trade_no: order.outTradeNo, qr_url: qr, manual: true } };
};

// ---------- 支付宝：alipay.trade.page.pay（RSA2 签名，返回自动提交表单） ----------
async function createAlipayOrder() {
  const miss = missing(['ALIPAY_APP_ID', 'ALIPAY_PRIVATE_KEY', 'ALIPAY_PUBLIC_KEY']);
  if (miss.length) { const m = manualOrder('alipay', 'MANUAL_ALIPAY_QR'); if (m) return m; return { status: 501, body: { error: 'payment_not_configured', channel: 'alipay', missing: miss, message: `支付宝未配置：缺少 ${miss.join('、')}。见 .env.example 与 DEPLOY.md。` } }; }
  const order = createOrder('alipay');
  const params = {
    app_id: process.env.ALIPAY_APP_ID, method: 'alipay.trade.page.pay', format: 'JSON',
    charset: 'utf-8', sign_type: 'RSA2', timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
    version: '1.0', notify_url: process.env.ALIPAY_NOTIFY_URL || `${origin()}/api/notify/alipay`,
    return_url: process.env.ALIPAY_RETURN_URL || `${origin()}/mistake-box.html?out_trade_no=${order.outTradeNo}`,
    biz_content: JSON.stringify({ out_trade_no: order.outTradeNo, total_amount: '29.00', subject: '错题盒 Pro（一次性买断）', product_code: 'FAST_INSTANT_TRADE_PAY' }),
  };
  params.sign = alipaySign(params, readKey('ALIPAY_PRIVATE_KEY', 'ALIPAY_PRIVATE_KEY_PATH'));
  const gateway = process.env.ALIPAY_GATEWAY || 'https://openapi.alipay.com/gateway.do';
  const html = `<form id="alipayForm" action="${gateway}" method="post">${Object.entries(params).map(([k, v]) => `<input type="hidden" name="${k}" value="${String(v).replace(/"/g, '&quot;')}">`).join('')}</form><script>document.getElementById('alipayForm').submit();</script>`;
  return { status: 200, body: { method: 'alipay', out_trade_no: order.outTradeNo, html } };
}

// ---------- 微信支付：Native 扫码下单（v3，RSA-SHA256） ----------
async function createWechatOrder() {
  const miss = missing(['WECHAT_MCH_ID', 'WECHAT_APP_ID', 'WECHAT_API_V3_KEY', 'WECHAT_PRIVATE_KEY', 'WECHAT_MCH_SERIAL']);
  if (miss.length) { const m = manualOrder('wechat', 'MANUAL_WECHAT_QR'); if (m) return m; return { status: 501, body: { error: 'payment_not_configured', channel: 'wechat', missing: miss, message: `微信支付未配置：缺少 ${miss.join('、')}。见 .env.example 与 DEPLOY.md。` } }; }
  const order = createOrder('wechat');
  const body = JSON.stringify({
    mchid: process.env.WECHAT_MCH_ID, appid: process.env.WECHAT_APP_ID,
    description: '错题盒 Pro（一次性买断）', out_trade_no: order.outTradeNo,
    notify_url: process.env.WECHAT_NOTIFY_URL || `${origin()}/api/notify/wechat`,
    amount: { total: 2900, currency: 'CNY' },
  });
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const nonce = crypto.randomBytes(16).toString('hex');
  const signature = wechatNativeSignature({ timestamp, nonce, body, privateKey: readKey('WECHAT_PRIVATE_KEY', 'WECHAT_PRIVATE_KEY_PATH') });
  const r = await fetch('https://api.mch.weixin.qq.com/v3/pay/transactions/native', {
    method: 'POST',
    headers: {
      Authorization: `WECHATPAY2-SHA256-RSA2048 mchid="${process.env.WECHAT_MCH_ID}",nonce_str="${nonce}",signature="${signature}",timestamp="${timestamp}",serial_no="${process.env.WECHAT_MCH_SERIAL}"`,
      'Content-Type': 'application/json', Accept: 'application/json',
    },
    body,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.code_url) return { status: 502, body: { error: 'wechat_error', message: data.message || `微信下单失败（HTTP ${r.status}）` } };
  return { status: 200, body: { method: 'wechat', out_trade_no: order.outTradeNo, code_url: data.code_url } };
}

// ---------- 支付回调（只有验签通过才发码） ----------
function handleAlipayNotify(req, res, params) {
  const publicKey = readKey('ALIPAY_PUBLIC_KEY', 'ALIPAY_PUBLIC_KEY_PATH');
  if (!publicKey) return send(res, 501, { error: 'payment_not_configured' });
  if (!verifyAlipay(params, publicKey)) { res.writeHead(400, { 'Content-Type': 'text/plain' }); return res.end('invalid sign'); }
  if (params.trade_status === 'TRADE_SUCCESS' || params.trade_status === 'TRADE_FINISHED') markPaid(params.out_trade_no);
  res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('success');
}
async function handleWechatNotify(req, res, raw) {
  if (!process.env.WECHAT_API_V3_KEY || !readKey('WECHAT_PLATFORM_CERT', 'WECHAT_PLATFORM_CERT_PATH')) {
    return send(res, 501, { error: 'payment_not_configured', message: '微信回调验签未配置：需要 WECHAT_API_V3_KEY 与平台证书。' });
  }
  const header = (name) => req.headers[name.toLowerCase()];
  const ok = verifyWechatNotify({ timestamp: header('wechatpay-timestamp'), nonce: header('wechatpay-nonce'), raw, signature: header('wechatpay-signature'), platformCert: readKey('WECHAT_PLATFORM_CERT', 'WECHAT_PLATFORM_CERT_PATH') });
  if (!ok) { res.writeHead(401); return res.end('bad signature'); }
  const { resource } = JSON.parse(raw.toString('utf8'));
  const payload = JSON.parse(decryptWechatResource(resource, process.env.WECHAT_API_V3_KEY));
  if (payload.trade_state === 'SUCCESS' && payload.out_trade_no) markPaid(payload.out_trade_no);
  res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{}');
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname === '/api/health' && req.method === 'GET') return send(res, 200, { ok: true, ...paymentStatus(), time: new Date().toISOString() });
    if (url.pathname === '/api/create-order' && req.method === 'POST') {
      const chunks = []; for await (const c of req) chunks.push(c);
      const { method } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const result = method === 'alipay' ? await createAlipayOrder() : method === 'wechat' ? await createWechatOrder() : null;
      if (!result) return send(res, 400, { error: 'invalid_method', message: 'method 必须是 alipay 或 wechat。' });
      return send(res, result.status, result.body);
    }
    if (url.pathname === '/api/order-status' && req.method === 'GET') {
      const o = loadOrders()[url.searchParams.get('out_trade_no') || ''];
      if (!o) return send(res, 404, { error: 'order_not_found' });
      return send(res, 200, o.status === 'PAID' ? { status: 'PAID', license_code: o.licenseCode } : { status: o.status });
    }
    if (url.pathname === '/api/order-confirm-request' && req.method === 'POST') {
      const chunks = []; for await (const c of req) chunks.push(c);
      const { out_trade_no } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const orders = loadOrders(); const o = orders[out_trade_no];
      if (!o) return send(res, 404, { error: 'order_not_found' });
      if (!String(o.method).startsWith('manual-')) return send(res, 400, { error: 'not_manual_order', message: '自动通道订单无需人工确认。' });
      o.status = 'PENDING'; saveOrders(orders);
      return send(res, 200, { status: 'PENDING', message: '已标记为等待人工确认，卖家核对到账后发码。' });
    }
    if (url.pathname === '/api/admin/confirm' && req.method === 'POST') {
      if (!process.env.ADMIN_TOKEN) return send(res, 501, { error: 'admin_not_configured', message: '未设置 ADMIN_TOKEN。' });
      if (req.headers['x-admin-token'] !== process.env.ADMIN_TOKEN) return send(res, 403, { error: 'forbidden' });
      const chunks = []; for await (const c of req) chunks.push(c);
      const { out_trade_no } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      const o = markPaid(out_trade_no);
      return o ? send(res, 200, { status: 'PAID', license_code: o.licenseCode }) : send(res, 404, { error: 'order_not_found' });
    }
    if (url.pathname === '/api/notify/alipay' && req.method === 'POST') {
      const chunks = []; for await (const c of req) chunks.push(c);
      return handleAlipayNotify(req, res, Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8'))));
    }
    if (url.pathname === '/api/notify/wechat' && req.method === 'POST') {
      const chunks = []; for await (const c of req) chunks.push(c);
      return await handleWechatNotify(req, res, Buffer.concat(chunks));
    }
    const rel = url.pathname === '/' ? 'mistake-box.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  } catch (e) { send(res, 500, { error: 'server_error', message: String(e) }); }
}).listen(PORT, () => console.log(`错题盒: http://localhost:${PORT}/mistake-box.html  支付宝 ${process.env.ALIPAY_APP_ID ? '已配置' : '未配置'} / 微信 ${process.env.WECHAT_MCH_ID ? '已配置' : '未配置'}`));
