'use strict';

const config = require('./config');

function subjectFor(template) {
    const subjects = {
        order_paid: 'Your Student Buy payment was received',
        verify_email: 'Verify your Student Buy account',
        password_reset: 'Reset your Student Buy password'
    };
    return subjects[template] || 'Student Buy notification';
}

function textFor(email) {
    if (email.template === 'order_paid') {
        return `Your payment for order ${email.payload.order_id} was received. Your order is now being processed.`;
    }
    if (email.template === 'verify_email') {
        return `Verify your Student Buy account using this link: ${email.payload.verification_url}`;
    }
    if (email.template === 'password_reset') {
        return `Reset your Student Buy password using this link: ${email.payload.reset_url}`;
    }
    return 'You have a new Student Buy notification.';
}

async function sendEmail(email) {
    if (!config.email.apiUrl || !config.email.apiKey || !config.email.from) {
        throw new Error('EMAIL_SERVICE_NOT_CONFIGURED');
    }
    const response = await fetch(config.email.apiUrl, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${config.email.apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            from: config.email.from,
            to: [email.recipient],
            subject: subjectFor(email.template),
            text: textFor(email)
        })
    });
    if (!response.ok) {
        throw new Error(`EMAIL_PROVIDER_${response.status}`);
    }
}

module.exports = { sendEmail };
