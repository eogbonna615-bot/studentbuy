'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');
const config = require('./config');

const dataFile = path.join(__dirname, 'data', 'database.json');

function createId(prefix) {
    return `${prefix}_${crypto.randomBytes(12).toString('hex')}`;
}

function now() {
    return new Date().toISOString();
}

class JsonDatabase {
    constructor() {
        fs.mkdirSync(path.dirname(dataFile), { recursive: true });
        this.data = this.load();
    }

    load() {
        try {
            const stored = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
            return {
                users: [],
                sessions: [],
                products: [],
                carts: {},
                wishlists: {},
                orders: [],
                payments: [],
                auditLogs: [],
                emailOutbox: [],
                emailVerificationTokens: [],
                passwordResetTokens: [],
                refunds: [],
                disputes: [],
                ...stored
            };
        } catch (error) {
            if (error.code !== 'ENOENT') throw error;
            const initial = {
                users: [],
                sessions: [],
                products: [],
                carts: {},
                wishlists: {},
                orders: [],
                payments: [],
                auditLogs: [],
                emailOutbox: [],
                emailVerificationTokens: [],
                passwordResetTokens: [],
                refunds: [],
                disputes: []
            };
            fs.writeFileSync(dataFile, JSON.stringify(initial, null, 2));
            return initial;
        }
    }

    write() {
        const temporary = `${dataFile}.tmp`;
        fs.writeFileSync(temporary, JSON.stringify(this.data, null, 2));
        fs.renameSync(temporary, dataFile);
    }

    async createUser(user) {
        if (this.data.users.some((entry) => entry.email === user.email)) throw new Error('EMAIL_EXISTS');
        const record = { id: createId('user'), created_at: now(), ...user };
        this.data.users.push(record);
        this.write();
        return record;
    }

    async createEmailVerification(userId, tokenHash, expiresAt) {
        const record = { id: createId('verification'), user_id: userId, token_hash: tokenHash, expires_at: expiresAt, created_at: now() };
        this.data.emailVerificationTokens.push(record);
        this.write();
        return record;
    }

    async createPasswordReset(userId, tokenHash, expiresAt) {
        const record = { id: createId('password-reset'), user_id: userId, token_hash: tokenHash, expires_at: expiresAt, created_at: now() };
        this.data.passwordResetTokens.push(record);
        this.write();
        return record;
    }

    async resetPassword(tokenHash, passwordSalt, passwordHash) {
        const token = this.data.passwordResetTokens.find((entry) => entry.token_hash === tokenHash && !entry.used_at && entry.expires_at > Date.now());
        if (!token) throw new Error('INVALID_RESET_TOKEN');
        const user = this.data.users.find((entry) => entry.id === token.user_id);
        if (!user) throw new Error('USER_NOT_FOUND');
        token.used_at = now();
        user.password_salt = passwordSalt;
        user.password_hash = passwordHash;
        user.updated_at = now();
        this.data.sessions = this.data.sessions.filter((entry) => entry.user_id !== user.id);
        this.write();
        return user;
    }

    async verifyEmail(tokenHash) {
        const token = this.data.emailVerificationTokens.find((entry) => entry.token_hash === tokenHash && !entry.used_at && entry.expires_at > Date.now());
        if (!token) throw new Error('INVALID_VERIFICATION_TOKEN');
        const user = this.data.users.find((entry) => entry.id === token.user_id);
        if (!user) throw new Error('USER_NOT_FOUND');
        token.used_at = now();
        user.email_verified_at = now();
        this.write();
        return user;
    }

    async findUserByEmail(email) {
        return this.data.users.find((entry) => entry.email === email) || null;
    }

    async findUserById(id) {
        return this.data.users.find((entry) => entry.id === id) || null;
    }

    async healthCheck() {
        return true;
    }

    async createSession(session) {
        const record = { id: createId('session'), created_at: now(), ...session };
        this.data.sessions.push(record);
        this.write();
        return record;
    }

    async findSession(tokenHash) {
        const session = this.data.sessions.find((entry) => entry.token_hash === tokenHash);
        if (!session || session.expires_at <= Date.now()) return null;
        const user = this.data.users.find((entry) => entry.id === session.user_id);
        return user ? { session, user } : null;
    }

