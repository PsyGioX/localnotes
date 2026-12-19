/*
 * Local Notes — a local-first, privacy-focused notes app (PWA): rich-text/Markdown editor,
 * AES-256-GCM encrypted storage in the browser, offline mode, 12 languages. No server-side data.
 * Local Notes — локальное приватное приложение для заметок (PWA): редактор rich-text/Markdown,
 * шифрование AES-256-GCM в браузере, офлайн-режим, 12 языков. Данные не уходят на сервер.
 *
 * Copyright (c) 2026 PsyGioX. Licensed under the MIT License.
 * Source: https://github.com/PsyGioX/localnotes — Site: https://localnotes-three.vercel.app
 *
 * Copyright (c) 2026 PsyGioX. Лицензия MIT.
 * Исходники: https://github.com/PsyGioX/localnotes — Сайт: https://localnotes-three.vercel.app
 */
// ============================================================================
// NOTE-CRYPTO-CORE — общее ядро шифрования файлов .note (воркер + главный поток)
//
// Формат v6 («NV6», post-quantum-ready профиль симметричной криптографии):
//   magic "NV6\0"(4) | ver=6(1) | alg(1) | iterations(4, BE) | salt(32) | iv(12)   ← header, 54 байта
//   hmac(64)  — HMAC-SHA-512 над header+cipher (key-commitment, защита от partitioning oracle)
//   cipher    — AES-256-GCM, AAD = header
//
// Почему это «постквантово»: Гровер сводит поиск 256-битного ключа к ~2^128 операциям,
// поэтому AES-256 + SHA-512/HKDF-SHA-512 остаются в безопасной зоне (CNSA 2.0).
// Квантово уязвимы только асимметричные схемы (RSA/ECDH/ECDSA) — для них см. js/pq-crypto.js
// (гибрид X25519 + ML-KEM-1024, подписи ML-DSA-87).
//
// alg = 1: PBKDF2-HMAC-SHA-512 → HKDF-SHA-512 → (AES-256 ключ, HMAC-512 ключ).
// Число итераций записано в заголовок → его можно повышать без смены формата.
// Расшифровка понимает v6, v5, v4, v3, v2.
// ============================================================================
(function (root) {
'use strict';

const zeroize = (...bufs) => {
    for (const b of bufs) {
        if (b instanceof Uint8Array) b.fill(0);
        else if (b instanceof ArrayBuffer) new Uint8Array(b).fill(0);
    }
};
const enc = new TextEncoder();
const dec = new TextDecoder();

function arrayBufferToBase64(buf) {
    const bytes = new Uint8Array(buf); let b = '';
    for (let i = 0; i < bytes.byteLength; i += 0x8000) b += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(b);
}
function base64ToArrayBuffer(b64) {
    const b = atob(b64), bytes = new Uint8Array(b.length);
    for (let i = 0; i < b.length; i++) bytes[i] = b.charCodeAt(i);
    return bytes.buffer;
}
function generateRandomBytes(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return a; }
function concat(...parts) {
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
}
function eqBytes(a, b) {
    if (a.length !== b.length) return false;
    let d = 0; for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
    return d === 0;
}

// ── v6 ────────────────────────────────────────────────────────────────────────
const MAGIC6 = new Uint8Array([0x4E, 0x56, 0x36, 0x00]); // NV6\0
const V6_VERSION = 6;
const V6_ALG_PBKDF2_SHA512 = 1;
const V6_HEADER_LEN = 54;
const V6_DEFAULT_ITER = 600000;
const V6_MIN_ITER = 100000;
const V6_MAX_ITER = 5000000;

async function deriveKeysV6(password, salt, iterations, originInfo, header) {
    const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const baseBits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-512' }, baseKey, 512);
    const hkdfKey = await crypto.subtle.importKey('raw', baseBits, 'HKDF', false, ['deriveBits']);
    const info = concat(originInfo || new Uint8Array(0), header); // header в info: подмена параметров меняет ключи
    const derive = (label, bits) => crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-512', salt: enc.encode(label), info }, hkdfKey, bits);
    const [encBits, macBits] = await Promise.all([derive('ln6-k-aes-256-gcm', 256), derive('ln6-k-hmac-sha512', 512)]);
    zeroize(baseBits);
    const encKey = await crypto.subtle.importKey('raw', new Uint8Array(encBits), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const macKey = await crypto.subtle.importKey('raw', new Uint8Array(macBits), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign', 'verify']);
    return { encKey, macKey };
}

async function encryptV6(text, password, originInfo, opts) {
    const iterations = (opts && opts.iterations) || V6_DEFAULT_ITER;
    const salt = generateRandomBytes(32);
    const iv = generateRandomBytes(12);
    const header = new Uint8Array(V6_HEADER_LEN);
    header.set(MAGIC6, 0);
    header[4] = V6_VERSION;
    header[5] = V6_ALG_PBKDF2_SHA512;
    new DataView(header.buffer).setUint32(6, iterations, false);
    header.set(salt, 10);
    header.set(iv, 42);

    const { encKey, macKey } = await deriveKeysV6(password, salt, iterations, originInfo, header);
    const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, encKey, enc.encode(text)));
    const tag = new Uint8Array(await crypto.subtle.sign('HMAC', macKey, concat(header, cipher)));
    return arrayBufferToBase64(concat(header, tag, cipher).buffer);
}

async function decryptV6(combined, password, originInfo) {
    if (combined.length < V6_HEADER_LEN + 64 + 16) throw new Error('Corrupted data');
    const header = combined.slice(0, V6_HEADER_LEN);
    if (header[5] !== V6_ALG_PBKDF2_SHA512) throw new Error('Unsupported encryption algorithm');
    const iterations = new DataView(header.buffer, header.byteOffset).getUint32(6, false);
    if (iterations < V6_MIN_ITER || iterations > V6_MAX_ITER) throw new Error('Invalid key-derivation parameters');
    const salt = header.slice(10, 42), iv = header.slice(42, 54);
    const tag = combined.slice(V6_HEADER_LEN, V6_HEADER_LEN + 64);
    const cipher = combined.slice(V6_HEADER_LEN + 64);
    const { encKey, macKey } = await deriveKeysV6(password, salt, iterations, originInfo, header);
    const valid = await crypto.subtle.verify('HMAC', macKey, tag, concat(header, cipher));
    if (!valid) throw new Error('Integrity check failed — wrong password or tampered data');
    const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: header }, encKey, cipher);
    return dec.decode(buf);
}

