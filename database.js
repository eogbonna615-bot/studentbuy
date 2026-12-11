'use strict';

const { Pool } = require('pg');
const config = require('./config');

class Database {
    constructor() {
        if (!config.databaseUrl) throw new Error('DATABASE_URL is required');
        this.pool = new Pool({
            connectionString: config.databaseUrl,
            ssl: config.isProduction ? { rejectUnauthorized: true } : false,
            max: 20,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 5000
        });
    }

    async healthCheck() {
        await this.pool.query('SELECT 1');
    }

    async close() {
        await this.pool.end();
    }

    async createUser(user) {
        const result = await this.pool.query(
            `INSERT INTO users (name, email, password_salt, password_hash, role)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [user.name, user.email, user.password_salt, user.password_hash, user.role]
        );
        return result.rows[0];
    }

    async findUserByEmail(email) {
        const result = await this.pool.query('SELECT * FROM users WHERE email = $1', [email]);
        return result.rows[0] || null;
    }

    async findUserById(id) {
        const result = await this.pool.query('SELECT * FROM users WHERE id = $1', [id]);
        return result.rows[0] || null;
    }

    async updateUser(id, values) {
        const result = await this.pool.query(
            `UPDATE users SET name = COALESCE($2, name), status = COALESCE($3, status),
             updated_at = NOW() WHERE id = $1 RETURNING *`,
            [id, values.name || null, values.status || null]
        );
        return result.rows[0] || null;
    }

    async createEmailVerification(userId, tokenHash, expiresAt) {
        await this.pool.query(
            'INSERT INTO email_verification_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
            [userId, tokenHash, new Date(expiresAt)]
        );
    }

    async verifyEmail(tokenHash) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const token = await client.query(
                `SELECT * FROM email_verification_tokens
                 WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() FOR UPDATE`,
                [tokenHash]
            );
            if (!token.rows[0]) throw new Error('INVALID_VERIFICATION_TOKEN');
            await client.query('UPDATE email_verification_tokens SET used_at = NOW() WHERE id = $1', [token.rows[0].id]);
            const user = await client.query(
                `UPDATE users SET email_verified_at = NOW(), updated_at = NOW()
                 WHERE id = $1 RETURNING *`,
                [token.rows[0].user_id]
            );
            await client.query('COMMIT');
            return user.rows[0];
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async createPasswordReset(userId, tokenHash, expiresAt) {
        await this.pool.query(
            'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
            [userId, tokenHash, new Date(expiresAt)]
        );
    }

    async resetPassword(tokenHash, passwordSalt, passwordHash) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const token = await client.query(
                `SELECT * FROM password_reset_tokens
                 WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW() FOR UPDATE`,
                [tokenHash]
            );
            if (!token.rows[0]) throw new Error('INVALID_RESET_TOKEN');
            await client.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE id = $1', [token.rows[0].id]);
            await client.query(
                `UPDATE users SET password_salt = $2, password_hash = $3, updated_at = NOW()
                 WHERE id = $1`,
                [token.rows[0].user_id, passwordSalt, passwordHash]
            );
            await client.query('DELETE FROM sessions WHERE user_id = $1', [token.rows[0].user_id]);
            await client.query('COMMIT');
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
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
            `SELECT s.*, u.* FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
            [tokenHash]
        );
        if (!result.rows[0]) return null;
        const row = result.rows[0];
        return {
            session: { id: row.id, token_hash: row.token_hash, user_id: row.user_id, expires_at: row.expires_at },
            user: {
                id: row.user_id,
                name: row.name,
                email: row.email,
                role: row.role,
                status: row.status,
                email_verified_at: row.email_verified_at
            }
        };
    }

    async deleteSession(tokenHash) {
        await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    }

    async createSeller(seller) {
        const result = await this.pool.query(
            `INSERT INTO sellers (user_id, store_name, description)
             VALUES ($1, $2, $3) RETURNING *`,
            [seller.user_id, seller.store_name, seller.description]
        );
        await this.pool.query("UPDATE users SET role = 'seller' WHERE id = $1", [seller.user_id]);
        return result.rows[0];
    }

    async findSellerByUserId(userId) {
        const result = await this.pool.query('SELECT * FROM sellers WHERE user_id = $1', [userId]);
        return result.rows[0] || null;
    }

