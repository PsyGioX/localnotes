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
// Общие утилиты для приложения

// DOMPurify's config for note content adds <iframe> to the allow-list (for
// the built-in YouTube/Vimeo/etc. embed feature and the "custom iframe"
// paste box) with a free-form src/allow — sanitization alone doesn't limit
// *which* site an iframe can point to. Without this, a note imported from a
// file or received via share-to-app could carry an iframe pointed at any
// https URL, rendered live the moment the note opens (phishing/clickjacking,
// or delegated permissions via `allow`). Call this on the container right
// after DOMPurify.sanitize() wherever note HTML with iframes is rendered.
window.restrictIframeEmbeds = function restrictIframeEmbeds(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return;
    var ALLOWED_HOSTS = [
        'www.youtube.com', 'youtube.com', 'youtu.be', 'www.youtube-nocookie.com', 'youtube-nocookie.com',
        'rutube.ru', 'www.rutube.ru',
        'vk.com', 'www.vk.com', 'vk.ru', 'www.vk.ru', 'vkvideo.ru', 'www.vkvideo.ru', 'live.vkvideo.ru',
        'ok.ru', 'www.ok.ru',
        'www.tiktok.com', 'tiktok.com',
        'player.vimeo.com',
        'www.dailymotion.com', 'dailymotion.com',
        'player.twitch.tv', 'clips.twitch.tv'
    ];
    // Only permission tokens the app's own embed generator ever emits —
    // deliberately excludes camera/microphone/geolocation/clipboard-read/
    // midi/usb/serial/bluetooth/payment/display-capture etc.
    var ALLOWED_PERMISSIONS = ['autoplay', 'encrypted-media', 'fullscreen', 'picture-in-picture', 'accelerometer', 'clipboard-write', 'gyroscope'];

    container.querySelectorAll('iframe').forEach(function (f) {
        var raw = f.getAttribute('src') || f.getAttribute('data-src') || '';
        var ok = false;
        if (raw) {
            try {
                var u = new URL(raw, window.location.href);
                ok = u.protocol === 'https:' && ALLOWED_HOSTS.indexOf(u.hostname.toLowerCase()) !== -1;
            } catch (e) { ok = false; }
        }
        if (!ok) { f.remove(); return; }
        var allow = f.getAttribute('allow');
        if (allow) {
            var kept = allow.split(';').map(function (s) { return s.trim().split(' ')[0]; })
                .filter(function (tok) { return ALLOWED_PERMISSIONS.indexOf(tok) !== -1; });
            if (kept.length) f.setAttribute('allow', kept.join('; ')); else f.removeAttribute('allow');
        }
    });
};

class AppUtils {
    constructor() {
        this.currentLang = this.getCurrentLanguage();
    }
    
