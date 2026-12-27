/*
 * Local Notes — protocol of the peer-to-peer messenger (LNM1).
 * Copyright (c) 2026 PsyGioX. Licensed under the MIT License.
 *
 * Сервера нет. Два устройства соединяются напрямую (WebRTC), а «приглашение» и «ответ» передаются
 * QR-кодом или текстом. В коде лежит отпечаток PQ-ключа его владельца и отпечаток DTLS, поэтому
 * подменить собеседника, не подменив сам QR-код, нельзя.
 *
 * Поверх канала — собственный слой, не зависящий от квантово-уязвимого DTLS:
 *   одноразовые X25519 + ML-KEM-1024  → HKDF-SHA-512 → две цепочки ключей;
 *   подписи ML-DSA-87 поверх обоих QR-кодов и всего рукопожатия;
 *   каждое сообщение — отдельный ключ AES-256-GCM (HMAC-ратчет).
 */
(function (root) {
    'use strict';
    const enc = new TextEncoder(), dec = new TextDecoder();
    const PREFIX = 'LNM1.';
    const CTX = enc.encode('LocalNotes/LNM1/sig');
    const MAX_TEXT = 8000;
    const MAX_BODY = 64000;   // один кадр; большие файлы режутся на части уровнем выше

    const concat = (...p) => { const o = new Uint8Array(p.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
    const b64 = b => { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
    const unb64 = s => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
    const sha512 = async b => new Uint8Array(await crypto.subtle.digest('SHA-512', b));
    const same = (a, b) => a.length === b.length && a.reduce((d, x, i) => d | (x ^ b[i]), 0) === 0;
    // каждое поле с длиной, чтобы границы полей нельзя было сдвинуть
    const pack = (...parts) => concat(...parts.map(p => concat(new Uint8Array([p.length >>> 24, p.length >>> 16 & 255, p.length >>> 8 & 255, p.length & 255]), p)));

    const keyHash = async publicText => (await sha512(root.LNPQ.parsePublic(publicText).bytes)).slice(0, 32);

    // ── компактный код приглашения/ответа вместо полного SDP ─────────────────
    function sdpParts(sdp) {
        const one = re => { const m = sdp.match(re); if (!m) throw new Error('bad sdp'); return m[1].trim(); };
        const TYPES = { host: 0, srflx: 1, relay: 2 }, found = [];
        for (const m of sdp.matchAll(/^a=candidate:\S+ 1 udp \d+ (\S+) (\d+) typ (host|srflx|relay)/gmi)) found.push([m[1], +m[2], TYPES[m[3].toLowerCase()]]);
        const cands = found.sort((a, b) => b[2] - a[2]).slice(0, 8);   // relay и внешний адрес не должны вытесняться локальными
        return {
            u: one(/^a=ice-ufrag:(.*)$/m), p: one(/^a=ice-pwd:(.*)$/m),
            f: b64(Uint8Array.from(one(/^a=fingerprint:sha-256 (.*)$/mi).split(':'), h => parseInt(h, 16))), c: cands
        };
    }
    async function makeCode(type, sdp, publicText, name) {
        const o = Object.assign({ t: type, k: b64(await keyHash(publicText)), n: String(name || '').slice(0, 40) }, sdpParts(sdp));
        return PREFIX + b64(enc.encode(JSON.stringify(o)));
    }
    function parseCode(text, type) {
        text = String(text || '').replace(/\s+/g, '');
        if (!text.startsWith(PREFIX) || text.length > 4000) throw new Error('code');
        let o;
        try { o = JSON.parse(dec.decode(unb64(text.slice(PREFIX.length)))); } catch { throw new Error('code'); }
        const safe = s => typeof s === 'string' && /^[A-Za-z0-9+/=_-]{4,256}$/.test(s);
        if (!o || o.t !== type) throw new Error(o && (o.t === 'o' || o.t === 'a') ? 'kind' : 'code');
        if (!safe(o.u) || !safe(o.p) || !safe(o.f) || !safe(o.k) || !Array.isArray(o.c) || o.c.length > 8) throw new Error('code');
        for (const c of o.c) if (!Array.isArray(c) || !/^[0-9a-fA-F.:]{3,45}$|^[A-Za-z0-9-]{1,63}\.local$/.test(c[0]) || !(c[1] > 0 && c[1] < 65536)) throw new Error('code');
        if (unb64(o.f).length !== 32 || unb64(o.k).length !== 32) throw new Error('code');
        o.n = String(o.n || '').slice(0, 40); o.raw = text;
        return o;
    }
    function toSdp(o) {
        const fp = Array.from(unb64(o.f), x => x.toString(16).padStart(2, '0').toUpperCase()).join(':');
        const lines = ['v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE 0',
            'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
            'a=ice-ufrag:' + o.u, 'a=ice-pwd:' + o.p, 'a=fingerprint:sha-256 ' + fp,
            'a=setup:' + (o.t === 'o' ? 'actpass' : 'active'), 'a=mid:0', 'a=sctp-port:5000', 'a=max-message-size:262144'];
        o.c.forEach((c, i) => lines.push(`a=candidate:${i + 1} 1 udp ${[2122260223, 1694498815, 41885439][c[2] === 2 ? 2 : c[2] ? 1 : 0] - i} ${c[0]} ${c[1]} typ ${c[2] === 2 ? 'relay raddr 0.0.0.0 rport 0' : c[2] ? 'srflx raddr 0.0.0.0 rport 0' : 'host'}`));
        return lines.join('\r\n') + '\r\n';
    }

    // ── session ──────────────────────────────────────────────────────────────
    const hmac = async (key, byte) => {
        const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
        return new Uint8Array(await crypto.subtle.sign('HMAC', k, new Uint8Array([byte]))).slice(0, 32);
    };
    const nonce = n => { const iv = new Uint8Array(12); new DataView(iv.buffer).setUint32(8, n); return iv; };

    /**
     * @param {{initiator:boolean, identity:object, offer:string, answer:string, peerKeyHash:string, send:function(string)}} o
     * Возвращает { start(), receive(str) → событие, sendMessage(text) → id }.
     */
    function createSession(o) {
        const P = root.LNPQC_PRIMS;
        const myPub = root.LNPQ.publicText(o.identity);
        let eph = null, h1 = null, base = null, tx = null, rx = null, txN = 0, rxN = 0, peer = null, queue = Promise.resolve(), txQueue = Promise.resolve();
        const transcript = async () => base || (base = await sha512(pack(enc.encode('LNM1'), enc.encode(o.offer), enc.encode(o.answer))));
        const sign = bytes => P.ml_dsa87.sign(bytes, o.identity.dsk, { context: CTX });

        async function checkPeer(pub, sig, signed) {
            const parsed = root.LNPQ.parsePublic(pub);
            if (!same((await sha512(parsed.bytes)).slice(0, 32), unb64(o.peerKeyHash))) throw new Error('identity');
            if (!P.ml_dsa87.verify(sig, signed, parsed.dpk, { context: CTX })) throw new Error('signature');
        }
        async function derive(ssK, ssX, h2, peerPub) {
            const ikm = concat(ssK, ssX);
            const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
            const okm = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-512', salt: await transcript(), info: concat(enc.encode('LNM1/root'), h2) }, k, 512));
            tx = okm.slice(o.initiator ? 0 : 32, o.initiator ? 32 : 64);
            rx = okm.slice(o.initiator ? 32 : 0, o.initiator ? 64 : 32);
            ikm.fill(0); ssK.fill(0); ssX.fill(0); okm.fill(0);
            const two = [myPub, peerPub].sort();
            const h = await sha512(pack(enc.encode('LNM1/safety'), enc.encode(two[0]), enc.encode(two[1])));
            const safety = Array.from({ length: 6 }, (_, i) => String(((h[i * 3] << 16) | (h[i * 3 + 1] << 8) | h[i * 3 + 2]) % 100000).padStart(5, '0')).join(' ');
            peer = { pub: peerPub, fingerprint: await root.LNPQ.fingerprint(peerPub), safety };
        }

        async function start() {
            if (!o.initiator) return;
            const x = P.x25519.keygen(), k = P.ml_kem1024.keygen();
            eph = { xsk: x.secretKey, ksk: k.secretKey };
            h1 = pack(enc.encode('I'), enc.encode(myPub), x.publicKey, k.publicKey);
            o.send(JSON.stringify({ t: 'h1', pub: myPub, x: b64(x.publicKey), ek: b64(k.publicKey), sig: b64(sign(concat(await transcript(), h1))) }));
        }

        async function handle(raw) {
            if (typeof raw !== 'string' || raw.length > 120000) throw new Error('frame');
            const m = JSON.parse(raw);
            if (m.t === 'h1' && !o.initiator && !peer) {
                const xpk = unb64(m.x), ek = unb64(m.ek);
                const mine = pack(enc.encode('I'), enc.encode(String(m.pub)), xpk, ek);
                await checkPeer(m.pub, unb64(m.sig), concat(await transcript(), mine));
                const x = P.x25519.keygen();
                const { cipherText, sharedSecret } = P.ml_kem1024.encapsulate(ek);
                const h2 = await sha512(pack(mine, enc.encode('R'), enc.encode(myPub), x.publicKey, cipherText));
                await derive(sharedSecret, P.x25519.getSharedSecret(x.secretKey, xpk), h2, m.pub);
                x.secretKey.fill(0);
                o.send(JSON.stringify({ t: 'h2', pub: myPub, x: b64(x.publicKey), ct: b64(cipherText), sig: b64(sign(concat(await transcript(), h2))) }));
                return { type: 'ready', peer };
            }
            if (m.t === 'h2' && o.initiator && eph && !peer) {
                const xpk = unb64(m.x), ct = unb64(m.ct);
                const h2 = await sha512(pack(h1, enc.encode('R'), enc.encode(String(m.pub)), xpk, ct));
                await checkPeer(m.pub, unb64(m.sig), concat(await transcript(), h2));
                await derive(P.ml_kem1024.decapsulate(ct, eph.ksk), P.x25519.getSharedSecret(eph.xsk, xpk), h2, m.pub);
                eph.xsk.fill(0); eph.ksk.fill(0); eph = null;
                return { type: 'ready', peer };
            }
            if (m.t === 'm' && rx) {
                if (m.n !== rxN) throw new Error('order');
                const mk = await hmac(rx, 1), next = await hmac(rx, 2);
                const key = await crypto.subtle.importKey('raw', mk, 'AES-GCM', false, ['decrypt']);
                const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce(m.n), additionalData: enc.encode('LNM1/m/' + m.n) }, key, unb64(m.b));
                rx.fill(0); mk.fill(0); rx = next; rxN++;
                const body = JSON.parse(dec.decode(plain));
                return { type: 'message', body, text: String(body.x || '').slice(0, MAX_TEXT), time: Number(body.ts) || Date.now() };
            }
            throw new Error('frame');
        }

        // строго по очереди: ратчет нельзя двигать параллельно
        const receive = raw => { const r = queue.then(() => handle(raw)); queue = r.catch(() => {}); return r; };
        const send = payload => {
            const r = txQueue.then(async () => {
                if (!tx) throw new Error('not ready');
                const json = JSON.stringify(Object.assign({ ts: Date.now() }, payload));
                if (json.length > MAX_BODY) throw new Error('size');
                const n = txN, mk = await hmac(tx, 1), next = await hmac(tx, 2);
                const key = await crypto.subtle.importKey('raw', mk, 'AES-GCM', false, ['encrypt']);
                const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce(n), additionalData: enc.encode('LNM1/m/' + n) }, key, enc.encode(json)));
                o.send(JSON.stringify({ t: 'm', n, b: b64(ct) }));
                tx.fill(0); mk.fill(0); tx = next; txN++;
                return n;
            });
            txQueue = r.catch(() => {}); return r;
        };
        const sendMessage = text => send({ x: String(text).slice(0, MAX_TEXT) });
        return { start, receive, send, sendMessage, destroy() { [tx, rx, eph && eph.xsk, eph && eph.ksk].forEach(k => k && k.fill(0)); tx = rx = eph = null; } };
    }

    root.LNMsg = { MAX_TEXT, MAX_BODY, makeCode, parseCode, toSdp, createSession };
})(typeof self !== 'undefined' ? self : globalThis);