    async listSellers() {
        const result = await this.pool.query(
            `SELECT s.*, u.name, u.email, u.status AS user_status
             FROM sellers s JOIN users u ON u.id = s.user_id ORDER BY s.created_at DESC`
        );
        return result.rows;
    }

    async updateSeller(id, values) {
        const result = await this.pool.query(
            `UPDATE sellers SET store_name = COALESCE($2, store_name),
             description = COALESCE($3, description),
             verification_status = COALESCE($4, verification_status),
             commission_rate = COALESCE($5, commission_rate),
             bank_reference = COALESCE($6, bank_reference),
             updated_at = NOW() WHERE id = $1 RETURNING *`,
            [id, values.store_name || null, values.description || null, values.verification_status || null, values.commission_rate ?? null, values.bank_reference || null]
        );
        return result.rows[0] || null;
    }

    async listCategories() {
        const result = await this.pool.query('SELECT * FROM categories ORDER BY name');
        return result.rows;
    }

    async createCategory(category) {
        const result = await this.pool.query(
            'INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING *',
            [category.name, category.slug]
        );
        return result.rows[0];
    }

    async createProduct(product) {
        const result = await this.pool.query(
            `INSERT INTO products (seller_id, category_id, name, description, price, quantity, condition, delivery, images, status)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
            [product.seller_id, product.category_id, product.name, product.description, product.price, product.quantity, product.condition, product.delivery, JSON.stringify(product.images), product.status]
        );
        return result.rows[0];
    }

    async listProducts(filters = {}) {
        const conditions = ["p.status = 'active'"];
        const values = [];
        if (filters.category) {
            values.push(filters.category);
            conditions.push(`c.slug = $${values.length}`);
        }
        if (filters.search) {
            values.push(`%${filters.search.toLowerCase()}%`);
            conditions.push(`(LOWER(p.name) LIKE $${values.length} OR LOWER(p.description) LIKE $${values.length})`);
        }
        const result = await this.pool.query(
            `SELECT p.*, c.name AS category_name, c.slug AS category_slug, s.store_name AS seller_name
             FROM products p
             JOIN categories c ON c.id = p.category_id
             JOIN sellers s ON s.id = p.seller_id
             WHERE ${conditions.join(' AND ')}
             ORDER BY p.created_at DESC`,
            values
        );
        return result.rows;
    }

    async getProduct(id) {
        const result = await this.pool.query(
            `SELECT p.*, c.name AS category_name, c.slug AS category_slug, s.store_name AS seller_name
             FROM products p JOIN categories c ON c.id = p.category_id JOIN sellers s ON s.id = p.seller_id
             WHERE p.id = $1`,
            [id]
        );
        return result.rows[0] || null;
    }

    async listSellerProducts(sellerId) {
        const result = await this.pool.query(
            `SELECT p.*, c.name AS category_name FROM products p
             JOIN categories c ON c.id = p.category_id WHERE p.seller_id = $1 ORDER BY p.created_at DESC`,
            [sellerId]
        );
        return result.rows;
    }

    async updateProduct(id, sellerId, values) {
        const result = await this.pool.query(
            `UPDATE products SET name = COALESCE($3, name), description = COALESCE($4, description),
             price = COALESCE($5, price), quantity = COALESCE($6, quantity),
             status = COALESCE($7, status), images = COALESCE($8, images),
             updated_at = NOW() WHERE id = $1 AND seller_id = $2 RETURNING *`,
            [id, sellerId, values.name || null, values.description || null, values.price ?? null, values.quantity ?? null, values.status || null, values.images ? JSON.stringify(values.images) : null]
        );
        return result.rows[0] || null;
    }

    async getCart(userId) {
        const result = await this.pool.query('SELECT items FROM carts WHERE user_id = $1', [userId]);
        return result.rows[0]?.items || [];
    }

    async saveCart(userId, items) {
        await this.pool.query(
            `INSERT INTO carts (user_id, items) VALUES ($1, $2)
             ON CONFLICT (user_id) DO UPDATE SET items = EXCLUDED.items, updated_at = NOW()`,
            [userId, JSON.stringify(items)]
        );
    }

    async getWishlist(userId) {
        const result = await this.pool.query('SELECT product_ids FROM wishlists WHERE user_id = $1', [userId]);
        return result.rows[0]?.product_ids || [];
    }

    async saveWishlist(userId, ids) {
        await this.pool.query(
            `INSERT INTO wishlists (user_id, product_ids) VALUES ($1, $2)
             ON CONFLICT (user_id) DO UPDATE SET product_ids = EXCLUDED.product_ids, updated_at = NOW()`,
            [userId, JSON.stringify(ids)]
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
            let total = 0;
            let commissionTotal = 0;
            let sellerTotal = 0;
            const prepared = [];
            for (const item of items) {
                const product = await client.query(
                    `SELECT p.*, s.commission_rate FROM products p JOIN sellers s ON s.id = p.seller_id
                     WHERE p.id = $1 AND p.status = 'active' FOR UPDATE`,
                    [item.product_id]
                );
                if (!product.rows[0] || product.rows[0].quantity < item.quantity) throw new Error('INSUFFICIENT_STOCK');
                const row = product.rows[0];
                const lineTotal = Number(row.price) * item.quantity;
                const commission = lineTotal * Number(row.commission_rate);
                const sellerRevenue = lineTotal - commission;
                total += lineTotal;
                commissionTotal += commission;
                sellerTotal += sellerRevenue;
                prepared.push({ ...item, name: row.name, seller_id: row.seller_id, unit_price: row.price, commission, seller_revenue: sellerRevenue });
            }
            const order = await client.query(
                `INSERT INTO orders (buyer_id, total, commission_total, seller_total, idempotency_key)
                 VALUES ($1, $2, $3, $4, $5) RETURNING *`,
                [userId, total, commissionTotal, sellerTotal, idempotencyKey]
            );
            for (const item of prepared) {
                await client.query(
                    `INSERT INTO order_items (order_id, product_id, seller_id, name, unit_price, quantity, commission, seller_revenue)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
                    [order.rows[0].id, item.product_id, item.seller_id, item.name, item.unit_price, item.quantity, item.commission, item.seller_revenue]
                );
            }
            await client.query('COMMIT');
            return order.rows[0];
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async findOrderById(id) {
        const result = await this.pool.query('SELECT * FROM orders WHERE id = $1', [id]);
        return result.rows[0] || null;
    }