    async deleteSession(tokenHash) {
        this.data.sessions = this.data.sessions.filter((entry) => entry.token_hash !== tokenHash);
        this.write();
    }

    async listProducts() {
        return this.data.products.map((product) => ({
            ...product,
            seller_name: this.data.users.find((user) => user.id === product.seller_id)?.name || 'Seller'
        }));
    }

    async createProduct(product) {
        const record = { id: createId('product'), created_at: now(), status: 'active', ...product };
        this.data.products.push(record);
        this.write();
        return record;
    }

    async getCart(userId) {
        return this.data.carts[userId] || [];
    }

    async saveCart(userId, items) {
        this.data.carts[userId] = items;
        this.write();
    }

    async getWishlist(userId) {
        return this.data.wishlists[userId] || [];
    }

    async saveWishlist(userId, productIds) {
        this.data.wishlists[userId] = productIds;
        this.write();
    }

    async createPendingOrder(userId, items, idempotencyKey) {
        const existing = this.data.orders.find((entry) => entry.idempotency_key === idempotencyKey);
        if (existing) return existing;

        const order = {
            id: createId('order'),
            buyer_id: userId,
            items,
            total: items.reduce((sum, item) => sum + item.price * item.quantity, 0),
            status: 'pending_payment',
            idempotency_key: idempotencyKey,
            created_at: now(),
            updated_at: now()
        };
        this.data.orders.push(order);
        this.write();
        return order;
    }

    async findOrderById(orderId) {
        return this.data.orders.find((entry) => entry.id === orderId) || null;
    }

    async findOrderByIdempotencyKey(key) {
        return this.data.orders.find((entry) => entry.idempotency_key === key) || null;
    }

    async createPayment(payment) {
        const record = { id: createId('payment'), created_at: now(), updated_at: now(), ...payment };
        this.data.payments.push(record);
        this.write();
        return record;
    }

    async findPaymentByProviderReference(provider, reference) {
        return this.data.payments.find((entry) => entry.provider === provider && entry.provider_reference === reference) || null;
    }

    async findPaymentByOrderId(orderId) {
        return this.data.payments.find((entry) => entry.order_id === orderId) || null;
    }

    async findPaymentById(id) {
        return this.data.payments.find((entry) => entry.id === id) || null;
    }

    async updatePaymentStatus(id, status, details) {
        const payment = this.data.payments.find((entry) => entry.id === id);
        if (!payment) throw new Error('Payment not found');
        Object.assign(payment, details, {
            status,
            ...(status === 'paid' ? { paid_at: now() } : {}),
            ...(status === 'failed' ? { failed_at: now() } : {}),
            ...(status === 'refunded' ? { refunded_at: now() } : {}),
            ...(status === 'cancelled' ? { cancelled_at: now() } : {}),
            updated_at: now()
        });
        this.write();
        return payment;
    }

    async completePaidOrder(orderId, paymentId) {
        const order = this.data.orders.find((entry) => entry.id === orderId);
        if (!order || order.status === 'paid') return order;
        for (const item of order.items) {
            const product = this.data.products.find((entry) => entry.id === item.product_id);
            if (!product || product.quantity < item.quantity) throw new Error('INSUFFICIENT_STOCK');
            product.quantity -= item.quantity;
        }
        order.status = 'paid';
        order.payment_id = paymentId;
        order.paid_at = now();
        order.updated_at = now();
        this.data.carts[order.buyer_id] = [];
        this.write();
        return order;
    }

    async listOrders(userId) {
        return this.data.orders.filter((entry) => entry.buyer_id === userId).map((order) => {
            const payment = this.data.payments.find((entry) => entry.id === order.payment_id);
            return {
                ...order,
                payment_status: payment?.status || 'pending',
                transaction_id: payment?.transaction_id || null
            };
        });
    }

    async addAuditLog(log) {
        this.data.auditLogs.push({ id: createId('audit'), created_at: now(), ...log });
        this.write();
    }

