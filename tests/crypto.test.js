// node tests/crypto.test.js  — проверка формата NV6, обратной совместимости (NV5) и PQ-обмена LNS1
const fs = require('fs'), vm = require('vm'), path = require('path');
const root = path.join(__dirname, '..');
const ctx = { crypto: require('crypto').webcrypto, TextEncoder, TextDecoder, btoa, atob, console, Uint8Array, DataView };
ctx.self = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
for (const f of ['js/vendor/pqc-prims.js', 'js/note-crypto-core.js', 'js/pq-crypto.js'])
    vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
const { LNCore, LNPQ } = ctx;
let fail = 0; const ok = (n, c) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fail++; };
(async () => {
    const origin = new TextEncoder().encode('https://example.test');
    const txt = 'Заметка 📝 ' + 'ж'.repeat(5000);
    const e6 = await LNCore.encrypt(txt, 'pw-123', origin);
    const raw = Buffer.from(e6, 'base64');
    ok('v6 magic NV6 + version 6', raw.slice(0, 4).toString('latin1') === 'NV6\0' && raw[4] === 6);
    ok('v6 roundtrip', await LNCore.decrypt(e6, 'pw-123', origin) === txt);
    ok('v6 wrong password rejected', await LNCore.decrypt(e6, 'bad', origin).then(() => false, () => true));
    ok('v6 other origin rejected', await LNCore.decrypt(e6, 'pw-123', new TextEncoder().encode('https://evil.test')).then(() => false, () => true));
    const t1 = Buffer.from(raw); t1[raw.length - 3] ^= 1;
    ok('v6 ciphertext tamper rejected', await LNCore.decrypt(t1.toString('base64'), 'pw-123', origin).then(() => false, () => true));
    const t2 = Buffer.from(raw); t2[9] ^= 1; // iteration count tamper
    ok('v6 header tamper rejected', await LNCore.decrypt(t2.toString('base64'), 'pw-123', origin).then(() => false, () => true));
    const t3 = Buffer.from(raw); t3.writeUInt32BE(2 ** 31, 6);
    ok('v6 absurd iteration count rejected fast', await LNCore.decrypt(t3.toString('base64'), 'pw-123', origin).then(() => false, e => /Invalid key-derivation/.test(e.message)));
    const e5 = await LNCore._encryptV5ForTests(txt, 'pw-123', origin);
    ok('legacy v5 still decrypts', await LNCore.decrypt(e5, 'pw-123', origin) === txt);
    const r = await LNPQ.selfTest();
    r.forEach(([n, c]) => ok('PQ: ' + n, c));
    const a = LNPQ.generateIdentity(), pt = LNPQ.publicText(a);
    ok('public key parses + fingerprint', (await LNPQ.fingerprint(pt)).split(' ').length === 10 && pt.startsWith('LNPK1.'));
    let bad = false; try { LNPQ.parsePublic(pt.slice(0, -10)); } catch { bad = true; }
    ok('truncated public key rejected', bad);
    console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED'); process.exit(fail ? 1 : 0);
})();
