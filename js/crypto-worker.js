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
// ============================================================================
// CRYPTO WORKER — весь pipeline в отдельном потоке, UI не блокируется.
// Логика формата лежит в note-crypto-core.js (общая с главным потоком).
// op = 'encrypt' | 'decrypt'
// ============================================================================
importScripts('/js/note-crypto-core.js?v=1.21.4');

self.onmessage = async ({ data }) => {
    const { id, op, password, originInfo } = data;
    const info = new Uint8Array(originInfo);
    try {
        if (op === 'encrypt') {
            self.postMessage({ id, result: await self.LNCore.encrypt(data.text, password, info) });
        } else if (op === 'decrypt') {
            self.postMessage({ id, result: await self.LNCore.decrypt(data.encData, password, info) });
        }
    } catch (err) {
        self.postMessage({ id, error: err.message });
    }
};