    // Получение текущего языка
    getCurrentLanguage() {
        if (window.currentLang) {
            return window.currentLang;
        }
        
        const path = window.location.pathname;
        const langMatch = path.match(/\/([a-z]{2})\//);
        return langMatch ? langMatch[1] : 'en';
    }
    
    // Установка года в футере
    setCurrentYear() {
        const yearSpan = document.getElementById("currentYear");
        if (yearSpan) {
            const currentYear = new Date().getFullYear();
            yearSpan.textContent = currentYear;
        }
    }
    
    // Обновление текста кнопки переключения вида
    updateToggleViewButton() {
        const btn = document.getElementById("toggleViewButton");
        if (!btn) return;
        
        const notesContainer = document.getElementById("notesContainer");
        const isFullWidth = notesContainer && notesContainer.classList.contains("full-width-view");
        
        // Получаем переводы из глобального объекта translations
        const currentLang = this.getCurrentLanguage();
        let langTranslations = null;
        
        // Пытаемся получить переводы из разных источников
        try {
            if (typeof window.translations !== 'undefined' && window.translations && window.translations[currentLang]) {
                langTranslations = window.translations[currentLang];
            }
        } catch (error) {
            langTranslations = null;
        }
        
        // Пробуем использовать функцию t() напрямую
        if (typeof window.t === 'function') {
            try {
                if (isFullWidth) {
                    btn.innerHTML = `<i class="bi bi-grid"></i> ${window.t('viewModeGrid')}`;
                } else {
                    btn.innerHTML = `<i class="bi bi-list-ul"></i> ${window.t('viewModeList')}`;
                }
            } catch (error) {
                this.useFallbackText(btn, isFullWidth, currentLang);
            }
        } else if (langTranslations && langTranslations.viewModeGrid && langTranslations.viewModeList) {
            if (isFullWidth) {
                btn.innerHTML = `<i class="bi bi-grid"></i> ${langTranslations.viewModeGrid}`;
            } else {
                btn.innerHTML = `<i class="bi bi-list-ul"></i> ${langTranslations.viewModeList}`;
            }
        } else {
            this.useFallbackText(btn, isFullWidth, currentLang);
        }
        
    }
    
    // Fallback метод для установки текста кнопки
    useFallbackText(btn, isFullWidth, currentLang) {
        const _t = (key, fb) => (window.t ? window.t(key) : fb);
        if (isFullWidth) {
            btn.innerHTML = `<i class="bi bi-grid"></i> ${_t('viewModeGrid', 'Grid')}`;
        } else {
            btn.innerHTML = `<i class="bi bi-list-ul"></i> ${_t('viewModeList', 'List')}`;
        }
    }
    
    // Переключение вида заметок
    toggleNotesView() {
        const notesContainer = document.getElementById("notesContainer");
        if (!notesContainer) return;
        
        const isFullWidth = notesContainer.classList.contains("full-width-view");
        
        // Мгновенное переключение классов
        if (isFullWidth) {
            // Переключаемся с полной ширины на сетку
            notesContainer.classList.remove("full-width-view");
            notesContainer.classList.add("default-view");
        } else {
            // Переключаемся с сетки на полную ширину
            notesContainer.classList.remove("default-view");
            notesContainer.classList.add("full-width-view");
        }
        
        // Обновляем текст кнопки сразу после переключения
        this.updateToggleViewButton();
    }
    
    // Инициализация обработчиков событий
    initEventListeners() {
        // Обработчик для кнопки переключения вида
        const toggleBtn = document.getElementById("toggleViewButton");
        if (toggleBtn) {
            toggleBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                this.toggleNotesView();
            });
        }
    }
    
    // Принудительное обновление кнопки (для вызова после загрузки переводов)
    forceUpdateToggleButton() {
        this.updateToggleViewButton();
    }
    
    // Инициализация при загрузке страницы
    init() {
        this.setCurrentYear();
        this.updateToggleViewButton();
        this.initEventListeners();
        
        // Обновляем кнопку через небольшую задержку, чтобы переводы успели загрузиться
        setTimeout(() => {
            this.updateToggleViewButton();
        }, 100);
        
        // Дополнительное обновление через больший интервал для надежности
        setTimeout(() => {
            this.updateToggleViewButton();
        }, 500);
        
    }
}

// Инициализация при загрузке DOM
document.addEventListener("DOMContentLoaded", function() {
    window.appUtils = new AppUtils();
    window.appUtils.init();
});

// Экспорт для использования в других модулях
if (typeof module !== 'undefined' && module.exports) {
    module.exports = AppUtils;
}



