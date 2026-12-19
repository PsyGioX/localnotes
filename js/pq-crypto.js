/*
 * Local Notes — post-quantum sharing layer (LNPQ).
 * Copyright (c) 2026 PsyGioX. Licensed under the MIT License.
 *
 * Зачем это нужно. Симметричное шифрование хранилища и файлов .note (AES-256-GCM, SHA-512) уже
 * устойчиво к квантовым атакам: алгоритм Гровера снижает стойкость 256-битного ключа лишь до
 * ~128 бит. Квантово уязвимы асимметричные схемы (RSA, ECDH, ECDSA) — их ломает алгоритм Шора,
 * а перехваченный сегодня трафик/файл можно расшифровать потом («harvest now, decrypt later»).
 * Поэтому всё, что передаётся ДРУГОМУ человеку по открытому ключу, здесь построено на
 * гибриде NIST-стандартов (как требуют CNSA 2.0 и рекомендации Google / OpenAI / Anthropic):
 *
 *   • обмен ключами:  X25519  +  ML-KEM-1024 (FIPS 203)  → HKDF-SHA-512  → AES-256-GCM
 *                     (взломать нужно ОБА алгоритма, поэтому гибрид не слабее лучшего из них)
 *   • подпись:        ML-DSA-87 (FIPS 204), подпись и ключ отправителя лежат ВНУТРИ шифртекста,
 *                     так что посторонний не видит, кто отправил сообщение
 *
 * Формат сообщения LNS1 (binary, затем base64 в «броне»):
 *   "LNS1"(4) | suite(1) | x25519_epk(32) | mlkem_ct(1568) | iv(12) | AES-256-GCM(payload), AAD = всё до iv включительно
 *   payload  = flag(1) [ | sender_pubkey | ml-dsa signature ] | utf8 plaintext
 *
 * Примитивы: js/vendor/pqc-prims.js (@noble/post-quantum, @noble/curves; аудированные, MIT).
 */
