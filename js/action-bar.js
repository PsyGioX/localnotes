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
// Collapse/expand toggle for the action bar (.btn_view_div: List/Grid,
// Task Board, Lock). Adds a small chevron button at the end of the bar
// that shrinks it down to a slim strip — useful once you know where
// those actions are and don't want them taking up space on every screen.
(function () {
    'use strict';

    var STORAGE_KEY = 'ln_actionbar_collapsed';

    function gt(key, fallback) {
        try {
            if (typeof t === 'function') {
                var v = t(key);
                return (v && v !== key) ? v : fallback;
            }
        } catch (_) { /* ignore */ }
        return fallback;
    }

    // Compact/medium screens (Material 3): destinations that don't fit the
    // bottom bar / rail are mirrored into the "⋯" overflow menu. Labels are
    // read from the source buttons, so they are already translated.
    var OVERFLOW = [
        ['sidebarToggleTab', 'bi-layout-text-sidebar-reverse', 'ln-proxy-medium'],
        ['siteExportBtn', 'bi-globe2', 'ln-proxy-compact'],
        ['appLockSettingsBtn', 'bi-gear', 'ln-proxy-compact']
    ];

    function syncOverflow() {
        var menu = document.getElementById('moreActionsMenu');
        if (!menu) return;
        OVERFLOW.forEach(function (item) {
            var source = document.getElementById(item[0]);
            var proxy = menu.querySelector('[data-ln-proxy="' + item[0] + '"]');
            if (!source) { if (proxy) proxy.remove(); return; }
            if (!proxy) {
                proxy = document.createElement('button');
                proxy.type = 'button';
                proxy.className = 'ln-proxy ' + item[2];
                proxy.setAttribute('data-ln-proxy', item[0]);
                proxy.innerHTML = '<i class="bi ' + item[1] + '" aria-hidden="true"></i> <span></span>';
                proxy.addEventListener('click', function () {
                    var target = document.getElementById(item[0]);
                    if (target) setTimeout(function () { target.click(); }, 0);
                });
                menu.appendChild(proxy);
            }
            var label = source.textContent.trim() || source.title || source.getAttribute('aria-label') || '';
            proxy.querySelector('span').textContent = label;
        });
    }

    function initOverflow() {
        var toggle = document.getElementById('moreActionsToggle');
        if (!toggle) return;
        // Capture phase: runs before the menu opens, so late-injected buttons are included.
        toggle.addEventListener('click', syncOverflow, true);
        toggle.addEventListener('touchstart', syncOverflow, { capture: true, passive: true });
    }

    function init() {
        initOverflow();
        var bar = document.querySelector('.btn_view_div');
        if (!bar || bar.querySelector('.ln-actionbar-collapse')) return;

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ln-actionbar-collapse';
        btn.setAttribute('aria-label', gt('actionBarToggle', 'Toggle actions bar'));
        btn.innerHTML = '<i class="bi bi-chevron-up" aria-hidden="true"></i>';
        bar.appendChild(btn);

        var collapsed = false;
        try { collapsed = localStorage.getItem(STORAGE_KEY) === '1'; } catch (_) { /* ignore */ }
        if (collapsed) bar.classList.add('ln-collapsed');

        btn.addEventListener('click', function () {
            var isCollapsed = bar.classList.toggle('ln-collapsed');
            try { localStorage.setItem(STORAGE_KEY, isCollapsed ? '1' : '0'); } catch (_) { /* ignore */ }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
