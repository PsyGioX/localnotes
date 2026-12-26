/*
 * Local Notes — картинки, голосовые сообщения и звонки мессенджера.
 * Copyright (c) 2026 PsyGioX. Licensed under the MIT License.
 * Файлы идут частями внутри того же зашифрованного сеанса, что и текст. Звонок — аудиодорожка того же
 * соединения: параметры передаются по защищённому каналу, сам звук шифрует браузер (DTLS-SRTP, не постквантовый).
 */
window.LNMsgMedia = function (ctx) {
    'use strict';
    const { T, esc, toast, errText } = ctx;
    const PART = 48000, MAX_DATA = 1400000, MAX_PARTS = Math.ceil(MAX_DATA / PART) + 1, REC_LIMIT = 180000;
    const OK = { image: /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/=]+$/, audio: /^data:audio\/(webm|mp4|ogg)(;codecs=[\w.-]+)?;base64,[A-Za-z0-9+/=]+$/ };
    const readURL = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });

    // ── передача файла ──
    async function sendData(kind, data) {
        const s = ctx.session(); if (!s || !ctx.live()) return;
        if (data.length > MAX_DATA) { toast(T('msgTooBig', 'The file is too large.'), true); return; }
        const id = Math.random().toString(36).slice(2, 10), n = Math.ceil(data.length / PART);
        for (let i = 0; i < n; i++) {
            if (s !== ctx.session()) return;
            await s.send({ part: { id, kind, i, n }, d: data.slice(i * PART, (i + 1) * PART) });
        }
        ctx.add({ kind, data });
    }
    const incomingFiles = new Map();
    function part(body, done) {
        const p = body.part || {};
        if (!OK[p.kind] || !(p.n >= 1 && p.n <= MAX_PARTS) || typeof body.d !== 'string' || body.d.length > PART) return;
        let f = incomingFiles.get(p.id);
        if (!f) { if (p.i !== 0 || incomingFiles.size > 3) return; incomingFiles.set(p.id, f = { kind: p.kind, n: p.n, got: [] }); }
        if (p.i !== f.got.length) { incomingFiles.delete(p.id); return; }
        f.got.push(body.d);
        if (f.got.length < f.n) return;
        incomingFiles.delete(p.id);
        const data = f.got.join('');
        if (OK[f.kind].test(data)) done({ kind: f.kind, data, time: Number(body.ts) || Date.now() });
    }

    // ── картинка: уменьшаем и пережимаем (заодно пропадают EXIF и координаты съёмки) ──
    async function compress(file) {
        const img = await createImageBitmap(file);
        let side = 1600, q = 0.82, out = '';
        for (let step = 0; step < 8; step++) {
            const k = Math.min(1, side / Math.max(img.width, img.height)), c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
            const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
            out = c.toDataURL('image/webp', q);
            if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', q);
            if (out.length <= 600000) break;
            side = Math.round(side * 0.8); q = Math.max(0.5, q - 0.08);
        }
        img.close && img.close();
        return out;
    }
    async function sendImage(file) {
        try { await sendData('image', await compress(file)); }
        catch (e) { toast(T('msgBadImage', 'Could not read this picture.'), true); }
    }

    // ── голосовое сообщение ──
    let rec = null, recTimer = 0, recording = false;
    const micStream = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    const noMic = () => toast(T('msgNoMic', 'No access to the microphone.'), true);
    function stopRecording(send) { if (!rec) return; rec.discard = !send; clearTimeout(recTimer); if (rec.state !== 'inactive') rec.stop(); }
    async function record(btn) {
        if (rec) { stopRecording(true); return; }
        if (recording) return; recording = true;
        let stream; try { stream = await micStream(); } catch { recording = false; noMic(); return; }
        try {
            const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t));
            const r = rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32000 }), chunks = [], s = ctx.session();
            r.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
            r.onstop = async () => {
                stream.getTracks().forEach(t => t.stop()); if (rec === r) rec = null; recording = false; paintMic(btn, false);
                if (r.discard || s !== ctx.session() || !chunks.length) return;
                try { await sendData('audio', await readURL(new Blob(chunks, { type: r.mimeType }))); } catch (e) { toast(errText(e), true); }
            };
            r.start(); paintMic(btn, true); recTimer = setTimeout(() => stopRecording(true), REC_LIMIT);
        } catch (e) { stream.getTracks().forEach(t => t.stop()); rec = null; recording = false; toast(errText(e), true); }
    }
    function paintMic(btn, on) {
        btn.setAttribute('aria-pressed', String(on)); btn.firstElementChild.className = on ? 'bi bi-stop-fill' : 'bi bi-mic';
        btn.title = on ? T('msgRecStop', 'Stop and send') : T('msgVoice', 'Record a voice message'); btn.setAttribute('aria-label', btn.title);
    }

    // ── звонок ──
    let call = 'none', local = null, sender = null, audio = null, ringTimer = 0, since = 0, muted = false, tick = 0;
    const signal = msg => ctx.session() && ctx.session().send({ call: msg }).catch(e => toast(errText(e), true));
    function release() {
        clearTimeout(ringTimer); clearInterval(tick);
        if (local) { local.getTracks().forEach(t => t.stop()); local = null; }
        if (sender) sender.replaceTrack(null).catch(() => {});
        if (audio) { audio.srcObject = null; audio.remove(); audio = null; }
        call = 'none'; muted = false; paintCall();
    }
    function hangup(tell) { if (call === 'none') return; if (tell) signal({ op: 'end' }); release(); }
    async function takeMic() {
        const s = ctx.session(), stream = await micStream();
        if (s !== ctx.session() || call === 'none') { stream.getTracks().forEach(t => t.stop()); return false; }
        local = stream; return true;
    }
    async function attach() {
        const pc = ctx.pc(), track = local.getAudioTracks()[0];
        const tr = pc.getTransceivers().find(t => t.receiver.track.kind === 'audio');
        if (tr) { tr.direction = 'sendrecv'; sender = tr.sender; await sender.replaceTrack(track); }
        else sender = pc.addTrack(track, local);
        pc.ontrack = e => play(e.track);
        if (tr) play(tr.receiver.track);
    }
    function play(track) {
        if (!audio) { audio = document.createElement('audio'); audio.autoplay = true; audio.hidden = true; document.body.appendChild(audio); }
        audio.srcObject = new MediaStream([track]); audio.play().catch(() => {});
    }
    function active() { clearTimeout(ringTimer); call = 'active'; since = Date.now(); clearInterval(tick); tick = setInterval(paintCall, 1000); paintCall(); }
    function start() {
        if (call !== 'none' || !ctx.live()) return;
        if (rec) stopRecording(false);
        call = 'out'; paintCall(); signal({ op: 'ring' });
        ringTimer = setTimeout(() => hangup(true), 45000);
    }
    async function accept() {
        if (call !== 'in') return;
        clearTimeout(ringTimer); call = 'joining'; paintCall();
        try { if (!await takeMic()) return; } catch { noMic(); hangup(true); return; }
        signal({ op: 'accept' }); ringTimer = setTimeout(() => hangup(true), 30000);
    }
    let chain = Promise.resolve();
    function onSignal(m) { chain = chain.then(() => handle(m)).catch(e => { console.error('call', e); hangup(true); toast(T('msgCallFail', 'The call could not be connected.'), true); }); return chain; }
    async function handle(m) {
        const pc = ctx.pc(); if (!pc || !m) return;
        if (m.op === 'ring') {
            if (call === 'out') { if (ctx.initiator()) return; call = 'none'; clearTimeout(ringTimer); }   // позвонили друг другу одновременно
            if (call !== 'none') return;
            call = 'in'; paintCall(); ctx.show(); ringTimer = setTimeout(() => release(), 50000);
        } else if (m.op === 'accept' && call === 'out') {
            clearTimeout(ringTimer); call = 'joining'; paintCall();
            try { if (!await takeMic()) return; } catch { noMic(); hangup(true); return; }
            await attach(); await pc.setLocalDescription(await pc.createOffer());
            signal({ op: 'offer', sdp: pc.localDescription.sdp }); ringTimer = setTimeout(() => hangup(true), 30000);
        } else if (m.op === 'offer' && call === 'joining' && local) {
            await pc.setRemoteDescription({ type: 'offer', sdp: String(m.sdp) });
            await attach(); await pc.setLocalDescription(await pc.createAnswer());
            signal({ op: 'answer', sdp: pc.localDescription.sdp }); active();
        } else if (m.op === 'answer' && call === 'joining' && pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription({ type: 'answer', sdp: String(m.sdp) }); active();
        } else if (m.op === 'end') { if (call !== 'none') { release(); toast(T('msgCallEnded', 'Call ended')); } }
    }
    function paintCall() {
        const bar = ctx.body() && ctx.body().querySelector('#lnmCallBar'); if (!bar) return;
        const btn = ctx.body().querySelector('#lnmCall'); if (btn) btn.disabled = call !== 'none';
        bar.hidden = call === 'none'; if (bar.hidden) { bar.replaceChildren(); bar.dataset.call = ''; return; }
        const secs = Math.floor((Date.now() - since) / 1000);
        const label = call === 'in' ? T('msgIncoming', 'Incoming call') : call === 'out' ? T('msgCalling', 'Calling…')
            : call === 'joining' ? T('msgConnecting', 'Connecting…') : T('msgInCall', 'In a call') + ' ' + Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
        const state = call + (muted ? '-m' : '');
        if (bar.dataset.call !== state) {
            bar.dataset.call = state;
            const b = (id, icon, text, cls) => `<button type="button" class="lnm-btn ${cls || ''}" id="${id}"><i class="bi bi-${icon}"></i> ${esc(text)}</button>`;
            bar.innerHTML = `<span role="status"></span>`
                + (call === 'in' ? b('lnmAccept', 'telephone-fill', T('msgAccept', 'Answer'), 'lnm-primary') : '')
                + (call === 'active' ? b('lnmMute', muted ? 'mic-mute-fill' : 'mic-fill', muted ? T('msgUnmute', 'Turn microphone on') : T('msgMute', 'Turn microphone off')) : '')
                + b('lnmHang', 'telephone-x-fill', call === 'in' ? T('msgDecline', 'Decline') : T('msgHangUp', 'Hang up'), 'lnm-danger')
                + `<small>${esc(T('msgCallNote', 'Call audio is protected by the browser’s standard encryption, not post-quantum.'))}</small>`;
            const on = (id, fn) => { const el = bar.querySelector(id); if (el) el.onclick = fn; };
            on('#lnmAccept', accept); on('#lnmHang', () => hangup(true));
            on('#lnmMute', () => { muted = !muted; if (local) local.getAudioTracks().forEach(t => { t.enabled = !muted; }); paintCall(); });
        }
        bar.querySelector('span').textContent = label;
    }
    function reset() { stopRecording(false); incomingFiles.clear(); release(); }
    return { sendImage, record, call: start, signal: onSignal, part, paintCall, reset };
};