(function (root) {
    'use strict';

    const P = root.LNPQC_PRIMS;
    const enc = new TextEncoder();
    const dec = new TextDecoder();

    const SUITE = 1; // 1 = X25519 + ML-KEM-1024 / ML-DSA-87 / AES-256-GCM / HKDF-SHA-512
    const MAGIC = enc.encode('LNS1');
    const SIG_CONTEXT = enc.encode('LocalNotes/LNS1/sig');
    const ARMOR_BEGIN = '-----BEGIN LOCALNOTES PQ MESSAGE-----';
    const ARMOR_END = '-----END LOCALNOTES PQ MESSAGE-----';
    const PK_PREFIX = 'LNPK1.';

    function need() {
        if (!P || !P.ml_kem1024 || !P.ml_dsa87 || !P.x25519) throw new Error('Post-quantum primitives are not loaded');
    }
    function L() {
        need();
        return {
            xPk: 32, xSk: 32,
            kPk: P.ml_kem1024.lengths.publicKey, kSk: P.ml_kem1024.lengths.secretKey, kCt: P.ml_kem1024.lengths.cipherText,
            dPk: P.ml_dsa87.lengths.publicKey, dSk: P.ml_dsa87.lengths.secretKey, dSig: P.ml_dsa87.lengths.signature
        };
    }

    // ── helpers ──────────────────────────────────────────────────────────────
    function concat(...parts) {
        const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0;
        for (const p of parts) { out.set(p, o); o += p.length; }
        return out;
    }
    function b64(bytes) {
        let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(s);
    }
    function unb64(str) {
        const s = atob(str), out = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
        return out;
    }
    const b64u = bytes => b64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const unb64u = str => { str = str.replace(/-/g, '+').replace(/_/g, '/'); while (str.length % 4) str += '='; return unb64(str); };
    const sha512 = async bytes => new Uint8Array(await crypto.subtle.digest('SHA-512', bytes));

    async function hkdf(ikm, salt, info, bytes) {
        const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
        return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-512', salt, info }, k, bytes * 8));
    }

    // ── identity ─────────────────────────────────────────────────────────────
    /** Генерирует новую PQ-личность. Секретные ключи возвращаются как Uint8Array. */
    function generateIdentity() {
        need();
        const x = P.x25519.keygen();
        const k = P.ml_kem1024.keygen();
        const d = P.ml_dsa87.keygen();
        return { suite: SUITE, created: Date.now(), xsk: x.secretKey, xpk: x.publicKey, ksk: k.secretKey, kpk: k.publicKey, dsk: d.secretKey, dpk: d.publicKey };
    }

    function publicBytes(id) { return concat(new Uint8Array([SUITE]), id.xpk, id.kpk, id.dpk); }
    function publicText(id) { return PK_PREFIX + b64u(publicBytes(id)); }

    function parsePublic(text) {
        const l = L();
        text = String(text || '').trim().replace(/\s+/g, '');
        if (!text.startsWith(PK_PREFIX)) throw new Error('Not a Local Notes public key');
        let bytes;
        try { bytes = unb64u(text.slice(PK_PREFIX.length)); } catch { throw new Error('Public key is damaged'); }
        if (bytes[0] !== SUITE) throw new Error('Unsupported key suite');
        if (bytes.length !== 1 + l.xPk + l.kPk + l.dPk) throw new Error('Public key has the wrong length');
        let o = 1;
        const xpk = bytes.slice(o, o += l.xPk), kpk = bytes.slice(o, o += l.kPk), dpk = bytes.slice(o, o += l.dPk);
        return { suite: SUITE, xpk, kpk, dpk, bytes };
    }

    /** Отпечаток ключа — для сверки «из рук в руки»: 10 групп по 4 hex (160 бит). */
    async function fingerprint(idOrText) {
        const bytes = typeof idOrText === 'string' ? parsePublic(idOrText).bytes : publicBytes(idOrText);
        const h = await sha512(bytes);
        const hex = Array.from(h.slice(0, 20), x => x.toString(16).padStart(2, '0')).join('');
        return hex.match(/.{4}/g).join(' ');
    }

    function serializeIdentity(id) {
        return { v: 1, suite: id.suite, created: id.created, xsk: b64(id.xsk), xpk: b64(id.xpk), ksk: b64(id.ksk), kpk: b64(id.kpk), dsk: b64(id.dsk), dpk: b64(id.dpk) };
    }
    function deserializeIdentity(o) {
        if (!o || o.v !== 1 || o.suite !== SUITE) throw new Error('Unsupported identity record');
        return { suite: SUITE, created: o.created, xsk: unb64(o.xsk), xpk: unb64(o.xpk), ksk: unb64(o.ksk), kpk: unb64(o.kpk), dsk: unb64(o.dsk), dpk: unb64(o.dpk) };
    }

    // ── hybrid KEM key schedule ──────────────────────────────────────────────
    // ikm = ss_mlkem || ss_x25519; в info входят все публичные значения (как в X-Wing),
    // чтобы ключ был привязан к конкретному шифртексту и получателю.
    async function sessionKey(ssK, ssX, epk, ct, rXpk, rKpk) {
        const info = concat(enc.encode('LNS1/session'), new Uint8Array([SUITE]), epk, await sha512(ct), rXpk, await sha512(rKpk));
        const ikm = concat(ssK, ssX);
        const key = await hkdf(ikm, enc.encode('LNS1/hybrid-kem'), info, 32);
        ikm.fill(0);
        return crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt', 'decrypt']);
    }

    // ── seal / open ──────────────────────────────────────────────────────────
    /**
     * Шифрует текст для получателя (его публичный ключ LNPK1.…).
     * Если передан senderIdentity — внутри шифртекста кладётся ML-DSA-подпись и открытый ключ отправителя.
     * @returns {Promise<string>} armored-текст
     */
    async function seal(plaintext, recipientPublicText, senderIdentity) {
        const l = L();
        const r = parsePublic(recipientPublicText);
        const msg = enc.encode(String(plaintext));

        const ex = P.x25519.keygen();
        const ssX = P.x25519.getSharedSecret(ex.secretKey, r.xpk);
        const { cipherText: ct, sharedSecret: ssK } = P.ml_kem1024.encapsulate(r.kpk);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const hdr = concat(MAGIC, new Uint8Array([SUITE]), ex.publicKey, ct, iv);
        const key = await sessionKey(ssK, ssX, ex.publicKey, ct, r.xpk, r.kpk);

        let payload;
        if (senderIdentity) {
            const toSign = concat(enc.encode('LNS1/sig'), hdr, await sha512(r.bytes), await sha512(msg));
            const sig = P.ml_dsa87.sign(toSign, senderIdentity.dsk, { context: SIG_CONTEXT });
            payload = concat(new Uint8Array([1]), publicBytes(senderIdentity), sig, msg);
        } else {
            payload = concat(new Uint8Array([0]), msg);
        }
        const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: hdr }, key, payload));
        ssK.fill(0); ssX.fill(0); ex.secretKey.fill(0); payload.fill(0);
        return armor(concat(hdr, body));
    }

    /**
     * Расшифровывает сообщение своей личностью.
     * @returns {Promise<{text:string, signed:boolean, verified:boolean, senderPublic:string|null, senderFingerprint:string|null}>}
     */
    async function open(armored, identity) {
        const l = L();
        const bytes = unarmor(armored);
        const hdrLen = 4 + 1 + l.xPk + l.kCt + 12;
        if (bytes.length < hdrLen + 17) throw new Error('Message is damaged');
        for (let i = 0; i < 4; i++) if (bytes[i] !== MAGIC[i]) throw new Error('Not a Local Notes PQ message');
        if (bytes[4] !== SUITE) throw new Error('Unsupported message suite');
        let o = 5;
        const epk = bytes.slice(o, o += l.xPk), ct = bytes.slice(o, o += l.kCt), iv = bytes.slice(o, o += 12);
        const hdr = bytes.slice(0, hdrLen), body = bytes.slice(hdrLen);

        const ssX = P.x25519.getSharedSecret(identity.xsk, epk);
        const ssK = P.ml_kem1024.decapsulate(ct, identity.ksk); // implicit rejection: неверный ключ → мусорный секрет → GCM упадёт
        const key = await sessionKey(ssK, ssX, epk, ct, identity.xpk, identity.kpk);
        let payload;
        try {
            payload = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: hdr }, key, body));
        } catch {
            throw new Error('Cannot decrypt: this message was not encrypted for your key, or it was modified');
        } finally { ssK.fill(0); ssX.fill(0); }

        const out = { text: '', signed: false, verified: false, senderPublic: null, senderFingerprint: null };
        let p = 1;
        if (payload[0] === 1) {
            const pubLen = 1 + l.xPk + l.kPk + l.dPk;
            const senderBytes = payload.slice(p, p += pubLen);
            const sig = payload.slice(p, p += l.dSig);
            const msg = payload.slice(p);
            out.signed = true;
            out.text = dec.decode(msg);
            try {
                const senderText = PK_PREFIX + b64u(senderBytes);
                const sender = parsePublic(senderText);
                const toSign = concat(enc.encode('LNS1/sig'), hdr, await sha512(publicBytes(identity)), await sha512(msg));
                out.verified = !!P.ml_dsa87.verify(sig, toSign, sender.dpk, { context: SIG_CONTEXT });
                out.senderPublic = senderText;
                out.senderFingerprint = await fingerprint(senderText);
            } catch { out.verified = false; }
        } else {
            out.text = dec.decode(payload.slice(1));
        }
        payload.fill(0);
        return out;
    }

    function armor(bytes) {
        const s = b64(bytes);
        return ARMOR_BEGIN + '\n' + s.match(/.{1,76}/g).join('\n') + '\n' + ARMOR_END + '\n';
    }
    function unarmor(text) {
        let t = String(text || '').trim();
        const a = t.indexOf(ARMOR_BEGIN), z = t.indexOf(ARMOR_END);
        if (a < 0 || z < 0) throw new Error('Not a Local Notes PQ message');
        t = t.slice(a + ARMOR_BEGIN.length, z).replace(/\s+/g, '');
        try { return unb64(t); } catch { throw new Error('Message is damaged'); }
    }

    // ── self-test ────────────────────────────────────────────────────────────
    /** Быстрая проверка: roundtrip, подпись, отказ при подмене. Возвращает массив [название, ok]. */
    async function selfTest() {
        const res = [];
        const check = (name, ok) => res.push([name, !!ok]);
        const alice = generateIdentity(), bob = generateIdentity(), eve = generateIdentity();
        const text = 'Привет, квантовый мир ✓ — ' + 'x'.repeat(2000);
        const m1 = await seal(text, publicText(bob), alice);
        const o1 = await open(m1, bob);
        check('hybrid X25519+ML-KEM-1024 roundtrip', o1.text === text);
        check('ML-DSA-87 signature verifies', o1.signed && o1.verified && o1.senderPublic === publicText(alice));
        let wrong = false; try { await open(m1, eve); } catch { wrong = true; }
        check('other key cannot decrypt', wrong);
        const bytes = unarmor(m1); bytes[bytes.length - 5] ^= 1;
        let tampered = false; try { await open(armor(bytes), bob); } catch { tampered = true; }
        check('tampering is detected', tampered);
        const m2 = await seal('anon', publicText(bob), null);
        const o2 = await open(m2, bob);
        check('unsigned message works', o2.text === 'anon' && !o2.signed);
        check('identity serialization', (await fingerprint(deserializeIdentity(serializeIdentity(alice)))) === (await fingerprint(alice)));
        return res;
    }

    root.LNPQ = {
        SUITE, SUITE_NAME: 'X25519 + ML-KEM-1024 / ML-DSA-87 / AES-256-GCM',
        generateIdentity, publicText, parsePublic, fingerprint,
        serializeIdentity, deserializeIdentity, seal, open, selfTest,
        ready: () => !!(P && P.ml_kem1024)
    };
})(typeof self !== 'undefined' ? self : globalThis);