    async orderContainsProduct(orderId, productId) {
        const result = await this.pool.query(
            'SELECT 1 FROM order_items WHERE order_id = $1 AND product_id = $2',
            [orderId, productId]
        );
        return Boolean(result.rows[0]);
    }

    async listUserOrders(userId) {
        const result = await this.pool.query(
            `SELECT o.*, p.status AS payment_status, p.transaction_id
             FROM orders o LEFT JOIN payments p ON p.id = o.payment_id
             WHERE o.buyer_id = $1 ORDER BY o.created_at DESC`,
            [userId]
        );
        return result.rows;
    }

    async listOrderItems(orderId) {
        const result = await this.pool.query(
            'SELECT product_id, quantity FROM order_items WHERE order_id = $1 ORDER BY created_at',
            [orderId]
        );
        return result.rows;
    }

    async listSellerOrders(sellerId) {
        const result = await this.pool.query(
            `SELECT o.*, oi.*, p.status AS payment_status
             FROM order_items oi JOIN orders o ON o.id = oi.order_id
             LEFT JOIN payments p ON p.id = o.payment_id
             WHERE oi.seller_id = $1 ORDER BY o.created_at DESC`,
            [sellerId]
        );
        return result.rows;
    }

    async updateSellerOrderStatus(sellerId, orderId, status) {
        const result = await this.pool.query(
            `UPDATE order_items SET seller_status = $3
             WHERE order_id = $1 AND seller_id = $2 RETURNING *`,
            [orderId, sellerId, status]
        );
        return result.rows[0] || null;
    }

    async listAllOrders() {
        const result = await this.pool.query(
            `SELECT o.*, p.status AS payment_status, p.transaction_id,
             u.name AS buyer_name, u.email AS buyer_email
             FROM orders o
             LEFT JOIN payments p ON p.id = o.payment_id
             JOIN users u ON u.id = o.buyer_id
             ORDER BY o.created_at DESC`
        );
        return result.rows;
    }