// ── Legacy v5 / v4 / v3 / v2 (только расшифровка) ─────────────────────────────
const MAGIC = new Uint8Array([0x4E, 0x56, 0x35, 0x00]); // v5: NV5\x00
const FORMAT_VERSION = 5;
async function deriveKeysV5(password, salt, originInfo) {
    const pwBytes = new TextEncoder().encode(password);
    const baseKey = await crypto.subtle.importKey('raw', pwBytes, 'PBKDF2', false, ['deriveBits']);
    const baseBits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-512' }, baseKey, 512
    );
    const hkdfKey = await crypto.subtle.importKey('raw', baseBits, 'HKDF', false, ['deriveBits']);
    const derive = (label, bits = 256) => crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-512', salt: new TextEncoder().encode(label), info: originInfo },
        hkdfKey, bits
    );
    const [encBits, macBits] = await Promise.all([
        derive('k-aes-gcm'),
        derive('k-hmac-512', 512),
    ]);
    zeroize(baseBits);
    const encKey = await crypto.subtle.importKey('raw', new Uint8Array(encBits), 'AES-GCM', false, ['encrypt', 'decrypt']);
    const macKey = await crypto.subtle.importKey('raw', new Uint8Array(macBits), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign', 'verify']);
    return { encKey, macKey };
}

async function decryptV5(combined, password, originInfo) {
    const salt    = combined.slice(5,  37);
    const iv      = combined.slice(37, 49);
    const hmacTag = combined.slice(49, 113);
    const cipher  = combined.slice(113);

    const { encKey, macKey } = await deriveKeysV5(password, salt, originInfo);

    // Verify HMAC before decrypting
    const header   = combined.slice(0, 49);
    const macInput = new Uint8Array(49 + cipher.length);
    macInput.set(header, 0);
    macInput.set(cipher, 49);

    const valid = await crypto.subtle.verify('HMAC', macKey, hmacTag, macInput);
    if (!valid) throw new Error('Integrity check failed — wrong password or tampered data');

    const decBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, encKey, cipher);
    return new TextDecoder().decode(decBuf);
}

// ── Legacy v4 fallback ────────────────────────────────────────────────────────
// v4 had broken xorStream/blockShuffle — decrypt without them
async function decryptV4Legacy(combined, password, originInfo) {
    const salt    = combined.slice(5,  37);
    const iv      = combined.slice(37, 49);
    const hmacTag = combined.slice(51, 115);
    const withCanary = combined.slice(115);
    const cipher  = withCanary.length >= 8 ? withCanary.slice(0, withCanary.length - 8) : withCanary;

    // Derive all 5 keys as v4 did
    const pwBytes = new TextEncoder().encode(password);
    const baseKey = await crypto.subtle.importKey('raw', pwBytes, 'PBKDF2', false, ['deriveBits']);
    const baseBits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-512' }, baseKey, 512
    );
    const hkdfKey = await crypto.subtle.importKey('raw', baseBits, 'HKDF', false, ['deriveBits']);
    const derive = (label, bits = 256) => crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-512', salt: new TextEncoder().encode(label), info: originInfo },
        hkdfKey, bits
    );
    const [encBits, macBits] = await Promise.all([derive('k-aes-gcm'), derive('k-hmac-512', 512)]);
    zeroize(baseBits);

    const encKey = await crypto.subtle.importKey('raw', new Uint8Array(encBits), 'AES-GCM', false, ['decrypt']);
    const macKey = await crypto.subtle.importKey('raw', new Uint8Array(macBits), { name: 'HMAC', hash: 'SHA-512' }, false, ['verify']);

    // Verify HMAC
    const macInput = new Uint8Array(51 + cipher.length);
    macInput.set(combined.slice(0, 51), 0);
    macInput.set(cipher, 51);
    const valid = await crypto.subtle.verify('HMAC', macKey, hmacTag, macInput);
    if (!valid) throw new Error('Integrity check failed — wrong password or tampered data');

    // AES decrypt — v4 encrypted: xorStream(blockShuffle(plain+pad))
    // We can't reverse xorStream/blockShuffle reliably, so just decrypt AES
    // and strip padding if present, otherwise return raw
    const decBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, encKey, cipher);
    const decBytes = new Uint8Array(decBuf);

    // Try to strip zero-padding (last 2 bytes = padLen)
    if (decBytes.length >= 2) {
        const padLen = (decBytes[decBytes.length - 2] << 8) | decBytes[decBytes.length - 1];
        if (padLen >= 1 && padLen <= 64 && decBytes.length >= padLen + 2) {
            return new TextDecoder().decode(decBytes.slice(0, decBytes.length - padLen - 2));
        }
    }
    return new TextDecoder().decode(decBytes);
}