// ── Links inside notes ──────────────────────────────────────────────────────
// "example.com" without a scheme is a relative URL: the browser would open it
// inside the app. Complete such addresses, and never let "#…" or an empty link
// open a second copy of the app.
(function () {
    'use strict';
    var FILES = /\.(html?|php|md|txt|pdf|docx?|xlsx?|png|jpe?g|gif|webp|svg|zip|json|note)$/i;

    function normalize(href) {
        var h = String(href == null ? '' : href).trim();
        if (!h || h.charAt(0) === '#' || h.charAt(0) === '/' && h.charAt(1) !== '/') return h;
        if (h.indexOf('//') === 0) return 'https:' + h;
        if (/^(https?|mailto|tel|sms|ftp|blob|data):/i.test(h)) return h;
        if (/^[^\s@\/:]+@[^\s@\/]+\.[^\s@\/]{2,}$/.test(h)) return 'mailto:' + h;
        var host = h.split(/[\/?#]/)[0];
        var isHost = /^([\p{L}\p{N}-]+\.)+[\p{L}]{2,}(:\d+)?$/u.test(host) || /^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?$/.test(host);
        return isHost && !FILES.test(host) ? 'https://' + h : h;
    }

    // true when following the link would only open the app again (or do nothing useful)
    function opensApp(h) {
        if (!h || h.charAt(0) === '#') return true;
        try {
            var u = new URL(h, location.href);
            if (u.origin !== location.origin || u.protocol === 'blob:') return false;
            if (!/^(https?:|\/)/i.test(h)) return true;           // unknown relative text
            return /^\/(([a-z]{2})\/)?(index\.html)?$/.test(u.pathname) && !u.search;
        } catch (_) { return true; }
    }

    function scrollToAnchor(scope, hash) {
        var id = hash.slice(1);
        if (!id || !scope) return;
        try { id = decodeURIComponent(id); } catch (_) {}
        var t = scope.querySelector('[id="' + CSS.escape(id) + '"], [name="' + CSS.escape(id) + '"]');
        if (t) t.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    function onClick(e) {
        var a = e.target && e.target.closest ? e.target.closest('.noteContent a[href], .lne-editor a[href]') : null;
        if (!a) return;
        var raw = a.getAttribute('href') || '';
        var href = normalize(raw);
        if (opensApp(href)) {
            e.preventDefault();
            if (href.charAt(0) === '#') scrollToAnchor(a.closest('.noteContent, .lne-editor'), href);
            return;
        }
        if (href !== raw && !a.isContentEditable) a.setAttribute('href', href);
    }

    document.addEventListener('click', onClick, true);
    document.addEventListener('auxclick', onClick, true);
    window.lnNormalizeUrl = normalize;
    window.lnOpenLink = function (anchor) {
        var href = normalize(anchor.getAttribute('href'));
        if (opensApp(href)) { scrollToAnchor(anchor.closest('.lne-editor, .noteContent'), href); return; }
        window.open(href, '_blank', 'noopener');
    };
})();

// The editor ribbon is one row: let an ordinary mouse wheel scroll it sideways.
document.addEventListener('wheel', function (e) {
    var row = e.target && e.target.closest ? e.target.closest('.lne-toolbar-row') : null;
    if (!row || e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY) || row.scrollWidth <= row.clientWidth) return;
    row.scrollLeft += e.deltaY;
    e.preventDefault();
}, { passive: false });

// Code blocks: keep exactly one <code> per <pre> with real "\n" line breaks.
// Browsers split a code element on Enter (one <code> per line, with copied inline styles).
window.lnNormalizeCode = function (root) {
    (root || document).querySelectorAll('pre').forEach(function (pre) {
        var broken = pre.querySelector('br, div, p, code ~ code, code[style], pre > code ~ *');
        if (!broken) return;
        var text = '';
        var newline = function () { if (text && text.slice(-1) !== '\n') text += '\n'; };
        (function walk(node) {
            node.childNodes.forEach(function (child) {
                if (child.nodeType === 3) { text += child.nodeValue; return; }
                if (child.nodeType !== 1) return;
                if (child.tagName === 'BR') { text += '\n'; return; }
                var block = /^(CODE|DIV|P)$/.test(child.tagName);
                if (block) newline();
                walk(child);
            });
        })(pre);
        var first = pre.querySelector('code');
        var code = document.createElement('code');
        if (first) {
            if (first.className) code.className = first.className;
            if (first.hasAttribute('contenteditable')) code.contentEditable = first.getAttribute('contenteditable');
        }
        code.classList.remove('hljs');
        if (!code.className) code.removeAttribute('class');
        delete code.dataset.highlighted;
        code.textContent = text.replace(/\n+$/, '');
        pre.textContent = '';
        pre.appendChild(code);
    });
};

// Прокрутить к элементу только то окно, в котором он лежит (заметка, редактор), не сдвигая саму страницу.
// Страница прокручивается, только если внутреннего скроллера нет.
window.lnScrollWithin = function (el) {
    if (!el) return;
    for (let box = el.parentElement; box && box !== document.body && box !== document.documentElement; box = box.parentElement) {
        const oy = getComputedStyle(box).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && box.scrollHeight > box.clientHeight + 1) {
            box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 8, behavior: 'smooth' });
            return;
        }
    }
    const r = el.getBoundingClientRect();
    if (r.top < 70 || r.bottom > window.innerHeight) window.scrollTo({ top: window.scrollY + r.top - 80, behavior: 'smooth' });
};
