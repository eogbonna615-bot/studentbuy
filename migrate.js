'use strict';

const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const config = require('./config');

async function migrate() {
    if (!config.databaseUrl) throw new Error('DATABASE_URL is required');
    const pool = new Pool({
        connectionString: config.databaseUrl,
        ssl: config.isProduction ? { rejectUnauthorized: true } : false
    });
    try {
        const schema = fs.readFileSync(path.join(__dirname, 'db', 'schema.sql'), 'utf8');
        await pool.query(schema);
        console.log('Database schema is up to date');
    } finally {
        await pool.end();
    }
}

migrate().catch((error) => {
    console.error(error.stack || String(error));
    process.exitCode = 1;
});