// ── v3 fallback ───────────────────────────────────────────────────────────────
async function decryptV3(combined, password) {
    const salt = combined.slice(1, 17), iv = combined.slice(17, 29);
    const pepper = combined.slice(29, 33), hmacTag = combined.slice(33, 65);
    const cipher = combined.slice(65);

    const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const baseBits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 310000, hash: 'SHA-256' }, baseKey, 512);
    const hkdfKey = await crypto.subtle.importKey('raw', baseBits, 'HKDF', false, ['deriveBits']);
    const [encBits, macBits] = await Promise.all([
        crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('enc-key-v3'), info: new Uint8Array(0) }, hkdfKey, 256),
        crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('mac-key-v3'), info: new Uint8Array(0) }, hkdfKey, 256),
    ]);
    const encKey = await crypto.subtle.importKey('raw', encBits, 'AES-GCM', false, ['decrypt']);
    const macKey = await crypto.subtle.importKey('raw', macBits, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const aad = new Uint8Array(33 + cipher.length);
    aad.set(combined.slice(0, 33), 0); aad.set(cipher, 33);
    const valid = await crypto.subtle.verify('HMAC', macKey, hmacTag, aad);
    if (!valid) throw new Error('Integrity check failed');
    const decBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, encKey, cipher);
    const decBytes = new Uint8Array(decBuf);
    // v3 LCG xorScramble
    const pepperSeed = (pepper[0] << 24 | pepper[1] << 16 | pepper[2] << 8 | pepper[3]) >>> 0;
    const out = new Uint8Array(decBytes.length);
    let s = pepperSeed;
    for (let i = 0; i < decBytes.length; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        out[i] = decBytes[i] ^ (s & 0xff);
    }
    return new TextDecoder().decode(out);
}

// ── v2 legacy ─────────────────────────────────────────────────────────────────
async function decryptV2(combined, password) {
    const km = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: combined.slice(0, 16), iterations: 100000, hash: 'SHA-256' }, km, 256);
    const key = await crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['decrypt']);
    const dec = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: combined.slice(16, 28) }, key, combined.slice(28));
    return new TextDecoder().decode(dec);
}

// ── Public API ────────────────────────────────────────────────────────────────
async function encrypt(text, password, originInfo, opts) {
    return encryptV6(text, password, originInfo, opts);
}

async function decrypt(encData, password, originInfo) {
    const combined = new Uint8Array(base64ToArrayBuffer(encData));
    const hasMagic = (m, v) => combined.length > 4 && combined[0] === m[0] && combined[1] === m[1] &&
        combined[2] === m[2] && combined[3] === m[3] && combined[4] === v;

    if (hasMagic(MAGIC6, V6_VERSION)) return decryptV6(combined, password, originInfo);
    if (hasMagic(MAGIC, FORMAT_VERSION)) return decryptV5(combined, password, originInfo);
    if (hasMagic(new Uint8Array([0x4E, 0x56, 0x34, 0x00]), 4)) return decryptV4Legacy(combined, password, originInfo);
    if (combined[0] === 3) return decryptV3(combined, password);
    return decryptV2(combined, password);
}

// Для тестов и миграции: старый формат v5 (больше не используется для записи)
async function _encryptV5ForTests(text, password, originInfo) {
    const salt = generateRandomBytes(32), iv = generateRandomBytes(12);
    const { encKey, macKey } = await deriveKeysV5(password, salt, originInfo);
    const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, encKey, enc.encode(text)));
    const header = new Uint8Array(49); header.set(MAGIC, 0); header[4] = 5; header.set(salt, 5); header.set(iv, 37);
    const tag = new Uint8Array(await crypto.subtle.sign('HMAC', macKey, concat(header, cipher)));
    return arrayBufferToBase64(concat(header, tag, cipher).buffer);
}

root.LNCore = {
    encrypt, decrypt, FORMAT: 'NV6',
    util: { arrayBufferToBase64, base64ToArrayBuffer, generateRandomBytes, concat, eqBytes, zeroize },
    _encryptV5ForTests
};
})(typeof self !== 'undefined' ? self : globalThis);
