'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const querystring = require('querystring');
const config = require('./config');
const { createDatabase } = require('./database');
const { PayFastProvider } = require('./paymentProviders/payfast');
const { PaymentService } = require('./paymentService');
const { createStorage, processImages } = require('./storage');

const ROOT = __dirname;
const database = createDatabase();
const storage = createStorage();
const providers = { payfast: new PayFastProvider(config.payfast) };
const payments = new PaymentService(database, providers);
const rateLimits = new Map();
const PUBLIC_FILES = new Set(['sell.html', 'style.css', 'script.js', 'Help.html']);

const securityHeaders = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob: https:; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://sandbox.payfast.co.za https://www.payfast.co.za",
    ...(config.isProduction ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload' } : {})
};

if (config.isProduction && config.payfast.allowedIps.length === 0) {
    throw new Error('PAYFAST_ALLOWED_IPS is required in production');
}
if (config.isProduction && !config.publicOrigin.startsWith('https://')) {
    throw new Error('PUBLIC_ORIGIN must use HTTPS in production');
}
if (config.isProduction && !config.adminApiToken) {
    throw new Error('ADMIN_API_TOKEN is required in production');
}
if (config.isProduction && config.trustedProxyIps.length === 0) {
    throw new Error('TRUSTED_PROXY_IPS is required in production');
}
if (config.isProduction && (!config.malwareScanUrl || !config.malwareScanApiKey)) {
    throw new Error('MALWARE_SCAN_URL and MALWARE_SCAN_API_KEY are required in production');
}
if (config.isProduction && (!config.email.apiUrl || !config.email.apiKey || !config.email.from)) {
    throw new Error('EMAIL_API_URL, EMAIL_API_KEY, and EMAIL_FROM are required in production');
}
if (config.isProduction && (
    !config.payfast.merchantId ||
    !config.payfast.merchantKey ||
    !config.payfast.passphrase ||
    !config.payfast.notifyUrl ||
    !config.payfast.returnUrl ||
    !config.payfast.cancelUrl
)) {
    throw new Error('PayFast merchant and URL configuration is required in production');
}
function sendJson(response, statusCode, value, headers = {}) {
    const body = JSON.stringify(value);
    response.writeHead(statusCode, {
        ...securityHeaders,
        ...headers,
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        'Cache-Control': 'no-store'
    });
    response.end(body);
}

function sendError(response, statusCode, code, publicMessage) {
    sendJson(response, statusCode, { error: { code, message: publicMessage } });
}

function logError(requestId, error, request) {
    console.error(JSON.stringify({
        timestamp: new Date().toISOString(),
        request_id: requestId,
        method: request.method,
        path: request.url,
        error: error.stack || String(error)
    }));
}

function createRequestId() {
    return crypto.randomBytes(12).toString('hex');
}

function readBody(request, maximumBytes = config.maxRequestBytes) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        request.on('data', (chunk) => {
            size += chunk.length;
            if (size > maximumBytes) {
                reject(new Error('REQUEST_TOO_LARGE'));
                request.destroy();
                return;
            }
            chunks.push(chunk);
        });
        request.on('end', () => resolve(Buffer.concat(chunks)));
        request.on('error', reject);
    });
}

async function readJson(request) {
    try {
        return JSON.parse((await readBody(request)).toString('utf8'));
    } catch (error) {
        if (error.message === 'REQUEST_TOO_LARGE') throw error;
        throw new Error('INVALID_JSON');
    }
}

