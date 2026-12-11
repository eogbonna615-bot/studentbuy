'use strict';

class PaymentService {
    constructor(database, providers) {
        this.database = database;
        this.providers = providers;
    }

    getProvider(name) {
        const provider = this.providers[name];
        if (!provider) throw new Error('PAYMENT_PROVIDER_NOT_FOUND');
        return provider;
    }

    async createCheckout({ providerName, user, order, idempotencyKey }) {
        const provider = this.getProvider(providerName);
        const checkout = provider.createCheckout({ order, buyer: user, idempotencyKey });
        const existingPayment = await this.database.findPaymentByOrderId(order.id);
        if (existingPayment) {
            return { checkout, payment: existingPayment };
        }
        const payment = await this.database.createPayment({
            order_id: order.id,
            provider: provider.name,
            provider_reference: order.id,
            transaction_id: null,
            status: 'pending',
            idempotency_key: idempotencyKey,
            metadata: { checkout_created_at: new Date().toISOString() }
        });
        await this.database.addAuditLog({
            actor_id: user.id,
            action: 'payment_checkout_created',
            entity_type: 'payment',
            entity_id: payment.id,
            metadata: { provider: provider.name, order_id: order.id }
        });
        return { checkout, payment };
    }

    async handleWebhook({ providerName, fields, rawBody, requestIp }) {
        const provider = this.getProvider(providerName);
        if (!provider.verifySignature(fields)) throw new Error('INVALID_PAYMENT_SIGNATURE');
        if (!(await provider.validateNotification(fields, rawBody, requestIp))) throw new Error('PAYMENT_VALIDATION_FAILED');

        const orderId = fields.m_payment_id;
        const order = await this.database.findOrderById(orderId);
        if (!order) throw new Error('ORDER_NOT_FOUND');
        if (order.status === 'paid') return { orderId, status: 'paid' };
        if (Number(fields.amount_gross).toFixed(2) !== Number(order.total).toFixed(2)) {
            throw new Error('PAYMENT_AMOUNT_MISMATCH');
        }

        const providerReference = fields.pf_payment_id || fields.m_payment_id;
        let payment = await this.database.findPaymentByOrderId(order.id);
        if (!payment) {
            payment = await this.database.createPayment({
                order_id: order.id,
                provider: provider.name,
                provider_reference: providerReference,
                transaction_id: fields.pf_payment_id || null,
                status: 'pending',
                idempotency_key: fields.custom_str1 || order.idempotency_key,
                metadata: { received_at: new Date().toISOString() }
            });
        }

        const status = provider.normalizeStatus(fields.payment_status);
        await this.database.updatePaymentStatus(payment.id, status, {
            transaction_id: fields.pf_payment_id || null,
            metadata: {
                webhook_received_at: new Date().toISOString(),
                provider_status: fields.payment_status,
                request_ip: requestIp
            }
        });
        await this.database.addAuditLog({
            actor_id: null,
            action: 'payment_webhook_received',
            entity_type: 'payment',
            entity_id: payment.id,
            metadata: { provider: provider.name, status, order_id: order.id }
        });

        if (status === 'paid') {
            await this.database.completePaidOrder(order.id, payment.id);
            const buyer = await this.database.findUserById(order.buyer_id);
            if (buyer) {
                await this.database.queueEmail({
                    recipient: buyer.email,
                    template: 'order_paid',
                    dedupe_key: `order_paid:${order.id}`,
                    payload: { order_id: order.id, payment_id: payment.id, total: order.total }
                });
            }
            await this.database.addAuditLog({
                actor_id: null,
                action: 'order_paid',
                entity_type: 'order',
                entity_id: order.id,
                metadata: { provider: provider.name, payment_id: payment.id }
            });
        }
        return { orderId, status };
    }
}

