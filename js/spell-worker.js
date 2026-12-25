// Local spell checker: reads Hunspell dictionaries shipped with the app (resources/dict)
// and checks words by stripping affixes, so big dictionaries never have to be expanded.
// Nothing leaves the device.
'use strict';

const DICT_CACHE = 'ln-dict-v1';
const dicts = new Map();   // code -> Promise<Dictionary>

async function readText(name) {
    const url = new URL('../resources/dict/' + name, self.location.href).href;
    let cache = null;
    try { cache = await caches.open(DICT_CACHE); } catch (e) { /* private mode */ }
    let res = cache && await cache.match(url);
    if (!res) {
        res = await fetch(url);
        if (!res.ok) throw new Error('dictionary ' + name + ': ' + res.status);
        if (cache) { try { await cache.put(url, res.clone()); } catch (e) { /* quota */ } }
    }
    return res.text();
}

function load(code) {
    if (!dicts.has(code)) {
        const p = Promise.all([readText(code + '.aff'), readText(code + '.dic')])
            .then(([aff, dic]) => new Dictionary(aff, dic));
        p.catch(() => dicts.delete(code));
        dicts.set(code, p);
    }
    return dicts.get(code);
}

const escapeClass = s => s.replace(/[\\\]^-]/g, '\\$&');
function condition(cond, atEnd) {
    if (!cond || cond === '.') return null;
    let out = '';
    const re = /\[(\^?)([^\]]*)\]|(.)/gu;
    let m;
    while ((m = re.exec(cond))) {
        if (m[3] !== undefined) out += m[3] === '.' ? '.' : m[3].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        else out += '[' + m[1] + escapeClass(m[2]) + ']';
    }
    return new RegExp(atEnd ? out + '$' : '^' + out, 'u');
}

class Dictionary {
    constructor(aff, dic) {
        this.words = new Map();       // word -> flags, several homonyms joined with '|'
        this.sfx = new Map();         // added text -> rules
        this.pfx = new Map();
        this.maxSfx = 0;
        this.maxPfx = 0;
        this.flagType = 'char';
        this.aliases = [];
        this.iconv = [];
        this.rep = [];
        this.tryChars = '';
        this.ignore = null;
        this.keys = [];
        this.parseAff(aff);
        this.parseDic(dic);
    }

    splitFlags(s) {
        if (!s) return [];
        if (this.flagType === 'num') return s.split(',');
        if (this.flagType === 'long') return s.match(/../g) || [];
        return Array.from(s);
    }

    flagsFrom(s) {
        if (!s) return [];
        if (this.aliases.length && /^\d+$/.test(s)) return this.aliases[+s - 1] || [];
        return this.splitFlags(s);
    }

    parseAff(text) {
        const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
        const cross = new Map();
        let aliasHeader = false;
        for (const line of lines) {
            if (!line || line[0] === '#') continue;
            const p = line.trim().split(/\s+/);
            switch (p[0]) {
                case 'FLAG': this.flagType = p[1] === 'long' ? 'long' : p[1] === 'num' ? 'num' : 'char'; break;
                case 'AF':
                    if (!aliasHeader) aliasHeader = true;
                    else this.aliases.push(this.splitFlags(p[1]));
                    break;
                case 'NEEDAFFIX': this.needAffix = p[1]; break;
                case 'FORBIDDENWORD': this.forbidden = p[1]; break;
                case 'ONLYINCOMPOUND': this.onlyCompound = p[1]; break;
                case 'KEEPCASE': this.keepCase = p[1]; break;
                case 'TRY': this.tryChars = p[1] || ''; break;
                case 'KEY': this.keys = (p[1] || '').toLowerCase().split('|'); break;
                case 'IGNORE': this.ignore = new RegExp('[' + escapeClass(p[1]) + ']', 'gu'); break;
                case 'ICONV': if (p[2] !== undefined) this.iconv.push([p[1], p[2]]); break;
                case 'REP': if (p[2] !== undefined) this.rep.push([p[1].replace(/[\^$]/g, ''), p[2].replace(/_/g, ' ')]); break;
                case 'SFX':
                case 'PFX': {
                    const type = p[0], flag = p[1];
                    if (p.length === 4 && /^[YN]$/.test(p[2])) { cross.set(type + flag, p[2] === 'Y'); break; }
                    const strip = p[2] === '0' ? '' : p[2];
                    const [addRaw, cont] = (p[3] || '').split('/');
                    const add = addRaw === '0' ? '' : addRaw;
                    const isSfx = type === 'SFX';
                    const rule = {
                        flag, strip,
                        cross: cross.get(type + flag),
                        cont: cont ? this.flagsFrom(cont) : null,
                        cond: condition(p[4], isSfx)
                    };
                    const table = isSfx ? this.sfx : this.pfx;
                    if (!table.has(add)) table.set(add, []);
                    table.get(add).push(rule);
                    if (isSfx) this.maxSfx = Math.max(this.maxSfx, add.length);
                    else this.maxPfx = Math.max(this.maxPfx, add.length);
                    break;
                }
            }
        }
        // second-level suffixes: only flags that appear as continuations matter
        this.contSfx = new Set();
        for (const rules of this.sfx.values()) for (const r of rules) if (r.cont) r.cont.forEach(f => this.contSfx.add(f));
    }

