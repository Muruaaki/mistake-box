// 支付验签往返测试：用本地生成的密钥证明签名/验签/解密逻辑正确（不连真实网关）。
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { alipaySign, verifyAlipay, verifyWechatNotify, decryptWechatResource } from '../payments.js';

const gen = () => crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (key) => key.export({ type: 'pkcs8', format: 'pem' });
const pubPem = (key) => key.export({ type: 'spki', format: 'pem' });

describe('支付宝 RSA2', () => {
  const { publicKey, privateKey } = gen();
  const params = { app_id: '2021000000000000', method: 'alipay.trade.page.pay', sign_type: 'RSA2', timestamp: '2026-12-29 20:00:00', total_amount: '29.00' };
  it('签名后能验签通过', () => {
    const sign = alipaySign(params, pem(privateKey));
    assert.equal(verifyAlipay({ ...params, sign }, pubPem(publicKey)), true);
  });
  it('篡改金额后验签失败', () => {
    const sign = alipaySign(params, pem(privateKey));
    assert.equal(verifyAlipay({ ...params, total_amount: '1.00', sign }, pubPem(publicKey)), false);
  });
});

describe('微信支付回调', () => {
  const platform = gen();
  const apiKey = '0123456789abcdef0123456789abcdef'; // 测试用 32 位
  const nonce = 'nonce123';
  const plain = JSON.stringify({ trade_state: 'SUCCESS', out_trade_no: 'MB123', amount: { total: 2900 } });
  const encNonce = 'testnonce12345'; // 微信 nonce 是字符串，两端必须用同一编码
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(apiKey, 'utf8'), Buffer.from(encNonce, 'utf8'));
  cipher.setAAD(Buffer.from('transaction', 'utf8'));
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  const raw = Buffer.from(JSON.stringify({ resource: { algorithm: 'AEAD_AES_256_GCM', ciphertext: ct.toString('base64'), associated_data: 'transaction', nonce: encNonce } }));
  const timestamp = '1700000000';
  const signature = crypto.createSign('RSA-SHA256').update(Buffer.concat([Buffer.from(`${timestamp}\n${nonce}\n`), raw])).sign(pem(platform.privateKey), 'base64');

  it('平台证书验签通过并解密出 SUCCESS 订单', () => {
    assert.equal(verifyWechatNotify({ timestamp, nonce, raw, signature, platformCert: pubPem(platform.publicKey) }), true);
    const payload = JSON.parse(decryptWechatResource(JSON.parse(raw.toString()).resource, apiKey));
    assert.equal(payload.trade_state, 'SUCCESS');
    assert.equal(payload.out_trade_no, 'MB123');
  });
  it('错误签名验签失败', () => {
    assert.equal(verifyWechatNotify({ timestamp, nonce, raw, signature: 'bad', platformCert: pubPem(platform.publicKey) }), false);
  });
});
