'use strict';

const { createDatabase } = require('./database');
const { sendEmail } = require('./emailService');

const database = createDatabase();
const intervalMs = Number(process.env.EMAIL_WORKER_INTERVAL_MS) || 5000;

async function processEmails() {
    const emails = await database.claimPendingEmails(10);
    for (const email of emails) {
        try {
            await sendEmail(email);
            await database.markEmailSent(email.id);
        } catch (error) {
            await database.markEmailFailed(email.id, error.message);
            console.error(JSON.stringify({
                timestamp: new Date().toISOString(),
                email_id: email.id,
                error: error.message
            }));
        }
    }
}

async function run() {
    try {
        await processEmails();
    } catch (error) {
        console.error(JSON.stringify({
            timestamp: new Date().toISOString(),
            worker: 'email',
            error: error.stack || String(error)
        }));
    }
    setTimeout(run, intervalMs);
}

run();
