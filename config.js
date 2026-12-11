'use strict';

const required = (name) => {
    const value = process.env[name];
    if (!value) throw new Error(`Missing required environment variable: ${name}`);
    return value;
};

const isProduction = process.env.NODE_ENV === 'production';

module.exports = {
    isProduction,
    port: Number(process.env.PORT) || 3000,
    publicOrigin: process.env.PUBLIC_ORIGIN || 'http://localhost:3000',
    databaseUrl: process.env.DATABASE_URL || '',
    sessionDays: Number(process.env.SESSION_DAYS) || 7,
    maxRequestBytes: Number(process.env.MAX_REQUEST_BYTES) || 12 * 1024 * 1024,
    adminApiToken: process.env.ADMIN_API_TOKEN || '',
    trustedProxyIps: (process.env.TRUSTED_PROXY_IPS || '').split(',').map((value) => value.trim()).filter(Boolean),
    malwareScanUrl: process.env.MALWARE_SCAN_URL || '',
    malwareScanApiKey: process.env.MALWARE_SCAN_API_KEY || '',
    email: {
        apiUrl: process.env.EMAIL_API_URL || '',
        apiKey: process.env.EMAIL_API_KEY || '',
        from: process.env.EMAIL_FROM || ''
    },
    payfast: {
        merchantId: process.env.PAYFAST_MERCHANT_ID || '',
        merchantKey: process.env.PAYFAST_MERCHANT_KEY || '',
        passphrase: process.env.PAYFAST_PASSPHRASE || '',
        sandbox: process.env.PAYFAST_SANDBOX !== 'false',
        allowedIps: (process.env.PAYFAST_ALLOWED_IPS || '').split(',').map((value) => value.trim()).filter(Boolean),
        notifyUrl: process.env.PAYFAST_NOTIFY_URL || '',
        returnUrl: process.env.PAYFAST_RETURN_URL || '',
        cancelUrl: process.env.PAYFAST_CANCEL_URL || ''
    },
    storage: {
        bucket: process.env.OBJECT_STORAGE_BUCKET || '',
        region: process.env.OBJECT_STORAGE_REGION || 'us-east-1',
        endpoint: process.env.OBJECT_STORAGE_ENDPOINT || '',
        accessKeyId: process.env.OBJECT_STORAGE_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.OBJECT_STORAGE_SECRET_ACCESS_KEY || '',
        publicBaseUrl: process.env.OBJECT_STORAGE_PUBLIC_BASE_URL || ''
    },
    required
};