async function parseMultipart(request) {
    const contentType = request.headers['content-type'] || '';
    const match = contentType.match(/^multipart\/form-data; boundary=(.+)$/i);
    if (!match) throw new Error('INVALID_MULTIPART');

    const boundary = Buffer.from(`--${match[1].replace(/^"|"$/g, '')}`);
    const body = await readBody(request);
    const parts = [];
    let start = body.indexOf(boundary);

    while (start !== -1) {
        start += boundary.length;
        if (body.slice(start, start + 2).toString() === '--') break;
        if (body.slice(start, start + 2).toString() === '\r\n') start += 2;

        const headerEnd = body.indexOf(Buffer.from('\r\n\r\n'), start);
        if (headerEnd === -1) throw new Error('INVALID_MULTIPART');
        const nextBoundary = body.indexOf(boundary, headerEnd + 4);
        if (nextBoundary === -1) throw new Error('INVALID_MULTIPART');

        const headers = body.slice(start, headerEnd).toString('utf8');
        const name = headers.match(/name="([^"]+)"/i)?.[1];
        const filename = headers.match(/filename="([^"]*)"/i)?.[1] || null;
        const type = headers.match(/Content-Type:\s*([^\r\n]+)/i)?.[1]?.trim().toLowerCase() || null;
        if (!name) throw new Error('INVALID_MULTIPART');
        parts.push({ name, filename, type, data: body.slice(headerEnd + 4, nextBoundary - 2) });
        start = nextBoundary;
    }
    return parts;
}

function parseCookies(request) {
    return (request.headers.cookie || '').split(';').reduce((cookies, entry) => {
        const separator = entry.indexOf('=');
        if (separator === -1) return cookies;
        try {
            cookies[entry.slice(0, separator).trim()] = decodeURIComponent(entry.slice(separator + 1).trim());
        } catch {
            cookies[entry.slice(0, separator).trim()] = '';
        }
        return cookies;
    }, {});
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
    return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}

function verifyPassword(password, stored) {
    const candidate = crypto.scryptSync(password, stored.password_salt || stored.salt, 64).toString('hex');
    const expected = stored.password_hash || stored.hash;
    return crypto.timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(expected, 'hex'));
}

function validatePassword(password) {
    const common = new Set(['passwordpassword', 'qwertyuiopasdf', 'studentbuy123']);
    return typeof password === 'string' && password.length >= 12 && password.length <= 128 && !common.has(password.toLowerCase());
}

async function isPasswordBreached(password) {
    const hash = crypto.createHash('sha1').update(password).digest('hex').toUpperCase();
    const response = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
        headers: { 'User-Agent': 'Student-Buy-Backend' },
        signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) throw new Error('PASSWORD_BREACH_CHECK_FAILED');
    const suffix = hash.slice(5);
    return (await response.text()).split('\r\n').some((line) => line.split(':')[0] === suffix);
}

