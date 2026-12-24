// Proofing for the editor: a local spell checker (js/spell-worker.js + resources/dict)
// and the accessibility checker. Nothing is sent anywhere.
(function () {
    'use strict';
    if (typeof LocalNotesEditor === 'undefined') return;

    var SRC = (document.currentScript && document.currentScript.src) || '';
    var WORKER_URL = new URL('../js/spell-worker.js' + (SRC.indexOf('?') > 0 ? SRC.slice(SRC.indexOf('?')) : ''), SRC || location.href).href;
    var P = LocalNotesEditor.prototype;
    var CMD = LocalNotesEditor.extCommands = LocalNotesEditor.extCommands || {};
    var PAINT = !!(window.CSS && CSS.highlights && window.Highlight);
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var store = {
        get: function (k, d) { try { var v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
        set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
    };

    // ── dictionaries ───────────────────────────────────────────────────────
    var CYR = ['ru', 'uk', 'bg', 'mk', 'sr'], LAT = ['en', 'pl', 'cs', 'sk', 'sl', 'hr', 'bs', 'sr-latn'];
    function primary(tag) {
        var p = String(tag || '').toLowerCase().split('-')[0];
        return p === 'ua' ? 'uk' : p;
    }
    function groups(ed, docLang, text) {
        var doc = primary(docLang), ui = primary(document.documentElement.lang) || 'en';
        var sample = text.slice(0, 4000), cyr, lat;
        if (CYR.indexOf(doc) >= 0) cyr = [doc];
        else if (CYR.indexOf(ui) >= 0) cyr = [ui];
        else cyr = [/[іїєґ]/i.test(sample) ? 'uk' : /[ђћџљњ]/i.test(sample) ? 'sr' : /[ѓќѕ]/i.test(sample) ? 'mk' : 'ru'];
        var asLat = function (c) { return c === 'sr' ? 'sr-latn' : c; };
        if (LAT.indexOf(asLat(doc)) >= 0) lat = [asLat(doc)];
        else {
            var own = asLat(ui);
            if (LAT.indexOf(own) < 0) own = /[łśźż]/i.test(sample) ? 'pl' : /[řěů]/i.test(sample) ? 'cs' : /[ľĺŕ]/i.test(sample) ? 'sk' : /[đć]/i.test(sample) ? 'hr' : 'en';
            lat = own === 'en' ? ['en'] : [own, 'en'];
        }
        return { cyr: cyr, lat: lat };
    }

    var worker = null, seq = 0, waiting = {};
    function ask(msg) {
        return new Promise(function (resolve, reject) {
            if (!worker) {
                worker = new Worker(WORKER_URL);
                worker.onmessage = function (e) {
                    var w = waiting[e.data.id]; if (!w) return;
                    delete waiting[e.data.id];
                    if (e.data.error) w.reject(new Error(e.data.error)); else w.resolve(e.data.result);
                };
                worker.onerror = function () {
                    Object.keys(waiting).forEach(function (k) { waiting[k].reject(new Error('worker')); });
                    waiting = {}; worker = null;
                };
            }
            msg.id = ++seq;
            waiting[msg.id] = { resolve: resolve, reject: reject };
            worker.postMessage(msg);
        });
    }

    var verdicts = new Map();                       // "codes|word" -> true when wrong
    var ignored = new Set();
    var userWords = new Set(store.get('lnSpellUser', []));
    var enabled = function () { return store.get('lnSpellOn', true) !== false; };

    // ── reading the text ───────────────────────────────────────────────────
    var BLOCK = /^(P|DIV|LI|UL|OL|TD|TH|TR|TABLE|H[1-6]|BLOCKQUOTE|FIGURE|FIGCAPTION|SUMMARY|DETAILS|BR|IMG|HR)$/;
    var SKIP = 'pre, code, .lne-code-wrapper, [contenteditable="false"], .lne-math';
    var WORD = /[\p{L}\p{M}\p{N}_]+(?:['’\-.@\/:][\p{L}\p{M}\p{N}_]+)*/gu;

    function readWords(ed) {
        var text = '', parts = [];
        var walker = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
            acceptNode: function (n) {
                if (n.nodeType === 1 && n !== ed && n.matches(SKIP)) return NodeFilter.FILTER_REJECT;
                return NodeFilter.FILTER_ACCEPT;
            }
        });
        var node, block = null;
        while ((node = walker.nextNode())) {
            if (node.nodeType === 1) { if (BLOCK.test(node.tagName)) text += '\n'; continue; }
            var owner = node.parentElement.closest('p,div,li,td,th,h1,h2,h3,h4,h5,h6,blockquote,figcaption,summary');
            if (owner !== block) { text += '\n'; block = owner; }
            parts.push({ start: text.length, node: node });
            text += node.nodeValue;
        }
        var words = [], m;
        WORD.lastIndex = 0;
        while ((m = WORD.exec(text))) {
            var w = m[0];
            if (w.length < 2 || /[\p{N}_@\/:.]/u.test(w)) continue;
            words.push({ word: w, at: m.index });
        }
        var locate = function (pos, end) {
            var lo = 0, hi = parts.length - 1;
            while (lo < hi) {
                var mid = (lo + hi + 1) >> 1;
                if (end ? parts[mid].start < pos : parts[mid].start <= pos) lo = mid; else hi = mid - 1;
            }
            return [parts[lo].node, pos - parts[lo].start];
        };
        words.forEach(function (it) {
            var a = locate(it.at, false), b = locate(it.at + it.word.length, true);
            it.range = document.createRange();
            it.range.setStart(a[0], Math.min(a[1], a[0].length));
            it.range.setEnd(b[0], Math.min(b[1], b[0].length));
        });
        return { words: words, text: text };
    }

    // ── checking ───────────────────────────────────────────────────────────
    function clearPaint() { if (PAINT) CSS.highlights.delete('ln-spell'); }

    P._spellRun = async function () {
        var ed = this.ed;
        if (!ed || !ed.isConnected || !enabled()) { this._spellHits = []; clearPaint(); return []; }
        var ticket = this._spellTicket = (this._spellTicket || 0) + 1;
        var read = readWords(ed);
        var g = groups(ed, this._oxMeta ? this._oxMeta().lang : '', read.text);
        var byScript = { cyr: [], lat: [] };
        read.words.forEach(function (it) {
            var s = /\p{Script=Cyrillic}/u.test(it.word) ? 'cyr' : /\p{Script=Latin}/u.test(it.word) ? 'lat' : null;
            if (s) { it.codes = g[s]; it.key = g[s].join('+') + '|' + it.word; byScript[s].push(it); }
        });
        for (var s in byScript) {
            var unknown = Array.from(new Set(byScript[s].filter(function (it) { return !verdicts.has(it.key); }).map(function (it) { return it.word; })));
            if (!unknown.length) continue;
            var bad = new Set(await ask({ type: 'check', codes: g[s], words: unknown }));
            unknown.forEach(function (w) { verdicts.set(g[s].join('+') + '|' + w, bad.has(w)); });
        }
        if (ticket !== this._spellTicket || !ed.isConnected) return this._spellHits || [];
        var sel = window.getSelection(), typing = Date.now() - (this._spellTyped || 0) < 1200;
        this._spellHits = byScript.cyr.concat(byScript.lat).filter(function (it) {
            if (!verdicts.get(it.key) || ignored.has(it.word.toLowerCase()) || userWords.has(it.word.toLowerCase())) return false;
            // leave the word under the caret alone while it is being typed
            return !(typing && sel.isCollapsed && sel.anchorNode === it.range.endContainer && sel.anchorOffset === it.range.endOffset);
        }).sort(function (a, b) { return a.at - b.at; });
        if (PAINT) {
            var h = new Highlight();
            this._spellHits.forEach(function (it) { h.add(it.range); });
            CSS.highlights.set('ln-spell', h);
        }
        return this._spellHits;
    };

    P._spellSchedule = function (delay) {
        var self = this;
        clearTimeout(this._spellTimer);
        this._spellTimer = setTimeout(function () {
            self._spellRun().catch(function (e) { self._spellFail(e); });
        }, delay === undefined ? 450 : delay);
    };
    P._spellFail = function (e) {
        console.warn('Spell check failed', e);
        if (this._spellWarned) return;
        this._spellWarned = true;
        this._oxToast(this._('oxSpellFail', 'The dictionary could not be loaded. Open the editor once while online to save it on this device.'));
    };

    P._spellReplace = function (hit, value) {
        if (!hit.range.startContainer.isConnected || hit.range.toString() !== hit.word) return;
        this._saveSnap();
        this.ed.focus({ preventScroll: true });
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(hit.range);
        document.execCommand('insertText', false, value);
        this._notifyChange();
        this._spellSchedule(50);
    };
    P._spellLearn = function (word, forever) {
        if (forever) { userWords.add(word.toLowerCase()); store.set('lnSpellUser', Array.from(userWords)); }
        else ignored.add(word.toLowerCase());
        this._spellSchedule(0);
    };

    // ── suggestions next to the word ───────────────────────────────────────
    var pop = null;
    function closePop() {
        if (!pop) return;
        pop.remove(); pop = null;
        document.removeEventListener('pointerdown', outside, true);
        window.removeEventListener('scroll', closePop, true);
    }
    function outside(e) { if (pop && !pop.contains(e.target)) closePop(); }

    P._spellPopup = async function (hit) {
        var self = this;
        closePop();
        var el = pop = document.createElement('div');
        el.className = 'ln-spell-pop';
        el.setAttribute('role', 'menu');
        el.innerHTML = '<div class="ln-spell-word">' + esc(hit.word) + '</div><div class="ln-spell-sugs"><span class="ln-spell-wait">…</span></div>' +
            '<button type="button" data-a="ignore"><i class="bi bi-eye-slash"></i> ' + esc(this._('oxSpellIgnore', 'Ignore')) + '</button>' +
            '<button type="button" data-a="add"><i class="bi bi-plus-circle"></i> ' + esc(this._('oxSpellAdd', 'Add to dictionary')) + '</button>';
        document.body.appendChild(el);
        var place = function () {
            var r = hit.range.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
            var vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
            el.style.left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8)) + 'px';
            el.style.top = (r.bottom + h + 8 < vh ? r.bottom + 6 : Math.max(8, r.top - h - 6)) + 'px';
        };
        place();
        el.addEventListener('mousedown', function (e) { e.preventDefault(); });
        el.addEventListener('click', function (e) {
            var b = e.target.closest('button'); if (!b) return;
            closePop();
            if (b.dataset.a) self._spellLearn(hit.word, b.dataset.a === 'add');
            else self._spellReplace(hit, b.dataset.v);
        });
        document.addEventListener('pointerdown', outside, true);
        window.addEventListener('scroll', closePop, true);
        var list = [];
        try { list = await ask({ type: 'suggest', codes: hit.codes, word: hit.word }); } catch (e) {}
        if (pop !== el) return;
        el.querySelector('.ln-spell-sugs').innerHTML = list.length
            ? list.map(function (s) { return '<button type="button" class="ln-spell-sug" data-v="' + esc(s) + '">' + esc(s) + '</button>'; }).join('')
            : '<span class="ln-spell-wait">' + esc(this._('oxSpellNoSug', 'No suggestions')) + '</span>';
        place();
    };

    P._spellHitAt = function (x, y) {
        var node, offset;
        if (document.caretPositionFromPoint) { var c = document.caretPositionFromPoint(x, y); if (c) { node = c.offsetNode; offset = c.offset; } }
        else if (document.caretRangeFromPoint) { var r = document.caretRangeFromPoint(x, y); if (r) { node = r.startContainer; offset = r.startOffset; } }
        if (!node) return null;
        return (this._spellHits || []).find(function (it) {
            if (!it.range.startContainer.isConnected) return false;
            try { if (!it.range.isPointInRange(node, offset)) return false; } catch (e) { return false; }
            // the point must really be on the word, not in the empty space after it
            return Array.prototype.some.call(it.range.getClientRects(), function (b) { return x >= b.left - 2 && x <= b.right + 2 && y >= b.top - 2 && y <= b.bottom + 2; });
        }) || null;
    };

    P._spellAttach = function () {
        var self = this, ed = this.ed;
        if (!ed || ed._lnSpell) return;
        ed._lnSpell = true;
        ed.spellcheck = !PAINT && enabled();
        ed.setAttribute('spellcheck', String(ed.spellcheck));
        ed.addEventListener('input', function () { closePop(); self._spellTyped = Date.now(); self._spellSchedule(1300); });
        ed.addEventListener('click', function (e) { var h = self._spellHitAt(e.clientX, e.clientY); if (h) self._spellPopup(h); });
        ed.addEventListener('contextmenu', function (e) {
            var h = self._spellHitAt(e.clientX, e.clientY);
            if (h) { e.preventDefault(); e.stopPropagation(); self._spellPopup(h); }
        });
        ed.addEventListener('keydown', function (e) { if (e.key === 'Escape') closePop(); });
        ed.addEventListener('blur', function () { self._spellTyped = 0; self._spellSchedule(200); });
        this._spellSchedule(600);
    };

    var extend = LocalNotesEditor.extendRibbon;
    LocalNotesEditor.extendRibbon = function (editor) {
        if (extend) extend.apply(this, arguments);
        setTimeout(function () { editor._spellAttach(); }, 0);
    };
    var syncButtons = P._oxSyncButtons;
    P._oxSyncButtons = function () {
        if (syncButtons) syncButtons.apply(this, arguments);
        var b = this.toolbar && this.toolbar.querySelector('[data-cmd="oxSpell"]');
        if (b) { b.classList.toggle('active', enabled()); b.setAttribute('aria-pressed', String(enabled())); }
    };
    var setMeta = P._oxSetMeta;
    if (setMeta) P._oxSetMeta = function () { var r = setMeta.apply(this, arguments); this._spellSchedule(100); return r; };

    // Review → Spelling: the list of unknown words with fixes, and the on/off switch
    CMD.oxSpell = async function () {
        var self = this;
        closePop();
        var box = this._modal(this._('oxSpellTip', 'Spelling check'), 'bi bi-spellcheck',
            '<label class="ln-spell-switch"><input type="checkbox" id="ln-spell-on"' + (enabled() ? ' checked' : '') + '> ' + esc(this._('oxSpellOnLabel', 'Underline mistakes while typing')) + '</label>' +
            '<div class="ln-spell-list" aria-live="polite"></div>', function () {}, true);
        var ov = box.ov, list = ov.querySelector('.ln-spell-list');
        ov.querySelector('.lne-mcancel').style.display = 'none';
        ov.querySelector('.lne-mok').addEventListener('click', box.close);
        var render = async function () {
            if (!enabled()) { list.innerHTML = ''; return; }
            list.innerHTML = '<p>' + esc(self._('oxSpellLoading', 'Loading the dictionary…')) + '</p>';
            var hits;
            try { self._spellTyped = 0; hits = await self._spellRun(); }
            catch (e) { list.innerHTML = '<p>' + esc(self._('oxSpellFail', 'The dictionary could not be loaded. Open the editor once while online to save it on this device.')) + '</p>'; return; }
            var seen = new Map();
            hits.forEach(function (h) { if (!seen.has(h.word)) seen.set(h.word, h); });
            if (!seen.size) { list.innerHTML = '<p><i class="bi bi-check-circle"></i> ' + esc(self._('oxSpellNone', 'No spelling mistakes found')) + '</p>'; return; }
            var rows = Array.from(seen.values()).slice(0, 60);
            list.innerHTML = rows.map(function (h, i) {
                return '<div class="ln-spell-row" data-i="' + i + '"><b>' + esc(h.word) + '</b><span class="ln-spell-sugs">…</span>' +
                    '<button type="button" data-a="ignore" title="' + esc(self._('oxSpellIgnore', 'Ignore')) + '"><i class="bi bi-eye-slash"></i></button>' +
                    '<button type="button" data-a="add" title="' + esc(self._('oxSpellAdd', 'Add to dictionary')) + '"><i class="bi bi-plus-circle"></i></button></div>';
            }).join('');
            list.onclick = function (e) {
                var b = e.target.closest('button'); if (!b) return;
                var hit = rows[+b.closest('.ln-spell-row').dataset.i];
                if (b.dataset.a) self._spellLearn(hit.word, b.dataset.a === 'add');
                else hits.filter(function (h) { return h.word === hit.word; }).reverse().forEach(function (h) { self._spellReplace(h, b.dataset.v); });
                setTimeout(render, 80);
            };
            for (var i = 0; i < rows.length; i++) {
                var sugs = await ask({ type: 'suggest', codes: rows[i].codes, word: rows[i].word });
                var slot = list.querySelector('[data-i="' + i + '"] .ln-spell-sugs');
                if (!slot || !ov.isConnected) return;
                slot.innerHTML = sugs.slice(0, 4).map(function (s) { return '<button type="button" class="ln-spell-sug" data-v="' + esc(s) + '">' + esc(s) + '</button>'; }).join('') ||
                    '<span class="ln-spell-wait">' + esc(self._('oxSpellNoSug', 'No suggestions')) + '</span>';
            }
        };
        ov.querySelector('#ln-spell-on').addEventListener('change', function (e) {
            store.set('lnSpellOn', e.target.checked);
            self.ed.spellcheck = !PAINT && e.target.checked;
            self.ed.setAttribute('spellcheck', String(self.ed.spellcheck));
            if (!e.target.checked) { self._spellHits = []; clearPaint(); }
            self._oxSyncButtons();
            render();
        });
        render();
    };

    // ═══════════════════════════ ACCESSIBILITY ═══════════════════════════
    function rgb(s) {
        var m = /^rgba?\(([^)]+)\)/.exec(s);
        if (m) { var a = m[1].split(/[ ,\/]+/).map(Number); return { r: a[0], g: a[1], b: a[2], a: a.length > 3 ? a[3] : 1 }; }
        m = /^color\(srgb ([^)]+)\)/.exec(s);
        if (m) { var c = m[1].split(/[ \/]+/).map(Number); return { r: c[0] * 255, g: c[1] * 255, b: c[2] * 255, a: c.length > 3 ? c[3] : 1 }; }
        return null;
    }
    function lum(c) {
        var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    }
    function background(el) {
        for (; el; el = el.parentElement) { var c = rgb(getComputedStyle(el).backgroundColor); if (c && c.a > 0.5) return c; }
        return { r: 255, g: 255, b: 255, a: 1 };
    }
    function rename(el, tag) {
        var n = document.createElement(tag);
        while (el.firstChild) n.appendChild(el.firstChild);
        el.replaceWith(n);
        return n;
    }
    var VAGUE = /^(click( here)?|here|link|read more|more|нажмите( здесь| сюда)?|здесь|ссылка|тут|подробнее|тисніть тут|посилання|kliknij( tutaj)?|tutaj|klikněte( zde)?|zde|tu|kliknite( ovdje| ovde| sem)?|ovdje|ovde|tukaj|link ovdje|тук|овде|кликнете)$/i;
    var BULLET = /^\s*([-–•*]|\d{1,2}[.)])\s+\S/;

    P._a11yScan = function () {
        var self = this, ed = this.ed, issues = [];
        var t = function (k, f) { return self._(k, f); };
        var add = function (el, msg, label, fix) { issues.push({ el: el, msg: msg, label: label, fix: fix }); };
        var short = function (s) { s = s.trim(); return ' “' + (s.length > 34 ? s.slice(0, 34) + '…' : s) + '”'; };
        var askText = function (title, value, done) {
            var box = self._modal(title, 'bi bi-pencil', '<div class="lne-fg"><input class="lne-inp" id="ln-a11y-text" maxlength="300" value="' + esc(value) + '"></div>', function (ov, close) {
                var v = ov.querySelector('#ln-a11y-text').value.trim(); if (!v) return;
                close(); self._saveSnap(); done(v); self._notifyChange(); CMD.oxA11y.call(self);
            });
            setTimeout(function () { var i = box.ov.querySelector('#ln-a11y-text'); if (i) i.focus(); }, 60);
        };
        var all = function (sel) { return Array.prototype.filter.call(ed.querySelectorAll(sel), function (el) { return !el.closest('.lne-code-wrapper, pre'); }); };

        all('img').forEach(function (im) {
            var alt = (im.getAttribute('alt') || '').trim();
            var fix = function () { askText(t('oxA11yFixAlt', 'Describe the image'), /\.\w{2,5}$/.test(alt) ? '' : alt, function (v) { im.setAttribute('alt', v); }); };
            if (!alt) add(im, t('oxA11yAlt', 'Image without alternative text'), t('oxA11yFixAlt', 'Describe the image'), fix);
            else if (/\.(png|jpe?g|gif|webp|svg|bmp|heic|avif)$/i.test(alt) || /^(image|img|photo|picture|drawing|screenshot|рисунок|изображение|фото)\s*\d*$/i.test(alt))
                add(im, t('oxA11yAltBad', 'Image description is not meaningful') + short(alt), t('oxA11yFixAlt', 'Describe the image'), fix);
        });

        var prev = 0, headings = all('h1,h2,h3,h4,h5,h6');
        headings.forEach(function (h) {
            var l = +h.tagName.charAt(1);
            if (!h.textContent.trim()) add(h, t('oxA11yEmptyHeading', 'Empty heading'), t('remove', 'Remove'), function () { h.remove(); });
            else {
                if (prev && l > prev + 1) { var want = prev + 1; add(h, t('oxA11yHeadingSkip', 'Heading level skipped') + ': H' + prev + ' → H' + l, 'H' + want, function () { rename(h, 'h' + want); }); }
                prev = l;
            }
        });
        var words = (ed.textContent.match(/\p{L}+/gu) || []).length;
        if (!headings.length && words > 250) add(ed.firstElementChild || ed, t('oxA11yNoHeadings', 'Long text without headings'));

        var blank = [], bullets = [];
        var flushBlank = function () {
            if (blank.length >= 3) { var run = blank.slice(); add(run[0], t('oxA11yBlankLines', 'Several empty lines used as spacing'), t('oxA11yFixBlank', 'Remove extra lines'), function () { run.slice(1).forEach(function (p) { p.remove(); }); }); }
            blank = [];
        };
        var flushList = function () {
            if (bullets.length >= 2) {
                var run = bullets.slice();
                add(run[0], t('oxA11yManualList', 'List typed by hand') + short(run[0].textContent), t('oxA11yFixList', 'Make it a list'), function () {
                    var list = document.createElement(/^\s*\d/.test(run[0].textContent) ? 'ol' : 'ul');
                    run[0].before(list);
                    run.forEach(function (p) {
                        var li = document.createElement('li');
                        li.textContent = p.textContent.replace(/^\s*([-–•*]|\d{1,2}[.)])\s+/, '');
                        list.appendChild(li); p.remove();
                    });
                });
            }
            bullets = [];
        };
        Array.prototype.forEach.call(ed.children, function (p) {
            var plain = p.tagName === 'P' || p.tagName === 'DIV' && !p.querySelector('div,p,table,ul,ol,img,video,iframe,input');
            var text = p.textContent.replace(/\u200b/g, '').trim();
            if (plain && !text && !p.querySelector('img,video,iframe,input,table,hr')) blank.push(p); else flushBlank();
            if (plain && BULLET.test(text)) bullets.push(p); else flushList();
            if (!plain || !text) return;
            var bold = p.querySelector('b,strong');
            if (bold && bold.textContent.trim() === text && text.length <= 80 && !/[.!?:;,]$/.test(text))
                add(p, t('oxA11yFakeHeading', 'Bold line used as a heading') + short(text), t('oxA11yFixHeading', 'Make it a heading'), function () {
                    var h = rename(p, prev > 1 ? 'h' + Math.min(prev, 6) : 'h2');
                    h.querySelectorAll('b,strong').forEach(function (b) { while (b.firstChild) b.before(b.firstChild); b.remove(); });
                });
        });
        flushBlank(); flushList();

        all('p,li,h1,h2,h3,h4,h5,h6').forEach(function (p) {
            var text = p.textContent.trim();
            if (text.replace(/[^\p{L}]/gu, '').length >= 24 && text === text.toUpperCase() && text !== text.toLowerCase())
                add(p, t('oxA11yAllCaps', 'Text written in capital letters') + short(text), t('oxA11yFixCaps', 'Use normal case'), function () {
                    var walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), n, first = true;
                    while ((n = walk.nextNode())) {
                        var v = n.nodeValue.toLowerCase();
                        if (first && /\p{L}/u.test(v)) { v = v.replace(/\p{L}/u, function (c) { return c.toUpperCase(); }); first = false; }
                        n.nodeValue = v;
                    }
                });
        });

        all('[style], font').forEach(function (el) {
            var own = Array.prototype.some.call(el.childNodes, function (n) { return n.nodeType === 3 && n.nodeValue.trim(); });
            if (!own) return;
            var cs = getComputedStyle(el), size = parseFloat(cs.fontSize);
            if ((el.style.color || el.style.backgroundColor || el.style.background || el.getAttribute('color'))) {
                var fg = rgb(cs.color), bg = background(el);
                if (fg) {
                    var a = lum(fg), b = lum(bg), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
                    var need = size >= 24 || size >= 18.66 && +cs.fontWeight >= 700 ? 3 : 4.5;
                    if (ratio < need) add(el, t('oxA11yContrast', 'Low text contrast') + ' (' + ratio.toFixed(1) + ':1)' + short(el.textContent), t('oxA11yFixColor', 'Reset colours'), function () {
                        el.style.color = ''; el.style.background = ''; el.style.backgroundColor = ''; el.removeAttribute('color');
                    });
                }
            }
            if ((el.style.fontSize || el.getAttribute('size')) && size < 12 && !el.closest('sub,sup'))
                add(el, t('oxA11ySmallText', 'Text is too small') + short(el.textContent), t('oxA11yFixSize', 'Reset size'), function () { el.style.fontSize = ''; el.removeAttribute('size'); });
        });

        all('u').forEach(function (u) {
            if (u.textContent.trim() && !u.closest('a'))
                add(u, t('oxA11yUnderline', 'Underlined text looks like a link') + short(u.textContent), t('oxA11yFixUnderline', 'Remove underline'), function () { while (u.firstChild) u.before(u.firstChild); u.remove(); });
        });

        all('table').forEach(function (tb) {
            var first = tb.rows[0];
            if (!tb.querySelector('th') && first) add(tb, t('oxA11yTableHeader', 'Table without a header row'), t('oxA11yFixHeader', 'First row is the header'), function () {
                Array.prototype.slice.call(first.cells).forEach(function (c) { rename(c, 'th').setAttribute('scope', 'col'); });
            });
            else if (Array.prototype.some.call(tb.querySelectorAll('th'), function (c) { return !c.textContent.trim(); }))
                add(tb, t('oxA11yEmptyCell', 'Empty header cell in a table'));
        });

        var links = {};
        all('a[href]').forEach(function (a) {
            var x = a.textContent.trim(), href = a.getAttribute('href');
            var fix = function () { askText(t('oxA11yFixText', 'Change link text'), x, function (v) { a.textContent = v; }); };
            var label = t('oxA11yFixText', 'Change link text');
            if (!x && !a.querySelector('img[alt]:not([alt=""])')) add(a, t('oxA11yEmptyLink', 'Link without text'), label, fix);
            else if (/^(https?:\/\/|www\.)/i.test(x)) add(a, t('oxA11yRawUrl', 'Address used as link text') + short(x), label, fix);
            else if (VAGUE.test(x)) add(a, t('oxA11yLinkText', 'Link text is not descriptive') + short(x), label, fix);
            else if (x) {
                var key = x.toLowerCase();
                if (links[key] && links[key] !== href) add(a, t('oxA11yDupLink', 'Same link text leads to different places') + short(x), label, fix);
                links[key] = links[key] || href;
            }
        });

        all('iframe,video,audio').forEach(function (m) {
            if (!(m.getAttribute('title') || m.getAttribute('aria-label') || '').trim())
                add(m, t('oxA11yMediaTitle', 'Video or audio without a title'), t('oxA11yFixTitle', 'Add a title'), function () { askText(t('oxA11yFixTitle', 'Add a title'), '', function (v) { m.setAttribute('title', v); }); });
        });

        return { issues: issues, stats: { i: all('img').length, h: headings.length, l: all('a[href]').length, t: all('table').length, w: words } };
    };

    CMD.oxA11y = function () {
        var self = this, scan = this._a11yScan(), issues = scan.issues, st = scan.stats;
        var checked = this._('oxA11yChecked', 'Checked: words {w}, headings {h}, images {i}, links {l}, tables {t}')
            .replace(/\{(\w)\}/g, function (m, k) { return k in st ? st[k] : m; });
        var count = (typeof window.tn === 'function' && issues.length) ? '<p class="lne-ox-count">' + esc(window.tn('oxA11yCount', issues.length)) + '</p>' : '';
        var body = (issues.length ? count + '<div class="lne-ox-list">' + issues.map(function (it, i) {
            return '<div class="ln-a11y-row"><button type="button" class="lne-ox-row" data-i="' + i + '"><i class="bi bi-exclamation-triangle"></i> <span>' + esc(it.msg) + '</span></button>' +
                (it.fix ? '<button type="button" class="ln-a11y-fix" data-f="' + i + '">' + esc(it.label) + '</button>' : '') + '</div>';
        }).join('') + '</div>' : '<p><i class="bi bi-check-circle"></i> ' + esc(this._('oxA11yOk', 'No accessibility problems found')) + '</p>') +
            '<p class="ln-a11y-checked">' + esc(checked) + '</p>';
        var box = this._modal(this._('oxA11y', 'Accessibility'), 'bi bi-universal-access', body, function (ov, close) { close(); }, true);
        box.ov.querySelector('.lne-mcancel').style.display = 'none';
        box.ov.addEventListener('click', function (e) {
            var go = e.target.closest('.lne-ox-row'), fix = e.target.closest('.ln-a11y-fix');
            if (!go && !fix) return;
            var it = issues[+(go ? go.dataset.i : fix.dataset.f)];
            box.close();
            if (go) {
                if (it.el === self.ed) return;
                it.el.scrollIntoView({ block: 'center', behavior: 'smooth' });
                it.el.classList.add('lne-ox-flash');
                setTimeout(function () { it.el.classList.remove('lne-ox-flash'); }, 1800);
                return;
            }
            // text prompts save and reopen on their own
            var prompts = document.querySelectorAll('.lne-modal-ov').length;
            var before = self.ed.innerHTML;
            self._saveSnap();
            it.fix();
            if (document.querySelectorAll('.lne-modal-ov').length === prompts && self.ed.innerHTML !== before) { self._notifyChange(); CMD.oxA11y.call(self); }
        });
    };
})();
