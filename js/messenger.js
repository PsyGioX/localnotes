/*
 * Local Notes — окно квантово-безопасного мессенджера (прямое соединение, без сервера).
 * Copyright (c) 2026 PsyGioX. Licensed under the MIT License.
 * Протокол: js/msg-core.js. История чата хранится зашифрованной до «Завершить чат».
 */
(function () {
    'use strict';
    const V = '1.29.1';
    const T = (k, fb) => (window.t && window.t.has && window.t.has(k)) ? window.t(k) : fb;
    const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const load = src => new Promise((res, rej) => {
        const s = document.createElement('script'); s.src = src + '?v=' + V; s.async = false; s.onload = res;
        s.onerror = () => { s.remove(); rej(new Error('Failed to load ' + src)); }; document.head.appendChild(s);
    });
    let libs = null;
    // качаются параллельно, выполняются по порядку (async = false)
    function ensureLibs() {
        return libs || (libs = Promise.all([
            window.LNPQC_PRIMS || load('/js/vendor/pqc-prims.js'),
            window.LNPQ || load('/js/pq-crypto.js'),
            window.LNMsg || load('/js/msg-core.js'),
            typeof window.qrcode === 'function' || load('/js/vendor/qrcode.js'),
            window.LNMsgMedia || load('/js/msg-media.js'),
            window.LNStun || load('/js/stun.js')
        ]).catch(e => { libs = null; throw e; }));
    }

    let win = null, body = null, statusEl = null, media = null, resumed = false, isInitiator = false;
    let pc = null, channel = null, session = null, peer = null, messages = [], state = 'idle', unread = 0, stream = null, timer = 0, draft = '';
    const ls = { get: k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } } };

    function toast(msg, warn) {
        const el = document.createElement('div');
        el.className = 'lnm-toast' + (warn ? ' lnm-toast-warn' : ''); el.textContent = msg; el.setAttribute('role', 'status');
        // общая колонка сверху: сообщения не налезают друг на друга и не закрывают кнопки внизу
        let box = document.querySelector('.lnm-toasts');
        if (!box) { box = document.createElement('div'); box.className = 'lnm-toasts'; document.body.appendChild(box); }
        box.appendChild(el); setTimeout(() => el.remove(), 3500);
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
    // Режим «через интернет»: подбираем отвечающий STUN-сервер. null — пока искали, начали другое соединение.
    let attempt = 0, stun = null, stunAt = 0;
    function findStun() {
        if (!stun || Date.now() - stunAt > 300000) {
            stunAt = Date.now();
            stun = window.LNStun.pick().then(u => { if (!u) stun = null; return u; });
        }
        return stun;
    }
    async function iceServers() {
        const mine = attempt, turn = await loadTurn(), relay = turnServers(turn);
        if (mine !== attempt) return null;
        if (ls.get('lnMsgInternet') !== '1') return { iceServers: [] };
        setStatus(T('msgStunSearch', 'Looking for a working STUN server…'));
        const found = await findStun();
        if (mine !== attempt) return null;
        setStatus();
        if (!found && !relay.length) toast(T('msgStunFail', 'No STUN server answered. Only devices on the same network will connect.'), true);
        // даже если проверка не уложилась во время, основные серверы всё равно пробуем
        const stunList = found ? [found] : window.LNStun.fallback();
        const config = { iceServers: [...stunList.map(u => ({ urls: u })), ...relay] };
        if (relay.length && turn.only) config.iceTransportPolicy = 'relay';
        return config;
    }
    // TURN-ретранслятор пользователя: нужен, когда сети не дают соединиться напрямую
    async function loadTurn() {
        try { const d = db(); return (d && await d.getEncryptedSetting('lnMsgTurn')) || {}; } catch { return {}; }
    }
    function turnServers(t) {
        const urls = String((t && t.url) || '').split(/[\s,]+/).filter(Boolean)
            .map(u => /^turns?:/i.test(u) ? u : 'turn:' + u).filter(u => /^turns?:[a-z0-9.\-\[\]:]+(\?transport=(udp|tcp))?$/i.test(u));
        return urls.length && t.user && t.pass ? [{ urls, username: t.user, credential: t.pass }] : [];
    }
    function newPeerConnection(config) {
        let p;
        try { p = new RTCPeerConnection(config); }
        catch (e) { toast(T('msgTurnBad', 'Check the TURN server settings.'), true); p = new RTCPeerConnection({ iceServers: [] }); }
        let grace = 0;
        p.onconnectionstatechange = () => {
            if (p !== pc) return;
            const c = p.connectionState;
            clearTimeout(grace);
            // пока коды ещё передаются, «failed» не приговор: вторая сторона может начать позже
            if (c === 'failed' && state !== 'chat') setStatus(T('msgStillTrying', 'Not connected yet, still waiting…'));
            else if (c === 'failed' || c === 'closed') lost(c === 'failed');
            // телефон на секунду теряет сеть или сворачивает вкладку — даём связи восстановиться
            else if (c === 'disconnected') { setStatus(T('msgRestoring', 'Restoring the connection…')); grace = setTimeout(() => { if (p === pc && p.connectionState !== 'connected') lost(false); }, 20000); }
            else if (c === 'connected') setStatus();
        };
        return p;
    }
    const gathered = p => new Promise(res => {
        if (p.iceGatheringState === 'complete') return res();
        const done = () => { clearTimeout(t); res(); }, t = setTimeout(done, 3500);
        p.addEventListener('icecandidate', e => { if (e.candidate && / typ srflx /.test(e.candidate.candidate)) setTimeout(done, 250); });
        p.addEventListener('icegatheringstatechange', () => { if (p.iceGatheringState === 'complete') done(); });
    });
    function wire(ch, initiator, me, offer, answer, peerCode) {
        channel = ch; isInitiator = initiator;
        const s = session = window.LNMsg.createSession({ initiator, identity: me, offer, answer, peerKeyHash: peerCode.k, send: x => ch.send(x) });
        ch.onopen = () => { s.start().catch(fatal); };
        ch.onclose = () => { if (ch === channel) lost(false); };
        ch.onmessage = ev => {
            s.receive(ev.data).then(r => {
                if (s !== session) return;
                if (r.type === 'ready') return ready(Object.assign({ name: peerCode.n || T('msgPeer', 'Contact') }, r.peer));
                else incoming(r);
            }).catch(e => { if (s === session) fatal(e); });
        };
    }
    async function ready(p) {
        const s = session; clearTimeout(timer); stopCamera();
        const chat = await store.load(p.fingerprint);
        if (s !== session) return;
        peer = p; messages = chat ? chat.messages : []; state = 'chat'; store.head(peer); viewChat(); show();
    }
    function incoming(r) {
        const b = r.body || {};
        if (b.call) return media.signal(b.call);
        if (b.part) return media.part(b, m => addMessage(m, false));
        if (r.text) addMessage({ text: r.text, time: r.time }, false);
    }
    function fatal(e) { disconnect(); viewHome(); toast(errText(e), true); }
    function lost(failed) {
        if (state === 'chat') { state = 'ended'; media.reset(); if (body && body.querySelector('#lnmLog')) viewChat(); else setStatus(); }
        else if (failed) fatal(new Error(T('msgNoRoute', 'Could not connect. Turn on “Connect over the internet” on both devices. Some mobile networks also need a TURN server (see settings).')));
    }
    function disconnect() {
        clearTimeout(timer); stopCamera(); media && media.reset(); attempt++;
        const c = channel, p = pc, s = session; channel = pc = session = null; peer = null; state = 'idle'; messages = []; draft = ''; unread = 0;
        try { c && c.close(); } catch { /* closed */ } try { p && p.close(); } catch { /* closed */ } s && s.destroy();
        badge(); setStatus();
    }

    async function createInvite() {
        const me = await identity(), name = ls.get('lnMsgName');
        disconnect(); const config = await iceServers(); if (!config) return;
        const p = pc = newPeerConnection(config);
        const ch = p.createDataChannel('lnm', { ordered: true });
        await p.setLocalDescription(await p.createOffer()); await gathered(p);
        if (p !== pc) return;
        const offer = await window.LNMsg.makeCode('o', p.localDescription.sdp, window.LNPQ.publicText(me), name);
        state = 'inviting'; viewInvite(offer, async text => {
            const a = window.LNMsg.parseCode(text, 'a');
            if (p !== pc || p.signalingState !== 'have-local-offer') return;
            wire(ch, true, me, offer, a.raw, a);
            await p.setRemoteDescription({ type: 'answer', sdp: window.LNMsg.toSdp(a) });
            stopCamera(); waitFor(180000);
            if (ls.get('lnMsgInternet') === '1') toast(T('msgTellPeer', 'Now ask your contact to press “My contact has pasted the code”.'));
        });
    }
    async function acceptInvite(text) {
        const o = window.LNMsg.parseCode(text, 'o');
        const me = await identity(), name = ls.get('lnMsgName');
        const overInternet = o.c.some(c => c[2]);   // в приглашении есть внешний адрес или ретранслятор
        if (overInternet && ls.get('lnMsgInternet') !== '1') {
            if (!window.confirm(T('msgEnableNet', 'This invitation is for a connection over the internet. Turn this mode on? STUN servers will see your IP address.'))) return;
            ls.set('lnMsgInternet', '1');
        }
        disconnect(); const config = await iceServers(); if (!config) return;
        const p = pc = newPeerConnection(config);
        let answer = '';
        p.ondatachannel = ev => wire(ev.channel, false, me, o.raw, answer, o);
        // Без ретранслятора адреса собеседника проверяются по кнопке, когда он уже вставил ответ:
        // только так оба телефона «стучатся» друг к другу одновременно и NAT пропускает пакеты.
        const hold = overInternet && !turnServers(await loadTurn()).length;
        await p.setRemoteDescription({ type: 'offer', sdp: window.LNMsg.toSdp(hold ? Object.assign({}, o, { c: [] }) : o) });
        await p.setLocalDescription(await p.createAnswer()); await gathered(p);
        if (p !== pc) return;
        answer = await window.LNMsg.makeCode('a', p.localDescription.sdp, window.LNPQ.publicText(me), name);
        state = 'answering'; viewAnswer(answer); waitFor(600000);
        if (hold) holdUntilPasted(p, window.LNMsg.toSdp(o).match(/^a=candidate.*$/gm) || []);
    }
    function holdUntilPasted(p, lines) {
        const box = document.createElement('div'); box.className = 'lnm-hold';
        const hint = document.createElement('p'); hint.textContent = T('msgPeerPastedHint', 'Send the reply code. When your contact has pasted it, press the button right away.');
        const b = document.createElement('button'); b.type = 'button'; b.id = 'lnmPasted'; b.className = 'lnm-btn lnm-primary';
        b.textContent = T('msgPeerPasted', 'My contact has pasted the code');
        b.onclick = async () => {
            if (p !== pc) return;
            b.disabled = true; setStatus(T('msgConnecting', 'Connecting…')); waitFor(60000);
            for (const line of lines) { try { await p.addIceCandidate({ candidate: line.slice(2).trim(), sdpMid: '0', sdpMLineIndex: 0 }); } catch { /* unusable address */ } }
        };
        const auto = body.querySelector('.lnm-pad .lnm-note'); if (auto) auto.remove();   // «откроется сам» здесь неверно
        box.append(hint, b); body.querySelector('#lnmBack').after(box);   // сразу под «Назад», до кода
    }
    function waitFor(ms) {
        setStatus(T('msgConnecting', 'Connecting…'));
        clearTimeout(timer); timer = setTimeout(() => { if (state !== 'chat') lost(true); }, ms);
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
    const goHome = () => { disconnect(); viewHome(); };
    function viewHome() {
        stopCamera(); setStatus();
        body.innerHTML = `<div class="lnm-pad">
            <p class="lnm-lead">${esc(T('msgIntro', 'A direct chat between two devices, with no server. Meet or call, exchange two QR codes and write.'))}</p>
            <label class="lnm-field">${esc(T('msgYourName', 'Your name in the chat'))}<input id="lnmName" maxlength="40" autocomplete="off" value="${esc(ls.get('lnMsgName'))}"></label>
            <button type="button" class="lnm-btn lnm-primary" id="lnmInvite"><i class="bi bi-qr-code"></i> ${esc(T('msgInvite', 'Create an invitation'))}</button>
            <button type="button" class="lnm-btn" id="lnmJoin"><i class="bi bi-qr-code-scan"></i> ${esc(T('msgJoin', 'Accept an invitation'))}</button>
            <div id="lnmSavedList" class="lnm-saved" hidden><h3>${esc(T('msgSaved', 'Saved chats'))}</h3></div>
            <label class="lnm-check"><input type="checkbox" id="lnmNet"${ls.get('lnMsgInternet') === '1' ? ' checked' : ''}><span><b>${esc(T('msgInternet', 'Connect over the internet'))}</b>${esc(T('msgInternetHint', 'Off: only devices on the same network. On: public STUN servers learn your IP address (several are tried to find a working one); messages never pass through them. Some networks still block a direct link.'))}</span></label>
            <details class="lnm-adv"><summary><i class="bi bi-hdd-network"></i> ${esc(T('msgTurnTitle', 'Relay server (TURN) and network check'))}</summary><div class="lnm-adv-body">
              <p>${esc(T('msgTurnHint', 'Needed when mobile networks do not allow a direct link. A free account at metered.ca (Open Relay) or Cloudflare gives an address, a login and a password. The relay sees IP addresses and encrypted data only.'))}</p>
              <input id="lnmTurnUrl" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="turn:host:3478" aria-label="${esc(T('msgTurnUrl', 'TURN server address'))}">
              <input id="lnmTurnUser" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(T('msgTurnUser', 'Login'))}" aria-label="${esc(T('msgTurnUser', 'Login'))}">
              <input id="lnmTurnPass" type="password" autocomplete="off" placeholder="${esc(T('msgTurnPass', 'Password'))}" aria-label="${esc(T('msgTurnPass', 'Password'))}">
              <label class="lnm-check"><input type="checkbox" id="lnmRelayOnly"><span><b>${esc(T('msgRelayOnly', 'Only through the relay (hides your IP address from the contact)'))}</b></span></label>
              <button type="button" class="lnm-btn" id="lnmCheck"><i class="bi bi-activity"></i> ${esc(T('msgCheckNet', 'Check the network'))}</button>
              <p id="lnmCheckOut" role="status"></p>
            </div></details>
            <p class="lnm-note"><i class="bi bi-shield-lock"></i> ${esc(T('msgSafety', 'Encrypted with ML-KEM-1024 + X25519 and signed with ML-DSA-87. History is not kept: save what matters to a note. No app can protect a device that is already infected, and your contact sees your IP address.'))}</p>
        </div>`;
        body.querySelector('#lnmName').oninput = e => ls.set('lnMsgName', e.target.value.trim());
        body.querySelector('#lnmNet').onchange = e => { ls.set('lnMsgInternet', e.target.checked ? '1' : ''); if (e.target.checked) findStun(); }
        body.querySelector('#lnmInvite').onclick = async e => { const b = e.currentTarget; b.disabled = true; try { await createInvite(); } catch (err) { b.disabled = false; toast(errText(err), true); } };
        body.querySelector('#lnmJoin').onclick = viewJoin;
        bindTurn();
        const box = body.querySelector('#lnmSavedList');
        store.list().then(chats => {
            if (!box.isConnected || !chats.length) return;
            box.hidden = false;
            for (const c of chats) {
                const b = document.createElement('button'); b.type = 'button'; b.className = 'lnm-btn'; b.textContent = c.name;
                b.onclick = () => openSaved(c.fp);
                box.appendChild(b);
            }
        });
    }
    function bindTurn() {
        const $ = id => body.querySelector(id), url = $('#lnmTurnUrl'), user = $('#lnmTurnUser'), pass = $('#lnmTurnPass'), only = $('#lnmRelayOnly'), out = $('#lnmCheckOut');
        const read = () => ({ url: url.value.trim(), user: user.value.trim(), pass: pass.value, only: only.checked });
        const save = () => { const d = db(); if (d) d.saveEncryptedSetting('lnMsgTurn', read()).catch(e => toast(errText(e), true)); };
        loadTurn().then(t => { if (!url.isConnected) return; url.value = t.url || ''; user.value = t.user || ''; pass.value = t.pass || ''; only.checked = !!t.only; });
        [url, user, pass, only].forEach(el => { el.onchange = save; });
        $('#lnmCheck').onclick = async e => {
            const b = e.currentTarget; b.disabled = true; out.textContent = T('msgChecking', 'Checking…');
            try {
                const relay = turnServers(read()), r = await window.LNStun.diagnose(relay), lines = [];
                if (!r.srflx) lines.push(T('msgNetBlocked', 'This network does not let you learn the external address: a direct link over the internet will not work.'));
                else if (r.symmetric) lines.push(T('msgNetSym', 'This network changes ports for every address: a TURN server is most likely needed.'));
                else lines.push(T('msgNetOk', 'A direct link should work from this network. The other network matters too.'));
                if (relay.length) lines.push(r.relay ? T('msgNetRelayOk', 'The TURN server works.') : T('msgNetRelayFail', 'The TURN server did not answer: check the address, login and password.'));
                out.textContent = lines.join(' ');
            } catch (err) { out.textContent = errText(err); }
            b.disabled = false;
        };
    }
    async function openSaved(fp) {
        const chat = await store.load(fp); if (!chat) return;
        disconnect(); peer = { name: chat.name, fingerprint: fp, safety: chat.safety }; messages = chat.messages; state = 'ended'; viewChat();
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
            ${state === 'chat' ? `<button type="button" class="lnm-btn lnm-quiet" id="lnmCall"><i class="bi bi-telephone"></i> ${esc(T('msgCall', 'Voice call'))}</button>` : ''}
          </div>
          <div class="lnm-callbar" id="lnmCallBar" hidden></div>
          <ol class="lnm-log" id="lnmLog" aria-live="polite"></ol>
          ${state === 'chat' ? `<form class="lnm-compose" id="lnmForm">
            <label class="lnm-btn lnm-tool" title="${esc(T('msgPhoto', 'Send a picture'))}"><i class="bi bi-image"></i><input type="file" accept="image/*" id="lnmPhoto" aria-label="${esc(T('msgPhoto', 'Send a picture'))}" hidden></label>
            <button type="button" class="lnm-btn lnm-tool" id="lnmMic" aria-pressed="false" title="${esc(T('msgVoice', 'Record a voice message'))}" aria-label="${esc(T('msgVoice', 'Record a voice message'))}"><i class="bi bi-mic"></i></button>
            <textarea id="lnmInput" rows="1" maxlength="${window.LNMsg.MAX_TEXT}" placeholder="${esc(T('msgType', 'Message'))}" aria-label="${esc(T('msgType', 'Message'))}"></textarea>
            <button type="submit" class="lnm-btn lnm-primary" id="lnmSend" aria-label="${esc(T('msgSend', 'Send'))}"><i class="bi bi-send-fill"></i></button>
          </form>` : `<div class="lnm-closed">
            <p>${esc(T('msgClosedHint', 'The connection is closed. To write, send pictures or voice messages, connect again.'))}</p>
            <button type="button" class="lnm-btn lnm-primary" id="lnmAgain"><i class="bi bi-arrow-repeat"></i> ${esc(T('msgReconnect', 'Connect again'))}</button>
          </div>`}`;
        body.querySelector('#lnmEnd').onclick = async () => {
            if (messages.length && !window.confirm(T('msgEndConfirm', 'End the chat? Messages that were not saved will be erased.'))) return;
            const fp = peer.fingerprint; disconnect(); await store.remove(fp); viewHome();
        };
        if (state === 'chat') {
            const input = body.querySelector('#lnmInput'), form = body.querySelector('#lnmForm');
            input.value = draft; input.oninput = () => { draft = input.value; };
            input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); form.requestSubmit(); } };
            form.onsubmit = async e => {
                e.preventDefault(); const text = input.value.trim(); if (!text || state !== 'chat') return;
                input.value = draft = '';
                try { await session.sendMessage(text); addMessage({ text, time: Date.now() }, true); } catch (err) { input.value = draft = text; toast(errText(err), true); }
            };
            const photo = body.querySelector('#lnmPhoto'), mic = body.querySelector('#lnmMic');
            body.querySelector('#lnmCall').onclick = () => media.call();
            photo.onchange = () => { const f = photo.files[0]; photo.value = ''; if (f) media.sendImage(f); };
            mic.onclick = () => media.record(mic);
        } else body.querySelector('#lnmAgain').onclick = goHome;
        body.querySelector('#lnmSaveAll').onclick = () => saveNote(messages);
        messages.forEach(renderMessage); setStatus(); media.paintCall();
    }
    function addMessage(msg, mine) {
        if (!peer) return;
        const m = Object.assign({ text: '', time: Date.now() }, msg, { mine });
        messages.push(m); renderMessage(m); store.add(peer, m);
        if (!mine && (!win || win.hidden)) { unread++; badge(); }
    }
    function renderMessage(m) {
        const log = body && body.querySelector('#lnmLog'); if (!log) return;
        const li = document.createElement('li'); li.className = 'lnm-msg' + (m.mine ? ' lnm-mine' : '');
        const down = () => { log.scrollTop = log.scrollHeight; };
        const p = document.createElement('p'); p.textContent = m.text; p.hidden = !m.text;
        const meta = document.createElement('div');
        const time = document.createElement('time'); time.textContent = new Date(m.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const b = document.createElement('button'); b.type = 'button'; b.title = T('msgSaveOne', 'Save to a note'); b.setAttribute('aria-label', b.title);
        b.innerHTML = '<i class="bi bi-journal-plus"></i>'; b.onclick = () => saveNote([m]);
        meta.append(time, b);
        if (m.kind === 'image') { const img = new Image(); img.alt = T('msgPhotoAlt', 'Picture'); img.onload = down; img.src = m.data; li.append(img); }
        if (m.kind === 'audio') { const au = document.createElement('audio'); au.controls = true; au.preload = 'metadata'; au.src = m.data; li.append(au); }
        li.append(p, meta); log.appendChild(li); down();
    }
    async function saveNote(list) {
        if (!list.length || !peer) return;
        const me = ls.get('lnMsgName') || T('msgMe', 'Me'), ts = Date.now();
        const content = m => m.kind === 'image' ? `<img src="${esc(m.data)}" alt="${esc(T('msgPhotoAlt', 'Picture'))}">`
            : m.kind === 'audio' ? `<audio controls src="${esc(m.data)}"></audio>` : esc(m.text).replace(/\n/g, '<br>');
        const html = list.map(m => `<p><strong>${esc(m.mine ? me : peer.name)}</strong> <em>${esc(new Date(m.time).toLocaleString())}</em><br>${content(m)}</p>`).join('');
        const n = {
            id: typeof secureNoteId === 'function' ? secureNoteId() : 'note_' + ts, content: html, title: T('msgNoteTitle', 'Chat') + ': ' + peer.name,
            creationTime: ts, lastModified: ts, tags: [], dueDate: null, color: '', pinned: false, taskStatus: 'todo', taskPriority: ''
        };
        if (window.workspacesManager && window.workspacesManager.currentWorkspace) n.workspaceId = window.workspacesManager.currentWorkspace.id;
        try { await window.notesDB.saveNote(n); if (typeof loadNotes === 'function') await loadNotes(); toast(T('pqSaved', 'Note saved')); }
        catch (e) { toast(errText(e), true); }
    }

    // ── история: зашифрованное хранилище приложения, живёт до «Завершить чат» ──
    const INDEX = 'lnMsgChats';
    let writing = Promise.resolve();
    const later = job => { writing = writing.then(job).catch(e => { console.error('messenger storage', e); toast(T('msgStoreFail', 'Could not save the chat history.'), true); }); return writing; };
    const db = () => (window.notesDB && window.notesDB.vaultReady ? window.notesDB : null);
    const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), x => x.toString(16).padStart(2, '0')).join('');
    const key = fp => 'lnMsgChat_' + String(fp).replace(/[^0-9a-z]/gi, '');
    const store = {
        async list() { await writing; const d = db(); return (d && await d.getEncryptedSetting(INDEX)) || []; },
        async load(fp) {
            await writing; const d = db(); if (!d) return null;
            const chat = await d.getEncryptedSetting(key(fp)); if (!chat) return null;
            for (const m of chat.messages) if (m.media) m.data = (await d.getEncryptedSetting(m.media)) || '';
            return chat;
        },
        head(p) {
            return later(async () => {
                const d = db(); if (!d) return;
                const all = ((await d.getEncryptedSetting(INDEX)) || []).filter(c => c.fp !== p.fingerprint);
                all.unshift({ fp: p.fingerprint, name: p.name });
                await d.saveEncryptedSetting(INDEX, all);
                const chat = (await d.getEncryptedSetting(key(p.fingerprint))) || { messages: [] };
                await d.saveEncryptedSetting(key(p.fingerprint), Object.assign(chat, { name: p.name, safety: p.safety }));
            });
        },
        // картинки и голос лежат отдельными записями, чтобы не перешифровывать их с каждым новым сообщением
        add(p, m) {
            return later(async () => {
                // приложение заблокировано: ждём разблокировки, чтобы сообщение не пропало из истории
                let d; while (!(d = db())) await new Promise(r => setTimeout(r, 1000));
                const chat = (await d.getEncryptedSetting(key(p.fingerprint))) || { name: p.name, safety: p.safety, messages: [] };
                const rec = Object.assign({}, m); delete rec.data;
                if (m.data) { rec.media = 'lnMsgMedia_' + rid(); await d.saveEncryptedSetting(rec.media, m.data); }
                chat.messages.push(rec);
                await d.saveEncryptedSetting(key(p.fingerprint), chat);
            });
        },
        remove(fp) {
            return later(async () => {
                const d = db(); if (!d) return;
                const chat = await d.getEncryptedSetting(key(fp));
                for (const m of (chat && chat.messages) || []) if (m.media) await d.saveEncryptedSetting(m.media, '');
                await d.saveEncryptedSetting(key(fp), null);
                await d.saveEncryptedSetting(INDEX, ((await d.getEncryptedSetting(INDEX)) || []).filter(c => c.fp !== fp));
            });
        }
    };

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
        media = window.LNMsgMedia({
            T, esc, toast, errText,
            pc: () => pc, session: () => session, live: () => state === 'chat', initiator: () => isInitiator,
            body: () => body, show, add: m => addMessage(m, true)
        });
        viewHome();
    }
    function show() { win.hidden = false; unread = 0; badge(); place(); }
    function hide() { stopCamera(); win.hidden = true; }
    // Разрешение на микрофон — один раз при входе, чтобы голосовые и звонки работали сразу.
    // Для галереи разрешения у сайтов нет: фото выбирает системное окно.
    let micAsked = false;
    async function askMic() {
        if (micAsked || !navigator.mediaDevices) return; micAsked = true;
        try {
            const st = navigator.permissions && await navigator.permissions.query({ name: 'microphone' }).catch(() => null);
            if (st && st.state !== 'prompt') return;
            (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(t => t.stop());
        } catch { toast(T('msgNoMic', 'No access to the microphone.'), true); }
    }
    // на телефоне подгоняем высоту под видимую часть экрана, когда открыта клавиатура
    function fitKeyboard() {
        const v = window.visualViewport; if (!win || !v) return;
        const keyboard = window.innerWidth < 600 && window.innerHeight - v.height * v.scale > 150;
        win.style.height = keyboard ? v.height + 'px' : '';
        if (keyboard) { win.style.top = v.offsetTop + 'px'; win.style.bottom = 'auto'; const log = body.querySelector('#lnmLog'); if (log) log.scrollTop = log.scrollHeight; }
        else if (window.innerWidth < 600) win.style.top = win.style.bottom = '';
        win.classList.toggle('lnm-kb', keyboard);
    }
    async function open() {
        askMic();
        try { await ensureLibs(); } catch (e) { toast(errText(e), true); return; }
        if (!win) { build(); if (window.visualViewport) { visualViewport.addEventListener('resize', fitKeyboard); visualViewport.addEventListener('scroll', fitKeyboard); } }
        if (ls.get('lnMsgInternet') === '1') findStun();
        show(); win.querySelector('#lnmClose').focus();
        // после перезапуска браузера открываем последний сохранённый чат
        if (state === 'idle' && !resumed) { resumed = true; const [last] = await store.list(); if (last && state === 'idle') await openSaved(last.fp); }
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
    window.lnMessenger = { open, hide };
    setTimeout(() => (window.requestIdleCallback || setTimeout)(() => ensureLibs().catch(() => { /* повторим при открытии */ })), 3000);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectButton); else injectButton();
    setTimeout(injectButton, 1500); setTimeout(injectButton, 4000);
})();