function sanitizeText(value, maximumLength) {
    if (typeof value !== 'string') return '';
    return value.trim().replace(/[<>"'`]/g, '').slice(0, maximumLength);
}

function setSessionCookie(response, token) {
    const secure = config.isProduction ? '; Secure' : '';
    response.setHeader('Set-Cookie', `__Host-session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${config.sessionDays * 86400}${secure}`);
}

function clearSessionCookie(response) {
    const secure = config.isProduction ? '; Secure' : '';
    response.setHeader('Set-Cookie', `__Host-session=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0${secure}`);
}

async function createSession(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    await database.createSession({
        token_hash: crypto.createHash('sha256').update(token).digest('hex'),
        user_id: userId,
        expires_at: Date.now() + config.sessionDays * 86400000
    });
    return token;
}

async function getSession(request) {
    const token = parseCookies(request)['__Host-session'];
    if (!token) return null;
    const hash = crypto.createHash('sha256').update(token).digest('hex');
    return database.findSession(hash);
}

async function requireUser(request, response) {
    const auth = await getSession(request);
    if (!auth) {
        sendError(response, 401, 'AUTH_REQUIRED', 'Sign in is required');
        return null;
    }
    return auth.user;
}

function validateOrigin(request, response) {
    const origin = request.headers.origin;
    if (!origin) return true;
    if (origin !== config.publicOrigin) {
        sendError(response, 403, 'ORIGIN_NOT_ALLOWED', 'Request origin is not allowed');
        return false;
    }
    return true;
}

function clientIp(request) {
    if (config.isProduction) {
        const forwarded = request.headers['x-forwarded-for'];
        const remote = request.socket.remoteAddress || '';
        if (typeof forwarded === 'string' && (config.trustedProxyIps.includes('*') || config.trustedProxyIps.includes(remote))) {
            return forwarded.split(',')[0].trim();
        }
        return remote;
    }
    return request.socket.remoteAddress || 'unknown';
}

async function requireVerifiedUser(request, response) {
    const user = await requireUser(request, response);
    if (!user) return null;
    if (!user.email_verified_at) {
        sendError(response, 403, 'EMAIL_VERIFICATION_REQUIRED', 'Verify your email before using this feature.');
        return null;
    }
    return user;
}

function requireAdmin(request, response) {
    const supplied = request.headers['x-admin-token'];
    const suppliedBuffer = Buffer.from(typeof supplied === 'string' ? supplied : '');
    const expectedBuffer = Buffer.from(config.adminApiToken);
    if (!config.adminApiToken || suppliedBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(suppliedBuffer, expectedBuffer)) {
        sendError(response, 401, 'ADMIN_AUTH_REQUIRED', 'Administrator authentication is required.');
        return false;
    }
    return true;
}

function rateLimit(request, response, bucket, limit, windowMs) {
    const key = `${bucket}:${clientIp(request)}`;
    const now = Date.now();
    const entry = rateLimits.get(key);
    if (!entry || entry.reset <= now) {
        rateLimits.set(key, { count: 1, reset: now + windowMs });
        return true;
    }
    entry.count += 1;
    if (entry.count > limit) {
        response.setHeader('Retry-After', Math.ceil((entry.reset - now) / 1000));
        sendError(response, 429, 'RATE_LIMITED', 'Too many requests. Try again later.');
        return false;
    }
    return true;
}

function publicUser(user) {
    return {
        id: user.id,
        name: user.name,
        email: user.email,
        emailVerified: Boolean(user.email_verified_at)
    };
}

function getField(parts, name) {
    const part = parts.find((entry) => entry.name === name && !entry.filename);
    return part ? part.data.toString('utf8') : '';
}

function validateProduct(parts) {
    const name = sanitizeText(getField(parts, 'name'), 80);
    const category = sanitizeText(getField(parts, 'category'), 30);
    const condition = sanitizeText(getField(parts, 'condition'), 20);
    const delivery = sanitizeText(getField(parts, 'delivery'), 20);
    const description = sanitizeText(getField(parts, 'description'), 1000);
    const price = Number(getField(parts, 'price'));
    const quantity = Number(getField(parts, 'quantity'));
    const categories = new Set(['food', 'books', 'stationery', 'electronics', 'fashion', 'toiletries', 'services', 'other']);
    const conditions = new Set(['new', 'like-new', 'good', 'fair', 'used']);
    const deliveries = new Set(['collection', 'on-campus', 'local', 'shipping']);

    if (!name || !categories.has(category) || !conditions.has(condition) || !deliveries.has(delivery) || !description) {
        throw new Error('INVALID_PRODUCT');
    }
    if (!Number.isFinite(price) || price < 0 || price > 1000000) throw new Error('INVALID_PRICE');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) throw new Error('INVALID_QUANTITY');
    return { name, category, condition, delivery, description, price, quantity };
}

function getErrorResponse(error) {
    if (error.code === '23505') return [409, 'That record already exists.'];
    const publicErrors = {
        EMAIL_EXISTS: [409, 'An account already exists for this email.'],
        INVALID_CREDENTIALS: [401, 'Email or password is incorrect.'],
        INVALID_PASSWORD: [400, 'Use a 12–128 character passphrase that is not commonly used.'],
        INVALID_PRODUCT: [400, 'Complete all required product fields.'],
        INVALID_PRICE: [400, 'Price must be between R0 and R1,000,000.'],
        INVALID_QUANTITY: [400, 'Quantity must be a whole number from 1 to 10,000.'],
        UPLOAD_IMAGE_REQUIRED: [400, 'Upload at least one product image.'],
        UPLOAD_IMAGE_LIMIT: [400, 'A maximum of five images is allowed.'],
        UPLOAD_TOO_LARGE: [400, 'Each image must be no larger than 5 MB.'],
        UPLOAD_INVALID_IMAGE: [400, 'One of the uploaded images is invalid.'],
        UPLOAD_UNSUPPORTED_TYPE: [400, 'Only JPEG, PNG, and WebP images are supported.'],
        UPLOAD_INVALID_DIMENSIONS: [400, 'Image dimensions are invalid or too large.'],
        INVALID_PAYMENT_SIGNATURE: [400, 'Payment notification signature is invalid.'],
        PAYMENT_VALIDATION_FAILED: [502, 'Payment notification could not be validated.'],
        PAYMENT_AMOUNT_MISMATCH: [409, 'Payment amount does not match the order.'],
        PAYMENT_PROVIDER_NOT_FOUND: [400, 'Payment provider is not available.'],
        ORDER_NOT_FOUND: [404, 'Order not found.'],
        INSUFFICIENT_STOCK: [409, 'One or more items no longer have enough stock.'],
        REQUEST_TOO_LARGE: [413, 'Request is too large.'],
        INVALID_JSON: [400, 'Request body must be valid JSON.'],
        INVALID_MULTIPART: [400, 'Upload request is invalid.'],
        INVALID_IDEMPOTENCY_KEY: [400, 'A valid idempotency key is required.'],
        INVALID_VERIFICATION_TOKEN: [400, 'This verification link is invalid or expired.'],
        INVALID_REFUND: [400, 'Enter a valid refund amount and reason.'],
        INVALID_DISPUTE: [400, 'Enter a valid dispute reason.'],
        INVALID_DISPUTE_STATUS: [400, 'The dispute status is invalid.'],
        INVALID_REFUND_STATUS: [400, 'The refund status is invalid.'],
        REFUND_NOT_FOUND: [404, 'Refund not found.'],
        PAYMENT_NOT_FOUND: [404, 'Payment not found.'],
        PAYMENT_NOT_REFUNDABLE: [409, 'This payment is not refundable.'],
        DISPUTE_NOT_FOUND: [404, 'Dispute not found.'],
        INVALID_RESET_TOKEN: [400, 'This password reset link is invalid or expired.'],
        PASSWORD_BREACH_CHECK_FAILED: [503, 'Password security check is temporarily unavailable.'],
        PASSWORD_BREACHED: [400, 'Choose a passphrase that has not appeared in a known breach.'],
        IDEMPOTENCY_CONFLICT: [409, 'This idempotency key was already used for a different order.'],
        MALWARE_SCAN_FAILED: [502, 'The upload security scan failed.'],
        MALWARE_DETECTED: [400, 'The uploaded image was rejected by the security scan.'],
        MALWARE_SCAN_CONFIGURATION_REQUIRED: [500, 'Upload scanning is not configured.']
    };
    return publicErrors[error.message] || [500, 'An unexpected server error occurred.'];
}

async function handleApi(request, response, url, requestId) {
    const method = request.method;

    if (method === 'GET' && url.pathname === '/api/health') {
        sendJson(response, 200, { status: 'ok' });
        return;
    }

    if (method === 'GET' && url.pathname === '/api/session') {
        const auth = await getSession(request);
        sendJson(response, 200, { user: auth ? publicUser(auth.user) : null });
        return;
    }

    if (method === 'GET' && url.pathname === '/api/ready') {
        try {
            await database.healthCheck();
            sendJson(response, 200, { status: 'ready' });
        } catch (error) {
            logError(requestId, error, request);
            sendError(response, 503, 'NOT_READY', 'The service is not ready.');
        }
        return;
    }

    if (method === 'POST' && url.pathname === '/api/auth/register') {
        if (!validateOrigin(request, response) || !rateLimit(request, response, 'register', 5, 3600000)) return;
        try {
            const body = await readJson(request);
            const name = sanitizeText(body.name, 80);
            const email = sanitizeText(body.email, 254).toLowerCase();
            if (name.length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('INVALID_CREDENTIALS');
            if (!validatePassword(body.password)) throw new Error('INVALID_PASSWORD');
            if (await isPasswordBreached(body.password)) throw new Error('PASSWORD_BREACHED');
            const password = hashPassword(body.password);
            const user = await database.createUser({ name, email, password_salt: password.salt, password_hash: password.hash });
            const verificationToken = crypto.randomBytes(32).toString('hex');
            await database.createEmailVerification(
                user.id,
                crypto.createHash('sha256').update(verificationToken).digest('hex'),
                Date.now() + 86400000
            );
            await database.queueEmail({
                recipient: email,
                template: 'verify_email',
                dedupe_key: `verify_email:${user.id}`,
                payload: { verification_url: `${config.publicOrigin}/?verify=${verificationToken}` }
            });
            const token = await createSession(user.id);
            setSessionCookie(response, token);
            await database.addAuditLog({ actor_id: user.id, action: 'account_registered', entity_type: 'user', entity_id: user.id, metadata: {} });
            sendJson(response, 201, { user: publicUser(user) });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            if (status === 500) logError(requestId, error, request);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'POST' && url.pathname === '/api/auth/password-reset/request') {
        if (!validateOrigin(request, response) || !rateLimit(request, response, 'password-reset-request', 5, 3600000)) return;
        try {
            const body = await readJson(request);
            const email = sanitizeText(body.email, 254).toLowerCase();
            const user = await database.findUserByEmail(email);
            if (user) {
                const token = crypto.randomBytes(32).toString('hex');
                await database.createPasswordReset(
                    user.id,
                    crypto.createHash('sha256').update(token).digest('hex'),
                    Date.now() + 3600000
                );
                await database.queueEmail({
                    recipient: user.email,
                    template: 'password_reset',
                    dedupe_key: `password_reset:${user.id}:${Date.now()}`,
                    payload: { reset_url: `${config.publicOrigin}/?reset=${token}` }
                });
            }
            sendJson(response, 200, { success: true });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            if (status === 500) logError(requestId, error, request);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'POST' && url.pathname === '/api/auth/password-reset') {
        if (!validateOrigin(request, response) || !rateLimit(request, response, 'password-reset', 10, 3600000)) return;
        try {
            const body = await readJson(request);
            const token = typeof body.token === 'string' ? body.token : '';
            if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('INVALID_RESET_TOKEN');
            if (!validatePassword(body.password)) throw new Error('INVALID_PASSWORD');
            if (await isPasswordBreached(body.password)) throw new Error('PASSWORD_BREACHED');
            const password = hashPassword(body.password);
            await database.resetPassword(
                crypto.createHash('sha256').update(token).digest('hex'),
                password.salt,
                password.hash
            );
            sendJson(response, 200, { success: true });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'POST' && url.pathname === '/api/auth/verify-email') {
        if (!validateOrigin(request, response) || !rateLimit(request, response, 'verify-email', 10, 3600000)) return;
        try {
            const body = await readJson(request);
            const token = typeof body.token === 'string' ? body.token : '';
            if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('INVALID_VERIFICATION_TOKEN');
            const user = await database.verifyEmail(crypto.createHash('sha256').update(token).digest('hex'));
            sendJson(response, 200, { user: publicUser(user) });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'POST' && url.pathname === '/api/auth/login') {
        if (!validateOrigin(request, response) || !rateLimit(request, response, 'login', 10, 900000)) return;
        try {
            const body = await readJson(request);
            const email = sanitizeText(body.email, 254).toLowerCase();
            const user = await database.findUserByEmail(email);
            if (!user || !verifyPassword(body.password || '', user)) throw new Error('INVALID_CREDENTIALS');
            const token = await createSession(user.id);
            setSessionCookie(response, token);
            await database.addAuditLog({ actor_id: user.id, action: 'account_signed_in', entity_type: 'user', entity_id: user.id, metadata: { ip: clientIp(request) } });
            sendJson(response, 200, { user: publicUser(user) });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            if (status === 500) logError(requestId, error, request);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'POST' && url.pathname === '/api/auth/logout') {
        if (!validateOrigin(request, response)) return;
        const auth = await getSession(request);
        if (auth) await database.deleteSession(auth.session.token_hash);
        clearSessionCookie(response);
        sendJson(response, 200, { success: true });
        return;
    }

    if (method === 'GET' && url.pathname === '/api/products') {
        sendJson(response, 200, { products: await database.listProducts() });
        return;
    }

    if (method === 'POST' && url.pathname === '/api/products') {
        if (!validateOrigin(request, response) || !rateLimit(request, response, 'upload', 10, 3600000)) return;
        const user = await requireVerifiedUser(request, response);
        if (!user) return;
        try {
            const parts = await parseMultipart(request);
            const details = validateProduct(parts);
            const processed = await processImages(parts.filter((part) => part.name === 'images' && part.filename));
            const images = [];
            for (const buffer of processed) images.push(await storage.put(buffer, 'image/jpeg'));
            const product = await database.createProduct({ seller_id: user.id, ...details, images });
            await database.addAuditLog({ actor_id: user.id, action: 'product_created', entity_type: 'product', entity_id: product.id, metadata: { category: details.category } });
            sendJson(response, 201, { product: { ...product, seller_name: user.name } });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            if (status === 500) logError(requestId, error, request);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'GET' && url.pathname === '/api/cart') {
        const user = await requireUser(request, response);
        if (user) sendJson(response, 200, { items: await database.getCart(user.id) });
        return;
    }

    if (method === 'PUT' && url.pathname === '/api/cart') {
        if (!validateOrigin(request, response)) return;
        const user = await requireUser(request, response);
        if (!user) return;
        try {
            const body = await readJson(request);
            if (!Array.isArray(body.items)) throw new Error('INVALID_CART');
            const items = body.items.slice(0, 100).map((item) => ({
                product_id: sanitizeText(item.productId, 80),
                quantity: Number(item.quantity)
            })).filter((item) => item.product_id && Number.isInteger(item.quantity) && item.quantity > 0);
            await database.saveCart(user.id, items);
            sendJson(response, 200, { items });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'GET' && url.pathname === '/api/wishlist') {
        const user = await requireUser(request, response);
        if (user) sendJson(response, 200, { productIds: await database.getWishlist(user.id) });
        return;
    }

    if (method === 'PUT' && url.pathname === '/api/wishlist') {
        if (!validateOrigin(request, response)) return;
        const user = await requireUser(request, response);
        if (!user) return;
        try {
            const body = await readJson(request);
            if (!Array.isArray(body.productIds)) throw new Error('INVALID_WISHLIST');
            const ids = [...new Set(body.productIds.map((id) => sanitizeText(id, 80)).filter(Boolean))].slice(0, 100);
            await database.saveWishlist(user.id, ids);
            sendJson(response, 200, { productIds: ids });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'POST' && url.pathname === '/api/orders') {
        if (!validateOrigin(request, response) || !rateLimit(request, response, 'orders', 10, 3600000)) return;
        const user = await requireVerifiedUser(request, response);
        if (!user) return;
        try {
            const cartItems = await database.getCart(user.id);
            if (cartItems.length === 0) throw new Error('EMPTY_CART');
            const products = await database.listProducts();
            const items = cartItems.map((item) => {
                const product = products.find((entry) => entry.id === item.product_id);
                if (!product || product.quantity < item.quantity) throw new Error('INSUFFICIENT_STOCK');
                return {
                    product_id: product.id,
                    name: product.name,
                    price: Number(product.price),
                    quantity: item.quantity
                };
            });
            const idempotencyKey = request.headers['idempotency-key'];
            if (!/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey || '')) throw new Error('INVALID_IDEMPOTENCY_KEY');
            const order = await database.createPendingOrder(user.id, items, idempotencyKey);
            if (JSON.stringify(order.items) !== JSON.stringify(items)) throw new Error('IDEMPOTENCY_CONFLICT');
            const { checkout, payment } = await payments.createCheckout({
                providerName: 'payfast',
                user,
                order,
                idempotencyKey
            });
            sendJson(response, 201, {
                orderId: order.id,
                paymentId: payment.id,
                checkoutUrl: checkout.url,
                checkoutFields: checkout.fields
            });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            if (status === 500) logError(requestId, error, request);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'POST' && url.pathname === '/api/payments/payfast/notify') {
        if (!rateLimit(request, response, 'payfast-webhook', 100, 60000)) return;
        try {
            const raw = await readBody(request, 256 * 1024);
            const fields = querystring.parse(raw.toString('utf8'));
            const result = await payments.handleWebhook({
                providerName: 'payfast',
                fields,
                rawBody: raw,
                requestIp: clientIp(request)
            });
            sendJson(response, 200, result);
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            if (status === 500) logError(requestId, error, request);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'GET' && url.pathname === '/api/orders') {
        const user = await requireUser(request, response);
        if (user) sendJson(response, 200, { orders: await database.listOrders(user.id) });
        return;
    }

    if (method === 'POST' && url.pathname === '/api/orders/disputes') {
        if (!validateOrigin(request, response)) return;
        const user = await requireVerifiedUser(request, response);
        if (!user) return;
        try {
            const body = await readJson(request);
            const orderId = sanitizeText(body.orderId, 80);
            const reason = sanitizeText(body.reason, 2000);
            if (!orderId || reason.length < 10) throw new Error('INVALID_DISPUTE');
            const order = await database.findOrderById(orderId);
            if (!order || order.buyer_id !== user.id) throw new Error('ORDER_NOT_FOUND');
            const dispute = await database.createDispute({ order_id: order.id, user_id: user.id, reason });
            await database.addAuditLog({
                actor_id: user.id,
                action: 'dispute_opened',
                entity_type: 'dispute',
                entity_id: dispute.id,
                metadata: { order_id: order.id }
            });
            sendJson(response, 201, { dispute });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'POST' && url.pathname === '/api/admin/refunds') {
        if (!validateOrigin(request, response) || !requireAdmin(request, response)) return;
        try {
            const body = await readJson(request);
            const paymentId = sanitizeText(body.paymentId, 80);
            const amount = Number(body.amount);
            const reason = sanitizeText(body.reason, 1000);
            if (!paymentId || !Number.isFinite(amount) || amount <= 0 || reason.length < 10) throw new Error('INVALID_REFUND');
            const payment = await database.findPaymentById(paymentId);
            if (!payment || payment.status !== 'paid') throw new Error('PAYMENT_NOT_REFUNDABLE');
            const order = await database.findOrderById(payment.order_id);
            if (!order || amount > Number(order.total)) throw new Error('INVALID_REFUND');
            const refund = await database.createRefund({ payment_id: payment.id, amount, reason, requested_by: null });
            await database.addAuditLog({
                actor_id: null,
                action: 'refund_requested',
                entity_type: 'refund',
                entity_id: refund.id,
                metadata: { payment_id: payment.id, amount }
            });
            sendJson(response, 201, {
                refund,
                note: 'Refund is recorded for manual provider processing. Do not mark it completed until the provider confirms it.'
            });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'PATCH' && url.pathname.startsWith('/api/admin/refunds/')) {
        if (!validateOrigin(request, response) || !requireAdmin(request, response)) return;
        try {
            const id = url.pathname.split('/').pop();
            const body = await readJson(request);
            const status = sanitizeText(body.status, 30);
            const providerReference = sanitizeText(body.providerReference, 255);
            if (!['processing', 'completed', 'failed', 'cancelled'].includes(status)) throw new Error('INVALID_REFUND_STATUS');
            const refund = await database.updateRefund(id, status, providerReference);
            if (!refund) throw new Error('REFUND_NOT_FOUND');
            if (status === 'completed') {
                const payment = await database.findPaymentById(refund.payment_id);
                if (!payment) throw new Error('PAYMENT_NOT_FOUND');
                await database.updatePaymentStatus(payment.id, 'refunded', {
                    transaction_id: providerReference || payment.transaction_id,
                    metadata: { refund_id: refund.id, completed_at: new Date().toISOString() }
                });
            }
            await database.addAuditLog({
                actor_id: null,
                action: 'refund_updated',
                entity_type: 'refund',
                entity_id: refund.id,
                metadata: { status, provider_reference: providerReference }
            });
            sendJson(response, 200, { refund });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            sendError(response, status, error.message, message);
        }
        return;
    }

    if (method === 'PATCH' && url.pathname.startsWith('/api/admin/disputes/')) {
        if (!validateOrigin(request, response) || !requireAdmin(request, response)) return;
        try {
            const id = url.pathname.split('/').pop();
            const body = await readJson(request);
            const status = sanitizeText(body.status, 30);
            const resolution = sanitizeText(body.resolution, 2000);
            if (!['under_review', 'resolved', 'rejected'].includes(status)) throw new Error('INVALID_DISPUTE_STATUS');
            const dispute = await database.updateDispute(id, status, resolution);
            if (!dispute) throw new Error('DISPUTE_NOT_FOUND');
            await database.addAuditLog({
                actor_id: null,
                action: 'dispute_updated',
                entity_type: 'dispute',
                entity_id: id,
                metadata: { status }
            });
            sendJson(response, 200, { dispute });
        } catch (error) {
            const [status, message] = getErrorResponse(error);
            sendError(response, status, error.message, message);
        }
        return;
    }

    sendError(response, 404, 'NOT_FOUND', 'Route not found.');
}

function contentType(filePath) {
    const types = {
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.jpg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
        '.pdf': 'application/pdf',
        '.ttf': 'font/ttf'
    };
    return types[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

async function serveStatic(request, response, url) {
    const relativePath = url.pathname === '/' ? 'sell.html' : decodeURIComponent(url.pathname.slice(1));
    if (!PUBLIC_FILES.has(relativePath) && !relativePath.startsWith('images/') && !relativePath.startsWith('products/') && !relativePath.startsWith('Simages/') && !relativePath.startsWith('uploads/') && path.extname(relativePath).toLowerCase() !== '.pdf') {
        sendError(response, 404, 'NOT_FOUND', 'File not found.');
        return;
    }
    const filePath = path.resolve(ROOT, relativePath);
    if (!filePath.startsWith(`${ROOT}${path.sep}`)) {
        sendError(response, 403, 'FORBIDDEN', 'Access denied.');
        return;
    }
    try {
        const contents = await fs.promises.readFile(filePath);
        response.writeHead(200, {
            ...securityHeaders,
            'Content-Type': contentType(filePath),
            'Content-Length': contents.length,
            'Cache-Control': relativePath.startsWith('uploads/') ? 'public, max-age=86400' : 'no-cache'
        });
        response.end(contents);
    } catch (error) {
        if (error.code === 'ENOENT') sendError(response, 404, 'NOT_FOUND', 'File not found.');
        else {
            logError('static', error, request);
            sendError(response, 500, 'INTERNAL_ERROR', 'Unable to load the requested file.');
        }
    }
}

const server = http.createServer(async (request, response) => {
    const requestId = createRequestId();
    response.setHeader('X-Request-ID', requestId);
    const url = new URL(request.url, config.publicOrigin);

    try {
        if (url.pathname.startsWith('/api/')) {
            await handleApi(request, response, url, requestId);
            return;
        }
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            sendError(response, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed.');
            return;
        }
        await serveStatic(request, response, url);
    } catch (error) {
        logError(requestId, error, request);
        sendError(response, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
    }
});

server.listen(config.port, () => {
    console.log(`Student Buy server listening on port ${config.port}`);
});

async function shutdown(signal) {
    console.log(JSON.stringify({ timestamp: new Date().toISOString(), event: 'shutdown', signal }));
    server.close(async () => {
        if (typeof database.close === 'function') await database.close();
        process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
