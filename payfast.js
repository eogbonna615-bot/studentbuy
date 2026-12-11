'use strict';

const crypto = require('crypto');
const querystring = require('querystring');

function encode(value) {
    return encodeURIComponent(String(value)).replace(/%20/g, '+');
}

function signaturePayload(fields, passphrase) {
    const ordered = Object.keys(fields)
        .filter((key) => key !== 'signature')
        .sort()
        .map((key) => `${key}=${encode(fields[key])}`)
        .join('&');
    return passphrase ? `${ordered}&passphrase=${encode(passphrase)}` : ordered;
}

function createSignature(fields, passphrase) {
    return crypto.createHash('md5').update(signaturePayload(fields, passphrase)).digest('hex');
}

function ipv4ToNumber(ip) {
    const parts = ip.replace(/^::ffff:/, '').split('.').map(Number);
    if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return null;
    return parts.reduce((value, part) => (value * 256) + part, 0) >>> 0;
}

function ipIsAllowed(ip, allowlist) {
    const ipNumber = ipv4ToNumber(ip);
    if (ipNumber === null) return false;

    return allowlist.some((entry) => {
        if (!entry.includes('/')) return ipv4ToNumber(entry) === ipNumber;
        const [network, prefixText] = entry.split('/');
        const networkNumber = ipv4ToNumber(network);
        const prefix = Number(prefixText);
        if (networkNumber === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
        const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
        return (ipNumber & mask) === (networkNumber & mask);
    });
}

class PayFastProvider {
    constructor(config) {
        this.name = 'payfast';
        this.config = config;
        this.checkoutUrl = config.sandbox
            ? 'https://sandbox.payfast.co.za/eng/process'
            : 'https://www.payfast.co.za/eng/process';
        this.validateUrl = config.sandbox
            ? 'https://sandbox.payfast.co.za/eng/query/validate'
            : 'https://www.payfast.co.za/eng/query/validate';
    }

    createCheckout({ order, buyer, idempotencyKey }) {
        if (!this.config.merchantId || !this.config.merchantKey || !this.config.notifyUrl) {
            throw new Error('PayFast is not configured');
        }

        const fields = {
            merchant_id: this.config.merchantId,
            merchant_key: this.config.merchantKey,
            return_url: this.config.returnUrl,
            cancel_url: this.config.cancelUrl,
            notify_url: this.config.notifyUrl,
            name_first: buyer.name.split(/\s+/)[0],
            name_last: buyer.name.split(/\s+/).slice(1).join(' ') || buyer.name,
            email_address: buyer.email,
            m_payment_id: order.id,
            amount: Number(order.total).toFixed(2),
            item_name: `Student Buy order ${order.id}`,
            item_description: `${order.items.length} item(s)`,
            custom_str1: idempotencyKey,
            payment_method: 'cc'
        };
        fields.signature = createSignature(fields, this.config.passphrase);
        return { url: this.checkoutUrl, fields };
    }

    verifySignature(fields) {
        if (!fields.signature) return false;
        if (fields.merchant_id !== this.config.merchantId || fields.merchant_key !== this.config.merchantKey) return false;
        const expected = createSignature(fields, this.config.passphrase);
        const supplied = Buffer.from(fields.signature);
        const actual = Buffer.from(expected);
        return supplied.length === actual.length && crypto.timingSafeEqual(supplied, actual);
    }

    async validateNotification(fields, rawBody, requestIp) {
        if (this.config.allowedIps.length > 0 && !ipIsAllowed(requestIp, this.config.allowedIps)) {
            return false;
        }
        const body = querystring.stringify(fields);
        const response = await fetch(this.validateUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body
        });
        return response.ok && (await response.text()).trim() === 'VALID';
    }

    normalizeStatus(status) {
        const statuses = {
            COMPLETE: 'paid',
            CANCELLED: 'cancelled',
            FAILED: 'failed',
            PENDING: 'pending',
            REFUNDED: 'refunded'
        };
        return statuses[String(status).toUpperCase()] || 'failed';
    }
}

module.exports = { PayFastProvider, ipIsAllowed };