    async queueEmail(email) {
        if (email.dedupe_key && this.data.emailOutbox.some((entry) => entry.dedupe_key === email.dedupe_key)) return;
        this.data.emailOutbox.push({ id: createId('email'), status: 'pending', attempts: 0, created_at: now(), ...email });
        this.write();
    }

    async claimPendingEmails(limit = 10) {
        const pending = this.data.emailOutbox.filter((entry) => entry.status === 'pending').slice(0, limit);
        pending.forEach((entry) => {
            entry.status = 'processing';
            entry.attempts += 1;
        });
        this.write();
        return pending;
    }

    async markEmailSent(id) {
        const email = this.data.emailOutbox.find((entry) => entry.id === id);
        if (email) {
            email.status = 'sent';
            email.sent_at = now();
            this.write();
        }
    }

    async markEmailFailed(id, errorMessage) {
        const email = this.data.emailOutbox.find((entry) => entry.id === id);
        if (email) {
            email.status = email.attempts >= 5 ? 'failed' : 'pending';
            email.last_error = errorMessage;
            this.write();
        }
    }

    async createRefund(refund) {
        const record = {
            id: createId('refund'),
            status: 'requested',
            requested_at: now(),
            updated_at: now(),
            ...refund
        };
        this.data.refunds.push(record);
        this.write();
        return record;
    }

    async updateRefund(id, status, providerReference) {
        const refund = this.data.refunds.find((entry) => entry.id === id);
        if (!refund) return null;
        Object.assign(refund, {
            status,
            provider_reference: providerReference,
            ...(status === 'completed' ? { completed_at: now() } : {}),
            updated_at: now()
        });
        this.write();
        if (status === 'completed') {
            const payment = this.data.payments.find((entry) => entry.id === refund.payment_id);
            const order = payment && this.data.orders.find((entry) => entry.id === payment.order_id);
            if (order && Number(refund.amount) >= Number(order.total)) {
                order.status = 'refunded';
                order.updated_at = now();
                this.write();
            }
        }
        return refund;
    }

    async createDispute(dispute) {
        const record = {
            id: createId('dispute'),
            status: 'open',
            opened_at: now(),
            updated_at: now(),
            ...dispute
        };
        this.data.disputes.push(record);
        this.write();
        return record;
    }

    async updateDispute(id, status, resolution) {
        const dispute = this.data.disputes.find((entry) => entry.id === id);
        if (!dispute) return null;
        Object.assign(dispute, {
            status,
            resolution,
            ...(status === 'resolved' || status === 'rejected' ? { closed_at: now() } : {}),
            updated_at: now()
        });
        this.write();
        return dispute;
    }
}

class PostgresDatabase {
    constructor() {
        this.pool = new Pool({
            connectionString: config.databaseUrl,
            ssl: config.isProduction ? { rejectUnauthorized: true } : false,
            max: 20,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 5000
        });
    }

    async createUser(user) {
        const result = await this.pool.query(
            `INSERT INTO users (name, email, password_salt, password_hash)
             VALUES ($1, $2, $3, $4) RETURNING id, name, email, created_at`,
            [user.name, user.email, user.password_salt, user.password_hash]
        );
        return result.rows[0];
    }

    async createEmailVerification(userId, tokenHash, expiresAt) {
        const result = await this.pool.query(
            `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
             VALUES ($1, $2, $3) RETURNING *`,
            [userId, tokenHash, new Date(expiresAt)]
        );
        return result.rows[0];
    }

    async createPasswordReset(userId, tokenHash, expiresAt) {
        const result = await this.pool.query(
            `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
             VALUES ($1, $2, $3) RETURNING *`,
            [userId, tokenHash, new Date(expiresAt)]
        );
        return result.rows[0];
    }

