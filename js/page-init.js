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
// Force cache refresh for old SW cache versions
if ('caches' in window) {
    caches.keys().then(function(cacheNames) {
        cacheNames.forEach(function(cacheName) {
            if (cacheName.includes('v1.0.2') || cacheName.includes('v1.0.3') ||
                cacheName.includes('v1.0.4') || cacheName.includes('v1.0.5') ||
                cacheName.includes('v1.1.0') || cacheName.includes('v1.1.1') ||
                cacheName.includes('v1.1.2') || cacheName.includes('v1.1.3')) {
                caches.delete(cacheName);
            }
        });
    });
}

// Remove styles-loading and show page on DOMContentLoaded
document.addEventListener('DOMContentLoaded', function() {
    if (document.body) {
        document.body.classList.remove('styles-loading');
        document.body.classList.add('styles-loaded');
    }
});

// All styles ship in /css/localnotes_stylesheet*.css (linked from each page).