    async createPayment(payment) {
        const result = await this.pool.query(
            `INSERT INTO payments (order_id, provider, provider_reference, transaction_id, status, idempotency_key, metadata)
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
            [payment.order_id, payment.provider, payment.provider_reference, payment.transaction_id, payment.status, payment.idempotency_key, JSON.stringify(payment.metadata || {})]
        );
        return result.rows[0];
    }

    async findPaymentByOrderId(orderId) {
        const result = await this.pool.query('SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at LIMIT 1', [orderId]);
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
            const items = await client.query('SELECT * FROM order_items WHERE order_id = $1', [orderId]);
            for (const item of items.rows) {
                const updated = await client.query(
                    `UPDATE products SET quantity = quantity - $2, sales_count = sales_count + $2,
                     revenue = revenue + $3, updated_at = NOW()
                     WHERE id = $1 AND quantity >= $2 RETURNING id`,
                    [item.product_id, item.quantity, Number(item.unit_price) * item.quantity]
                );
                if (!updated.rows[0]) throw new Error('INSUFFICIENT_STOCK');
            }
            await client.query(
                `UPDATE orders SET status = 'paid', payment_id = $2, paid_at = NOW(), updated_at = NOW()
                 WHERE id = $1`,
                [orderId, paymentId]
            );
            await client.query('DELETE FROM carts WHERE user_id = $1', [order.buyer_id]);
            const date = new Date().toISOString().slice(0, 10);
            for (const item of items.rows) {
                await client.query(
                    `INSERT INTO seller_daily_stats (seller_id, stat_date, orders_count, units_sold, gross_revenue, commission, net_revenue)
                     VALUES ($1, $2, 1, $3, $4, $5, $6)
                     ON CONFLICT (seller_id, stat_date) DO UPDATE SET
                       orders_count = seller_daily_stats.orders_count + 1,
                       units_sold = seller_daily_stats.units_sold + EXCLUDED.units_sold,
                       gross_revenue = seller_daily_stats.gross_revenue + EXCLUDED.gross_revenue,
                       commission = seller_daily_stats.commission + EXCLUDED.commission,
                       net_revenue = seller_daily_stats.net_revenue + EXCLUDED.net_revenue`,
                    [item.seller_id, date, item.quantity, Number(item.unit_price) * item.quantity, item.commission, item.seller_revenue]
                );
            }
            await client.query(
                `INSERT INTO platform_daily_stats (stat_date, orders_count, gross_revenue, commission, seller_payouts)
                 VALUES ($1, 1, $2, $3, $4)
                 ON CONFLICT (stat_date) DO UPDATE SET
                   orders_count = platform_daily_stats.orders_count + 1,
                   gross_revenue = platform_daily_stats.gross_revenue + EXCLUDED.gross_revenue,
                   commission = platform_daily_stats.commission + EXCLUDED.commission,
                   seller_payouts = platform_daily_stats.seller_payouts + EXCLUDED.seller_payouts`,
                [date, order.total, order.commission_total, order.seller_total]
            );
            await client.query('COMMIT');
            return { ...order, status: 'paid', payment_id: paymentId, paid_at: new Date().toISOString() };
        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    async createReview(review) {
        const result = await this.pool.query(
            `INSERT INTO reviews (product_id, user_id, order_id, rating, comment)
             VALUES ($1, $2, $3, $4, $5) RETURNING *`,
            [review.product_id, review.user_id, review.order_id, review.rating, review.comment]
        );
        await this.pool.query(
            `UPDATE products SET average_rating = (
               SELECT ROUND(AVG(rating)::numeric, 2) FROM reviews WHERE product_id = $1 AND status = 'published'
             ), review_count = (
               SELECT COUNT(*) FROM reviews WHERE product_id = $1 AND status = 'published'
             ) WHERE id = $1`,
            [review.product_id]
        );
        return result.rows[0];
    }

    async listReviews(productId) {
        const result = await this.pool.query(
            `SELECT r.*, u.name FROM reviews r JOIN users u ON u.id = r.user_id
             WHERE r.product_id = $1 AND r.status = 'published' ORDER BY r.created_at DESC`,
            [productId]
        );
        return result.rows;
    }

    async sellerAnalytics(sellerId) {
        const result = await this.pool.query(
            `SELECT COALESCE(SUM(gross_revenue), 0) AS revenue,
             COALESCE(SUM(units_sold), 0) AS units_sold,
             COALESCE(SUM(orders_count), 0) AS orders_count,
             COALESCE(SUM(commission), 0) AS commission
             FROM seller_daily_stats WHERE seller_id = $1`,
            [sellerId]
        );
        return result.rows[0];
    }

    async adminAnalytics() {
        const result = await this.pool.query(
            `SELECT
               (SELECT COUNT(*) FROM users) AS total_users,
               (SELECT COUNT(*) FROM sellers) AS total_sellers,
               (SELECT COUNT(*) FROM products) AS total_products,
               (SELECT COUNT(*) FROM orders WHERE status = 'paid') AS total_sales,
               COALESCE((SELECT SUM(gross_revenue) FROM platform_daily_stats), 0) AS revenue,
               COALESCE((SELECT SUM(commission) FROM platform_daily_stats), 0) AS commission,
               (SELECT COUNT(*) FROM orders WHERE status = 'pending_payment') AS pending_orders,
               (SELECT COUNT(*) FROM audit_logs WHERE created_at >= NOW() - INTERVAL '24 hours') AS user_activity`
        );
        return result.rows[0];
    }

    async listUsers() {
        const result = await this.pool.query('SELECT id, name, email, role, status, email_verified_at, created_at FROM users ORDER BY created_at DESC');
        return result.rows;
    }

    async listAuditLogs(limit = 200) {
        const result = await this.pool.query(
            `SELECT a.*, u.name AS actor_name, u.email AS actor_email
             FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
             ORDER BY a.created_at DESC LIMIT $1`,
            [limit]
        );
        return result.rows;
    }

    async listAllProducts() {
        const result = await this.pool.query(
            `SELECT p.*, c.name AS category_name, s.store_name FROM products p
             JOIN categories c ON c.id = p.category_id JOIN sellers s ON s.id = p.seller_id
             ORDER BY p.created_at DESC`
        );
        return result.rows;
    }

    async moderateProduct(id, status) {
        const result = await this.pool.query(
            'UPDATE products SET status = $2, updated_at = NOW() WHERE id = $1 RETURNING *',
            [id, status]
        );
        return result.rows[0] || null;
    }

    async queueEmail(email) {
        await this.pool.query(
            `INSERT INTO email_outbox (recipient, template, payload, dedupe_key)
             VALUES ($1, $2, $3, $4) ON CONFLICT (dedupe_key) DO NOTHING`,
            [email.recipient, email.template, JSON.stringify(email.payload || {}), email.dedupe_key || null]
        );
    }

    async claimPendingEmails(limit = 10) {
        const client = await this.pool.connect();
        try {
            await client.query('BEGIN');
            const result = await client.query(
                `UPDATE email_outbox SET status = 'processing', attempts = attempts + 1
                 WHERE id IN (
                   SELECT id FROM email_outbox WHERE status = 'pending' AND attempts < 5
                   ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED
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
        await this.pool.query("UPDATE email_outbox SET status = 'sent', sent_at = NOW() WHERE id = $1", [id]);
    }

    async markEmailFailed(id, errorMessage) {
        await this.pool.query(
            `UPDATE email_outbox SET status = CASE WHEN attempts >= 5 THEN 'failed' ELSE 'pending' END,
             last_error = $2 WHERE id = $1`,
            [id, errorMessage]
        );
    }

    async addAuditLog(log) {
        await this.pool.query(
            `INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, metadata)
             VALUES ($1, $2, $3, $4, $5)`,
            [log.actor_id || null, log.action, log.entity_type, log.entity_id, JSON.stringify(log.metadata || {})]
        );
    }

    async createRefund(refund) {
        const result = await this.pool.query(
            `INSERT INTO refunds (payment_id, amount, reason, requested_by)
             VALUES ($1, $2, $3, $4) RETURNING *`,
            [refund.payment_id, refund.amount, refund.reason, refund.requested_by]
        );
        return result.rows[0];
    }

    async findPaymentById(id) {
        const result = await this.pool.query('SELECT * FROM payments WHERE id = $1', [id]);
        return result.rows[0] || null;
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
                const payment = await client.query('SELECT order_id FROM payments WHERE id = $1', [refund.payment_id]);
                const order = await client.query('SELECT id, total FROM orders WHERE id = $1', [payment.rows[0]?.order_id]);
                await client.query(
                    `UPDATE payments SET status = 'refunded', refunded_at = NOW(), updated_at = NOW()
                     WHERE id = $1`,
                    [refund.payment_id]
                );
                if (order.rows[0] && Number(refund.amount) >= Number(order.rows[0].total)) {
                    await client.query(
                        `UPDATE orders SET status = 'refunded', updated_at = NOW() WHERE id = $1`,
                        [order.rows[0].id]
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
            `INSERT INTO disputes (order_id, user_id, reason) VALUES ($1, $2, $3) RETURNING *`,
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
}

module.exports = { Database };
