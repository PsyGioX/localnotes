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
 * Command Palette (Ctrl+K / Cmd+K)
 * Quick actions + instant note search, self-contained (own DOM + styles),
 * loaded last in the sequential script list so all app globals it needs
 * (notesDB, openModal, TagsCalendar, taskBoard, themeManager, AppLock)
 * are guaranteed to already exist.
 */
(function () {
    'use strict';

    var MAX_RESULTS = 8;
    var overlay = null, input = null, list = null;
    var activeIndex = -1;
    var currentItems = [];
    var notesCache = null; // populated lazily on open, cleared on close

    function t(key, fallback) {
        if (typeof window.t === 'function') {
            var v = window.t(key);
            if (v && v !== key) return v;
        }
        return fallback;
    }

    function escapeHtml(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }

    // Strip tags via regex only — never innerHTML untrusted content into a
    // live/detached DOM node just to read text back out (detached elements
    // can still fire onerror/onload for images/media before you unmount them).
    function toPlainSnippet(html, maxLen) {
        var text = String(html || '')
            .replace(/<style[\s\S]*?<\/style>/gi, ' ')
            .replace(/<[^>]*>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        return text.length > maxLen ? text.slice(0, maxLen) + '…' : text;
    }

    function injectStyles() {
        if (document.getElementById('lnp-style')) return;
        var css =
            '.lnp-ov{position:fixed;inset:0;z-index:9999;display:flex;align-items:flex-start;justify-content:center;' +
                'padding-top:12vh;background:rgba(0,0,0,.55);backdrop-filter:blur(2px);opacity:0;pointer-events:none;transition:opacity .12s;}' +
            '.lnp-ov.lnp-open{opacity:1;pointer-events:auto;}' +
            '.lnp-box{width:min(560px,92vw);max-height:70vh;display:flex;flex-direction:column;' +
                'background:var(--modal-bg,#1a1a1a);border:1px solid var(--modal-border,#272727);border-radius:14px;' +
                'box-shadow:0 16px 64px rgba(0,0,0,.45);overflow:hidden;transform:translateY(-8px);transition:transform .12s;}' +
            '.lnp-ov.lnp-open .lnp-box{transform:translateY(0);}' +
            '.lnp-inputrow{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--border-color,#272727);flex-shrink:0;}' +
            '.lnp-inputrow i{color:var(--text-secondary,#999);font-size:16px;}' +
            '.lnp-input{flex:1;background:transparent;border:0;outline:0;color:var(--text-color,#e0e0e0);font-size:15px;font-family:inherit;}' +
            '.lnp-input::placeholder{color:var(--text-secondary,#999);}' +
            '.lnp-esc{font-size:10.5px;color:var(--text-secondary,#999);border:1px solid var(--border-color,#333);border-radius:5px;padding:2px 6px;flex-shrink:0;}' +
            '.lnp-list{overflow-y:auto;padding:6px;}' +
            '.lnp-empty{padding:22px 16px;text-align:center;color:var(--text-secondary,#999);font-size:13px;}' +
            '.lnp-grouphd{font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--text-secondary,#999);padding:8px 10px 4px;}' +
            '.lnp-item{display:flex;align-items:center;gap:10px;padding:10px 10px;border-radius:8px;cursor:pointer;color:var(--text-color,#e0e0e0);}' +
            '.lnp-item i{width:18px;text-align:center;color:var(--text-secondary,#999);font-size:15px;flex-shrink:0;}' +
            '.lnp-item .lnp-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px;}' +
            '.lnp-item .lnp-snippet{display:block;font-size:11.5px;color:var(--text-secondary,#999);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
            '.lnp-item.lnp-active,.lnp-item:hover{background:rgba(88,220,131,.12);}' +
            '.lnp-item.lnp-active i,.lnp-item:hover i{color:#58dc83;}' +
            '[data-theme="light"] .lnp-item.lnp-active,[data-theme="light"] .lnp-item:hover{background:rgba(9,139,56,.1);}' +
            '[data-theme="light"] .lnp-item.lnp-active i,[data-theme="light"] .lnp-item:hover i{color:#098b38;}' +
            '@media (max-width:640px){.lnp-ov{padding-top:0;align-items:stretch;}.lnp-box{width:100%;max-height:100dvh;border-radius:0;margin-top:0;}}';
        var style = document.createElement('style');
        style.id = 'lnp-style';
        style.textContent = css;
        document.head.appendChild(style);
    }

    function buildDOM() {
        if (overlay) return;
        injectStyles();
        overlay = document.createElement('div');
        overlay.className = 'lnp-ov';
        overlay.innerHTML =
            '<div class="lnp-box" role="dialog" aria-modal="true">' +
                '<div class="lnp-inputrow">' +
                    '<i class="bi bi-search"></i>' +
                    '<input type="text" class="lnp-input" autocomplete="off" spellcheck="false">' +
                    '<span class="lnp-esc">Esc</span>' +
                '</div>' +
                '<div class="lnp-list"></div>' +
            '</div>';
        document.body.appendChild(overlay);
        input = overlay.querySelector('.lnp-input');
        list = overlay.querySelector('.lnp-list');

        overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) close(); });
        input.addEventListener('input', function () { renderResults(input.value); });
        input.addEventListener('keydown', onInputKeydown);
    }

    function staticCommands() {
        var cmds = [];
        cmds.push({
            type: 'cmd', icon: 'bi-file-earmark-plus', label: t('cpNewNote', 'New note'),
            run: function () { if (typeof window.openModal === 'function') window.openModal(); }
        });
        if (window.TagsCalendar && typeof window.TagsCalendar.openCalendar === 'function') {
            cmds.push({
                type: 'cmd', icon: 'bi-calendar3', label: t('cpOpenCalendar', 'Open calendar'),
                run: function () { window.TagsCalendar.openCalendar(); }
            });
        }
        if (window.taskBoard && typeof window.taskBoard.toggle === 'function') {
            cmds.push({
                type: 'cmd', icon: 'bi-kanban', label: t('cpToggleTaskBoard', 'Toggle task board'),
                run: function () { window.taskBoard.toggle(); }
            });
        }
        if (window.pqUI && typeof window.pqUI.open === 'function') {
            cmds.push({
                type: 'cmd', icon: 'bi-shield-lock-fill', label: t('pqTitle', 'Quantum-safe sharing'),
                run: function () { window.pqUI.open('key'); }
            });
        }
        var viewBtn = document.getElementById('toggleViewButton');
        if (viewBtn) {
            cmds.push({
                type: 'cmd', icon: 'bi-grid-3x3-gap', label: t('cpToggleView', 'Toggle grid/list view'),
                run: function () { viewBtn.click(); }
            });
        }
        if (window.themeManager && typeof window.themeManager.toggleTheme === 'function') {
            cmds.push({
                type: 'cmd', icon: 'bi-circle-half', label: t('cpToggleTheme', 'Toggle theme'),
                run: function () { window.themeManager.toggleTheme(); }
            });
        }
        if (window.AppLock && typeof window.AppLock.isUnlocked === 'function' && window.AppLock.isUnlocked()) {
            cmds.push({
                type: 'cmd', icon: 'bi-lock', label: t('cpLockNow', 'Lock now'),
                run: function () { window.AppLock.lockNow(); }
            });
        }
        if (window.GraphView && typeof window.GraphView.open === 'function') {
            cmds.push({
                type: 'cmd', icon: 'bi-diagram-3', label: t('cpOpenGraph', 'Open graph view'),
                run: function () { window.GraphView.open(); }
            });
        }
        if (window.SiteExport && typeof window.SiteExport.open === 'function') {
            cmds.push({
                type: 'cmd', icon: 'bi-globe2', label: t('cpExportSite', 'Publish as static site'),
                run: function () { window.SiteExport.open(); }
            });
        }
        return cmds;
    }

    function fetchNotesCached() {
        if (notesCache) return Promise.resolve(notesCache);
        if (!window.notesDB || typeof window.notesDB.getAllNotes !== 'function') return Promise.resolve([]);
        return window.notesDB.getAllNotes({ light: true }).then(function (notes) {
            notesCache = Array.isArray(notes) ? notes : [];
            return notesCache;
        }).catch(function () { return []; });
    }

    function renderResults(query) {
        query = (query || '').trim().toLowerCase();
        var cmds = staticCommands();

        if (!query) {
            currentItems = cmds;
            paint(cmds, []);
            return;
        }

        var matchedCmds = cmds.filter(function (c) { return c.label.toLowerCase().indexOf(query) !== -1; });

        fetchNotesCached().then(function (notes) {
            var matchedNotes = notes.filter(function (n) {
                var title = (n.title || '').toLowerCase();
                if (title.indexOf(query) !== -1) return true;
                var plain = toPlainSnippet(n.content, 4000).toLowerCase();
                return plain.indexOf(query) !== -1;
            }).slice(0, MAX_RESULTS).map(function (n) {
                return {
                    type: 'note', icon: n.pinned ? 'bi-pin-angle-fill' : 'bi-file-earmark-text',
                    label: n.title || t('cpUntitled', 'Untitled note'),
                    snippet: toPlainSnippet(n.content, 90),
                    run: function () {
                        if (typeof window.openModal === 'function') window.openModal(n.id, n.content, n.creationTime);
                    }
                };
            });

            currentItems = matchedCmds.concat(matchedNotes);
            paint(matchedCmds, matchedNotes);
        });
    }

    function paint(cmds, notes) {
        activeIndex = currentItems.length ? 0 : -1;
        if (!currentItems.length) {
            list.innerHTML = '<div class="lnp-empty">' + escapeHtml(t('cpNoResults', 'Nothing found')) + '</div>';
            return;
        }
        var html = '';
        if (cmds.length) {
            html += '<div class="lnp-grouphd">' + escapeHtml(t('cpActions', 'Actions')) + '</div>';
            cmds.forEach(function (c, i) { html += itemHtml(c, i); });
        }
        if (notes.length) {
            html += '<div class="lnp-grouphd">' + escapeHtml(t('cpNotes', 'Notes')) + '</div>';
            notes.forEach(function (n, i) { html += itemHtml(n, cmds.length + i); });
        }
        list.innerHTML = html;
        list.querySelectorAll('.lnp-item').forEach(function (el) {
            el.addEventListener('mouseenter', function () { setActive(parseInt(el.dataset.idx, 10)); });
            el.addEventListener('click', function () { activate(parseInt(el.dataset.idx, 10)); });
        });
        highlightActive();
    }

    function itemHtml(item, idx) {
        return '<div class="lnp-item" data-idx="' + idx + '">' +
            '<i class="bi ' + item.icon + '"></i>' +
            '<span class="lnp-title">' + escapeHtml(item.label) +
                (item.snippet ? '<span class="lnp-snippet">' + escapeHtml(item.snippet) + '</span>' : '') +
            '</span>' +
        '</div>';
    }

    function setActive(idx) { activeIndex = idx; highlightActive(); }

    function highlightActive() {
        var els = list.querySelectorAll('.lnp-item');
        els.forEach(function (el, i) {
            var on = i === activeIndex;
            el.classList.toggle('lnp-active', on);
            if (on) el.scrollIntoView({ block: 'nearest' });
        });
    }

    function activate(idx) {
        var item = currentItems[idx];
        if (!item) return;
        close();
        try { item.run(); } catch (e) { /* never let a broken action crash the palette */ }
    }

    function onInputKeydown(e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); if (currentItems.length) setActive((activeIndex + 1) % currentItems.length); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (currentItems.length) setActive((activeIndex - 1 + currentItems.length) % currentItems.length); }
        else if (e.key === 'Enter') { e.preventDefault(); activate(activeIndex); }
        else if (e.key === 'Escape') { e.preventDefault(); close(); }
    }

    function isOpen() { return !!(overlay && overlay.classList.contains('lnp-open')); }

    function open() {
        // Never expose note titles/search over a locked app — with the
        // vault mandatory, "not unlocked" alone is the correct guard now
        // (there's no longer a separate "configured but not this session"
        // state to also check for).
        if (window.AppLock && typeof window.AppLock.isUnlocked === 'function' && !window.AppLock.isUnlocked()) return;
        buildDOM();
        notesCache = null;
        input.value = '';
        overlay.classList.add('lnp-open');
        renderResults('');
        setTimeout(function () { input.focus(); }, 0);
    }

    function close() {
        if (!overlay) return;
        overlay.classList.remove('lnp-open');
        notesCache = null;
    }

    function toggle() { if (isOpen()) close(); else open(); }

    // Firefox doesn't reliably hand Ctrl+K to page JS at all (reserved for
    // its own search bar), so showing "Ctrl+K" there would point at a
    // shortcut that silently does nothing — show the working one instead.
    (function updateShortcutHint() {
        var hint = document.getElementById('searchShortcutHint');
        if (!hint) return;
        var isFirefox = /firefox/i.test(navigator.userAgent) && !/seamonkey/i.test(navigator.userAgent);
        var isMac = /mac/i.test(navigator.platform || navigator.userAgent);
        var mod = isMac ? '⌘' : 'Ctrl';
        hint.textContent = isFirefox ? mod + '+/' : mod + '+K';
    })();

    document.addEventListener('keydown', function (e) {
        var k = (e.key || '').toLowerCase();
        // Ctrl+K is what Notion/Slack/Linear use too, and Chrome/Edge let a
        // page intercept it fine — but Firefox reserves it hard at the
        // browser-chrome level (focuses its search bar) and won't reliably
        // hand it to page JS at all, no matter what preventDefault() does.
        // Ctrl+/ isn't claimed by any mainstream browser, so it's the
        // reliable fallback — kept as a real second binding, not just a
        // documented alternative, since Ctrl+K silently not working in some
        // browsers would otherwise look like the feature is just broken there.
        //
        // e.key is LAYOUT-DEPENDENT — physically pressing the "K" key on a
        // Cyrillic/Hebrew/Arabic/etc. layout produces a different character
        // (e.g. "л" on Russian ЙЦУКЕН), so e.key alone misses it entirely on
        // any non-Latin layout. e.code reflects the physical key position
        // regardless of layout, so check both.
        var isPaletteKey = e.code === 'KeyK' || e.code === 'Slash' || k === 'k' || k === '/';
        if ((e.ctrlKey || e.metaKey) && isPaletteKey) {
            // The rich-text editor already binds Ctrl+K to "Insert link" —
            // don't steal the shortcut while the user is typing inside it,
            // or both the link modal and the palette would open at once.
            // Quick Edit's inline note content is a separate bare
            // contenteditable region (not wrapped in .lne-editor), but the
            // same problem applies there: hijacking Ctrl+K mid-edit yanks
            // focus out of the note and pops the palette open unannounced.
            // isContentEditable covers both cases (and any future editable
            // region) since it's true for the region's descendants too;
            // the .lne-editor closest() check is kept as a fallback for
            // browsers/elements where isContentEditable isn't reliable.
            //
            // IMPORTANT: check e.target here, not document.activeElement.
            // The editor's own Ctrl+K handler runs first (target phase, on
            // the contenteditable itself) and — before this listener ever
            // sees the event on its way up to document — synchronously
            // blurs the editor to open the "Insert Link" modal (blur() is
            // called there to dismiss the mobile keyboard). By the time
            // this bubble-phase listener runs, activeElement is already
            // document.body, not the editor, so the old check silently
            // failed and the palette opened stacked underneath the link
            // modal. e.target is fixed at dispatch time and is immune to
            // that mid-flight blur, so it still correctly points at the
            // element the shortcut was actually pressed in.
            var origin = e.target;
            if (origin && (origin.isContentEditable || (origin.closest && origin.closest('.lne-editor')))) return;
            e.preventDefault();
            toggle();
        }
    });
})();
