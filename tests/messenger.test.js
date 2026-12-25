// node tests/messenger.test.js
require('../js/vendor/pqc-prims.js'); require('../js/pq-crypto.js'); require('../js/msg-core.js');
const L = globalThis.LNPQ, M = globalThis.LNMsg;
let failed = 0; const ok = (n, c) => { console.log((c ? 'ok   ' : 'FAIL ') + n); if (!c) failed++; };
const sdp = 'v=0\r\na=ice-ufrag:abcd\r\na=ice-pwd:abcdefghijklmnopqrstuv\r\na=fingerprint:sha-256 ' + Array(32).fill('AB').join(':') + '\r\na=candidate:1 1 udp 2122260223 192.168.1.5 50000 typ host\r\n';
const throws = async f => { try { await f(); return false; } catch { return true; } };
(async () => {
    const a = L.generateIdentity(), b = L.generateIdentity(), e = L.generateIdentity();
    const offer = await M.makeCode('o', sdp, L.publicText(a), 'Alice'), answer = await M.makeCode('a', sdp, L.publicText(b), 'Bob');
    const po = M.parseCode(offer, 'o'), pa = M.parseCode(answer, 'a');
    ok('code fits one QR (' + offer.length + ' chars)', offer.length < 900);
    ok('sdp is rebuilt', M.toSdp(po).includes('a=candidate:1 1 udp') && M.toSdp(po).includes('a=setup:actpass'));
    ok('wrong kind rejected', await throws(() => M.parseCode(offer, 'a')));
    ok('garbage rejected', await throws(() => M.parseCode('LNM1.%%%', 'o')));
    const pair = (idA, idB) => {
        const wire = []; let A, B; const got = [];
        A = M.createSession({ initiator: true, identity: idA, offer, answer, peerKeyHash: pa.k, send: s => wire.push(['B', s]) });
        B = M.createSession({ initiator: false, identity: idB, offer, answer, peerKeyHash: po.k, send: s => wire.push(['A', s]) });
        const pump = async () => { while (wire.length) { const [to, s] = wire.shift(); got.push([to, await (to === 'A' ? A : B).receive(s), s]); } };
        return { A, B, wire, got, pump };
    };
    const s = pair(a, b); await s.A.start(); await s.pump();
    ok('handshake completes', s.got.filter(g => g[1].type === 'ready').length === 2);
    ok('same safety number', s.got[0][1].peer.safety === s.got[1][1].peer.safety);
    await s.A.sendMessage('привет'); await s.A.sendMessage('второе'); await s.pump(); await s.B.sendMessage('ответ'); await s.pump();
    const msgs = s.got.filter(g => g[1].type === 'message');
    ok('messages decrypt in order', msgs.map(g => g[1].text).join() === 'привет,второе,ответ');
    ok('no plaintext on the wire', !s.got.some(g => g[2].includes('привет')));
    ok('replay rejected', await throws(() => s.B.receive(msgs[0][2])));
    await s.A.sendMessage('x'); const f = JSON.parse(s.wire.shift()[1]); f.b = (f.b[0] === 'A' ? 'B' : 'A') + f.b.slice(1);
    ok('tampering rejected', await throws(() => s.B.receive(JSON.stringify(f))));
    const m = pair(e, b); await m.A.start(); ok('impostor key rejected', await throws(() => m.pump()));
    console.log(failed ? failed + ' FAILED' : 'ALL PASSED'); process.exit(failed ? 1 : 0);
})();
