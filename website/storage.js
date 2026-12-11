'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const sharp = require('sharp');
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const config = require('./config');

class LocalStorage {
    constructor() {
        this.directory = path.join(__dirname, 'uploads');
        fs.mkdirSync(this.directory, { recursive: true });
    }

    async put(buffer, contentType) {
        const fileName = `${Date.now()}_${crypto.randomBytes(8).toString('hex')}.${contentType.split('/')[1]}`;
        fs.writeFileSync(path.join(this.directory, fileName), buffer);
        return `/uploads/${fileName}`;
    }

    async delete(url) {
        const fileName = path.basename(url);
        const filePath = path.join(this.directory, fileName);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
}

class ObjectStorage {
    constructor() {
        this.client = new S3Client({
            region: config.storage.region,
            endpoint: config.storage.endpoint || undefined,
            credentials: {
                accessKeyId: config.storage.accessKeyId,
                secretAccessKey: config.storage.secretAccessKey
            },
            forcePathStyle: Boolean(config.storage.endpoint)
        });
    }

    async put(buffer, contentType) {
        const key = `products/${Date.now()}_${crypto.randomBytes(12).toString('hex')}.${contentType.split('/')[1]}`;
        await this.client.send(new PutObjectCommand({
            Bucket: config.storage.bucket,
            Key: key,
            Body: buffer,
            ContentType: contentType,
            CacheControl: 'public, max-age=31536000, immutable'
        }));
        return `${config.storage.publicBaseUrl.replace(/\/$/, '')}/${key}`;
    }

    async delete(url) {
        const key = url.slice(config.storage.publicBaseUrl.length + 1);
        await this.client.send(new DeleteObjectCommand({ Bucket: config.storage.bucket, Key: key }));
    }
}

async function processImages(imageParts) {
    if (imageParts.length === 0) throw new Error('UPLOAD_IMAGE_REQUIRED');
    if (imageParts.length > 5) throw new Error('UPLOAD_IMAGE_LIMIT');

    return Promise.all(imageParts.map(async (part) => {
        if (part.data.length > 5 * 1024 * 1024) throw new Error('UPLOAD_TOO_LARGE');
        const metadata = await sharp(part.data).metadata().catch(() => {
            throw new Error('UPLOAD_INVALID_IMAGE');
        });
        if (!['jpeg', 'png', 'webp'].includes(metadata.format)) throw new Error('UPLOAD_UNSUPPORTED_TYPE');
        if (!metadata.width || !metadata.height || metadata.width > 10000 || metadata.height > 10000) {
            throw new Error('UPLOAD_INVALID_DIMENSIONS');
        }
        const processed = await sharp(part.data)
            .rotate()
            .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: 84, mozjpeg: true })
            .toBuffer();
        if (config.isProduction) {
            if (!config.malwareScanUrl) throw new Error('MALWARE_SCAN_CONFIGURATION_REQUIRED');
            const scanResponse = await fetch(config.malwareScanUrl, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${config.malwareScanApiKey}`,
                    'Content-Type': 'application/octet-stream'
                },
                body: processed
            });
            if (!scanResponse.ok) throw new Error('MALWARE_SCAN_FAILED');
            const result = await scanResponse.json().catch(() => ({ clean: false }));
            if (result.clean !== true) throw new Error('MALWARE_DETECTED');
        }
        return processed;
    }));
}

function createStorage() {
    if (config.isProduction) {
        if (!config.storage.bucket || !config.storage.publicBaseUrl || !config.storage.accessKeyId || !config.storage.secretAccessKey) {
            throw new Error('OBJECT_STORAGE_CONFIGURATION_REQUIRED');
        }
        return new ObjectStorage();
    }
    return new LocalStorage();
}

module.exports = { createStorage, processImages };