    parseDic(text) {
        const lines = text.split('\n');
        for (let i = 1; i < lines.length; i++) {
            let line = lines[i];
            const tab = line.indexOf('\t');
            if (tab >= 0) line = line.slice(0, tab);
            line = line.replace(/\s+[a-z]{2}:.*$/, '').trim();
            if (!line) continue;
            let slash = line.indexOf('/');
            while (slash > 0 && line[slash - 1] === '\\') slash = line.indexOf('/', slash + 1);
            let word = slash > 0 ? line.slice(0, slash) : line;
            const flags = slash > 0 ? line.slice(slash + 1) : '';
            word = word.replace(/\\\//g, '/');
            if (this.ignore) word = word.replace(this.ignore, '');
            const prev = this.words.get(word);
            this.words.set(word, prev === undefined ? flags : prev + '|' + flags);
        }
    }

    // true when some homonym of `stem` carries all the required flags
    entry(stem, need, bare) {
        const raw = this.words.get(stem);
        if (raw === undefined) return false;
        for (const part of raw.split('|')) {
            const flags = this.flagsFrom(part);
            if (this.forbidden && flags.includes(this.forbidden)) return false;
            if (this.onlyCompound && flags.includes(this.onlyCompound)) continue;
            if (bare && this.needAffix && flags.includes(this.needAffix)) continue;
            if (need.every(f => flags.includes(f))) return true;
        }
        return false;
    }

    // rules that could have produced the end (or start) of the word
    *matches(word, suffix) {
        const table = suffix ? this.sfx : this.pfx;
        const max = Math.min(suffix ? this.maxSfx : this.maxPfx, word.length);
        for (let len = 0; len <= max; len++) {
            const add = suffix ? word.slice(word.length - len) : word.slice(0, len);
            const rules = table.get(add);
            if (!rules) continue;
            const rest = suffix ? word.slice(0, word.length - len) : word.slice(len);
            for (const rule of rules) {
                const stem = suffix ? rest + rule.strip : rule.strip + rest;
                if (!stem || (rule.cond && !rule.cond.test(stem))) continue;
                yield [rule, stem];
            }
        }
    }

    suffixed(word, prefix) {
        for (const [rule, stem] of this.matches(word, true)) {
            const need = [rule.flag];
            if (prefix) {
                if (!rule.cross || !prefix.cross) continue;
                if (!(rule.cont && rule.cont.includes(prefix.flag))) need.push(prefix.flag);
            }
            if (this.entry(stem, need)) return true;
            if (!this.contSfx.has(rule.flag)) continue;
            for (const [inner, base] of this.matches(stem, true)) {
                if (!inner.cont || !inner.cont.includes(rule.flag)) continue;
                const n = [inner.flag];
                if (prefix && !inner.cont.includes(prefix.flag)) n.push(prefix.flag);
                if (this.entry(base, n)) return true;
            }
        }
        return false;
    }

    exact(word) {
        if (this.entry(word, [], true)) return true;
        if (this.suffixed(word)) return true;
        for (const [rule, stem] of this.matches(word, false)) {
            if (this.entry(stem, [rule.flag])) return true;
            if (rule.cross && this.suffixed(stem, rule)) return true;
        }
        return false;
    }

    normalize(word) {
        for (const [from, to] of this.iconv) if (word.includes(from)) word = word.split(from).join(to);
        if (this.ignore) word = word.replace(this.ignore, '');
        return word;
    }

    check(word) {
        const w = this.normalize(word);
        if (this.exact(w)) return true;
        const low = w.toLowerCase();
        if (w !== low) {
            const cap = low.charAt(0).toUpperCase() + low.slice(1);
            if (w === cap) return this.exact(low);
            if (w === w.toUpperCase()) return this.exact(low) || this.exact(cap);
        }
        if (w.includes('-')) return w.split('-').every(x => !x || this.check(x));
        return false;
    }

    // Candidates are ranked by how likely the typo is, not by the order they were generated in:
    // there are no frequency lists, so a rare but valid form must not outrank the obvious word.
    suggest(word, limit) {
        const w = this.normalize(word);
        const low = w.toLowerCase();
        const best = new Map();           // suggestion -> cost, lower is better
        const tried = new Set([low]);
        const cased = s => {
            if (w.length > 1 && w === w.toUpperCase()) return s.toUpperCase();
            if (w[0] !== low[0]) return s.charAt(0).toUpperCase() + s.slice(1);
            return s;
        };
        const add = (s, cost) => {
            const out = cased(s);
            if (!best.has(out) || best.get(out) > cost) best.set(out, cost);
        };
        const tryOne = (s, cost) => {
            if (tried.has(s)) return;
            tried.add(s);
            if (s.includes(' ')) {
                if (s.split(' ').every(x => this.check(x))) add(s, cost);
            } else if (this.check(s)) {
                // a word listed in the dictionary as such is likelier than a rare derived form
                add(s, this.words.has(s) ? cost - 0.3 : cost);
            } else {
                const cap = s.charAt(0).toUpperCase() + s.slice(1);
                if (this.exact(cap)) add(cap, cost + 1.5);   // names come after ordinary words
            }
        };
        const chars = Array.from(low);
        const n = chars.length;
        const join = a => a.join('');
        const cut = (i, k, ...ins) => { const a = chars.slice(); a.splice(i, k, ...ins); return join(a); };

        // a letter typed twice, or a double letter typed once
        for (let i = 0; i < n - 1; i++) if (chars[i] === chars[i + 1]) tryOne(cut(i, 1), 0.4);
        for (let i = 0; i < n; i++) tryOne(cut(i, 0, chars[i]), 0.7);
        // the dictionary's own list of typical mistakes
        for (const [from, to] of this.rep) {
            for (let i = low.indexOf(from); from && i >= 0; i = low.indexOf(from, i + 1)) tryOne(low.slice(0, i) + to + low.slice(i + from.length), 0.8);
        }
        // letters that are commonly confused
        for (let i = 0; i < n; i++) for (const c of CONFUSED.get(chars[i]) || '') tryOne(cut(i, 1, c), 0.9);
        for (let i = 0; i < n - 1; i++) tryOne(cut(i, 2, chars[i + 1], chars[i]), 1);

        const letters = Array.from(new Set((this.tryChars || 'abcdefghijklmnopqrstuvwxyz').toLowerCase())).filter(c => /\p{L}/u.test(c));
        for (let i = 0; i < n; i++) tryOne(cut(i, 1), 1.5);
        for (let i = 0; i < n; i++) for (const c of letters) tryOne(cut(i, 1, c), this.neighbours(chars[i], c) ? 1.4 : 2);
        for (let i = 0; i <= n; i++) for (const c of letters) tryOne(cut(i, 0, c), 1.8);
        for (let i = 2; i < n - 1; i++) tryOne(low.slice(0, i) + ' ' + low.slice(i), 3);

        const ranked = Array.from(best).sort((x, y) => x[1] - y[1]);
        // when there is a very likely fix, drop the far-fetched ones
        const top = ranked.length ? ranked[0][1] : 0;
        return ranked.filter(([, cost]) => cost <= top + 1.5).slice(0, limit);
    }

    // adjacent keys, taken from the keyboard rows in the dictionary's KEY line
    neighbours(a, b) {
        return this.keys.some(row => { const i = row.indexOf(a); return i >= 0 && (row[i - 1] === b || row[i + 1] === b); });
    }
}

// Pairs that are often mixed up: vowel reduction, voiced/voiceless consonants, diacritics.
const CONFUSED = new Map();
for (const group of ['ао', 'ие', 'ея', 'её', 'еэ', 'бп', 'вф', 'гк', 'дт', 'жш', 'зс', 'цс', 'ьъ', 'йи', 'іиї', 'єе', 'гґ',
    'aą', 'eęěé', 'oóôö', 'sśšz', 'zźż', 'cćč', 'nńň', 'lłľĺ', 'rřŕ', 'uůúü', 'yýi', 'aáä', 'dđď', 'tť', 'жџ', 'чћ', 'шщ']) {
    for (const x of group) CONFUSED.set(x, (CONFUSED.get(x) || '') + group.replace(x, ''));
}

self.onmessage = async e => {
    const { id, type, codes, words, word } = e.data;
    try {
        const list = await Promise.all(codes.map(load));
        if (type === 'check') {
            // a word is fine when any dictionary of its group accepts it
            self.postMessage({ id, result: words.filter(w => !list.some(d => d.check(w))) });
        } else if (type === 'suggest') {
            const all = list.flatMap(d => d.suggest(word, 6)).sort((x, y) => x[1] - y[1]);
            const result = Array.from(new Set(all.map(x => x[0])));
            self.postMessage({ id, result: result.slice(0, 6) });
        }
    } catch (err) {
        self.postMessage({ id, error: String(err && err.message || err) });
    }
};
