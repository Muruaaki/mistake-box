// 支付签名 / 验签 / 回调解密（支付宝 RSA2 + 微信支付 API v3）
// server.js 与 test/payments.test.js 共用同一份实现，避免“测的”和“跑的”不一致。
import crypto from 'node:crypto';

// 支付宝：参数按字典序拼成 k=v&k=v，RSA-SHA256 签名（私钥签名 / 公钥验签）。
export function alipaySignableString(params) {
  return Object.keys(params)
    .filter((k) => k !== 'sign' && k !== 'sign_type' && params[k] !== '' && params[k] != null)
    .sort().map((k) => `${k}=${params[k]}`).join('&');
}
export function alipaySign(params, privateKey) {
  return crypto.createSign('RSA-SHA256').update(alipaySignableString(params)).sign(privateKey, 'base64');
}
export function verifyAlipay(params, publicKey) {
  const { sign, sign_type, ...rest } = params;
  if (!sign || sign_type !== 'RSA2') return false;
  return crypto.createVerify('RSA-SHA256').update(alipaySignableString(rest)).verify(publicKey, sign, 'base64');
}

// 微信支付：验回调 RSA 签名（内容 = timestamp\nnonce\n原始 body），并用 APIv3 密钥解密 resource。
export function verifyWechatNotify({ timestamp, nonce, raw, signature, platformCert }) {
  return crypto.createVerify('RSA-SHA256')
    .update(Buffer.concat([Buffer.from(`${timestamp}\n${nonce}\n`), raw]))
    .verify(platformCert, signature, 'base64');
}
export function decryptWechatResource(resource, apiV3Key) {
  const cipherBuf = Buffer.from(resource.ciphertext, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(apiV3Key, 'utf8'), Buffer.from(resource.nonce, 'utf8'));
  if (resource.associated_data) decipher.setAAD(Buffer.from(resource.associated_data, 'utf8'));
  decipher.setAuthTag(cipherBuf.subarray(cipherBuf.length - 16));
  return Buffer.concat([decipher.update(cipherBuf.subarray(0, cipherBuf.length - 16)), decipher.final()]).toString('utf8');
}

// 微信下单签名：POST\n/v3/pay/transactions/native\ntimestamp\nnonce\nbody
export function wechatNativeSignature({ timestamp, nonce, body, privateKey }) {
  return crypto.createSign('RSA-SHA256')
    .update(`POST\n/v3/pay/transactions/native\n${timestamp}\n${nonce}\n${body}`)
    .sign(privateKey, 'base64');
}
