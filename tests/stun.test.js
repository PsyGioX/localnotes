// node tests/stun.test.js — подбор STUN-сервера: без сети, проверка подменяется.
const stun = require('../js/stun.js');
const assert = require('assert');
const mem = (v = {}) => ({ getItem: k => v[k] || null, setItem: (k, x) => { v[k] = x; }, data: v });
const only = good => s => s === good ? Promise.resolve(s) : Promise.reject(new Error('dead'));
(async () => {
    const list = stun.list();
    assert(list.length > 200);
    assert(list.every(stun.allowed), 'no .ru in the list');
    assert(!stun.allowed('stun.sipnet.ru:3478') && !stun.allowed('STUN.X.RU.:3478'));

    const s = mem();
    assert.strictEqual(await stun.pick({ check: only(list[0]), storage: s }), 'stun:' + list[0]);
    assert.strictEqual(s.data.lnStunGood, list[0]);
    // первые серверы мертвы — берётся следующий рабочий
    assert.strictEqual(await stun.pick({ check: only(list[7]), storage: s }), 'stun:' + list[7]);
    // запомненный проверяется первым и один
    const seen = [];
    await stun.pick({ check: x => { seen.push(x); return Promise.resolve(x); }, storage: s });
    assert.deepStrictEqual(seen, [list[7]]);
    // подсунутый в память .ru не используется
    const asked = [];
    await stun.pick({ check: x => { asked.push(x); return Promise.resolve(x); }, storage: mem({ lnStunGood: 'stun.sipnet.ru:3478' }) });
    assert(asked.every(stun.allowed));
    assert.strictEqual(await stun.pick({ check: () => Promise.reject(new Error('dead')), storage: mem() }), null);
    console.log('ALL PASSED');
})().catch(e => { console.error('FAILED', e); process.exit(1); });

const s = (ip, port) => `candidate:1 1 udp 1 ${ip} ${port} typ srflx raddr 0.0.0.0 rport 0`;
assert.strictEqual(stun.summarize([s('1.2.3.4', 1000), s('1.2.3.4', 2000)]).symmetric, true);
assert.strictEqual(stun.summarize([s('1.2.3.4', 1000)]).symmetric, false);
assert.strictEqual(stun.summarize([]).srflx, false);
