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
/**
 * Task Board 2.0 for Local Notes
 *
 *  • Вид «Доска» (канбан) и вид «Список» (to-do: Просрочено / Сегодня / Скоро / Без даты / Готово)
 *  • Свои колонки: переименование, цвет, WIP-лимит, «колонка завершения», сворачивание, порядок
 *  • Перетаскивание на Pointer Events — работает мышью, пальцем и пером, с автоскроллом
 *  • Умное добавление:  «Купить молоко !high #дом @завтра»
 *  • Быстрые действия на карточке: выполнить, приоритет, срок, перенос, закрепить, дублировать
 *  • Поиск, фильтры, дорожки по приоритету, сортировка, статистика, отмена (Undo), клавиатура
 *
 * Данные задачи живут в самой заметке (taskStatus, taskPriority, dueDate, tags, pinned).
 * Настройки колонок и ручной порядок — в localStorage (там нет содержимого заметок).
 */
(function () {
    'use strict';

    const STORAGE_KEY = 'taskBoardMode';
    const ORDER_KEY = 'taskBoardOrder';
    const FILTER_KEY = 'taskBoardFilter';
    const SORT_KEY = 'taskBoardSort';
    const LAYOUT_KEY = 'taskBoardLayout';   // 'board' | 'list'
    const LANES_KEY = 'taskBoardLanes';     // 'none' | 'priority'
    const COLS_KEY = 'taskBoardColumns';
    const DONEAT_KEY = 'taskBoardDoneAt';

    const ACCENTS = ['#6c757d', '#2ac660', '#28a745', '#3b82f6', '#8b5cf6', '#ec4899', '#f59e0b', '#ef4444', '#14b8a6'];
    const ICONS = { todo: 'bi-circle', in_progress: 'bi-arrow-repeat', done: 'bi-check-circle-fill' };
    const PRI_ORDER = { high: 0, medium: 1, low: 2, '': 3 };

    // ── helpers ─────────────────────────────────────────────────────────────
    function t(key, fallback, params) {
        if (typeof window.t === 'function' && window.t.has && window.t.has(key)) return window.t(key, params);
        let s = fallback == null ? key : fallback;
        if (params) Object.keys(params).forEach(k => { s = s.replace('{' + k + '}', params[k]); });
        return s;
    }
    function esc(text) {
        const d = document.createElement('div');
        d.textContent = text == null ? '' : String(text);
        return d.innerHTML.replace(/"/g, '&quot;');
    }
    const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
    const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } };
    const lsJSON = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
    const uid = () => 'c' + Math.random().toString(36).slice(2, 8);

    function getLang() {
        if (typeof getCurrentLanguage === 'function') return getCurrentLanguage();
        return window.currentLang || 'en';
    }
    function dateLocale() {
        const map = { ru: 'ru-RU', ua: 'uk-UA', pl: 'pl-PL', cs: 'cs-CZ', sk: 'sk-SK', bg: 'bg-BG', hr: 'hr-HR', sr: 'sr-RS', bs: 'bs-BA', mk: 'mk-MK', sl: 'sl-SI' };
        return map[getLang()] || 'en-US';
    }
    const startOfDay = ts => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };
    const DAY = 864e5;
    function dayDiff(ts) { return Math.round((startOfDay(ts) - startOfDay(Date.now())) / DAY); }

    // ── columns (user-editable) ─────────────────────────────────────────────
    function defaultColumns() {
        return [
            { id: 'todo', name: null, accent: ACCENTS[0], done: false, wip: 0, collapsed: false },
            { id: 'in_progress', name: null, accent: ACCENTS[1], done: false, wip: 0, collapsed: false },
            { id: 'done', name: null, accent: ACCENTS[2], done: true, wip: 0, collapsed: false }
        ];
    }
    let _cols = null;
    function getColumns() {
        if (_cols) return _cols;
        const saved = lsJSON(COLS_KEY, null);
        _cols = Array.isArray(saved) && saved.length ? saved : defaultColumns();
        if (!_cols.some(c => c.done)) _cols[_cols.length - 1].done = true;
        return _cols;
    }
    function saveColumns() { lsSet(COLS_KEY, JSON.stringify(_cols)); }
    function columnTitle(c) {
        if (c.name) return c.name;
        const map = { todo: ['taskColTodo', 'To do'], in_progress: ['taskColInProgress', 'In progress'], done: ['taskColDone', 'Done'] };
        const p = map[c.id];
        return p ? t(p[0], p[1]) : c.id;
    }
    const colIcon = c => c.done ? 'bi-check-circle-fill' : (ICONS[c.id] || 'bi-circle');
    function normalizeStatus(note) {
        const cols = getColumns();
        const s = note && note.taskStatus;
        return cols.some(c => c.id === s) ? s : cols[0].id;
    }
    const isDoneNote = note => { const c = getColumns().find(x => x.id === normalizeStatus(note)); return !!(c && c.done); };

    // ── order map (manual sorting) ──────────────────────────────────────────
    const getOrderMap = () => lsJSON(ORDER_KEY, {});
    const saveOrderMap = m => lsSet(ORDER_KEY, JSON.stringify(m));

    function sortNotes(notes, orderMap, colId) {
        const sort = lsGet(SORT_KEY, 'manual');
        const list = orderMap[colId] || [];
        const key = n => {
            if (sort === 'due') return n.dueDate || Number.MAX_SAFE_INTEGER;
            if (sort === 'priority') return PRI_ORDER[n.taskPriority || ''];
            if (sort === 'updated') return -(n.lastModified || 0);
            const i = list.indexOf(n.id);
            return i >= 0 ? i : list.length + (1 - (n.lastModified || 0) / 1e14);
        };
        return notes.slice().sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            return key(a) - key(b);
        });
    }

    // ── text helpers ────────────────────────────────────────────────────────
    function stripPreview(html, maxLen) {
        const withBreaks = (html || '').replace(/<\/(p|div|h[1-6]|li|blockquote|pre|tr|td|th)>/gi, '</$1> ').replace(/<br\s*\/?>/gi, ' ');
        const d = document.createElement('div');
        d.innerHTML = typeof DOMPurify !== 'undefined' ? DOMPurify.sanitize(withBreaks, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }) : withBreaks;
        const text = (d.textContent || '').replace(/\s+/g, ' ').trim();
        return text.length > maxLen ? text.slice(0, maxLen) + '…' : text;
    }
    function noteTitle(note) {
        if (note.title && note.title !== 'Untitled') return note.title;
        if (window.notesDB && window.notesDB.extractTitle) return window.notesDB.extractTitle(note.content || '');
        return stripPreview(note.content, 60) || t('taskUntitled', 'Untitled');
    }
    // Превью без дублирования заголовка в начале текста
    function bodyPreview(note, title) {
        let txt = stripPreview(note.content, 400);
        if (txt.toLowerCase().startsWith(title.toLowerCase())) txt = txt.slice(title.length).trim();
        return txt.length > 110 ? txt.slice(0, 110) + '…' : txt;
    }
    function checklist(content) {
        if (typeof getChecklistProgress === 'function') {
            try { const p = getChecklistProgress(content); if (p && p.total > 0) return p; } catch (e) { /* ignore */ }
        }
        return null;
    }
    function tagColor(tag) {
        const c = (typeof TAG_COLORS !== 'undefined' ? TAG_COLORS : []).find(x => x.id === tag.colorId);
        return c ? c.hex : '#aefc6e';
    }

    // ── smart quick-add:  "Title !high #tag @tomorrow" ──────────────────────
    function parseQuick(raw, allTags) {
        let text = raw, priority = '', due = null; const tags = [];
        text = text.replace(/(^|\s)!(high|h|medium|med|m|low|l)\b/i, (m, sp, p) => {
            p = p.toLowerCase(); priority = p[0] === 'h' ? 'high' : p[0] === 'l' ? 'low' : 'medium'; return sp;
        });
        text = text.replace(/(^|\s)#([^\s#@!]+)/g, (m, sp, name) => {
            const tag = (allTags || []).find(x => x.name.toLowerCase() === name.toLowerCase());
            if (tag) { tags.push(tag.id); return sp; }
            return m;
        });
        text = text.replace(/(^|\s)@([^\s]+)/, (m, sp, w) => {
            const d = parseDateWord(w); if (d == null) return m; due = d; return sp;
        });
        return { title: text.replace(/\s+/g, ' ').trim(), priority, due, tags };
    }
    function parseDateWord(w) {
        w = w.toLowerCase();
        const at = n => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(18, 0, 0, 0); return d.getTime(); };
        const words = {
            today: 0, сегодня: 0, сьогодні: 0, tomorrow: 1, завтра: 1, 'послезавтра': 2, 'післязавтра': 2,
            week: 7, неделя: 7, 'неделю': 7, тиждень: 7
        };
        if (w in words) return at(words[w]);
        const wd = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'], wdRu = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
        let i = wd.indexOf(w.slice(0, 3)); if (i < 0) i = wdRu.indexOf(w.slice(0, 2));
        if (i >= 0) { const cur = new Date().getDay(); return at(((i - cur + 6) % 7) + 1); }
        let m = w.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (m) { const d = new Date(+m[1], +m[2] - 1, +m[3], 18); return isNaN(d) ? null : d.getTime(); }
        m = w.match(/^(\d{1,2})[./](\d{1,2})$/);
        if (m) { const d = new Date(new Date().getFullYear(), +m[2] - 1, +m[1], 18); if (d.getTime() < Date.now() - DAY) d.setFullYear(d.getFullYear() + 1); return isNaN(d) ? null : d.getTime(); }
        m = w.match(/^\+(\d{1,3})d?$/);
        if (m) return at(+m[1]);
        return null;
    }

    // ── filtering ───────────────────────────────────────────────────────────
    function matchesFilter(note, filter, query) {
        if (query) {
            const hay = (noteTitle(note) + ' ' + stripPreview(note.content, 600)).toLowerCase();
            if (!query.split(/\s+/).every(w => hay.includes(w))) return false;
        }
        if (filter === 'all') return true;
        const done = isDoneNote(note);
        if (filter === 'overdue') return !!note.dueDate && !done && dayDiff(note.dueDate) < 0;
        if (filter === 'today') return !!note.dueDate && dayDiff(note.dueDate) === 0;
        if (filter === 'week') return !!note.dueDate && dayDiff(note.dueDate) >= 0 && dayDiff(note.dueDate) <= 7;
        if (filter === 'nodate') return !note.dueDate;
        if (filter === 'priority') return note.taskPriority === 'high' || note.taskPriority === 'medium';
        if (filter.startsWith('tag:')) return (note.tags || []).includes(filter.slice(4));
        return true;
    }

    // ═══════════════════════════════════════════════════════════════════════
    class TaskBoardManager {
        constructor() {
            this._toolbar = null;
            this._isRendering = false;
            this._notes = [];
            this._tags = [];
            this._query = '';
            this._undo = null;
            this._toastTimer = null;
            this._drag = null;
            this._focusId = null;
        }

        isActive() { return lsGet(STORAGE_KEY, '0') === '1'; }

        setActive(on) {
            lsSet(STORAGE_KEY, on ? '1' : '0');
            document.body.classList.toggle('task-board-active', !!on);
            const viewBtn = document.getElementById('toggleViewButton');
            if (viewBtn) viewBtn.style.display = on ? 'none' : '';
            this.updateToggleButton();
            if (!on && window.appUtils && typeof window.appUtils.updateToggleViewButton === 'function') window.appUtils.updateToggleViewButton();
            if (typeof loadNotes === 'function') loadNotes();
        }
        toggle() { this.setActive(!this.isActive()); }

        updateToggleButton() {
            const btn = document.getElementById('toggleTaskBoardButton');
            if (!btn) return;
            const on = this.isActive();
            btn.classList.toggle('active', on);
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            if (on) {
                btn.innerHTML = `<i class="bi bi-kanban-fill"></i> ${esc(t('taskBoardOff', 'Notes view'))}`;
                btn.title = t('taskBoardOffTitle', 'Switch to notes view');
            } else {
                btn.innerHTML = `<i class="bi bi-kanban"></i> ${esc(t('taskBoardOn', 'Task board'))}`;
                btn.title = t('taskBoardOnTitle', 'Switch to task board');
            }
        }

        // ── persistence ─────────────────────────────────────────────────────
        async _patch(note, patch) {
            Object.assign(note, patch, { lastModified: Date.now() });
            await window.notesDB.saveNotePatch({ id: note.id, ...patch, lastModified: note.lastModified });
        }

        _placeInOrder(noteId, status, beforeId) {
            const orderMap = getOrderMap();
            getColumns().forEach(c => { orderMap[c.id] = (orderMap[c.id] || []).filter(id => id !== noteId); });
            // материализуем текущий порядок, иначе вставка «перед X» ничего не значит для новых карточек
            const colNotes = this._visibleOrder(status).filter(id => id !== noteId);
            const list = colNotes.length ? colNotes : (orderMap[status] || []);
            const idx = beforeId ? list.indexOf(beforeId) : -1;
            if (idx >= 0) list.splice(idx, 0, noteId); else list.push(noteId);
            orderMap[status] = list;
            saveOrderMap(orderMap);
        }
        _visibleOrder(status) {
            const om = getOrderMap();
            const notes = this._notes.filter(n => normalizeStatus(n) === status);
            return sortNotes(notes, om, status).map(n => n.id);
        }

        async moveTask(noteId, status, beforeId, opts) {
            const note = this._notes.find(n => n.id === noteId);
            if (!note) return;
            const prev = { status: normalizeStatus(note), order: JSON.stringify(getOrderMap()), done: lsGet(DONEAT_KEY, '{}') };
            const col = getColumns().find(c => c.id === status);
            const doneAt = lsJSON(DONEAT_KEY, {});
            if (col && col.done) doneAt[noteId] = Date.now(); else delete doneAt[noteId];
            lsSet(DONEAT_KEY, JSON.stringify(doneAt));
            this._placeInOrder(noteId, status, beforeId);
            await this._patch(note, { taskStatus: status });
            this._rerender();
            if (!(opts && opts.silent)) {
                this._toast(t('taskMovedTo', 'Moved to “{col}”', { col: columnTitle(col) }), async () => {
                    lsSet(ORDER_KEY, prev.order); lsSet(DONEAT_KEY, prev.done);
                    await this._patch(note, { taskStatus: prev.status });
                    this._rerender();
                });
            }
        }

        async toggleDone(note) {
            const cols = getColumns();
            const doneCol = cols.find(c => c.done);
            if (isDoneNote(note)) {
                const first = cols.find(c => !c.done) || cols[0];
                await this.moveTask(note.id, first.id, null, { silent: true });
                this._toast(t('taskReopened', 'Task reopened'), () => this.moveTask(note.id, doneCol.id, null, { silent: true }));
            } else {
                await this.moveTask(note.id, doneCol.id, null, { silent: true });
                this._toast(t('taskCompleted', 'Task completed'), () => this.moveTask(note.id, (cols.find(c => !c.done) || cols[0]).id, null, { silent: true }));
            }
        }

        async setPriority(note, pri) { await this._patch(note, { taskPriority: pri }); this._rerender(); }
        async setDue(note, ts) { await this._patch(note, { dueDate: ts }); this._rerender(); }
        async togglePin(note) { await this._patch(note, { pinned: !note.pinned }); this._rerender(); }

        async duplicateTask(note) {
            const full = await window.notesDB.getNote(note.id);
            if (!full) return;
            const ts = Date.now();
            const copy = { ...full, id: typeof secureNoteId === 'function' ? secureNoteId() : 'note_' + ts, creationTime: ts, lastModified: ts, pinned: false };
            copy.title = (full.title || noteTitle(full)) + ' ' + t('taskCopySuffix', '(copy)');
            await window.notesDB.saveNote(copy);
            this._placeInOrder(copy.id, normalizeStatus(note), null);
            if (typeof loadNotes === 'function') await loadNotes();
        }

        async deleteTask(note) {
            const full = await window.notesDB.getNote(note.id);
            const status = normalizeStatus(note);
            await window.notesDB.deleteNote(note.id);
            const om = getOrderMap();
            getColumns().forEach(c => { om[c.id] = (om[c.id] || []).filter(id => id !== note.id); });
            saveOrderMap(om);
            this._notes = this._notes.filter(n => n.id !== note.id);
            this._rerender();
            this._toast(t('taskDeleted', 'Task deleted'), async () => {
                if (!full) return;
                await window.notesDB.saveNote(full);
                this._placeInOrder(full.id, status, null);
                if (typeof loadNotes === 'function') await loadNotes();
            });
            if (typeof loadNotes === 'function') setTimeout(() => { if (!this._undo) loadNotes(); }, 6500);
        }

        async createQuickTask(raw, status) {
            const q = parseQuick(raw, this._tags);
            const text = q.title || t('taskNewDefault', 'New task');
            const ts = Date.now();
            const note = {
                id: typeof secureNoteId === 'function' ? secureNoteId() : 'note_' + ts,
                content: `<h1>${esc(text)}</h1><p></p>`,
                creationTime: ts, lastModified: ts, title: text,
                taskStatus: status || getColumns()[0].id, tags: q.tags, dueDate: q.due, color: '', pinned: false, taskPriority: q.priority
            };
            if (window.workspacesManager && window.workspacesManager.currentWorkspace) note.workspaceId = window.workspacesManager.currentWorkspace.id;
            await window.notesDB.saveNote(note);
            const om = getOrderMap(); om[note.taskStatus] = (om[note.taskStatus] || this._visibleOrder(note.taskStatus)).concat(note.id); saveOrderMap(om);
            this._focusAdd = note.taskStatus;
            if (typeof loadNotes === 'function') await loadNotes();
        }

        openTask(note) {
            if (typeof openModal === 'function') openModal(note.id, note.content, note.creationTime);
        }

        // ── column management ───────────────────────────────────────────────
        addColumn() {
            const cols = getColumns();
            const c = { id: uid(), name: t('taskNewColumn', 'New column'), accent: ACCENTS[(cols.length + 2) % ACCENTS.length], done: false, wip: 0, collapsed: false };
            const doneIdx = cols.findIndex(x => x.done);
            cols.splice(doneIdx >= 0 ? doneIdx : cols.length, 0, c); // новая колонка — перед «Готово»
            saveColumns(); this._rerender(); this._editColumn(c.id);
        }
        _updateColumn(id, patch) { const c = getColumns().find(x => x.id === id); if (c) { Object.assign(c, patch); saveColumns(); this._rerender(); } }
        _moveColumn(id, dir) {
            const cols = getColumns(), i = cols.findIndex(c => c.id === id), j = i + dir;
            if (i < 0 || j < 0 || j >= cols.length) return;
            [cols[i], cols[j]] = [cols[j], cols[i]]; saveColumns(); this._rerender();
        }
        async _deleteColumn(id) {
            const cols = getColumns();
            if (cols.length <= 1) return;
            const target = cols.find(c => c.id !== id);
            const run = async () => {
                for (const n of this._notes.filter(n => normalizeStatus(n) === id)) await this._patch(n, { taskStatus: target.id });
                _cols = cols.filter(c => c.id !== id);
                if (!_cols.some(c => c.done)) _cols[_cols.length - 1].done = true;
                saveColumns(); this._rerender();
            };
            const msg = t('taskDeleteColumnConfirm', 'Delete this column? Its tasks will move to “{col}”.', { col: columnTitle(target) });
            if (typeof showConfirmModal === 'function') showConfirmModal(msg, run); else if (confirm(msg)) run();
        }
        _editColumn(id) {
            const h = document.querySelector(`.tb-column[data-status="${id}"] .tb-column-name`);
            if (h) this._inlineRename(h, id);
        }
        _inlineRename(h, id) {
            const col = getColumns().find(c => c.id === id);
            const inp = document.createElement('input');
            inp.className = 'tb-rename'; inp.value = columnTitle(col); inp.maxLength = 40;
            h.replaceWith(inp); inp.focus(); inp.select();
            let done = false;
            const fin = ok => { if (done) return; done = true; const v = inp.value.trim(); if (ok && v) this._updateColumn(id, { name: v }); else this._rerender(); };
            inp.addEventListener('blur', () => fin(true));
            inp.addEventListener('keydown', e => { if (e.key === 'Enter') fin(true); else if (e.key === 'Escape') fin(false); });
        }

        // ── popovers ────────────────────────────────────────────────────────
        _closePop() { document.querySelectorAll('.tb-pop').forEach(p => p.remove()); }
        _openPop(anchor, html, wire) {
            this._closePop();
            const pop = document.createElement('div');
            pop.className = 'tb-pop'; pop.setAttribute('role', 'menu'); pop.innerHTML = html;
            document.body.appendChild(pop);
            const r = anchor.getBoundingClientRect();
            const w = pop.offsetWidth, h = pop.offsetHeight;
            let left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
            let top = r.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
            pop.style.left = left + 'px'; pop.style.top = top + 'px';
            wire(pop);
            const first = pop.querySelector('button, input'); if (first) first.focus();
            return pop;
        }

        _taskMenu(note, anchor) {
            const cols = getColumns(), status = normalizeStatus(note), pri = note.taskPriority || '';
            const due = note.dueDate;
            const html = `
              <div class="tb-pop-sec">${esc(t('taskPriority', 'Priority'))}</div>
              <div class="tb-pop-seg">${['', 'low', 'medium', 'high'].map(p => `<button type="button" data-pri="${p}" class="${pri === p ? 'on' : ''} tb-pri-${p || 'none'}">${esc(p === 'high' ? t('taskPriorityHigh', 'High') : p === 'medium' ? t('taskPriorityMid', 'Medium') : p === 'low' ? t('taskPriorityLow', 'Low') : t('taskPriorityNone', 'None'))}</button>`).join('')}</div>
              <div class="tb-pop-sec">${esc(t('dueDate', 'Due date'))}</div>
              <div class="tb-pop-seg tb-wrap">
                <button type="button" data-due="0">${esc(t('taskToday', 'Today'))}</button>
                <button type="button" data-due="1">${esc(t('taskTomorrow', 'Tomorrow'))}</button>
                <button type="button" data-due="7">${esc(t('taskNextWeek', 'Next week'))}</button>
                <button type="button" data-due="pick"><i class="bi bi-calendar3"></i></button>
                ${due ? `<button type="button" data-due="clear" class="tb-danger"><i class="bi bi-x-lg"></i></button>` : ''}
              </div>
              <input type="date" class="tb-pop-date" hidden value="${due ? new Date(due).toISOString().slice(0, 10) : ''}">
              <div class="tb-pop-sec">${esc(t('taskMoveMenu', 'Move task'))}</div>
              ${cols.filter(c => c.id !== status).map(c => `<button type="button" class="tb-pop-item" data-move="${c.id}"><i class="bi ${colIcon(c)}" style="color:${c.accent}"></i> ${esc(columnTitle(c))}</button>`).join('')}
              <div class="tb-pop-sep"></div>
              <button type="button" class="tb-pop-item" data-act="pin"><i class="bi ${note.pinned ? 'bi-pin-angle' : 'bi-pin-angle-fill'}"></i> ${esc(note.pinned ? t('taskUnpin', 'Unpin') : t('taskPin', 'Pin to top'))}</button>
              <button type="button" class="tb-pop-item" data-act="dup"><i class="bi bi-files"></i> ${esc(t('taskDuplicate', 'Duplicate'))}</button>
              <button type="button" class="tb-pop-item tb-danger" data-act="del"><i class="bi bi-trash"></i> ${esc(t('delete', 'Delete'))}</button>`;
            this._openPop(anchor, html, pop => {
                const close = () => this._closePop();
                pop.querySelectorAll('[data-pri]').forEach(b => b.onclick = () => { close(); this.setPriority(note, b.dataset.pri); });
                const date = pop.querySelector('.tb-pop-date');
                pop.querySelectorAll('[data-due]').forEach(b => b.onclick = () => {
                    const v = b.dataset.due;
                    if (v === 'pick') { date.hidden = false; if (date.showPicker) { try { date.showPicker(); } catch (e) { /* needs gesture */ } } date.focus(); return; }
                    close();
                    if (v === 'clear') return this.setDue(note, null);
                    const d = new Date(); d.setDate(d.getDate() + (+v)); d.setHours(18, 0, 0, 0); this.setDue(note, d.getTime());
                });
                date.onchange = () => { if (!date.value) return; const [y, m, d] = date.value.split('-').map(Number); close(); this.setDue(note, new Date(y, m - 1, d, 18).getTime()); };
                pop.querySelectorAll('[data-move]').forEach(b => b.onclick = () => { close(); this.moveTask(note.id, b.dataset.move); });
                pop.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
                    close();
                    if (b.dataset.act === 'pin') this.togglePin(note);
                    else if (b.dataset.act === 'dup') this.duplicateTask(note);
                    else this.deleteTask(note);
                });
            });
        }

        _columnMenu(col, anchor) {
            const cols = getColumns(), i = cols.findIndex(c => c.id === col.id);
            const html = `
              <button type="button" class="tb-pop-item" data-a="rename"><i class="bi bi-pencil"></i> ${esc(t('taskRenameColumn', 'Rename'))}</button>
              <div class="tb-pop-sec">${esc(t('taskColor', 'Color'))}</div>
              <div class="tb-swatches">${ACCENTS.map(a => `<button type="button" data-color="${a}" class="${a === col.accent ? 'on' : ''}" style="background:${a}" aria-label="${a}"></button>`).join('')}</div>
              <div class="tb-pop-sec">${esc(t('taskWip', 'WIP limit'))} <span class="tb-pop-hint">${esc(t('taskWipHint', '0 = no limit'))}</span></div>
              <div class="tb-stepper"><button type="button" data-wip="-1" aria-label="−">−</button><output>${col.wip || 0}</output><button type="button" data-wip="1" aria-label="+">+</button></div>
              <label class="tb-pop-check"><input type="checkbox" data-a="done" ${col.done ? 'checked' : ''}> ${esc(t('taskColumnIsDone', 'Tasks here count as completed'))}</label>
              <div class="tb-pop-sep"></div>
              <button type="button" class="tb-pop-item" data-a="left" ${i === 0 ? 'disabled' : ''}><i class="bi bi-arrow-left"></i> ${esc(t('taskMoveLeft', 'Move left'))}</button>
              <button type="button" class="tb-pop-item" data-a="right" ${i === cols.length - 1 ? 'disabled' : ''}><i class="bi bi-arrow-right"></i> ${esc(t('taskMoveRight', 'Move right'))}</button>
              <button type="button" class="tb-pop-item tb-danger" data-a="del" ${cols.length <= 1 ? 'disabled' : ''}><i class="bi bi-trash"></i> ${esc(t('taskDeleteColumn', 'Delete column'))}</button>`;
            this._openPop(anchor, html, pop => {
                pop.querySelector('[data-a=rename]').onclick = () => { this._closePop(); this._editColumn(col.id); };
                pop.querySelectorAll('[data-color]').forEach(b => b.onclick = () => { this._closePop(); this._updateColumn(col.id, { accent: b.dataset.color }); });
                const out = pop.querySelector('output');
                pop.querySelectorAll('[data-wip]').forEach(b => b.onclick = () => {
                    const v = Math.max(0, Math.min(99, (col.wip || 0) + (+b.dataset.wip)));
                    col.wip = v; out.textContent = v; saveColumns(); clearTimeout(this._wipT); this._wipT = setTimeout(() => this._rerender(), 350);
                });
                pop.querySelector('[data-a=done]').onchange = e => {
                    if (!e.target.checked && cols.filter(c => c.done).length <= 1 && col.done) { e.target.checked = true; return; }
                    this._closePop(); this._updateColumn(col.id, { done: e.target.checked });
                };
                pop.querySelector('[data-a=left]').onclick = () => { this._closePop(); this._moveColumn(col.id, -1); };
                pop.querySelector('[data-a=right]').onclick = () => { this._closePop(); this._moveColumn(col.id, 1); };
                pop.querySelector('[data-a=del]').onclick = () => { this._closePop(); this._deleteColumn(col.id); };
            });
        }

        // ── undo toast ──────────────────────────────────────────────────────
        _toast(msg, undoFn) {
            clearTimeout(this._toastTimer);
            document.querySelectorAll('.tb-toast').forEach(e => e.remove());
            const el = document.createElement('div');
            el.className = 'tb-toast'; el.setAttribute('role', 'status');
            el.innerHTML = `<span>${esc(msg)}</span>${undoFn ? `<button type="button">${esc(t('undo', 'Undo'))}</button>` : ''}`;
            document.body.appendChild(el);
            requestAnimationFrame(() => el.classList.add('show'));
            this._undo = undoFn || null;
            const kill = () => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); this._undo = null; };
            if (undoFn) el.querySelector('button').onclick = async () => { clearTimeout(this._toastTimer); const f = this._undo; kill(); if (f) await f(); };
            this._toastTimer = setTimeout(kill, 6000);
        }

        // ── toolbar ─────────────────────────────────────────────────────────
        _stats() {
            const all = this._notes, done = all.filter(isDoneNote).length;
            const overdue = all.filter(n => n.dueDate && !isDoneNote(n) && dayDiff(n.dueDate) < 0).length;
            const today = all.filter(n => n.dueDate && !isDoneNote(n) && dayDiff(n.dueDate) === 0).length;
            const doneAt = lsJSON(DONEAT_KEY, {});
            const weekAgo = Date.now() - 7 * DAY;
            const week = Object.keys(doneAt).filter(id => doneAt[id] > weekAgo && all.some(n => n.id === id && isDoneNote(n))).length;
            return { total: all.length, done, overdue, today, week, pct: all.length ? Math.round(done / all.length * 100) : 0 };
        }

        _buildToolbar() {
            const wrap = document.createElement('div');
            wrap.className = 'tb-toolbar'; wrap.id = 'taskBoardToolbar';
            const filter = lsGet(FILTER_KEY, 'all'), sort = lsGet(SORT_KEY, 'manual'), layout = lsGet(LAYOUT_KEY, 'board'), lanes = lsGet(LANES_KEY, 'none');
            const s = this._stats();
            const chip = (f, label, icon) => `<button type="button" class="tb-chip${filter === f ? ' active' : ''}" data-filter="${esc(f)}">${icon ? `<i class="bi ${icon}"></i>` : ''}${esc(label)}</button>`;
            const tagChips = this._tags.filter(tg => this._notes.some(n => (n.tags || []).includes(tg.id))).map(tg =>
                `<button type="button" class="tb-chip tb-tag-chip${filter === 'tag:' + tg.id ? ' active' : ''}" data-filter="tag:${esc(tg.id)}" style="--tag-color:${tagColor(tg)}">${esc(tg.name)}</button>`).join('');
            wrap.innerHTML = `
              <div class="tb-bar-top">
                <div class="tb-seg" role="tablist" aria-label="${esc(t('taskLayout', 'Layout'))}">
                  <button type="button" role="tab" data-layout="board" class="${layout === 'board' ? 'on' : ''}"><i class="bi bi-kanban"></i><span>${esc(t('taskLayoutBoard', 'Board'))}</span></button>
                  <button type="button" role="tab" data-layout="list" class="${layout === 'list' ? 'on' : ''}"><i class="bi bi-list-check"></i><span>${esc(t('taskLayoutList', 'List'))}</span></button>
                </div>
                <label class="tb-search"><i class="bi bi-search"></i><input type="search" id="tbSearch" placeholder="${esc(t('taskSearch', 'Search tasks…'))}" value="${esc(this._query)}" autocomplete="off" aria-label="${esc(t('taskSearch', 'Search tasks…'))}"><kbd>/</kbd></label>
                <div class="tb-stats" title="${esc(t('taskStatsTitle', 'Completed / total'))}">
                  <div class="tb-ring" style="--p:${s.pct}"><span>${s.pct}%</span></div>
                  <div class="tb-stats-txt"><b>${s.done}/${s.total}</b> ${esc(t('taskStatsDone', 'done'))}
                    ${s.overdue ? `<span class="tb-stat-bad"><i class="bi bi-exclamation-circle-fill"></i> ${s.overdue}</span>` : ''}
                    ${s.today ? `<span class="tb-stat-warn"><i class="bi bi-clock-fill"></i> ${s.today}</span>` : ''}
                    ${s.week ? `<span class="tb-stat-ok" title="${esc(t('taskStatsWeek', 'Completed in the last 7 days'))}"><i class="bi bi-lightning-charge-fill"></i> ${s.week}</span>` : ''}</div>
                </div>
              </div>
              <div class="tb-bar-row">
                ${chip('all', t('taskFilterAll', 'All'))}${chip('overdue', t('taskFilterOverdue', 'Overdue'), 'bi-exclamation-circle')}${chip('today', t('taskToday', 'Today'), 'bi-sun')}
                ${chip('week', t('taskFilterWeek', 'This week'), 'bi-calendar-week')}${chip('priority', t('taskFilterPriority', 'Priority'), 'bi-flag')}${chip('nodate', t('taskFilterNoDate', 'No date'), 'bi-calendar-x')}${tagChips}
              </div>
              <div class="tb-bar-row tb-bar-opts">
                <label class="tb-select"><i class="bi bi-sort-down"></i><select id="tbSort" aria-label="${esc(t('taskBoardSort', 'Sort'))}">
                  ${[['manual', t('taskSortManual', 'Manual')], ['due', t('taskSortDue', 'Due date')], ['priority', t('taskSortPriority', 'Priority')], ['updated', t('taskSortUpdated', 'Recently updated')]].map(([v, l]) => `<option value="${v}"${sort === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
                ${layout === 'board' ? `<label class="tb-select"><i class="bi bi-layout-split"></i><select id="tbLanes" aria-label="${esc(t('taskLanes', 'Group'))}">
                  <option value="none"${lanes === 'none' ? ' selected' : ''}>${esc(t('taskLanesNone', 'No grouping'))}</option>
                  <option value="priority"${lanes === 'priority' ? ' selected' : ''}>${esc(t('taskLanesPriority', 'Group by priority'))}</option></select></label>
                <button type="button" class="tb-chip tb-add-col" id="tbAddCol"><i class="bi bi-plus-lg"></i>${esc(t('taskAddColumn', 'Column'))}</button>` : ''}
                <span class="tb-help" tabindex="0" title="${esc(t('taskQuickHelp', 'Quick add: Buy milk !high #tag @tomorrow · Keys: N new, / search, Space done, Alt+←/→ move'))}"><i class="bi bi-keyboard"></i></span>
              </div>`;
            wrap.querySelectorAll('[data-filter]').forEach(b => b.onclick = () => { lsSet(FILTER_KEY, b.dataset.filter); this._rerender(); });
            wrap.querySelectorAll('[data-layout]').forEach(b => b.onclick = () => { lsSet(LAYOUT_KEY, b.dataset.layout); this._rerender(); });
            wrap.querySelector('#tbSort').onchange = e => { lsSet(SORT_KEY, e.target.value); this._rerender(); };
            const lanesSel = wrap.querySelector('#tbLanes'); if (lanesSel) lanesSel.onchange = e => { lsSet(LANES_KEY, e.target.value); this._rerender(); };
            const addCol = wrap.querySelector('#tbAddCol'); if (addCol) addCol.onclick = () => this.addColumn();
            const search = wrap.querySelector('#tbSearch');
            let st; search.addEventListener('input', () => { clearTimeout(st); st = setTimeout(() => { this._query = search.value.trim().toLowerCase(); this._paintBody(); }, 120); });
            search.addEventListener('keydown', e => { if (e.key === 'Escape') { search.value = ''; this._query = ''; this._paintBody(); search.blur(); } });
            return wrap;
        }

        // ── card ────────────────────────────────────────────────────────────
        _dueChip(note) {
            if (!note.dueDate) return '';
            const diff = dayDiff(note.dueDate), done = isDoneNote(note);
            let cls = 'tb-due', label;
            const d = new Date(note.dueDate);
            if (diff === 0) label = t('taskToday', 'Today'); else if (diff === 1) label = t('taskTomorrow', 'Tomorrow');
            else if (diff === -1) label = t('taskYesterday', 'Yesterday');
            else label = d.toLocaleDateString(dateLocale(), { month: 'short', day: 'numeric' });
            if (!done) { if (diff < 0) cls += ' tb-due-overdue'; else if (diff === 0) cls += ' tb-due-today'; else if (diff <= 2) cls += ' tb-due-soon'; }
            return `<span class="${cls}" title="${esc(d.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' }))}"><i class="bi bi-calendar-event"></i>${esc(label)}</span>`;
        }

        _renderCard(note, compact) {
            const card = document.createElement('article');
            const done = isDoneNote(note), pri = note.taskPriority || '', title = noteTitle(note);
            card.className = 'tb-card' + (done ? ' tb-card-done' : '') + (note.pinned ? ' tb-card-pinned' : '') + (pri ? ' tb-pri-' + pri : '');
            card.dataset.noteId = note.id; card.tabIndex = 0;
            card.setAttribute('role', 'listitem');
            if (note.color) card.style.setProperty('--tb-accent', note.color);
            const priLbl = pri === 'high' ? t('taskPriorityHigh', 'High') : pri === 'medium' ? t('taskPriorityMid', 'Medium') : pri === 'low' ? t('taskPriorityLow', 'Low') : '';
            const cl = checklist(note.content);
            const pct = cl ? Math.round(cl.checked / cl.total * 100) : null;
            const preview = compact ? '' : bodyPreview(note, title);
            const tagsHtml = (note.tags || []).map(id => this._tags.find(x => x.id === id)).filter(Boolean)
                .map(tg => `<span class="tb-tag" style="--tag-color:${tagColor(tg)}">${esc(tg.name)}</span>`).join('');
            card.innerHTML = `
              <button type="button" class="tb-check${done ? ' on' : ''}" role="checkbox" aria-checked="${done}" aria-label="${esc(done ? t('taskReopen', 'Mark as not done') : t('taskComplete', 'Mark as done'))}"><i class="bi bi-check-lg"></i></button>
              <div class="tb-card-main">
                <div class="tb-card-head">
                  <h3 class="tb-card-title">${note.pinned ? '<i class="bi bi-pin-angle-fill tb-pin"></i>' : ''}${esc(title)}</h3>
                  <button type="button" class="tb-more" aria-haspopup="menu" aria-label="${esc(t('taskMoreActions', 'More actions'))}"><i class="bi bi-three-dots"></i></button>
                </div>
                ${preview ? `<p class="tb-card-preview">${esc(preview)}</p>` : ''}
                <div class="tb-card-meta">
                  ${pri ? `<span class="tb-priority tb-priority-${pri}"><i class="bi bi-flag-fill"></i>${esc(priLbl)}</span>` : ''}
                  ${this._dueChip(note)}
                  ${cl ? `<span class="tb-sub" title="${esc(t('taskSubtasks', 'Checklist'))}"><i class="bi bi-check2-square"></i>${cl.checked}/${cl.total}</span>` : ''}
                  ${tagsHtml}
                </div>
                ${cl ? `<div class="tb-progress" aria-hidden="true"><div class="tb-progress-bar${pct === 100 ? ' full' : ''}" style="width:${pct}%"></div></div>` : ''}
              </div>`;

            card.querySelector('.tb-check').addEventListener('click', e => { e.stopPropagation(); this.toggleDone(note); });
            card.querySelector('.tb-more').addEventListener('click', e => { e.stopPropagation(); this._taskMenu(note, e.currentTarget); });
            card.addEventListener('click', e => { if (this._drag && this._drag.moved) return; if (e.target.closest('.tb-check,.tb-more')) return; this.openTask(note); });
            card.addEventListener('contextmenu', e => { e.preventDefault(); this._taskMenu(note, card); });
            card.addEventListener('keydown', e => this._cardKey(e, note, card));
            card.addEventListener('pointerdown', e => this._pointerDown(e, card, note));
            return card;
        }

        _cardKey(e, note, card) {
            if (e.target !== card) return;
            const cols = getColumns(), i = cols.findIndex(c => c.id === normalizeStatus(note));
            if (e.key === 'Enter') { e.preventDefault(); this.openTask(note); }
            else if (e.key === ' ') { e.preventDefault(); this.toggleDone(note); }
            else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); this.deleteTask(note); }
            else if (e.key === 'p' || e.key === 'P') { const order = ['', 'low', 'medium', 'high']; this._focusId = note.id; this.setPriority(note, order[(order.indexOf(note.taskPriority || '') + 1) % 4]); }
            else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                e.preventDefault();
                const j = i + (e.key === 'ArrowLeft' ? -1 : 1);
                if (cols[j]) { this._focusId = note.id; this.moveTask(note.id, cols[j].id); }
            } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                e.preventDefault();
                const ids = this._visibleOrder(cols[i].id), k = ids.indexOf(note.id), nk = k + (e.key === 'ArrowUp' ? -1 : 1);
                if (nk < 0 || nk >= ids.length) return;
                ids.splice(k, 1); ids.splice(nk, 0, note.id);
                const om = getOrderMap(); om[cols[i].id] = ids; saveOrderMap(om);
                if (lsGet(SORT_KEY, 'manual') !== 'manual') lsSet(SORT_KEY, 'manual');
                this._focusId = note.id; this._rerender();
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const sib = e.key === 'ArrowDown' ? card.nextElementSibling : card.previousElementSibling;
                if (sib && sib.classList.contains('tb-card')) sib.focus();
            } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                const col = card.closest('.tb-column'); const nextCol = col && (e.key === 'ArrowRight' ? col.nextElementSibling : col.previousElementSibling);
                const target = nextCol && nextCol.querySelector('.tb-card'); if (target) { e.preventDefault(); target.focus(); }
            }
        }

        // ── drag & drop (Pointer Events: mouse, touch, pen) ─────────────────
        _pointerDown(e, card, note) {
            if (e.button != null && e.button !== 0) return;
            if (e.target.closest('.tb-check,.tb-more,input,textarea')) return;
            if (lsGet(LAYOUT_KEY, 'board') === 'list') return;
            const isTouch = e.pointerType === 'touch';
            const st = { id: note.id, card, startX: e.clientX, startY: e.clientY, moved: false, active: false, pointerId: e.pointerType, timer: null, ghost: null, ph: null, target: null };
            this._drag = st;
            const activate = () => {
                st.active = true;
                const r = card.getBoundingClientRect();
                st.dx = st.startX - r.left; st.dy = st.startY - r.top;
                const ghost = card.cloneNode(true);
                ghost.classList.add('tb-ghost'); ghost.style.width = r.width + 'px'; ghost.removeAttribute('tabindex');
                document.body.appendChild(ghost); st.ghost = ghost;
                const ph = document.createElement('div'); ph.className = 'tb-placeholder'; ph.style.height = r.height + 'px'; st.ph = ph;
                card.after(ph); card.classList.add('tb-dragging');
                document.body.classList.add('tb-is-dragging');
                if (navigator.vibrate && isTouch) navigator.vibrate(8);
                if (isTouch) document.addEventListener('touchmove', stopScroll, { passive: false }); // палец ведёт карточку, а не прокручивает страницу
            };
            const stopScroll = ev => { if (ev.cancelable) ev.preventDefault(); };
            const move = ev => {
                if (!st.active) {
                    const dist = Math.hypot(ev.clientX - st.startX, ev.clientY - st.startY);
                    if (isTouch) { if (dist > 8) { cleanup(); } return; } // палец сдвинулся до долгого нажатия — это скролл
                    if (dist < 5) return;
                    activate();
                }
                ev.preventDefault(); st.moved = true;
                st.ghost.style.transform = `translate(${ev.clientX - st.dx}px, ${ev.clientY - st.dy}px) rotate(2deg) scale(1.03)`;
                this._dragOver(st, ev.clientX, ev.clientY);
            };
            const up = async () => {
                const wasActive = st.active, target = st.target;
                cleanup();
                if (wasActive && target) {
                    const before = target.before ? target.before.dataset.noteId : null;
                    await this._dropOn(st.id, target.status, before, target.lane);
                    requestAnimationFrame(() => {
                        const el = document.querySelector(`.tb-card[data-note-id="${CSS.escape(st.id)}"]`);
                        if (!el) return;
                        el.classList.add('tb-dropped');
                        setTimeout(() => el.classList.remove('tb-dropped'), 400);
                    });
                }
                setTimeout(() => { this._drag = null; }, 0);
            };
            const cancel = ev => { if (ev.key && ev.key !== 'Escape') return; st.target = null; up(); };
            const cleanup = () => {
                clearTimeout(st.timer); document.removeEventListener('touchmove', stopScroll);
                document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
                document.removeEventListener('pointercancel', cancel); document.removeEventListener('keydown', cancel);
                cancelAnimationFrame(st.raf);
                if (st.ghost) st.ghost.remove(); if (st.ph) st.ph.remove();
                card.classList.remove('tb-dragging'); document.body.classList.remove('tb-is-dragging');
                document.querySelectorAll('.tb-column-body.drag-over, .tb-column.drag-over').forEach(el => el.classList.remove('drag-over'));
                if (!st.moved) this._drag = null;
            };
            document.addEventListener('pointermove', move, { passive: false });
            document.addEventListener('pointerup', up); document.addEventListener('pointercancel', cancel); document.addEventListener('keydown', cancel);
            if (isTouch) st.timer = setTimeout(activate, 280); // долгое нажатие запускает перенос
        }

        _dragOver(st, x, y) {
            const el = document.elementFromPoint(x, y);
            let body = el && el.closest('.tb-column-body');
            if (!body && el) { // курсор над шапкой/подвалом/пустым местом колонки — берём ближайший по вертикали список
                const col = el.closest('.tb-column');
                if (col && !col.classList.contains('collapsed')) {
                    let best = null, bd = 1e9;
                    col.querySelectorAll('.tb-column-body').forEach(bd2 => { const r = bd2.getBoundingClientRect(); const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0; if (d < bd) { bd = d; best = bd2; } });
                    body = best;
                }
            }
            document.querySelectorAll('.tb-column.drag-over').forEach(c => c.classList.remove('drag-over'));
            // автоскролл по краям
            const scroller = document.querySelector('.tb-columns');
            if (scroller) {
                const r = scroller.getBoundingClientRect(); let dx = 0;
                if (x < r.left + 70) dx = -14; else if (x > r.right - 70) dx = 14;
                cancelAnimationFrame(st.raf);
                if (dx) { const tick = () => { scroller.scrollLeft += dx; st.raf = requestAnimationFrame(tick); }; st.raf = requestAnimationFrame(tick); }
            }
            const list = el && el.closest('.tb-list-group');
            if (list) { st.target = { status: null, listGroup: list.dataset.group }; list.classList.add('drag-over'); return; }
            if (!body) { st.target = null; return; }
            body.closest('.tb-column').classList.add('drag-over');
            const cards = [...body.querySelectorAll('.tb-card:not(.tb-dragging)')];
            let before = null;
            for (const c of cards) { const r = c.getBoundingClientRect(); if (y < r.top + r.height / 2) { before = c; break; } }
            const moved = st.ph.parentNode !== body || (before ? st.ph.nextElementSibling !== before : body.lastElementChild !== st.ph);
            if (moved) this._slideCards(body, () => { if (before) body.insertBefore(st.ph, before); else body.appendChild(st.ph); });
            st.target = { status: body.closest('.tb-column').dataset.status, before, lane: body.dataset.lane || null };
        }

        // соседние карточки плавно расступаются перед местом вставки
        _slideCards(body, mutate) {
            const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
            const cards = [...body.querySelectorAll('.tb-card:not(.tb-dragging)')];
            const tops = cards.map(c => c.getBoundingClientRect().top);
            mutate();
            if (calm) return;
            cards.forEach((c, i) => {
                const d = tops[i] - c.getBoundingClientRect().top;
                if (d && c.animate) c.animate([{ translate: `0 ${d}px` }, { translate: '0 0' }], { duration: 180, easing: 'ease-out' });
            });
        }

        async _dropOn(noteId, status, beforeId, lane) {
            const note = this._notes.find(n => n.id === noteId);
            if (!note) return;
            if (lane != null && lane !== (note.taskPriority || 'none')) await this._patch(note, { taskPriority: lane === 'none' ? '' : lane });
            if (lsGet(SORT_KEY, 'manual') !== 'manual') lsSet(SORT_KEY, 'manual');
            await this.moveTask(noteId, status, beforeId);
        }

        // ── rendering ───────────────────────────────────────────────────────
        _visibleNotes() {
            const filter = lsGet(FILTER_KEY, 'all');
            return this._notes.filter(n => matchesFilter(n, filter, this._query));
        }

        _rerender() {
            if (!this.isActive()) return;
            this.render(this._notes, { cached: true });
        }

        _paintBody() {
            const host = document.getElementById('notesContainer');
            if (!host) return;
            const keep = this._captureScroll();
            host.querySelectorAll('.tb-board, .tb-list, .tb-empty-state').forEach(el => el.remove());
            host.appendChild(lsGet(LAYOUT_KEY, 'board') === 'list' ? this._buildList() : this._buildBoard());
            this._restoreScroll(keep);
            this._afterPaint();
        }

        _afterPaint() {
            if (this._focusId) { const c = document.querySelector(`.tb-card[data-note-id="${CSS.escape(this._focusId)}"]`); if (c) c.focus(); this._focusId = null; }
            if (this._focusAdd) { const i = document.querySelector(`.tb-column[data-status="${CSS.escape(this._focusAdd)}"] .tb-quick-input`); if (i) i.focus(); this._focusAdd = null; }
        }
        _captureScroll() {
            const sc = document.querySelector('.tb-columns');
            const bodies = {}; document.querySelectorAll('.tb-column-body').forEach(b => { bodies[b.closest('.tb-column').dataset.status + '|' + (b.dataset.lane || '')] = b.scrollTop; });
            return { left: sc ? sc.scrollLeft : 0, bodies, page: window.scrollY };
        }
        _restoreScroll(k) {
            const sc = document.querySelector('.tb-columns'); if (sc) sc.scrollLeft = k.left;
            document.querySelectorAll('.tb-column-body').forEach(b => { const v = k.bodies[b.closest('.tb-column').dataset.status + '|' + (b.dataset.lane || '')]; if (v) b.scrollTop = v; });
        }

        _emptyState(hasFilter) {
            const empty = document.createElement('div');
            empty.className = 'tb-empty-state';
            empty.innerHTML = `<div class="tb-empty-icon"><i class="bi ${hasFilter ? 'bi-funnel' : 'bi-kanban'}"></i></div>
              <p>${esc(hasFilter ? t('taskBoardEmpty', 'No tasks match the filter. Create a task or change the filter.') : t('taskBoardNoTasks', 'No tasks yet. Add one in any column below.'))}</p>
              ${hasFilter ? `<button type="button" class="tb-empty-clear"><i class="bi bi-x-circle"></i> ${esc(t('taskFilterClear', 'Clear filter'))}</button>` : ''}`;
            const b = empty.querySelector('.tb-empty-clear');
            if (b) b.onclick = () => { lsSet(FILTER_KEY, 'all'); this._query = ''; this._rerender(); };
            return empty;
        }

        _buildBoard() {
            const board = document.createElement('div'); board.className = 'tb-board';
            const visible = this._visibleNotes();
            const hasFilter = lsGet(FILTER_KEY, 'all') !== 'all' || !!this._query;
            const wrap = document.createElement('div'); wrap.className = 'tb-columns'; wrap.setAttribute('role', 'list');
            const om = getOrderMap(), lanes = lsGet(LANES_KEY, 'none') === 'priority';
            getColumns().forEach(col => {
                const all = this._notes.filter(n => normalizeStatus(n) === col.id).length;
                const colNotes = sortNotes(visible.filter(n => normalizeStatus(n) === col.id), om, col.id);
                const over = col.wip && !col.done && all > col.wip;
                const el = document.createElement('section');
                el.className = 'tb-column' + (col.collapsed ? ' collapsed' : '') + (over ? ' wip-over' : '');
                el.dataset.status = col.id; el.style.setProperty('--tb-col-accent', col.accent);
                el.innerHTML = `
                  <header class="tb-column-header">
                    <button type="button" class="tb-col-toggle" aria-expanded="${!col.collapsed}" aria-label="${esc(t('taskToggleColumn', 'Collapse / expand'))}"><i class="bi ${colIcon(col)}"></i></button>
                    <h2 class="tb-column-name" title="${esc(t('taskRenameHint', 'Double-click to rename'))}">${esc(columnTitle(col))}</h2>
                    <span class="tb-column-count${over ? ' over' : ''}" title="${col.wip ? esc(t('taskWip', 'WIP limit') + ': ' + col.wip) : ''}">${all}${col.wip && !col.done ? ' / ' + col.wip : ''}</span>
                    <button type="button" class="tb-col-menu" aria-haspopup="menu" aria-label="${esc(t('taskColumnMenu', 'Column settings'))}"><i class="bi bi-three-dots"></i></button>
                  </header>
                  <div class="tb-column-scroll"></div>
                  <div class="tb-column-footer">
                    <i class="bi bi-plus-lg"></i>
                    <input type="text" class="tb-quick-input" placeholder="${esc(t('taskAddPlaceholder', 'Add a task…'))}" autocomplete="off" aria-label="${esc(t('taskAddCard', 'Add task'))}">
                  </div>`;
                const scroll = el.querySelector('.tb-column-scroll');
                const mkBody = (items, lane) => {
                    const b = document.createElement('div'); b.className = 'tb-column-body'; b.setAttribute('role', 'list'); if (lane != null) b.dataset.lane = lane;
                    items.forEach(n => b.appendChild(this._renderCard(n)));
                    if (!items.length) { const ph = document.createElement('p'); ph.className = 'tb-column-empty'; ph.textContent = t('taskEmptyColumn', 'Drop tasks here'); b.appendChild(ph); }
                    return b;
                };
                if (lanes) {
                    [['high', t('taskPriorityHigh', 'High')], ['medium', t('taskPriorityMid', 'Medium')], ['low', t('taskPriorityLow', 'Low')], ['none', t('taskPriorityNone', 'None')]].forEach(([k, label]) => {
                        const items = colNotes.filter(n => (n.taskPriority || 'none') === k);
                        const lane = document.createElement('div'); lane.className = 'tb-lane tb-lane-' + k;
                        lane.innerHTML = `<div class="tb-lane-title"><i class="bi bi-flag-fill"></i>${esc(label)}<span>${items.length}</span></div>`;
                        lane.appendChild(mkBody(items, k)); scroll.appendChild(lane);
                    });
                } else scroll.appendChild(mkBody(colNotes));

                const inp = el.querySelector('.tb-quick-input');
                inp.addEventListener('keydown', e => {
                    if (e.key === 'Enter' && inp.value.trim()) { e.preventDefault(); const v = inp.value; inp.value = ''; this.createQuickTask(v, col.id); }
                    else if (e.key === 'Escape') inp.blur();
                });
                el.querySelector('.tb-col-toggle').onclick = () => this._updateColumn(col.id, { collapsed: !col.collapsed });
                el.querySelector('.tb-col-menu').onclick = e => { e.stopPropagation(); this._columnMenu(col, e.currentTarget); };
                el.querySelector('.tb-column-name').addEventListener('dblclick', e => this._inlineRename(e.currentTarget, col.id));
                wrap.appendChild(el);
            });
            if (!visible.length) board.appendChild(this._emptyState(hasFilter));
            board.appendChild(wrap);
            return board;
        }

        _buildList() {
            const list = document.createElement('div'); list.className = 'tb-list';
            const visible = this._visibleNotes();
            const hasFilter = lsGet(FILTER_KEY, 'all') !== 'all' || !!this._query;
            if (!visible.length) { list.appendChild(this._emptyState(hasFilter)); return list; }
            const om = getOrderMap(), cols = getColumns();
            const open = visible.filter(n => !isDoneNote(n)), done = visible.filter(isDoneNote);
            const byDue = (a, b) => (a.dueDate || 9e15) - (b.dueDate || 9e15) || PRI_ORDER[a.taskPriority || ''] - PRI_ORDER[b.taskPriority || ''];
            const groups = [
                ['overdue', t('taskGroupOverdue', 'Overdue'), 'bi-exclamation-circle-fill', open.filter(n => n.dueDate && dayDiff(n.dueDate) < 0).sort(byDue)],
                ['today', t('taskToday', 'Today'), 'bi-sun-fill', open.filter(n => n.dueDate && dayDiff(n.dueDate) === 0).sort(byDue)],
                ['soon', t('taskGroupUpcoming', 'Upcoming'), 'bi-calendar-week-fill', open.filter(n => n.dueDate && dayDiff(n.dueDate) > 0).sort(byDue)],
                ['nodate', t('taskFilterNoDate', 'No date'), 'bi-inbox-fill', sortNotes(open.filter(n => !n.dueDate), om, cols[0].id)],
                ['done', t('taskColDone', 'Done'), 'bi-check-circle-fill', done.sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0))]
            ];
            groups.forEach(([key, label, icon, items]) => {
                if (!items.length) return;
                const g = document.createElement('section'); g.className = 'tb-list-group tb-g-' + key; g.dataset.group = key;
                const collapsed = lsGet('taskBoardGroup_' + key, '0') === '1';
                if (collapsed) g.classList.add('collapsed');
                g.innerHTML = `<header class="tb-list-head" tabindex="0" role="button" aria-expanded="${!collapsed}"><i class="bi ${icon}"></i><h2>${esc(label)}</h2><span>${items.length}</span><i class="bi bi-chevron-down tb-chev"></i></header><div class="tb-list-body" role="list"></div>`;
                const body = g.querySelector('.tb-list-body');
                items.forEach(n => { const c = this._renderCard(n, true); c.classList.add('tb-row'); body.appendChild(c); });
                const head = g.querySelector('.tb-list-head');
                const tg = () => { const v = !g.classList.contains('collapsed'); g.classList.toggle('collapsed', v); lsSet('taskBoardGroup_' + key, v ? '1' : '0'); head.setAttribute('aria-expanded', !v); };
                head.onclick = tg; head.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); tg(); } };
                list.appendChild(g);
            });
            const add = document.createElement('div'); add.className = 'tb-list-add';
            add.innerHTML = `<i class="bi bi-plus-lg"></i><input type="text" class="tb-quick-input" placeholder="${esc(t('taskAddPlaceholder', 'Add a task…'))} (!high #tag @tomorrow)" autocomplete="off" aria-label="${esc(t('taskAddCard', 'Add task'))}">`;
            const inp = add.querySelector('input');
            inp.addEventListener('keydown', e => { if (e.key === 'Enter' && inp.value.trim()) { e.preventDefault(); const v = inp.value; inp.value = ''; this.createQuickTask(v, cols[0].id); } });
            list.insertBefore(add, list.firstChild);
            return list;
        }

        async render(notes, opts) {
            if (this._isRendering) return;
            this._isRendering = true;
            try {
                const notesContainer = document.getElementById('notesContainer');
                const notesCenter = document.querySelector('.notes_center');
                if (!notesContainer) return;
                if (!(opts && opts.cached)) {
                    this._notes = notes || [];
                    this._tags = typeof getTags === 'function' ? await getTags() : [];
                }
                const keep = this._captureScroll();
                notesContainer.innerHTML = '';
                notesContainer.className = 'task-board-view';
                if (notesCenter) notesCenter.classList.add('task-board-center');
                const old = document.getElementById('taskBoardToolbar'); if (old) old.remove();
                const hadSearchFocus = document.activeElement && document.activeElement.id === 'tbSearch';
                this._toolbar = this._buildToolbar();
                if (notesCenter) notesCenter.insertBefore(this._toolbar, notesContainer); else notesContainer.parentNode.insertBefore(this._toolbar, notesContainer);
                const welcome = document.querySelector('.welcome-message'); if (welcome) welcome.remove();
                if (!this._notes.length && typeof showWelcomeMessage === 'function') { showWelcomeMessage(); }
                notesContainer.appendChild(lsGet(LAYOUT_KEY, 'board') === 'list' ? this._buildList() : this._buildBoard());
                this._restoreScroll(keep);
                if (hadSearchFocus) { const s = document.getElementById('tbSearch'); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }
                this._afterPaint();
            } finally { this._isRendering = false; }
        }

        restore() {
            const on = this.isActive();
            document.body.classList.toggle('task-board-active', on);
            const viewBtn = document.getElementById('toggleViewButton');
            if (viewBtn) viewBtn.style.display = on ? 'none' : '';
            this.updateToggleButton();
            if (!on && window.appUtils && typeof window.appUtils.updateToggleViewButton === 'function') window.appUtils.updateToggleViewButton();
        }

        _globalKey(e) {
            if (!this.isActive()) return;
            const tag = (e.target.tagName || '').toLowerCase();
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target.isContentEditable) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            if (document.querySelector('.modal-open, .pq-overlay')) return;
            if (e.key === '/') { const s = document.getElementById('tbSearch'); if (s) { e.preventDefault(); s.focus(); } }
            else if (e.key === 'n' || e.key === 'N') { const i = document.querySelector('.tb-quick-input'); if (i) { e.preventDefault(); i.focus(); } }
            else if (e.key === 'Escape') this._closePop();
        }

        init() {
            this.restore();
            const btn = document.getElementById('toggleTaskBoardButton');
            if (btn) btn.addEventListener('click', e => { e.stopPropagation(); this.toggle(); });
            document.addEventListener('click', e => { if (!e.target.closest('.tb-pop')) this._closePop(); });
            document.addEventListener('keydown', e => this._globalKey(e));
            window.addEventListener('resize', () => this._closePop());
        }
    }

    window.taskBoard = new TaskBoardManager();
    window.taskBoard._internals = { parseQuick, parseDateWord, matchesFilter, dayDiff };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => window.taskBoard.init());
    else window.taskBoard.init();
})();
