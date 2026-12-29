// 冒烟测试：在 3100 端口起服务器，确认页面 200、未配置支付时两通道都明确 501、未知订单 404。
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

const PORT = 3100;
const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
const base = `http://localhost:${PORT}`;
let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`); if (!ok) failures++; };
try {
  for (let i = 0; i < 20; i++) { try { const r = await fetch(base + '/mistake-box.html'); if (r.ok) break; } catch {} await wait(250); }
  check('page 200', (await fetch(base + '/mistake-box.html')).status === 200);
  for (const method of ['alipay', 'wechat']) {
    const r = await fetch(base + '/api/create-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ method }) });
    const body = await r.json().catch(() => ({}));
    check(`${method} unconfigured -> 501`, r.status === 501 && body.error === 'payment_not_configured', JSON.stringify(body.missing || []));
  }
  check('unknown order -> 404', (await fetch(base + '/api/order-status?out_trade_no=NOPE')).status === 404);
} finally { child.kill(); }
process.exit(failures ? 1 : 0);
