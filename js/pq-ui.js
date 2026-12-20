/*
 * Local Notes — «Quantum-safe sharing» dialog.
 * Copyright (c) 2026 PsyGioX. Licensed under the MIT License.
 *
 * Вкладки: Мой ключ · Отправить · Получить.
 * Личность (ключи X25519 + ML-KEM-1024 + ML-DSA-87) хранится в зашифрованных настройках
 * хранилища (notesDB.saveEncryptedSetting), открытый ключ можно свободно передавать.
 */
(function () {
    'use strict';

    const SETTING = 'pqIdentity';
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const T = (k, fb) => (window.t && window.t.has && window.t.has(k)) ? window.t(k) : fb;

    let identity = null;
    let root = null;

    function loadCss() {
        if (document.getElementById('pqCss')) return;
        const l = document.createElement('link');
        l.id = 'pqCss'; l.rel = 'stylesheet'; l.href = '/css/pq.css?v=1.18.0';
        document.head.appendChild(l);
    }
    function loadScript(src) {
        return new Promise((res, rej) => {
            const s = document.createElement('script'); s.src = src; s.async = true;
            const t = setTimeout(() => { s.remove(); rej(new Error('Timed out loading ' + src.split('?')[0])); }, 20000);
            s.onload = () => { clearTimeout(t); res(); };
            s.onerror = () => { clearTimeout(t); s.remove(); rej(new Error('Failed to load ' + src.split('?')[0])); };
            document.head.appendChild(s);
        });
    }
    async function ensureLib() {
        if (window.LNPQ && window.LNPQ.ready()) return;
        if (!window.LNPQC_PRIMS) await loadScript('/js/vendor/pqc-prims.js?v=1.18.0');
        if (!window.LNPQ) await loadScript('/js/pq-crypto.js?v=1.18.0');
    }

    async function loadIdentity() {
        if (identity) return identity;
        try {
            const rec = await window.notesDB.getEncryptedSetting(SETTING);
            if (rec) identity = window.LNPQ.deserializeIdentity(rec);
        } catch (e) { console.warn('PQ identity unavailable', e); }
        return identity;
    }
    async function createIdentity() {
        if (!window.notesDB.vaultReady) throw new Error(T('pqVaultLocked', 'Unlock the app first — the key is stored inside the encrypted vault.'));
        identity = window.LNPQ.generateIdentity();
        await window.notesDB.saveEncryptedSetting(SETTING, window.LNPQ.serializeIdentity(identity));
        return identity;
    }

    function toast(msg, kind) {
        const el = document.createElement('div');
        el.className = 'pq-toast' + (kind ? ' pq-toast-' + kind : '');
        el.textContent = msg; el.setAttribute('role', 'status');
        document.body.appendChild(el);
        requestAnimationFrame(() => el.classList.add('show'));
        setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, 2600);
    }
    async function copy(text, okMsg) {
        try { await navigator.clipboard.writeText(text); toast(okMsg || T('pqCopied', 'Copied')); }
        catch { toast(T('pqCopyFail', 'Could not copy — select the text manually'), 'warn'); }
    }
    function download(name, text) {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
        a.download = name; document.body.appendChild(a); a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    }
    const readFile = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsText(f); });

    // ── views ───────────────────────────────────────────────────────────────
    async function viewKey(body) {
        const id = await loadIdentity();
        if (!id) {
            body.innerHTML = `
              <div class="pq-hero">
                <i class="bi bi-shield-lock-fill"></i>
                <h3>${esc(T('pqNoKeyTitle', 'Create your quantum-safe key'))}</h3>
                <p>${esc(T('pqNoKeyText', 'One key pair lets friends send you notes that even a future quantum computer cannot read. The secret half never leaves this device and is stored inside your encrypted vault.'))}</p>
                <button class="pq-btn pq-primary" id="pqCreate"><i class="bi bi-key-fill"></i> ${esc(T('pqCreate', 'Create key'))}</button>
              </div>`;
            body.querySelector('#pqCreate').onclick = async e => {
                e.target.disabled = true;
                try { await createIdentity(); toast(T('pqCreated', 'Key created')); await viewKey(body); }
                catch (err) { toast(err.message, 'warn'); e.target.disabled = false; }
            };
            return;
        }
        const pub = window.LNPQ.publicText(id);
        const fp = await window.LNPQ.fingerprint(id);
        body.innerHTML = `
          <div class="pq-card">
            <div class="pq-label">${esc(T('pqFingerprint', 'Fingerprint'))} <span class="pq-hint">${esc(T('pqFingerprintHint', 'read it to your friend over a call to make sure the key is genuine'))}</span></div>
            <code class="pq-fp">${esc(fp)}</code>
          </div>
          <div class="pq-card">
            <div class="pq-label">${esc(T('pqPublicKey', 'Your public key'))} <span class="pq-hint">${esc(T('pqPublicHint', 'safe to share'))}</span></div>
            <textarea class="pq-area pq-mono" readonly rows="4" id="pqPub">${esc(pub)}</textarea>
            <div class="pq-row">
              <button class="pq-btn pq-primary" id="pqCopyPub"><i class="bi bi-clipboard"></i> ${esc(T('pqCopy', 'Copy'))}</button>
              <button class="pq-btn" id="pqDlPub"><i class="bi bi-download"></i> ${esc(T('pqDownload', 'Download file'))}</button>
            </div>
          </div>
          <div class="pq-card pq-suite">
            <div class="pq-label">${esc(T('pqSuite', 'Algorithms'))}</div>
            <ul>
              <li><b>ML-KEM-1024</b> + <b>X25519</b> — ${esc(T('pqSuiteKem', 'hybrid key exchange (NIST FIPS 203); an attacker must break both'))}</li>
              <li><b>ML-DSA-87</b> — ${esc(T('pqSuiteSig', 'digital signatures (NIST FIPS 204)'))}</li>
              <li><b>AES-256-GCM</b> + <b>HKDF-SHA-512</b> — ${esc(T('pqSuiteSym', 'content encryption; already quantum-resistant'))}</li>
            </ul>
          </div>
          <div class="pq-row pq-row-between">
            <button class="pq-btn" id="pqTest"><i class="bi bi-activity"></i> ${esc(T('pqSelfTest', 'Run self-check'))}</button>
            <button class="pq-btn pq-danger" id="pqReset"><i class="bi bi-arrow-repeat"></i> ${esc(T('pqRegen', 'Replace key'))}</button>
          </div>
          <ul class="pq-tests" id="pqTests" hidden></ul>`;
        body.querySelector('#pqCopyPub').onclick = () => copy(pub, T('pqKeyCopied', 'Public key copied'));
        body.querySelector('#pqDlPub').onclick = () => download('my-localnotes-key.lnkey', pub + '\n');
        body.querySelector('#pqTest').onclick = async e => {
            e.currentTarget.disabled = true;
            const list = body.querySelector('#pqTests'); list.hidden = false; list.innerHTML = '<li>…</li>';
            try {
                const res = await window.LNPQ.selfTest();
                list.innerHTML = res.map(([n, ok]) => `<li class="${ok ? 'ok' : 'bad'}"><i class="bi ${ok ? 'bi-check-circle-fill' : 'bi-x-circle-fill'}"></i> ${esc(n)}</li>`).join('');
            } catch (err) { list.innerHTML = `<li class="bad">${esc(err.message)}</li>`; }
            e.currentTarget.disabled = false;
        };
        body.querySelector('#pqReset').onclick = () => {
            const go = async () => { identity = null; await createIdentity(); toast(T('pqCreated', 'Key created')); viewKey(body); };
            const msg = T('pqRegenConfirm', 'Replace your key? Messages encrypted for the old key will no longer be readable, and friends will need your new public key.');
            if (typeof showConfirmModal === 'function') showConfirmModal(msg, go); else if (confirm(msg)) go();
        };
    }

    async function viewSend(body) {
        const id = await loadIdentity();
        let notes = [];
        try { notes = (await window.notesDB.getAllNotes({ light: true })) || []; } catch { /* locked */ }
        notes.sort((a, b) => (b.lastModified || 0) - (a.lastModified || 0));
        const title = n => (n.title || '').trim() || T('taskUntitled', 'Untitled');
        body.innerHTML = `
          <label class="pq-field"><span>${esc(T('pqPickNote', 'Note to send'))}</span>
            <select class="pq-area" id="pqNote">${notes.map(n => `<option value="${esc(n.id)}">${esc(title(n))}</option>`).join('') || '<option value="">—</option>'}</select></label>
          <label class="pq-field"><span>${esc(T('pqRecipient', 'Recipient public key'))}
            <button type="button" class="pq-link" id="pqPickKey"><i class="bi bi-paperclip"></i> ${esc(T('pqFromFile', 'from file'))}</button></span>
            <textarea class="pq-area pq-mono" rows="3" id="pqRKey" placeholder="LNPK1.…" spellcheck="false"></textarea></label>
          <div class="pq-fp-line" id="pqRFp" aria-live="polite"></div>
          <label class="pq-check"><input type="checkbox" id="pqSign" ${id ? 'checked' : 'disabled'}> ${esc(T('pqSign', 'Sign with my ML-DSA key so the recipient can verify it is from me'))}
            ${id ? '' : `<em>${esc(T('pqSignNeedsKey', '(create your key first)'))}</em>`}</label>
          <button class="pq-btn pq-primary" id="pqEncrypt"><i class="bi bi-lock-fill"></i> ${esc(T('pqEncrypt', 'Encrypt'))}</button>
          <div id="pqOut" hidden>
            <textarea class="pq-area pq-mono" readonly rows="6" id="pqOutText"></textarea>
            <div class="pq-row">
              <button class="pq-btn" id="pqOutCopy"><i class="bi bi-clipboard"></i> ${esc(T('pqCopy', 'Copy'))}</button>
              <button class="pq-btn" id="pqOutDl"><i class="bi bi-download"></i> ${esc(T('pqDownload', 'Download file'))} (.lnpq)</button>
            </div>
          </div>`;
        const rKey = body.querySelector('#pqRKey'), rFp = body.querySelector('#pqRFp');
        const updateFp = async () => {
            rFp.textContent = ''; rFp.className = 'pq-fp-line';
            if (!rKey.value.trim()) return;
            try { rFp.innerHTML = `<i class="bi bi-fingerprint"></i> ${esc(T('pqFingerprint', 'Fingerprint'))}: <code>${esc(await window.LNPQ.fingerprint(rKey.value))}</code>`; }
            catch (e) { rFp.className = 'pq-fp-line bad'; rFp.textContent = e.message; }
        };
        rKey.addEventListener('input', updateFp);
        body.querySelector('#pqPickKey').onclick = () => {
            const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.lnkey,.txt';
            inp.onchange = async () => { if (inp.files[0]) { rKey.value = (await readFile(inp.files[0])).trim(); updateFp(); } };
            inp.click();
        };
        body.querySelector('#pqEncrypt').onclick = async e => {
            const btn = e.currentTarget;
            try {
                const nid = body.querySelector('#pqNote').value;
                if (!nid) throw new Error(T('pqNoNotes', 'There are no notes to send'));
                const note = await window.notesDB.getNote(nid);
                if (!note) throw new Error(T('pqNoteMissing', 'Note not found'));
                btn.disabled = true;
                const payload = JSON.stringify({ app: 'localnotes', v: 1, title: note.title || '', content: note.content || '', sentAt: Date.now() });
                const sign = body.querySelector('#pqSign').checked && identity;
                const msg = await window.LNPQ.seal(payload, rKey.value, sign ? identity : null);
                body.querySelector('#pqOutText').value = msg;
                body.querySelector('#pqOut').hidden = false;
                body.querySelector('#pqOutCopy').onclick = () => copy(msg, T('pqMsgCopied', 'Encrypted message copied'));
                body.querySelector('#pqOutDl').onclick = () => download((title(note).replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'note') + '.lnpq', msg);
            } catch (err) { toast(err.message, 'warn'); }
            btn.disabled = false;
        };
    }

    async function viewReceive(body) {
        const id = await loadIdentity();
        body.innerHTML = id ? `
          <label class="pq-field"><span>${esc(T('pqMessage', 'Encrypted message'))}
            <button type="button" class="pq-link" id="pqPickMsg"><i class="bi bi-paperclip"></i> ${esc(T('pqFromFile', 'from file'))}</button></span>
            <textarea class="pq-area pq-mono" rows="6" id="pqMsg" placeholder="-----BEGIN LOCALNOTES PQ MESSAGE-----" spellcheck="false"></textarea></label>
          <button class="pq-btn pq-primary" id="pqDecrypt"><i class="bi bi-unlock-fill"></i> ${esc(T('pqDecrypt', 'Decrypt'))}</button>
          <div id="pqResult"></div>` : `<div class="pq-hero"><i class="bi bi-key"></i><p>${esc(T('pqNeedKeyReceive', 'Create your key on the “My key” tab first — messages are encrypted for it.'))}</p></div>`;
        if (!id) return;
        const msg = body.querySelector('#pqMsg'), out = body.querySelector('#pqResult');
        body.querySelector('#pqPickMsg').onclick = () => {
            const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.lnpq,.txt';
            inp.onchange = async () => { if (inp.files[0]) msg.value = await readFile(inp.files[0]); };
            inp.click();
        };
        body.querySelector('#pqDecrypt').onclick = async e => {
            const btn = e.currentTarget; btn.disabled = true; out.innerHTML = '';
            try {
                const r = await window.LNPQ.open(msg.value, id);
                let note;
                try { note = JSON.parse(r.text); } catch { note = null; }
                if (!note || note.app !== 'localnotes') note = { title: T('pqReceivedNote', 'Received note'), content: '<p>' + esc(r.text).replace(/\n/g, '<br>') + '</p>' };
                const badge = !r.signed ? `<div class="pq-badge pq-badge-neutral"><i class="bi bi-person-dash"></i> ${esc(T('pqUnsigned', 'Not signed — sender unknown'))}</div>`
                    : r.verified ? `<div class="pq-badge pq-badge-ok"><i class="bi bi-patch-check-fill"></i> ${esc(T('pqVerified', 'Signature valid'))} · <code>${esc(r.senderFingerprint)}</code></div>`
                        : `<div class="pq-badge pq-badge-bad"><i class="bi bi-exclamation-triangle-fill"></i> ${esc(T('pqBadSig', 'Signature is NOT valid — do not trust the sender'))}</div>`;
                const safe = window.DOMPurify ? DOMPurify.sanitize(note.content || '') : esc(note.content || '');
                out.innerHTML = `${badge}<section class="pq-preview" aria-label="${esc(T('pqPreviewLabel', 'Preview'))}">
                    <div class="pq-preview-head"><i class="bi bi-journal-text"></i><span>${esc(T('pqPreviewLabel', 'Preview'))}</span></div>
                    ${dupTitle(note.title, safe) ? '' : `<h4 class="pq-preview-title">${esc(note.title || '')}</h4>`}
                    <div class="pq-preview-body">${safe}</div></section>
                  <button class="pq-btn pq-primary pq-block" id="pqSave"><i class="bi bi-plus-lg"></i> ${esc(T('pqSaveNote', 'Save as a new note'))}</button>`;
                out.querySelector('#pqSave').onclick = async ev => {
                    ev.currentTarget.disabled = true;
                    const ts = Date.now();
                    const n = {
                        id: typeof secureNoteId === 'function' ? secureNoteId() : 'note_' + ts, content: safe, title: note.title || T('pqReceivedNote', 'Received note'),
                        creationTime: ts, lastModified: ts, tags: [], dueDate: null, color: '', pinned: false, taskStatus: 'todo', taskPriority: ''
                    };
                    if (r.signed) n.pqSig = { state: r.verified ? 'ok' : 'bad', fp: r.verified ? r.senderFingerprint : '', at: ts };
                    if (window.workspacesManager && window.workspacesManager.currentWorkspace) n.workspaceId = window.workspacesManager.currentWorkspace.id;
                    try {
                        await window.notesDB.saveNote(n);
                        if (n.pqSig) sigIndex(n.id, true);
                        close();
                        if (typeof loadNotes === 'function') await loadNotes();
                        toast(T('pqSaved', 'Note saved'));
                    } catch (e2) { ev.currentTarget.disabled = false; toast(e2.message, 'warn'); }
                };
            } catch (err) { out.innerHTML = `<div class="pq-badge pq-badge-bad"><i class="bi bi-x-octagon-fill"></i> ${esc(err.message)}</div>`; }
            btn.disabled = false;
        };
    }

    // Notes already start with their own heading — don't print the title twice in the preview.
    function dupTitle(title, html) {
        const d = document.createElement('div'); d.innerHTML = html;
        const f = d.firstElementChild; if (!f || !/^H[1-3]$/.test(f.tagName)) return false;
        const n = x => String(x || '').replace(/\s+/g, ' ').trim().toLowerCase();
        return n(f.textContent) === n(title);
    }

    // ── signature banner on saved notes ──────────────────────────────────────
    // The verdict is stored on the note (note.pqSig) and shown as a dismissible strip on its card.
    // Only the ids live in localStorage, so we never decrypt every note just to look for banners.
    const SIG_KEY = 'pqSigIds';
    function sigIds() { try { return JSON.parse(localStorage.getItem(SIG_KEY) || '[]'); } catch { return []; } }
    function sigIndex(id, add) {
        try { const set = new Set(sigIds()); add ? set.add(id) : set.delete(id); localStorage.setItem(SIG_KEY, JSON.stringify([...set])); } catch { /* storage unavailable */ }
    }
    async function decorateCard(card) {
        if (card.querySelector(':scope > .pq-sig') || card.dataset.pqSigChecked === card.dataset.noteId) return;
        card.dataset.pqSigChecked = card.dataset.noteId;
        let note; try { note = await window.notesDB.getNote(card.dataset.noteId); } catch { return; }
        const sig = note && note.pqSig; if (!sig) return;
        const ok = sig.state === 'ok';
        const el = document.createElement('div');
        el.className = 'pq-sig ' + (ok ? 'pq-sig-ok' : 'pq-sig-bad'); el.setAttribute('role', 'status');
        el.innerHTML = `<i class="bi ${ok ? 'bi-patch-check-fill' : 'bi-exclamation-triangle-fill'}"></i>
          <span class="pq-sig-text">${esc(ok ? T('pqVerified', 'Signature valid') : T('pqBadSig', 'Signature is NOT valid — do not trust the sender'))}${ok && sig.fp ? ` · <code>${esc(sig.fp)}</code>` : ''}</span>
          <button type="button" class="pq-sig-x" title="${esc(T('pqDismiss', 'Hide'))}" aria-label="${esc(T('pqDismiss', 'Hide'))}"><i class="bi bi-x-lg"></i></button>`;
        el.querySelector('.pq-sig-x').onclick = async e => {
            e.stopPropagation(); el.remove();
            try { await window.notesDB.saveNotePatch({ id: note.id, pqSig: null }); } catch { /* keep UI state */ }
            sigIndex(note.id, false);
        };
        card.insertBefore(el, card.firstChild);
    }
    function decorateAll() {
        const ids = new Set(sigIds()); if (!ids.size) return;
        document.querySelectorAll('#notesContainer .note[data-note-id]').forEach(c => { if (ids.has(c.dataset.noteId)) decorateCard(c); });
    }
    function watchNotes() {
        const host = document.getElementById('notesContainer'); if (!host) return false;
        let tm = 0; new MutationObserver(() => { clearTimeout(tm); tm = setTimeout(decorateAll, 60); }).observe(host, { childList: true });
        decorateAll(); return true;
    }

    // ── shell ────────────────────────────────────────────────────────────────
    const TABS = [
        ['key', 'bi-key-fill', 'pqTabKey', 'My key', viewKey],
        ['send', 'bi-send-fill', 'pqTabSend', 'Send', viewSend],
        ['recv', 'bi-inbox-fill', 'pqTabReceive', 'Receive', viewReceive]
    ];
    function close() { if (root) { root.remove(); root = null; document.removeEventListener('keydown', onKey); } }
    function onKey(e) { if (e.key === 'Escape') close(); }

    let openSeq = 0;
    async function open(tab) {
        const seq = ++openSeq;
        loadCss();
        close();
        // The dialog is built synchronously, BEFORE the (lazy) crypto libraries load: the tap gets instant feedback,
        // and a failure is shown inside the dialog instead of a toast that the bottom bar may cover.
        root = document.createElement('div');
        root.className = 'pq-overlay';
        root.innerHTML = `
          <div class="pq-dialog" role="dialog" aria-modal="true" aria-labelledby="pqTitle">
            <header class="pq-head">
              <div class="pq-title"><i class="bi bi-shield-lock-fill"></i><div><h2 id="pqTitle">${esc(T('pqTitle', 'Quantum-safe sharing'))}</h2>
                <p>${esc(T('pqSubtitle', 'ML-KEM-1024 + X25519 · ML-DSA-87 · AES-256'))}</p></div></div>
              <button type="button" class="pq-x" aria-label="${esc(T('close', 'Close'))}"><i class="bi bi-x-lg"></i></button>
            </header>
            <nav class="pq-tabs" role="tablist">${TABS.map(([id, ic, k, fb]) => `<button type="button" role="tab" data-tab="${id}"><i class="bi ${ic}"></i> ${esc(T(k, fb))}</button>`).join('')}</nav>
            <div class="pq-body" id="pqBody"><div class="pq-loading"><i class="bi bi-hourglass-split"></i></div></div>
          </div>`;
        document.body.appendChild(root);
        const me = root, openedAt = performance.now();
        // Backdrop closes only on a deliberate press-and-release on it. Mobile browsers may fire the tap's compatibility
        // mouse events right after the click that opened us — those must never close the dialog.
        let downOnBackdrop = false;
        me.addEventListener('pointerdown', e => { downOnBackdrop = e.target === me; });
        me.addEventListener('click', e => { if (e.target === me && downOnBackdrop && performance.now() - openedAt > 500) close(); downOnBackdrop = false; });
        me.querySelector('.pq-x').onclick = close;
        document.addEventListener('keydown', onKey);
        try { await ensureLib(); } catch (e) {
            if (seq !== openSeq || root !== me) return;
            me.querySelector('#pqBody').innerHTML = `<div class="pq-err"><i class="bi bi-wifi-off"></i><p>${esc(e.message)}</p><button type="button" class="pq-btn pq-primary" id="pqRetry">${esc(T('pqRetry', 'Try again'))}</button></div>`;
            me.querySelector('#pqRetry').onclick = () => open(tab);
            return;
        }
        if (seq !== openSeq || root !== me) return;
        const body = root.querySelector('#pqBody');
        const show = async id => {
            root.querySelectorAll('.pq-tabs button').forEach(b => { const on = b.dataset.tab === id; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
            await TABS.find(x => x[0] === id)[4](body);
        };
        root.querySelectorAll('.pq-tabs button').forEach(b => b.onclick = () => show(b.dataset.tab));
        await show(tab || 'key');
        const first = root.querySelector('.pq-tabs button.active'); if (first) first.focus();
    }

    function injectButton() {
        if (document.getElementById('pqShareBtn')) return;
        const group = document.getElementById('appLockBtnGroup');
        if (!group || !group.parentNode) return;
        const b = document.createElement('button');
        b.id = 'pqShareBtn'; b.type = 'button';
        b.title = T('pqTitle', 'Quantum-safe sharing');
        b.innerHTML = `<i class="bi bi-shield-lock-fill"></i><span class="pq-btn-label"> ${esc(T('pqButton', 'Quantum-safe'))}</span>`;
        b.addEventListener('click', e => { e.stopPropagation(); open('key'); });
        group.parentNode.insertBefore(b, group);
    }

    window.pqUI = { open, close };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectButton); else injectButton();
    // Панель кнопок может перерисовываться — подстрахуемся.
    setTimeout(injectButton, 1500); setTimeout(injectButton, 4000);
    let watched = false; const tryWatch = () => { if (!watched) watched = watchNotes(); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tryWatch); else tryWatch();
    setTimeout(tryWatch, 800); setTimeout(tryWatch, 2500);
})();
