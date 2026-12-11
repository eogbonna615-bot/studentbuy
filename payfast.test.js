'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PayFastProvider, ipIsAllowed } = require('../paymentProviders/payfast');

const provider = new PayFastProvider({
    merchantId: '10000100',
    merchantKey: '46f0cd694581a',
    passphrase: 'test-passphrase',
    sandbox: true,
    notifyUrl: 'https://example.com/api/payments/payfast/notify',
    returnUrl: 'https://example.com/#orders',
    cancelUrl: 'https://example.com/#product-upload',
    allowedIps: ['127.0.0.1']
});

test('creates a signed hosted checkout request', () => {
    const checkout = provider.createCheckout({
        order: {
            id: 'order_test',
            total: 125,
            items: [{ product_id: 'product_test', quantity: 1 }]
        },
        buyer: { name: 'Test Seller', email: 'seller@example.com' },
        idempotencyKey: 'idempotency_key_123'
    });

    assert.equal(checkout.url, 'https://sandbox.payfast.co.za/eng/process');
    assert.equal(checkout.fields.m_payment_id, 'order_test');
    assert.equal(checkout.fields.amount, '125.00');
    assert.equal(checkout.fields.signature.length, 32);
    assert.equal(provider.verifySignature(checkout.fields), true);
});

test('rejects altered payment notifications', () => {
    const checkout = provider.createCheckout({
        order: {
            id: 'order_test',
            total: 125,
            items: [{ product_id: 'product_test', quantity: 1 }]
        },
        buyer: { name: 'Test Seller', email: 'seller@example.com' },
        idempotencyKey: 'idempotency_key_123'
    });
    const altered = { ...checkout.fields, amount: '1.00' };
    assert.equal(provider.verifySignature(altered), false);
});

test('rejects a notification from another merchant', () => {
    const checkout = provider.createCheckout({
        order: {
            id: 'order_test',
            total: 125,
            items: [{ product_id: 'product_test', quantity: 1 }]
        },
        buyer: { name: 'Test Seller', email: 'seller@example.com' },
        idempotencyKey: 'idempotency_key_123'
    });
    const altered = { ...checkout.fields, merchant_id: 'different' };
    assert.equal(provider.verifySignature(altered), false);
});

test('accepts official PayFast CIDR ranges and rejects unrelated addresses', () => {
    const allowed = ['197.97.145.144/28', '41.74.179.192/27', '102.216.36.0/28', '102.216.36.128/28', '144.126.193.139'];
    assert.equal(ipIsAllowed('197.97.145.159', allowed), true);
    assert.equal(ipIsAllowed('41.74.179.223', allowed), true);
    assert.equal(ipIsAllowed('102.216.36.143', allowed), true);
    assert.equal(ipIsAllowed('144.126.193.139', allowed), true);
    assert.equal(ipIsAllowed('8.8.8.8', allowed), false);
});
