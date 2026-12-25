/*
 * Local Notes — окно квантово-безопасного мессенджера (прямое соединение, без сервера).
 * Copyright (c) 2026 PsyGioX. Licensed under the MIT License.
 * Протокол: js/msg-core.js. История чата живёт только в памяти; в заметки попадает то, что сохранил пользователь.
 */
(function () {
    'use strict';
    const V = '1.25.1';
    const T = (k, fb) => (window.t && window.t.has && window.t.has(k)) ? window.t(k) : fb;
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const load = src => new Promise((res, rej) => {
        const s = document.createElement('script'); s.src = src + '?v=' + V; s.onload = res;
        s.onerror = () => { s.remove(); rej(new Error('Failed to load ' + src)); }; document.head.appendChild(s);
    });
    async function ensureLibs() {
        if (!window.LNPQC_PRIMS) await load('/js/vendor/pqc-prims.js');
        if (!window.LNPQ) await load('/js/pq-crypto.js');
        if (!window.LNMsg) await load('/js/msg-core.js');
        if (typeof window.qrcode !== 'function') await load('/js/vendor/qrcode.js');
    }

    let win = null, body = null, statusEl = null;
    let pc = null, channel = null, session = null, peer = null, messages = [], state = 'idle', unread = 0, stream = null, timer = 0, draft = '';
    const ls = { get: k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } } };

    function toast(msg, warn) {
        const el = document.createElement('div');
        el.className = 'lnm-toast' + (warn ? ' lnm-toast-warn' : ''); el.textContent = msg; el.setAttribute('role', 'status');
        document.body.appendChild(el); setTimeout(() => el.remove(), 3200);
    }
    async function identity() {
        const db = window.notesDB;
        if (!db || !db.vaultReady) throw new Error(T('pqVaultLocked', 'Unlock the app first — the key is stored inside the encrypted vault.'));
        const rec = await db.getEncryptedSetting('pqIdentity');
        if (rec) return window.LNPQ.deserializeIdentity(rec);
        const id = window.LNPQ.generateIdentity();
        await db.saveEncryptedSetting('pqIdentity', window.LNPQ.serializeIdentity(id));
        return id;
    }
    const errText = e => ({
        code: T('msgBadCode', 'This is not a messenger code, or it is damaged.'),
        kind: T('msgWrongKind', 'Wrong code: an invitation and a reply are different codes.'),
        identity: T('msgImpostor', 'The other side’s key does not match the code. The connection was closed.'),
        signature: T('msgImpostor', 'The other side’s key does not match the code. The connection was closed.')
    })[e && e.message] || (e && e.message) || String(e);

    // ── соединение ───────────────────────────────────────────────────────────
    function newPeerConnection() {
        const online = ls.get('lnMsgInternet') === '1';
        const p = new RTCPeerConnection({ iceServers: online ? [{ urls: 'stun:stun.l.google.com:19302' }] : [] });
        p.onconnectionstatechange = () => { if (p === pc && (p.connectionState === 'failed' || p.connectionState === 'disconnected' || p.connectionState === 'closed')) lost(p.connectionState === 'failed'); };
        return p;
    }
    const gathered = p => new Promise(res => {
        if (p.iceGatheringState === 'complete') return res();
        const done = () => { clearTimeout(t); res(); }, t = setTimeout(done, 3500);
        p.addEventListener('icegatheringstatechange', () => { if (p.iceGatheringState === 'complete') done(); });
    });
    function wire(ch, initiator, me, offer, answer, peerCode) {
        channel = ch;
        const s = session = window.LNMsg.createSession({ initiator, identity: me, offer, answer, peerKeyHash: peerCode.k, send: x => ch.send(x) });
        ch.onopen = () => { s.start().catch(fatal); };
        ch.onclose = () => { if (ch === channel) lost(false); };
        ch.onmessage = ev => {
            s.receive(ev.data).then(r => {
                if (s !== session) return;
                if (r.type === 'ready') { clearTimeout(timer); peer = Object.assign({ name: peerCode.n || T('msgPeer', 'Contact') }, r.peer); state = 'chat'; stopCamera(); messages = []; viewChat(); show(); }
                else addMessage(r.text, false, r.time);
            }).catch(e => { if (s === session) fatal(e); });
        };
    }
    function fatal(e) { disconnect(); viewHome(); toast(errText(e), true); }
    function lost(failed) {
        if (state === 'chat') { state = 'ended'; setStatus(); const i = body && body.querySelector('#lnmInput'); if (i) { i.disabled = true; body.querySelector('#lnmSend').disabled = true; } }
        else if (failed) fatal(new Error(T('msgNoRoute', 'Could not connect. Put both devices on the same network, or turn on “Connect over the internet”.')));
    }
    function disconnect() {
        clearTimeout(timer); stopCamera();
        const c = channel, p = pc, s = session; channel = pc = session = null; peer = null; state = 'idle'; messages = []; draft = ''; unread = 0;
        try { c && c.close(); } catch { /* closed */ } try { p && p.close(); } catch { /* closed */ } s && s.destroy();
        badge(); setStatus();
    }

    async function createInvite() {
        const me = await identity(), name = ls.get('lnMsgName');
        disconnect(); const p = pc = newPeerConnection();
        const ch = p.createDataChannel('lnm', { ordered: true });
        await p.setLocalDescription(await p.createOffer()); await gathered(p);
        if (p !== pc) return;
        const offer = await window.LNMsg.makeCode('o', p.localDescription.sdp, window.LNPQ.publicText(me), name);
        state = 'inviting'; viewInvite(offer, async text => {
            const a = window.LNMsg.parseCode(text, 'a');
            if (p !== pc || p.signalingState !== 'have-local-offer') return;
            wire(ch, true, me, offer, a.raw, a);
            await p.setRemoteDescription({ type: 'answer', sdp: window.LNMsg.toSdp(a) });
            stopCamera(); waitFor();
        });
    }
    async function acceptInvite(text) {
        const o = window.LNMsg.parseCode(text, 'o');
        const me = await identity(), name = ls.get('lnMsgName');
        disconnect(); const p = pc = newPeerConnection();
        let answer = '';
        p.ondatachannel = ev => wire(ev.channel, false, me, o.raw, answer, o);
        await p.setRemoteDescription({ type: 'offer', sdp: window.LNMsg.toSdp(o) });
        await p.setLocalDescription(await p.createAnswer()); await gathered(p);
        if (p !== pc) return;
        answer = await window.LNMsg.makeCode('a', p.localDescription.sdp, window.LNPQ.publicText(me), name);
        state = 'answering'; viewAnswer(answer);
    }
    function waitFor() {
        setStatus(T('msgConnecting', 'Connecting…'));
        clearTimeout(timer); timer = setTimeout(() => { if (state !== 'chat') lost(true); }, 30000);
    }

    // ── QR ───────────────────────────────────────────────────────────────────
    function drawQR(canvas, text) {
        const q = window.qrcode(0, 'M'); q.addData(text); q.make();
        const n = q.getModuleCount(), cell = Math.max(4, Math.floor(720 / (n + 8))), size = (n + 8) * cell;
        canvas.width = canvas.height = size;
        const g = canvas.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, size, size); g.translate(cell * 4, cell * 4); q.renderTo2dContext(g, cell);
    }
    async function decode(source, w, h) {
        if ('BarcodeDetector' in window) {
            try { const r = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(source); if (r.length) return r[0].rawValue; } catch { /* fall back */ }
        }
        if (!window.jsQR) await load('/js/vendor/jsqr.js');
        const k = Math.min(1, 1000 / Math.max(w, h)), c = document.createElement('canvas');
        c.width = Math.round(w * k); c.height = Math.round(h * k);
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(source, 0, 0, c.width, c.height);
        const r = window.jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
        return r ? r.data : '';
    }
    function stopCamera() {
        if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
        const v = body && body.querySelector('#lnmVideo'); if (v) v.hidden = true;
    }
    async function startCamera(onText) {
        const v = body.querySelector('#lnmVideo');
        try {
            const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
            if (!v.isConnected) { s.getTracks().forEach(t => t.stop()); return; }
            stopCamera(); stream = s; v.srcObject = s; v.hidden = false; await v.play();
            const tick = async () => {
                if (stream !== s || !v.isConnected) { s.getTracks().forEach(t => t.stop()); return; }
                const text = v.videoWidth ? await decode(v, v.videoWidth, v.videoHeight).catch(() => '') : '';
                if (text && text.startsWith('LNM1.') && stream === s) { stopCamera(); onText(text); return; }
                setTimeout(tick, 200);
            };
            tick();
        } catch { toast(T('msgNoCamera', 'No access to the camera. Choose a picture of the code or paste its text.'), true); }
    }
    const scanBlock = () => `
        <video id="lnmVideo" class="lnm-video" playsinline muted hidden></video>
        <div class="lnm-row">
            <button type="button" class="lnm-btn" id="lnmCam"><i class="bi bi-qr-code-scan"></i> ${esc(T('msgScan', 'Scan with camera'))}</button>
            <label class="lnm-btn"><i class="bi bi-image"></i> ${esc(T('msgFromImage', 'QR from a picture'))}<input type="file" accept="image/*" id="lnmFile" hidden></label>
        </div>
        <textarea id="lnmCode" class="lnm-area" rows="3" spellcheck="false" placeholder="${esc(T('msgPaste', 'or paste the code text here'))}"></textarea>
        <button type="button" class="lnm-btn lnm-primary" id="lnmGo"><i class="bi bi-check-lg"></i> ${esc(T('msgContinue', 'Continue'))}</button>`;
    function bindScan(onText) {
        let busy = false;
        const run = async text => {
            if (busy || !text.trim()) return; busy = true;
            try { await onText(text.trim()); } catch (e) { toast(errText(e), true); }
            busy = false;
        };
        body.querySelector('#lnmCam').onclick = () => startCamera(run);
        body.querySelector('#lnmGo').onclick = () => run(body.querySelector('#lnmCode').value);
        body.querySelector('#lnmFile').onchange = async e => {
            const f = e.target.files[0]; e.target.value = ''; if (!f) return;
            try {
                const img = await createImageBitmap(f), text = await decode(img, img.width, img.height);
                if (text) run(text); else toast(T('msgNoQr', 'No QR code found in the picture.'), true);
            } catch (err) { toast(errText(err), true); }
        };
    }
    const codeBlock = () => `
        <canvas id="lnmQr" class="lnm-qr" role="img" aria-label="QR"></canvas>
        <button type="button" class="lnm-btn" id="lnmCopy"><i class="bi bi-clipboard"></i> ${esc(T('msgCopyCode', 'Copy code as text'))}</button>`;
    function bindCode(code) {
        const c = body.querySelector('#lnmQr'); drawQR(c, code); c.dataset.code = code;
        body.querySelector('#lnmCopy').onclick = async () => {
            try { await navigator.clipboard.writeText(code); toast(T('pqCopied', 'Copied')); } catch { toast(T('pqCopyFail', 'Could not copy — select the text manually'), true); }
        };
    }

    // ── экраны ───────────────────────────────────────────────────────────────
    const back = () => `<button type="button" class="lnm-btn lnm-quiet" id="lnmBack"><i class="bi bi-arrow-left"></i> ${esc(T('msgBack', 'Back'))}</button>`;
    const bindBack = () => { body.querySelector('#lnmBack').onclick = () => { disconnect(); viewHome(); }; };
    function viewHome() {
        stopCamera(); setStatus();
        body.innerHTML = `<div class="lnm-pad">
            <p class="lnm-lead">${esc(T('msgIntro', 'A direct chat between two devices, with no server. Meet or call, exchange two QR codes and write.'))}</p>
            <label class="lnm-field">${esc(T('msgYourName', 'Your name in the chat'))}<input id="lnmName" maxlength="40" autocomplete="off" value="${esc(ls.get('lnMsgName'))}"></label>
            <button type="button" class="lnm-btn lnm-primary" id="lnmInvite"><i class="bi bi-qr-code"></i> ${esc(T('msgInvite', 'Create an invitation'))}</button>
            <button type="button" class="lnm-btn" id="lnmJoin"><i class="bi bi-qr-code-scan"></i> ${esc(T('msgJoin', 'Accept an invitation'))}</button>
            <label class="lnm-check"><input type="checkbox" id="lnmNet"${ls.get('lnMsgInternet') === '1' ? ' checked' : ''}><span><b>${esc(T('msgInternet', 'Connect over the internet'))}</b>${esc(T('msgInternetHint', 'Off: only devices on the same network. On: a Google STUN server learns your IP address; messages never pass through it. Some networks still block a direct link.'))}</span></label>
            <p class="lnm-note"><i class="bi bi-shield-lock"></i> ${esc(T('msgSafety', 'Encrypted with ML-KEM-1024 + X25519 and signed with ML-DSA-87. History is not kept: save what matters to a note. No app can protect a device that is already infected, and your contact sees your IP address.'))}</p>
        </div>`;
        body.querySelector('#lnmName').oninput = e => ls.set('lnMsgName', e.target.value.trim());
        body.querySelector('#lnmNet').onchange = e => ls.set('lnMsgInternet', e.target.checked ? '1' : '');
        body.querySelector('#lnmInvite').onclick = async e => { const b = e.currentTarget; b.disabled = true; try { await createInvite(); } catch (err) { b.disabled = false; toast(errText(err), true); } };
        body.querySelector('#lnmJoin').onclick = viewJoin;
    }
    function viewJoin() {
        body.innerHTML = `<div class="lnm-pad">${back()}<h3>${esc(T('msgStepScanInvite', 'Scan your contact’s invitation'))}</h3>${scanBlock()}</div>`;
        bindBack(); bindScan(acceptInvite);
    }
    function viewInvite(code, onAnswer) {
        body.innerHTML = `<div class="lnm-pad">${back()}
            <h3>${esc(T('msgStepShow', '1. Show this code to your contact'))}</h3>${codeBlock()}
            <h3>${esc(T('msgStepReply', '2. Scan the reply code'))}</h3>${scanBlock()}</div>`;
        bindBack(); bindCode(code); bindScan(onAnswer);
    }
    function viewAnswer(code) {
        stopCamera();
        body.innerHTML = `<div class="lnm-pad">${back()}
            <h3>${esc(T('msgStepAnswer', 'Show this reply code to your contact'))}</h3>${codeBlock()}
            <p class="lnm-note">${esc(T('msgWaiting', 'The chat opens by itself after your contact scans it.'))}</p></div>`;
        bindBack(); bindCode(code); setStatus(T('msgConnecting', 'Connecting…'));
    }
    function viewChat() {
        body.innerHTML = `
          <div class="lnm-peer">
            <details><summary><i class="bi bi-shield-check"></i> ${esc(T('msgVerify', 'Safety number'))}</summary>
              <code>${esc(peer.safety)}</code><p>${esc(T('msgVerifyHint', 'Both of you must see the same digits. If the codes were sent through another app, compare them by voice.'))}</p></details>
            <button type="button" class="lnm-btn lnm-quiet" id="lnmSaveAll"><i class="bi bi-journal-plus"></i> ${esc(T('msgSaveChat', 'Save chat to a note'))}</button>
            <button type="button" class="lnm-btn lnm-quiet lnm-danger" id="lnmEnd"><i class="bi bi-x-octagon"></i> ${esc(T('msgEnd', 'End chat'))}</button>
          </div>
          <ol class="lnm-log" id="lnmLog" aria-live="polite"></ol>
          <form class="lnm-compose" id="lnmForm">
            <textarea id="lnmInput" rows="1" maxlength="${window.LNMsg.MAX_TEXT}" placeholder="${esc(T('msgType', 'Message'))}" aria-label="${esc(T('msgType', 'Message'))}"></textarea>
            <button type="submit" class="lnm-btn lnm-primary" id="lnmSend" aria-label="${esc(T('msgSend', 'Send'))}"><i class="bi bi-send-fill"></i></button>
          </form>`;
        const input = body.querySelector('#lnmInput'), form = body.querySelector('#lnmForm');
        input.value = draft; input.oninput = () => { draft = input.value; };
        input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); form.requestSubmit(); } };
        form.onsubmit = async e => {
            e.preventDefault(); const text = input.value.trim(); if (!text || state !== 'chat') return;
            input.value = draft = '';
            try { await session.sendMessage(text); addMessage(text, true, Date.now()); } catch (err) { input.value = draft = text; toast(errText(err), true); }
        };
        body.querySelector('#lnmEnd').onclick = () => { if (!messages.length || window.confirm(T('msgEndConfirm', 'End the chat? Messages that were not saved will be erased.'))) { disconnect(); viewHome(); } };
        body.querySelector('#lnmSaveAll').onclick = () => saveNote(messages);
        messages.forEach(renderMessage); setStatus();
    }
    function addMessage(text, mine, time) {
        const m = { text, mine, time }; messages.push(m); renderMessage(m);
        if (!mine && (!win || win.hidden)) { unread++; badge(); }
    }
    function renderMessage(m) {
        const log = body && body.querySelector('#lnmLog'); if (!log) return;
        const li = document.createElement('li'); li.className = 'lnm-msg' + (m.mine ? ' lnm-mine' : '');
        const p = document.createElement('p'); p.textContent = m.text;
        const meta = document.createElement('div');
        const time = document.createElement('time'); time.textContent = new Date(m.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const b = document.createElement('button'); b.type = 'button'; b.title = T('msgSaveOne', 'Save to a note'); b.setAttribute('aria-label', b.title);
        b.innerHTML = '<i class="bi bi-journal-plus"></i>'; b.onclick = () => saveNote([m]);
        meta.append(time, b); li.append(p, meta); log.appendChild(li); log.scrollTop = log.scrollHeight;
    }
    async function saveNote(list) {
        if (!list.length || !peer) return;
        const me = ls.get('lnMsgName') || T('msgMe', 'Me'), ts = Date.now();
        const html = list.map(m => `<p><strong>${esc(m.mine ? me : peer.name)}</strong> <em>${esc(new Date(m.time).toLocaleString())}</em><br>${esc(m.text).replace(/\n/g, '<br>')}</p>`).join('');
        const n = {
            id: typeof secureNoteId === 'function' ? secureNoteId() : 'note_' + ts, content: html, title: T('msgNoteTitle', 'Chat') + ': ' + peer.name,
            creationTime: ts, lastModified: ts, tags: [], dueDate: null, color: '', pinned: false, taskStatus: 'todo', taskPriority: ''
        };
        if (window.workspacesManager && window.workspacesManager.currentWorkspace) n.workspaceId = window.workspacesManager.currentWorkspace.id;
        try { await window.notesDB.saveNote(n); if (typeof loadNotes === 'function') await loadNotes(); toast(T('pqSaved', 'Note saved')); }
        catch (e) { toast(errText(e), true); }
    }

    // ── окно ─────────────────────────────────────────────────────────────────
    function setStatus(text) {
        if (!statusEl) return;
        statusEl.textContent = text || (state === 'chat' && peer ? peer.name + ' · ' + T('msgOnline', 'connected') : state === 'ended' ? T('msgEnded', 'Connection closed') : T('msgOffline', 'not connected'));
        statusEl.dataset.state = state;
    }
    function badge() { const b = document.getElementById('lnMsgBtn'); if (b) b.dataset.unread = unread ? String(unread) : ''; }
    // ── перетаскивание за шапку (на телефоне и во весь экран окно закреплено) ──
    let pos = null;
    const movable = () => win && !win.classList.contains('lnm-full') && window.innerWidth >= 600;
    function place(save) {
        if (!win || win.hidden) return;
        if (!movable() || !pos) { win.style.left = win.style.top = win.style.right = win.style.bottom = ''; return; }
        const x = Math.max(0, Math.min(pos.x, window.innerWidth - win.offsetWidth)), y = Math.max(0, Math.min(pos.y, window.innerHeight - win.offsetHeight));
        win.style.left = x + 'px'; win.style.top = y + 'px'; win.style.right = win.style.bottom = 'auto';
        if (save) { pos = { x, y }; ls.set('lnMsgPos', JSON.stringify(pos)); }
    }
    function makeDraggable(head) {
        try { const p = JSON.parse(ls.get('lnMsgPos')); if (p && isFinite(p.x) && isFinite(p.y)) pos = p; } catch { /* no saved position */ }
        let grab = null;
        head.addEventListener('pointerdown', e => {
            if (e.button !== 0 || e.target.closest('button') || !movable()) return;
            const r = win.getBoundingClientRect(); grab = { dx: e.clientX - r.left, dy: e.clientY - r.top };
            head.setPointerCapture(e.pointerId); e.preventDefault();
        });
        head.addEventListener('pointermove', e => { if (!grab) return; pos = { x: e.clientX - grab.dx, y: e.clientY - grab.dy }; place(); });
        const drop = () => { if (!grab) return; grab = null; if (pos) place(true); };
        head.addEventListener('pointerup', drop); head.addEventListener('pointercancel', drop);
        head.addEventListener('dblclick', e => { if (e.target.closest('button')) return; pos = null; ls.set('lnMsgPos', ''); place(); });   // вернуть в угол
        window.addEventListener('resize', () => place());
    }
    function build() {
        win = document.createElement('section'); win.className = 'lnm-win'; win.id = 'lnmWin'; win.hidden = true;
        win.setAttribute('role', 'dialog'); win.setAttribute('aria-label', T('msgTitle', 'Messenger'));
        win.innerHTML = `<header class="lnm-head"><i class="bi bi-chat-dots-fill"></i><div><h2>${esc(T('msgTitle', 'Messenger'))}</h2><span id="lnmStatus"></span></div>
            <button type="button" id="lnmMax" aria-pressed="false" aria-label="${esc(T('msgFull', 'Full page'))}" title="${esc(T('msgFull', 'Full page'))}"><i class="bi bi-arrows-fullscreen"></i></button>
            <button type="button" id="lnmClose" aria-label="${esc(T('msgHide', 'Hide'))}" title="${esc(T('msgHide', 'Hide'))}"><i class="bi bi-x-lg"></i></button></header>
            <div class="lnm-body"></div>`;
        document.body.appendChild(win);
        body = win.querySelector('.lnm-body'); statusEl = win.querySelector('#lnmStatus');
        const max = win.querySelector('#lnmMax');
        const setMax = on => { win.classList.toggle('lnm-full', on); max.setAttribute('aria-pressed', String(on)); max.firstElementChild.className = on ? 'bi bi-fullscreen-exit' : 'bi bi-arrows-fullscreen'; };
        max.onclick = () => { const on = !win.classList.contains('lnm-full'); setMax(on); ls.set('lnMsgFull', on ? '1' : ''); place(); };
        setMax(ls.get('lnMsgFull') === '1');
        makeDraggable(win.querySelector('.lnm-head'));
        win.querySelector('#lnmClose').onclick = hide;
        win.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); hide(); } });
        viewHome();
    }
    function show() { win.hidden = false; unread = 0; badge(); place(); }
    function hide() { stopCamera(); win.hidden = true; }
    async function open() {
        try { await ensureLibs(); } catch (e) { toast(errText(e), true); return; }
        if (!win) build();
        show(); win.querySelector('#lnmClose').focus();
    }

    function injectButton() {
        if (document.getElementById('lnMsgBtn')) return;
        const group = document.getElementById('appLockBtnGroup');
        if (!group || !group.parentNode) return;
        const b = document.createElement('button');
        b.id = 'lnMsgBtn'; b.type = 'button'; b.title = T('msgTitle', 'Messenger');
        b.innerHTML = `<i class="bi bi-chat-dots-fill"></i><span class="pq-btn-label"> ${esc(T('msgNoteTitle', 'Chat'))}</span>`;
        b.addEventListener('click', e => { e.stopPropagation(); if (win && !win.hidden) hide(); else open(); });
        group.parentNode.insertBefore(b, group);
    }
    window.addEventListener('beforeunload', e => { if (state === 'chat' && messages.length) { e.preventDefault(); e.returnValue = ''; } });
    window.lnMessenger = { open, hide };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectButton); else injectButton();
    setTimeout(injectButton, 1500); setTimeout(injectButton, 4000);
})();
