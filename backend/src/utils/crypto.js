const crypto = require('crypto');

const ALGO = 'aes-256-cbc';

function getKeyAndIV() {
  const secret = process.env.JWT_SECRET || 'default-secret-key';
  const key = crypto.createHash('sha256').update(secret).digest();        // 32 bytes
  const iv  = crypto.createHash('md5').update(secret + '-slug-iv').digest(); // 16 bytes
  return { key, iv };
}

function encryptSlug(slug) {
  const { key, iv } = getKeyAndIV();
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  let encrypted = cipher.update(slug, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return encrypted;
}

function decryptSlug(encrypted) {
  try {
    const { key, iv } = getKeyAndIV();
    const decipher = crypto.createDecipheriv(ALGO, key, iv);
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch {
    return null;
  }
}

module.exports = { encryptSlug, decryptSlug };
