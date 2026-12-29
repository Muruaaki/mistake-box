# 正式版收款开通清单（从零、只有个人账号的情况）

> 先说实话：支付宝「电脑网站支付」和微信「Native 支付」签约通常要求**营业执照主体**（个体工商户即可，不一定非要公司）。只有个人支付宝/微信账号直接申请，多数情况下会被退回。所以顺序是：先办主体 → 再办两个商户号 → 再部署 Render → 填密钥验证。任一步卡住告诉我，我帮你看报错。

## 第 0 步：办个体工商户（约 1 天，多数城市可网上办）

- 渠道：当地政务服务网 / 市场监管局「个体工商户网上登记」，或支付宝/微信里的政务服务入口。
- 需要：身份证、经营场所（可用住宅地址，视城市政策）、起名（建议与错题盒相关，如「XX 错题盒信息服务」）。
- 办下来后：拿到营业执照（电子版即可），记住统一社会信用代码、经营者姓名、注册地址。
- 顺带开一个银行结算账户（个体户对公/结算账户，微信收款要用；支付宝可先用经营者个人结算卡）。

## 第 1 步：支付宝

1. 打开 https://open.alipay.com ，用支付宝账号登录（用经营者本人账号）。
2. 创建应用：选「Web 应用」/「网页 & 小程序」，填写应用名称、回调地址先填 `https://<你的 Render 域名>/api/notify/alipay`（还没部署时可先留空，部署完补）。
3. 在应用详情里申请并签约产品「电脑网站支付」。
4. 生成密钥对：用支付宝官方密钥工具（或 OpenSSL 生成 RSA2048），把**公钥**上传到开放平台，**私钥只保存在你电脑上**。
5. 记下：AppID、支付宝公钥（在开放平台「应用公钥」里能看到）。私钥不要发到聊天里。

## 第 2 步：微信支付

1. 先注册一个公众号或小程序（mp.weixin.qq.com），主体选刚办的个体工商户，认证（个体户免年审费的政策以平台提示为准）。
2. 打开 https://pay.weixin.qq.com 申请商户号：主体选个体工商户，上传营业执照、法人身份证、结算账户信息。
3. 商户号通过后，在商户平台把第 1 步的 AppID 绑定到商户号，并签约产品「Native 支付」。
4. 在商户平台下载商户证书 `apiclient_key.pem`（私钥，保密），记下商户证书序列号 `WECHAT_MCH_SERIAL`。
5. 设置 APIv3 密钥（自己设一个 32 位字符串，记好）；下载平台证书 `wechatpay.pem`（回调验签用）。
6. 记下：商户号 `WECHAT_MCH_ID`、AppID `WECHAT_APP_ID`。

## 第 3 步：部署 Render

1. 打开 https://render.com 注册（可用 GitHub 账号登录）。
2. Dashboard → New → Web Service / Blueprint → 连接 GitHub 仓库 `Muruaaki/mistake-box` → 用 `render.yaml` 创建。
3. 创建后在 Service 的 **Environment** 里填入（私钥/证书一律只填这里，不要写进代码或聊天）：

   | Render 变量 | 填什么 |
   |---|---|
   | `SITE_URL` | Render 分配的 `https://mistake-box.onrender.com`（或你绑的域名） |
   | `ALIPAY_APP_ID` | 第 1 步的 AppID |
   | `ALIPAY_PRIVATE_KEY` | 支付宝应用私钥（完整 PEM 文本） |
   | `ALIPAY_PUBLIC_KEY` | 支付宝公钥（完整 PEM 文本） |
   | `WECHAT_MCH_ID` | 商户号 |
   | `WECHAT_APP_ID` | 公众号/小程序 AppID |
   | `WECHAT_API_V3_KEY` | 32 位 APIv3 密钥 |
   | `WECHAT_PRIVATE_KEY` | `apiclient_key.pem` 完整内容 |
   | `WECHAT_MCH_SERIAL` | 商户证书序列号 |
   | `WECHAT_PLATFORM_CERT` | `wechatpay.pem` 完整内容 |

4. 保存后 Render 会自动重新部署。打开 `https://mistake-box.onrender.com/api/health`，应看到 `"alipay":true,"wechat":true`。
5. 打开 `https://mistake-box.onrender.com/mistake-box.html`，选支付宝或微信点购买，用真机扫码付 ¥29，付款后 3 秒内应自动发码并激活。

## 注意事项

- 私钥、APIv3 密钥、证书一律只进 Render Environment（或本地 `.env.local`），不要发到聊天、不要提交到 GitHub。
- 免费 Render 实例会休眠，首次访问要等十几秒；支付回调若超时，唤醒后订单仍在 `data/orders.json`，可用 `/api/order-status` 查。
- 商户号还没批下来时，可以先用个人收款码人工确认模式顶上（见 DEPLOY.md 第 2.5 节），批下来填自动通道配置后自动切换。
