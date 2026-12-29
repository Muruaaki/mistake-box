# 部署与开通真实收款（大陆）

支付已改成 **支付宝 + 微信支付**，后端是零依赖 `server.js`。真实收款必须满足：**公网 HTTPS 域名 + 已开通的支付宝/微信商户号**。没有商户号时购买按钮会明确报 501，不会假装收款。

## 1. 本地先跑
```powershell
Copy-Item .env.example .env.local   # 填商户配置；沙箱/测试用支付宝沙箱应用与微信沙箱商户
npm test        # 支付签名/验签/解密往返测试（本地密钥，不连网关）
npm run smoke   # 起 3100 端口，确认页面 200、未配置时两通道 501
npm run e2e     # 模拟支付宝/微信回调全链路：下单→验签→PAID→发码；篡改回调被拒
npm run dev
# 打开 http://localhost:3000/mistake-box.html
```
发布包：`mistake-box-release.zip`（含前后端、Dockerfile 与本说明，不含 `.env.local` 与订单数据）。

## 2. 部署后端（二选一）

**A. 不想管服务器：Render 一键**（render.com → New → Blueprint → 选本仓库，`render.yaml` 已就绪）。部署后在 Environment 填收款码/商户配置与 `SITE_URL`。大陆访问速度看网络情况，回调需公网可达。

**B. 自备服务器：GitHub Actions 一键**（`.github/workflows/deploy.yml`）。在仓库 Settings → Secrets 配 `DEPLOY_HOST`、`DEPLOY_USER`、`DEPLOY_SSH_KEY`、`DEPLOY_PATH`，服务器预装 Node 20+ 与 PM2、把 `.env.local` 放好，然后手动触发该工作流即可（不覆盖 `.env.local`）。

## 3. 部署到境内服务器（推荐：阿里云 ECS）
1. 买一台 ECS（最低配即可），装 Node 20+（或用 Docker：`docker build -t mistake-box . && docker run -p 3000:3000 --env-file .env.local mistake-box`）。
2. 把项目传上去，先自检配置：`npm run check-config`（不打印密钥，只报缺失/格式问题），通过后启动：
   - Docker 一键：`docker compose up -d --build`（订单数据持久化在 `./data`）
   - 或 Node 常驻：`pm2 start server.js --name mistake-box`
   - 上线后确认：访问 `https://你的域名/api/health`，应返回 `{"ok":true,"alipay":true,"wechat":true,...}`。
3. 买域名并备案（大陆服务器 + HTTPS 必须备案），用 Nginx/Caddy 反向代理到 3000，开启 HTTPS（Caddy 可自动申请证书）。
4. 在 `.env.local` 里把 `SITE_URL` 改成 `https://你的域名`，重启服务。

## 2.5 商户号没批下来，先用个人收款码收钱（人工确认）

1. 把支付宝/微信个人收款码图片（命名 `alipay.png` / `wechat.png`）放进 `qr-source/`，运行 `npm run setup-manual`：自动生成 `qr/` 与 `.env.local` 并随机生成管理员口令（只显示一次，记好）。收款码已加入 `.gitignore`，不会进仓库。
2. 买家扫码付款后点“我已付款”，订单进入 `PENDING`；你核对到账后执行：
   `curl -X POST http://127.0.0.1:3000/api/admin/confirm -H "x-admin-token: 你的口令" -H "Content-Type: application/json" -d '{"out_trade_no":"订单号"}'`，前端 3 秒内自动发码。
3. 商户号批下来、填好自动通道配置后，人工通道自动让位，不用改代码。本地验证：`npm run manual-e2e`。

## 3. 开通支付宝
1. [支付宝开放平台](https://open.alipay.com) 注册并创建应用，签约「电脑网站支付」。
2. 拿到 AppID，生成应用私钥/公钥对，上传公钥；把私钥、支付宝公钥填入 `.env.local`。
3. 支付网关正式环境 `https://openapi.alipay.com/gateway.do`，回调地址自动为 `https://你的域名/api/notify/alipay`。

## 4. 开通微信支付
1. [微信商户平台](https://pay.weixin.qq.com) 申请商户号，绑定已认证的公众号/小程序 AppID，签约「Native 支付」。
2. 下载商户证书（apiclient_key.pem / 序列号），设置 32 位 APIv3 密钥，下载平台证书。
3. 填入 `.env.local`（私钥/证书建议用 `*_PATH` 指向文件），回调地址自动为 `https://你的域名/api/notify/wechat`。

## 5. 验证
- 付款后服务器收到回调并验签通过 → 前端 3 秒内轮询 `/api/order-status`，自动发码并激活。
- 验签不过一律不发码；订单存 `data/orders.json`（生产可换数据库，接口不变）。
- 演示激活码 `PRO-DEMO-2026` 仅供离线试用。