    async resetPassword(tokenHash, passwordSalt, passwordHash) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const tokenResult = await client.query(
                `SELECT * FROM password_reset_tokens
                 WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
                 FOR UPDATE`,
                [tokenHash]
            );
            const token = tokenResult.rows[0];
            if (!token) throw new Error('INVALID_RESET_TOKEN');
            await client.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [token.id]);
            await client.query(
                `UPDATE users SET password_salt = $2, password_hash = $3, updated_at = NOW()
                 WHERE id = $1`,
                [token.user_id, passwordSalt, passwordHash]
            );
            await client.query('DELETE FROM sessions WHERE user_id = $1', [token.user_id]);
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async verifyEmail(tokenHash) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const tokenResult = await client.query(
                `SELECT * FROM email_verification_tokens
                 WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()
                 FOR UPDATE`,
                [tokenHash]
            );
            const token = tokenResult.rows[0];
            if (!token) throw new Error('INVALID_VERIFICATION_TOKEN');
            await client.query('UPDATE email_verification_tokens SET used_at = NOW() WHERE id = $1', [token.id]);
            const userResult = await client.query(
                `UPDATE users SET email_verified_at = NOW(), updated_at = NOW()
                 WHERE id = $1 RETURNING id, name, email, email_verified_at`,
                [token.user_id]
            );
            await client.query('COMMIT');
            return userResult.rows[0];
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async findUserByEmail(email) {
        const result = await this.pool.query('SELECT * FROM users WHERE email = $1', [email]);
        return result.rows[0] || null;
    }

    async findUserById(id) {
        const result = await this.pool.query('SELECT id, name, email FROM users WHERE id = $1', [id]);
        return result.rows[0] || null;
    }

    async healthCheck() {
        await this.pool.query('SELECT 1');
    }

    async createSession(session) {
        const result = await this.pool.query(
            `INSERT INTO sessions (token_hash, user_id, expires_at)
             VALUES ($1, $2, $3) RETURNING *`,
            [session.token_hash, session.user_id, new Date(session.expires_at)]
        );
        return result.rows[0];
    }

    async findSession(tokenHash) {
        const result = await this.pool.query(
            `SELECT s.*, u.id AS user_id, u.name, u.email, u.email_verified_at
             FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
            [tokenHash]
        );
        if (!result.rows[0]) return null;
        const row = result.rows[0];
        return {
            session: { id: row.id, token_hash: row.token_hash, user_id: row.user_id, expires_at: row.expires_at },
            user: { id: row.user_id, name: row.name, email: row.email, email_verified_at: row.email_verified_at }
        };
    }

    async deleteSession(tokenHash) {
        await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    }

    async listProducts() {
        const result = await this.pool.query(
            `SELECT p.*, u.name AS seller_name FROM products p
             JOIN users u ON u.id = p.seller_id WHERE p.status = 'active' ORDER BY p.created_at DESC`
        );
        return result.rows;
    }

    async createProduct(product) {
        const result = await this.pool.query(
            `INSERT INTO products (seller_id, name, category, condition, delivery, description, price, quantity, images)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
            [product.seller_id, product.name, product.category, product.condition, product.delivery, product.description, product.price, product.quantity, JSON.stringify(product.images)]
        );
        return result.rows[0];
    }

    async getCart(userId) {
        const result = await this.pool.query('SELECT items FROM carts WHERE user_id = $1', [userId]);
        return result.rows[0]?.items || [];
    }

    async saveCart(userId, items) {
        await this.pool.query(
            `INSERT INTO carts (user_id, items, updated_at) VALUES ($1, $2, NOW())
             ON CONFLICT (user_id) DO UPDATE SET items = EXCLUDED.items, updated_at = NOW()`,
            [userId, JSON.stringify(items)]
        );
    }

    async getWishlist(userId) {
        const result = await this.pool.query('SELECT product_ids FROM wishlists WHERE user_id = $1', [userId]);
        return result.rows[0]?.product_ids || [];
    }

    async saveWishlist(userId, productIds) {
        await this.pool.query(
            `INSERT INTO wishlists (user_id, product_ids, updated_at) VALUES ($1, $2, NOW())
             ON CONFLICT (user_id) DO UPDATE SET product_ids = EXCLUDED.product_ids, updated_at = NOW()`,
            [userId, JSON.stringify(productIds)]
        );
    }

    async createPendingOrder(userId, items, idempotencyKey) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const existing = await client.query('SELECT * FROM orders WHERE idempotency_key = $1', [idempotencyKey]);
            if (existing.rows[0]) {
                await client.query('COMMIT');
                return existing.rows[0];
            }
            const total = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
            const result = await client.query(
                `INSERT INTO orders (buyer_id, items, total, status, idempotency_key)
                 VALUES ($1, $2, $3, 'pending_payment', $4) RETURNING *`,
                [userId, JSON.stringify(items), total, idempotencyKey]
            );
            await client.query('COMMIT');
            return result.rows[0];
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async findOrderById(orderId) {
        const result = await this.pool.query('SELECT * FROM orders WHERE id = $1', [orderId]);
        return result.rows[0] || null;
    }

    async findOrderByIdempotencyKey(key) {
        const result = await this.pool.query('SELECT * FROM orders WHERE idempotency_key = $1', [key]);
        return result.rows[0] || null;
    }

    async createPayment(payment) {
        const result = await this.pool.query(
            `INSERT INTO payments (order_id, provider, provider_reference, transaction_id, status, idempotency_key, metadata)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
            [payment.order_id, payment.provider, payment.provider_reference, payment.transaction_id, payment.status, payment.idempotency_key, JSON.stringify(payment.metadata || {})]
        );
        return result.rows[0];
    }

    async findPaymentByProviderReference(provider, reference) {
        const result = await this.pool.query(
            'SELECT * FROM payments WHERE provider = $1 AND provider_reference = $2',
            [provider, reference]
        );
        return result.rows[0] || null;
    }

    async findPaymentByOrderId(orderId) {
        const result = await this.pool.query('SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at ASC LIMIT 1', [orderId]);
        return result.rows[0] || null;
    }

    async findPaymentById(id) {
        const result = await this.pool.query('SELECT * FROM payments WHERE id = $1', [id]);
        return result.rows[0] || null;
    }

    async updatePaymentStatus(id, status, details) {
        const result = await this.pool.query(
            `UPDATE payments SET status = $2, transaction_id = COALESCE($3, transaction_id),
             metadata = metadata || $4::jsonb,
             paid_at = CASE WHEN $2 = 'paid' THEN COALESCE(paid_at, NOW()) ELSE paid_at END,
             failed_at = CASE WHEN $2 = 'failed' THEN COALESCE(failed_at, NOW()) ELSE failed_at END,
             refunded_at = CASE WHEN $2 = 'refunded' THEN COALESCE(refunded_at, NOW()) ELSE refunded_at END,
             cancelled_at = CASE WHEN $2 = 'cancelled' THEN COALESCE(cancelled_at, NOW()) ELSE cancelled_at END,
             updated_at = NOW() WHERE id = $1 RETURNING *`,
            [id, status, details.transaction_id || null, JSON.stringify(details.metadata || {})]
        );
        return result.rows[0];
    }

    async completePaidOrder(orderId, paymentId) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const orderResult = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
            const order = orderResult.rows[0];
            if (!order) throw new Error('ORDER_NOT_FOUND');
            if (order.status === 'paid') {
                await client.query('COMMIT');
                return order;
            }

            for (const item of order.items) {
                const result = await client.query(
                    `UPDATE products SET quantity = quantity - $2
                     WHERE id = $1 AND status = 'active' AND quantity >= $2
                     RETURNING id`,
                    [item.product_id, item.quantity]
                );
                if (!result.rows[0]) throw new Error('INSUFFICIENT_STOCK');
            }

            const updated = await client.query(
                `UPDATE orders SET status = 'paid', payment_id = $2, paid_at = NOW(), updated_at = NOW()
                 WHERE id = $1 RETURNING *`,
                [orderId, paymentId]
            );
            await client.query('DELETE FROM carts WHERE user_id = $1', [order.buyer_id]);
            await client.query('COMMIT');
            return updated.rows[0];
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async listOrders(userId) {
        const result = await this.pool.query(
            `SELECT o.*, p.provider, p.status AS payment_status, p.transaction_id
             FROM orders o LEFT JOIN payments p ON p.id = o.payment_id
             WHERE o.buyer_id = $1 ORDER BY o.created_at DESC`,
            [userId]
        );
        return result.rows;
    }

    async addAuditLog(log) {
        await this.pool.query(
            `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
             VALUES ($1, $2, $3, $4, $5)`,
            [log.actor_id || null, log.action, log.entity_type, log.entity_id, JSON.stringify(log.metadata || {})]
        );
    }

    async queueEmail(email) {
        await this.pool.query(
            `INSERT INTO email_outbox (recipient, template, payload, dedupe_key)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (dedupe_key) DO NOTHING`,
            [email.recipient, email.template, JSON.stringify(email.payload || {}), email.dedupe_key || null]
        );
    }

    async close() {
        await this.pool.end();
    }

    async createRefund(refund) {
        const result = await this.pool.query(
            `INSERT INTO refunds (payment_id, amount, reason, status, requested_by)
             VALUES ($1, $2, $3, 'requested', $4) RETURNING *`,
            [refund.payment_id, refund.amount, refund.reason, refund.requested_by]
        );
        return result.rows[0];
    }

    async updateRefund(id, status, providerReference) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const result = await client.query(
                `UPDATE refunds SET status = $2, provider_reference = COALESCE($3, provider_reference),
                 completed_at = CASE WHEN $2 = 'completed' THEN COALESCE(completed_at, NOW()) ELSE completed_at END,
                 updated_at = NOW() WHERE id = $1 RETURNING *`,
                [id, status, providerReference || null]
            );
            const refund = result.rows[0] || null;
            if (refund && status === 'completed') {
                const paymentResult = await client.query('SELECT order_id FROM payments WHERE id = $1', [refund.payment_id]);
                const orderResult = await client.query('SELECT id, total FROM orders WHERE id = $1', [paymentResult.rows[0]?.order_id]);
                if (orderResult.rows[0] && Number(refund.amount) >= Number(orderResult.rows[0].total)) {
                    await client.query(
                        `UPDATE orders SET status = 'refunded', updated_at = NOW() WHERE id = $1`,
                        [orderResult.rows[0].id]
                    );
                }
            }
            await client.query('COMMIT');
            return refund;
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async createDispute(dispute) {
        const result = await this.pool.query(
            `INSERT INTO disputes (order_id, user_id, reason, status)
             VALUES ($1, $2, $3, 'open') RETURNING *`,
            [dispute.order_id, dispute.user_id, dispute.reason]
        );
        return result.rows[0];
    }

    async updateDispute(id, status, resolution) {
        const result = await this.pool.query(
            `UPDATE disputes SET status = $2, resolution = $3,
             closed_at = CASE WHEN $2 IN ('resolved', 'rejected') THEN NOW() ELSE closed_at END,
             updated_at = NOW() WHERE id = $1 RETURNING *`,
            [id, status, resolution]
        );
        return result.rows[0] || null;
    }

    async claimPendingEmails(limit = 10) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const result = await client.query(
                `UPDATE email_outbox SET status = 'processing', attempts = attempts + 1
                 WHERE id IN (
                   SELECT id FROM email_outbox WHERE status = 'pending' AND attempts < 5
                   ORDER BY created_at ASC LIMIT $1 FOR UPDATE SKIP LOCKED
                 ) RETURNING *`,
                [limit]
            );
            await client.query('COMMIT');
            return result.rows;
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async markEmailSent(id) {
        await this.pool.query(
            `UPDATE email_outbox SET status = 'sent', sent_at = NOW() WHERE id = $1`,
            [id]
        );
    }

    async markEmailFailed(id, errorMessage) {
        await this.pool.query(
            `UPDATE email_outbox SET status = CASE WHEN attempts >= 5 THEN 'failed' ELSE 'pending' END,
             last_error = $2 WHERE id = $1`,
            [id, errorMessage]
        );
    }
}

function createDatabase() {
    if (!config.databaseUrl) {
        if (config.isProduction) throw new Error('DATABASE_URL is required in production');
        console.warn('WARNING: using JSON storage. This is for local development only.');
        return new JsonDatabase();
    }
    return new PostgresDatabase();
}

module.exports = { createDatabase, createId };
