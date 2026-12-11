'use strict';

const crypto = require('crypto');
const { Database } = require('./database');

function hashPassword(password, salt) {
    return crypto.scryptSync(password, salt, 64).toString('hex');
}

async function seedAdmin() {
    const name = process.env.ADMIN_NAME;
    const email = process.env.ADMIN_EMAIL;
    const password = process.env.ADMIN_PASSWORD;
    if (!name || !email || !password || password.length < 12) {
        throw new Error('ADMIN_NAME, ADMIN_EMAIL, and a 12-character ADMIN_PASSWORD are required');
    }
    const database = new Database();
    try {
        const existing = await database.findUserByEmail(email.toLowerCase());
        if (existing) {
            console.log('Administrator already exists');
            return;
        }
        const salt = crypto.randomBytes(16).toString('hex');
        const user = await database.createUser({
            name,
            email: email.toLowerCase(),
            password_salt: salt,
            password_hash: hashPassword(password, salt),
            role: 'admin'
        });
        await database.pool.query(
            'UPDATE users SET email_verified_at = NOW() WHERE id = $1',
            [user.id]
        );
        console.log('Administrator created');
    } finally {
        await database.close();
    }
}

seedAdmin().catch((error) => {
    console.error(error.stack || String(error));
    process.exitCode = 1;
});
