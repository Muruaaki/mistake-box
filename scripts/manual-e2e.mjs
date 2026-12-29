// 人工确认通道端到端：收款码下单 → 买家提交确认 → 管理员口令校验 → 确认发码。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const port = 3102, base = `http://localhost:${port}`;
const ordersFile = 'data/orders.json';
const backup = fs.existsSync(ordersFile) ? fs.readFileSync(ordersFile) : null;
const restore = () => { if (backup) fs.writeFileSync(ordersFile, backup); else fs.rmSync(ordersFile, { force: true }); };
const child = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(port), MANUAL_ALIPAY_QR: 'https://example.com/qr/alipay.png', MANUAL_WECHAT_QR: 'https://example.com/qr/wechat.png', ADMIN_TOKEN: 'test-admin-token' }, stdio: 'ignore' });
const wait = async () => { for (let i = 0; i < 40; i++) { try { if ((await fetch(base + '/api/health')).ok) return; } catch {} await new Promise(r => setTimeout(r, 250)); } throw new Error('server not up'); };
let fails = 0;
const check = (ok, name, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); if (!ok) fails++; };
try {
  await wait();
  const r1 = await fetch(base + '/api/create-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'alipay' }) });
  const d1 = await r1.json();
  check(r1.status === 200 && d1.method === 'manual' && d1.qr_url.includes('alipay'), 'manual alipay order', JSON.stringify(d1));
  const out = d1.out_trade_no;
  const r2 = await fetch(base + '/api/order-confirm-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ out_trade_no: out }) });
  check(r2.status === 200 && (await r2.json()).status === 'PENDING', 'buyer confirm request -> PENDING');
  const bad = await fetch(base + '/api/admin/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': 'wrong' }, body: JSON.stringify({ out_trade_no: out }) });
  check(bad.status === 403, 'wrong admin token -> 403');
  const ok = await fetch(base + '/api/admin/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': 'test-admin-token' }, body: JSON.stringify({ out_trade_no: out }) });
  const dok = await ok.json();
  check(ok.status === 200 && dok.status === 'PAID' && /^MB-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(dok.license_code || ''), 'admin confirm -> PAID + license', dok.license_code || '');
  const st = await (await fetch(base + `/api/order-status?out_trade_no=${out}`)).json();
  check(st.status === 'PAID' && st.license_code === dok.license_code, 'order-status shows PAID license');
  const r3 = await fetch(base + '/api/create-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method: 'wechat' }) });
  check(r3.status === 200 && (await r3.json()).method === 'manual', 'manual wechat order');
} finally { child.kill(); restore(); }
process.exit(fails ? 1 : 0);
