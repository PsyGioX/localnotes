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
 * LocalNotesEditor — Professional Rich Text Editor
 * Features: Full formatting, tables, media, code highlighting, 
 *   find/replace, word count, templates, emoji, special chars,
 *   drag-drop, floating toolbar on selection, history, i18n
 */

/** Storage key for user-created (custom) templates — shared across all editor instances */
var LNE_CUSTOM_TPL_KEY = 'lne_custom_templates_v1';
/** Whitelisted icon choices for custom templates (never trust arbitrary icon strings from import/localStorage) */
var LNE_CTPL_ICONS = ['bi-file-earmark-richtext','bi-journal-check','bi-calendar-event','bi-lightbulb','bi-briefcase','bi-mortarboard','bi-house-door','bi-star','bi-flag','bi-clipboard-check'];
/** Fixed category set for custom templates */
var LNE_CTPL_CATEGORIES = ['business','study','planning','personal','other'];

/** Clipboard fallback for browsers without navigator.clipboard */
function _fallbackCopy(text) {
    try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
    } catch (e) { /* silent */ }
}

class LocalNotesEditor {
    constructor(containerId, options = {}) {
        this.container = document.getElementById(containerId);
        if (!this.container) throw new Error('Container "' + containerId + '" not found');
        this.options = {
            height: options.height || '500px',
            placeholder: options.placeholder || 'Start typing...',
            toolbar: options.toolbar !== false,
            statusbar: options.statusbar !== false,
            ...options
        };
        this.editorId = 'lne-' + Date.now();
        this.isDestroyed = false;
        this.undoStack = []; this.redoStack = [];
        this.maxUndo = 300; this.lastSnap = null;
        this.isRec = false; this._range = null;
        this._foreColor = '#e74c3c'; this._hiliteColor = '#f1c40f';
        this._findMatches = []; this._findIdx = 0;
        // Mobile virtual keyboards (Gboard, SwiftKey, iOS predictive text) type via
        // IME composition: compositionstart -> several 'input' events while the
        // underlined candidate text is still being edited -> compositionend.
        // Any DOM write we do in between (querySelectorAll + setAttribute, etc.)
        // makes the browser treat the contenteditable as "changed under it" and it
        // collapses the caret to the end of the field — that's the mobile
        // flicker/cursor-jump bug. We defer all snapshot/sync work until the
        // composition actually ends.
        this._composing = false;
        // Slash menu state
        this._slashMenu = null;
        this._slashMenuOpen = false;
        this._slashTriggerPos = null;
        // Focus mode state
        this._focusMode = false;
        // Bubble toolbar state
        this._bubbleToolbar = null;
        this._bubbleVisible = false;
        this.init();
    }

    _ (key, fb) {
        try { if (typeof t === 'function') { var v = t(key); return (v && v !== key) ? v : fb; } return fb; }
        catch (e) { return fb; }
    }

    init() {
        this._buildDOM();
        LocalNotesEditor._applyPrefs();
        this._buildToolbar();
        this._wireZoom();
        this._wireEditor();
        this._ctplUpdateBadge();
        // Start with clean history
        this.undoStack = []; this.redoStack = []; this.lastSnap = null;
        this._saveSnap();
    }

    // ── DOM ──────────────────────────────────────────────────────────────

    _buildDOM() {
        this.container.innerHTML =
            '<div class="lne-wrapper" id="' + this.editorId + '">' +
            // `.lne-toolbar` is the sticky, decorated shell (background,
            // border, right-edge fade) and never scrolls itself.
            // `.lne-toolbar-scroll` is the actual horizontal-scroll surface
            // on mobile. They're deliberately split: an absolutely
            // positioned pseudo-element's containing block also happens to
            // be its own nearest ancestor with overflow, and per spec that
            // does NOT exempt it from that ancestor's scrollable overflow —
            // position:absolute only takes it out of normal-flow layout, not
            // out of the scrollport it belongs to. So a `.lne-toolbar::after`
            // fade painted at the right edge previously scrolled away with
            // the content instead of staying anchored to the visible edge,
            // leaving a dim "ghost" of itself part-way through the toolbar
            // once you scrolled (confirmed by disabling it and watching the
            // artifact disappear). Keeping the fade on the non-scrolling
            // outer element and moving only the scrolling behavior to the
            // inner one fixes that structurally, not just visually.
            (this.options.toolbar ? '<div class="lne-toolbar" role="toolbar"><div class="lne-toolbar-scroll"></div></div>' : '') +
            '<div class="lne-body">' +
            '<div class="lne-editor" contenteditable="true" role="textbox" aria-multiline="true" spellcheck="true" autocorrect="on"></div>' +
            '</div>' +
            (this.options.statusbar ? '<div class="lne-statusbar"><div class="lne-sb-stats"></div><div class="lne-zoom">' +
            '<button type="button" class="lne-zoom-out" aria-label="Zoom out"><i class="bi bi-dash"></i></button>' +
            '<input type="range" class="lne-zoom-range" min="50" max="200" step="10" value="100" aria-label="Zoom">' +
            '<button type="button" class="lne-zoom-in" aria-label="Zoom in"><i class="bi bi-plus"></i></button>' +
            '<button type="button" class="lne-zoom-val" title="100%">100%</button></div></div>' : '') +
            '</div>';
        this.wrapper   = this.container.querySelector('.lne-wrapper');
        this.toolbar   = this.container.querySelector('.lne-toolbar');
        this.toolbarScroll = this.container.querySelector('.lne-toolbar-scroll');
        this.body      = this.container.querySelector('.lne-body');
        this.ed        = this.container.querySelector('.lne-editor');
        this.statusbar = this.container.querySelector('.lne-statusbar');
        // NOTE: intentionally NOT this.ed.style.minHeight = ... — an inline
        // style beats every stylesheet rule regardless of selector
        // specificity, which silently defeated the mobile modal's own
        // "min-height: 300px" override (css/editor-modal.css) and forced the
        // editor to stay >=500px tall even in a keyboard-shrunk viewport,
        // pushing the toolbar/bottom of the text area off-screen. A CSS
        // custom property keeps the default configurable while still letting
        // more specific stylesheet rules (mobile/fullscreen) win normally.
        this.ed.style.setProperty('--lne-editor-min-h', this.options.height);
        this.ed.dataset.placeholder = this.options.placeholder;
    }

    // ── Toolbar ──────────────────────────────────────────────────────────

    _buildToolbar() {
        if (!this.toolbar) return;
        var _ = this._.bind(this);
        // `shortcut` (5th arg) is rendered separately from `title` — kept out
        // of the title string itself so the custom tooltip (see
        // _initTooltips) can show it as its own styled key badge instead of
        // plain trailing text, and so _modalShortcuts can collect the same
        // data-shortcut attributes as the single source of truth for the
        // "Keyboard shortcuts" reference panel — one list can't drift out of
        // sync with the other because they read the same markup.
        var B = function(cmd, icon, title, shortcut, extra) {
            return '<button class="lne-btn" data-cmd="' + cmd + '" title="' + title + '" aria-label="' + title + '"' +
                (shortcut ? ' data-shortcut="' + shortcut + '"' : '') + (extra||'') +
                '><i class="' + icon + '"></i></button>';
        };
        var SEP = '<div class="lne-sep"></div>';
        var GS = '<div class="lne-grp">'; var GE = '</div>';

        // ── Office-style ribbon ─────────────────────────────────────────────
        // Tabs (Home / Insert / View) each own one `.lne-toolbar-row` panel.
        // Every button is still a plain `.lne-btn[data-cmd]`, so the wiring in
        // _wireToolbar()/_exec()/_syncState() is unchanged. On desktop only the
        // active panel is shown; on touch / narrow screens CSS hides the tab
        // strip and shows all panels as before (single scrolling toolbar).
        var BL = function(cmd, icon, title, label, shortcut, extra) {
            return '<button class="lne-btn lne-btn-lg" data-cmd="' + cmd + '" title="' + title + '" aria-label="' + title + '"' +
                (shortcut ? ' data-shortcut="' + shortcut + '"' : '') + (extra||'') +
                '><i class="' + icon + '"></i><span class="lne-lg-label">' + label + '</span></button>';
        };
        var BT = function(cmd, icon, title, label, shortcut, extra) {
            return '<button class="lne-btn lne-btn-txt" data-cmd="' + cmd + '" title="' + title + '" aria-label="' + title + '"' +
                (shortcut ? ' data-shortcut="' + shortcut + '"' : '') + (extra||'') +
                '><i class="' + icon + '"></i><span class="lne-txt-label">' + label + '</span></button>';
        };
        var DD = function(cmd, icon, title, shortcut) { // button that opens a small dropdown menu
            return '<button class="lne-btn lne-btn-dd" data-cmd="' + cmd + '" title="' + title + '" aria-label="' + title + '" aria-haspopup="true"' +
                (shortcut ? ' data-shortcut="' + shortcut + '"' : '') +
                '><i class="' + icon + '"></i><i class="bi bi-chevron-down lne-dd-caret"></i></button>';
        };
        var TILE = function(block, cls, label) {
            return '<button class="lne-btn lne-style-tile ' + cls + '" data-cmd="style_' + block + '" data-block="' + block + '" title="' + label + '" aria-label="' + label + '"><span class="lne-tile-prev">Aa</span><span class="lne-tile-name">' + label + '</span></button>';
        };
        var G = function(label, lines, cls) {
            return '<div class="lne-grp' + (cls ? ' ' + cls : '') + '"><div class="lne-grp-body">' +
                lines.map(function(l) { return '<div class="lne-line">' + l + '</div>'; }).join('') +
                '</div><div class="lne-grp-label">' + label + '</div></div>';
        };
        var HIN = {
            home:   _('ribbonHome','Home'),
            insert: _('ribbonInsert','Insert'),
            view:   _('ribbonView','View')
        };
        var TABS = '<div class="lne-ribbon-tabs" role="tablist">' +
            '<button class="lne-rtab active" type="button" role="tab" data-tab="home" aria-selected="true">' + HIN.home + '</button>' +
            '<button class="lne-rtab" type="button" role="tab" data-tab="insert" aria-selected="false">' + HIN.insert + '</button>' +
            '<button class="lne-rtab" type="button" role="tab" data-tab="view" aria-selected="false">' + HIN.view + '</button>' +
            '</div>';
        var fontOpts =
            '<option value="">' + _('fontFamily','Font') + '</option>' +
            '<option value="Aptos,sans-serif">Aptos</option>' +
            '<option value="Segoe UI,sans-serif">Segoe UI</option>' +
            '<option value="Calibri,sans-serif">Calibri</option>' +
            '<option value="Arial,sans-serif">Arial</option>' +
            '<option value="Verdana,sans-serif">Verdana</option>' +
            '<option value="Tahoma,sans-serif">Tahoma</option>' +
            '<option value="Trebuchet MS,sans-serif">Trebuchet MS</option>' +
            '<option value="Times New Roman,serif">Times New Roman</option>' +
            '<option value="Cambria,serif">Cambria</option>' +
            '<option value="Georgia,serif">Georgia</option>' +
            '<option value="Palatino Linotype,serif">Palatino</option>' +
            '<option value="Consolas,monospace">Consolas</option>' +
            '<option value="Courier New,monospace">Courier New</option>' +
            '<option value="Impact,sans-serif">Impact</option>';
        var sizeOpts = '<option value="">' + _('fontSize','Size') + '</option>' +
            [8,9,10,11,12,14,16,18,20,22,24,26,28,32,36,40,48,60,72,96].map(function(n) { return '<option value="' + n + '">' + n + '</option>'; }).join('');

        this.toolbarScroll.innerHTML = TABS +

        /* ═══════════ HOME ═══════════ */
        '<div class="lne-toolbar-row lne-panel active" data-tab="home" role="tabpanel">' +
        G(_('grpUndo','Undo'), [
            B('undo','bi bi-arrow-counterclockwise',_('undo','Undo'),'Ctrl+Z') + B('redo','bi bi-arrow-clockwise',_('redo','Redo'),'Ctrl+Y'),
            B('formatPainter','bi bi-paint-bucket',_('formatPainter','Format painter — copy formatting, then select text to apply it'))
        ]) +
        G(_('grpFont','Font'), [
            '<select class="lne-sel lne-sel-font" title="' + _('fontFamily','Font') + '">' + fontOpts + '</select>' +
            '<select class="lne-sel lne-sel-size" title="' + _('fontSize','Size') + '">' + sizeOpts + '</select>' +
            B('growFont','bi bi-fonts lne-ico-grow',_('growFont','Increase font size'),'Ctrl+Shift+>') +
            B('shrinkFont','bi bi-fonts lne-ico-shrink',_('shrinkFont','Decrease font size'),'Ctrl+Shift+<') +
            DD('changeCase','bi bi-type',_('changeCase','Change case')),
            B('bold','bi bi-type-bold',_('bold','Bold'),'Ctrl+B') +
            B('italic','bi bi-type-italic',_('italic','Italic'),'Ctrl+I') +
            B('underline','bi bi-type-underline',_('underline','Underline'),'Ctrl+U') +
            B('strikeThrough','bi bi-type-strikethrough',_('strikethrough','Strikethrough'),'Ctrl+Shift+X') +
            B('subscript','bi bi-subscript',_('subscript','Subscript'),'Ctrl+=') +
            B('superscript','bi bi-superscript',_('superscript','Superscript'),'Ctrl+Shift+=') +
            '<div class="lne-vsep"></div>' +
            '<button class="lne-btn lne-color-btn" data-cmd="hiliteColor" title="' + _('highlightColor','Highlight') + '"><i class="bi bi-highlighter"></i><span class="lne-cbar lne-cbar-bg"></span></button>' +
            '<button class="lne-btn lne-color-btn" data-cmd="foreColor" title="' + _('textColor','Text color') + '"><i class="bi bi-fonts"></i><span class="lne-cbar lne-cbar-fg"></span></button>' +
            B('removeFormat','bi bi-eraser',_('clearFormat','Clear formatting'),'Ctrl+\\')
        ], 'lne-grp-font') +
        G(_('grpParagraph','Paragraph'), [
            B('insertUnorderedList','bi bi-list-ul',_('bulletList','Bullet list'),'Ctrl+Shift+L') +
            B('insertOrderedList','bi bi-list-ol',_('numberedList','Numbered list')) +
            B('insertChecklist','bi bi-check2-square',_('checklist','Checklist')) +
            '<div class="lne-vsep"></div>' +
            B('outdent','bi bi-text-indent-right',_('outdent','Outdent'),'Shift+Tab') +
            B('indent','bi bi-text-indent-left',_('indent','Indent'),'Tab') +
            '<div class="lne-vsep"></div>' +
            DD('lineSpacing','bi bi-arrows-expand',_('lineSpacing','Line and paragraph spacing')),
            B('justifyLeft','bi bi-text-left',_('alignLeft','Align left'),'Ctrl+L') +
            B('justifyCenter','bi bi-text-center',_('alignCenter','Center'),'Ctrl+E') +
            B('justifyRight','bi bi-text-right',_('alignRight','Align right'),'Ctrl+R') +
            B('justifyFull','bi bi-justify',_('alignJustify','Justify'),'Ctrl+J')
        ], 'lne-grp-para') +
        G(_('grpStyles','Styles'), [
            TILE('p','lne-tile-normal',_('styleNormal','Normal')) +
            TILE('h1','lne-tile-h1',_('styleHeading1','Heading 1')) +
            TILE('h2','lne-tile-h2',_('styleHeading2','Heading 2')) +
            TILE('blockquote','lne-tile-quote',_('styleQuote','Quote')),
            '<select class="lne-sel lne-sel-heading" title="' + _('paragraphStyle','Style') + '">' +
            '<option value="">' + _('paragraphStyle','Style') + '</option>' +
            '<option value="p">' + _('paragraph','Paragraph') + '</option>' +
            '<option value="h1">' + _('heading1','Heading 1') + '</option><option value="h2">' + _('heading2','Heading 2') + '</option>' +
            '<option value="h3">' + _('heading3','Heading 3') + '</option><option value="h4">' + _('heading4','Heading 4') + '</option>' +
            '<option value="h5">' + _('heading5','Heading 5') + '</option><option value="h6">' + _('heading6','Heading 6') + '</option>' +
            '<option value="pre">' + _('preformatted','Preformatted') + '</option><option value="blockquote">' + _('blockquote','Blockquote') + '</option>' +
            '<option value="div">Div</option>' +
            '</select>'
        ], 'lne-grp-styles') +
        G(_('grpEditing','Editing'), [
            BT('findReplace','bi bi-search',_('findReplace','Find & Replace'),_('find','Find'),'Ctrl+H'),
            BT('selectAll','bi bi-cursor-text',_('selectAll','Select all'),_('selectAllShort','Select'),'Ctrl+A')
        ]) +
        '</div>' +

        /* ═══════════ INSERT ═══════════ */
        '<div class="lne-toolbar-row lne-panel" data-tab="insert" role="tabpanel">' +
        G(_('grpTables','Tables'), [
            BL('insertTable','bi bi-table',_('createTable','Insert table'),_('table','Table'))
        ]) +
        G(_('grpMedia','Illustrations'), [
            BL('insertImage','bi bi-image',_('insertImage','Insert image'),_('image','Image')) +
            BL('insertVideo','bi bi-play-circle',_('insertVideo','Insert video'),_('video','Video')) +
            BL('insertDrawing','bi bi-brush',_('insertDrawing','Insert drawing'),_('drawing','Drawing'))
        ]) +
        G(_('grpLinks','Links'), [
            BL('insertLink','bi bi-link-45deg',_('insertLink','Insert link'),_('link','Link'),'Ctrl+K') +
            (this.options.onWikiLinkSearch ? BL('insertWikiLink','bi bi-journal-richtext',_('insertWikiLink','Link to another note'),_('noteLink','Note link'),'[[') : '')
        ]) +
        G(_('grpBlocks','Blocks'), [
            BL('insertCode','bi bi-code-slash',_('codeBlock','Code block'),_('code','Code')) +
            BL('insertBlockquote','bi bi-chat-quote',_('blockquote','Blockquote'),_('quote','Quote')) +
            BL('insertCallout','bi bi-info-square',_('insertCallout','Callout box'),_('callout','Callout'))
        ]) +
        G(_('grpSymbols','Symbols'), [
            BL('insertFormula','bi bi-plus-slash-minus',_('insertFormula','Insert formula'),_('formula','Formula')) +
            '<div class="lne-stack">' +
              '<div class="lne-line">' + B('insertEmoji','bi bi-emoji-smile',_('emoji','Emoji')) + B('insertSpecialChar','bi bi-alphabet',_('specialChars','Special characters')) + '</div>' +
              '<div class="lne-line">' + B('insertDateTime','bi bi-calendar-event',_('insertDateTime','Insert date/time')) + B('insertHorizontalRule','bi bi-dash-lg',_('horizontalLine','Horizontal rule')) + '</div>' +
            '</div>'
        ]) +
        G(_('grpTemplates','Templates'), [
        /* Templates — dropdown portal, see _wireToolbar. */
        '<div class="lne-templates-row">' +
        '<span class="lne-tpl-label">' + _('tplTemplates','Templates') + ':</span>' +
        '<button class="lne-btn lne-tpl-toggle" type="button" aria-haspopup="true" aria-expanded="false" title="' + _('tplTemplates','Templates') + '"><i class="bi bi-collection"></i><span class="lne-btn-label">' + _('tplTemplates','Templates') + '</span><i class="bi bi-chevron-down lne-tpl-toggle-caret"></i></button>' +
        '<div class="lne-tpl-menu">' +

        /* Business */
        '<span class="lne-tpl-group-label"><i class="bi bi-briefcase"></i><span class="lne-tpl-group-text">' + _('tplGroupBusiness','Business') + '</span></span>' +
        '<button class="lne-btn lne-tpl-btn" data-cmd="tplMeeting"       title="' + _('tplMeeting','Meeting notes') + '"><i class="bi bi-people"></i><span class="lne-btn-label">' + _('tplMeeting','Meeting') + '</span></button>' +
        '<button class="lne-btn lne-tpl-btn" data-cmd="tplProject"       title="' + _('tplProject','Project plan') + '"><i class="bi bi-kanban"></i><span class="lne-btn-label">' + _('tplProject','Project') + '</span></button>' +
        '<button class="lne-btn lne-tpl-btn" data-cmd="tplReport"        title="' + _('tplReport','Status report') + '"><i class="bi bi-file-earmark-bar-graph"></i><span class="lne-btn-label">' + _('tplReport','Report') + '</span></button>' +
        '<button class="lne-btn lne-tpl-btn" data-cmd="tplBrainstorm"    title="' + _('tplBrainstorm','Brainstorm') + '"><i class="bi bi-lightbulb"></i><span class="lne-btn-label">' + _('tplBrainstorm','Ideas') + '</span></button>' +
        '<div class="lne-sep"></div>' +

        /* Study */
        '<span class="lne-tpl-group-label"><i class="bi bi-mortarboard"></i><span class="lne-tpl-group-text">' + _('tplGroupStudy','Study') + '</span></span>' +
        '<button class="lne-btn lne-tpl-btn" data-cmd="tplLecture"       title="' + _('tplLecture','Lecture notes') + '"><i class="bi bi-journal-text"></i><span class="lne-btn-label">' + _('tplLecture','Lecture') + '</span></button>' +
        '<button class="lne-btn lne-tpl-btn" data-cmd="tplFlashcard"     title="' + _('tplFlashcard','Flashcard') + '"><i class="bi bi-card-text"></i><span class="lne-btn-label">' + _('tplFlashcard','Flashcard') + '</span></button>' +
        '<button class="lne-btn lne-tpl-btn" data-cmd="tplResearch"      title="' + _('tplResearch','Research notes') + '"><i class="bi bi-search-heart"></i><span class="lne-btn-label">' + _('tplResearch','Research') + '</span></button>' +
        '<div class="lne-sep"></div>' +

        /* Planning */
        '<span class="lne-tpl-group-label"><i class="bi bi-calendar3"></i><span class="lne-tpl-group-text">' + _('tplGroupPlanning','Planning') + '</span></span>' +
        '<button class="lne-btn lne-tpl-btn" data-cmd="tplDaily"         title="' + _('tplDaily','Daily planner') + '"><i class="bi bi-sun"></i><span class="lne-btn-label">' + _('tplDaily','Daily') + '</span></button>' +
        '<button class="lne-btn lne-tpl-btn" data-cmd="tplWeekly"        title="' + _('tplWeekly','Weekly review') + '"><i class="bi bi-calendar-week"></i><span class="lne-btn-label">' + _('tplWeekly','Weekly') + '</span></button>' +
        '<button class="lne-btn lne-tpl-btn" data-cmd="tplGoals"         title="' + _('tplGoals','Goals & OKR') + '"><i class="bi bi-trophy"></i><span class="lne-btn-label">' + _('tplGoals','Goals') + '</span></button>' +
        '<button class="lne-btn lne-tpl-btn" data-cmd="tplHabit"         title="' + _('tplHabit','Habit tracker') + '"><i class="bi bi-check2-all"></i><span class="lne-btn-label">' + _('tplHabit','Habits') + '</span></button>' +
        '<div class="lne-sep"></div>' +

        /* Custom (user-created) */
        '<span class="lne-tpl-group-label"><i class="bi bi-bookmark-star"></i><span class="lne-tpl-group-text">' + _('tplGroupCustom','My') + '</span></span>' +
        '<button class="lne-btn lne-tpl-btn lne-tpl-btn-custom" data-cmd="tplCustomManage" title="' + _('tplCustomManage','My templates') + '"><i class="bi bi-collection"></i><span class="lne-btn-label">' + _('tplCustom','My') + '</span><span class="lne-tpl-count" style="display:none">0</span></button>' +
        '</div>' +
        '</div>'
        ], 'lne-grp-tpl') +
        '</div>' +

        /* ═══════════ VIEW ═══════════ */
        '<div class="lne-toolbar-row lne-panel" data-tab="view" role="tabpanel">' +
        G(_('grpShow','Show'), [
            BL('showBlocks','bi bi-layout-text-window',_('showBlocks','Show blocks'),_('blocks','Blocks')) +
            BL('wordCount','bi bi-bar-chart-line',_('wordCount','Word count'),_('wordCountShort','Word count')) +
            BL('viewSource','bi bi-braces',_('viewSource','HTML source'),_('source','Source'))
        ]) +
        G(_('grpFocus','Window'), [
            BL('focusMode','bi bi-eye',_('focusMode','Focus mode'),_('focus','Focus'),'F12') +
            BL('fullscreen','bi bi-fullscreen',_('fullscreen','Fullscreen'),_('fullscreenShort','Full screen'),'F11') +
            BL('shortcutsHelp','bi bi-keyboard',_('shortcutsHelp','Keyboard shortcuts'),_('shortcutsShort','Shortcuts'),'Ctrl+/')
        ]) +
        G(_('grpDefaults','Defaults'), [
            BL('docDefaults','bi bi-sliders',_('docDefaults','Document defaults'),_('docDefaultsShort','Defaults')) +
            BL('smartTypo','bi bi-quote',_('smartTypoTip','Smart typography: -- → —, ... → …, (c) → ©, quotes'),_('smartTypoShort','Typography'))
        ]) +
        '</div>';

        // Extension point (localnoteseditor/office-ext.js): extra ribbon tabs/groups. Must run before wiring.
        if (typeof LocalNotesEditor.extendRibbon === 'function') { try { LocalNotesEditor.extendRibbon(this); } catch (e) { console.error('extendRibbon failed', e); } }
        this._colorBars();
        this._wireToolbar();
        this._wireRibbon();
        this._syncTypoBtn();
        this._initTooltips();
    }

    _colorBars() {
        var fg = this.toolbar ? this.toolbar.querySelector('.lne-cbar-fg') : null;
        var bg = this.toolbar ? this.toolbar.querySelector('.lne-cbar-bg') : null;
        if (fg) fg.style.background = this._foreColor;
        if (bg) {
            bg.style.background = this._hiliteColor;
            bg.style.border = (this._hiliteColor && this._hiliteColor !== 'transparent' && this._hiliteColor !== 'rgba(0, 0, 0, 0)') ? '' : '1px dashed var(--border-color, #444)';
        }
        // Sync caret color with current text color
        if (this.ed) this.ed.style.caretColor = this._foreColor;
    }

    _wireToolbar() {
        var self = this;
        // Buttons
        this.toolbar.querySelectorAll('.lne-btn[data-cmd]').forEach(function(btn) {
            btn.addEventListener('mousedown', function(e) { e.preventDefault(); self._saveRange(); });
            btn.addEventListener('click', function(e) {
                e.preventDefault();
                self._exec(btn.dataset.cmd, btn);
            });
        });
        // Selects
        var selH = this.toolbar.querySelector('.lne-sel-heading');
        var selF = this.toolbar.querySelector('.lne-sel-font');
        var selS = this.toolbar.querySelector('.lne-sel-size');
        if (selH) { selH.addEventListener('mousedown', function() { self._saveRange(); }); selH.addEventListener('change', function(e) { if (!e.target.value) return; self._restoreRange(); self._saveSnap(); document.execCommand('formatBlock', false, e.target.value); e.target.value = ''; self._syncState(); }); }
        if (selF) { selF.addEventListener('mousedown', function() { self._saveRange(); }); selF.addEventListener('change', function(e) { if (!e.target.value) return; self._restoreRange(); self._expandWordIfCollapsed(); self._saveSnap(); document.execCommand('fontName', false, e.target.value); e.target.value = ''; self._syncState(); var isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0); if (!isTouch) self.ed.focus(); }); }
        if (selS) { selS.addEventListener('mousedown', function() { self._saveRange(); }); selS.addEventListener('change', function(e) { if (!e.target.value) return; self._restoreRange(); self._applySize(e.target.value + 'px'); e.target.value = ''; var isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0); if (!isTouch) self.ed.focus(); }); }

        // Templates dropdown. Rendered as a "portal" — moved to
        // document.body and positioned with `position:fixed` computed from
        // the toggle button's own screen position — instead of staying
        // nested inside the toolbar. The editor wrapper clips overflow for
        // its rounded corners, and note-editing runs inside a modal with
        // its own stacking context, so a dropdown left in place would get
        // clipped or painted behind the modal; moving it to <body> with a
        // very high z-index sidesteps both problems entirely.
        var tplToggle = this.toolbar.querySelector('.lne-tpl-toggle');
        var tplMenu = this.toolbar.querySelector('.lne-tpl-menu');
        if (tplToggle && tplMenu) {
            var positionTplMenu = function() {
                var r = tplToggle.getBoundingClientRect();
                var margin = 8;
                var width = Math.min(320, window.innerWidth - margin * 2);
                var left = r.left;
                if (left + width > window.innerWidth - margin) left = window.innerWidth - margin - width;
                if (left < margin) left = margin;
                var maxHeight = Math.min(420, window.innerHeight * 0.6);
                var top = r.bottom + 6;
                if (top + maxHeight > window.innerHeight - margin) {
                    // Not enough room below the button — open upward instead.
                    top = Math.max(margin, r.top - 6 - maxHeight);
                }
                tplMenu.style.left = left + 'px';
                tplMenu.style.top = top + 'px';
                tplMenu.style.width = width + 'px';
                tplMenu.style.maxHeight = maxHeight + 'px';
            };
            var closeTplMenu = function() {
                tplMenu.classList.remove('open');
                tplToggle.setAttribute('aria-expanded', 'false');
            };
            var openTplMenu = function() {
                if (tplMenu.parentNode !== document.body) document.body.appendChild(tplMenu);
                positionTplMenu();
                tplMenu.classList.add('open');
                tplToggle.setAttribute('aria-expanded', 'true');
            };
            tplToggle.addEventListener('click', function(e) {
                e.preventDefault();
                e.stopPropagation();
                if (tplMenu.classList.contains('open')) closeTplMenu();
                else openTplMenu();
            });
            // Close once an actual template button inside is clicked, so the
            // panel doesn't linger open over the freshly-inserted content.
            tplMenu.addEventListener('click', function(e) {
                if (e.target.closest('.lne-tpl-btn')) closeTplMenu();
            });
            document.addEventListener('click', function(e) {
                if (!tplMenu.classList.contains('open')) return;
                if (tplMenu.contains(e.target) || tplToggle.contains(e.target)) return;
                closeTplMenu();
            });
            document.addEventListener('keydown', function(e) {
                if (e.key === 'Escape' && tplMenu.classList.contains('open')) closeTplMenu();
            });
            window.addEventListener('resize', function() {
                if (tplMenu.classList.contains('open')) positionTplMenu();
            });
            window.addEventListener('scroll', function() {
                if (tplMenu.classList.contains('open')) positionTplMenu();
            }, true);
        }
    }

    // ── Custom tooltips ──────────────────────────────────────────────────
    // Native `title` tooltips are slow to appear, unstyled, and get
    // clipped by the wrapper's rounded-corner overflow:hidden. Replaced
    // here with a small floating card that also surfaces the button's
    // keyboard shortcut (data-shortcut) as its own key badge, so hovering
    // any toolbar control is itself a way to discover its shortcut instead
    // of needing to open the separate reference panel (_modalShortcuts).
    _initTooltips() {
        // Move the label into data-lne-tip + aria-label and drop `title`,
        // so the browser's own native tooltip never fires alongside ours.
        this.toolbar.querySelectorAll('[title]').forEach(function(el) {
            var label = el.getAttribute('title');
            if (!label) return;
            el.setAttribute('data-lne-tip', label);
            if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', label);
            el.removeAttribute('title');
        });
        LocalNotesEditor._initGlobalTooltip();
    }

    // One shared tooltip + one shared set of document-level listeners for
    // every editor instance on the page — cheaper than per-instance
    // listeners, and correct for elements (like the templates menu) that
    // get reparented to document.body after the toolbar builds them.
    static _initGlobalTooltip() {
        if (window.__lneTooltipInit) return;
        window.__lneTooltipInit = true;

        // Hover-capable, fine-pointer devices only. On touch, tapping a
        // toolbar button should just run the command — a tooltip with
        // nothing to dismiss it would just linger in the way.
        var canHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
        if (!canHover) return;

        var tip = null, showTimer = null, target = null;
        var MARGIN = 8;

        var ensureTip = function() {
            if (tip) return tip;
            tip = document.createElement('div');
            tip.className = 'lne-tooltip';
            tip.setAttribute('role', 'tooltip');
            document.body.appendChild(tip);
            return tip;
        };

        var place = function(el) {
            var t = ensureTip();
            var r = el.getBoundingClientRect();
            var tr = t.getBoundingClientRect();
            var left = r.left + r.width / 2 - tr.width / 2;
            left = Math.max(MARGIN, Math.min(left, window.innerWidth - tr.width - MARGIN));
            var top = r.top - tr.height - 9;
            var below = false;
            if (top < MARGIN) { top = r.bottom + 9; below = true; }
            t.style.left = left + 'px';
            t.style.top = top + 'px';
            t.classList.toggle('lne-tooltip-below', below);
        };

        var hide = function() {
            clearTimeout(showTimer);
            showTimer = null;
            target = null;
            if (tip) tip.classList.remove('lne-tooltip-visible');
        };

        var show = function(el, delay) {
            clearTimeout(showTimer);
            target = el;
            showTimer = setTimeout(function() {
                if (target !== el || !document.body.contains(el)) return;
                var label = el.getAttribute('data-lne-tip');
                if (!label) return;
                var shortcut = el.getAttribute('data-shortcut');
                var t = ensureTip();
                t.innerHTML = '<span class="lne-tooltip-label">' + label + '</span>' +
                    (shortcut ? '<span class="lne-tooltip-keys">' + shortcut.split('+').map(function(k) {
                        return '<kbd>' + k + '</kbd>';
                    }).join('<i class="lne-tooltip-plus">+</i>') + '</span>' : '');
                t.classList.add('lne-tooltip-visible');
                place(el);
            }, delay);
        };

        document.addEventListener('mouseover', function(e) {
            var el = e.target.closest('[data-lne-tip]');
            if (!el || el === target) return;
            show(el, 450);
        });
        document.addEventListener('mouseout', function(e) {
            var el = e.target.closest('[data-lne-tip]');
            if (!el) return;
            var to = e.relatedTarget;
            if (to && el.contains(to)) return;
            hide();
        });
        document.addEventListener('focusin', function(e) {
            var el = e.target.closest('[data-lne-tip]');
            if (el) show(el, 100);
        });
        document.addEventListener('focusout', function(e) {
            if (e.target.closest('[data-lne-tip]')) hide();
        });
        document.addEventListener('mousedown', hide, true);
        window.addEventListener('scroll', hide, true);
        window.addEventListener('resize', hide);
        document.addEventListener('keydown', function(e) { if (e.key === 'Escape') hide(); });
    }

    _exec(cmd, btn) {
        this._restoreRange();
        if (cmd.indexOf('style_') === 0) { this._applyBlockStyle(cmd.slice(6)); var _t = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0); if (!_t) this.ed.focus(); return; }
        // Commands registered by extensions (office-ext.js): File / Layout / References / Review …
        if (LocalNotesEditor.extCommands && LocalNotesEditor.extCommands[cmd]) { LocalNotesEditor.extCommands[cmd].call(this, btn); var _s2 = this; setTimeout(function() { try { _s2._syncState(); } catch (e) {} }, 0); return; }
        // Commands that open a modal — don't refocus editor after
        var modalCmds = {
            insertLink:        function() { this._modalLink(); },
            insertImage:       function() { this._modalImage(); },
            insertVideo:       function() { this._modalVideo(); },
            insertTable:       function() { this._modalTable(); },
            insertEmoji:       function() { this._modalEmoji(); },
            insertSpecialChar: function() { this._modalSpecialChars(); },
            findReplace:       function() { this._toggleFindBar(); },
            wordCount:         function() { this._modalWordCount(); },
            viewSource:        function() { this._modalSourceView(); },
            insertFormula:     function() { this._modalFormula(); },
            insertDrawing:     function() { this._modalDrawing(); },
            shortcutsHelp:     function() { this._modalShortcuts(); },
            tplCustomManage:   function() { this._modalCustomTemplates(); },
            foreColor:         function() {
                if (this._selectionInChecklist()) return;
                this._expandWordIfCollapsed();
                this._modalColor('foreColor', btn);
            },
            hiliteColor:       function() {
                if (this._selectionInChecklist()) return;
                this._expandWordIfCollapsed();
                this._modalColor('hiliteColor', btn);
            }
        };
        if (modalCmds[cmd]) { modalCmds[cmd].call(this); return; }
        // Non-modal commands
        var map = {
            undo:             function() { this.undo(); },
            redo:             function() { this.redo(); },
            insertChecklist:  function() { this._insertChecklist(); },
            formatPainter:    function() { this._toggleFormatPainter(btn); },
            growFont:         function() { this._stepFontSize(1); },
            shrinkFont:       function() { this._stepFontSize(-1); },
            changeCase:       function() { this._menuCase(btn); },
            lineSpacing:      function() { this._menuLineSpacing(btn); },
            docDefaults:      function() { this._modalDefaults(); },
            smartTypo:        function() { this._toggleSmartTypo(); },
            selectAll:        function() { this.ed.focus(); document.execCommand('selectAll'); this._saveRange(); this._syncState(); },
            insertWikiLink:   function() { this._triggerWikiLinkPopup(); },
            insertCode:       function() { this._insertCodeBlock(); },
            insertBlockquote: function() { this._insertBlockquote(); },
            insertCallout:    function() { this._insertCallout('note'); },
            insertDateTime:   function() { this._insertDateTime(); },
            showBlocks:       function() { this._toggleShowBlocks(); },
            focusMode:        function() { this._toggleFocusMode(); },
            fullscreen:       function() { this._toggleFullscreen(); },
            tplMeeting:       function() { this._insertTemplate('meeting'); },
            tplProject:       function() { this._insertTemplate('project'); },
            tplReport:        function() { this._insertTemplate('report'); },
            tplBrainstorm:    function() { this._insertTemplate('brainstorm'); },
            tplLecture:       function() { this._insertTemplate('lecture'); },
            tplFlashcard:     function() { this._insertTemplate('flashcard'); },
            tplResearch:      function() { this._insertTemplate('research'); },
            tplDaily:         function() { this._insertTemplate('daily'); },
            tplWeekly:        function() { this._insertTemplate('weekly'); },
            tplGoals:         function() { this._insertTemplate('goals'); },
            tplHabit:         function() { this._insertTemplate('habit'); }
        };
        if (map[cmd]) {
            map[cmd].call(this);
            // refresh toggle-button highlighting after custom commands too (they used to return before _syncState)
            var _self = this; setTimeout(function() { try { _self._syncState(); } catch (e) {} }, 0);
            return;
        }

        // Inline formatting commands — expand to word if cursor is collapsed
        var inlineFmtCmds = {
            bold:1, italic:1, underline:1, strikeThrough:1,
            superscript:1, subscript:1, removeFormat:1
        };
        if (inlineFmtCmds[cmd]) {
            this._expandWordIfCollapsed();
        }

        this._saveSnap();
        document.execCommand(cmd, false, null);
        this._syncState();
        // On touch devices don't refocus — avoids keyboard popping up
        var isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
        if (!isTouchDevice) this.ed.focus();
    }

    /**
     * If the current selection is collapsed (cursor, no text selected),
     * expand it to cover the whole word under the cursor.
     * This makes bold/italic/etc work on a single click inside a word.
     */
    _expandWordIfCollapsed() {
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        var range = sel.getRangeAt(0);
        if (!range.collapsed) return; // already has selection — leave it

        var node = range.startContainer;
        if (node.nodeType !== 3) return; // not a text node — nothing to expand
        if (!this.ed.contains(node)) return;

        var text = node.textContent;
        var offset = range.startOffset;

        // Find word boundaries — include letters, digits, underscores, hyphens
        var wordRe = /[\w\u00C0-\u024F\u0400-\u04FF-]/;
        var start = offset;
        var end   = offset;

        // Walk left
        while (start > 0 && wordRe.test(text[start - 1])) start--;
        // Walk right
        while (end < text.length && wordRe.test(text[end])) end++;

        if (start === end) return; // cursor not on a word character

        var wordRange = document.createRange();
        wordRange.setStart(node, start);
        wordRange.setEnd(node, end);
        sel.removeAllRanges();
        sel.addRange(wordRange);
        // Keep _range in sync so _restoreRange works after modal closes
        this._range = wordRange.cloneRange();
    }

    // ── State sync ───────────────────────────────────────────────────────

    _syncState() {
        if (!this.toolbar) return;
        var self = this;
        var fmt = ['bold','italic','underline','strikeThrough','superscript','subscript',
                   'insertUnorderedList','insertOrderedList',
                   'justifyLeft','justifyCenter','justifyRight','justifyFull'];
        fmt.forEach(function(cmd) {
            var btn = self.toolbar.querySelector('[data-cmd="' + cmd + '"]');
            if (btn) { try { btn.classList.toggle('active', document.queryCommandState(cmd)); } catch(e){} }
        });
        // Heading
        var sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
            var node = sel.anchorNode;
            if (node && node.nodeType === 3) node = node.parentNode;
            // block element
            var blockTags = 'P,H1,H2,H3,H4,H5,H6,PRE,BLOCKQUOTE,DIV'.split(',');
            var headingSel = self.toolbar.querySelector('.lne-sel-heading');
            if (headingSel) {
                var cur = node;
                while (cur && cur !== self.ed) {
                    if (blockTags.indexOf(cur.tagName) !== -1) { headingSel.value = cur.tagName.toLowerCase(); break; }
                    cur = cur.parentNode;
                }
            }
            // Style gallery (Normal / Heading 1 / ...) mirrors the current block
            var galTag = headingSel ? headingSel.value : '';
            if (galTag === 'div') galTag = 'p';
            self.toolbar.querySelectorAll('.lne-style-tile').forEach(function(t) { t.classList.toggle('active', t.dataset.block === galTag); });
            // Font / size from computed
            if (node && node.nodeType === 1) {
                var cs = window.getComputedStyle(node);
                var fSel = self.toolbar.querySelector('.lne-sel-font');
                if (fSel) {
                    var fam = cs.fontFamily.split(',')[0].replace(/['"]/g,'').trim();
                    var matched = false;
                    for (var i = 0; i < fSel.options.length; i++) {
                        var ov = fSel.options[i].value.split(',')[0].replace(/['"]/g,'').trim();
                        if (ov.toLowerCase() === fam.toLowerCase()) { fSel.value = fSel.options[i].value; matched = true; break; }
                    }
                    if (!matched) fSel.value = '';
                }
                var sSel = self.toolbar.querySelector('.lne-sel-size');
                if (sSel) {
                    var px = parseInt(cs.fontSize);
                    var sMatched = false;
                    for (var i = 0; i < sSel.options.length; i++) {
                        if (parseInt(sSel.options[i].value) === px) { sSel.value = sSel.options[i].value; sMatched = true; break; }
                    }
                    if (!sMatched) sSel.value = '';
                }
            }

            // Sync color bars — always, regardless of node type
            var fgBar = self.toolbar.querySelector('.lne-cbar-fg');
            var bgBar = self.toolbar.querySelector('.lne-cbar-bg');
            var colorNode = node;
            var foundFg = null, foundBg = null;
            while (colorNode && colorNode !== self.ed) {
                if (colorNode.style) {
                    if (colorNode.style.color && !foundFg) foundFg = colorNode.style.color;
                    var bc = colorNode.style.backgroundColor;
                    if (bc && bc !== 'rgba(0, 0, 0, 0)' && bc !== 'transparent' && !foundBg) foundBg = bc;
                }
                // <font color="..."> fallback (some browsers use this)
                if (!foundFg && colorNode.tagName === 'FONT' && colorNode.getAttribute('color')) {
                    foundFg = colorNode.getAttribute('color');
                }
                colorNode = colorNode.parentNode;
            }
            // If still no explicit color found, use getComputedStyle on the node
            if (!foundFg && node && node.nodeType === 1) {
                var cs2 = window.getComputedStyle(node);
                var cc = cs2.color;
                // Only use if it differs from the editor's default text color
                var edCs = window.getComputedStyle(self.ed);
                if (cc && cc !== edCs.color) foundFg = cc;
            }
            var defaultFg = getComputedStyle(document.documentElement).getPropertyValue('--text-color').trim() || '#e0e0e0';
            if (fgBar) fgBar.style.background = foundFg || defaultFg;
            if (bgBar) {
                bgBar.style.background = foundBg || 'transparent';
                bgBar.style.border = foundBg ? '' : '1px dashed var(--border-color, #444)';
            }
            // Update caret color to match current text color
            if (self.ed) self.ed.style.caretColor = foundFg || defaultFg;
        }
        this._updateStatusbar();
    }

    // ── Range ────────────────────────────────────────────────────────────

    _saveRange() {
        var sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && this.ed.contains(sel.anchorNode))
            this._range = sel.getRangeAt(0).cloneRange();
    }

    _restoreRange() {
        if (!this._range) return;
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(this._range);
    }

    _insertNode(node) {
        this._restoreRange();
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) { this.ed.appendChild(node); return; }
        var r = sel.getRangeAt(0);
        r.deleteContents(); r.insertNode(node);
        r.setStartAfter(node); r.collapse(true);
        sel.removeAllRanges(); sel.addRange(r);
    }

    /* Insert a block-level element AFTER the current block (not inside <p>) */
    _insertBlockNode(node, focusInside) {
        this._restoreRange();
        var sel = window.getSelection();
        // Find direct child of editor that contains the cursor
        var anchor = sel && sel.anchorNode;
        if (anchor && anchor.nodeType === 3) anchor = anchor.parentNode;
        var blockEl = anchor;
        while (blockEl && blockEl.parentNode !== this.ed) {
            blockEl = blockEl.parentNode;
        }

        if (blockEl && blockEl !== this.ed) {
            this.ed.insertBefore(node, blockEl.nextSibling);
        } else {
            this.ed.appendChild(node);
        }

        // Add empty paragraph after the block for continued typing
        var p = document.createElement('p');
        p.innerHTML = '<br>';
        this.ed.insertBefore(p, node.nextSibling);

        // Focus: if focusInside is a specific element, use it;
        // otherwise look for first contenteditable inside the node
        var target = focusInside || node.querySelector('[contenteditable]');
        if (target) {
            target.focus();
            // Place cursor at start of the target
            var r = document.createRange();
            r.setStart(target, 0);
            r.collapse(true);
            sel.removeAllRanges();
            sel.addRange(r);
        }

        // The block was added by direct DOM insertion, which fires no `input`
        // event — so nothing recorded the state *with* the block. The undo
        // stack's top must always equal the current content; without this
        // snapshot Undo skipped one step (removing the block AND the last
        // typed character) and Redo had nothing to restore it from.
        this._saveSnap();
    }

    // Guarantees the user can always click / arrow-key / Enter their way to a
    // new line after a "special" block. Plain <p>/<div>/<li>/<h1-6> are all
    // normal parts of the same editing host, so the browser can always
    // synthesize a line after them — but a video embed is
    // contenteditable="false" (the caret can never enter it), and code
    // blocks / callouts / tables are nested contenteditable "islands", so
    // Enter inside them only adds lines *within* that island, never escapes
    // it. Without a real block after them, a note whose last saved element
    // is one of these leaves the cursor with nowhere to go. This is the fix
    // for "нельзя перенести курсор из блоков на новую строку": it runs after
    // every content load/insert (_initAll), not on every keystroke, so old
    // notes saved before this fix get healed the moment they're reopened.
    _ensureBlockSpacing() {
        var self = this;
        var isSpecial = function(el) {
            if (!el || el.nodeType !== 1) return false;
            if (el.classList && (
                el.classList.contains('lne-video-wrapper') ||
                el.classList.contains('video-embed-wrapper') ||
                el.classList.contains('lne-code-wrapper') ||
                el.classList.contains('lne-callout') ||
                el.classList.contains('table-responsive')
            )) return true;
            return el.tagName === 'TABLE' || el.tagName === 'HR' || el.tagName === 'BLOCKQUOTE';
        };
        Array.prototype.slice.call(this.ed.children).forEach(function(el) {
            if (!isSpecial(el)) return;
            var next = el.nextElementSibling;
            if (!next || isSpecial(next)) {
                var p = document.createElement('p');
                p.innerHTML = '<br>';
                self.ed.insertBefore(p, next || null);
            }
        });
        this._ensureFormulaCaretSpacing();
    }

    // A formula chip (.lne-formula-wrap) is contenteditable="false" — same
    // deal as the video/code/table blocks above, but inline: it sits inside
    // an ordinary <p>. If it's the *only* thing in that paragraph (typically
    // a note whose entire content is one formula), there is no text node or
    // <br> left for the caret to land on, so the user can't click into the
    // note, press Enter, or start a new line at all. Give every formula-only
    // paragraph a real caret slot. Runs from _ensureBlockSpacing, so it heals
    // old notes on load and runs right after every fresh insert.
    _ensureFormulaCaretSpacing() {
        this.ed.querySelectorAll('.lne-formula-wrap').forEach(function(wrap) {
            var parent = wrap.parentNode;
            if (!parent) return;
            var hasCaretSpot = false;
            Array.prototype.forEach.call(parent.childNodes, function(n) {
                if (n === wrap) return;
                if (n.nodeType === 3 && n.textContent.length) hasCaretSpot = true;
                if (n.nodeType === 1 && n.tagName === 'BR') hasCaretSpot = true;
                if (n.nodeType === 1 && n.getAttribute && n.getAttribute('contenteditable') !== 'false') hasCaretSpot = true;
            });
            if (!hasCaretSpot) parent.insertBefore(document.createElement('br'), wrap.nextSibling);
        });
    }

    // Pulls a caret that ended up inside a formula chip's MathML back out
    // to just before/after the chip. See the mousedown/click and ArrowLeft/
    // Right/Up/Down handling above for where this gets called from.
    _escapeFormulaCaret(dir) {
        var sel = window.getSelection();
        if (!sel || !sel.rangeCount || !sel.isCollapsed) return false;
        var node = sel.anchorNode;
        if (!node) return false;
        var el = node.nodeType === 1 ? node : node.parentNode;
        var wrap = el && el.closest ? el.closest('.lne-formula-wrap') : null;
        if (!wrap || !this.ed.contains(wrap)) return false;
        var r = document.createRange();
        if (dir === 'before') r.setStartBefore(wrap); else r.setStartAfter(wrap);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
        return true;
    }

    _insertHTML(html) {
        this._saveSnap();
        this._restoreRange();
        // execCommand strips iframes — use direct DOM insertion when html contains iframe/video
        if (/<iframe|<video|lne-drawing/i.test(html)) {
            var sel = window.getSelection();
            if (sel && sel.rangeCount) {
                var range = sel.getRangeAt(0);
                range.deleteContents();
                var tmp = document.createElement('div');
                tmp.innerHTML = html;
                var frag = document.createDocumentFragment();
                while (tmp.firstChild) frag.appendChild(tmp.firstChild);
                range.insertNode(frag);
                range.collapse(false);
                sel.removeAllRanges();
                sel.addRange(range);
            } else {
                this.ed.insertAdjacentHTML('beforeend', html);
            }
        } else {
            document.execCommand('insertHTML', false, html);
        }
        // Any inserted HTML may contain checklists, code blocks, tables or
        // media that need their interactive behaviour (and visual state —
        // checked boxes, opts button, etc.) wired up immediately. Without
        // this, e.g. a checklist pasted from a template renders "dead"
        // until the note is reopened/edited and setContent() runs _initAll()
        // on its own. _initChecklists/_initCodeBlocks are idempotent
        // (guarded by dataset flags), so calling this on every insert is safe.
        this._initAll();
        this._syncState();
    }

    // ── Undo/Redo ────────────────────────────────────────────────────────

    // Браузер теряет src у iframe при innerHTML сериализации — сохраняем в data-src
    //
    // `full` (default false) forces every element to be synced even if it's
    // currently focused — used by getContent() so the note is never saved
    // without whatever's still being typed. The default (false) path, used on
    // every keystroke via _saveSnap(), deliberately SKIPS the focused cl-text
    // input and skips no-op writes: on mobile, calling setAttribute('value', …)
    // on an <input> the user is actively typing into can collapse its caret to
    // the end, and doing 5+ querySelectorAll + N DOM writes on every single
    // keystroke (including ones that changed nothing) is what caused the
    // visible flicker on longer/checklist-heavy (template) notes. The skipped
    // input's attribute is instead synced on its own 'blur' and by this same
    // method with full=true when the note is actually saved.
    _snapEncode(full) {
        var active = full ? null : document.activeElement;
        this.ed.querySelectorAll('iframe').forEach(function(f) {
            if (f.src && f.src !== 'about:blank' && f.getAttribute('data-src') !== f.src) {
                f.setAttribute('data-src', f.src);
            }
        });
        // Sync cl-text input values to HTML attribute so innerHTML captures them
        this.ed.querySelectorAll('.cl-item .cl-text').forEach(function(inp) {
            if (inp === active) return;
            if (inp.getAttribute('value') !== inp.value) inp.setAttribute('value', inp.value);
        });
        // Sync cl-cb checked state to attribute
        this.ed.querySelectorAll('.cl-item .cl-cb').forEach(function(cb) {
            var want = cb.checked ? 'true' : 'false';
            if (cb.getAttribute('data-checked') !== want) cb.setAttribute('data-checked', want);
            if (cb.checked) { if (!cb.hasAttribute('checked')) cb.setAttribute('checked', ''); }
            else { if (cb.hasAttribute('checked')) cb.removeAttribute('checked'); }
        });
    }

    // Clean HTML for persistence — strips runtime-only attributes and UI elements
    _cleanForSave(html) {
        var d = document.createElement('div');
        d.innerHTML = html;
        d.querySelectorAll('.cl-item').forEach(function(item) {
            item.removeAttribute('data-cl-bound');
        });
        d.querySelectorAll('.cl-opts-btn').forEach(function(btn) {
            btn.remove();
        });
        // "Show blocks" debug labels (see _toggleShowBlocks) are purely a
        // live editing aid — never persist them into saved note HTML.
        d.querySelectorAll('[data-lne-tag]').forEach(function(el) {
            el.removeAttribute('data-lne-tag');
        });
        // Remove zero-width space spans left by old collapsed font-size logic
        d.querySelectorAll('span[style]').forEach(function(sp) {
            if (sp.textContent === '\u200B' || sp.innerHTML === '\u200B') sp.remove();
        });
        // Persist target="_blank" so it survives DOMPurify on next load
        d.querySelectorAll('a[href]').forEach(function(a) {
            if (!a.getAttribute('target')) a.setAttribute('target', '_blank');
            if (!a.getAttribute('rel')) a.setAttribute('rel', 'noopener');
        });
        return d.innerHTML;
    }
    _snapDecode(container) {
        (container || this.ed).querySelectorAll('iframe[data-src]').forEach(function(f) {
            f.src = f.getAttribute('data-src');
        });
        // Restore table checkbox checked state from data-checked attribute
        (container || this.ed).querySelectorAll('input.tbl-cb[data-checked="1"]').forEach(function(cb) {
            cb.checked = true;
        });
        // Restore cl-text input values from HTML attribute
        (container || this.ed).querySelectorAll('.cl-item .cl-text').forEach(function(inp) {
            var v = inp.getAttribute('value');
            if (v !== null) inp.value = v;
        });
        // Clear bound flag so _initChecklists re-wires everything
        (container || this.ed).querySelectorAll('.cl-item[data-cl-bound]').forEach(function(item) {
            item.removeAttribute('data-cl-bound');
        });
    }

    _saveSnap() {
        if (this.isRec) return;
        this._snapEncode();
        var s = { c: this.ed.innerHTML, t: Date.now() };
        if (this.lastSnap && this.lastSnap.c === s.c) return;
        this.undoStack.push(s);
        if (this.undoStack.length > this.maxUndo) this.undoStack.shift();
        this.redoStack = []; this.lastSnap = s;
    }

    undo() {
        if (this.undoStack.length <= 1) return;
        this.isRec = true;
        this._snapEncode();
        this.redoStack.push({ c: this.ed.innerHTML, t: Date.now() });
        this.undoStack.pop();
        var p = this.undoStack[this.undoStack.length - 1];
        if (p) { this.ed.innerHTML = p.c; this._snapDecode(); this.lastSnap = p; }
        this.isRec = false; this._initAll(); this._syncState();
    }

    redo() {
        if (!this.redoStack.length) return;
        this.isRec = true;
        var s = this.redoStack.pop();
        this.undoStack.push(s); this.ed.innerHTML = s.c; this._snapDecode(); this.lastSnap = s;
        this.isRec = false; this._initAll(); this._syncState();
    }

    // ── Font size ────────────────────────────────────────────────────────

    _applySize(px) {
        this._saveSnap();
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        var r = sel.getRangeAt(0);

        if (r.collapsed) {
            // Try to expand to word first
            this._expandWordIfCollapsed();
            sel = window.getSelection();
            if (!sel || sel.rangeCount === 0) return;
            r = sel.getRangeAt(0);
        }

        // Still collapsed (cursor not on a word) — nothing to apply
        if (r.collapsed) return;

        // Размер применяется к КАЖДОМУ текстовому узлу выделения отдельно. Раньше выделение из нескольких абзацев
        // целиком оборачивалось в один <span> (с <h2>/<ul>/<p> внутри): такая «обёртка» — один блок выше листа,
        // разбивка на страницы не могла её разрезать, и текст налезал на щель между листами.
        var ed = this.ed, sc = r.startContainer, so = r.startOffset, ec = r.endContainer, eo = r.endOffset, nodes = [];
        var root = r.commonAncestorContainer;
        if (root.nodeType === 3) nodes.push(root);
        else {
            var tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), tn;
            while ((tn = tw.nextNode())) {
                if (!r.intersectsNode(tn)) continue;
                var pe = tn.parentElement;
                if (!pe || !ed.contains(pe) || (pe.closest && pe.closest('[contenteditable="false"]'))) continue;
                if (!tn.nodeValue.length || (!tn.nodeValue.trim() && tn !== sc && tn !== ec)) continue;   // пробелы между блоками
                nodes.push(tn);
            }
        }
        var spans = [];
        nodes.forEach(function (n) {
            var from = n === sc ? so : 0, to = n === ec ? eo : n.nodeValue.length;
            if (to <= from) return;
            var t = n;
            if (to < n.nodeValue.length) n.splitText(to);
            if (from > 0) t = n.splitText(from);
            var par = t.parentNode;
            if (par.nodeType === 1 && par.tagName === 'SPAN' && par.childNodes.length === 1 && par.style.fontSize && !par.className) { par.style.fontSize = px; spans.push(par); return; }
            var sp = document.createElement('span'); sp.style.fontSize = px;
            par.insertBefore(sp, t); sp.appendChild(t); spans.push(sp);
        });
        if (spans.length) {
            var nr = document.createRange();
            nr.setStartBefore(spans[0]); nr.setEndAfter(spans[spans.length - 1]);
            sel.removeAllRanges(); sel.addRange(nr);
        }
        this._syncState();
        this._notifyChange();   // размер меняет высоту строк: пересчёт листов, автосохранение, счётчики
    }

    // ── Ribbon (tabs, dropdown menus, zoom) ──────────────────────────────

    _wireRibbon() {
        var self = this;
        var tabs = this.toolbar.querySelectorAll('.lne-rtab');
        var panels = this.toolbar.querySelectorAll('.lne-panel');
        var show = function(name) {
            tabs.forEach(function(t) {
                var on = t.dataset.tab === name;
                t.classList.toggle('active', on);
                t.setAttribute('aria-selected', on ? 'true' : 'false');
                t.tabIndex = on ? 0 : -1;
            });
            panels.forEach(function(p) { p.classList.toggle('active', p.dataset.tab === name); });
        };
        tabs.forEach(function(t, i) {
            t.addEventListener('mousedown', function(e) { e.preventDefault(); self._saveRange(); });
            t.addEventListener('click', function() { show(t.dataset.tab); });
            t.addEventListener('keydown', function(e) {
                var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
                if (!d) return;
                e.preventDefault();
                var n = tabs[(i + d + tabs.length) % tabs.length];
                n.focus(); show(n.dataset.tab);
            });
        });
        show('home');
    }

    _wireZoom() {
        if (!this.statusbar) return;
        var self = this;
        var rng = this.statusbar.querySelector('.lne-zoom-range');
        var lbl = this.statusbar.querySelector('.lne-zoom-val');
        if (!rng || !lbl) return;
        var set = function(v) {
            v = Math.max(50, Math.min(200, Math.round(v / 10) * 10));
            rng.value = v; lbl.textContent = v + '%';
            self.ed.style.zoom = v === 100 ? '' : String(v / 100);
            self._zoom = v;
            LocalNotesEditor._setPrefs({ zoom: v === 100 ? null : v });
        };
        this._setZoom = set;
        var _zp = LocalNotesEditor._prefs().zoom;
        if (_zp) { rng.value = _zp; lbl.textContent = _zp + '%'; self.ed.style.zoom = String(_zp / 100); self._zoom = _zp; }
        // Clicking the grey canvas around the "paper" puts the caret at the end, like Word
        this.body.addEventListener('mousedown', function(e) {
            if (e.target !== self.body) return;
            e.preventDefault();
            self.ed.focus();
            var rg = document.createRange(); rg.selectNodeContents(self.ed); rg.collapse(false);
            var sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(rg);
            self._saveRange(); self._syncState();
        });
        rng.addEventListener('input', function() { set(+rng.value); });
        this.statusbar.querySelector('.lne-zoom-out').addEventListener('click', function() { set(+rng.value - 10); });
        this.statusbar.querySelector('.lne-zoom-in').addEventListener('click', function() { set(+rng.value + 10); });
        lbl.addEventListener('click', function() { set(100); });
        // Ctrl + wheel over the page zooms the document, like Office
        this.body.addEventListener('wheel', function(e) {
            if (!(e.ctrlKey || e.metaKey)) return;
            e.preventDefault();
            set(+rng.value + (e.deltaY < 0 ? 10 : -10));
        }, { passive: false });
    }

    /** Small dropdown anchored under a ribbon button. items: [{label,icon,action,active,hint}|'sep'] */
    _popMenu(anchor, items) {
        var self = this;
        // A second press on the same button closes its menu
        var sameButton = this._pop && this._pop.anchor === anchor;
        this._closePopMenu();
        if (sameButton) return;
        var m = document.createElement('div');
        m.className = 'lne-pop';
        m.setAttribute('role', 'menu');
        items.forEach(function(it) {
            if (it === 'sep') { var s = document.createElement('div'); s.className = 'lne-pop-sep'; m.appendChild(s); return; }
            if (it.heading) { var h = document.createElement('div'); h.className = 'lne-pop-head'; h.textContent = it.heading; m.appendChild(h); return; }
            var b = document.createElement('button');
            b.type = 'button'; b.className = 'lne-pop-item' + (it.active ? ' active' : '');
            b.setAttribute('role', 'menuitem');
            b.innerHTML = '<span class="lne-pop-ico">' + (it.icon ? '<i class="' + it.icon + '"></i>' : (it.active ? '<i class="bi bi-check2"></i>' : '')) + '</span>' +
                          '<span class="lne-pop-lbl"></span>' + (it.hint ? '<span class="lne-pop-hint"></span>' : '');
            b.querySelector('.lne-pop-lbl').textContent = it.label;
            if (it.hint) b.querySelector('.lne-pop-hint').textContent = it.hint;
            b.addEventListener('mousedown', function(e) { e.preventDefault(); });
            b.addEventListener('click', function(e) {
                e.preventDefault(); e.stopPropagation();
                self._closePopMenu();
                self._restoreRange();
                it.action.call(self);
                var isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
                if (!isTouch) self.ed.focus();
            });
            m.appendChild(b);
        });
        document.body.appendChild(m);
        var r = anchor.getBoundingClientRect();
        var w = m.offsetWidth, h = m.offsetHeight, mg = 8;
        var left = Math.min(Math.max(mg, r.left), window.innerWidth - w - mg);
        var top = r.bottom + 4;
        if (top + h > window.innerHeight - mg) top = Math.max(mg, r.top - 4 - h);
        m.style.left = left + 'px'; m.style.top = top + 'px';
        anchor.setAttribute('aria-expanded', 'true');
        this._pop = { el: m, anchor: anchor };
        var off = function(e) {
            if (m.contains(e.target) || anchor.contains(e.target)) return;
            self._closePopMenu();
        };
        var esc = function(e) { if (e.key === 'Escape') self._closePopMenu(); };
        setTimeout(function() { document.addEventListener('mousedown', off, true); document.addEventListener('keydown', esc, true); }, 0);
        this._pop.off = off; this._pop.esc = esc;
    }

    _closePopMenu() {
        var p = this._pop; if (!p) return;
        if (p.el.parentNode) p.el.parentNode.removeChild(p.el);
        if (p.anchor) p.anchor.setAttribute('aria-expanded', 'false');
        document.removeEventListener('mousedown', p.off, true);
        document.removeEventListener('keydown', p.esc, true);
        this._pop = null;
    }

    // ── Text formatting additions ────────────────────────────────────────

    /** Apply a block style (Normal / Heading / Quote) — clicking the active style resets to Normal. */
    _applyBlockStyle(tag) {
        this._saveSnap();
        var sel = window.getSelection();
        var cur = sel && sel.anchorNode;
        if (cur && cur.nodeType === 3) cur = cur.parentNode;
        while (cur && cur !== this.ed && !/^(P|H[1-6]|PRE|BLOCKQUOTE|DIV)$/.test(cur.tagName)) cur = cur.parentNode;
        var curTag = (cur && cur !== this.ed) ? cur.tagName.toLowerCase() : 'p';
        if (curTag === 'div') curTag = 'p';
        var target = (curTag === tag && tag !== 'p') ? 'p' : tag;
        document.execCommand('formatBlock', false, target);
        this._syncState();
        this._notifyChange();
    }

    _notifyChange() { this.ed.dispatchEvent(new Event('input', { bubbles: true })); }

    _selectionBlocks() {
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !this.ed.contains(sel.anchorNode)) return [];
        var r = sel.getRangeAt(0);
        var list = [];
        this.ed.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre').forEach(function(el) {
            if (!r.intersectsNode(el)) return;
            list.push(el);
        });
        if (!list.length) {
            var n = sel.anchorNode; if (n.nodeType === 3) n = n.parentNode;
            while (n && n.parentNode !== this.ed) n = n.parentNode;
            if (n && n !== this.ed && n.nodeType === 1) list.push(n);
        }
        // drop containers whose descendant block is also in the list (e.g. li containing blockquote)
        return list.filter(function(el) { return !list.some(function(o) { return o !== el && el.contains(o) && o.tagName !== 'LI'; }); });
    }

    _setLineSpacing(v) {
        this._saveSnap();
        var blocks = this._selectionBlocks();
        blocks.forEach(function(el) { if (v) el.style.lineHeight = v; else el.style.removeProperty('line-height'); if (!el.getAttribute('style')) el.removeAttribute('style'); });
        this._syncState(); this._notifyChange();
    }

    _setParaSpacing(side, em) {
        this._saveSnap();
        var prop = side === 'before' ? 'margin-top' : 'margin-bottom';
        this._selectionBlocks().forEach(function(el) {
            if (em === null) el.style.removeProperty(prop); else el.style.setProperty(prop, em + 'em');
            if (!el.getAttribute('style')) el.removeAttribute('style');
        });
        this._syncState(); this._notifyChange();
    }

    _menuLineSpacing(btn) {
        var self = this;
        var blocks = this._selectionBlocks();
        var cur = blocks.length ? (blocks[0].style.lineHeight || '') : '';
        var ls = function(v, label) { return { label: label || v, active: cur === v, action: function() { self._setLineSpacing(v); } }; };
        this._popMenu(btn, [
            { heading: this._('lineSpacingHead','Line spacing') },
            ls('1', '1.0'), ls('1.15', '1.15'), ls('1.5', '1.5'), ls('2', '2.0'), ls('2.5', '2.5'), ls('3', '3.0'),
            { label: this._('spacingDefault','Default'), active: cur === '', action: function() { self._setLineSpacing(''); } },
            'sep',
            { heading: this._('paraSpacingHead','Paragraph spacing') },
            { label: this._('spaceBefore','Add space before paragraph'), icon: 'bi bi-arrow-bar-up', action: function() { self._setParaSpacing('before', 0.9); } },
            { label: this._('removeSpaceBefore','Remove space before paragraph'), icon: 'bi bi-x', action: function() { self._setParaSpacing('before', 0); } },
            { label: this._('spaceAfter','Add space after paragraph'), icon: 'bi bi-arrow-bar-down', action: function() { self._setParaSpacing('after', 0.9); } },
            { label: this._('removeSpaceAfter','Remove space after paragraph'), icon: 'bi bi-x', action: function() { self._setParaSpacing('after', 0); } },
            { label: this._('resetSpacing','Reset paragraph spacing'), icon: 'bi bi-arrow-counterclockwise', action: function() { self._setParaSpacing('before', null); self._setParaSpacing('after', null); } }
        ]);
    }

    _menuCase(btn) {
        var self = this;
        this._popMenu(btn, [
            { label: this._('caseSentence','Sentence case.'), hint: 'Aa', action: function() { self._changeCase('sentence'); } },
            { label: this._('caseLower','lowercase'), hint: 'aa', action: function() { self._changeCase('lower'); } },
            { label: this._('caseUpper','UPPERCASE'), hint: 'AA', action: function() { self._changeCase('upper'); } },
            { label: this._('caseTitle','Capitalize Each Word'), hint: 'Ab', action: function() { self._changeCase('title'); } },
            { label: this._('caseToggle','tOGGLE cASE'), hint: 'aB', action: function() { self._changeCase('toggle'); } }
        ]);
    }

    /** Change the case of the selected text, preserving all inline markup. */
    _changeCase(mode) {
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        var r = sel.getRangeAt(0);
        if (r.collapsed) { this._expandWordIfCollapsed(); sel = window.getSelection(); r = sel.getRangeAt(0); }
        if (r.collapsed) return;
        this._saveSnap();
        var root = r.commonAncestorContainer;
        var nodes = [];
        if (root.nodeType === 3) nodes.push(root);
        else {
            var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
            while (w.nextNode()) { if (r.intersectsNode(w.currentNode)) nodes.push(w.currentNode); }
        }
        var sc = r.startContainer, so = r.startOffset, ec = r.endContainer, eo = r.endOffset;
        var startsSentence = true;
        var LET = /\p{L}/u;
        var conv = function(s) {
            var out = '';
            for (var ch of s) {
                if (mode === 'upper') out += ch.toUpperCase();
                else if (mode === 'lower') out += ch.toLowerCase();
                else if (mode === 'toggle') out += (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase());
                else if (mode === 'title') { out += (startsSentence && LET.test(ch)) ? ch.toUpperCase() : ch; startsSentence = !LET.test(ch) && !/[0-9'’_]/.test(ch); }
                else if (mode === 'sentence') {
                    if (LET.test(ch)) { out += startsSentence ? ch.toUpperCase() : ch.toLowerCase(); startsSentence = false; }
                    else { out += ch; if (/[.!?…]/.test(ch)) startsSentence = true; }
                } else out += ch;
            }
            return out;
        };
        var newEo = eo;
        nodes.forEach(function(n) {
            var txt = n.nodeValue;
            var s = (n === sc) ? so : 0, e = (n === ec) ? eo : txt.length;
            if (e <= s) return;
            var mid = conv(txt.slice(s, e));
            n.nodeValue = txt.slice(0, s) + mid + txt.slice(e);
            if (n === ec) newEo = eo + (mid.length - (e - s));
        });
        var nr = document.createRange();
        try { nr.setStart(sc, so); nr.setEnd(ec, newEo); sel.removeAllRanges(); sel.addRange(nr); this._range = nr.cloneRange(); } catch (err) {}
        this._syncState(); this._notifyChange();
    }

    _stepFontSize(dir) {
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        var n = sel.anchorNode; if (n && n.nodeType === 3) n = n.parentNode;
        if (!n || !this.ed.contains(n)) return;
        var cur = parseFloat(getComputedStyle(n).fontSize) || 15;
        var ladder = [8,9,10,11,12,14,16,18,20,22,24,26,28,32,36,40,48,60,72,96];
        var next = cur;
        if (dir > 0) { for (var i = 0; i < ladder.length; i++) if (ladder[i] > cur + 0.5) { next = ladder[i]; break; } if (next === cur) next = Math.min(144, Math.round(cur + 8)); }
        else { for (var j = ladder.length - 1; j >= 0; j--) if (ladder[j] < cur - 0.5) { next = ladder[j]; break; } if (next === cur) next = Math.max(6, Math.round(cur - 1)); }
        this._applySize(next + 'px');
        this._notifyChange();
    }

    /** Format painter: first click copies the formatting at the caret/selection, the next selection receives it. */
    _toggleFormatPainter(btn) {
        var self = this;
        if (this._painter) { this._endPainter(); return; }
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !this.ed.contains(sel.anchorNode)) return;
        var node = sel.anchorNode; if (node.nodeType === 3) node = node.parentNode;
        var cs = getComputedStyle(node), edCs = getComputedStyle(this.ed);
        var st = function(c) { try { return document.queryCommandState(c); } catch (e) { return false; } };
        var bg = null, c = node;
        while (c && c !== this.ed) { var b = c.style && c.style.backgroundColor; if (b && b !== 'transparent' && b !== 'rgba(0, 0, 0, 0)') { bg = b; break; } c = c.parentNode; }
        this._painter = {
            bold: st('bold'), italic: st('italic'), underline: st('underline'), strike: st('strikeThrough'),
            sup: st('superscript'), sub: st('subscript'),
            color: cs.color !== edCs.color ? cs.color : null,
            bg: bg,
            font: cs.fontFamily !== edCs.fontFamily ? cs.fontFamily.split(',')[0].replace(/['"]/g, '').trim() : null,
            size: cs.fontSize !== edCs.fontSize ? cs.fontSize : null
        };
        this._painterBtn = btn;
        btn.classList.add('active');
        this.ed.classList.add('lne-painting');
        if (!this._painterHandler) {
            this._painterHandler = function() { setTimeout(function() { if (self._painter) self._applyPainter(); }, 0); };
            this.ed.addEventListener('mouseup', this._painterHandler);
            this.ed.addEventListener('touchend', this._painterHandler);
        }
    }

    _endPainter() {
        this._painter = null;
        if (this._painterBtn) this._painterBtn.classList.remove('active');
        this.ed.classList.remove('lne-painting');
    }

    _applyPainter() {
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !this.ed.contains(sel.anchorNode)) return;
        var f = this._painter; if (!f) return;
        this._saveSnap();
        var st = function(c) { try { return document.queryCommandState(c); } catch (e) { return false; } };
        document.execCommand('removeFormat');
        var want = [['bold', f.bold], ['italic', f.italic], ['underline', f.underline], ['strikeThrough', f.strike], ['superscript', f.sup], ['subscript', f.sub]];
        want.forEach(function(w) { if (w[1] && !st(w[0])) document.execCommand(w[0]); });
        if (f.color) document.execCommand('foreColor', false, f.color);
        if (f.bg) document.execCommand('hiliteColor', false, f.bg);
        if (f.font) document.execCommand('fontName', false, f.font);
        if (f.size) this._applySize(f.size);
        this._endPainter();
        this._saveRange(); this._syncState(); this._notifyChange();
    }


    // ── Preferences (zoom, default font/spacing, smart typography) ───────

    static _prefs() {
        try { return JSON.parse(localStorage.getItem('lne-prefs') || '{}') || {}; } catch (e) { return {}; }
    }
    static _setPrefs(patch) {
        var p = LocalNotesEditor._prefs();
        Object.keys(patch).forEach(function(k) { if (patch[k] === null || patch[k] === '') delete p[k]; else p[k] = patch[k]; });
        try { localStorage.setItem('lne-prefs', JSON.stringify(p)); } catch (e) {}
        return p;
    }
    /** Push the saved document defaults into CSS custom properties (used by editor AND note cards). */
    static _applyPrefs() {
        var p = LocalNotesEditor._prefs(), st = document.documentElement.style;
        var set = function(k, v) { if (v) st.setProperty(k, v); else st.removeProperty(k); };
        set('--doc-font', p.font || '');
        set('--doc-size', p.size ? p.size + 'px' : '');
        set('--doc-lh', p.lh ? String(p.lh) : '');
        set('--doc-pgap', (p.pgap !== undefined && p.pgap !== '') ? p.pgap + 'em' : '');
    }

    _modalDefaults() {
        var self = this, P = LocalNotesEditor._prefs();
        var sel = function(id, label, opts, cur) {
            return '<div class="lne-fg" style="flex:1"><label>' + label + '</label><select id="' + id + '" class="lne-inp">' +
                opts.map(function(o) { return '<option value="' + o[0] + '"' + (String(o[0]) === String(cur === undefined ? '' : cur) ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') +
                '</select></div>';
        };
        var fonts = [['', this._('defaultFontSystem','Default (Aptos / Segoe UI)')],
            ['Segoe UI,sans-serif','Segoe UI'],['Calibri,sans-serif','Calibri'],['Arial,sans-serif','Arial'],['Verdana,sans-serif','Verdana'],['Tahoma,sans-serif','Tahoma'],
            ['Times New Roman,serif','Times New Roman'],['Cambria,serif','Cambria'],['Georgia,serif','Georgia'],['Palatino Linotype,serif','Palatino'],
            ['Consolas,monospace','Consolas'],['Courier New,monospace','Courier New']];
        var sizes = [['', '15 (' + this._('spacingDefault','Default') + ')']].concat([12,13,14,16,17,18,20].map(function(n) { return [n, n]; }));
        var lhs = [['', '1.55 (' + this._('spacingDefault','Default') + ')'], [1.15,'1.15'], [1.3,'1.3'], [1.5,'1.5'], [1.75,'1.75'], [2,'2.0']];
        var gaps = [['', '0.67 em (' + this._('spacingDefault','Default') + ')'], [0,'0'], [0.4,'0.4 em'], [1,'1 em'], [1.3,'1.3 em']];
        var r = this._modal(this._('docDefaults','Document defaults'), 'bi bi-sliders',
            '<p class="lne-hint">' + this._('docDefaultsHint','Applies to all notes in the editor and on the cards. Formatting set on a selection always wins.') + '</p>' +
            '<div class="lne-row">' + sel('lne-df-font', this._('fontFamily','Font'), fonts, P.font || '') + sel('lne-df-size', this._('fontSize','Size'), sizes, P.size || '') + '</div>' +
            '<div class="lne-row">' + sel('lne-df-lh', this._('lineSpacingHead','Line spacing'), lhs, P.lh || '') + sel('lne-df-gap', this._('paraSpacingHead','Paragraph spacing'), gaps, P.pgap === undefined ? '' : P.pgap) + '</div>' +
            '<div class="lne-checks"><label class="lne-chk"><input type="checkbox" id="lne-df-typo"' + (P.typo === false ? '' : ' checked') + '><span>' + this._('smartTypo','Smart typography (— … © « »)') + '</span></label></div>' +
            '<button type="button" class="lne-mbtn lne-mbtn-sec" id="lne-df-reset" style="align-self:flex-start"><i class="bi bi-arrow-counterclockwise"></i> ' + this._('resetSpacing','Reset') + '</button>',
        function(ov, close) {
            var v = function(id) { return ov.querySelector(id).value; };
            LocalNotesEditor._setPrefs({
                font: v('#lne-df-font') || null, size: v('#lne-df-size') ? +v('#lne-df-size') : null,
                lh: v('#lne-df-lh') ? +v('#lne-df-lh') : null, pgap: v('#lne-df-gap') !== '' ? +v('#lne-df-gap') : null,
                typo: ov.querySelector('#lne-df-typo').checked ? null : false
            });
            LocalNotesEditor._applyPrefs(); self._syncTypoBtn(); close();
        });
        r.ov.querySelector('#lne-df-reset').addEventListener('click', function() {
            ['#lne-df-font', '#lne-df-size', '#lne-df-lh', '#lne-df-gap'].forEach(function(id) { r.ov.querySelector(id).value = ''; });
            r.ov.querySelector('#lne-df-typo').checked = true;
        });
    }

    _toggleSmartTypo() {
        var on = LocalNotesEditor._prefs().typo !== false;
        LocalNotesEditor._setPrefs({ typo: on ? false : null });
        this._syncTypoBtn();
    }
    _syncTypoBtn() {
        if (!this.toolbar) return;
        var b = this.toolbar.querySelector('[data-cmd="smartTypo"]');
        if (b) b.classList.toggle('active', LocalNotesEditor._prefs().typo !== false);
    }

    // ── Smart typography ─────────────────────────────────────────────────

    _quotePair() {
        // currentLang — код приложения (ua), <html lang> — BCP-47 (uk); берём приоритетно язык приложения
        var lang = (window.currentLang || document.documentElement.lang || 'en').toLowerCase().slice(0, 2);
        var map = { ru: '«»', uk: '«»', ua: '«»', be: '«»', pl: '„”', hr: '„”', bs: '„”', cs: '„“', sk: '„“', bg: '„“', sl: '„“', sr: '„“', mk: '„“' };
        return map[lang] || '“”';
    }

    /** Handles `beforeinput`: returns true when it replaced the typed character. */
    _smartTypo(e) {
        if (e.inputType !== 'insertText' || !e.data || e.data.length !== 1 || this._composing || e.isComposing) return false;
        if (LocalNotesEditor._prefs().typo === false) return false;
        var sel = window.getSelection();
        if (!sel || !sel.rangeCount) return false;
        var r = sel.getRangeAt(0);
        if (!r.collapsed) return false;
        var n = r.startContainer;
        var el = n.nodeType === 3 ? n.parentNode : n;
        if (!el || !this.ed.contains(el)) return false;
        if (el.closest && el.closest('pre, code, .lne-code-wrapper, .lne-code-block, .lne-formula-wrap, [contenteditable="false"]')) return false;
        var txt = n.nodeType === 3 ? n.nodeValue.slice(0, r.startOffset) : '';
        var ch = e.data, rep = null, del = 0, m;
        if (ch === '"') {
            var q = this._quotePair();
            rep = (!txt || /[\s(\[{—– -]$/.test(txt)) ? q.charAt(0) : q.charAt(1);
        } else if (ch === "'") {
            if (/[\p{L}\d]$/u.test(txt)) rep = '’'; else return false;
        } else if (ch === '.' && /[^.]\.\.$/.test(txt)) { rep = '…'; del = 2; }
        else if (ch === '-' && /[^-]-$/.test(txt) && !/^\s*-$/.test(txt)) { rep = '—'; del = 1; }
        else if (ch === '>' && /[^-]-$/.test(txt) && !/^\s*-$/.test(txt)) { rep = '→'; del = 1; }
        else if (ch === ')' && (m = txt.match(/\((c|r|tm)$/i))) { rep = { c: '©', r: '®', tm: '™' }[m[1].toLowerCase()]; del = m[0].length; }
        else return false;
        e.preventDefault();
        if (del) {
            var nr = document.createRange();
            nr.setStart(n, r.startOffset - del); nr.setEnd(n, r.startOffset);
            sel.removeAllRanges(); sel.addRange(nr);
        }
        document.execCommand('insertText', false, rep);
        return true;
    }

    // ── Table styles ─────────────────────────────────────────────────────

    _tableStyles() {
        return [
            ['grid',    this._('tblStyleGrid','Grid')],
            ['lines',   this._('tblStyleLines','Light lines')],
            ['banded',  this._('tblStyleBanded','Banded rows')],
            ['accent',  this._('tblStyleAccent','Accent header')],
            ['minimal', this._('tblStyleMinimal','Minimal')]
        ];
    }

    /** HTML for the style gallery + border colour/width pickers (used by both table dialogs). */
    _tableStyleUI(cur) {
        var c = cur.color, w = cur.width;
        var tiles = this._tableStyles().map(function(s) {
            var tmp = document.createElement('table');
            tmp.innerHTML = '<thead><tr><th>&nbsp;</th><th>&nbsp;</th><th>&nbsp;</th></tr></thead><tbody><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td><td>&nbsp;</td></tr></tbody>';
            LocalNotesEditor._styleTable(tmp, { style: s[0], color: '#8a8886', width: 1, zebra: false, header: true, pad: '2px 6px' });
            tmp.style.width = '100%';
            return '<button type="button" class="lne-tstyle' + (s[0] === cur.style ? ' sel' : '') + '" data-s="' + s[0] + '"><span class="lne-tprev">' + tmp.outerHTML + '</span><span class="lne-tname">' + s[1] + '</span></button>';
        }).join('');
        return '<div class="lne-fg"><label>' + this._('tblStyle','Table style') + '</label><div class="lne-tgallery">' + tiles + '</div></div>' +
            '<div class="lne-row" style="align-items:flex-end">' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('tblBorderColor','Border colour') + '</label><input type="color" id="lne-tcol" value="' + c + '" class="lne-inp" style="padding:2px;height:34px"></div>' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('tblBorderWidth','Border width') + '</label><select id="lne-tbw" class="lne-inp">' +
            [1, 2, 3, 4].map(function(n) { return '<option value="' + n + '"' + (n === w ? ' selected' : '') + '>' + n + ' px</option>'; }).join('') + '</select></div></div>';
    }
    _wireTableStyleUI(ov) {
        ov.querySelectorAll('.lne-tstyle').forEach(function(b) {
            b.addEventListener('click', function() { ov.querySelectorAll('.lne-tstyle').forEach(function(x) { x.classList.remove('sel'); }); b.classList.add('sel'); });
        });
    }
    _readTableStyleUI(ov) {
        var s = ov.querySelector('.lne-tstyle.sel');
        return { style: s ? s.dataset.s : 'grid', color: ov.querySelector('#lne-tcol').value, width: parseInt(ov.querySelector('#lne-tbw').value) || 1 };
    }

    /** Apply a table style as inline CSS (inline so it survives export, sanitising and the note cards). */
    static _styleTable(table, o) {
        var bc = o.color || '#8a8886', bw = (o.width || 1) + 'px', line = bw + ' solid ' + bc, none = '0';
        var accent = '#098b38';
        table.style.borderCollapse = 'collapse';
        table.setAttribute('data-lne-tstyle', o.style);
        var cells = table.querySelectorAll('th, td');
        Array.prototype.forEach.call(cells, function(c) {
            c.style.border = ''; c.style.background = ''; c.style.color = ''; c.style.fontWeight = '';
            c.style.padding = o.pad || '8px 12px';
        });
        Array.prototype.forEach.call(table.querySelectorAll('tr'), function(tr) { tr.style.background = ''; });
        Array.prototype.forEach.call(cells, function(c) {
            var th = c.tagName === 'TH';
            if (o.style === 'grid' || o.style === 'accent') c.style.border = line;
            else if (o.style === 'lines') { c.style.border = none; c.style.borderBottom = line; if (th) c.style.borderTop = line; }
            else if (o.style === 'banded') c.style.border = none;
            else if (o.style === 'minimal') { c.style.border = none; if (th) c.style.borderBottom = (2 * (o.width || 1)) + 'px solid ' + bc; }
            if (th) {
                c.style.fontWeight = '600';
                if (o.style === 'accent' || o.style === 'banded') { c.style.background = accent; c.style.color = '#ffffff'; }
                else if (o.style === 'grid') c.style.background = 'rgba(128,128,128,.16)';
            }
        });
        var zebra = o.zebra || o.style === 'banded';
        Array.prototype.forEach.call(table.querySelectorAll('tbody tr'), function(tr, i) {
            if (zebra && i % 2 === 1) Array.prototype.forEach.call(tr.children, function(td) { td.style.background = 'rgba(128,128,128,.12)'; });
        });
    }

    // ── Editor wiring ────────────────────────────────────────────────────

    _wireEditor() {
        var self = this;
        this.ed.addEventListener('paste',     function(e) { self._onPaste(e); });
        this.ed.addEventListener('drop',      function(e) { self._onDrop(e); });
        this.ed.addEventListener('keydown',   function(e) { self._onKey(e); });
        // Mobile virtual keyboards fire 'beforeinput' instead of reliable keydown
        this.ed.addEventListener('beforeinput', function(e) {
            if (self._smartTypo(e)) return;
            if (e.inputType === 'deleteContentBackward' || e.inputType === 'deleteContentForward') {
                if (self._tryRemoveEmptyChecklist()) { e.preventDefault(); }
            }
        });
        this.ed.addEventListener('mouseup',   function() { self._saveRange(); self._syncState(); });
        this.ed.addEventListener('keyup',     function() { self._saveRange(); self._syncState(); });
        this.ed.addEventListener('click',     function() { self._saveRange(); self._syncState(); });
        // While the user is mid-composition (still picking a candidate word on a
        // mobile keyboard), don't touch the DOM at all — just wait.
        this.ed.addEventListener('compositionstart', function() { self._composing = true; });
        this.ed.addEventListener('compositionend', function() {
            self._composing = false;
            self._saveSnap(); self._updateStatusbar(); self._onWikiLinkTyping();
        });
        this.ed.addEventListener('input', function() {
            if (self._composing) return; // deferred to 'compositionend' above
            self._saveSnap(); self._updateStatusbar(); self._onWikiLinkTyping();
        });
        this.ed.addEventListener('focus',     function() { if (!self.ed.innerHTML) self.ed.innerHTML = '<p><br></p>'; });

        // Callout header controls — one delegated listener so they keep
        // working after setContent()/undo()/paste rebuilds the DOM, with no
        // separate per-block rebind step needed.
        this.ed.addEventListener('click', function(e) {
            var cycleBtn = e.target.closest('.lne-callout-type');
            if (cycleBtn) { e.preventDefault(); e.stopPropagation(); self._cycleCallout(cycleBtn.closest('.lne-callout')); return; }
            var delBtn = e.target.closest('.lne-callout-del');
            if (delBtn) { e.preventDefault(); e.stopPropagation(); self._removeCallout(delBtn.closest('.lne-callout')); return; }
        });
        // Double-click a formula chip to edit its source (see _modalFormula)
        this.ed.addEventListener('dblclick', function(e) {
            var wrap = e.target.closest('.lne-formula-wrap');
            if (wrap) { e.preventDefault(); self._modalFormula(wrap); return; }
            // Double-click a drawing to reopen it in the drawing pad
            var dimg = e.target.closest && e.target.closest('img.lne-drawing');
            if (dimg && self.ed.contains(dimg)) { e.preventDefault(); self._modalDrawing(dimg); }
        });
        // A formula chip renders raw MathML, and MathML's internal nodes
        // confuse some browsers' caret placement even under
        // contenteditable="false" on the wrapping span — a click landing on
        // an <mi>/<mn>/<mo> glyph can park the caret *inside* that MathML
        // subtree instead of just outside the chip, which is what "cursor
        // stuck inside the formula" actually is. Take over the click
        // ourselves and always land the caret right after the chip.
        this.ed.addEventListener('mousedown', function(e) {
            if (e.target.closest && e.target.closest('.lne-formula-wrap')) e.preventDefault();
        });
        this.ed.addEventListener('click', function(e) {
            var wrap = e.target.closest && e.target.closest('.lne-formula-wrap');
            if (!wrap) return;
            var r = document.createRange();
            r.setStartAfter(wrap); r.collapse(true);
            var sel = window.getSelection();
            sel.removeAllRanges(); sel.addRange(r);
            self.ed.focus();
        });
        
        // Selection change for bubble toolbar
        document.addEventListener('selectionchange', function() {
            if (document.activeElement === self.ed || self.ed.contains(document.activeElement)) {
                setTimeout(() => self._showBubbleToolbar(), 10);
            } else {
                self._hideBubbleToolbar();
            }
        });
        
        // Close slash menu on outside click
        document.addEventListener('click', function(e) {
            if (self._slashMenuOpen && self._slashMenu && !self._slashMenu.contains(e.target)) {
                self._closeSlashMenu();
            }
        });
    }

    // Returns true if the current selection is inside a checklist item (cl-item or checklist-item-wrapper)
    _selectionInChecklist() {
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return false;
        var node = sel.anchorNode;
        if (node && node.nodeType === 3) node = node.parentNode;
        if (!node || !node.closest) return false;
        return !!(node.closest('.cl-item') || node.closest('.checklist-item-wrapper'));
    }

    // Shared backspace logic — works for both keydown and mobile beforeinput
    _tryRemoveEmptyChecklist() {
        var sel = window.getSelection();
        var n = sel && sel.anchorNode;
        if (n && n.nodeType === 3) n = n.parentNode;
        var clWrapper = n && n.closest && n.closest('.checklist-item-wrapper');
        if (!clWrapper) return false;
        var textSpan = clWrapper.querySelector('.checklist-text-content');
        var descArea = clWrapper.querySelector('.checklist-desc');
        var textEmpty = !textSpan || textSpan.textContent.trim() === '';
        var descEmpty = !descArea || descArea.textContent.trim() === '';
        if (textEmpty && descEmpty) {
            this._saveSnap();
            var sibling = clWrapper.nextElementSibling || clWrapper.previousElementSibling;
            clWrapper.remove();
            if (sibling) {
                var focusTarget = sibling.querySelector('.checklist-text-content') || sibling;
                var range = document.createRange();
                range.selectNodeContents(focusTarget);
                range.collapse(false);
                sel.removeAllRanges();
                sel.addRange(range);
            }
            return true;
        }
        return false;
    }

    _codeNewline(pre) {
        this._saveSnap();
        var sel = window.getSelection();
        if (!sel.rangeCount) return;
        var range = sel.getRangeAt(0);
        range.deleteContents();
        var nl = document.createTextNode('\n');
        range.insertNode(nl);
        // A trailing newline is invisible until something follows it
        var rest = document.createRange();
        rest.setStartAfter(nl);
        rest.setEnd(pre, pre.childNodes.length);
        if (rest.toString() === '') nl.parentNode.insertBefore(document.createTextNode('\n'), nl.nextSibling);
        range.setStartAfter(nl);
        range.collapse(true);
        sel.removeAllRanges();
        sel.addRange(range);
        this.ed.dispatchEvent(new Event('input', { bubbles: true }));
    }

    _exitCodeBlock(pre) {
        var block = pre.closest('.lne-code-wrapper') || pre;
        var p = block.nextElementSibling;
        if (!p || p.tagName !== 'P') {
            p = document.createElement('p');
            p.innerHTML = '<br>';
            block.parentNode.insertBefore(p, block.nextSibling);
        }
        var range = document.createRange();
        range.setStart(p, 0);
        range.collapse(true);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        this.ed.dispatchEvent(new Event('input', { bubbles: true }));
    }

    _onKey(e) {
        // Mobile IMEs (Gboard, SwiftKey, iOS predictive text) fire a keydown for
        // Enter/Backspace/etc. to confirm a composition candidate, with
        // e.isComposing true (or the legacy keyCode 229 on older Android
        // WebViews). Handling that as a "real" Enter here is what inserts a
        // stray blank line / new checklist item and leaves the caret in the
        // wrong place — let the browser's own composition handling deal with it.
        if (e.isComposing || e.keyCode === 229) return;
        // Wiki-link autocomplete popup owns arrow/enter/escape while open
        if (this._wikiPopup) {
            if (e.key === 'ArrowDown') { e.preventDefault(); this._wikiPopupMove(1); return; }
            if (e.key === 'ArrowUp')   { e.preventDefault(); this._wikiPopupMove(-1); return; }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); this._wikiPopupSelect(); return; }
            if (e.key === 'Escape') { e.preventDefault(); this._closeWikiPopup(); return; }
        }
        var c = e.key.toLowerCase();
        // e.key is LAYOUT-DEPENDENT (physically pressing "K" on a Cyrillic
        // layout produces "л", not "k", so relying on e.key alone silently
        // breaks every one of these shortcuts on non-Latin layouts). e.code
        // reflects the physical key position regardless of layout — map the
        // ones used below and prefer that when present.
        var codeMap = { KeyZ: 'z', KeyY: 'y', KeyB: 'b', KeyI: 'i', KeyU: 'u', KeyK: 'k', KeyH: 'h', KeyE: 'e', KeyL: 'l', KeyR: 'r', KeyJ: 'j', KeyX: 'x' };
        if (e.code && codeMap[e.code]) c = codeMap[e.code];
        // Hide context toolbar on any keypress
        if (this._removeCtx) this._removeCtx();
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            var at = window.getSelection().anchorNode;
            var inPre = at && (at.nodeType === 3 ? at.parentNode : at).closest('pre');
            if (inPre && this.ed.contains(inPre)) { e.preventDefault(); this._exitCodeBlock(inPre); return; }
        }
        if (e.ctrlKey || e.metaKey) {
            if (!e.shiftKey && c === 'z') { e.preventDefault(); this.undo(); return; }
            if ((e.shiftKey && c === 'z') || c === 'y') { e.preventDefault(); this.redo(); return; }
            if (c === 'b') { e.preventDefault(); this._expandWordIfCollapsed(); this._saveSnap(); document.execCommand('bold'); this._syncState(); return; }
            if (c === 'i') { e.preventDefault(); this._expandWordIfCollapsed(); this._saveSnap(); document.execCommand('italic'); this._syncState(); return; }
            if (c === 'u') { e.preventDefault(); this._expandWordIfCollapsed(); this._saveSnap(); document.execCommand('underline'); this._syncState(); return; }
                if (c === 'k') { e.preventDefault(); this._modalLink(); return; }
            if (c === 'h') { e.preventDefault(); this._toggleFindBar(); return; }
            // Word-style formatting shortcuts (physical keys, so they work on any layout)
            var _fmt = function(self, cmd, expand) { e.preventDefault(); if (expand) self._expandWordIfCollapsed(); self._saveSnap(); document.execCommand(cmd); self._syncState(); self._notifyChange(); };
            if (!e.altKey) {
                if (!e.shiftKey && c === 'e') { _fmt(this, 'justifyCenter'); return; }
                if (!e.shiftKey && c === 'l') { _fmt(this, 'justifyLeft'); return; }
                if (!e.shiftKey && c === 'r') { _fmt(this, 'justifyRight'); return; }
                if (!e.shiftKey && c === 'j') { _fmt(this, 'justifyFull'); return; }
                if (e.shiftKey && c === 'l') { _fmt(this, 'insertUnorderedList'); return; }
                if (e.shiftKey && c === 'x') { _fmt(this, 'strikeThrough', true); return; }
                if (e.code === 'Backslash') { _fmt(this, 'removeFormat', true); return; }
                if (e.code === 'Equal') { _fmt(this, e.shiftKey ? 'superscript' : 'subscript', true); return; }
                if (e.shiftKey && e.code === 'Period') { e.preventDefault(); this._stepFontSize(1); return; }
                if (e.shiftKey && e.code === 'Comma')  { e.preventDefault(); this._stepFontSize(-1); return; }
            }
            if (c === 'f') { e.preventDefault(); this._toggleFindBar(); return; }
            if (e.code === 'Slash') { e.preventDefault(); this._modalShortcuts(); return; }
        }
        if (e.key === 'F12') { e.preventDefault(); this._toggleFocusMode(); return; }
        if (e.key === 'F11') { e.preventDefault(); this._toggleFullscreen(); return; }

        // Same MathML-caret quirk as the click handler above, but for
        // keyboard navigation: arrowing toward a formula chip can leave the
        // caret parked somewhere inside its MathML instead of skipping over
        // the (supposedly atomic) chip entirely. Let the browser's default
        // movement happen, then on the next tick check whether we ended up
        // inside a .lne-formula-wrap and, if so, hop out the same direction
        // we were already travelling — so the caret keeps moving instead of
        // getting stuck.
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'ArrowRight' || e.key === 'ArrowDown') {
            var dir = (e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? 'before' : 'after';
            var self0 = this;
            setTimeout(function() { self0._escapeFormulaCaret(dir); }, 0);
        }
        
        // Slash commands — capture caret rect BEFORE preventDefault,
        // Slash menu trigger - multiple ways to activate for different keyboard layouts
        // 1. Traditional slash key (e.key === '/')
        // 2. Ctrl+Space hotkey (universal across all layouts)
        // 3. Slash by keyCode (e.code === 'Slash')
        // We must read getBoundingClientRect() while the range still has real layout coordinates
        // then open the menu. We must read getBoundingClientRect() while
        // the range still has real layout coordinates; after preventDefault
        // the collapsed caret rect becomes (0,0) in some engines.
        var isSlashTrigger = (
            (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) || // Normal slash
            (e.code === 'Slash' && !e.ctrlKey && !e.metaKey && !e.altKey) || // Slash by code
            (e.ctrlKey && e.code === 'Space' && !e.metaKey && !e.altKey && !e.shiftKey) // Ctrl+Space (not Ctrl+Shift+Space — that's non-breaking space, see below)
        );
        if (isSlashTrigger && !this._slashMenuOpen) {
            var _slashSel = window.getSelection();
            var _slashRect = null;
            if (_slashSel && _slashSel.rangeCount) {
                var _r = _slashSel.getRangeAt(0).cloneRange();
                // For a collapsed range the rect is zero — insert a temp
                // zero-width span to get a real pixel position
                var _sp = document.createElement('span');
                _sp.style.cssText = 'position:relative;display:inline;font-size:inherit;pointer-events:none;';
                _sp.innerHTML = '&#8203;'; // zero-width space
                try {
                    _r.insertNode(_sp);
                    _slashRect = _sp.getBoundingClientRect();
                    _sp.parentNode.removeChild(_sp);
                    // Normalize the text nodes we split
                    if (_r.startContainer.parentNode) _r.startContainer.parentNode.normalize();
                } catch(err) { _slashRect = null; }
            }
            e.preventDefault();
            this._triggerSlashMenu(_slashRect);
            return;
        }
        
        // Handle slash menu navigation
        if (this._slashMenuOpen) {
            if (e.key === 'Escape') { e.preventDefault(); this._closeSlashMenu(); return; }
            if (e.key === 'ArrowDown') { e.preventDefault(); this._slashMenuMove(1); return; }
            if (e.key === 'ArrowUp') { e.preventDefault(); this._slashMenuMove(-1); return; }
            if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); this._slashMenuSelect(); return; }
            if (e.key === 'Backspace') { this._closeSlashMenu(); return; }
        }
        if (e.key === 'Enter' && !e.shiftKey) {
            var sel = window.getSelection();
            var n = sel && sel.anchorNode;
            if (n && n.nodeType === 3) n = n.parentNode;
            // Inside a code block Enter adds a line; Ctrl/Cmd+Enter leaves the block
            var codePre = n && n.closest && n.closest('pre');
            if (codePre && this.ed.contains(codePre)) {
                e.preventDefault();
                if (e.ctrlKey || e.metaKey) this._exitCodeBlock(codePre); else this._codeNewline(codePre);
                return;
            }
            // Exit video-wrapper: insert <p> after it
            if (n && n.closest && n.closest('.lne-video-wrapper, .video-embed-wrapper')) {
                e.preventDefault();
                var vw = n.closest('.lne-video-wrapper, .video-embed-wrapper');
                var p = document.createElement('p');
                p.innerHTML = '<br>';
                vw.parentNode.insertBefore(p, vw.nextSibling);
                var range = document.createRange();
                range.setStart(p, 0);
                range.collapse(true);
                sel.removeAllRanges();
                sel.addRange(range);
                return;
            }
            // Enter before video-wrapper: insert <p> before it instead of inside
            if (n && n.closest) {
                var parentBlock = n.closest('p, div, h1, h2, h3, h4, h5, h6, li');
                if (parentBlock) {
                    var next = parentBlock.nextElementSibling;
                    if (next && (next.classList.contains('lne-video-wrapper') || next.classList.contains('video-embed-wrapper'))) {
                        // Normal Enter — browser handles it, just make sure ctx is gone
                        if (this._removeCtx) this._removeCtx();
                    }
                }
            }
            if (n && n.closest && n.closest('.checklist-item-wrapper')) { e.preventDefault(); this._insertChecklist(); return; }
        }
        // Backspace/Delete inside checklist item — remove wrapper if text is empty
        if (e.key === 'Backspace' || e.key === 'Delete') {
            if (this._tryRemoveEmptyChecklist()) { e.preventDefault(); return; }
        }
        // Tab inside editor → indent
        if (e.key === 'Tab') { e.preventDefault(); this._saveSnap(); document.execCommand(e.shiftKey ? 'outdent' : 'indent'); }
        // Ctrl+Shift+Space → non-breaking space (TinyMCE's "nonbreaking" plugin)
        if (e.code === 'Space' && e.shiftKey && (e.ctrlKey || e.metaKey)) {
            e.preventDefault(); this._saveSnap();
            document.execCommand('insertHTML', false, '&nbsp;');
            this._syncState();
        }
    }

    _onPaste(e) {
        e.preventDefault();
        this._saveSnap();
        var html = e.clipboardData.getData('text/html');
        var text = e.clipboardData.getData('text/plain');
        if (html) {
            var d = document.createElement('div'); d.innerHTML = html;
            d.querySelectorAll('[style]').forEach(function(el) {
                var s = el.style;
                var keep = { fontSize:s.fontSize, fontFamily:s.fontFamily, fontWeight:s.fontWeight,
                    fontStyle:s.fontStyle, textDecoration:s.textDecoration, textAlign:s.textAlign, color:s.color };
                el.removeAttribute('style');
                Object.keys(keep).forEach(function(k) { if (keep[k]) el.style[k] = keep[k]; });
            });
            d.querySelectorAll('[class]').forEach(function(el) {
                if (!/^(lne-|checklist)/.test(el.className)) el.removeAttribute('class');
            });
            ['script','style','meta','link'].forEach(function(tag) { d.querySelectorAll(tag).forEach(function(el) { el.remove(); }); });
            document.execCommand('insertHTML', false, d.innerHTML);
        } else if (text) {
            document.execCommand('insertHTML', false, text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>'));
        }
        this._syncState();
    }

    _onDrop(e) {
        e.preventDefault();
        var self = this;
        Array.from(e.dataTransfer.files).forEach(function(file) {
            if (file.type.startsWith('image/')) {
                var reader = new FileReader();
                reader.onload = function(ev) {
                    self._saveSnap();
                    self._insertHTML('<img src="' + ev.target.result + '" alt="' + file.name + '" style="max-width:100%;height:auto;">');
                };
                reader.readAsDataURL(file);
            }
        });
    }

    // ── Checklist ────────────────────────────────────────────────────────

    _insertChecklist() {
        this._saveSnap();
        var item = this._makeChecklistItem('');
        // Insert as atomic block — place cursor after it
        this._restoreRange();
        var sel = window.getSelection();
        var range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
        if (range) {
            range.deleteContents();
            range.insertNode(item);
            // Move cursor after the inserted item
            var after = document.createRange();
            after.setStartAfter(item);
            after.collapse(true);
            sel.removeAllRanges();
            sel.addRange(after);
        } else {
            this.ed.appendChild(item);
        }
        // Focus the input
        var inp = item.querySelector('.cl-text');
        if (inp) setTimeout(function() { inp.focus(); }, 0);
        this._syncState();
        this._saveSnap();
    }

    _makeChecklistItem(text, opts) {
        opts = opts || {};
        var self = this;

        // The whole item is contenteditable=false — an atomic block inside the editor
        var item = document.createElement('div');
        item.className = 'cl-item' + (opts.checked ? ' cl-item-done' : '');
        item.contentEditable = 'false';
        if (opts.color)    item.dataset.clColor    = opts.color;
        if (opts.priority) item.dataset.clPriority = opts.priority;
        if (opts.tag)      item.dataset.clTag      = opts.tag;

        // Checkbox
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'cl-cb';
        cb.setAttribute('data-checked', opts.checked ? 'true' : 'false');
        if (opts.checked) cb.checked = true;

        // Text input — plain <input>, no contenteditable nesting issues
        var inp = document.createElement('input');
        inp.type = 'text';
        inp.className = 'cl-text' + (opts.checked ? ' cl-done' : '');
        inp.value = text || '';
        inp.placeholder = this._('clTaskPlaceholder','Task…');
        inp.autocomplete = 'off';
        inp.spellcheck = true;

        // Options button
        var optBtn = document.createElement('button');
        optBtn.type = 'button';
        optBtn.className = 'cl-opts-btn';
        optBtn.title = 'Customize';
        optBtn.innerHTML = '<i class="bi bi-three-dots"></i>';

        // Toggle check
        var toggleCheck = function() {
            cb.setAttribute('data-checked', cb.checked ? 'true' : 'false');
            if (cb.checked) cb.setAttribute('checked', '');
            else cb.removeAttribute('checked');
            inp.classList.toggle('cl-done', cb.checked);
            item.classList.toggle('cl-item-done', cb.checked);
        };
        cb.addEventListener('change', toggleCheck);
        cb.addEventListener('touchend', function() { cb.checked = !cb.checked; toggleCheck(); }, { passive: true });

        // The native 'input' event from typing in this <input> already bubbles
        // up to the editor's own 'input' listener (_wireEditor), which calls
        // _saveSnap()/_updateStatusbar(). Re-dispatching a second synthetic
        // 'input' event here just ran that same (DOM-mutating) work twice per
        // keystroke — extra jank on mobile for no benefit. Only sync this
        // input's HTML attribute here (cheap, local); the full snapshot pass
        // happens once via the bubbled event.
        inp.addEventListener('input', function() { inp.setAttribute('value', inp.value); });
        // Also sync on blur so the attribute is guaranteed current the moment
        // focus leaves — _snapEncode() intentionally skips the *currently
        // focused* cl-text input while typing (see _snapEncode) to avoid
        // resetting its caret on mobile, so this is where that value lands.
        inp.addEventListener('blur', function() { inp.setAttribute('value', inp.value); });

        // Enter key → insert new checklist item after
        inp.addEventListener('keydown', function(e) {
            // Ignore the Enter/Backspace a mobile IME sends to confirm a
            // composition candidate — see _onKey for the full explanation.
            if (e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') {
                e.preventDefault();
                var newItem = self._makeChecklistItem('');
                item.parentNode.insertBefore(newItem, item.nextSibling);
                var newInp = newItem.querySelector('.cl-text');
                if (newInp) newInp.focus();
                self._saveSnap();
            }
            if (e.key === 'Backspace' && inp.value === '') {
                e.preventDefault();
                var prev = item.previousSibling;
                item.remove();
                // Focus previous item's input or editor
                if (prev) {
                    var prevInp = prev.querySelector && prev.querySelector('.cl-text');
                    if (prevInp) { prevInp.focus(); prevInp.setSelectionRange(prevInp.value.length, prevInp.value.length); }
                } else {
                    self.ed.focus();
                }
                self._saveSnap();
            }
        });

        // Options panel
        optBtn.addEventListener('mousedown', function(e) {
            e.preventDefault();
            e.stopPropagation();
            self._showChecklistOpts(item, optBtn);
        });
        optBtn.addEventListener('touchend', function(e) {
            e.preventDefault();
            e.stopPropagation();
            self._showChecklistOpts(item, optBtn);
        }, { passive: false });

        item.appendChild(cb);
        item.appendChild(inp);
        item.appendChild(optBtn);
        return item;
    }

    _showChecklistOpts(item, anchor) {
        // Remove any existing panel
        var existing = document.querySelector('.cl-opts-panel');
        if (existing) {
            if (existing._cleanup) existing._cleanup();
            existing.remove();
            if (existing._item === item) return;
        }

        var self = this;
        var panel = document.createElement('div');
        panel.className = 'cl-opts-panel';
        panel._item = item;

        var colors = [
            { v: '',        reset: true,  title: this._('clColorDefault','Default') },
            { v: '#aefc6e', title: this._('clColorGreen','Green') },
            { v: '#47d877', title: this._('clColorBlue','Blue') },
            { v: '#f87171', title: this._('clColorRed','Red') },
            { v: '#fbbf24', title: this._('clColorYellow','Yellow') },
            { v: '#c084fc', title: this._('clColorPurple','Purple') },
            { v: '#fb923c', title: this._('clColorOrange','Orange') }
        ];

        var priorities = [
            { v: '',     icon: 'bi-dash',              label: this._('clPriorityNone','None') },
            { v: 'low',  icon: 'bi-arrow-down-circle', label: this._('clPriorityLow','Low') },
            { v: 'mid',  icon: 'bi-dash-circle',       label: this._('clPriorityMid','Medium') },
            { v: 'high', icon: 'bi-arrow-up-circle',   label: this._('clPriorityHigh','High') }
        ];

        // Color row
        var colorRow = document.createElement('div');
        colorRow.className = 'cl-opts-row';
        colorRow.innerHTML = '<span class="cl-opts-lbl">' + this._('clColor','Color') + '</span>';
        var colorBtns = document.createElement('div');
        colorBtns.className = 'cl-opts-colors';
        colors.forEach(function(c) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'cl-color-dot' + ((item.dataset.clColor === c.v || (!item.dataset.clColor && c.reset)) ? ' active' : '');
            btn.title = c.title;
            if (c.reset) btn.dataset.reset = '1';
            else btn.style.background = c.v;
            if (c.reset) btn.textContent = '✕';
            var applyColor = function(e) {
                e.preventDefault();
                if (!c.reset) {
                    item.dataset.clColor = c.v;
                    item.style.setProperty('--cl-accent', c.v);
                    item.style.setProperty('--cl-accent-bg', c.v.replace('#', 'rgba(') + ',0.07)');
                } else {
                    delete item.dataset.clColor;
                    item.style.removeProperty('--cl-accent');
                    item.style.removeProperty('--cl-accent-bg');
                }
                colorBtns.querySelectorAll('.cl-color-dot').forEach(function(b) { b.classList.remove('active'); });
                btn.classList.add('active');
                self._saveSnap();
            };
            btn.addEventListener('mousedown', applyColor);
            btn.addEventListener('touchend', applyColor, { passive: false });
            colorBtns.appendChild(btn);
        });
        colorRow.appendChild(colorBtns);

        // Priority row
        var prioRow = document.createElement('div');
        prioRow.className = 'cl-opts-row';
        prioRow.innerHTML = '<span class="cl-opts-lbl">' + this._('clPriority','Priority') + '</span>';
        var prioBtns = document.createElement('div');
        prioBtns.className = 'cl-opts-prios';
        priorities.forEach(function(p) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'cl-prio-btn' + (item.dataset.clPriority === p.v ? ' active' : '');
            btn.title = p.label;
            if (p.v) btn.dataset.prio = p.v;
            btn.innerHTML = '<i class="bi ' + p.icon + '"></i><span>' + p.label + '</span>';
            var applyPrio = function(e) {
                e.preventDefault();
                if (p.v) item.dataset.clPriority = p.v;
                else delete item.dataset.clPriority;
                prioBtns.querySelectorAll('.cl-prio-btn').forEach(function(b) { b.classList.remove('active'); });
                btn.classList.add('active');
                self._saveSnap();
            };
            btn.addEventListener('mousedown', applyPrio);
            btn.addEventListener('touchend', applyPrio, { passive: false });
            prioBtns.appendChild(btn);
        });
        prioRow.appendChild(prioBtns);

        // Tag row
        var tagRow = document.createElement('div');
        tagRow.className = 'cl-opts-row';
        tagRow.innerHTML = '<span class="cl-opts-lbl">' + this._('clLabel','Label') + '</span>';
        var tagInp = document.createElement('input');
        tagInp.type = 'text';
        tagInp.className = 'cl-tag-inp';
        tagInp.placeholder = this._('clLabel','e.g. work, urgent…');
        tagInp.value = item.dataset.clTag || '';
        tagInp.setAttribute('inputmode', 'none');
        tagInp.autocomplete = 'off';
        tagInp.addEventListener('focus', function() {
            tagInp.setAttribute('inputmode', 'text');
        });
        tagInp.addEventListener('blur', function() {
            tagInp.setAttribute('inputmode', 'none');
        });
        tagInp.addEventListener('input', function() {
            if (tagInp.value.trim()) item.dataset.clTag = tagInp.value.trim();
            else delete item.dataset.clTag;
        });
        tagRow.appendChild(tagInp);

        // Delete button
        var delRow = document.createElement('div');
        delRow.className = 'cl-opts-row cl-opts-del-row';
        var delBtn = document.createElement('button');
        delBtn.className = 'cl-del-btn';
        delBtn.innerHTML = '<i class="bi bi-trash3"></i> ' + this._('clDeleteItem','Delete item');
        var doDelete = function(e) {
            e.preventDefault();
            panel.remove();
            if (panel._cleanup) panel._cleanup();
            self._saveSnap();
            item.remove();
        };
        delBtn.addEventListener('mousedown', doDelete);
        delBtn.addEventListener('touchend', doDelete, { passive: false });
        delRow.appendChild(delBtn);

        panel.appendChild(colorRow);
        panel.appendChild(prioRow);
        panel.appendChild(tagRow);
        panel.appendChild(delRow);

        // Position panel — keep within viewport (respects visualViewport for mobile keyboards)
        document.body.appendChild(panel);
        // Prevent auto-focus on tag input (would open keyboard on mobile)
        tagInp.blur();

        var anchorRect = anchor.getBoundingClientRect();

        var positionPanel = function() {
            var vp = window.visualViewport || { width: window.innerWidth, height: window.innerHeight, offsetTop: 0, offsetLeft: 0 };
            var vpW = vp.width;
            var vpH = vp.height;
            var vpTop = vp.offsetTop || 0;
            var vpLeft = vp.offsetLeft || 0;

            var pw = panel.offsetWidth || 232;
            var ph = panel.offsetHeight || 280;

            // anchor position relative to visualViewport
            var rect = anchor.getBoundingClientRect();

            var top  = rect.bottom + vpTop + 4;
            var left = rect.left + vpLeft;

            // Flip up if not enough space below
            if (rect.bottom + ph + 8 > vpH) {
                top = rect.top + vpTop - ph - 4;
            }
            // Keep within horizontal bounds
            if (left + pw > vpLeft + vpW - 8) left = vpLeft + vpW - pw - 8;
            if (left < vpLeft + 8) left = vpLeft + 8;

            panel.style.top  = Math.max(vpTop + 8, top) + 'px';
            panel.style.left = left + 'px';
        };

        positionPanel();

        // Reposition when keyboard opens/closes on mobile
        var onViewportResize = function() { positionPanel(); };
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', onViewportResize);
            window.visualViewport.addEventListener('scroll', onViewportResize);
        }

        var cleanupViewport = function() {
            if (window.visualViewport) {
                window.visualViewport.removeEventListener('resize', onViewportResize);
                window.visualViewport.removeEventListener('scroll', onViewportResize);
            }
        };
        panel._cleanup = cleanupViewport;

        // Close on outside click
        var closePanel = function(e) {
            if (!panel.contains(e.target) && e.target !== anchor) {
                panel.remove();
                cleanupViewport();
                document.removeEventListener('mousedown', closePanel);
                document.removeEventListener('touchstart', closePanel);
            }
        };
        setTimeout(function() {
            document.addEventListener('mousedown', closePanel);
            document.addEventListener('touchstart', closePanel);
        }, 10);
    }

    // ── Code block ───────────────────────────────────────────────────────

    _insertCodeBlock() {
        this._saveSnap();
        var sel = window.getSelection();
        var selected = (sel && !sel.isCollapsed) ? sel.toString() : '';
        var wrapper = this._makeCodeWrapper(selected || '// code here');
        // Make the code element editable (not pre, which causes issues)
        var code = wrapper.querySelector('code');
        if (code) code.contentEditable = 'true';
        this._insertBlockNode(wrapper, code || wrapper.querySelector('pre'));
        if (code && !selected) window.getSelection().selectAllChildren(code);
    }

    _makeCodeWrapper(codeText, lang) {
        var wrapper = document.createElement('div');
        wrapper.className = 'lne-code-wrapper';

        var header = document.createElement('div');
        header.className = 'lne-code-header';
        header.contentEditable = 'false';

        var langSpan = document.createElement('span');
        langSpan.textContent = lang || 'code';

        var copyBtn = document.createElement('button');
        copyBtn.className = 'lne-copy-btn';
        copyBtn.contentEditable = 'false';
        copyBtn.setAttribute('data-copy-state', 'idle');
        copyBtn._lneCopyBound = true;
        copyBtn.innerHTML = '<i class="bi bi-clipboard"></i> ' + (this._('copy','Copy'));

        copyBtn.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            // Prevent double-click while already showing feedback
            if (copyBtn.getAttribute('data-copy-state') === 'copied') return;

            var cwEl = copyBtn.closest('.lne-code-wrapper') || wrapper;
            var prEl = cwEl.querySelector('pre');
            var codeEl = prEl ? prEl.querySelector('code') : null;
            // Use textContent to avoid hljs span artifacts
            var text = codeEl ? codeEl.textContent : (prEl ? prEl.textContent : '');
            text = text.replace(/\n$/, ''); // trim trailing newline

            var iconCopy    = '<i class="bi bi-clipboard"></i>';
            var iconCopied  = '<i class="bi bi-check-lg"></i>';
            var labelCopy   = iconCopy + ' Copy';
            var labelCopied = iconCopied + ' Copied!';

            var showCopied = function() {
                copyBtn.setAttribute('data-copy-state', 'copied');
                copyBtn.innerHTML = labelCopied;
                copyBtn.classList.add('copied');
                clearTimeout(copyBtn._resetTimer);
                copyBtn._resetTimer = setTimeout(function() {
                    copyBtn.innerHTML = labelCopy;
                    copyBtn.classList.remove('copied');
                    copyBtn.setAttribute('data-copy-state', 'idle');
                }, 2000);
            };

            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text).then(showCopied).catch(function() {
                    _fallbackCopy(text);
                    showCopied();
                });
            } else {
                _fallbackCopy(text);
                showCopied();
            }
        });

        header.appendChild(langSpan);
        header.appendChild(copyBtn);

        var pre = document.createElement('pre');
        pre.className = 'lne-code';
        var code = document.createElement('code');
        code.textContent = codeText;
        pre.appendChild(code);

        wrapper.appendChild(header);
        wrapper.appendChild(pre);
        return wrapper;
    }

    // ── Blockquote ───────────────────────────────────────────────────────

    _insertBlockquote() {
        this._saveSnap();
        document.execCommand('formatBlock', false, 'blockquote');
        this._ensureBlockSpacing();
        this._syncState();
    }

    // ── Callout blocks (Note / Tip / Warning / Important) ──────────────────
    // Not part of TinyMCE Free — added because a block-level "callout" box is
    // one of the most-requested upgrades over a plain blockquote in modern
    // note apps. Reuses the exact architecture the code block already uses
    // above: a contenteditable="false" header with controls, plus a
    // separate editable island for the text — so it costs no new plumbing,
    // only new markup + CSS, staying true to the project's zero-dependency
    // philosophy. Header buttons are wired via one delegated listener in
    // _wireEditor (see below), so they keep working after reload / undo /
    // paste without a separate rebind step.
    _calloutMeta(type) {
        var m = {
            note:    { icon: 'bi-info-circle-fill',         label: this._('calloutNote','Note') },
            tip:     { icon: 'bi-lightbulb-fill',            label: this._('calloutTip','Tip') },
            warning: { icon: 'bi-exclamation-triangle-fill', label: this._('calloutWarning','Warning') },
            danger:  { icon: 'bi-exclamation-octagon-fill',  label: this._('calloutDanger','Important') }
        };
        return m[type] || m.note;
    }

    _makeCalloutWrapper(type, bodyHtml) {
        var meta = this._calloutMeta(type);
        var wrapper = document.createElement('div');
        wrapper.className = 'lne-callout lne-callout-' + type;
        wrapper.setAttribute('data-callout', type);
        wrapper.innerHTML =
            '<div class="lne-callout-header" contenteditable="false">' +
                '<span class="lne-callout-icon"><i class="bi ' + meta.icon + '"></i></span>' +
                '<button type="button" class="lne-callout-type" title="' + this._('calloutCycle','Change type') + '">' + meta.label + '</button>' +
                '<button type="button" class="lne-callout-del" title="' + this._('remove','Remove') + '"><i class="bi bi-trash3"></i></button>' +
            '</div>' +
            '<div class="lne-callout-body" contenteditable="true">' + (bodyHtml || ('<p>' + this._('calloutPlaceholder','Note text…') + '</p>')) + '</div>';
        return wrapper;
    }

    _insertCallout(type) {
        this._saveSnap();
        var wrapper = this._makeCalloutWrapper(type || 'note');
        var body = wrapper.querySelector('.lne-callout-body');
        this._insertBlockNode(wrapper, body);
        this._syncState();
    }

    _cycleCallout(wrapper) {
        if (!wrapper) return;
        var order = ['note', 'tip', 'warning', 'danger'];
        var cur = wrapper.getAttribute('data-callout') || 'note';
        var next = order[(order.indexOf(cur) + 1) % order.length];
        this._saveSnap();
        wrapper.className = 'lne-callout lne-callout-' + next;
        wrapper.setAttribute('data-callout', next);
        var meta = this._calloutMeta(next);
        var icon = wrapper.querySelector('.lne-callout-icon');
        var label = wrapper.querySelector('.lne-callout-type');
        if (icon) icon.innerHTML = '<i class="bi ' + meta.icon + '"></i>';
        if (label) label.textContent = meta.label;
        this._syncState();
    }

    _removeCallout(wrapper) {
        if (!wrapper || !wrapper.parentNode) return;
        this._saveSnap();
        wrapper.parentNode.removeChild(wrapper);
        this._syncState();
    }

    // ── Show blocks (TinyMCE "visualblocks" ported as a pure CSS toggle) ───
    _toggleShowBlocks() {
        var on = this.ed.classList.toggle('lne-show-blocks');
        if (on) {
            // Tag each block with its element name once — the CSS reads it
            // back via attr(data-lne-tag) to draw the little label, so no
            // per-toggle DOM walk is needed after the first time.
            this.ed.querySelectorAll('p, div, h1, h2, h3, h4, h5, h6, blockquote, li').forEach(function(el) {
                if (!el.hasAttribute('data-lne-tag')) el.setAttribute('data-lne-tag', el.tagName.toLowerCase());
            });
        }
        var btn = this.toolbar ? this.toolbar.querySelector('[data-cmd="showBlocks"]') : null;
        if (btn) btn.classList.toggle('active', on);
    }

    // ── Insert date/time (TinyMCE "insertdatetime") ─────────────────────────
    _insertDateTime() {
        this._saveSnap();
        var lang = (typeof getCurrentLanguage === 'function' ? getCurrentLanguage() : null) ||
                   (typeof window.currentLang !== 'undefined' ? window.currentLang : 'en');
        var locale = lang === 'ru' ? 'ru-RU' : lang === 'ua' ? 'uk-UA' : lang;
        var now = new Date(), text;
        try {
            text = now.toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' }) +
                ' ' + now.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
        } catch (e) { text = now.toLocaleString(); }
        document.execCommand('insertHTML', false, text);
        this._syncState();
    }

    // ── HTML source view/edit (TinyMCE "code" plugin) ───────────────────────
    // Pretty-printed with a small hand-rolled DOM-walking formatter (no
    // library) so nested blocks are readable/editable — but the added
    // indentation whitespace is only for display: on Apply it's stripped
    // back out (see _htmlCleanupWhitespace) before the HTML becomes real
    // note content, so it can never leak an extra visible space into the
    // rendered note. <pre>/<code> content is always left byte-for-byte
    // untouched since whitespace there is meaningful.
    _htmlBlockTags() {
        return ['P','DIV','H1','H2','H3','H4','H5','H6','BLOCKQUOTE','UL','OL','LI',
                'TABLE','THEAD','TBODY','TR','TD','TH','HR','PRE'];
    }

    _htmlHasBlockDescendant(node) {
        var blocks = this._htmlBlockTags();
        for (var i = 0; i < node.children.length; i++) {
            var c = node.children[i];
            if (blocks.indexOf(c.tagName) !== -1) return true;
            if (this._htmlHasBlockDescendant(c)) return true;
        }
        return false;
    }

    _prettyPrintHTML(html) {
        var self = this;
        var container = document.createElement('div');
        container.innerHTML = html;
        var blocks = this._htmlBlockTags();
        var voidTags = { BR: 1, HR: 1, IMG: 1, INPUT: 1 };

        function openTag(el) {
            var attrs = Array.prototype.map.call(el.attributes, function(a) {
                return ' ' + a.name + '="' + a.value.replace(/"/g, '&quot;') + '"';
            }).join('');
            return '<' + el.tagName.toLowerCase() + attrs + '>';
        }
        function closeTag(el) { return '</' + el.tagName.toLowerCase() + '>'; }
        function serializeInline(node) {
            if (node.nodeType === 3) return node.nodeValue;
            if (node.nodeType !== 1) return '';
            if (node.tagName === 'MATH') return node.outerHTML; // never touch MathML internals
            if (voidTags[node.tagName]) return openTag(node);
            return openTag(node) + Array.prototype.map.call(node.childNodes, serializeInline).join('') + closeTag(node);
        }
        function serializeBlock(node, depth) {
            var indent = '  '.repeat(depth);
            if (node.tagName === 'PRE') return indent + node.outerHTML + '\n'; // verbatim, whitespace-sensitive
            if (!self._htmlHasBlockDescendant(node)) return indent + serializeInline(node) + '\n';
            var out = indent + openTag(node) + '\n';
            var lineBuf = '';
            var flush = function() { if (lineBuf.trim()) out += indent + '  ' + lineBuf.trim() + '\n'; lineBuf = ''; };
            Array.prototype.forEach.call(node.childNodes, function(child) {
                if (child.nodeType === 1 && blocks.indexOf(child.tagName) !== -1) { flush(); out += serializeBlock(child, depth + 1); }
                else if (child.nodeType === 3) { if (child.nodeValue.trim()) lineBuf += child.nodeValue; }
                else if (child.nodeType === 1) { lineBuf += serializeInline(child); }
            });
            flush();
            return out + indent + closeTag(node) + '\n';
        }

        var result = '';
        Array.prototype.forEach.call(container.childNodes, function(top) {
            if (top.nodeType === 1) result += serializeBlock(top, 0);
            else if (top.nodeType === 3 && top.nodeValue.trim()) result += top.nodeValue.trim() + '\n';
        });
        return result.replace(/\n+$/, '');
    }

    // Strips only the indentation whitespace *we* introduced (any
    // whitespace-only text node that contains a newline), everywhere except
    // inside <pre>/<code> — so re-applying unedited pretty-printed HTML
    // round-trips back to the original, and hand-typed edits keep any real
    // spaces the user typed (those never contain a newline).
    _htmlCleanupWhitespace(container) {
        var walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
        var toRemove = [];
        var node;
        while ((node = walker.nextNode())) {
            if (!/\n/.test(node.nodeValue) || !/^\s*$/.test(node.nodeValue)) continue;
            if (node.parentNode && node.parentNode.closest && node.parentNode.closest('pre, code')) continue;
            toRemove.push(node);
        }
        toRemove.forEach(function(n) { n.parentNode.removeChild(n); });
    }

    _modalSourceView() {
        var self = this;
        var esc = function(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
        this._modal(this._('viewSource', 'HTML source'), 'bi bi-braces',
            '<textarea id="lne-src" class="lne-inp lne-src-ta" spellcheck="false">' + esc(this._prettyPrintHTML(this.getContent())) + '</textarea>' +
            '<p class="lne-hint">' + this._('viewSourceHint', 'Edit the raw HTML and apply — use with care.') + '</p>',
        function(ov, close) {
            var ta = ov.querySelector('#lne-src');
            self._saveSnap();
            self.ed.innerHTML = ta.value;
            self._htmlCleanupWhitespace(self.ed);
            self._cleanZeroWidthSpans(self.ed);
            self._initAll();
            self._saveSnap();
            self._updateStatusbar();
            self._syncState();
            close();
        }, true);
    }

    // ── Formula insertion ────────────────────────────────────────────────
    // A full MathJax/KaTeX integration would each add hundreds of KB of JS —
    // directly against this project's "close to zero dependencies" ethos.
    // Modern engines (Chromium 109+, Firefox, Safari 16.4+) render MathML
    // natively, so instead of shipping a rendering *library* we ship a small
    // hand-written parser that turns a short, readable text syntax
    // (a/b, x^2, sqrt(x), sum_(i=1)^n, pi, alpha, <=, ->, …) into a <math>
    // element the browser draws for free. Each formula keeps its source
    // string on the wrapper so it can be reopened and edited (double-click).
    _formulaExamples() {
        return [
            { key: 'formulaExQuadratic',  label: 'Quadratic formula',        src: 'x = (-b pm sqrt(b^2-4ac))/(2a)' },
            { key: 'formulaExPythagoras', label: 'Pythagorean theorem',      src: 'a^2+b^2=c^2' },
            { key: 'formulaExCircleArea', label: 'Circle area',              src: 'S = pi r^2' },
            { key: 'formulaExMassEnergy', label: 'Mass–energy equivalence',  src: 'E = m c^2' },
            { key: 'formulaExSum',        label: 'Sum',                      src: 'sum_(i=1)^n x_i' },
            { key: 'formulaExIntegral',   label: 'Definite integral',        src: 'int_a^b f(x) dx' },
            { key: 'formulaExLimit',      label: 'Limit',                    src: 'lim_(x->0) (sin x)/x = 1' },
            { key: 'formulaExEuler',      label: "Euler's identity",         src: 'e^(i pi) + 1 = 0' },
            { key: 'formulaExDerivative', label: 'Derivative',               src: '(df)/(dx) = lim_(h->0) (f(x+h)-f(x))/h' },
            { key: 'formulaExSqrt',       label: 'Square root',              src: 'sqrt(x^2+y^2)' }
        ];
    }

    _formulaSymbols() {
        return {
            pi:'π', alpha:'α', beta:'β', gamma:'γ', delta:'δ', epsilon:'ε', zeta:'ζ', eta:'η',
            theta:'θ', iota:'ι', kappa:'κ', lambda:'λ', mu:'μ', nu:'ν', xi:'ξ', rho:'ρ',
            sigma:'σ', tau:'τ', upsilon:'υ', phi:'φ', chi:'χ', psi:'ψ', omega:'ω',
            Gamma:'Γ', Delta:'Δ', Theta:'Θ', Lambda:'Λ', Xi:'Ξ', Pi:'Π', Sigma:'Σ', Phi:'Φ', Psi:'Ψ', Omega:'Ω',
            infinity:'∞', infty:'∞', partial:'∂', nabla:'∇', degree:'°',
            pm:'±', mp:'∓', cdot:'⋅', times:'×', divsym:'÷',
            le:'≤', leq:'≤', ge:'≥', geq:'≥', ne:'≠', neq:'≠', approx:'≈', equiv:'≡', propto:'∝',
            rarr:'→', larr:'←', harr:'↔', implies:'⇒', iff:'⇔',
            isin:'∈', notin:'∉', subset:'⊂', supset:'⊃', cup:'∪', cap:'∩',
            forall:'∀', exists:'∃', emptyset:'∅'
        };
    }

    _formulaFunctions() {
        return ['sin','cos','tan','cot','sec','csc','sinh','cosh','tanh','log','ln','lim','min','max','exp','det','gcd','arg','mod'];
    }

    _formulaBigOps() { return { sum:'∑', prod:'∏', int:'∫', oint:'∮', coprod:'∐' }; }

    // Tiny tokenizer + recursive-descent parser.
    //   expr  := term (('+'|'-'|'='|'<'|'>'|'<='|'>='|'!=') term)*
    //   term  := power (('*'|'/') power | power)*   -- '/' → fraction, juxtaposition → implicit product
    //   power := atom (('^'|'_') atom)*
    //   atom  := number | 'sqrt(' expr ')' | 'frac(' expr ',' expr ')' | name '(' expr ')' | name | '(' expr ')'
    _formulaTokenize(src) {
        var toks = [];
        var re = /\s*(->|<=|>=|!=|[A-Za-z]+|[0-9]+(?:\.[0-9]+)?|.)\s*/g;
        var m;
        while ((m = re.exec(src)) && m[1]) toks.push(m[1]);
        return toks;
    }

    _formulaParse(src) {
        var self = this;
        var toks = this._formulaTokenize(src);
        var pos = 0;
        function peek() { return toks[pos]; }
        function next() { return toks[pos++]; }
        function parseExpr() {
            var node = parseTerm();
            while (['+','-','=','<','>','<=','>=','!=','->'].indexOf(peek()) !== -1) {
                var op = next();
                node = { t: 'row', c: [node, { t: 'op', v: op === '->' ? '→' : op }, parseTerm()] };
            }
            return node;
        }
        function parseTerm() {
            var node = parsePower();
            while (peek() === '*' || peek() === '/' || (peek() !== undefined && /^[A-Za-z0-9(]/.test(peek()))) {
                if (peek() === '/') { next(); node = { t: 'frac', num: node, den: parsePower() }; }
                else if (peek() === '*') { next(); node = { t: 'row', c: [node, { t: 'op', v: '⋅' }, parsePower()] }; }
                else { node = { t: 'row', c: [node, parsePower()] }; }
            }
            return node;
        }
        function parsePower() {
            var node = parseAtom();
            while (peek() === '^' || peek() === '_') {
                var op = next();
                node = { t: op === '^' ? 'sup' : 'sub', base: node, script: parseAtom() };
            }
            return node;
        }
        function parseAtom() {
            var tk = peek();
            if (tk === undefined) return { t: 'row', c: [] };
            if (tk === '(') { next(); var e = parseExpr(); if (peek() === ')') next(); return { t: 'paren', c: e }; }
            if (/^[0-9]/.test(tk)) { next(); return { t: 'num', v: tk }; }
            if (/^[A-Za-z]+$/.test(tk)) {
                next();
                if (tk === 'sqrt' && peek() === '(') { next(); var inner = parseExpr(); if (peek() === ')') next(); return { t: 'sqrt', c: inner }; }
                if (tk === 'frac' && peek() === '(') {
                    next(); var a = parseExpr(); if (peek() === ',') next();
                    var b = parseExpr(); if (peek() === ')') next();
                    return { t: 'frac', num: a, den: b };
                }
                if (self._formulaFunctions().indexOf(tk) !== -1 || self._formulaBigOps()[tk] || self._formulaSymbols()[tk]) {
                    return { t: 'sym', v: tk };
                }
                return { t: 'id', v: tk };
            }
            next();
            return { t: 'op', v: tk === ',' ? ',' : tk };
        }
        return parseExpr();
    }

    _formulaEsc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

    _formulaNodeToMathML(node) {
        var self = this;
        if (!node) return '';
        var rec = function(n) { return self._formulaNodeToMathML(n); };
        var esc = function(s) { return self._formulaEsc(s); };
        switch (node.t) {
            case 'row':   return node.c.map(rec).join('');
            case 'paren': return '<mo>(</mo>' + rec(node.c) + '<mo>)</mo>';
            case 'num':   return '<mn>' + esc(node.v) + '</mn>';
            case 'op': {
                var opMap = { '<=':'≤', '>=':'≥', '!=':'≠' };
                return '<mo>' + esc(opMap[node.v] || node.v) + '</mo>';
            }
            case 'id':    return '<mi>' + esc(node.v) + '</mi>';
            case 'sym': {
                var big = this._formulaBigOps()[node.v];
                if (big) return '<mo>' + esc(big) + '</mo>';
                if (this._formulaFunctions().indexOf(node.v) !== -1) return '<mi mathvariant="normal">' + esc(node.v) + '</mi>';
                var sym = this._formulaSymbols()[node.v];
                return '<mi>' + esc(sym || node.v) + '</mi>';
            }
            case 'sqrt':  return '<msqrt>' + rec(node.c) + '</msqrt>';
            case 'frac':  return '<mfrac><mrow>' + rec(node.num) + '</mrow><mrow>' + rec(node.den) + '</mrow></mfrac>';
            case 'sup':   return '<msup><mrow>' + rec(node.base) + '</mrow><mrow>' + rec(node.script) + '</mrow></msup>';
            case 'sub':   return '<msub><mrow>' + rec(node.base) + '</mrow><mrow>' + rec(node.script) + '</mrow></msub>';
            default:      return '';
        }
    }

    _formulaToMathML(src) {
        var ast;
        try { ast = this._formulaParse(src); } catch (e) { ast = { t: 'id', v: src }; }
        return '<math xmlns="http://www.w3.org/1998/Math/MathML" class="lne-formula">' + this._formulaNodeToMathML(ast) + '</math>';
    }

    _makeFormulaWrapper(src) {
        var span = document.createElement('span');
        span.className = 'lne-formula-wrap';
        span.contentEditable = 'false';
        span.setAttribute('data-formula-src', src);
        span.title = this._('formulaEditHint', 'Double-click to edit');
        span.innerHTML = this._formulaToMathML(src);
        return span;
    }

    _insertFormula(src) {
        if (!src || !src.trim()) return;
        this._saveSnap();
        this._restoreRange();
        var wrapper = this._makeFormulaWrapper(src.trim());
        var sel = window.getSelection();
        if (sel && sel.rangeCount) {
            var r = sel.getRangeAt(0);
            r.deleteContents();
            r.insertNode(wrapper);
            this._ensureFormulaCaretSpacing();
            r.setStartAfter(wrapper); r.collapse(true);
            sel.removeAllRanges(); sel.addRange(r);
        } else { this.ed.appendChild(wrapper); this._ensureFormulaCaretSpacing(); }
        this._syncState();
    }

    _updateFormulaWrapper(wrapper, src) {
        if (!wrapper || !src || !src.trim()) return;
        this._saveSnap();
        wrapper.setAttribute('data-formula-src', src.trim());
        wrapper.innerHTML = this._formulaToMathML(src.trim());
        this._syncState();
    }

    _modalFormula(existingWrapper) {
        var self = this;
        var examples = this._formulaExamples();
        var exGrid = examples.map(function(ex, i) {
            return '<button type="button" class="lne-formula-ex" data-i="' + i + '">' + self._formulaToMathML(ex.src) +
                '<span class="lne-formula-ex-label">' + self._(ex.key, ex.label) + '</span></button>';
        }).join('');
        var initialSrc = existingWrapper ? (existingWrapper.getAttribute('data-formula-src') || '') : '';
        var escAttr = function(s) { return s.replace(/&/g,'&amp;').replace(/"/g,'&quot;'); };

        var r = this._modal(this._(existingWrapper ? 'formulaEditTitle' : 'insertFormula', existingWrapper ? 'Edit formula' : 'Insert formula'), 'bi bi-plus-slash-minus',
            '<div class="lne-tabs">' +
                '<button type="button" class="lne-tab' + (existingWrapper ? '' : ' lne-tab-a') + '" data-t="examples">' + this._('formulaExamples','Examples') + '</button>' +
                '<button type="button" class="lne-tab' + (existingWrapper ? ' lne-tab-a' : '') + '" data-t="custom">' + this._('formulaCustom','Custom') + '</button>' +
            '</div>' +
            '<div class="lne-tp" id="lne-tp-examples" style="' + (existingWrapper ? 'display:none' : '') + '"><div class="lne-formula-grid">' + exGrid + '</div></div>' +
            '<div class="lne-tp" id="lne-tp-custom" style="' + (existingWrapper ? '' : 'display:none') + '">' +
                '<input type="text" id="lne-formula-src" class="lne-inp" placeholder="a/b + sqrt(x^2+y^2)" value="' + escAttr(initialSrc) + '">' +
                '<div class="lne-formula-preview" id="lne-formula-preview">' + (initialSrc ? this._formulaToMathML(initialSrc) : '') + '</div>' +
                '<p class="lne-hint">' + this._formulaEsc(this._('formulaHint','a/b — fraction · x^n — power · x_n — index · sqrt(x) — root · frac(a,b) · pi, alpha, sum, int, infinity · <=, >=, !=, ->')) + '</p>' +
            '</div>',
        function(ov, close) {
            var onCustom = ov.querySelector('#lne-tp-custom').style.display !== 'none';
            if (onCustom) {
                var val = ov.querySelector('#lne-formula-src').value;
                if (existingWrapper) self._updateFormulaWrapper(existingWrapper, val);
                else self._insertFormula(val);
            }
            close();
        }, true);

        setTimeout(function() {
            r.ov.querySelectorAll('.lne-tab').forEach(function(btn) {
                btn.addEventListener('click', function() {
                    r.ov.querySelectorAll('.lne-tab').forEach(function(b) { b.classList.remove('lne-tab-a'); });
                    btn.classList.add('lne-tab-a');
                    r.ov.querySelector('#lne-tp-examples').style.display = (btn.dataset.t === 'examples') ? '' : 'none';
                    r.ov.querySelector('#lne-tp-custom').style.display = (btn.dataset.t === 'custom') ? '' : 'none';
                });
            });
            r.ov.querySelectorAll('.lne-formula-ex').forEach(function(btn) {
                btn.addEventListener('click', function() {
                    var ex = examples[+btn.getAttribute('data-i')];
                    if (existingWrapper) self._updateFormulaWrapper(existingWrapper, ex.src);
                    else self._insertFormula(ex.src);
                    r.close();
                });
            });
            var input = r.ov.querySelector('#lne-formula-src');
            var preview = r.ov.querySelector('#lne-formula-preview');
            input.addEventListener('input', function() {
                preview.innerHTML = input.value.trim() ? self._formulaToMathML(input.value) : '';
            });
        }, 0);
    }

    _insertTemplate(type) {
        this._saveSnap();
        var _ = this._.bind(this);
        var lang = (typeof getCurrentLanguage === 'function' ? getCurrentLanguage() : null) ||
                   (typeof window.currentLang !== 'undefined' ? window.currentLang : 'en');
        var today = new Date().toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'ua' ? 'uk-UA' : 'en-GB', { day:'2-digit', month:'short', year:'numeric' });
        var h = function(tag, cls, text) {
            return '<' + tag + (cls ? ' style="' + cls + '"' : '') + '>' + text + '</' + tag + '>';
        };
        var hr = '<hr style="border:none;border-top:1px solid rgba(9,139,56,.2);margin:12px 0;">';
        var br = '<p><br></p>';
        var meta = 'color:var(--text-secondary,#888);font-size:.9em';
        var thStyle = 'border:1px solid var(--border-color,#333);padding:6px 10px;background:var(--bg-secondary,#111)';
        var tdStyle = 'border:1px solid var(--border-color,#333);padding:6px 10px';

        var templates = {
            meeting: [
                h('h2','','<i class="bi bi-copy"></i> ' + _('tplMeetingTitle','Meeting Notes')),
                h('p',meta,'📅 ' + _('tplDate','Date') + ': ' + today + ' &nbsp;|&nbsp; 👥 ' + _('tplAttendees','Attendees') + ': '),
                hr,
                h('h3','','🎯 ' + _('tplAgenda','Agenda')),
                '<ol><li>' + _('tplTopic','Topic') + ' 1</li><li>' + _('tplTopic','Topic') + ' 2</li><li>' + _('tplTopic','Topic') + ' 3</li></ol>',
                h('h3','','💬 ' + _('tplDiscussion','Discussion')),
                h('p','',''),
                h('h3','','✅ ' + _('tplActionItems','Action Items')),
                '<ul><li>' + _('tplTaskOwnerDue','Task — Owner — Due date') + '</li><li>' + _('tplTaskOwnerDue','Task — Owner — Due date') + '</li></ul>',
                h('h3','','📌 ' + _('tplNextMeeting','Next Meeting')),
                h('p','',_('tplDate','Date') + ': &nbsp;&nbsp; ' + _('tplAgenda','Agenda') + ': '),
                br
            ].join(''),

            project: [
                h('h2','','🚀 ' + _('tplProjectTitle','Project Plan')),
                h('p',meta,'📅 ' + _('tplStart','Start') + ': ' + today + ' &nbsp;|&nbsp; 🏁 ' + _('tplDeadline','Deadline') + ': &nbsp;&nbsp; | ' + _('tplStatus','Status') + ': 🟡 ' + _('tplInProgress','In Progress')),
                hr,
                h('h3','','🎯 ' + _('tplGoal','Goal')),
                h('p','',''),
                h('h3','','📦 ' + _('tplDeliverables','Deliverables')),
                '<ul><li>' + _('tplDeliverable','Deliverable') + ' 1</li><li>' + _('tplDeliverable','Deliverable') + ' 2</li></ul>',
                h('h3','','🗓 ' + _('tplMilestones','Milestones')),
                '<table style="border-collapse:collapse;width:100%;margin:8px 0"><thead><tr>' +
                '<th style="' + thStyle + '">' + _('tplMilestone','Milestone') + '</th>' +
                '<th style="' + thStyle + '">' + _('tplDue','Due') + '</th>' +
                '<th style="' + thStyle + '">' + _('tplStatus','Status') + '</th>' +
                '</tr></thead><tbody>' +
                '<tr><td style="' + tdStyle + '">' + _('tplPhase','Phase') + ' 1</td><td style="' + tdStyle + '"></td><td style="' + tdStyle + '">🟡</td></tr>' +
                '<tr><td style="' + tdStyle + '">' + _('tplPhase','Phase') + ' 2</td><td style="' + tdStyle + '"></td><td style="' + tdStyle + '">⚪</td></tr>' +
                '</tbody></table>',
                h('h3','','⚠️ ' + _('tplRisks','Risks')),
                '<ul><li>' + _('tplRisk','Risk') + ' 1</li></ul>',
                br
            ].join(''),

            report: [
                h('h2','','📊 ' + _('tplReportTitle','Status Report')),
                h('p',meta,'📅 ' + today + ' &nbsp;|&nbsp; ' + _('tplPeriod','Period') + ': '),
                hr,
                h('h3','','🟢 ' + _('tplCompleted','Completed')),
                '<ul><li>' + _('tplItem','Item') + ' 1</li><li>' + _('tplItem','Item') + ' 2</li></ul>',
                h('h3','','🟡 ' + _('tplInProgress','In Progress')),
                '<ul><li>' + _('tplItem','Item') + ' 1 — <em>ETA: </em></li></ul>',
                h('h3','','🔴 ' + _('tplBlocked','Blocked')),
                '<ul><li>' + _('tplBlocker','Blocker') + ' — <em>' + _('tplReason','Reason') + ': </em></li></ul>',
                h('h3','','📈 ' + _('tplMetrics','Metrics')),
                h('p','',''),
                h('h3','','🔜 ' + _('tplNextSteps','Next Steps')),
                '<ol><li>' + _('tplStep','Step') + ' 1</li><li>' + _('tplStep','Step') + ' 2</li></ol>',
                br
            ].join(''),

            brainstorm: [
                h('h2','','💡 ' + _('tplBrainstormTitle','Brainstorm')),
                h('p',meta,'📅 ' + today + ' &nbsp;|&nbsp; ' + _('tplTopic','Topic') + ': '),
                hr,
                h('h3','','🧠 ' + _('tplRawIdeas','Raw Ideas')),
                '<ul><li>' + _('tplIdea','Idea') + ' 1</li><li>' + _('tplIdea','Idea') + ' 2</li><li>' + _('tplIdea','Idea') + ' 3</li><li>' + _('tplIdea','Idea') + ' 4</li></ul>',
                h('h3','','⭐ ' + _('tplTopPicks','Top Picks')),
                '<ol><li></li><li></li></ol>',
                h('h3','','❓ ' + _('tplQuestionsExplore','Questions to Explore')),
                '<ul><li></li></ul>',
                h('h3','','<i class="bi bi-link-45deg"></i> ' + _('tplResources','Resources')),
                '<ul><li></li></ul>',
                br
            ].join(''),

            lecture: [
                h('h2','','📖 ' + _('tplLectureTitle','Lecture Notes')),
                h('p',meta,'📅 ' + today + ' &nbsp;|&nbsp; ' + _('tplSubject','Subject') + ': &nbsp;&nbsp; | ' + _('tplLecturer','Lecturer') + ': '),
                hr,
                h('h3','','🎯 ' + _('tplKeyConcepts','Key Concepts')),
                '<ul><li>' + _('tplConcept','Concept') + ' 1</li><li>' + _('tplConcept','Concept') + ' 2</li></ul>',
                h('h3','','<i class="bi bi-filetype-md"></i> ' + _('tplNotes','Notes')),
                h('p','',''),
                h('h3','','💡 ' + _('tplImportantQuotes','Important Quotes')),
                '<blockquote style="border-left:3px solid rgba(9,139,56,.5);margin:8px 0;padding:6px 12px;color:var(--text-secondary,#aaa)"><em>' + _('tplQuoteHere','Quote here') + '</em></blockquote>',
                h('h3','','❓ ' + _('tplQuestions','Questions')),
                '<ul><li></li></ul>',
                h('h3','','📚 ' + _('tplReferences','References')),
                '<ul><li></li></ul>',
                br
            ].join(''),

            flashcard: [
                h('h2','','🃏 ' + _('tplFlashcardTitle','Flashcard')),
                h('p',meta,'📅 ' + today + ' &nbsp;|&nbsp; ' + _('tplTopic','Topic') + ': '),
                hr,
                h('h3','color:#2bc960','❓ ' + _('tplQuestion','Question')),
                h('p','min-height:3em;padding:10px;background:var(--bg-secondary,#111);border-radius:8px;border:1px solid var(--border-color,#333)',''),
                h('h3','color:#2bc960','✅ ' + _('tplAnswer','Answer')),
                h('p','min-height:3em;padding:10px;background:var(--bg-secondary,#111);border-radius:8px;border:1px solid var(--border-color,#333)',''),
                h('h3','','<i class="bi bi-link-45deg"></i> ' + _('tplRelated','Related')),
                h('p','',''),
                br
            ].join(''),

            research: [
                h('h2','','🔬 ' + _('tplResearchTitle','Research Notes')),
                h('p',meta,'📅 ' + today + ' &nbsp;|&nbsp; ' + _('tplTopic','Topic') + ': '),
                hr,
                h('h3','','🎯 ' + _('tplResearchQuestion','Research Question')),
                h('p','',''),
                h('h3','','📚 ' + _('tplSources','Sources')),
                '<ol><li><a href="#">' + _('tplSource','Source') + ' 1</a> — ' + _('tplKeyFinding','Key finding') + ': </li></ol>',
                h('h3','','🔍 ' + _('tplFindings','Findings')),
                '<ul><li>' + _('tplFinding','Finding') + ' 1</li></ul>',
                h('h3','','⚖️ ' + _('tplAnalysis','Analysis')),
                h('p','',''),
                h('h3','','📌 ' + _('tplConclusion','Conclusion')),
                h('p','',''),
                br
            ].join(''),

            daily: [
                h('h2','','☀️ ' + _('tplDailyTitle','Daily Planner') + ' — ' + today),
                hr,
                h('h3','','🎯 ' + _('tplTop3','Top 3 Priorities')),
                '<ol><li></li><li></li><li></li></ol>',
                h('h3','','⏰ ' + _('tplSchedule','Schedule')),
                '<table style="border-collapse:collapse;width:100%;margin:8px 0"><tbody>' +
                [_('tplMorning','Morning'), _('tplAfternoon','Afternoon'), _('tplEvening','Evening')].map(function(t) {
                    return '<tr><td style="' + tdStyle + ';width:110px;color:var(--text-secondary,#888)">' + t + '</td><td style="' + tdStyle + '"></td></tr>';
                }).join('') +
                '</tbody></table>',
                h('h3','','✅ ' + _('tplTasks','Tasks')),
                '<ul><li>' + _('tplTask','Task') + ' 1</li><li>' + _('tplTask','Task') + ' 2</li></ul>',
                h('h3','','💭 ' + _('tplReflections','Notes & Reflections')),
                h('p','',''),
                br
            ].join(''),

            weekly: [
                h('h2','','📅 ' + _('tplWeeklyTitle','Weekly Review')),
                h('p',meta,_('tplWeekOf','Week of') + ': ' + today),
                hr,
                h('h3','','🏆 ' + _('tplWins','Wins This Week')),
                '<ul><li></li><li></li></ul>',
                h('h3','','😓 ' + _('tplChallenges','Challenges')),
                '<ul><li></li></ul>',
                h('h3','','📊 ' + _('tplProgressGoals','Progress on Goals')),
                '<ul><li>' + _('tplGoalItem','Goal') + ' 1 — <strong>%</strong> ' + _('tplComplete','complete') + '</li><li>' + _('tplGoalItem','Goal') + ' 2 — <strong>%</strong> ' + _('tplComplete','complete') + '</li></ul>',
                h('h3','','🔜 ' + _('tplNextWeekFocus','Next Week Focus')),
                '<ol><li></li><li></li><li></li></ol>',
                h('h3','','💡 ' + _('tplLessonsLearned','Lessons Learned')),
                h('p','',''),
                br
            ].join(''),

            goals: [
                h('h2','','🏆 ' + _('tplGoalsTitle','Goals & OKR')),
                h('p',meta,'📅 ' + today + ' &nbsp;|&nbsp; ' + _('tplQuarter','Quarter') + ': '),
                hr,
                h('h3','','🎯 ' + _('tplObjective','Objective')),
                h('p','padding:10px;background:var(--bg-secondary,#111);border-radius:8px;border-left:3px solid rgba(9,139,56,.6)',''),
                h('h3','','📏 ' + _('tplKeyResults','Key Results')),
                '<ol>' +
                '<li>KR1: <strong>' + _('tplTarget','Target') + ':</strong> &nbsp; <strong>' + _('tplCurrent','Current') + ':</strong> </li>' +
                '<li>KR2: <strong>' + _('tplTarget','Target') + ':</strong> &nbsp; <strong>' + _('tplCurrent','Current') + ':</strong> </li>' +
                '<li>KR3: <strong>' + _('tplTarget','Target') + ':</strong> &nbsp; <strong>' + _('tplCurrent','Current') + ':</strong> </li>' +
                '</ol>',
                h('h3','','🗺 ' + _('tplActionPlan','Action Plan')),
                '<ul><li>' + _('tplAction','Action') + ' 1</li><li>' + _('tplAction','Action') + ' 2</li></ul>',
                h('h3','','📈 ' + _('tplProgress','Progress')),
                h('p','','0% ░░░░░░░░░░ 100%'),
                br
            ].join(''),

            habit: [
                h('h2','','✅ ' + _('tplHabitTitle','Habit Tracker')),
                h('p',meta,'📅 ' + today),
                hr,
                '<table style="border-collapse:collapse;width:100%;margin:8px 0"><thead><tr>' +
                '<th style="' + thStyle + ';text-align:left">' + _('tplHabitName','Habit') + '</th>' +
                ['M','T','W','T','F','S','S'].map(function(d) {
                    return '<th style="' + thStyle + ';text-align:center;width:32px">' + d + '</th>';
                }).join('') +
                '<th style="' + thStyle + ';text-align:center">%</th>' +
                '</tr></thead><tbody>' +
                [1,2,3,4].map(function(i) {
                    return '<tr><td style="' + tdStyle + '">' + _('tplHabitName','Habit') + ' ' + i + '</td>' +
                    '⬜⬜⬜⬜⬜⬜⬜'.split('').map(function(c) {
                        return '<td style="' + tdStyle + ';text-align:center">' + c + '</td>';
                    }).join('') +
                    '<td style="' + tdStyle + ';text-align:center">0%</td></tr>';
                }).join('') +
                '</tbody></table>',
                h('h3','','💭 ' + _('tplReflections','Reflection')),
                h('p','',''),
                br
            ].join('')
        };

        var html = templates[type];
        if (html) this._insertHTML(html);
        this._initContextToolbars && this._initContextToolbars();
    }

    // ── Custom (user-created) templates ─────────────────────────────────
    // Stored in localStorage as a flat list shared across all notes/editor
    // instances: [{ id, name, html, icon, category, createdAt }]

    _escHtml(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) {
            return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c];
        });
    }

    _ctplLoad() {
        try {
            var raw = localStorage.getItem(LNE_CUSTOM_TPL_KEY);
            var list = raw ? JSON.parse(raw) : [];
            return Array.isArray(list) ? list : [];
        } catch (e) { return []; }
    }

    _ctplSave(list) {
        try { localStorage.setItem(LNE_CUSTOM_TPL_KEY, JSON.stringify(list)); return true; }
        catch (e) { return false; /* quota exceeded / storage unavailable */ }
    }

    _ctplUpdateBadge() {
        if (!this.toolbar) return;
        var badge = this.toolbar.querySelector('.lne-tpl-count');
        if (!badge) return;
        var count = this._ctplLoad().length;
        if (count > 0) { badge.textContent = count > 99 ? '99+' : String(count); badge.style.display = ''; }
        else { badge.style.display = 'none'; }
    }

    _ctplCatLabel(cat) {
        var _ = this._.bind(this);
        var map = {
            business: _('tplCatBusiness','Business'),
            study: _('tplCatStudy','Study'),
            planning: _('tplCatPlanning','Planning'),
            personal: _('tplCatPersonal','Personal'),
            other: _('tplCatOther','Other')
        };
        return map[cat] || map.other;
    }

    // Locale tag for Intl formatting — app's internal language codes mostly
    // match BCP-47, except Ukrainian ('ua' → 'uk')
    _ctplLocaleTag() {
        var map = { ua:'uk', en:'en', ru:'ru', pl:'pl', cs:'cs', sk:'sk', bg:'bg', hr:'hr', sr:'sr', bs:'bs', mk:'mk', sl:'sl' };
        var lang = window.currentLang || 'en';
        return map[lang] || lang;
    }

    _ctplCap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

    // Expands {{date}}, {{time}}, {{weekday}}, {{datetime}} at insertion time
    // (not at save time), formatted for the app's current language.
    _ctplExpandVars(html) {
        if (!html || html.indexOf('{{') === -1) return html;
        var self = this;
        var now = new Date();
        var locale = this._ctplLocaleTag();
        var vars;
        try {
            vars = {
                date:     self._ctplCap(new Intl.DateTimeFormat(locale, { day:'numeric', month:'long', year:'numeric' }).format(now)),
                time:     new Intl.DateTimeFormat(locale, { hour:'2-digit', minute:'2-digit' }).format(now),
                weekday:  self._ctplCap(new Intl.DateTimeFormat(locale, { weekday:'long' }).format(now)),
                datetime: self._ctplCap(new Intl.DateTimeFormat(locale, { dateStyle:'long', timeStyle:'short' }).format(now))
            };
        } catch (e) {
            vars = { date: now.toLocaleDateString(), time: now.toLocaleTimeString(), weekday: '', datetime: now.toLocaleString() };
        }
        return html.replace(/\{\{\s*(date|time|weekday|datetime)\s*\}\}/gi, function(m, key) {
            var v = vars[key.toLowerCase()];
            return (v != null && v !== '') ? v : m;
        });
    }

    // Sanitizes template HTML through the same DOMPurify profile the rest of
    // the app uses for untrusted content (imports, note previews) — allows
    // the editor's own media/checklist/table markup but strips scripts,
    // event handlers and anything else that isn't on the allow-list.
    _ctplSanitizeHtml(html) {
        if (typeof html !== 'string') return '';
        if (html.length > 300000) html = html.slice(0, 300000); // hard cap per template
        if (window.DOMPurify) {
            return window.DOMPurify.sanitize(html, {
                ADD_TAGS: ['iframe', 'video', 'source'],
                ADD_ATTR: ['allowfullscreen', 'frameborder', 'scrolling', 'allow', 'src', 'width', 'height', 'controls', 'autoplay', 'muted', 'loop']
            });
        }
        // DOMPurify is a hard dependency of the app itself (index.js aborts
        // without it) — this branch should be unreachable. If it's ever hit,
        // fail safe: escape to plain text instead of inserting raw markup.
        var d = document.createElement('div'); d.textContent = html; return d.innerHTML;
    }

    _ctplExportAll() {
        var list = this._ctplLoad();
        var payload = { app: 'local-notes', type: 'custom-templates', version: 1, exportedAt: Date.now(), templates: list };
        var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        var d = new Date();
        var pad = function(n) { return String(n).padStart(2, '0'); };
        a.href = url;
        a.download = 'local-notes-templates-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function() { URL.revokeObjectURL(url); }, 2000);
    }

    // Imports templates from a user-picked JSON file. Every field is
    // validated and untrusted HTML is run through _ctplSanitizeHtml before
    // it ever touches localStorage or the DOM — imported files are treated
    // exactly like any other untrusted input (e.g. a shared .note file).
    _ctplImportFromFile(file, cb) {
        var self = this;
        if (!file) { cb(false, 'badFormat'); return; }
        if (file.size > 2 * 1024 * 1024) { cb(false, 'tooLarge'); return; } // 2MB cap
        var reader = new FileReader();
        reader.onload = function() {
            try {
                var data = JSON.parse(String(reader.result || ''));
                var incoming = Array.isArray(data) ? data : (data && Array.isArray(data.templates) ? data.templates : null);
                if (!incoming) { cb(false, 'badFormat'); return; }

                var MAX_TOTAL = 300;
                var existing = self._ctplLoad();
                var added = 0;

                incoming.slice(0, MAX_TOTAL).forEach(function(raw, i) {
                    if (!raw || typeof raw !== 'object') return;
                    var name = String(raw.name == null ? '' : raw.name).trim().slice(0, 60);
                    var html = self._ctplSanitizeHtml(raw.html);
                    var plainCheck = html.replace(/<[^>]*>/g, '').trim();
                    if (!name || (!plainCheck && !/<img|<table|<iframe/i.test(html))) return;
                    var icon = LNE_CTPL_ICONS.indexOf(raw.icon) !== -1 ? raw.icon : LNE_CTPL_ICONS[0];
                    var category = LNE_CTPL_CATEGORIES.indexOf(raw.category) !== -1 ? raw.category : 'other';
                    existing.unshift({
                        id: 'ct' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + i,
                        name: name, html: html, icon: icon, category: category, createdAt: Date.now()
                    });
                    added++;
                });

                if (added === 0) { cb(false, 'badFormat'); return; }
                if (existing.length > MAX_TOTAL) existing = existing.slice(0, MAX_TOTAL);
                var ok = self._ctplSave(existing);
                cb(ok, ok ? 'ok' : 'quota', added);
            } catch (e) { cb(false, 'badFormat'); }
        };
        reader.onerror = function() { cb(false, 'badFormat'); };
        reader.readAsText(file);
    }

    _modalCustomTemplates() {
        var self = this;
        var _ = this._.bind(this);

        var renderBody = function() {
            var list = self._ctplLoad();
            var grouped = {};
            LNE_CTPL_CATEGORIES.forEach(function(c) { grouped[c] = []; });
            list.forEach(function(tpl) {
                var cat = LNE_CTPL_CATEGORIES.indexOf(tpl.category) !== -1 ? tpl.category : 'other';
                grouped[cat].push(tpl);
            });

            var listHtml;
            if (!list.length) {
                listHtml = '<p class="lne-hint lne-ctpl-empty">' + _('tplCustomEmpty', "You don't have any templates yet. Fill the editor and save it above.") + '</p>';
            } else {
                listHtml = LNE_CTPL_CATEGORIES.map(function(cat) {
                    var items = grouped[cat];
                    if (!items.length) return '';
                    return '<div class="lne-ctpl-group">' +
                        '<div class="lne-ctpl-group-hd">' + self._ctplCatLabel(cat) + '</div>' +
                        items.map(function(tpl) {
                            var icon = LNE_CTPL_ICONS.indexOf(tpl.icon) !== -1 ? tpl.icon : LNE_CTPL_ICONS[0];
                            return '<div class="lne-ctpl-item" data-id="' + self._escHtml(tpl.id) + '">' +
                                '<button type="button" class="lne-ctpl-insert" title="' + _('tplCustomInsert','Insert') + '">' +
                                    '<i class="bi ' + icon + '"></i>' +
                                    '<span class="lne-ctpl-name">' + self._escHtml(tpl.name) + '</span>' +
                                '</button>' +
                                '<button type="button" class="lne-ctpl-del" title="' + _('tplCustomDelete','Delete') + '"><i class="bi bi-trash3"></i></button>' +
                            '</div>';
                        }).join('') +
                    '</div>';
                }).join('');
            }

            var iconOptions = LNE_CTPL_ICONS.map(function(ic, i) {
                return '<button type="button" class="lne-ctpl-ico' + (i === 0 ? ' lne-ctpl-ico-sel' : '') + '" data-icon="' + ic + '" title="' + ic + '"><i class="bi ' + ic + '"></i></button>';
            }).join('');

            var catOptions = LNE_CTPL_CATEGORIES.map(function(cat) {
                return '<option value="' + cat + '">' + self._ctplCatLabel(cat) + '</option>';
            }).join('');

            return '<div class="lne-fg">' +
                    '<label>' + _('tplCustomName','Template name') + '</label>' +
                    '<input type="text" class="lne-inp lne-ctpl-name-inp" maxlength="60" placeholder="' + _('tplCustomNamePh','e.g. Weekly standup') + '">' +
                '</div>' +
                '<div class="lne-row lne-ctpl-metarow">' +
                    '<div class="lne-fg">' +
                        '<label>' + _('tplCustomCategory','Category') + '</label>' +
                        '<select class="lne-inp lne-ctpl-cat-inp">' + catOptions + '</select>' +
                    '</div>' +
                    '<div class="lne-fg">' +
                        '<label>' + _('tplCustomIcon','Icon') + '</label>' +
                        '<div class="lne-ctpl-icogrid">' + iconOptions + '</div>' +
                    '</div>' +
                '</div>' +
                '<p class="lne-hint lne-ctpl-vars-hint">' + _('tplCustomVarsHint','Supported variables: {{date}}, {{time}}, {{weekday}}') + '</p>' +
                '<button type="button" class="lne-mbtn lne-mbtn-pri lne-ctpl-save"><i class="bi bi-floppy"></i> ' + _('tplCustomSaveCurrent','Save current note as template') + '</button>' +
                '<p class="lne-hint lne-ctpl-warn" style="display:none"></p>' +
                '<div class="lne-ctpl-divider"></div>' +
                '<div class="lne-ctpl-toolbar">' +
                    '<button type="button" class="lne-ctpl-tbtn lne-ctpl-export"><i class="bi bi-download"></i> ' + _('tplCustomExport','Export') + '</button>' +
                    '<button type="button" class="lne-ctpl-tbtn lne-ctpl-import"><i class="bi bi-upload"></i> ' + _('tplCustomImport','Import') + '</button>' +
                    '<input type="file" class="lne-ctpl-import-inp" accept="application/json,.json" style="display:none">' +
                '</div>' +
                listHtml;
        };

        var r = this._modal(_('tplCustomTitle','My Templates'), 'bi bi-bookmark-star', renderBody(), function() {}, true);
        r.ov.classList.add('lne-ctpl-modal');
        var okBtn = r.ov.querySelector('.lne-mok');
        if (okBtn) okBtn.style.display = 'none';

        var wire = function() {
            var nameInp = r.ov.querySelector('.lne-ctpl-name-inp');
            var warn = r.ov.querySelector('.lne-ctpl-warn');
            var showWarn = function(msg) { if (warn) { warn.textContent = msg; warn.style.display = 'block'; } };
            var hideWarn = function() { if (warn) warn.style.display = 'none'; };
            var selectedIcon = LNE_CTPL_ICONS[0];

            r.ov.querySelectorAll('.lne-ctpl-ico').forEach(function(btn) {
                btn.addEventListener('click', function() {
                    r.ov.querySelectorAll('.lne-ctpl-ico').forEach(function(b) { b.classList.remove('lne-ctpl-ico-sel'); });
                    btn.classList.add('lne-ctpl-ico-sel');
                    selectedIcon = btn.dataset.icon;
                });
            });

            var saveBtn = r.ov.querySelector('.lne-ctpl-save');
            if (saveBtn) saveBtn.addEventListener('click', function() {
                hideWarn();
                var name = (nameInp.value || '').trim();
                if (!name) { showWarn(_('tplCustomNameRequired','Enter a template name')); nameInp.focus(); return; }
                var html = self.ed.innerHTML;
                var plain = self.ed.innerText.trim();
                if (!plain && !/<img|<table|<iframe/i.test(html)) {
                    showWarn(_('tplCustomEmptyContent','Editor is empty — write something before saving as a template'));
                    return;
                }
                var catSel = r.ov.querySelector('.lne-ctpl-cat-inp');
                var category = (catSel && LNE_CTPL_CATEGORIES.indexOf(catSel.value) !== -1) ? catSel.value : 'other';
                var list = self._ctplLoad();
                list.unshift({
                    id: 'ct' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
                    name: name,
                    html: html,
                    icon: selectedIcon,
                    category: category,
                    createdAt: Date.now()
                });
                var ok = self._ctplSave(list);
                if (!ok) { showWarn(_('tplCustomStorageFull','Not enough storage to save more templates')); return; }
                self._ctplUpdateBadge();
                refresh();
            });

            r.ov.querySelectorAll('.lne-ctpl-insert').forEach(function(btn) {
                btn.addEventListener('click', function() {
                    var item = btn.closest('.lne-ctpl-item');
                    var id = item && item.dataset.id;
                    var tpl = self._ctplLoad().find(function(t) { return t.id === id; });
                    if (!tpl) return;
                    self._insertHTML(self._ctplExpandVars(tpl.html));
                    r.close();
                });
            });

            r.ov.querySelectorAll('.lne-ctpl-del').forEach(function(btn) {
                btn.addEventListener('click', function(e) {
                    e.stopPropagation();
                    if (!btn.classList.contains('lne-ctpl-del-confirm')) {
                        btn.classList.add('lne-ctpl-del-confirm');
                        btn.innerHTML = '<i class="bi bi-check-lg"></i>';
                        btn.title = _('tplCustomConfirmDelete','Delete?');
                        setTimeout(function() {
                            if (!btn.isConnected) return;
                            btn.classList.remove('lne-ctpl-del-confirm');
                            btn.innerHTML = '<i class="bi bi-trash3"></i>';
                            btn.title = _('tplCustomDelete','Delete');
                        }, 2500);
                        return;
                    }
                    var item = btn.closest('.lne-ctpl-item');
                    var id = item && item.dataset.id;
                    var list = self._ctplLoad().filter(function(t) { return t.id !== id; });
                    self._ctplSave(list);
                    self._ctplUpdateBadge();
                    refresh();
                });
            });

            var exportBtn = r.ov.querySelector('.lne-ctpl-export');
            if (exportBtn) exportBtn.addEventListener('click', function() {
                if (!self._ctplLoad().length) { showWarn(_('tplCustomExportEmpty','Nothing to export yet')); return; }
                hideWarn();
                self._ctplExportAll();
            });

            var importBtn = r.ov.querySelector('.lne-ctpl-import');
            var importInp = r.ov.querySelector('.lne-ctpl-import-inp');
            if (importBtn && importInp) {
                importBtn.addEventListener('click', function() { importInp.click(); });
                importInp.addEventListener('change', function() {
                    var file = importInp.files && importInp.files[0];
                    importInp.value = '';
                    if (!file) return;
                    hideWarn();
                    self._ctplImportFromFile(file, function(ok, reason) {
                        if (ok) {
                            self._ctplUpdateBadge();
                            refresh();
                        } else {
                            var msgs = {
                                tooLarge: _('tplImportTooLarge','File is too large (max 2 MB)'),
                                badFormat: _('tplImportBadFormat','Invalid or empty templates file'),
                                quota: _('tplCustomStorageFull','Not enough storage to save more templates')
                            };
                            showWarn(msgs[reason] || msgs.badFormat);
                        }
                    });
                });
            }
        };

        var refresh = function() {
            var body = r.ov.querySelector('.lne-mbody');
            if (body) body.innerHTML = renderBody();
            wire();
            var inp = r.ov.querySelector('.lne-ctpl-name-inp');
            var isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
            if (inp && !isTouchDevice) inp.focus();
        };

        wire();
    }

    // ── Wiki-links (note-to-note links) ─────────────────────────────────
    // Typing "[[query" opens an autocomplete popup (fed by options.onWikiLinkSearch,
    // wired by the app to search notesDB) and inserts an atomic
    // <span class="lne-wikilink" data-note-id="..."> chip on selection.
    // Clicking a chip calls options.onWikiLinkOpen(id). Fully inert (never
    // triggers) if the host page doesn't pass those two callbacks.

    _escWikiAttr(s) { return this._escHtml(s).replace(/`/g, '&#96;'); }

    _onWikiLinkTyping() {
        if (!this.options.onWikiLinkSearch) return;
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) { this._closeWikiPopup(); return; }
        var node = sel.anchorNode;
        if (!node || node.nodeType !== 3 || !this.ed.contains(node)) { this._closeWikiPopup(); return; }
        var textBefore = node.textContent.slice(0, sel.anchorOffset);
        var m = textBefore.match(/\[\[([^\[\]]{0,80})$/);
        if (!m) { this._closeWikiPopup(); return; }

        var self = this;
        var query = m[1];
        this._wikiQueryNode = node;
        this._wikiQueryLen = m[0].length; // "[[" + query, chars to remove on selection
        this._wikiQueryToken = (this._wikiQueryToken || 0) + 1;
        var token = this._wikiQueryToken;

        Promise.resolve(this.options.onWikiLinkSearch(query)).then(function (results) {
            if (token !== self._wikiQueryToken) return; // stale — a newer keystroke superseded this lookup
            self._renderWikiPopup(Array.isArray(results) ? results : []);
        }).catch(function () { self._closeWikiPopup(); });
    }

    _renderWikiPopup(results) {
        var self = this;
        if (!results.length) { this._closeWikiPopup(); return; }
        if (!this._wikiPopup) {
            this._wikiPopup = document.createElement('div');
            this._wikiPopup.className = 'lne-wikipop';
            document.body.appendChild(this._wikiPopup);
            if (!this._wikiOutsideHandler) {
                this._wikiOutsideHandler = function (e) {
                    if (self._wikiPopup && !self._wikiPopup.contains(e.target)) self._closeWikiPopup();
                };
                document.addEventListener('mousedown', this._wikiOutsideHandler);
            }
        }
        this._wikiItems = results.slice(0, 8);
        this._wikiActive = 0;
        this._wikiPopup.innerHTML = this._wikiItems.map(function (r, i) {
            return '<div class="lne-wikipop-item' + (i === 0 ? ' lne-wikipop-active' : '') + '" data-idx="' + i + '">' +
                '<i class="bi bi-file-earmark-text"></i><span>' + self._escHtml(r.title) + '</span>' +
            '</div>';
        }).join('');
        this._wikiPopup.querySelectorAll('.lne-wikipop-item').forEach(function (el) {
            el.addEventListener('mousedown', function (e) {
                e.preventDefault(); // keep editor selection/focus intact
                self._wikiActive = parseInt(el.dataset.idx, 10);
                self._wikiPopupSelect();
            });
        });
        this._positionWikiPopup();
    }

    _positionWikiPopup() {
        if (!this._wikiPopup) return;
        var sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return;
        var rect = sel.getRangeAt(0).getClientRects()[0] || sel.getRangeAt(0).getBoundingClientRect();
        if (!rect) return;
        var top = rect.bottom + 4;
        var left = rect.left;
        var popW = 260;
        if (left + popW > window.innerWidth - 8) left = Math.max(8, window.innerWidth - popW - 8);
        // Flip above the caret if there isn't room below
        if (top + 220 > window.innerHeight) top = Math.max(8, rect.top - 4 - 220);
        this._wikiPopup.style.top = top + 'px';
        this._wikiPopup.style.left = left + 'px';
    }

    _wikiPopupMove(dir) {
        if (!this._wikiItems || !this._wikiItems.length) return;
        this._wikiActive = (this._wikiActive + dir + this._wikiItems.length) % this._wikiItems.length;
        var self = this;
        this._wikiPopup.querySelectorAll('.lne-wikipop-item').forEach(function (el, i) {
            el.classList.toggle('lne-wikipop-active', i === self._wikiActive);
        });
        var activeEl = this._wikiPopup.querySelector('.lne-wikipop-active');
        if (activeEl) activeEl.scrollIntoView({ block: 'nearest' });
    }

    _wikiPopupSelect() {
        if (!this._wikiItems || !this._wikiItems.length || !this._wikiQueryNode) { this._closeWikiPopup(); return; }
        var item = this._wikiItems[this._wikiActive] || this._wikiItems[0];
        var node = this._wikiQueryNode;
        var sel = window.getSelection();
        if (!sel || !node.isConnected) { this._closeWikiPopup(); return; }

        this._saveSnap();
        // Remove the typed "[[query" text, then insert the link chip in its place
        var range = document.createRange();
        var endOffset = sel.rangeCount ? sel.getRangeAt(0).endOffset : node.textContent.length;
        var startOffset = Math.max(0, endOffset - this._wikiQueryLen);
        range.setStart(node, startOffset);
        range.setEnd(node, endOffset);
        range.deleteContents();

        var chip = document.createElement('span');
        chip.className = 'lne-wikilink';
        chip.setAttribute('contenteditable', 'false');
        chip.setAttribute('data-note-id', String(item.id));
        chip.innerHTML = '<i class="bi bi-file-earmark-text"></i><span class="lne-wikilink-label">' + this._escHtml(item.title) + '</span>';
        range.insertNode(chip);

        var space = document.createTextNode('\u00A0');
        chip.parentNode.insertBefore(space, chip.nextSibling);
        var after = document.createRange();
        after.setStartAfter(space);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);

        this._closeWikiPopup();
        this._initWikiLinks();
        this._syncState();
        this.ed.focus();
    }

    _closeWikiPopup() {
        if (this._wikiPopup && this._wikiPopup.parentNode) this._wikiPopup.parentNode.removeChild(this._wikiPopup);
        this._wikiPopup = null;
        this._wikiItems = null;
        this._wikiQueryNode = null;
        this._wikiQueryToken = (this._wikiQueryToken || 0) + 1; // invalidate any in-flight search
    }

    // Toolbar entry point — types "[[" at the caret to kick off the same
    // autocomplete flow as manual typing (no separate modal needed)
    _triggerWikiLinkPopup() {
        if (!this.options.onWikiLinkSearch) return;
        this._saveSnap();
        this._restoreRange();
        document.execCommand('insertText', false, '[[');
        this._onWikiLinkTyping();
    }

    _initWikiLinks() {
        var self = this;
        this.ed.querySelectorAll('.lne-wikilink').forEach(function (chip) {
            // Migrate legacy chips (plain text node, no wrapping label) so
            // the ellipsis-truncation CSS on .lne-wikilink-label applies to
            // links that were saved before that markup existed.
            if (!chip.querySelector('.lne-wikilink-label')) {
                var icon = chip.querySelector('i');
                var label = document.createElement('span');
                label.className = 'lne-wikilink-label';
                var toMove = [];
                chip.childNodes.forEach(function (n) { if (n !== icon) toMove.push(n); });
                toMove.forEach(function (n) { label.appendChild(n); });
                chip.appendChild(label);
            }
            if (chip._lneWikiBound) return;
            chip._lneWikiBound = true;
            chip.setAttribute('contenteditable', 'false');
            // mousedown (not click) — same reliable pattern used for the
            // popup items: fires before the browser's native "place caret
            // next to atomic contenteditable=false node" handling can
            // interfere, and preventDefault keeps editor focus/selection
            // from jumping around before we navigate away.
            chip.addEventListener('mousedown', function (e) {
                e.preventDefault();
                e.stopPropagation();
                if (chip.classList.contains('lne-wikilink-loading')) return; // already opening — ignore repeat clicks
                var id = chip.getAttribute('data-note-id');
                if (!id || !self.options.onWikiLinkOpen) return;
                chip.classList.add('lne-wikilink-loading');
                Promise.resolve(self.options.onWikiLinkOpen(id)).catch(function () {}).finally(function () {
                    if (chip.isConnected) chip.classList.remove('lne-wikilink-loading');
                });
            });
        });
    }

    // ── Fullscreen ───────────────────────────────────────────────────────

    _toggleFullscreen() {
        this.wrapper.classList.toggle('lne-fullscreen');
        var btn = this.toolbar ? this.toolbar.querySelector('[data-cmd="fullscreen"]') : null;
        if (btn) {
            var isFs = this.wrapper.classList.contains('lne-fullscreen');
            btn.classList.toggle('active', isFs);
            btn.querySelector('i').className = isFs ? 'bi bi-fullscreen-exit' : 'bi bi-fullscreen';
        }
    }

    // ── Modal factory ────────────────────────────────────────────────────

    // opts (all optional):
    //   className       — extra class on the overlay (e.g. a size modifier)
    //   noBackdropClose — ignore clicks on the dimmed backdrop (tools that hold
    //                     unsaved work, where a stroke ending outside would close it)
    //   onClose         — called exactly once when the modal goes away, however it closed
    _modal(title, icon, body, onOk, wide, opts) {
        opts = opts || {};
        var self = this;
        var ov = document.createElement('div');
        ov.className = 'lne-modal-ov' + (wide ? ' lne-modal-wide' : '') + (opts.className ? ' ' + opts.className : '');
        ov.innerHTML =
            '<div class="lne-modal">' +
            '<div class="lne-mhd"><h3><i class="' + icon + '"></i> ' + title + '</h3>' +
            '<button class="lne-mclose"><i class="bi bi-x-lg"></i></button></div>' +
            '<div class="lne-mbody">' + body + '</div>' +
            '<div class="lne-mft">' +
            '<button class="lne-mbtn lne-mbtn-sec lne-mcancel"><i class="bi bi-x-lg"></i> ' + this._('cancel','Cancel') + '</button>' +
            '<button class="lne-mbtn lne-mbtn-pri lne-mok"><i class="bi bi-check-lg"></i> ' + this._('ok','OK') + '</button>' +
            '</div></div>';
        document.body.appendChild(ov);
        // Blur editor before modal opens — prevents iOS keyboard from staying open
        if (self.ed) self.ed.blur();
        if (document.activeElement && document.activeElement !== document.body) {
            document.activeElement.blur();
        }
        // The blur() above closes the mobile keyboard, which resizes
        // visualViewport and reflows the outer #editModal underneath this
        // one (see js/editor-integration.js). Some mobile WebKit/Blink
        // builds don't reliably recomposite the note's contenteditable
        // across that reflow, causing the note text to flicker/disappear
        // until something forces a repaint — same race already fixed for
        // the modal's initial open, just re-triggered here.
        if (self.ed && (('ontouchstart' in window) || navigator.maxTouchPoints > 0)) {
            var _edForRepaint = self.ed;
            requestAnimationFrame(function () { void _edForRepaint.offsetHeight; });
            setTimeout(function () { void _edForRepaint.offsetHeight; }, 350);
        }
        var modal = ov.querySelector('.lne-modal');

        // ── visualViewport: keep modal visible above keyboard on iOS/Android ──
        var onVpResize = function() {
            var vv = window.visualViewport;
            if (!vv || !modal) return;
            // Shrink modal to visible area — don't shift with marginBottom (causes jump)
            modal.style.maxHeight = (vv.height * 0.92) + 'px';
            modal.style.marginBottom = '';
        };
        var closed = false;
        var onEsc = function(e) { if (e.key === 'Escape') close(); };
        // Closing only ever removes THIS overlay — the note editor underneath
        // (#editModal) is a separate element and stays open with its content.
        var close = function() {
            if (closed) return;
            closed = true;
            document.removeEventListener('keydown', onEsc);
            if (window.visualViewport) window.visualViewport.removeEventListener('resize', onVpResize);
            if (ov.parentNode) ov.parentNode.removeChild(ov);
            if (typeof opts.onClose === 'function') {
                try { opts.onClose(); } catch (err) { console.error('Modal onClose failed', err); }
            }
        };
        if (window.visualViewport) {
            window.visualViewport.addEventListener('resize', onVpResize);
        }
        ov.querySelector('.lne-mclose').addEventListener('click', close);
        ov.querySelector('.lne-mcancel').addEventListener('click', close);
        if (!opts.noBackdropClose) {
            ov.addEventListener('click', function(e) { if (e.target === ov) close(); });
        }
        ov.querySelector('.lne-mok').addEventListener('click', function() { onOk(ov, close); });
        document.addEventListener('keydown', onEsc);
        // Auto-focus first input only on non-touch devices
        var isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
        if (!isTouchDevice && !opts.noAutofocus) {
            setTimeout(function() { var inp = ov.querySelector('input,textarea'); if (inp) inp.focus(); }, 60);
        }

        // ── Swipe-down to close on touch devices ──────────────────────
        if (isTouchDevice) {
            var startY = 0;
            var currentY = 0;
            var isDragging = false;

            var onTouchStart = function(e) {
                startY = e.touches[0].clientY;
                currentY = startY;
                isDragging = true;
                modal.style.transition = 'none';
            };

            var onTouchMove = function(e) {
                if (!isDragging) return;
                currentY = e.touches[0].clientY;
                var delta = currentY - startY;
                if (delta > 0) {
                    // Only allow downward drag
                    modal.style.transform = 'translateY(' + delta + 'px)';
                    modal.style.opacity = String(1 - delta / 300);
                    e.preventDefault();
                }
            };

            var onTouchEnd = function() {
                if (!isDragging) return;
                isDragging = false;
                var delta = currentY - startY;
                modal.style.transition = '';
                if (delta > 80) {
                    // Swiped down enough — close
                    modal.style.transform = 'translateY(100%)';
                    modal.style.opacity = '0';
                    setTimeout(close, 200);
                } else {
                    // Snap back
                    modal.style.transform = '';
                    modal.style.opacity = '';
                }
            };

            // Attach to header and the ::before handle area (top of modal)
            var header = ov.querySelector('.lne-mhd');
            if (header) {
                header.addEventListener('touchstart', onTouchStart, { passive: true });
                header.addEventListener('touchmove', onTouchMove, { passive: false });
                header.addEventListener('touchend', onTouchEnd, { passive: true });
            }
            // Also attach to top 40px of modal (covers ::before handle)
            modal.addEventListener('touchstart', function(e) {
                var rect = modal.getBoundingClientRect();
                if (e.touches[0].clientY - rect.top < 40) {
                    onTouchStart(e);
                }
            }, { passive: true });
            modal.addEventListener('touchmove', onTouchMove, { passive: false });
            modal.addEventListener('touchend', onTouchEnd, { passive: true });
        }

        return { ov: ov, close: close };
    }

    // ── Link modal ───────────────────────────────────────────────────────

    _modalLink() {
        var self = this;
        var sel = window.getSelection();
        var txt = (sel && !sel.isCollapsed) ? sel.toString() : '';
        var r = this._modal(this._('insertLink','Insert Link'), 'bi bi-link-45deg',
            '<div class="lne-fg"><label>' + this._('linkUrl','URL') + '</label>' +
            '<input type="url" id="lnk-url" class="lne-inp" placeholder="https://example.com"></div>' +
            '<div class="lne-fg"><label>' + this._('linkText','Text') + '</label>' +
            '<input type="text" id="lnk-txt" class="lne-inp" value="' + txt.replace(/"/g,'&quot;') + '"></div>' +
            '<div class="lne-fg"><label>' + this._('linkTitle','Title (tooltip)') + '</label>' +
            '<input type="text" id="lnk-ttl" class="lne-inp" placeholder="Optional"></div>' +
            '<div class="lne-row">' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('linkTarget','Open in') + '</label>' +
            '<select id="lnk-tgt" class="lne-inp">' +
            '<option value="_blank">' + this._('linkTargetBlank','New tab') + '</option>' +
            '<option value="_self">' + this._('linkTargetSelf','Same tab') + '</option>' +
            '</select></div>' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('linkRel','Relation') + '</label>' +
            '<select id="lnk-rel" class="lne-inp">' +
            '<option value="">' + this._('linkRelNone','None') + '</option>' +
            '<option value="nofollow">nofollow</option>' +
            '<option value="noopener">noopener</option>' +
            '</select></div>' +
            '</div>',
        function(ov, close) {
            var url = ov.querySelector('#lnk-url').value.trim();
            if (!url) return;
            if (window.lnNormalizeUrl) url = window.lnNormalizeUrl(url);
            var text = ov.querySelector('#lnk-txt').value.trim() || url;
            var title = ov.querySelector('#lnk-ttl').value.trim();
            var tgt = ov.querySelector('#lnk-tgt').value;
            var rel = ov.querySelector('#lnk-rel').value;
            self._saveSnap();
            self._restoreRange();
            var a = document.createElement('a');
            a.href = url;
            a.target = tgt;
            a.textContent = text;
            if (title) a.title = title;
            if (rel) a.rel = rel;
            var sel = window.getSelection();
            if (sel && sel.rangeCount) {
                var range = sel.getRangeAt(0);
                range.deleteContents();
                range.insertNode(a);
                range.setStartAfter(a);
                range.collapse(true);
                sel.removeAllRanges();
                sel.addRange(range);
            } else {
                self.ed.appendChild(a);
            }
            self._syncState();
            self._initContextToolbars();
            close();
        });
    }

    // ── Link context toolbar ─────────────────────────────────────────────

    _showLinkCtx(anchor) {
        var self = this;
        var bar = this._ctxBar([
            {
                icon: 'bi bi-box-arrow-up-right', label: this._('openLink', 'Open link'),
                action: function() { window.lnOpenLink(anchor); }
            },
            {
                icon: 'bi bi-pencil', label: this._('editLink', 'Edit link'),
                action: function() { if (self._removeCtx) self._removeCtx(); self._modalLinkEdit(anchor); }
            },
            {
                icon: 'bi bi-scissors', label: this._('unlink', 'Remove link'),
                action: function() {
                    self._saveSnap();
                    var parent = anchor.parentNode;
                    while (anchor.firstChild) parent.insertBefore(anchor.firstChild, anchor);
                    parent.removeChild(anchor);
                    self._syncState();
                    if (self._removeCtx) self._removeCtx();
                }
            }
        ]);
        this._positionCtx(bar, anchor);
        return bar;
    }

    _modalLinkEdit(anchor) {
        var self = this;
        var curUrl   = anchor.getAttribute('href') || '';
        var curText  = anchor.textContent || '';
        var curTitle = anchor.getAttribute('title') || '';
        var curTgt   = anchor.getAttribute('target') || '_blank';
        var curRel   = anchor.getAttribute('rel') || '';

        this._modal(this._('editLink', 'Edit Link'), 'bi bi-link-45deg',
            '<div class="lne-fg"><label>' + this._('linkUrl','URL') + '</label>' +
            '<input type="url" id="lnk-url" class="lne-inp" value="' + curUrl.replace(/"/g,'&quot;') + '" placeholder="https://example.com"></div>' +
            '<div class="lne-fg"><label>' + this._('linkText','Text') + '</label>' +
            '<input type="text" id="lnk-txt" class="lne-inp" value="' + curText.replace(/"/g,'&quot;') + '"></div>' +
            '<div class="lne-fg"><label>' + this._('linkTitle','Title (tooltip)') + '</label>' +
            '<input type="text" id="lnk-ttl" class="lne-inp" value="' + curTitle.replace(/"/g,'&quot;') + '" placeholder="Optional"></div>' +
            '<div class="lne-row">' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('linkTarget','Open in') + '</label>' +
            '<select id="lnk-tgt" class="lne-inp">' +
            '<option value="_blank"' + (curTgt === '_blank' ? ' selected' : '') + '>' + this._('linkTargetBlank','New tab') + '</option>' +
            '<option value="_self"' + (curTgt === '_self' ? ' selected' : '') + '>' + this._('linkTargetSelf','Same tab') + '</option>' +
            '</select></div>' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('linkRel','Relation') + '</label>' +
            '<select id="lnk-rel" class="lne-inp">' +
            '<option value=""' + (!curRel ? ' selected' : '') + '>' + this._('linkRelNone','None') + '</option>' +
            '<option value="nofollow"' + (curRel === 'nofollow' ? ' selected' : '') + '>nofollow</option>' +
            '<option value="noopener"' + (curRel === 'noopener' ? ' selected' : '') + '>noopener</option>' +
            '</select></div>' +
            '</div>',
        function(ov, close) {
            var url = ov.querySelector('#lnk-url').value.trim();
            if (!url) return;
            if (window.lnNormalizeUrl) url = window.lnNormalizeUrl(url);
            var text  = ov.querySelector('#lnk-txt').value.trim() || url;
            var title = ov.querySelector('#lnk-ttl').value.trim();
            var tgt   = ov.querySelector('#lnk-tgt').value;
            var rel   = ov.querySelector('#lnk-rel').value;
            self._saveSnap();
            anchor.setAttribute('href', url);
            anchor.setAttribute('target', tgt);
            anchor.textContent = text;
            if (title) anchor.setAttribute('title', title);
            else anchor.removeAttribute('title');
            if (rel) anchor.setAttribute('rel', rel);
            else anchor.removeAttribute('rel');
            self._syncState();
            close();
        });
    }

    // ── Image modal ──────────────────────────────────────────────────────

    _modalImage() {
        var self = this;
        var r = this._modal(this._('insertImage','Insert Image'), 'bi bi-image',
            '<div class="lne-tabs">' +
            '<button class="lne-tab lne-tab-a" data-t="up"><i class="bi bi-cloud-upload"></i>' + this._('uploadFile','Upload') + '</button>' +
            '<button class="lne-tab" data-t="url"><i class="bi bi-link-45deg"></i>URL</button>' +
            '</div>' +
            '<div class="lne-tp" id="lne-tp-up">' +
            '<div class="lne-dropzone" id="lne-imgdrop"><i class="bi bi-cloud-upload"></i><p>' + this._('dropImage','Drop image here or click') + '</p><input type="file" id="lne-imgfile" accept="image/*" style="position:absolute;opacity:0;inset:0;cursor:pointer;"></div></div>' +
            '<div class="lne-tp" id="lne-tp-url" style="display:none"><div class="lne-fg"><label>URL</label><input type="url" id="lne-imgurl" class="lne-inp" placeholder="https://example.com/image.jpg"></div></div>' +
            '<div class="lne-fg"><label>' + this._('altText','Alt text') + '</label><input type="text" id="lne-imgalt" class="lne-inp"></div>' +
            '<div class="lne-row">' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('imageWidth','Width') + '</label><input type="text" id="lne-imgw" class="lne-inp" placeholder="auto"></div>' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('alignment','Alignment') + '</label>' +
            '<select id="lne-imgalign" class="lne-inp"><option value="">None</option><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></div>' +
            '</div>' +
            '<div class="lne-fg"><label>' + this._('imageBorderRadius','Border radius') + '</label><input type="text" id="lne-imgbr" class="lne-inp" placeholder="4px"></div>',
        function(ov, close) {
            var alt = ov.querySelector('#lne-imgalt').value.trim();
            var w   = ov.querySelector('#lne-imgw').value.trim() || '100%';
            var align = ov.querySelector('#lne-imgalign').value;
            var br  = ov.querySelector('#lne-imgbr').value.trim() || '4px';
            var style = 'max-width:' + w + ';height:auto;border-radius:' + br + ';';
            if (align === 'center') style += 'display:block;margin:8px auto;';
            else if (align === 'left') style += 'float:left;margin:0 12px 8px 0;';
            else if (align === 'right') style += 'float:right;margin:0 0 8px 12px;';
            else style += 'display:block;margin:8px 0;';

            var isUp = ov.querySelector('#lne-tp-up').style.display !== 'none';
            var ins = function(src) {
                self._insertHTML('<img src="' + src + '" alt="' + alt + '" style="' + style + '">');
                close();
            };
            var fi = ov.querySelector('#lne-imgfile');
            var dropped = ov._lneDroppedFile;
            var chosenFile = (fi.files && fi.files[0]) || dropped;
            if (isUp && chosenFile) {
                var rd = new FileReader(); rd.onload = function(ev) { ins(ev.target.result); }; rd.readAsDataURL(chosenFile);
            } else {
                var url = ov.querySelector('#lne-imgurl').value.trim();
                if (url) ins(url);
            }
        });
        // Tab switching
        setTimeout(function() {
            r.ov.querySelectorAll('.lne-tab').forEach(function(btn) {
                btn.addEventListener('click', function() {
                    r.ov.querySelectorAll('.lne-tab').forEach(function(b) { b.classList.remove('lne-tab-a'); });
                    btn.classList.add('lne-tab-a');
                    r.ov.querySelectorAll('.lne-tp').forEach(function(p) { p.style.display='none'; });
                    r.ov.querySelector('#lne-tp-' + btn.dataset.t).style.display = '';
                });
            });
            // Dropzone click
            var dz = r.ov.querySelector('#lne-imgdrop');
            dz.addEventListener('dragover', function(e) { e.preventDefault(); dz.classList.add('drag-over'); });
            dz.addEventListener('dragleave', function() { dz.classList.remove('drag-over'); });
            dz.addEventListener('drop', function(e) {
                e.preventDefault(); dz.classList.remove('drag-over');
                var f = e.dataTransfer.files[0];
                if (f && f.type.startsWith('image/')) {
                    r.ov._lneDroppedFile = f;
                    try {
                        var dt = new DataTransfer();
                        dt.items.add(f);
                        r.ov.querySelector('#lne-imgfile').files = dt.files;
                    } catch (err) { /* DataTransfer constructor unsupported — fallback var above still works */ }
                    dz.querySelector('p').textContent = f.name;
                }
            });
            r.ov.querySelector('#lne-imgfile').addEventListener('change', function(e) {
                if (e.target.files[0]) dz.querySelector('p').textContent = e.target.files[0].name;
            });
        }, 0);
    }

    // ── Drawing modal ────────────────────────────────────────────────────
    //
    // Vector sketch pad shown in the regular editor modal (`_modal`). The
    // drawing is kept as a list of compact objects (strokes + shapes) so it
    // can be re-opened and edited later: the inserted <img class="lne-drawing">
    // carries the PNG in `src` and the object list in `data-lne-draw`.
    //
    // The note editor is never touched while the pad is open: it lives in its
    // own overlay, ignores backdrop clicks (a stroke that ends outside the
    // canvas must not throw the sketch away) and, if it is closed without
    // inserting, the unfinished sketch is kept as a draft for the next open.
    _modalDrawing(existingImg) {
        var self = this;
        var _ = this._.bind(this);
        var editing = !!existingImg;
        var COLORS = ['#000000', '#a020f0', '#e02020', '#5ad600', '#2dd262', '#ff8c00', '#ffd60a', '#ffffff'];
        var RATIOS = { '16:9': [1280, 720], '4:3': [1200, 900], '3:2': [1200, 800], '1:1': [1000, 1000], '3:4': [900, 1200] };
        var MAX_OBJS = 4000, MAX_JSON = 400000, HIST_LIMIT = 80;
        var SHAPES = { r: 1, o: 1, t: 1, l: 1, a: 1 };
        var isShape = function(k) { return Object.prototype.hasOwnProperty.call(SHAPES, k); };
        // ── Shape library ──
        // r rectangle, o ellipse, t triangle, l line and a arrow are drawn inline in drawObj. Every shape below is
        // a pure path builder: d(c, L, T, w, h) adds the outline to the current path of context `c`, fitted to the
        // box (L, T, w, h). closed:false = open stroke (never filled). Order here = order of the buttons.
        var TAU = Math.PI * 2;
        var poly = function(c, L, T, w, h, p, open) {
            c.moveTo(L + p[0] * w, T + p[1] * h);
            for (var i = 2; i < p.length; i += 2) c.lineTo(L + p[i] * w, T + p[i + 1] * h);
            if (!open) c.closePath();
        };
        var PL = function(pts, open) { return { closed: !open, d: function(c, L, T, w, h) { poly(c, L, T, w, h, pts, open); } }; };
        // Regular n-gon (inner = 0) or n-pointed star as a flat [u,v,…] list, stretched to fill the whole unit box
        var radial = function(n, inner, rot) {
            var pts = [], cnt = inner ? n * 2 : n, i, a, r;
            for (i = 0; i < cnt; i++) {
                r = (inner && i % 2) ? inner : 1; a = rot + i * TAU / cnt;
                pts.push(Math.cos(a) * r, Math.sin(a) * r);
            }
            var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
            for (i = 0; i < pts.length; i += 2) {
                x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]);
                y0 = Math.min(y0, pts[i + 1]); y1 = Math.max(y1, pts[i + 1]);
            }
            for (i = 0; i < pts.length; i += 2) { pts[i] = (pts[i] - x0) / (x1 - x0); pts[i + 1] = (pts[i + 1] - y0) / (y1 - y0); }
            return pts;
        };
        // Cubic curve in unit coordinates (control 1, control 2, end)
        var cub = function(c, L, T, w, h, a) {
            c.bezierCurveTo(L + a[0] * w, T + a[1] * h, L + a[2] * w, T + a[3] * h, L + a[4] * w, T + a[5] * h);
        };
        var CLOUD = [[.2, .88], [.1, .55], [.4, .17], [.78, .31], [.8, .88]];
        var MOON = { r1: .5, r2: .42, d: .24 };
        var SHAPE_DEFS = {
            st: PL(radial(5, .4, -Math.PI / 2)),
            hr: { closed: true, d: function(c, L, T, w, h) {
                c.moveTo(L + .5 * w, T + .3 * h);
                cub(c, L, T, w, h, [.5, .12, .38, 0, .25, 0]);
                cub(c, L, T, w, h, [.1, 0, 0, .12, 0, .3]);
                cub(c, L, T, w, h, [0, .6, .3, .75, .5, 1]);
                cub(c, L, T, w, h, [.7, .75, 1, .6, 1, .3]);
                cub(c, L, T, w, h, [1, .12, .9, 0, .75, 0]);
                cub(c, L, T, w, h, [.62, 0, .5, .12, .5, .3]);
                c.closePath();
            } },
            dm: PL([.5, 0, 1, .5, .5, 1, 0, .5]),
            pg: PL(radial(5, 0, -Math.PI / 2)),
            hx: PL(radial(6, 0, 0)),
            oc: PL(radial(8, 0, Math.PI / 8)),
            rt: PL([0, 0, 0, 1, 1, 1]),
            tz: PL([.2, 0, .8, 0, 1, 1, 0, 1]),
            pr: PL([.25, 0, 1, 0, .75, 1, 0, 1]),
            rr: { closed: true, d: function(c, L, T, w, h) {
                var r = Math.min(w, h) * .22;
                c.moveTo(L + r, T);
                c.arcTo(L + w, T, L + w, T + h, r); c.arcTo(L + w, T + h, L, T + h, r);
                c.arcTo(L, T + h, L, T, r); c.arcTo(L, T, L + w, T, r);
                c.closePath();
            } },
            s4: PL(radial(4, .32, -Math.PI / 2)),
            s6: PL(radial(6, .577, -Math.PI / 2)),
            pl: PL([1/3, 0, 2/3, 0, 2/3, 1/3, 1, 1/3, 1, 2/3, 2/3, 2/3, 2/3, 1, 1/3, 1, 1/3, 2/3, 0, 2/3, 0, 1/3, 1/3, 1/3]),
            xm: { closed: false, d: function(c, L, T, w, h) {
                c.moveTo(L + .12 * w, T + .12 * h); c.lineTo(L + .88 * w, T + .88 * h);
                c.moveTo(L + .88 * w, T + .12 * h); c.lineTo(L + .12 * w, T + .88 * h);
            } },
            ck: PL([.08, .55, .36, .86, .92, .16], true),
            ar: PL([0, .3, .6, .3, .6, 0, 1, .5, .6, 1, .6, .7, 0, .7]),
            al: PL([1, .3, .4, .3, .4, 0, 0, .5, .4, 1, .4, .7, 1, .7]),
            au: PL([.3, 1, .3, .4, 0, .4, .5, 0, 1, .4, .7, .4, .7, 1]),
            ad: PL([.3, 0, .7, 0, .7, .6, 1, .6, .5, 1, 0, .6, .3, .6]),
            ab: PL([0, .5, .25, 0, .25, .3, .75, .3, .75, 0, 1, .5, .75, 1, .75, .7, .25, .7, .25, 1]),
            cl: { closed: true, d: function(c, L, T, w, h) {
                // Round bulges along a clockwise outline; the raw curve overshoots the unit box, so rescale it to fill exactly
                var X0 = -.02, XW = 1.09, Y0 = .04, YH = .85;
                var mx = function(x) { return (x - X0) / XW; }, my = function(y) { return (y - Y0) / YH; };
                c.moveTo(L + mx(CLOUD[0][0]) * w, T + my(CLOUD[0][1]) * h);
                for (var i = 1; i < CLOUD.length; i++) {
                    var x0 = CLOUD[i - 1][0], y0 = CLOUD[i - 1][1], x1 = CLOUD[i][0], y1 = CLOUD[i][1];
                    var dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1, k = len * .66, nx = dy / len * k, ny = -dx / len * k;
                    cub(c, L, T, w, h, [mx(x0 + nx), my(y0 + ny), mx(x1 + nx), my(y1 + ny), mx(x1), my(y1)]);
                }
                c.closePath();
            } },
            mn: { closed: true, d: function(c, L, T, w, h) {
                var r1 = MOON.r1, r2 = MOON.r2, d = MOON.d;
                var xi = (d * d + r1 * r1 - r2 * r2) / (2 * d), yi = Math.sqrt(r1 * r1 - xi * xi);
                var su = 1 / (r1 + xi), cy = T + h / 2;
                var a1 = Math.atan2(-yi, xi), a2 = Math.atan2(-yi, xi - d);
                c.ellipse(L + r1 * su * w, cy, r1 * su * w, r1 * h, 0, a1, -a1, true);
                c.ellipse(L + (r1 + d) * su * w, cy, r2 * su * w, r2 * h, 0, -a2, a2, false);
                c.closePath();
            } },
            bl: PL([.58, 0, .1, .56, .42, .56, .3, 1, .9, .4, .58, .4, .82, 0]),
            bb: { closed: true, d: function(c, L, T, w, h) {
                var bh = h * .8, r = Math.min(w, bh) * .18;
                c.moveTo(L + r, T);
                c.arcTo(L + w, T, L + w, T + bh, r); c.arcTo(L + w, T + bh, L, T + bh, r);
                c.lineTo(L + w * .46, T + bh); c.lineTo(L + w * .2, T + h); c.lineTo(L + w * .26, T + bh);
                c.arcTo(L, T + bh, L, T, r); c.arcTo(L, T, L + w, T, r);
                c.closePath();
            } },
            sc: { closed: true, d: function(c, L, T, w, h) {
                c.ellipse(L + w / 2, T + h, w / 2, h, 0, Math.PI, TAU, false); c.closePath();
            } },
            rg: { closed: true, d: function(c, L, T, w, h) {
                var cx = L + w / 2, cy = T + h / 2, k = .55;
                c.ellipse(cx, cy, w / 2, h / 2, 0, 0, TAU, false);
                c.moveTo(cx + w / 2 * k, cy); c.ellipse(cx, cy, w / 2 * k, h / 2 * k, 0, 0, TAU, true);
            } },
            cv: PL([0, 0, .55, 0, 1, .5, .55, 1, 0, 1, .45, .5]),
            hs: PL([.5, 0, 1, .45, .85, .45, .85, 1, .15, 1, .15, .45, 0, .45])
        };
        // [id, translation key, English fallback] — heart and star first, then the rest
        var SHAPE_LIST = [
            ['hr', 'drawHeart', 'Heart'], ['st', 'drawStar', 'Star'],
            ['dm', 'drawDiamond', 'Diamond'], ['pg', 'drawPentagon', 'Pentagon'], ['hx', 'drawHexagon', 'Hexagon'], ['oc', 'drawOctagon', 'Octagon'],
            ['rt', 'drawRightTriangle', 'Right triangle'], ['tz', 'drawTrapezoid', 'Trapezoid'], ['pr', 'drawParallelogram', 'Parallelogram'],
            ['rr', 'drawRoundedRect', 'Rounded rectangle'], ['s4', 'drawStar4', '4-point star'], ['s6', 'drawStar6', '6-point star'],
            ['pl', 'drawPlus', 'Plus'], ['xm', 'drawXMark', 'X mark'], ['ck', 'drawCheck', 'Check mark'],
            ['ar', 'drawBlockArrowRight', 'Block arrow right'], ['al', 'drawBlockArrowLeft', 'Block arrow left'],
            ['au', 'drawBlockArrowUp', 'Block arrow up'], ['ad', 'drawBlockArrowDown', 'Block arrow down'], ['ab', 'drawBlockArrowDouble', 'Double arrow'],
            ['cl', 'drawCloud', 'Cloud'], ['mn', 'drawMoon', 'Crescent moon'], ['bl', 'drawBolt', 'Lightning bolt'],
            ['bb', 'drawBubble', 'Speech bubble'], ['sc', 'drawSemicircle', 'Semicircle'], ['rg', 'drawRing', 'Ring'],
            ['cv', 'drawChevron', 'Chevron'], ['hs', 'drawHouse', 'House']
        ];
        SHAPE_LIST.forEach(function(s) { SHAPES[s[0]] = 1; });
        var defOf = function(k) { return Object.prototype.hasOwnProperty.call(SHAPE_DEFS, k) ? SHAPE_DEFS[k] : null; };
        var isBoxShape = function(k) { return isShape(k) && k !== 'l' && k !== 'a'; };
        var isFillable = function(k) { var d = defOf(k); return d ? d.closed : (k === 'r' || k === 'o' || k === 't'); };
        // Button icons are drawn by the very same path builders (masked, so they follow the theme colour)
        var iconFor = function(id) {
            var cache = self._drawIcons || (self._drawIcons = {});
            if (cache[id]) return cache[id];
            var ic = document.createElement('canvas'); ic.width = ic.height = 48;
            var g = ic.getContext('2d');
            g.strokeStyle = '#000'; g.lineWidth = 3.4; g.lineJoin = 'round'; g.lineCap = 'round';
            g.beginPath(); SHAPE_DEFS[id].d(g, 6, 6, 36, 36); g.stroke();
            return (cache[id] = 'url(' + ic.toDataURL('image/png') + ')');
        };
        // ── end shape library ──
        // Brush types: p pen, m marker, n pencil, c calligraphy, s spray, d dotted
        var BRUSHES = { p: 1, m: 1, n: 1, c: 1, s: 1, d: 1 };
        var isColor = function(c) { return typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c); };
        var num = function(n) { return typeof n === 'number' && isFinite(n); };

        // ── State ──
        var st = { tool: 'b', brush: 'p', color: '#000000', size: 4, fill: false, keep: false, fc: null, op: 100, ds: 0, ah: 1, sm: 35, W: 1200, H: 800, objs: [], base: null };
        // Remember the last used settings for the next time the pad is opened
        var pf = this._drawPrefs;
        if (pf) {
            if (pf.tool === 'b' || pf.tool === 'e' || isShape(pf.tool)) st.tool = pf.tool;
            if (BRUSHES[pf.brush]) st.brush = pf.brush;
            if (isColor(pf.color)) st.color = pf.color;
            if (num(pf.size)) st.size = Math.max(1, Math.min(48, pf.size));
            st.fill = !!pf.fill; st.keep = !!pf.keep;
            if (isColor(pf.fc)) st.fc = pf.fc;
            if (num(pf.op)) st.op = Math.max(10, Math.min(100, Math.round(pf.op)));
            if (pf.ds === 1 || pf.ds === 2) st.ds = pf.ds;
            if (pf.ah === 2) st.ah = 2;
            if (num(pf.sm)) st.sm = Math.max(0, Math.min(100, Math.round(pf.sm)));
        }
        var hist = [], hi = -1, cur = null, activeId = null, restored = false, done = false;
        var sel = null, drag = null; // select/move tool: index of the selected object, active drag {idx, o, sx, sy, g, moved, h?}
        var liveEdit = false; // consecutive slider/colour edits of the selected object share one history entry
        var selObj = function() { return (st.tool === 'v' && sel !== null && st.objs[sel]) ? st.objs[sel] : null; };

        // Validate + load stored vector data (never trust attribute content)
        var parse = function(json) {
            try {
                var d = JSON.parse(json);
                if (!d || d.v !== 1 || !num(d.w) || !num(d.h) || !Array.isArray(d.o)) return null;
                var w = Math.max(200, Math.min(2400, Math.round(d.w)));
                var h = Math.max(200, Math.min(2400, Math.round(d.h)));
                var out = [];
                for (var i = 0; i < d.o.length && out.length < MAX_OBJS; i++) {
                    var o = d.o[i];
                    if (!o || !isColor(o.c) || !num(o.s)) continue;
                    var s = Math.max(1, Math.min(96, o.s));
                    if (o.k === 'b' || o.k === 'e') {
                        if (!Array.isArray(o.p) || o.p.length < 2 || o.p.length % 2) continue;
                        if (!o.p.every(num)) continue;
                        var so = { k: o.k, c: o.c, s: s, p: o.p };
                        if (o.k === 'b') {
                            so.t = BRUSHES[o.t] ? o.t : 'p';
                            if (num(o.r)) so.r = o.r >>> 0;
                            if (num(o.op) && o.op < 1) so.op = Math.max(0.05, o.op);
                        }
                        out.push(so);
                    } else if (isShape(o.k)) {
                        if (!Array.isArray(o.a) || o.a.length !== 4 || !o.a.every(num)) continue;
                        var sh = { k: o.k, c: o.c, s: s, f: o.f ? 1 : 0, a: o.a };
                        if (isColor(o.fc)) sh.fc = o.fc;
                        if (o.ds === 1 || o.ds === 2) sh.ds = o.ds;
                        if (o.ah === 2 && o.k === 'a') sh.ah = 2;
                        if (num(o.op) && o.op < 1) sh.op = Math.max(0.05, o.op);
                        out.push(sh);
                    }
                }
                return { w: w, h: h, o: out };
            } catch (e) { return null; }
        };

        var initial = null;
        if (editing) {
            var raw = existingImg.getAttribute('data-lne-draw');
            initial = raw ? parse(raw) : null;
            if (initial) { st.W = initial.w; st.H = initial.h; st.objs = initial.o; }
            else {
                // Legacy / oversized drawing: use the PNG itself as the base layer
                var nw = existingImg.naturalWidth || 1200, nh = existingImg.naturalHeight || 800;
                var k = Math.min(1, 2400 / Math.max(nw, nh));
                st.W = Math.max(200, Math.round(nw * k)); st.H = Math.max(200, Math.round(nh * k));
                var bi = new Image(); bi.src = existingImg.currentSrc || existingImg.src; st.base = bi;
            }
        } else if (this._drawDraft) {
            var dd = this._drawDraft;
            st.W = dd.W; st.H = dd.H; st.objs = dd.o.slice(); restored = st.objs.length > 0;
        }

        var ratioKey = '';
        Object.keys(RATIOS).forEach(function(k) { if (RATIOS[k][0] === st.W && RATIOS[k][1] === st.H) ratioKey = k; });

        // Working resolution: the canvas is kept at up to 2x the logical size (capped at ~4.2 Mpx) so strokes stay crisp
        // on HiDPI screens and the exported image is sharper. All drawing code keeps using logical coordinates (see setTransform).
        var calcQ = function() { return Math.max(1, Math.min(2, Math.sqrt(4.2e6 / (st.W * st.H)))); };
        var Q = calcQ();

        // ── Markup ──
        var tool = function(id, icon, label) {
            return '<button type="button" class="lne-draw-tool" data-tool="' + id + '" aria-pressed="false" title="' + label + '" aria-label="' + label + '">' +
                '<i class="' + icon + '"></i><span class="lne-draw-lbl">' + label + '</span></button>';
        };
        var btype = function(id, icon, label) {
            return '<button type="button" class="lne-draw-tool lne-draw-btype" data-brush="' + id + '" aria-pressed="false" title="' + label + '" aria-label="' + label + '">' +
                '<i class="' + icon + '"></i><span class="lne-draw-lbl">' + label + '</span></button>';
        };
        var stool = function(id, label) {
            return '<button type="button" class="lne-draw-tool lne-draw-shp" data-tool="' + id + '" aria-pressed="false" title="' + label + '" aria-label="' + label + '">' +
                '<span class="lne-draw-shpico" style="--shp:' + iconFor(id) + '"></span><span class="lne-draw-lbl">' + label + '</span></button>';
        };
        var ibtn = function(cls, icon, label) {
            return '<button type="button" class="lne-draw-ibtn ' + cls + '" title="' + label + '" aria-label="' + label + '"><i class="' + icon + '"></i></button>';
        };
        var html =
            '<div class="lne-draw">' +
              '<div class="lne-draw-panel" role="toolbar">' +
                // Panel order (DOM order = visual order in every layout):
                // tool → brush type → colour → opacity → size → shape options → shapes
                '<div class="lne-draw-sec lne-draw-sec-opts"><div class="lne-draw-h">' + _('drawTools', 'Tools') + '</div>' +
                  '<div class="lne-draw-tools lne-draw-cols2">' +
                    tool('b', 'bi bi-brush', _('drawBrush', 'Brush')) +
                    tool('e', 'bi bi-eraser', _('drawEraser', 'Eraser')) +
                    tool('v', 'bi bi-arrows-move', _('drawSelect', 'Move')) +
                  '</div>' +
                  '<div class="lne-draw-row lne-draw-smrow"><div class="lne-draw-smhead"><span>' + _('drawSmooth', 'Smoothing') + '</span><span class="lne-draw-smval">35%</span></div>' +
                    '<input type="range" class="lne-draw-smooth" min="0" max="100" step="5" value="35" aria-label="' + _('drawSmooth', 'Smoothing') + '"></div>' +
                '</div>' +
                '<div class="lne-draw-sec lne-draw-sec-brushes"><div class="lne-draw-h">' + _('drawBrushType', 'Brush type') + '</div>' +
                  '<div class="lne-draw-tools lne-draw-cols2">' +
                    btype('p', 'bi bi-pen', _('drawBrushPen', 'Pen')) +
                    btype('m', 'bi bi-highlighter', _('drawBrushMarker', 'Marker')) +
                    btype('n', 'bi bi-pencil', _('drawBrushPencil', 'Pencil')) +
                    btype('c', 'bi bi-vector-pen', _('drawBrushCalligraphy', 'Calligraphy')) +
                    btype('s', 'bi bi-droplet', _('drawBrushSpray', 'Spray')) +
                    btype('d', 'bi bi-three-dots', _('drawBrushDotted', 'Dotted')) +
                  '</div></div>' +
                '<div class="lne-draw-sec lne-draw-sec-colors"><div class="lne-draw-h">' + _('drawColor', 'Choose color') + '</div>' +
                  '<div class="lne-draw-colors">' +
                    COLORS.map(function(c) {
                        return '<button type="button" class="lne-draw-sw" data-color="' + c + '" style="background:' + c + '" title="' + c + '" aria-label="' + c + '" aria-pressed="false"></button>';
                    }).join('') +
                    '<label class="lne-draw-sw lne-draw-sw-custom" title="' + _('drawCustomColor', 'Custom color') + '"><i class="bi bi-palette"></i>' +
                    '<input type="color" class="lne-draw-colorinp" value="#000000" aria-label="' + _('drawCustomColor', 'Custom color') + '"></label>' +
                  '</div></div>' +
                '<div class="lne-draw-sec lne-draw-sec-opacity"><div class="lne-draw-h">' + _('drawOpacity', 'Opacity') + ' <span class="lne-draw-opval">100%</span></div>' +
                  '<div class="lne-draw-oprow"><input type="range" class="lne-draw-op" min="10" max="100" step="5" value="100" aria-label="' + _('drawOpacity', 'Opacity') + '"><span class="lne-draw-opval2">100%</span></div></div>' +
                '<div class="lne-draw-sec lne-draw-sec-size"><div class="lne-draw-h">' + _('drawBrushSize', 'Brush size') + '</div>' +
                  '<div class="lne-draw-sizerow"><input type="range" class="lne-draw-size" min="1" max="48" step="1" value="4" aria-label="' + _('drawBrushSize', 'Brush size') + '">' +
                  '<canvas class="lne-draw-prevcv" width="240" height="56" aria-hidden="true"></canvas></div></div>' +
                '<div class="lne-draw-sec lne-draw-sec-shopts"><div class="lne-draw-h">' + _('drawShapeOptions', 'Shape options') + '</div>' +
                  '<div class="lne-draw-row"><span class="lne-draw-rlbl">' + _('drawLineStyle', 'Line style') + '</span>' +
                    '<select class="lne-inp lne-draw-dash" aria-label="' + _('drawLineStyle', 'Line style') + '">' +
                      '<option value="0">' + _('drawLineSolid', 'Solid') + '</option><option value="1">' + _('drawLineDashed', 'Dashed') + '</option><option value="2">' + _('drawLineDotted', 'Dotted') + '</option></select></div>' +
                  '<div class="lne-draw-row lne-draw-row-ah"><span class="lne-draw-rlbl">' + _('drawArrowHeads', 'Arrow heads') + '</span>' +
                    '<select class="lne-inp lne-draw-ah" aria-label="' + _('drawArrowHeads', 'Arrow heads') + '">' +
                      '<option value="1">' + _('drawArrowEnd', 'At the end') + '</option><option value="2">' + _('drawArrowBoth', 'Both ends') + '</option></select></div>' +
                  '<label class="lne-chk lne-draw-chk"><input type="checkbox" class="lne-draw-fill"> <span>' + _('drawFill', 'Fill shapes with color') + '</span></label>' +
                  '<div class="lne-draw-row"><span class="lne-draw-rlbl">' + _('drawFillColor', 'Fill color') + '</span>' +
                    '<span class="lne-draw-rctl"><input type="color" class="lne-draw-fillcolor" value="#000000" aria-label="' + _('drawFillColor', 'Fill color') + '">' +
                    '<button type="button" class="lne-draw-mini lne-draw-fcsame" title="' + _('drawFillSame', 'Same as line color') + '" aria-label="' + _('drawFillSame', 'Same as line color') + '"><i class="bi bi-link-45deg"></i></button></span></div>' +
                  '<label class="lne-chk lne-draw-chk"><input type="checkbox" class="lne-draw-keep"> <span>' + _('drawKeepRatio', 'Keep proportions') + '</span></label>' +
                '</div>' +
                '<div class="lne-draw-sec lne-draw-sec-shapes"><div class="lne-draw-h">' + _('drawShapeType', 'Shape type') + '</div>' +
                  '<div class="lne-draw-tools lne-draw-shapegrid">' +
                    tool('r', 'bi bi-square', _('drawRectangle', 'Rectangle')) +
                    tool('o', 'bi bi-circle', _('drawCircle', 'Circle')) +
                    tool('t', 'bi bi-triangle', _('drawTriangle', 'Triangle')) +
                    tool('l', 'bi bi-slash-lg', _('drawLine', 'Line')) +
                    tool('a', 'bi bi-arrow-up-right', _('drawArrow', 'Arrow')) +
                    SHAPE_LIST.map(function(s) { return stool(s[0], _(s[1], s[2])); }).join('') +
                  '</div></div>' +
              '</div>' +
              '<div class="lne-draw-stage">' +
                '<div class="lne-draw-bar">' +
                  ibtn('lne-draw-undo', 'bi bi-arrow-counterclockwise', _('undo', 'Undo')) +
                  ibtn('lne-draw-redo', 'bi bi-arrow-clockwise', _('redo', 'Redo')) +
                  ibtn('lne-draw-clear', 'bi bi-trash3', _('clear', 'Clear')) +
                  '<span class="lne-draw-status" aria-live="polite"></span>' +
                  '<select class="lne-inp lne-draw-ratio" title="' + _('drawCanvasSize', 'Canvas size') + '" aria-label="' + _('drawCanvasSize', 'Canvas size') + '">' +
                    (ratioKey ? '' : '<option value="" selected>' + st.W + '×' + st.H + '</option>') +
                    Object.keys(RATIOS).map(function(k) {
                        return '<option value="' + k + '"' + (k === ratioKey ? ' selected' : '') + '>' + k + '  (' + RATIOS[k][0] + '×' + RATIOS[k][1] + ')</option>';
                    }).join('') +
                  '</select>' +
                '</div>' +
                '<div class="lne-draw-wrap"><canvas class="lne-draw-cv" width="' + Math.round(st.W * Q) + '" height="' + Math.round(st.H * Q) + '"></canvas></div>' +
              '</div>' +
            '</div>';

        var r = this._modal(
            _(editing ? 'drawEditTitle' : 'drawTitle', editing ? 'Edit drawing' : 'Drawing'), 'bi bi-brush', html,
            function(ov, close) { commit(ov, close); }, false,
            {
                className: 'lne-modal-draw',
                noBackdropClose: true,
                onClose: function() {
                    cleanup();
                    self._drawPrefs = { tool: st.tool, brush: st.brush, color: st.color, size: st.size, fill: st.fill, keep: st.keep, fc: st.fc, op: st.op, ds: st.ds, ah: st.ah, sm: st.sm };
                    if (!editing) {
                        // Keep an unfinished sketch so an accidental close is harmless
                        self._drawDraft = (!done && st.objs.length) ? { W: st.W, H: st.H, o: st.objs.slice() } : null;
                    }
                }
            }
        );
        var ov = r.ov;
        var okBtn = ov.querySelector('.lne-mok');
        okBtn.innerHTML = '<i class="bi bi-check-lg"></i> ' + (editing ? _('apply', 'Apply') : _('insertDrawing', 'Insert drawing'));

        var cv = ov.querySelector('.lne-draw-cv'), ctx = cv.getContext('2d');
        var wrap = ov.querySelector('.lne-draw-wrap');
        var statusEl = ov.querySelector('.lne-draw-status');
        var base = document.createElement('canvas'), bctx = base.getContext('2d');
        var undoBtn = ov.querySelector('.lne-draw-undo'), redoBtn = ov.querySelector('.lne-draw-redo');
        var fillChk = ov.querySelector('.lne-draw-fill'), keepChk = ov.querySelector('.lne-draw-keep');
        var sizeInp = ov.querySelector('.lne-draw-size');
        var fillColInp = ov.querySelector('.lne-draw-fillcolor'), fcSameBtn = ov.querySelector('.lne-draw-fcsame');
        var dashSel = ov.querySelector('.lne-draw-dash'), ahSel = ov.querySelector('.lne-draw-ah');
        var opInp = ov.querySelector('.lne-draw-op'), opVal = ov.querySelector('.lne-draw-opval'), opVal2 = ov.querySelector('.lne-draw-opval2');
        var pvCv = ov.querySelector('.lne-draw-prevcv'), pvCtx = pvCv.getContext('2d');
        var colorInp = ov.querySelector('.lne-draw-colorinp');
        var smInp = ov.querySelector('.lne-draw-smooth'), smVal = ov.querySelector('.lne-draw-smval'), smRow = ov.querySelector('.lne-draw-smrow');
        base.width = Math.round(st.W * Q); base.height = Math.round(st.H * Q);

        var setStatus = function(msg, warn) {
            statusEl.textContent = msg || '';
            statusEl.classList.toggle('is-warn', !!warn);
        };
        var defaultStatus = function() { setStatus(st.W + '×' + st.H + ' · ' + _('drawHint', 'Draw with a mouse, finger or stylus')); };

        // ── Rendering ──
        var strokePath = function(c, p, s) {
            if (p.length === 2) { c.beginPath(); c.arc(p[0], p[1], s / 2, 0, Math.PI * 2); c.fill(); return; }
            c.beginPath();
            c.moveTo(p[0], p[1]);
            for (var i = 2; i < p.length - 2; i += 2) {
                c.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
            }
            c.lineTo(p[p.length - 2], p[p.length - 1]);
            c.stroke();
        };
        // Deterministic PRNG so textured brushes look identical every time a drawing is re-rendered
        var rng = function(seed) {
            var a = (seed >>> 0) || 1;
            return function() {
                a = (a + 0x6D2B79F5) >>> 0;
                var t = a;
                t = Math.imul(t ^ (t >>> 15), t | 1);
                t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
                return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
            };
        };
        // Call fn(x, y) every `step` px along the polyline
        var walk = function(p, step, fn) {
            fn(p[0], p[1]);
            var carry = 0;
            for (var i = 2; i < p.length; i += 2) {
                var x0 = p[i - 2], y0 = p[i - 1], dx = p[i] - x0, dy = p[i + 1] - y0, len = Math.hypot(dx, dy);
                if (!len) continue;
                var d = step - carry;
                while (d <= len) { fn(x0 + dx * d / len, y0 + dy * d / len); d += step; }
                carry = len - (d - step);
            }
        };
        // Chaikin corner cutting: each pass replaces every segment by its 1/4 and 3/4 points (ends are kept)
        var chaikin = function(p, passes) {
            for (var n = 0; n < passes && p.length > 4; n++) {
                var out = [p[0], p[1]];
                for (var i = 0; i < p.length - 2; i += 2) {
                    var ax = p[i], ay = p[i + 1], bx = p[i + 2], by = p[i + 3];
                    out.push(ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25, ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75);
                }
                out.push(p[p.length - 2], p[p.length - 1]);
                p = out;
            }
            return p;
        };
        var brushStroke = function(c, o) {
            var t = o.t || 'p', p = o.p, s = o.s, i;
            if (t === 'm') {
                // Highlighter: wide, translucent, flat ends; one path so overlaps inside a stroke don't darken
                c.globalAlpha = 0.38; c.lineCap = 'square'; c.lineWidth = s * 2.2;
                strokePath(c, p, s * 2.2);
            } else if (t === 'd') {
                c.setLineDash([0.01, Math.max(3, s * 2.2)]); c.lineCap = 'round';
                if (p.length === 2) { c.beginPath(); c.arc(p[0], p[1], s / 2, 0, Math.PI * 2); c.fill(); }
                else strokePath(c, p, s);
            } else if (t === 'c') {
                // Broad-nib pen held at 45°: thick on one diagonal, hairline on the other.
                // The path is corner-cut first, so the edges of the ribbon are smooth instead of following every pointer jitter.
                var pc = chaikin(p, p.length < 6000 ? 2 : 1);
                var nl = s * 1.3 + 2, nx = nl * Math.SQRT1_2, ny = -nl * Math.SQRT1_2;
                c.beginPath();
                if (pc.length === 2) { c.moveTo(pc[0] + nx, pc[1] + ny); c.lineTo(pc[0] - nx, pc[1] - ny); c.lineWidth = Math.max(1, s * 0.25); c.stroke(); }
                for (i = 2; i < pc.length; i += 2) {
                    var ax = pc[i - 2], ay = pc[i - 1], bx = pc[i], by = pc[i + 1];
                    c.moveTo(ax + nx, ay + ny); c.lineTo(bx + nx, by + ny);
                    c.lineTo(bx - nx, by - ny); c.lineTo(ax - nx, ay - ny); c.closePath();
                }
                c.fill();
                c.lineWidth = 0.6; c.stroke();
            } else if (t === 'n') {
                // Pencil: thin faint core plus grainy scatter
                var rd = rng(o.r);
                c.globalAlpha = 0.6; c.lineWidth = Math.max(1.2, s * 0.4);
                strokePath(c, p, Math.max(1.2, s * 0.4));
                var spread = Math.max(1.5, s * 0.9);
                walk(p, 1, function(x, y) {
                    for (var k = 0; k < 2; k++) {
                        c.globalAlpha = 0.18 + rd() * 0.4;
                        var sz = 0.6 + rd() * Math.min(1.6, 0.6 + s * 0.08);
                        c.fillRect(x + (rd() - 0.5) * spread, y + (rd() - 0.5) * spread, sz, sz);
                    }
                });
            } else if (t === 's') {
                // Airbrush: random dots in a disc that follows the pointer
                var rs = rng(o.r), R = s * 1.6 + 4, dots = Math.round(s * 1.1) + 5, dz = s > 18 ? 2 : 1.3;
                walk(p, 2, function(x, y) {
                    for (var k = 0; k < dots; k++) {
                        var a = rs() * 6.2832, d = R * Math.sqrt(rs());
                        c.globalAlpha = 0.35 + rs() * 0.4;
                        c.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, dz, dz);
                    }
                });
            } else {
                strokePath(c, p, s);
            }
        };
        // Builds the outline of a shape object as the current path of context `c` (shared by drawing and hit-testing)
        var shapePath = function(c, o) {
            var x1 = o.a[0], y1 = o.a[1], x2 = o.a[2], y2 = o.a[3];
            var L = Math.min(x1, x2), T = Math.min(y1, y2), Rr = Math.max(x1, x2), B = Math.max(y1, y2);
            c.beginPath();
            if (o.k === 'r') c.rect(L, T, Rr - L, B - T);
            else if (o.k === 'o') c.ellipse((L + Rr) / 2, (T + B) / 2, Math.max(0.5, (Rr - L) / 2), Math.max(0.5, (B - T) / 2), 0, 0, Math.PI * 2);
            else if (o.k === 't') { c.moveTo((L + Rr) / 2, T); c.lineTo(Rr, B); c.lineTo(L, B); c.closePath(); }
            else if (defOf(o.k)) defOf(o.k).d(c, L, T, Math.max(1, Rr - L), Math.max(1, B - T));
            else if (o.k === 'l' || o.k === 'a') { c.moveTo(x1, y1); c.lineTo(x2, y2); }
        };
        // Arrow head(s) appended to the current path of `c` (shared by drawing and hit-testing)
        var addHeads = function(c, o) {
            var x1 = o.a[0], y1 = o.a[1], x2 = o.a[2], y2 = o.a[3];
            if (Math.hypot(x2 - x1, y2 - y1) <= 2) return;
            var hl = Math.max(12, o.s * 3.5), sp = Math.PI / 7;
            var one = function(x, y, ang) {
                c.moveTo(x, y); c.lineTo(x - hl * Math.cos(ang - sp), y - hl * Math.sin(ang - sp));
                c.moveTo(x, y); c.lineTo(x - hl * Math.cos(ang + sp), y - hl * Math.sin(ang + sp));
            };
            var ang = Math.atan2(y2 - y1, x2 - x1);
            one(x2, y2, ang);
            if (o.ah === 2) one(x1, y1, ang + Math.PI);
        };
        // A translucent object is drawn opaque on a scratch layer first, then composited once (no dark overlaps).
        // The scratch canvas is cached per target canvas and follows the target's transform (working resolution Q).
        var drawObj = function(c, o) {
            if (o.op && o.op < 1 && o.k !== 'e') {
                var cw = c.canvas.width, ch = c.canvas.height;
                var sc = c.canvas._lneScr || (c.canvas._lneScr = document.createElement('canvas'));
                if (sc.width !== cw || sc.height !== ch) { sc.width = cw; sc.height = ch; }
                var oc2 = sc.getContext('2d');
                var tf = c.getTransform ? c.getTransform() : null;
                oc2.setTransform(1, 0, 0, 1, 0, 0); oc2.clearRect(0, 0, cw, ch);
                if (tf) oc2.setTransform(tf);
                var plain = {}, pk;
                for (pk in o) if (Object.prototype.hasOwnProperty.call(o, pk) && pk !== 'op') plain[pk] = o[pk];
                drawObj(oc2, plain);
                c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = Math.max(0.05, Math.min(1, o.op)); c.drawImage(sc, 0, 0); c.restore();
                return;
            }
            c.save();
            c.lineCap = 'round'; c.lineJoin = 'round';
            c.lineWidth = o.s; c.strokeStyle = o.c; c.fillStyle = o.c;
            if (o.k === 'e') { c.globalCompositeOperation = 'destination-out'; c.strokeStyle = '#000'; c.fillStyle = '#000'; }
            if (o.k === 'b') { brushStroke(c, o); c.restore(); return; }
            if (o.k === 'e') { strokePath(c, o.p, o.s); c.restore(); return; }
            c.fillStyle = o.fc || o.c;
            if (o.ds === 1) c.setLineDash([Math.max(6, o.s * 3), Math.max(4, o.s * 2)]);
            else if (o.ds === 2) c.setLineDash([0.01, Math.max(4, o.s * 2)]); // round caps turn zero-length dashes into dots
            shapePath(c, o);
            if (o.f && isFillable(o.k)) c.fill('evenodd');
            c.stroke();
            if (o.k === 'a') {
                c.setLineDash([]);
                c.beginPath(); addHeads(c, o); c.stroke();
            }
            c.restore();
        };
        var rebuild = function(skip) {
            bctx.setTransform(1, 0, 0, 1, 0, 0);
            bctx.clearRect(0, 0, base.width, base.height);
            bctx.setTransform(Q, 0, 0, Q, 0, 0);
            bctx.imageSmoothingQuality = 'high';
            if (st.base && st.base.complete && st.base.naturalWidth) bctx.drawImage(st.base, 0, 0, st.W, st.H);
            for (var i = 0; i < st.objs.length; i++) { if (i !== skip) drawObj(bctx, st.objs[i]); }
            render();
        };
        // ── Select / move helpers ──
        // Bounding box of an object incl. stroke width / brush spread: [left, top, right, bottom]
        var boundsOf = function(o) {
            var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, i, pad = o.s / 2;
            if (o.p) {
                for (i = 0; i < o.p.length; i += 2) {
                    x0 = Math.min(x0, o.p[i]); x1 = Math.max(x1, o.p[i]);
                    y0 = Math.min(y0, o.p[i + 1]); y1 = Math.max(y1, o.p[i + 1]);
                }
                if (o.t === 'm') pad = o.s * 1.1; else if (o.t === 's') pad = o.s * 1.6 + 4; else if (o.t === 'c') pad = o.s * 1.3 + 2;
            } else {
                x0 = Math.min(o.a[0], o.a[2]); x1 = Math.max(o.a[0], o.a[2]);
                y0 = Math.min(o.a[1], o.a[3]); y1 = Math.max(o.a[1], o.a[3]);
                if (o.k === 'a') pad = Math.max(pad, Math.max(12, o.s * 3.5));
            }
            return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
        };
        // Copy of an object shifted by (dx, dy); committed objects are never mutated (history shares them)
        var shifted = function(o, dx, dy) {
            var n = {}, k, i, src = o.p || o.a, out = new Array(src.length);
            for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) n[k] = o[k];
            for (i = 0; i < src.length; i += 2) {
                out[i] = Math.round((src[i] + dx) * 10) / 10;
                out[i + 1] = Math.round((src[i + 1] + dy) * 10) / 10;
            }
            if (o.p) n.p = out; else n.a = out;
            return n;
        };
        // Keep at least a small part of the moved object inside the canvas so it can't be lost off-screen
        var clampShift = function(o, dx, dy) {
            var b = boundsOf(o), m = 12;
            dx = Math.max(m - b[2], Math.min(st.W - m - b[0], dx));
            dy = Math.max(m - b[3], Math.min(st.H - m - b[1], dy));
            return [dx, dy];
        };
        var hitCtx = document.createElement('canvas').getContext('2d');
        var distSeg = function(px, py, ax, ay, bx, by) {
            var dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
            var t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
            return Math.hypot(px - ax - t * dx, py - ay - t * dy);
        };
        // Topmost object under the point: first by its visible ink, then (Paint-like) by the box of an empty shape
        var hitTest = function(x, y, tol) {
            var i, o, j, r;
            for (i = st.objs.length - 1; i >= 0; i--) {
                o = st.objs[i];
                if (o.k === 'e') continue;
                if (o.k === 'b') {
                    r = tol + (o.t === 'm' ? o.s * 1.1 : o.t === 's' ? o.s * 1.6 + 4 : o.s / 2);
                    if (o.p.length === 2) { if (Math.hypot(x - o.p[0], y - o.p[1]) <= r) return i; continue; }
                    for (j = 2; j < o.p.length; j += 2) if (distSeg(x, y, o.p[j - 2], o.p[j - 1], o.p[j], o.p[j + 1]) <= r) return i;
                } else {
                    hitCtx.lineWidth = o.s + tol * 2; hitCtx.lineJoin = 'round'; hitCtx.lineCap = 'round';
                    shapePath(hitCtx, o);
                    if (o.k === 'a') addHeads(hitCtx, o); // arrow head(s)
                    if (hitCtx.isPointInStroke(x, y)) return i;
                    if (o.f && isFillable(o.k) && hitCtx.isPointInPath(x, y, 'evenodd')) return i;
                }
            }
            for (i = st.objs.length - 1; i >= 0; i--) {
                o = st.objs[i];
                if (!o.a || o.k === 'l' || o.k === 'a') continue;
                if (x >= Math.min(o.a[0], o.a[2]) && x <= Math.max(o.a[0], o.a[2]) && y >= Math.min(o.a[1], o.a[3]) && y <= Math.max(o.a[1], o.a[3])) return i;
            }
            return -1;
        };
        // ── Resize handles ──
        var canvasK = function() { return st.W / (cv.clientWidth || st.W); };
        var geomBox = function(o) {
            var src = o.p || o.a, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, i;
            for (i = 0; i < src.length; i += 2) {
                x0 = Math.min(x0, src[i]); x1 = Math.max(x1, src[i]);
                y0 = Math.min(y0, src[i + 1]); y1 = Math.max(y1, src[i + 1]);
            }
            return [x0, y0, x1, y1];
        };
        var HANDLE_CUR = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', p1: 'crosshair', p2: 'crosshair' };
        var handlesOf = function(o) {
            if (o.k === 'l' || o.k === 'a') return [{ id: 'p1', x: o.a[0], y: o.a[1] }, { id: 'p2', x: o.a[2], y: o.a[3] }];
            var b = boundsOf(o), pad = 3 * canvasK(), k = canvasK();
            var L = b[0] - pad, T = b[1] - pad, R = b[2] + pad, B = b[3] + pad, cx = (L + R) / 2, cy = (T + B) / 2;
            var out = [{ id: 'nw', x: L, y: T }, { id: 'ne', x: R, y: T }, { id: 'se', x: R, y: B }, { id: 'sw', x: L, y: B }];
            if (R - L > 40 * k) out.push({ id: 'n', x: cx, y: T }, { id: 's', x: cx, y: B });
            if (B - T > 40 * k) out.push({ id: 'e', x: R, y: cy }, { id: 'w', x: L, y: cy });
            return out;
        };
        var handleAt = function(x, y, tol) {
            if (sel === null || !st.objs[sel]) return '';
            var hs = handlesOf(st.objs[sel]), best = '', bd = tol, i, d;
            for (i = 0; i < hs.length; i++) { d = Math.hypot(x - hs[i].x, y - hs[i].y); if (d <= bd) { bd = d; best = hs[i].id; } }
            return best;
        };
        var r1 = function(v) { return Math.round(v * 10) / 10; };
        // Copy of `o` with handle `h` moved to (px, py). With `keep` the original width:height ratio is preserved
        // (lines and arrows snap to 45° steps instead). Committed objects are never mutated.
        var resized = function(o, h, px, py, keep, sx0, sy0) {
            var n = {}, k;
            for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) n[k] = o[k];
            if (o.k === 'l' || o.k === 'a') {
                var ax = h === 'p1' ? o.a[2] : o.a[0], ay = h === 'p1' ? o.a[3] : o.a[1], qx = px, qy = py;
                if (keep) {
                    var ddx = qx - ax, ddy = qy - ay, len = Math.hypot(ddx, ddy), an = Math.round(Math.atan2(ddy, ddx) / (Math.PI / 4)) * (Math.PI / 4);
                    qx = ax + len * Math.cos(an); qy = ay + len * Math.sin(an);
                }
                qx = r1(Math.max(0, Math.min(st.W, qx))); qy = r1(Math.max(0, Math.min(st.H, qy)));
                n.a = h === 'p1' ? [qx, qy, o.a[2], o.a[3]] : [o.a[0], o.a[1], qx, qy];
                return n;
            }
            var g = geomBox(o), MIN = 4, l = g[0], t = g[1], r = g[2], b = g[3], w0 = r - l, h0 = b - t;
            var mw = h.indexOf('w') >= 0, me = h.indexOf('e') >= 0, mn = h.indexOf('n') >= 0, ms = h.indexOf('s') >= 0;
            var dx = px - sx0, dy = py - sy0, nl = l, nt = t, nr = r, nb = b;
            if (mw) nl = l + dx; if (me) nr = r + dx; if (mn) nt = t + dy; if (ms) nb = b + dy;
            if ((mw || me) && nr - nl < MIN) { if (mw) nl = nr - MIN; else nr = nl + MIN; }
            if ((mn || ms) && nb - nt < MIN) { if (mn) nt = nb - MIN; else nb = nt + MIN; }
            if (keep && w0 > 0 && h0 > 0) {
                var kx = (nr - nl) / w0, ky = (nb - nt) / h0, sc;
                if ((mw || me) && (mn || ms)) sc = Math.max(kx, ky); else if (mw || me) sc = kx; else sc = ky;
                sc = Math.max(sc, MIN / Math.min(w0, h0));
                var W2 = w0 * sc, H2 = h0 * sc, cx = (l + r) / 2, cy = (t + b) / 2;
                if (mw) { nl = r - W2; nr = r; } else if (me) { nl = l; nr = l + W2; } else { nl = cx - W2 / 2; nr = cx + W2 / 2; }
                if (mn) { nt = b - H2; nb = b; } else if (ms) { nt = t; nb = t + H2; } else { nt = cy - H2 / 2; nb = cy + H2 / 2; }
            }
            var kX = w0 > 0 ? (nr - nl) / w0 : 1, kY = h0 > 0 ? (nb - nt) / h0 : 1;
            if (o.p) {
                n.p = new Array(o.p.length);
                for (var i = 0; i < o.p.length; i += 2) { n.p[i] = r1(nl + (o.p[i] - l) * kX); n.p[i + 1] = r1(nt + (o.p[i + 1] - t) * kY); }
            } else {
                var fx = o.a[0] <= o.a[2], fy = o.a[1] <= o.a[3];
                n.a = [r1(fx ? nl : nr), r1(fy ? nt : nb), r1(fx ? nr : nl), r1(fy ? nb : nt)];
            }
            return n;
        };
        var drawSelection = function() {
            var o = drag ? drag.g : (sel !== null ? st.objs[sel] : null);
            if (!o) return;
            var b = boundsOf(o), k = st.W / (cv.clientWidth || st.W), pad = 3 * k;
            ctx.save();
            ctx.lineWidth = Math.max(1, 1.5 * k);
            ctx.strokeStyle = '#ffffff'; ctx.setLineDash([]);
            ctx.strokeRect(b[0] - pad, b[1] - pad, b[2] - b[0] + pad * 2, b[3] - b[1] + pad * 2);
            ctx.strokeStyle = '#1ebc53'; ctx.setLineDash([6 * k, 4 * k]);
            ctx.strokeRect(b[0] - pad, b[1] - pad, b[2] - b[0] + pad * 2, b[3] - b[1] + pad * 2);
            ctx.setLineDash([]); ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#1ebc53'; ctx.lineWidth = Math.max(1, 2 * k);
            var hs = 5 * k;
            handlesOf(o).forEach(function(h) {
                ctx.beginPath();
                if (h.id.charAt(0) === 'p') ctx.arc(h.x, h.y, hs * 1.15, 0, Math.PI * 2); else ctx.rect(h.x - hs, h.y - hs, hs * 2, hs * 2);
                ctx.fill(); ctx.stroke();
            });
            ctx.restore();
        };
        var render = function() {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, cv.width, cv.height);
            ctx.drawImage(base, 0, 0);
            ctx.setTransform(Q, 0, 0, Q, 0, 0); // overlays (live stroke, selection) use logical coordinates
            if (drag) drawObj(ctx, drag.g);
            if (cur) drawObj(ctx, cur);
            if (st.tool === 'v') drawSelection();
        };
        var fit = function() {
            var cs = window.getComputedStyle(wrap);
            var pw = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
            var ph = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
            var wr = wrap.clientWidth - pw, hr = wrap.clientHeight - ph;
            if (wr < 10 || hr < 10) return;
            var s = Math.min(wr / st.W, hr / st.H);
            cv.style.width = Math.floor(st.W * s) + 'px';
            cv.style.height = Math.floor(st.H * s) + 'px';
        };
        if (st.base) st.base.onload = function() { rebuild(); };

        // ── History (snapshots of the object list; objects are immutable once committed) ──
        var snapshot = function() { return { o: st.objs.slice(), b: st.base }; };
        var pushHist = function() {
            liveEdit = false;
            hist = hist.slice(0, hi + 1);
            hist.push(snapshot());
            if (hist.length > HIST_LIMIT) hist.shift();
            hi = hist.length - 1;
            updateHistBtns();
        };
        var updateHistBtns = function() {
            undoBtn.disabled = hi <= 0;
            redoBtn.disabled = hi >= hist.length - 1;
        };
        var goHist = function(i) {
            if (i < 0 || i >= hist.length) return;
            hi = i;
            st.objs = hist[hi].o.slice(); st.base = hist[hi].b;
            sel = null; drag = null; liveEdit = false;
            rebuild(); updateHistBtns(); syncUI();
        };
        hist.push(snapshot()); hi = 0; updateHistBtns();

        // ── UI sync ──
        var hex7 = function(c, d) { return (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) ? c : d; };
        var syncUI = function() {
            var so = selObj(), kind = so ? so.k : st.tool;
            var curColor = so ? so.c : st.color;
            ov.querySelectorAll('.lne-draw-tool[data-tool]').forEach(function(b) { b.setAttribute('aria-pressed', b.dataset.tool === st.tool ? 'true' : 'false'); });
            ov.querySelectorAll('.lne-draw-btype').forEach(function(b) { b.setAttribute('aria-pressed', b.dataset.brush === st.brush ? 'true' : 'false'); });
            ov.querySelector('.lne-draw-sec-brushes').classList.toggle('is-dim', st.tool !== 'b');
            var isEraser = st.tool === 'e';
            var isShp = isShape(kind), fillable = isShp && isFillable(kind);
            fillChk.disabled = !fillable; fillChk.checked = so ? !!so.f : st.fill;
            fillColInp.disabled = !fillable;
            fillColInp.value = hex7(so ? (so.fc || so.c) : (st.fc || st.color), '#000000');
            fcSameBtn.disabled = !fillable || !(so ? so.fc : st.fc);
            keepChk.disabled = !(st.tool === 'v' || isShape(st.tool));
            dashSel.disabled = !isShp; dashSel.value = String(so ? (so.ds || 0) : st.ds);
            ahSel.disabled = kind !== 'a'; ahSel.value = String(so ? (so.ah || 1) : st.ah);
            var opOff = isEraser || (st.tool === 'v' && !so);
            var opPct = Math.round((so ? (so.op || 1) * 100 : st.op));
            opInp.disabled = opOff; opInp.value = opPct; opVal.textContent = opVal2.textContent = opPct + '%';
            ov.querySelector('.lne-draw-sec-opacity').classList.toggle('is-off', opOff);
            smInp.value = st.sm; smVal.textContent = st.sm + '%';
            smRow.classList.toggle('is-off', !(st.tool === 'b' || st.tool === 'e'));
            [fillChk, dashSel, ahSel, keepChk].forEach(function(el) {
                var row = el.closest('label, .lne-draw-row'); if (row) row.classList.toggle('is-off', el.disabled);
            });
            fillColInp.closest('.lne-draw-row').classList.toggle('is-off', fillColInp.disabled);
            sizeInp.value = so ? so.s : st.size;
            ov.querySelector('.lne-draw-sec-colors').classList.toggle('is-off', isEraser);
            var customSel = true;
            ov.querySelectorAll('.lne-draw-sw[data-color]').forEach(function(b) {
                var on = b.dataset.color.toLowerCase() === curColor.toLowerCase();
                if (on) customSel = false;
                b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
            ov.querySelector('.lne-draw-sw-custom').classList.toggle('is-on', customSel && !isEraser);
            if (customSel) colorInp.value = curColor.length === 7 ? curColor : '#000000';
            drawPreview();
            cv.style.cursor = isEraser ? 'cell' : (st.tool === 'v' ? 'default' : 'crosshair');
        };
        var drawPreview = function() {
            var pso = selObj(), W = pvCv.width, H = pvCv.height, s = Math.min(pso ? pso.s : st.size, 24);
            pvCtx.clearRect(0, 0, W, H);
            if (st.tool === 'v') return;
            if (st.tool === 'e') {
                pvCtx.save();
                pvCtx.strokeStyle = '#555'; pvCtx.lineWidth = 1.5; pvCtx.setLineDash([4, 3]);
                pvCtx.beginPath(); pvCtx.arc(W / 2, H / 2, Math.max(2, s / 2), 0, Math.PI * 2); pvCtx.stroke();
                pvCtx.restore();
                return;
            }
            var pts = [];
            for (var i = 0; i <= 40; i++) { var u = i / 40; pts.push(18 + u * (W - 36), H / 2 + Math.sin(u * Math.PI * 2) * H * 0.2); }
            var pop = pso ? pso.op : (st.op < 100 ? st.op / 100 : 0);
            drawObj(pvCtx, { k: 'b', c: pso ? pso.c : st.color, s: s, t: st.tool === 'b' ? st.brush : 'p', r: 7, p: pts, op: pop || undefined });
        };
        var setTool = function(t) { st.tool = t; if (t !== 'v') { sel = null; } syncUI(); render(); };
        var setBrush = function(b) { if (!BRUSHES[b]) return; st.brush = b; st.tool = 'b'; sel = null; syncUI(); render(); };
        // Apply a property patch to the selected object (null deletes a key). `live` edits (sliders, colour picker) share one history step.
        var editSel = function(patch, live) {
            var o = selObj();
            if (!o || drag) return false;
            var n = {}, k;
            for (k in o) if (Object.prototype.hasOwnProperty.call(o, k)) n[k] = o[k];
            for (k in patch) { if (patch[k] === null) delete n[k]; else n[k] = patch[k]; }
            st.objs = st.objs.slice(); st.objs[sel] = n;
            if (live && liveEdit) hist[hi] = snapshot(); else { pushHist(); liveEdit = !!live; }
            rebuild(); syncUI();
            return true;
        };
        var setColor = function(c, live) {
            if (editSel({ c: c }, live)) return;
            st.color = c; if (st.tool === 'e') st.tool = 'b'; syncUI();
        };

        ov.addEventListener('click', function(e) {
            var tb = e.target.closest('.lne-draw-tool');
            if (tb) { if (tb.dataset.brush) setBrush(tb.dataset.brush); else setTool(tb.dataset.tool); return; }
            var sw = e.target.closest('.lne-draw-sw[data-color]'); if (sw) { setColor(sw.dataset.color, false); return; }
        });
        colorInp.addEventListener('input', function() { setColor(colorInp.value, true); });
        sizeInp.addEventListener('input', function() {
            var v = Math.max(1, Math.min(96, parseInt(sizeInp.value, 10) || 4));
            if (!editSel({ s: v }, true)) { st.size = v; syncUI(); }
        });
        fillChk.addEventListener('change', function() {
            if (!editSel({ f: fillChk.checked ? 1 : 0 }, false)) { st.fill = fillChk.checked; syncUI(); }
        });
        fillColInp.addEventListener('input', function() {
            if (!editSel({ fc: fillColInp.value, f: 1 }, true)) { st.fc = fillColInp.value; st.fill = true; syncUI(); } // picking a fill colour turns the fill on
        });
        fcSameBtn.addEventListener('click', function() {
            if (!editSel({ fc: null }, false)) { st.fc = null; syncUI(); }
        });
        dashSel.addEventListener('change', function() {
            var v = parseInt(dashSel.value, 10) || 0;
            if (!editSel({ ds: v || null }, false)) { st.ds = v; syncUI(); }
        });
        ahSel.addEventListener('change', function() {
            var v = parseInt(ahSel.value, 10) === 2 ? 2 : 1;
            if (!editSel({ ah: v === 2 ? 2 : null }, false)) { st.ah = v; syncUI(); }
        });
        opInp.addEventListener('input', function() {
            var pct = Math.max(10, Math.min(100, parseInt(opInp.value, 10) || 100));
            if (!editSel({ op: pct >= 100 ? null : pct / 100 }, true)) { st.op = pct; syncUI(); }
        });
        [colorInp, sizeInp, fillColInp, opInp].forEach(function(el) { el.addEventListener('change', function() { liveEdit = false; }); });
        keepChk.addEventListener('change', function() { st.keep = keepChk.checked; });
        smInp.addEventListener('input', function() { st.sm = Math.max(0, Math.min(100, parseInt(smInp.value, 10) || 0)); smVal.textContent = st.sm + '%'; });
        undoBtn.addEventListener('click', function() { goHist(hi - 1); });
        redoBtn.addEventListener('click', function() { goHist(hi + 1); });
        ov.querySelector('.lne-draw-clear').addEventListener('click', function() {
            if (!st.objs.length && !st.base) return;
            st.objs = []; st.base = null; sel = null; pushHist(); rebuild();
        });
        ov.querySelector('.lne-draw-ratio').addEventListener('change', function(e) {
            var d = RATIOS[e.target.value]; if (!d) return;
            st.W = d[0]; st.H = d[1]; Q = calcQ();
            cv.width = base.width = Math.round(st.W * Q); cv.height = base.height = Math.round(st.H * Q);
            fit(); rebuild(); defaultStatus();
        });

        // ── Pointer input ──
        var toPt = function(e) {
            var rc = cv.getBoundingClientRect();
            var x = (e.clientX - rc.left) * (st.W / rc.width), y = (e.clientY - rc.top) * (st.H / rc.height);
            return [Math.max(0, Math.min(st.W, Math.round(x * 10) / 10)), Math.max(0, Math.min(st.H, Math.round(y * 10) / 10))];
        };
        var constrain = function(o, force) {
            if (!(force || st.keep) || !isShape(o.k)) return;
            var dx = o.a[2] - o.a[0], dy = o.a[3] - o.a[1], m = Math.max(Math.abs(dx), Math.abs(dy));
            if (o.k === 'l' || o.k === 'a') { // lines and arrows snap to 45° steps
                var len = Math.hypot(dx, dy), an = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
                o.a[2] = Math.round((o.a[0] + len * Math.cos(an)) * 10) / 10; o.a[3] = Math.round((o.a[1] + len * Math.sin(an)) * 10) / 10;
                return;
            }
            o.a[2] = o.a[0] + (dx < 0 ? -m : m); o.a[3] = o.a[1] + (dy < 0 ? -m : m);
        };
        // Stroke stabiliser ("lazy string"): the stored point trails the pointer and only moves once the pointer is further than
        // `r` away. Integer pointer coordinates scaled to the canvas produce a staircase on slow strokes; this removes it.
        // r is constant in screen pixels (0…12 px at 100 %), so the feel doesn't change with the canvas zoom.
        var flt = null;
        var stab = function(q) {
            var r = st.sm / 100 * 12 * (st.W / (cv.clientWidth || st.W));
            if (!flt || r < 0.4) { flt = [q[0], q[1]]; return flt; }
            var dx = q[0] - flt[0], dy = q[1] - flt[1], d = Math.hypot(dx, dy);
            if (d > r) { var f = (d - r) / d; flt = [Math.round((flt[0] + dx * f) * 10) / 10, Math.round((flt[1] + dy * f) * 10) / 10]; }
            return flt;
        };
        cv.addEventListener('pointerdown', function(e) {
            if (activeId !== null) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();
            activeId = e.pointerId;
            try { cv.setPointerCapture(e.pointerId); } catch (err) {}
            var p = toPt(e);
            if (st.tool === 'v') {
                var k0 = st.W / (cv.getBoundingClientRect().width || st.W);
                var hh = handleAt(p[0], p[1], (e.pointerType === 'mouse' ? 9 : 16) * k0);
                if (hh) { // grab a resize handle of the selected object
                    drag = { idx: sel, o: st.objs[sel], sx: p[0], sy: p[1], g: st.objs[sel], moved: false, h: hh };
                    cv.style.cursor = HANDLE_CUR[hh] || 'default';
                    rebuild(sel);
                    return;
                }
                var hit = hitTest(p[0], p[1], (e.pointerType === 'mouse' ? 5 : 12) * k0);
                if (hit < 0) { sel = null; activeId = null; try { cv.releasePointerCapture(e.pointerId); } catch (err) {} syncUI(); render(); return; }
                sel = hit;
                syncUI();
                drag = { idx: hit, o: st.objs[hit], sx: p[0], sy: p[1], g: st.objs[hit], moved: false };
                cv.style.cursor = 'move';
                rebuild(hit); // base without the dragged object; it is drawn on top as a ghost while moving
                return;
            }
            flt = [p[0], p[1]];
            if (st.tool === 'b') cur = { k: 'b', c: st.color, s: st.size, t: st.brush, r: (Math.random() * 4294967295) >>> 0, p: [p[0], p[1]] };
            else if (st.tool === 'e') cur = { k: 'e', c: st.color, s: st.size, p: [p[0], p[1]] };
            else {
                cur = { k: st.tool, c: st.color, s: st.size, f: st.fill ? 1 : 0, a: [p[0], p[1], p[0], p[1]] };
                if (st.fc && isFillable(st.tool)) cur.fc = st.fc;
                if (st.ds) cur.ds = st.ds;
                if (st.tool === 'a' && st.ah === 2) cur.ah = 2;
            }
            if (cur.k !== 'e' && st.op < 100) cur.op = st.op / 100;
            render();
        });
        cv.addEventListener('pointermove', function(e) {
            if (st.tool === 'v' && !drag && e.buttons === 0 && activeId === null) {
                var kh = st.W / (cv.getBoundingClientRect().width || st.W), ph = toPt(e);
                var hov = handleAt(ph[0], ph[1], 9 * kh);
                cv.style.cursor = hov ? (HANDLE_CUR[hov] || 'default') : (hitTest(ph[0], ph[1], 5 * kh) >= 0 ? 'move' : 'default');
                return;
            }
            if (e.pointerId !== activeId) return;
            if (drag) {
                e.preventDefault();
                var pm = toPt(e);
                if (drag.h) { // resize (Shift or "Keep proportions" preserves the aspect ratio)
                    drag.g = resized(drag.o, drag.h, pm[0], pm[1], st.keep || e.shiftKey, drag.sx, drag.sy);
                    drag.moved = true;
                    render();
                    return;
                }
                var sh = clampShift(drag.o, pm[0] - drag.sx, pm[1] - drag.sy);
                if (e.shiftKey) { if (Math.abs(sh[0]) > Math.abs(sh[1])) sh[1] = 0; else sh[0] = 0; } // Shift = move along one axis
                if (sh[0] || sh[1]) drag.moved = true;
                drag.g = shifted(drag.o, sh[0], sh[1]);
                render();
                return;
            }
            if (!cur) return;
            e.preventDefault();
            if (cur.p) {
                var evs = (typeof e.getCoalescedEvents === 'function' && e.getCoalescedEvents()) || [];
                if (!evs.length) evs = [e];
                for (var i = 0; i < evs.length; i++) {
                    var q = stab(toPt(evs[i])), n = cur.p.length;
                    var dx = q[0] - cur.p[n - 2], dy = q[1] - cur.p[n - 1];
                    if (dx * dx + dy * dy >= 0.64) cur.p.push(q[0], q[1]);
                }
            } else {
                var q2 = toPt(e); cur.a[2] = q2[0]; cur.a[3] = q2[1];
                constrain(cur, e.shiftKey);
            }
            render();
        });
        var endStroke = function(e, cancel) {
            if (e.pointerId !== activeId) return;
            try { cv.releasePointerCapture(e.pointerId); } catch (err) {}
            activeId = null;
            if (drag) {
                var d = drag; drag = null;
                cv.style.cursor = 'default';
                if (!cancel && d.moved) {
                    st.objs = st.objs.slice(); st.objs[d.idx] = d.g;
                    rebuild(); pushHist();
                } else rebuild();
                return;
            }
            var o = cur; cur = null;
            if (!cancel && o && o.p && o.p.length > 2) { // the stabiliser lags behind the pointer: finish the line where the pointer was lifted
                var fq = toPt(e), ln = o.p.length;
                if (Math.hypot(fq[0] - o.p[ln - 2], fq[1] - o.p[ln - 1]) >= 0.8) o.p.push(fq[0], fq[1]);
            }
            flt = null;
            if (!cancel && o) {
                var keep = true;
                if (o.a && Math.abs(o.a[2] - o.a[0]) < 2 && Math.abs(o.a[3] - o.a[1]) < 2) keep = false; // accidental tap with a shape tool
                if (keep && st.objs.length < MAX_OBJS) {
                    if (o.p && o.p.length > 6) o.p = simplify(o.p);
                    st.objs.push(o); drawObj(bctx, o); pushHist();
                } else if (keep) setStatus(_('drawFailed', 'Could not create the drawing'), true);
            }
            render();
        };
        // Drop points that sit almost on the line between their neighbours (keeps the stored JSON small)
        var simplify = function(p) {
            var out = [p[0], p[1]];
            for (var i = 2; i < p.length - 2; i += 2) {
                var ax = out[out.length - 2], ay = out[out.length - 1];
                var dx = p[i] - ax, dy = p[i + 1] - ay;
                if (dx * dx + dy * dy >= 1.0) out.push(p[i], p[i + 1]);
            }
            out.push(p[p.length - 2], p[p.length - 1]);
            return out;
        };
        cv.addEventListener('pointerup', function(e) { endStroke(e, false); });
        cv.addEventListener('pointercancel', function(e) { endStroke(e, true); });
        cv.addEventListener('contextmenu', function(e) { e.preventDefault(); });

        // ── Keyboard: Ctrl/Cmd+Z, Ctrl+Y / Ctrl+Shift+Z while the pad is open ──
        var onKey = function(e) {
            if (!ov.parentNode) return;
            var mod = e.ctrlKey || e.metaKey, k = (e.key || '').toLowerCase();
            if (mod && k === 'z') { e.preventDefault(); e.stopPropagation(); goHist(e.shiftKey ? hi + 1 : hi - 1); }
            else if (mod && k === 'y') { e.preventDefault(); e.stopPropagation(); goHist(hi + 1); }
            else if (st.tool === 'v' && sel !== null && !drag && sel < st.objs.length && !(e.target && e.target.closest && e.target.closest('input, select, textarea'))) {
                var step = e.shiftKey ? 10 : 1, mvx = 0, mvy = 0;
                if (k === 'delete' || k === 'backspace') {
                    e.preventDefault(); e.stopPropagation();
                    st.objs = st.objs.slice(); st.objs.splice(sel, 1); sel = null;
                    pushHist(); rebuild(); syncUI(); return;
                }
                if (k === 'arrowleft') mvx = -step; else if (k === 'arrowright') mvx = step;
                else if (k === 'arrowup') mvy = -step; else if (k === 'arrowdown') mvy = step; else return;
                e.preventDefault(); e.stopPropagation();
                var cs = clampShift(st.objs[sel], mvx, mvy);
                if (!cs[0] && !cs[1]) return;
                st.objs = st.objs.slice(); st.objs[sel] = shifted(st.objs[sel], cs[0], cs[1]);
                pushHist(); rebuild();
            }
        };
        document.addEventListener('keydown', onKey, true);

        // ── Responsive fit ──
        var ro = null;
        var onWinResize = function() { fit(); };
        if (typeof ResizeObserver === 'function') { ro = new ResizeObserver(function() { fit(); }); ro.observe(wrap); }
        window.addEventListener('resize', onWinResize);
        window.addEventListener('orientationchange', onWinResize);
        if (window.visualViewport) window.visualViewport.addEventListener('resize', onWinResize);
        var cleanup = function() {
            document.removeEventListener('keydown', onKey, true);
            window.removeEventListener('resize', onWinResize);
            window.removeEventListener('orientationchange', onWinResize);
            if (window.visualViewport) window.visualViewport.removeEventListener('resize', onWinResize);
            if (ro) ro.disconnect();
        };

        // ── Insert / apply ──
        var commit = function(ovEl, close) {
            var hasBase = !!(st.base && st.base.complete && st.base.naturalWidth);
            if (!st.objs.length && !hasBase) { setStatus(_('drawEmpty', 'Draw something first'), true); return; }
            var url;
            try {
                // `base` already holds the drawing at the working resolution Q (up to 2x), so the export is sharp on HiDPI screens;
                // the <img> keeps the logical width/height below.
                var out = document.createElement('canvas'); out.width = base.width; out.height = base.height;
                var oc = out.getContext('2d');
                oc.fillStyle = '#ffffff'; oc.fillRect(0, 0, out.width, out.height);
                oc.drawImage(base, 0, 0);
                url = out.toDataURL('image/png');
                // Lossless WebP is far smaller than PNG for sketches; keep PNG where the
                // browser can't encode WebP (it silently falls back to PNG) or the result isn't smaller.
                try {
                    var wp = out.toDataURL('image/webp', 1);
                    if (wp.indexOf('data:image/webp') === 0 && wp.length < url.length) url = wp;
                } catch (e2) { /* keep PNG */ }
                // No WebP and a heavy PNG: fall back to the logical size so the note doesn't balloon
                if (url.indexOf('data:image/webp') !== 0 && url.length > 3500000 && base.width > st.W) {
                    out.width = st.W; out.height = st.H; oc = out.getContext('2d');
                    oc.imageSmoothingQuality = 'high';
                    oc.fillStyle = '#ffffff'; oc.fillRect(0, 0, st.W, st.H);
                    oc.drawImage(base, 0, 0, st.W, st.H);
                    url = out.toDataURL('image/png');
                }
            } catch (err) { console.error('Drawing export failed', err); setStatus(_('drawFailed', 'Could not create the drawing'), true); return; }
            var json = '';
            if (!hasBase) {
                json = JSON.stringify({ v: 1, w: st.W, h: st.H, o: st.objs });
                if (json.length > MAX_JSON) json = ''; // too heavy to store: the PNG is still editable as a base layer
            }
            var alt = editing ? (existingImg.getAttribute('alt') || '') : '';
            alt = alt || _('drawTitle', 'Drawing');
            done = true;
            if (editing) {
                self._saveSnap();
                existingImg.setAttribute('src', url);
                existingImg.setAttribute('alt', alt);
                existingImg.setAttribute('width', st.W);
                existingImg.setAttribute('height', st.H);
                if (json) existingImg.setAttribute('data-lne-draw', json); else existingImg.removeAttribute('data-lne-draw');
                existingImg.classList.add('lne-drawing');
                self._initAll();
                self._syncState();
            } else {
                var img = document.createElement('img');
                img.className = 'lne-drawing';
                img.setAttribute('src', url);
                img.setAttribute('alt', alt);
                img.setAttribute('width', st.W);
                img.setAttribute('height', st.H);
                img.setAttribute('style', 'max-width:100%;height:auto;display:block;margin:8px 0;border-radius:6px;');
                if (json) img.setAttribute('data-lne-draw', json);
                self._insertHTML(img.outerHTML);
            }
            close();
        };

        fit(); syncUI(); rebuild();
        sizeInp.value = st.size; fillChk.checked = st.fill; keepChk.checked = st.keep;
        if (restored) setStatus(_('drawRestored', 'Unsaved sketch restored')); else defaultStatus();
        // Layout is final one frame after the overlay is attached
        requestAnimationFrame(function() { fit(); });
        return r;
    }

    // ── Video modal ──────────────────────────────────────────────────────

    _modalVideo() {
        var self = this;
        var r = this._modal(this._('videoInsert','Insert Video'), 'bi bi-play-circle',
            '<div class="lne-tabs">' +
            '<button class="lne-tab lne-tab-a" data-t="plat"><i class="bi bi-globe"></i>' + this._('videoPlatform','Platform') + '</button>' +
            '<button class="lne-tab" data-t="dir"><i class="bi bi-link-45deg"></i>' + this._('videoDirectLink','Direct link') + '</button>' +
            '<button class="lne-tab" data-t="ifr"><i class="bi bi-code-slash"></i>' + this._('videoCustomIframe','Custom iframe') + '</button>' +
            '</div>' +
            /* Platform */
            '<div class="lne-tp" id="lne-tp-plat">' +
            '<div class="lne-fg"><label>' + this._('videoPlatformSelect','Platform') + '</label>' +
            '<select id="lne-vplat" class="lne-inp"><option value="youtube">YouTube</option><option value="rutube">Rutube</option><option value="vk">VK Video</option><option value="vimeo">Vimeo</option><option value="dailymotion">Dailymotion</option><option value="twitch">Twitch</option></select></div>' +
            '<div class="lne-fg"><label>' + this._('videoUrl','Video URL') + '</label><input type="url" id="lne-vurl" class="lne-inp" placeholder="https://www.youtube.com/watch?v=..."></div>' +
            '<div class="lne-fg"><label>' + this._('videoPlaybackSettings','Playback') + '</label>' +
            '<div class="lne-checks">' +
            '<label class="lne-chk"><input type="checkbox" id="lne-vauto"><span>' + this._('videoAutoplay','Autoplay') + '</span></label>' +
            '<label class="lne-chk"><input type="checkbox" id="lne-vloop"><span>' + this._('videoLoop','Loop') + '</span></label>' +
            '<label class="lne-chk"><input type="checkbox" id="lne-vmute"><span>' + this._('videoMute','Mute') + '</span></label>' +
            '</div></div>' +
            '<div id="lne-vprev" style="display:none;margin-top:8px;border-radius:6px;overflow:hidden;background:#000;max-height:160px;"></div>' +
            '</div>' +
            /* Direct */
            '<div class="lne-tp" id="lne-tp-dir" style="display:none">' +
            '<div class="lne-fg"><label>' + this._('videoDirectUrl','Direct URL (mp4/webm/ogg)') + '</label><input type="url" id="lne-vdir" class="lne-inp" placeholder="https://example.com/video.mp4"></div>' +
            '<div class="lne-row">' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('videoWidth','Width') + '</label><input type="number" id="lne-vdw" class="lne-inp" value="560"></div>' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('videoHeight','Height') + '</label><input type="number" id="lne-vdh" class="lne-inp" value="315"></div></div>' +
            '<div class="lne-checks">' +
            '<label class="lne-chk"><input type="checkbox" id="lne-vdauto"><span>' + this._('videoAutoplay','Autoplay') + '</span></label>' +
            '<label class="lne-chk"><input type="checkbox" id="lne-vdloop"><span>' + this._('videoLoop','Loop') + '</span></label>' +
            '<label class="lne-chk"><input type="checkbox" id="lne-vdmute"><span>' + this._('videoMute','Mute') + '</span></label>' +
            '</div></div>' +
            /* Custom iframe */
            '<div class="lne-tp" id="lne-tp-ifr" style="display:none">' +
            '<div class="lne-fg"><label>' + this._('videoIframeCode','Embed / iframe code') + '</label>' +
            '<textarea id="lne-vifr" class="lne-inp" rows="4" style="font-family:monospace;font-size:12px;resize:vertical;" placeholder="<iframe src=\'...\'>"></textarea></div>' +
            '<p class="lne-hint">' + this._('videoIframeHint','Paste any embed code — it will be inserted as-is.') + '</p></div>',
        function(ov, close) {
            var active = ov.querySelector('.lne-tab-a').dataset.t;
            if (active === 'plat') {
                var url = ov.querySelector('#lne-vurl').value.trim(); if (!url) return;
                var embed = self._buildEmbed(url, ov.querySelector('#lne-vplat').value,
                    ov.querySelector('#lne-vauto').checked ? 1:0,
                    ov.querySelector('#lne-vloop').checked ? 1:0,
                    ov.querySelector('#lne-vmute').checked ? 1:0);
                if (embed) { self._insertHTML('<div class="lne-video-wrapper" contenteditable="false" style="' + self._arStyle(embed) + '">' + embed + '</div>'); close(); }
            } else if (active === 'dir') {
                var dUrl = ov.querySelector('#lne-vdir').value.trim(); if (!dUrl) return;
                var vw = ov.querySelector('#lne-vdw').value || '560', vh = ov.querySelector('#lne-vdh').value || '315';
                var ap = ov.querySelector('#lne-vdauto').checked, lp = ov.querySelector('#lne-vdloop').checked, mu = ov.querySelector('#lne-vdmute').checked;
                var videoHtml = '<video width="' + vw + '" height="' + vh + '" controls style="max-width:100%"' +
                    (ap?' autoplay':'') + (lp?' loop':'') + (mu?' muted':'') + '><source src="' + dUrl + '"></video>';
                self._insertHTML('<div class="lne-video-wrapper" contenteditable="false" style="aspect-ratio:' + vw + '/' + vh + ';max-width:' + vw + 'px">' + videoHtml + '</div>');
                close();
            } else {
                var code = ov.querySelector('#lne-vifr').value.trim(); if (!code) return;
                self._insertHTML('<div class="lne-video-wrapper" contenteditable="false" style="' + self._arStyle(code) + '">' + code + '</div>'); close();
            }
        }, true);

        // Wire tabs + live preview
        setTimeout(function() {
            r.ov.querySelectorAll('.lne-tab').forEach(function(btn) {
                btn.addEventListener('click', function() {
                    r.ov.querySelectorAll('.lne-tab').forEach(function(b) { b.classList.remove('lne-tab-a'); });
                    btn.classList.add('lne-tab-a');
                    r.ov.querySelectorAll('.lne-tp').forEach(function(p) { p.style.display='none'; });
                    r.ov.querySelector('#lne-tp-' + btn.dataset.t).style.display = '';
                });
            });
            var urlI = r.ov.querySelector('#lne-vurl');
            var platI = r.ov.querySelector('#lne-vplat');
            var prev = r.ov.querySelector('#lne-vprev');
            function updPrev() {
                var url = urlI.value.trim();
                if (!url) { prev.style.display='none'; prev.innerHTML=''; return; }
                var embed = self._buildEmbed(url, platI.value, 0, 0, 0);
                if (embed) {
                    prev.innerHTML = embed; prev.style.display='';
                    var el = prev.querySelector('iframe,video');
                    if (el) { el.style.width='100%'; el.style.height='155px'; el.style.pointerEvents='none'; }
                } else { prev.innerHTML=''; prev.style.display='none'; }
            }
            urlI.addEventListener('input', updPrev);
            platI.addEventListener('change', function() {
                var ph = {
                    youtube: 'https://www.youtube.com/watch?v=...',
                    rutube: 'https://rutube.ru/video/...',
                    vk: 'https://vkvideo.ru/video-123_456 или live.vkvideo.ru/channel',
                    vimeo: 'https://vimeo.com/...',
                    dailymotion: 'https://www.dailymotion.com/video/...',
                    twitch: 'https://www.twitch.tv/channel или /videos/123456'
                };
                urlI.placeholder = ph[platI.value] || 'https://...';
                updPrev();
            });
        }, 0);
    }

    // Вычисляет aspect-ratio и max-width из width/height атрибутов iframe/video в html-строке
    _arStyle(html) {
        var w = html.match(/width=["']?(\d+)/i);
        var h = html.match(/height=["']?(\d+)/i);
        if (w && h) {
            return 'aspect-ratio:' + w[1] + '/' + h[1] + ';max-width:' + w[1] + 'px';
        }
        return 'aspect-ratio:16/9';
    }

    _buildEmbed(url, platform, ap, lp, mu) {
        var yt = url.match(/(?:youtube\.com\/(?:watch\?v=|live\/|shorts\/)|youtu\.be\/)([^&?\s#]+)/);
        if (yt) {
            var p = 'rel=0&modestbranding=1' + (ap?'&autoplay=1':'') + (mu?'&mute=1':'') + (lp?'&loop=1&playlist='+yt[1]:'');
            return '<iframe width="560" height="315" src="https://www.youtube.com/embed/' + yt[1] + '?' + p + '" frameborder="0" allowfullscreen allow="accelerometer;autoplay;clipboard-write;encrypted-media;gyroscope;picture-in-picture"></iframe>';
        }
        var ru = url.match(/rutube\.ru\/video\/([a-f0-9]+)/);
        if (ru) return '<iframe width="560" height="315" src="https://rutube.ru/play/embed/' + ru[1] + '" frameborder="0" allowfullscreen></iframe>';
        var vi = url.match(/vimeo\.com\/(\d+)/);
        if (vi) { var vp=(ap?'autoplay=1':'')+(mu?'&muted=1':'')+(lp?'&loop=1':''); return '<iframe src="https://player.vimeo.com/video/'+vi[1]+(vp?'?'+vp:'')+'" width="560" height="315" frameborder="0" allowfullscreen></iframe>'; }
        var dm = url.match(/dailymotion\.com\/video\/([a-z0-9]+)/i);
        if (dm) return '<iframe src="https://www.dailymotion.com/embed/video/' + dm[1] + '" width="560" height="315" frameborder="0" allowfullscreen></iframe>';

        // Twitch VOD: twitch.tv/videos/123456
        var twV = url.match(/twitch\.tv\/videos\/(\d+)/);
        if (twV) return '<iframe src="https://player.twitch.tv/?video=v' + twV[1] + '&parent=' + window.location.hostname + (ap?'&autoplay=true':'&autoplay=false') + (mu?'&muted=true':'') + '" width="560" height="315" frameborder="0" allowfullscreen allow="autoplay"></iframe>';
        // Twitch clip: clips.twitch.tv/SlugName or twitch.tv/channel/clip/SlugName
        var twCl = url.match(/clips\.twitch\.tv\/([^/?#]+)/) || url.match(/twitch\.tv\/[^/]+\/clip\/([^/?#]+)/);
        if (twCl) return '<iframe src="https://clips.twitch.tv/embed?clip=' + twCl[1] + '&parent=' + window.location.hostname + '" width="560" height="315" frameborder="0" allowfullscreen allow="autoplay"></iframe>';
        // Twitch live channel: twitch.tv/channelname
        var twC = url.match(/twitch\.tv\/([^/?#]+)/);
        if (twC) return '<iframe src="https://player.twitch.tv/?channel=' + twC[1] + '&parent=' + window.location.hostname + (ap?'&autoplay=true':'&autoplay=false') + (mu?'&muted=true':'') + '" width="560" height="315" frameborder="0" allowfullscreen allow="autoplay"></iframe>';

        // VK Video / VK Live — поддержка vk.com, vkvideo.ru, vk.ru
        // Форматы: vk.com/video-123_456, vkvideo.ru/video-123_456, vk.com/video?z=video-123_456
        var vkM = url.match(/(?:vk\.com|vkvideo\.ru|vk\.ru)\/video(-?\d+_\d+)/) ||
                  url.match(/(?:vk\.com|vkvideo\.ru|vk\.ru)\/video\?z=video(-?\d+_\d+)/);
        if (vkM) {
            var parts = vkM[1].split('_');
            return '<iframe src="https://vkvideo.ru/video_ext.php?oid=' + parts[0] + '&id=' + parts[1] + '&hd=2' + (ap?'&autoplay=1':'') + '" width="560" height="315" frameborder="0" allowfullscreen allow="autoplay; encrypted-media; fullscreen; picture-in-picture"></iframe>';
        }
        // VK Live stream: vk.com/live или vkvideo.ru/live (трансляции сообществ/пользователей)
        var vkLive = url.match(/(?:vk\.com|vkvideo\.ru)\/(?:live\?z=video|live\/)(-?\d+_\d+)/) ||
                     url.match(/(?:vk\.com|vkvideo\.ru)\/video(-?\d+_\d+).*live/);
        if (vkLive) {
            var lparts = vkLive[1].split('_');
            return '<iframe src="https://vkvideo.ru/video_ext.php?oid=' + lparts[0] + '&id=' + lparts[1] + '&hd=2' + (ap?'&autoplay=1':'') + '" width="560" height="315" frameborder="0" allowfullscreen allow="autoplay; encrypted-media; fullscreen; picture-in-picture"></iframe>';
        }
        // live.vkvideo.ru/channelname — VK Live стриминговая платформа
        // embed URL: https://live.vkvideo.ru/app/embed/{channelname}
        var vkLiveCh = url.match(/live\.vkvideo\.ru\/(?!app\/)([^/?#]+)/);
        if (vkLiveCh) {
            return '<iframe src="https://live.vkvideo.ru/app/embed/' + vkLiveCh[1] + '" width="620" height="378" frameborder="0" allowfullscreen scrolling="no" allow="autoplay; encrypted-media; fullscreen; picture-in-picture"></iframe>';
        }

        if (url.match(/\.(mp4|webm|ogg)(\?|$)/i)) return '<video width="560" height="315" controls' + (ap?' autoplay':'') + (mu?' muted':'') + (lp?' loop':'') + ' style="max-width:100%"><source src="' + url + '"></video>';
        return null;
    }

    // ── Table modal ──────────────────────────────────────────────────────

    _modalTable() {
        var self = this;
        var r = this._modal(this._('createTable','Insert Table'), 'bi bi-table',
            '<div class="lne-row">' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('numberOfRows','Rows') + '</label><input type="number" id="lne-trows" class="lne-inp" value="3" min="1" max="30"></div>' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('numberOfColumns','Columns') + '</label><input type="number" id="lne-tcols" class="lne-inp" value="3" min="1" max="15"></div>' +
            '</div>' +
            '<div class="lne-checks">' +
            '<label class="lne-chk"><input type="checkbox" id="lne-thdr" checked><span>' + this._('tableHeaderRow','Header row') + '</span></label>' +
            '<label class="lne-chk"><input type="checkbox" id="lne-tzebra"><span>' + this._('tableZebra','Zebra striping') + '</span></label>' +
            '</div>' +
            '<div class="lne-fg"><label>' + this._('tableWidth','Width') + '</label>' +
            '<select id="lne-twid" class="lne-inp"><option value="100%">Full width (100%)</option><option value="auto">Auto</option><option value="50%">50%</option><option value="75%">75%</option></select></div>' +
            this._tableStyleUI({ style: 'grid', color: '#8a8886', width: 1 }),
        function(ov, close) {
            var rows = parseInt(ov.querySelector('#lne-trows').value)||3;
            var cols = parseInt(ov.querySelector('#lne-tcols').value)||3;
            var hdr = ov.querySelector('#lne-thdr').checked;
            var zebra = ov.querySelector('#lne-tzebra').checked;
            var wid = ov.querySelector('#lne-twid').value;
            var hdLbl = self._('tableHeader','Header');
            var html = '<div class="table-responsive"><table style="width:' + wid + ';">';
            if (hdr) {
                html += '<thead><tr>';
                for (var c=0;c<cols;c++) html += '<th>' + hdLbl + ' ' + (c+1) + '</th>';
                html += '</tr></thead>';
            }
            html += '<tbody>';
            for (var row=0;row<rows;row++) {
                html += '<tr>';
                for (var c=0;c<cols;c++) html += '<td>&nbsp;</td>';
                html += '</tr>';
            }
            html += '</tbody></table></div><p><br></p>';
            var holder = document.createElement('div'); holder.innerHTML = html;
            var so = self._readTableStyleUI(ov); so.zebra = zebra; so.header = hdr;
            LocalNotesEditor._styleTable(holder.querySelector('table'), so);
            html = holder.innerHTML;
            self._insertHTML(html);
            self._initContextToolbars();
            close();
        });
        this._wireTableStyleUI(r.ov);
    }

    // ── Color modal ──────────────────────────────────────────────────────

    _modalColor(cmd, btn) {
        var self = this;
        var colors = ['#000000','#434343','#666666','#999999','#b7b7b7','#cccccc','#d9d9d9','#ffffff',
            '#ff0000','#ff4500','#ff9900','#ffff00','#00ff00','#00ffff','#2ac660','#0000ff',
            '#9900ff','#ff00ff','#e74c3c','#e67e22','#f1c40f','#2ecc71','#1abc9c','#1fb04a',
            '#9b59b6','#34495e','#aefc6e','#28a745','#007bff','#dc3545','#ffc107','#17a2b8',
            '#ffffff00'];
        var swatches = colors.map(function(c) {
            return c === '#ffffff00'
                ? '<button class="lne-sw lne-sw-none" data-c="none" title="Remove color"><i class="bi bi-x-lg"></i></button>'
                : '<button class="lne-sw" data-c="' + c + '" style="background:' + c + '" title="' + c + '"></button>';
        }).join('');
        var title = cmd === 'foreColor' ? this._('textColor','Text color') : this._('highlightColor','Highlight color');
        var icon  = cmd === 'foreColor' ? 'bi bi-fonts' : 'bi bi-highlighter';
        var r = this._modal(title, icon,
            '<div class="lne-swgrid">' + swatches + '</div>' +
            '<div class="lne-row" style="margin-top:10px;align-items:center;gap:8px;">' +
            '<label style="font-size:12px;color:var(--text-secondary);">' + this._('customColor','Custom:') + '</label>' +
            '<input type="color" id="lne-cpick" value="' + (cmd==='foreColor'?this._foreColor:this._hiliteColor) + '" style="width:36px;height:30px;padding:2px;border:1px solid var(--border-color);border-radius:4px;background:transparent;cursor:pointer;">' +
            '<button class="lne-mbtn lne-mbtn-pri" id="lne-capply" style="padding:5px 12px;font-size:13px;">' + this._('apply','Apply') + '</button>' +
            '</div>', function() {});
        // Hide default OK
        r.ov.querySelector('.lne-mok').style.display = 'none';
        var apply = function(color) {
            self._restoreRange(); self._saveSnap();
            if (color === 'none') { document.execCommand(cmd, false, cmd==='foreColor'?'inherit':'rgba(0,0,0,0)'); }
            else { document.execCommand(cmd, false, color); if (cmd==='foreColor') self._foreColor=color; else self._hiliteColor=color; self._colorBars(); }
            r.close(); self._syncState();
        };
        r.ov.querySelectorAll('.lne-sw').forEach(function(sw) { sw.addEventListener('click', function() { apply(sw.dataset.c); }); });
        r.ov.querySelector('#lne-capply').addEventListener('click', function() { apply(r.ov.querySelector('#lne-cpick').value); });
    }

    // ── Emoji modal ──────────────────────────────────────────────────────

    _modalEmoji() {
        var self = this;
        var _ = this._.bind(this);
        var categories = {};
        categories[_('emojiCatSmileys','😀 Smileys')]    = ['😀','😃','😄','😁','😆','😅','🤣','😂','🙂','🙃','😉','😊','😇','🥰','😍','🤩','😘','😗','😚','😙','😋','😛','😜','🤪','😝','🤑','🤗','🤐','🤨','😐','😑','😶','😏','😒','🙄','😬','🤥','😌','😔','😪','🤤','😴','😷','🤒','🤕','🤢','🤮','🤧','🥵','🥶','🥴','😵','🤯','🤠','🥳','😎','🤓','🧐','😕','😟','🙁','☹️','😮','😯','😲','😳','🥺','😦','😧','😨','😰','😥','😢','😭','😱','😖','😣','😞','😓','😩','😫','🥱','😤','😡','😠','🤬','😈','👿','💀','☠️','💩','🤡','👹','👺','👻','👽','👾','🤖'];
        categories[_('emojiCatGestures','👍 Gestures')]  = ['👍','👎','👊','✊','🤛','🤜','🤞','✌️','🤘','👌','🤏','👈','👉','👆','👇','☝️','👋','🤚','🖐️','✋','🖖','👏','🙌','🤲','🙏','✍️','💪','🦾','🦶','👂','🦻','👃','🦷','🦴','👀','👁️','👅','👄','💋','👶','👦','👧','👨','👩','🧓','👴','👵'];
        categories[_('emojiCatHearts','❤️ Hearts')]      = ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','💕','💞','💓','💗','💖','💘','💝','💟','☮️','✝️','☪️','🕉️','☸️','✡️','🔯','🕎','☯️','☦️','🛐','⛎'];
        categories[_('emojiCatCelebrate','🎉 Celebrate')]= ['🎉','🎊','🎈','🎁','🎀','🎗️','🎟️','🎫','🎖️','🏆','🥇','🥈','🥉','🎆','🎇','✨','🌟','⭐','🌠','🎑','🧨','🎃','🎄','🎋','🎍','🎎','🎏','🎐','🎠','🎡','🎢','🎪','🤹','🎭','🎨','🖼️','🎬','🎤','🎧','🎼','🎹','🥁','🎷','🎺','🎸','🎻'];
        categories[_('emojiCatNature','🌍 Nature')]      = ['🌍','🌎','🌏','<i class="bi bi-filetype-html"></i>','🌱','🌿','🍀','🌲','🌳','🌴','🌵','🌾','🌺','🌸','🌼','🌻','🌷','🌹','🥀','💐','🍁','🍂','🍃','☀️','🌤️','⛅','🌦️','🌧️','⛈️','🌩️','🌨️','❄️','☃️','⛄','🌬️','💨','🌊','🌀','🌈','🌂','☂️','🌡️','⛱️','⚡','🔥','💧','🌊','🦁','🐯','🐻','🐼','🐨','🐸','🐵','🙈','🙉','🙊','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🐛','🦋','🐌','🐞','🐜','🦟','🦗','🕷️','🦂','🐢','🐍','🦎','🦖','🦕','🐙','🦑','🦐','🦞','🦀','🐡','🐠','🐟','🐬','🐳','🐋','🦈','🐊','🐅','🐆','🦓','🦍','🦧','🐘','🦛','🦏','🐪','🐫','🦒','🦘','🐃','🐂','🐄','🐎','🐖','🐏','🐑','🦙','🐐','🦌','🐕','🐩','🦮','🐕‍🦺','🐈','🐈‍⬛','🐓','🦃','🦚','🦜','🦢','🦩','🕊️','🐇','🦝','🦨','🦡','🦦','🦥','🐁','🐀','🐿️','🦔'];
        categories[_('emojiCatFood','🍕 Food')]          = ['🍕','🍔','🍟','🌭','🍿','🧂','🥓','🥚','🍳','🧇','🥞','🧈','🍞','🥐','🥨','🥯','🧀','🥗','🥘','🍲','🍛','🍜','🍝','🍠','🥟','🍱','🍤','🍙','🍚','🍘','🍥','🥮','🍢','🧁','🍰','🎂','🍮','🍭','🍬','🍫','🍩','🍪','🌰','🥜','🍯','🍼','🥛','☕','🍵','🧃','🥤','🧋','🍶','🍺','🍻','🥂','🍷','🥃','🍸','🍹','🧉','🍾','🧊','🥄','🍴','🍽️','🥢','🧆','🥙','🧇','🥗','🥫'];
        categories[_('emojiCatSymbols','⚡ Symbols')]    = ['⚡','🔥','💧','⭐','🌟','✨','💥','❄️','🌈','☀️','🌙','⚙️','🔑','🗝️','<i class="bi bi-file-earmark-lock"></i>','🔓','💡','🔔','🔕','🎵','🎶','🎼','📌','📍','✅','❌','❓','❗','💯','🔴','🟠','🟡','🟢','🔵','🟣','⚫','⚪','🟤','🔶','🔷','🔸','🔹','🔺','🔻','💠','🔘','🔲','🔳','▪️','▫️','◾','◽','◼️','◻️','⬛','⬜','🔈','🔉','🔊','📢','📣','🔇','🔔','🔕','📳','📴','📵','📶','📳','🚫','⛔','📛','🔞','🔃','🔄','🔙','🔚','🔛','🔜','🔝','🛐','⚛️','🉑','☑️','✔️','✖️','🔱','📛','🔰','♻️','✅','🈴','🈺','🈷️','✴️','🆚','💟','🆘','❎','🆔','🆕','🆙','🆒','🆓','🆖','🅰️','🅱️','🆎','🆑','🅾️','🆗','🅿️','🆙','🆒'];
        var tabs = '', panels = '';
        var catKeys = Object.keys(categories);
        catKeys.forEach(function(cat, idx) {
            var id = 'cat' + idx;
            tabs += '<button class="lne-etab' + (idx===0?' lne-etab-a':'') + '" data-ep="' + id + '">' + cat + '</button>';
            panels += '<div class="lne-epanel' + (idx===0?'':' lne-ehide') + '" id="lne-ep-' + id + '">' +
                categories[cat].map(function(em) { return '<button class="lne-em" data-em="' + em + '">' + em + '</button>'; }).join('') + '</div>';
        });
        var r = this._modal(this._('emoji','Emoji'), 'bi bi-emoji-smile',
            '<div class="lne-etabs">' + tabs + '</div>' +
            '<div class="lne-epanels">' + panels + '</div>', function() {}, true);
        r.ov.querySelector('.lne-mok').style.display = 'none';
        r.ov.querySelectorAll('.lne-em').forEach(function(btn) {
            btn.addEventListener('click', function() {
                self._saveSnap(); self._restoreRange();
                document.execCommand('insertHTML', false, btn.dataset.em);
                r.close();
            });
        });
        r.ov.querySelectorAll('.lne-etab').forEach(function(tab) {
            tab.addEventListener('click', function() {
                r.ov.querySelectorAll('.lne-etab').forEach(function(t) { t.classList.remove('lne-etab-a'); });
                r.ov.querySelectorAll('.lne-epanel').forEach(function(p) { p.classList.add('lne-ehide'); });
                tab.classList.add('lne-etab-a');
                r.ov.querySelector('#lne-ep-' + tab.dataset.ep).classList.remove('lne-ehide');
            });
        });
    }

    // ── Special chars ────────────────────────────────────────────────────

    _modalSpecialChars() {
        var self = this;
        var chars = ['©','®','™','€','£','¥','¢','₽','₴','§','¶','†','‡','•','…','‰','′','″','‴',
            '←','→','↑','↓','↔','↕','⇒','⇔','⟹','⟺','∞','≈','≠','≤','≥','±','×','÷','√','∑',
            'π','Ω','μ','α','β','γ','δ','ε','ζ','θ','λ','σ','φ','ψ','ω',
            'À','Á','Â','Ã','Ä','Å','Æ','Ç','È','É','Ê','Ë','Ì','Í','Î','Ï','Ð','Ñ',
            '½','¼','¾','⅓','⅔','⅛','⅜','⅝','⅞',
            '★','☆','♥','♦','♣','♠','♪','♫','☑','☒','✓','✗','✘','⌘','⌥','⌃','⇧'];
        var grid = chars.map(function(c) {
            return '<button class="lne-sc" title="' + c + '">' + c + '</button>';
        }).join('');
        var r = this._modal(this._('specialChars','Special Characters'), 'bi bi-alphabet',
            '<div class="lne-scgrid">' + grid + '</div>', function() {}, true);
        r.ov.querySelector('.lne-mok').style.display = 'none';
        r.ov.querySelectorAll('.lne-sc').forEach(function(btn) {
            btn.addEventListener('click', function() {
                self._saveSnap(); self._restoreRange();
                document.execCommand('insertHTML', false, btn.textContent);
                r.close();
            });
        });
    }

    // ── Keyboard shortcuts reference ────────────────────────────────────
    // Reads title + data-shortcut straight off the live toolbar buttons
    // (the same attributes the custom tooltip reads — see _initTooltips)
    // rather than keeping a second hand-written copy of the shortcut list,
    // so this panel can't quietly drift out of sync with the tooltips.

    _shortcutRow(cmd) {
        var btn = this.toolbar ? this.toolbar.querySelector('[data-cmd="' + cmd + '"][data-shortcut]') : null;
        if (!btn) return '';
        // _initTooltips() moves the label from `title` into data-lne-tip
        // (and drops `title` entirely) as soon as the toolbar builds, so by
        // the time this modal can be opened, title is already gone — read
        // the same attribute the custom tooltip reads instead, and fall
        // back to title for safety in case tooltip init hasn't run yet.
        var label = btn.getAttribute('data-lne-tip') || btn.getAttribute('title') || '';
        var iconEl = btn.querySelector('i');
        var icon = iconEl ? iconEl.className : 'bi bi-dot';
        return this._shortcutRowRaw(icon, label, btn.getAttribute('data-shortcut'));
    }

    _shortcutRowRaw(icon, label, shortcut) {
        var keys = String(shortcut).split('+').map(function(k) {
            return '<kbd class="lne-kbd">' + k + '</kbd>';
        }).join('<span class="lne-kbd-plus">+</span>');
        return '<div class="lne-shortcut-row"><i class="' + icon + '"></i>' +
            '<span class="lne-shortcut-label">' + label + '</span>' +
            '<span class="lne-shortcut-keys">' + keys + '</span></div>';
    }

    _modalShortcuts() {
        var _ = this._.bind(this);
        var group = function(title, rowsHtml) {
            if (!rowsHtml.replace(/\s/g,'')) return '';
            return '<div class="lne-shortcut-group"><h4>' + title + '</h4>' + rowsHtml + '</div>';
        };
        var editing = this._shortcutRow('undo') + this._shortcutRow('redo') + this._shortcutRow('findReplace');
        var formatting = this._shortcutRow('bold') + this._shortcutRow('italic') + this._shortcutRow('underline') +
            this._shortcutRow('indent') + this._shortcutRow('outdent');
        var inserting = this._shortcutRow('insertLink') + this._shortcutRow('insertWikiLink') +
            this._shortcutRowRaw('bi bi-lightning-charge', _('slashMenuTitle','Quick Insert'), '/') +
            this._shortcutRowRaw('bi bi-fonts', _('nonbreakingSpace','Non-breaking space'), 'Ctrl+Shift+Space');
        var viewing = this._shortcutRow('focusMode') + this._shortcutRow('fullscreen') +
            this._shortcutRow('showBlocks') + this._shortcutRow('viewSource') + this._shortcutRow('shortcutsHelp');
        var body =
            group(_('shortcutsGroupEditing','Editing'), editing) +
            group(_('shortcutsGroupFormatting','Formatting'), formatting) +
            group(_('shortcutsGroupInsert','Insert'), inserting) +
            group(_('shortcutsGroupView','View'), viewing);
        var r = this._modal(_('shortcutsHelp','Keyboard shortcuts'), 'bi bi-keyboard',
            '<div class="lne-shortcuts-list">' + body + '</div>', function() {}, true);
        r.ov.querySelector('.lne-mok').style.display = 'none';
    }

    // ── Word count modal ─────────────────────────────────────────────────

    _modalWordCount() {
        var text  = this.ed.innerText || '';
        var html  = this.ed.innerHTML || '';
        var words = text.trim() ? text.trim().split(/\s+/).length : 0;
        var chars = text.length;
        var noSp  = text.replace(/\s/g,'').length;
        var lines = text.split('\n').length;
        var imgs  = this.ed.querySelectorAll('img').length;
        var links = this.ed.querySelectorAll('a').length;
        var bytes = new Blob([html]).size;
        this._modal(this._('wordCount','Statistics'), 'bi bi-bar-chart-line',
            '<table class="lne-stat-table">' +
            '<tr><td>' + this._('words','Words') + '</td><td><strong>' + words + '</strong></td></tr>' +
            '<tr><td>' + this._('characters','Characters') + '</td><td><strong>' + chars + '</strong></td></tr>' +
            '<tr><td>' + this._('charsNoSpaces','Characters (no spaces)') + '</td><td><strong>' + noSp + '</strong></td></tr>' +
            '<tr><td>' + this._('lines','Lines') + '</td><td><strong>' + lines + '</strong></td></tr>' +
            '<tr><td>' + this._('images','Images') + '</td><td><strong>' + imgs + '</strong></td></tr>' +
            '<tr><td>' + this._('links','Links') + '</td><td><strong>' + links + '</strong></td></tr>' +
            '<tr><td>HTML size</td><td><strong>' + (bytes > 1024 ? Math.round(bytes/1024) + ' KB' : bytes + ' B') + '</strong></td></tr>' +
            '</table>', function(ov, close) { close(); });
    }

    // ── Make checklists interactive after setContent ──────────────────

    _initChecklists() {
        var self = this;

        // Wire new-style .cl-item
        this.ed.querySelectorAll('.cl-item').forEach(function(item) {
            if (item.dataset.clBound) return;
            item.dataset.clBound = '1';

            var cb   = item.querySelector('.cl-cb');
            var inp  = item.querySelector('.cl-text');
            var optBtn = item.querySelector('.cl-opts-btn');

            if (!cb) return;

            // Restore color accent
            if (item.dataset.clColor) item.style.setProperty('--cl-accent', item.dataset.clColor);

            // Restore input value from attribute (after setContent)
            if (inp && inp.tagName === 'INPUT') {
                var savedVal = inp.getAttribute('value');
                if (savedVal !== null) inp.value = savedVal;
            }

            // Add opts button if missing (e.g. saved without it)
            if (!optBtn) {
                optBtn = document.createElement('button');
                optBtn.type = 'button';
                optBtn.className = 'cl-opts-btn';
                optBtn.title = 'Customize';
                optBtn.innerHTML = '<i class="bi bi-three-dots"></i>';
                item.appendChild(optBtn);
            }

            // Restore checked state
            if (cb.getAttribute('data-checked') === 'true') {
                cb.checked = true;
                cb.setAttribute('checked', '');
                if (inp) inp.classList.add('cl-done');
                item.classList.add('cl-item-done');
            } else if (cb.getAttribute('data-checked') === 'false') {
                cb.checked = false;
                cb.removeAttribute('checked');
                if (inp) inp.classList.remove('cl-done');
                item.classList.remove('cl-item-done');
            }

            var toggleCheck = function() {
                cb.setAttribute('data-checked', cb.checked ? 'true' : 'false');
                if (cb.checked) cb.setAttribute('checked', '');
                else cb.removeAttribute('checked');
                if (inp) inp.classList.toggle('cl-done', cb.checked);
                item.classList.toggle('cl-item-done', cb.checked);
            };
            cb.addEventListener('change', toggleCheck);
            cb.addEventListener('touchend', function() { cb.checked = !cb.checked; toggleCheck(); }, { passive: true });

            if (inp && inp.tagName === 'INPUT') {
                // Same reasoning as _makeChecklistItem: keep the HTML attribute
                // in sync without re-triggering a full editor-wide snapshot on
                // every keystroke, and never while an IME composition is active.
                inp.addEventListener('input', function() { inp.setAttribute('value', inp.value); });
                inp.addEventListener('blur',  function() { inp.setAttribute('value', inp.value); });
                inp.addEventListener('keydown', function(e) {
                    // Ignore the Enter/Backspace a mobile IME sends to confirm a
                    // composition candidate — see _onKey for the full explanation.
                    if (e.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter') {
                        e.preventDefault();
                        var newItem = self._makeChecklistItem('');
                        item.parentNode.insertBefore(newItem, item.nextSibling);
                        var newInp = newItem.querySelector('.cl-text');
                        if (newInp) newInp.focus();
                        self._saveSnap();
                    }
                    if (e.key === 'Backspace' && inp.value === '') {
                        e.preventDefault();
                        var prev = item.previousSibling;
                        item.remove();
                        if (prev) {
                            var prevInp = prev.querySelector && prev.querySelector('.cl-text');
                            if (prevInp) { prevInp.focus(); prevInp.setSelectionRange(prevInp.value.length, prevInp.value.length); }
                        } else {
                            self.ed.focus();
                        }
                        self._saveSnap();
                    }
                });
            }

            optBtn.addEventListener('mousedown', function(e) {
                e.preventDefault(); e.stopPropagation();
                self._showChecklistOpts(item, optBtn);
            });
            optBtn.addEventListener('touchend', function(e) {
                e.preventDefault(); e.stopPropagation();
                self._showChecklistOpts(item, optBtn);
            }, { passive: false });
        });

        // Legacy: migrate old .checklist-item-wrapper to new .cl-item
        this.ed.querySelectorAll('.checklist-item-wrapper').forEach(function(wrapper) {
            var cb   = wrapper.querySelector('.checklist-checkbox-ios');
            var span = wrapper.querySelector('.checklist-text-content');
            if (!cb) return;
            var newItem = self._makeChecklistItem(
                span ? (span.textContent || span.innerText || '') : '',
                { checked: cb.getAttribute('data-checked') === 'true' }
            );
            wrapper.parentNode.replaceChild(newItem, wrapper);
        });
    }

    // ── Restore code block copy buttons ──────────────────────────────

    _initCodeBlocks() {
        var self = this;
        if (window.lnNormalizeCode) window.lnNormalizeCode(this.ed);
        this.ed.querySelectorAll('pre, .lne-code').forEach(function(pre) {
            if (pre.closest('.lne-code-wrapper')) return;
            var wrapper = self._makeCodeWrapper('');
            var newPre = wrapper.querySelector('pre');
            // Move original pre content into the wrapper's pre
            newPre.innerHTML = pre.innerHTML;
            newPre.contentEditable = 'true';
            newPre.className = pre.className || 'lne-code';
            pre.parentNode.replaceChild(wrapper, pre);
        });
        // Wrappers restored from a snapshot (Undo / Redo) are plain DOM again:
        // their Copy button lost its click handler and the code island may have
        // lost its editable state. Swap in a live button and re-enable editing.
        this.ed.querySelectorAll('.lne-code-wrapper').forEach(function(cw) {
            var btn = cw.querySelector('.lne-copy-btn');
            if (btn && !btn._lneCopyBound) {
                var fresh = self._makeCodeWrapper('').querySelector('.lne-copy-btn');
                btn.parentNode.replaceChild(fresh, btn);
            }
            var codeEl = cw.querySelector('pre code');
            if (codeEl && codeEl.getAttribute('contenteditable') !== 'true') codeEl.contentEditable = 'true';
        });
    }

    // ── Context toolbars for images, tables, videos ───────────────────

    _initContextToolbars() {
        var self = this;

        // Состояние — на экземпляре, чтобы все вызовы _initContextToolbars
        // работали с одним и тем же hoverTimer/activeBar
        if (!this._ctxHoverTimer) this._ctxHoverTimer = null;
        if (!this._ctxActiveBar)  this._ctxActiveBar  = null;

        var removeCtx = function() {
            clearTimeout(self._ctxHoverTimer);
            if (self._ctxActiveBar && self._ctxActiveBar.parentNode)
                self._ctxActiveBar.parentNode.removeChild(self._ctxActiveBar);
            self._ctxActiveBar = null;
        };
        // Сохраняем removeCtx на экземпляре для вызова извне
        this._removeCtx = removeCtx;

        // Close bar when clicking outside — attach once per editor instance
        // NOTE: не вешаем на touchend — это ломает таблицы (тулбар открывается с задержкой)
        if (!this._ctxDocListener) {
            this._ctxDocListener = true; // просто маркер что уже инициализировано
        }

        var isTouchDevice = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

        var bindHoverCtx = function(el, showFn) {
            // Снимаем старый флаг — перепривязываем при каждом _initAll
            // но используем _lneHandler чтобы не дублировать
            if (el._lneCtxBound) return;
            el._lneCtxBound = true;

            if (!isTouchDevice) {
                el.addEventListener('mouseenter', function() {
                    clearTimeout(self._ctxHoverTimer);
                    self._ctxHoverTimer = setTimeout(function() {
                        removeCtx();
                        self._ctxActiveBar = showFn(el);
                        if (self._ctxActiveBar) {
                            self._ctxActiveBar.addEventListener('mouseenter', function() {
                                clearTimeout(self._ctxHoverTimer);
                            });
                            self._ctxActiveBar.addEventListener('mouseleave', function() {
                                self._ctxHoverTimer = setTimeout(removeCtx, 350);
                            });
                        }
                    }, 180);
                });
                el.addEventListener('mouseleave', function() {
                    self._ctxHoverTimer = setTimeout(removeCtx, 350);
                });
            }

            // Click / tap
            el.addEventListener('click', function(e) {
                e.stopPropagation();
                clearTimeout(self._ctxHoverTimer);
                if (self._ctxActiveBar && self._ctxActiveBar._forEl === el) { removeCtx(); return; }
                removeCtx();
                self._ctxActiveBar = showFn(el);
                if (self._ctxActiveBar) {
                    self._ctxActiveBar._forEl = el;
                    if (!isTouchDevice) {
                        self._ctxActiveBar.addEventListener('mouseenter', function() { clearTimeout(self._ctxHoverTimer); });
                        self._ctxActiveBar.addEventListener('mouseleave', function() { self._ctxHoverTimer = setTimeout(removeCtx, 350); });
                    }
                }
            });

            // Тач: ловим touchend на элементе (img, video-wrapper, code-wrapper и т.д.)
            if (isTouchDevice) {
                el.addEventListener('touchend', function(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    clearTimeout(self._ctxHoverTimer);
                    if (self._ctxActiveBar && self._ctxActiveBar._forEl === el) { removeCtx(); return; }
                    removeCtx();
                    self._ctxActiveBar = showFn(el);
                    if (self._ctxActiveBar) self._ctxActiveBar._forEl = el;
                }, { passive: false });
            }
        };

        // LINK
        this.ed.querySelectorAll('a[href]').forEach(function(anchor) {
            if (anchor._lneCtxBound) return;
            anchor._lneCtxBound = true;

            var handleLinkActivate = function(e) {
                // Only activate context toolbar on click, don't follow the link
                e.preventDefault();
                e.stopPropagation();
                clearTimeout(self._ctxHoverTimer);
                if (self._ctxActiveBar && self._ctxActiveBar._forEl === anchor) {
                    removeCtx();
                    return;
                }
                removeCtx();
                self._ctxActiveBar = self._showLinkCtx(anchor);
                if (self._ctxActiveBar) {
                    self._ctxActiveBar._forEl = anchor;
                    if (!isTouchDevice) {
                        self._ctxActiveBar.addEventListener('mouseenter', function() { clearTimeout(self._ctxHoverTimer); });
                        self._ctxActiveBar.addEventListener('mouseleave', function() { self._ctxHoverTimer = setTimeout(removeCtx, 350); });
                    }
                }
            };

            anchor.addEventListener('click', handleLinkActivate);

            if (isTouchDevice) {
                anchor.addEventListener('touchend', function(e) {
                    e.preventDefault();
                    e.stopPropagation();
                    clearTimeout(self._ctxHoverTimer);
                    if (self._ctxActiveBar && self._ctxActiveBar._forEl === anchor) { removeCtx(); return; }
                    removeCtx();
                    self._ctxActiveBar = self._showLinkCtx(anchor);
                    if (self._ctxActiveBar) self._ctxActiveBar._forEl = anchor;
                }, { passive: false });
            }

            if (!isTouchDevice) {
                anchor.addEventListener('mouseenter', function() {
                    clearTimeout(self._ctxHoverTimer);
                    self._ctxHoverTimer = setTimeout(function() {
                        removeCtx();
                        self._ctxActiveBar = self._showLinkCtx(anchor);
                        if (self._ctxActiveBar) {
                            self._ctxActiveBar._forEl = anchor;
                            self._ctxActiveBar.addEventListener('mouseenter', function() { clearTimeout(self._ctxHoverTimer); });
                            self._ctxActiveBar.addEventListener('mouseleave', function() { self._ctxHoverTimer = setTimeout(removeCtx, 350); });
                        }
                    }, 180);
                });
                anchor.addEventListener('mouseleave', function() {
                    self._ctxHoverTimer = setTimeout(removeCtx, 350);
                });
            }
        });

        // IMAGE
        this.ed.querySelectorAll('img').forEach(function(img) {
            bindHoverCtx(img, function(el) { return self._showImageCtx(el); });
        });

        // TABLE — показываем тулбар только по клику на ячейку, не по hover
        this.ed.querySelectorAll('table').forEach(function(table) {
            if (table._lneCtxBound) return;
            table._lneCtxBound = true;

            var handleTableActivate = function(e) {
                var cell = e.target.closest('td, th');
                if (!cell) return;
                e.stopPropagation();
                clearTimeout(self._ctxHoverTimer);
                if (self._ctxActiveBar && self._ctxActiveBar._forEl === cell) {
                    removeCtx();
                    return;
                }
                removeCtx();
                self._ctxActiveBar = self._showTableCtx(table, cell);
                if (self._ctxActiveBar) {
                    self._ctxActiveBar._forEl = cell;
                    if (!isTouchDevice) {
                        self._ctxActiveBar.addEventListener('mouseenter', function() { clearTimeout(self._ctxHoverTimer); });
                        self._ctxActiveBar.addEventListener('mouseleave', function() { self._ctxHoverTimer = setTimeout(removeCtx, 350); });
                    }
                }
            };

            table.addEventListener('click', handleTableActivate);
        });

        // VIDEO
        this.ed.querySelectorAll('.lne-video-wrapper, .video-embed-wrapper').forEach(function(vw) {
            // ── Touch overlay: remove all duplicates first ──
            var isTouchOnly = isTouchDevice && !window.matchMedia('(pointer: fine)').matches;
            vw.querySelectorAll('.lne-video-touch-overlay').forEach(function(ov) {
                ov.parentNode.removeChild(ov);
            });
            vw._lneTouchOverlay = null;

            if (isTouchOnly) {
                var iframe = vw.querySelector('iframe');
                if (iframe) {
                    var overlay = document.createElement('div');
                    overlay.className = 'lne-video-touch-overlay';
                    overlay.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;z-index:3;cursor:pointer;';
                    if (getComputedStyle(vw).position === 'static') vw.style.position = 'relative';
                    vw.appendChild(overlay);
                    vw._lneTouchOverlay = overlay;

                    overlay.addEventListener('touchend', function(e) {
                        e.preventDefault();
                        e.stopPropagation();
                        clearTimeout(self._ctxHoverTimer);
                        if (self._ctxActiveBar && self._ctxActiveBar._forEl === vw) {
                            removeCtx();
                            return;
                        }
                        removeCtx();
                        self._ctxActiveBar = self._showVideoCtx(vw);
                        if (self._ctxActiveBar) self._ctxActiveBar._forEl = vw;
                    }, { passive: false });
                }
            }
            bindHoverCtx(vw, function(el) { return self._showVideoCtx(el); });
        });

        // CODE BLOCK
        this.ed.querySelectorAll('.lne-code-wrapper').forEach(function(cw) {
            bindHoverCtx(cw, function(el) { return self._showCodeCtx(el); });
        });

        // Click outside → remove (вешаем один раз на экземпляр)
        if (!this._ctxDocClickBound) {
            this._ctxDocClickBound = true;
            // Bubble фаза — stopPropagation из обработчиков элементов работает
            document.addEventListener('click', function(e) {
                if (self._ctxActiveBar && !self._ctxActiveBar.contains(e.target)) {
                    clearTimeout(self._ctxHoverTimer);
                    if (self._removeCtx) self._removeCtx();
                }
            }, false);
        }
    }

    _ctxBar(items) {
        var bar = document.createElement('div');
        bar.className = 'lne-ctx-toolbar-float';
        items.filter(Boolean).forEach(function(item) {
            var btn = document.createElement('button');
            btn.className = 'lne-ctx-btn';
            btn.innerHTML = '<i class="' + item.icon + '"></i>';
            btn.title = item.label;
            var handler = function(e) { e.preventDefault(); e.stopPropagation(); item.action(); };
            btn.addEventListener('mousedown', handler);
            // Touch devices: use touchend so buttons respond to taps
            btn.addEventListener('touchend', function(e) {
                e.preventDefault();
                e.stopPropagation();
                item.action();
            }, { passive: false });
            bar.appendChild(btn);
        });
        return bar;
    }

    _positionCtx(bar, el) {
        bar.style.visibility = 'hidden';
        bar.style.width = 'fit-content';
        document.body.appendChild(bar);
        var rect = el.getBoundingClientRect();
        var isMobile = window.innerWidth <= 768;

        if (isMobile) {
            bar.style.position = 'fixed';
            bar.style.zIndex = '99999';
            var bh = bar.offsetHeight || 44;
            var top = rect.top - bh - 6;
            if (top < 4) top = rect.bottom + 6;
            if (top + bh > window.innerHeight) top = Math.max(4, window.innerHeight - bh - 4);
            bar.style.top = top + 'px';
            var bw = bar.offsetWidth || 80;
            var left = rect.left;
            if (left + bw > window.innerWidth) left = window.innerWidth - bw - 8;
            if (left < 4) left = 4;
            bar.style.left = left + 'px';
        } else {
            var scrollY = window.scrollY || document.documentElement.scrollTop;
            var scrollX = window.scrollX || document.documentElement.scrollLeft;
            bar.style.position = 'absolute';
            var bh = bar.offsetHeight || 0;
            var bw = bar.offsetWidth || 0;
            bar.style.top  = (rect.top + scrollY - bh - 6) + 'px';
            bar.style.left = (rect.left + scrollX) + 'px';
            if (rect.left + bw > window.innerWidth) bar.style.left = (window.innerWidth - bw - 8 + scrollX) + 'px';
            if (rect.top - bh < 0) bar.style.top = (rect.bottom + scrollY + 6) + 'px';
        }
        bar.style.visibility = '';
    }

    _showImageCtx(img) {
        var self = this;
        var isDrawing = img.classList.contains('lne-drawing');
        var bar = this._ctxBar([
            {
                icon: 'bi bi-arrows-fullscreen', label: this._('viewerOpen','View full size'),
                action: function() {
                    if (self._removeCtx) self._removeCtx();
                    if (typeof window.openImageViewer !== 'function') return;
                    // Page through every image of the note being edited
                    var list = [].slice.call(self.ed.querySelectorAll('img')).filter(function(im) { return im.getAttribute('src'); });
                    var at = list.indexOf(img); if (at < 0) { list.push(img); at = list.length - 1; }
                    window.openImageViewer(list.map(function(im) {
                        return { src: im.currentSrc || im.src, alt: im.getAttribute('alt') || '', drawing: im.classList.contains('lne-drawing') };
                    }), at);
                }
            },
            isDrawing ? {
                icon: 'bi bi-brush', label: this._('drawEditTitle','Edit drawing'),
                action: function() { if (self._removeCtx) self._removeCtx(); self._modalDrawing(img); }
            } : null,
            {
                icon: 'bi bi-pencil', label: this._('editImage','Edit image'),
                action: function() { if (self._removeCtx) self._removeCtx(); self._modalImageEdit(img); }
            },
            {
                icon: 'bi bi-text-left', label: this._('alignLeft','Align left'),
                action: function() { self._saveSnap(); img.style.cssText = 'max-width:100%;height:auto;float:left;margin:4px 14px 8px 0;display:block;border-radius:' + (img.style.borderRadius||'4px'); }
            },
            {
                icon: 'bi bi-text-center', label: this._('alignCenter','Center'),
                action: function() { self._saveSnap(); img.style.cssText = 'max-width:100%;height:auto;display:block;margin:10px auto;border-radius:' + (img.style.borderRadius||'4px'); }
            },
            {
                icon: 'bi bi-text-right', label: this._('alignRight','Align right'),
                action: function() { self._saveSnap(); img.style.cssText = 'max-width:100%;height:auto;float:right;margin:4px 0 8px 14px;display:block;border-radius:' + (img.style.borderRadius||'4px'); }
            },
            {
                icon: 'bi bi-image', label: this._('replaceImage','Replace'),
                action: function() { self._showImageCtxReplace(img); }
            },
            {
                icon: 'bi bi-trash', label: this._('delete','Delete'),
                action: function() { self._saveSnap(); img.remove(); self._syncState(); }
            }
        ]);
        this._positionCtx(bar, img);
        return bar;
    }

    _modalImageEdit(img) {
        var self = this;
        // Read current values from the element
        var cs = window.getComputedStyle(img);
        var curW = img.style.maxWidth || img.getAttribute('width') || '100%';
        var curBR = img.style.borderRadius || '4px';
        var curAlt = img.getAttribute('alt') || '';
        var curAlign = img.style.float === 'left' ? 'left'
                     : img.style.float === 'right' ? 'right'
                     : (img.style.margin || '').includes('auto') ? 'center' : '';

        this._modal(this._('editImage','Edit Image'), 'bi bi-image',
            '<div class="lne-fg"><label>' + this._('imageWidth','Width') + '</label>' +
            '<input type="text" id="lne-ei-w" class="lne-inp" value="' + curW + '" placeholder="100%, 400px, auto"></div>' +
            '<div class="lne-fg"><label>' + this._('imageBorderRadius','Border radius') + '</label>' +
            '<input type="text" id="lne-ei-br" class="lne-inp" value="' + curBR + '" placeholder="4px, 50%"></div>' +
            '<div class="lne-fg"><label>' + this._('altText','Alt text') + '</label>' +
            '<input type="text" id="lne-ei-alt" class="lne-inp" value="' + curAlt.replace(/"/g,'&quot;') + '"></div>' +
            '<div class="lne-fg"><label>' + this._('alignment','Alignment') + '</label>' +
            '<select id="lne-ei-align" class="lne-inp">' +
            '<option value=""' + (!curAlign?' selected':'') + '>None</option>' +
            '<option value="left"' + (curAlign==='left'?' selected':'') + '>' + this._('alignLeft','Left') + '</option>' +
            '<option value="center"' + (curAlign==='center'?' selected':'') + '>' + this._('alignCenter','Center') + '</option>' +
            '<option value="right"' + (curAlign==='right'?' selected':'') + '>' + this._('alignRight','Right') + '</option>' +
            '</select></div>',
        function(ov, close) {
            var w     = ov.querySelector('#lne-ei-w').value.trim() || '100%';
            var br    = ov.querySelector('#lne-ei-br').value.trim() || '4px';
            var alt   = ov.querySelector('#lne-ei-alt').value.trim();
            var align = ov.querySelector('#lne-ei-align').value;
            self._saveSnap();
            img.setAttribute('alt', alt);
            img.style.maxWidth = w;
            img.style.borderRadius = br;
            img.style.height = 'auto';
            if (align === 'left')   { img.style.float = 'left'; img.style.margin = '4px 14px 8px 0'; img.style.display = 'block'; }
            else if (align === 'right') { img.style.float = 'right'; img.style.margin = '4px 0 8px 14px'; img.style.display = 'block'; }
            else if (align === 'center') { img.style.float = ''; img.style.margin = '10px auto'; img.style.display = 'block'; }
            else { img.style.float = ''; img.style.margin = '10px 0'; img.style.display = 'block'; }
            close();
        });
    }

    _showImageCtxReplace(img) {
        var self = this;
        var input = document.createElement('input');
        input.type = 'file'; input.accept = 'image/*';
        input.onchange = function(e) {
            var file = e.target.files[0];
            if (!file) return;
            var reader = new FileReader();
            reader.onload = function(ev) { self._saveSnap(); img.src = ev.target.result; };
            reader.readAsDataURL(file);
        };
        input.click();
    }

    _showTableCtx(table, cell) {
        var self = this;
        var bar = this._ctxBar([
            {
                icon: 'bi bi-check2-square', label: this._('insertCheckbox','Insert checkbox'),
                action: function() {
                    self._saveSnap();
                    // If cell already has a checkbox — toggle its checked state
                    var existing = cell.querySelector('.tbl-cb');
                    if (existing) {
                        existing.checked = !existing.checked;
                        existing.setAttribute('data-checked', existing.checked ? '1' : '0');
                        self._saveSnap();
                        return;
                    }
                    // Build checkbox element — contenteditable=false so it acts as atomic widget
                    var cb = document.createElement('input');
                    cb.type = 'checkbox';
                    cb.className = 'tbl-cb';
                    cb.contentEditable = 'false';
                    cb.setAttribute('data-checked', '0');
                    // Persist checked state on change
                    cb.addEventListener('change', function() {
                        cb.setAttribute('data-checked', cb.checked ? '1' : '0');
                        self._saveSnap();
                    });
                    // Prepend checkbox before existing cell text
                    if (cell.firstChild) {
                        cell.insertBefore(cb, cell.firstChild);
                        // Add a thin space after checkbox if there's text
                        var hasText = cell.textContent.replace(/\u00A0/g,'').trim().length > 0;
                        if (hasText) cell.insertBefore(document.createTextNode('\u00A0'), cb.nextSibling);
                    } else {
                        cell.appendChild(cb);
                    }
                    self._saveSnap();
                }
            },
            {
                icon: 'bi bi-table', label: this._('tableHeader','Header row toggle'),
                action: function() {
                    self._saveSnap();
                    var thead = table.querySelector('thead');
                    if (thead) { thead.remove(); }
                    else {
                        var firstRow = table.querySelector('tr');
                        if (!firstRow) return;
                        var newThead = document.createElement('thead');
                        var newTr = document.createElement('tr');
                        firstRow.querySelectorAll('td').forEach(function(td) {
                            var th = document.createElement('th');
                            th.style.cssText = 'border:1px solid var(--border-color,#272727);padding:8px 12px;background:var(--th-bg,var(--primary-color,#28a745));color:var(--th-color,#fff);font-weight:600;';
                            th.innerHTML = td.innerHTML;
                            newTr.appendChild(th);
                        });
                        newThead.appendChild(newTr);
                        firstRow.remove();
                        table.insertBefore(newThead, table.firstChild);
                    }
                }
            },
            {
                icon: 'bi bi-plus-square', label: this._('addRowBelow','Add row below'),
                action: function() {
                    self._saveSnap();
                    var row = cell.closest('tr');
                    var cols = table.querySelectorAll('tr')[0].children.length;
                    var newRow = document.createElement('tr');
                    for (var i = 0; i < cols; i++) {
                        var td = document.createElement('td');
                        td.style.cssText = 'border:1px solid var(--border-color,#272727);padding:8px 12px;';
                        td.innerHTML = '&nbsp;';
                        newRow.appendChild(td);
                    }
                    row.parentNode.insertBefore(newRow, row.nextSibling);
                }
            },
            {
                icon: 'bi bi-arrow-bar-up', label: this._('insertRowAbove','Insert row above'),
                action: function() {
                    self._saveSnap();
                    var row = cell.closest('tr');
                    var cols = row.children.length;
                    var newRow = document.createElement('tr');
                    for (var i = 0; i < cols; i++) {
                        var td = document.createElement('td');
                        td.style.cssText = 'border:1px solid var(--border-color,#272727);padding:8px 12px;';
                        td.innerHTML = '&nbsp;';
                        newRow.appendChild(td);
                    }
                    row.parentNode.insertBefore(newRow, row);
                }
            },
            {
                icon: 'bi bi-eraser', label: this._('clearCell','Clear cell'),
                action: function() {
                    self._saveSnap();
                    cell.innerHTML = '&nbsp;';
                }
            },
            {
                icon: 'bi bi-arrows-fullscreen', label: this._('mergeCellsBelow','Merge with cell below'),
                action: function() {
                    self._saveSnap();
                    var row = cell.closest('tr');
                    var colIdx = Array.from(row.children).indexOf(cell);
                    var nextRow = row.nextElementSibling;
                    if (!nextRow) return;
                    var targetCell = nextRow.children[colIdx];
                    if (!targetCell) return;
                    var curSpan = parseInt(cell.getAttribute('rowspan') || '1', 10);
                    cell.setAttribute('rowspan', curSpan + 1);
                    targetCell.remove();
                    if (!nextRow.children.length) nextRow.remove();
                }
            },
            {
                icon: 'bi bi-markdown', label: this._('copyAsMarkdown','Copy as Markdown'),
                action: function() {
                    var rows = Array.from(table.querySelectorAll('tr'));
                    if (!rows.length) return;
                    var md = rows.map(function(row, ri) {
                        var cells = Array.from(row.querySelectorAll('th, td'));
                        var line = '| ' + cells.map(function(c) {
                            return c.innerText.replace(/\n/g,' ').replace(/\|/g,'\\|').trim();
                        }).join(' | ') + ' |';
                        if (ri === 0) {
                            var sep = '| ' + cells.map(function() { return '---'; }).join(' | ') + ' |';
                            return line + '\n' + sep;
                        }
                        return line;
                    }).join('\n');
                    if (navigator.clipboard) {
                        navigator.clipboard.writeText(md).then(function() {
                            if (typeof window.showCustomAlert === 'function') {
                                window.showCustomAlert(
                                    self._('success', 'Success'), 
                                    self._('tableCopiedAsMarkdown', 'Table copied as Markdown to clipboard'), 
                                    'success'
                                );
                            }
                        }).catch(function() {
                            _fallbackCopy(md);
                            if (typeof window.showCustomAlert === 'function') {
                                window.showCustomAlert(
                                    self._('success', 'Success'), 
                                    self._('tableCopiedAsMarkdown', 'Table copied as Markdown to clipboard'), 
                                    'success'
                                );
                            }
                        });
                    } else {
                        _fallbackCopy(md);
                        if (typeof window.showCustomAlert === 'function') {
                            window.showCustomAlert(
                                self._('success', 'Success'), 
                                self._('tableCopiedAsMarkdown', 'Table copied as Markdown to clipboard'), 
                                'success'
                            );
                        }
                    }
                }
            },
            {
                icon: 'bi bi-arrow-bar-left', label: this._('addColumnLeft','Add column left'),
                action: function() {
                    self._saveSnap();
                    var colIdx = Array.from(cell.closest('tr').children).indexOf(cell);
                    table.querySelectorAll('tr').forEach(function(row) {
                        var refCell = row.children[colIdx];
                        var newCell = document.createElement(refCell && refCell.tagName === 'TH' ? 'th' : 'td');
                        newCell.style.cssText = refCell ? refCell.style.cssText : 'border:1px solid var(--border-color,#272727);padding:8px 12px;';
                        newCell.innerHTML = refCell && refCell.tagName === 'TH' ? 'Header' : '&nbsp;';
                        if (refCell) refCell.parentNode.insertBefore(newCell, refCell);
                        else row.appendChild(newCell);
                    });
                }
            },
            {
                icon: 'bi bi-plus-lg', label: this._('addColumnRight','Add column right'),
                action: function() {
                    self._saveSnap();
                    var colIdx = Array.from(cell.closest('tr').children).indexOf(cell);
                    table.querySelectorAll('tr').forEach(function(row) {
                        var refCell = row.children[colIdx];
                        var newCell = document.createElement(refCell && refCell.tagName === 'TH' ? 'th' : 'td');
                        newCell.style.cssText = refCell ? refCell.style.cssText : 'border:1px solid var(--border-color,#272727);padding:8px 12px;';
                        newCell.innerHTML = refCell && refCell.tagName === 'TH' ? 'Header' : '&nbsp;';
                        if (refCell) refCell.parentNode.insertBefore(newCell, refCell.nextSibling);
                        else row.appendChild(newCell);
                    });
                }
            },
            {
                icon: 'bi bi-dash-square', label: this._('deleteRow','Delete row'),
                action: function() {
                    self._saveSnap();
                    var row = cell.closest('tr');
                    if (table.querySelectorAll('tr').length > 1) row.remove();
                    else table.remove();
                }
            },
            {
                icon: 'bi bi-dash-lg', label: this._('deleteColumn','Delete column'),
                action: function() {
                    self._saveSnap();
                    var colIdx = Array.from(cell.closest('tr').children).indexOf(cell);
                    var cols = table.querySelectorAll('tr')[0].children.length;
                    if (cols <= 1) { table.remove(); return; }
                    table.querySelectorAll('tr').forEach(function(row) {
                        if (row.children[colIdx]) row.children[colIdx].remove();
                    });
                }
            },
            {
                icon: 'bi bi-gear', label: this._('tableProperties','Table properties'),
                action: function() { if (self._removeCtx) self._removeCtx(); self._modalTableEdit(table); }
            },
            {
                icon: 'bi bi-trash', label: this._('delete','Delete table'),
                action: function() {
                    self._saveSnap();
                    var wrap = table.closest('.table-responsive');
                    if (wrap) wrap.remove(); else table.remove();
                    self._syncState();
                }
            }
        ]);
        this._positionCtx(bar, cell);
        return bar;
    }

    _modalTableEdit(table) {
        var self = this;
        var curW = table.style.width || '100%';
        var hasZebra = !!table.querySelector('tbody tr:nth-child(even) td[style*="background"]');
        var firstCell = table.querySelector('th, td');
        var bcol = '#8a8886', bw = 1;
        if (firstCell) {
            var m = (firstCell.style.border || firstCell.style.borderBottom || '').match(/(\d+)px\s+solid\s+(#[0-9a-f]{3,8}|rgba?\([^)]*\))/i);
            if (m) { bw = parseInt(m[1]) || 1; if (m[2].charAt(0) === '#' && (m[2].length === 7)) bcol = m[2]; }
        }
        var curStyle = table.getAttribute('data-lne-tstyle') || 'grid';
        var r = this._modal(this._('tableProps','Table Properties'), 'bi bi-table',
            '<div class="lne-fg"><label>' + this._('tableWidth','Width') + '</label>' +
            '<select id="lne-mt-w" class="lne-inp">' +
            '<option value="100%"' + (curW==='100%'?' selected':'') + '>Full (100%)</option>' +
            '<option value="75%"' + (curW==='75%'?' selected':'') + '>75%</option>' +
            '<option value="50%"' + (curW==='50%'?' selected':'') + '>50%</option>' +
            '<option value="auto"' + (curW==='auto'?' selected':'') + '>Auto</option>' +
            '</select></div>' +
            '<div class="lne-checks">' +
            '<label class="lne-chk"><input type="checkbox" id="lne-mt-zebra"' + (hasZebra?' checked':'') + '>' +
            '<span>' + this._('tableZebra','Zebra striping') + '</span></label>' +
            '</div>' + this._tableStyleUI({ style: curStyle, color: bcol, width: bw }),
        function(ov, close) {
            self._saveSnap();
            table.style.width = ov.querySelector('#lne-mt-w').value;
            var so = self._readTableStyleUI(ov);
            so.zebra = ov.querySelector('#lne-mt-zebra').checked;
            LocalNotesEditor._styleTable(table, so);
            self._notifyChange();
            close();
        });
        this._wireTableStyleUI(r.ov);
    }

    _showVideoCtx(vw) {
        var self = this;
        var bar = this._ctxBar([
            {
                icon: 'bi bi-pencil', label: this._('videoInsert','Edit video'),
                action: function() { if (self._removeCtx) self._removeCtx(); self._modalVideoEdit(vw); }
            },
            {
                icon: 'bi bi-trash', label: this._('delete','Delete'),
                action: function() { self._saveSnap(); vw.remove(); self._syncState(); }
            }
        ]);
        this._positionCtx(bar, vw);
        return bar;
    }

    _showCodeCtx(cw) {
        var self = this;
        var bar = this._ctxBar([
            {
                icon: 'bi bi-clipboard', label: this._('copy','Copy code'),
                action: function() {
                    var codeEl = cw.querySelector('code');
                    var text = codeEl ? (codeEl.innerText || codeEl.textContent) : (cw.innerText || '');
                    navigator.clipboard.writeText(text).then(function() {}).catch(function() {
                        var ta = document.createElement('textarea'); ta.value = text; ta.style.cssText='position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
                    });
                }
            },
            {
                icon: 'bi bi-trash', label: this._('delete','Delete'),
                action: function() { self._saveSnap(); cw.remove(); self._syncState(); }
            }
        ]);
        this._positionCtx(bar, cw);
        return bar;
    }

    _modalVideoEdit(vw) {
        var self = this;
        var el = vw.querySelector('iframe, video');
        var curSrc = '';
        if (el) {
            curSrc = el.src || (el.tagName === 'VIDEO' && el.querySelector('source') ? el.querySelector('source').src : '') || '';
        }
        var curW = el ? (el.getAttribute('width') || el.style.width || '560') : '560';
        var curH = el ? (el.getAttribute('height') || el.style.height || '315') : '315';
        // Strip px
        curW = curW.replace('px','');
        curH = curH.replace('px','');

        this._modal(this._('videoInsert','Edit Video'), 'bi bi-play-circle',
            '<div class="lne-fg"><label>' + this._('videoUrl','URL / Embed src') + '</label>' +
            '<input type="url" id="lne-ve-url" class="lne-inp" value="' + curSrc.replace(/"/g,'&quot;') + '" placeholder="https://..."></div>' +
            '<div class="lne-row">' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('videoWidth','Width (px)') + '</label>' +
            '<input type="number" id="lne-ve-w" class="lne-inp" value="' + curW + '"></div>' +
            '<div class="lne-fg" style="flex:1"><label>' + this._('videoHeight','Height (px)') + '</label>' +
            '<input type="number" id="lne-ve-h" class="lne-inp" value="' + curH + '"></div>' +
            '</div>' +
            '<div class="lne-fg"><label>' + this._('videoIframeCode','Or paste full iframe/embed code') + '</label>' +
            '<textarea id="lne-ve-code" class="lne-inp" rows="3" style="font-family:monospace;font-size:12px;resize:vertical;" placeholder="<iframe ...></iframe>"></textarea></div>',
        function(ov, close) {
            var code = ov.querySelector('#lne-ve-code').value.trim();
            var w = ov.querySelector('#lne-ve-w').value;
            var h = ov.querySelector('#lne-ve-h').value;
            self._saveSnap();
            if (code) {
                // Replace entire wrapper content and recalculate wrapper style
                vw.innerHTML = code;
                var newEl = vw.querySelector('iframe, video');
                var nw = newEl && (newEl.getAttribute('width') || newEl.width);
                var nh = newEl && (newEl.getAttribute('height') || newEl.height);
                if (nw && nh && parseInt(nw) && parseInt(nh)) {
                    vw.style.aspectRatio = nw + '/' + nh;
                    vw.style.maxWidth = nw + 'px';
                } else {
                    vw.style.aspectRatio = '16/9';
                    vw.style.maxWidth = '';
                }
            } else {
                var url = ov.querySelector('#lne-ve-url').value.trim();
                if (url && el) {
                    if (el.tagName === 'IFRAME') { el.src = url; }
                    else if (el.tagName === 'VIDEO') {
                        var src = el.querySelector('source');
                        if (src) src.src = url; else el.src = url;
                    }
                }
                if (el && w) { el.setAttribute('width', w); el.style.width = w + 'px'; }
                if (el && h) { el.setAttribute('height', h); el.style.height = h + 'px'; }
                // Обновить aspect-ratio и max-width враппера
                if (w && h && parseInt(w) && parseInt(h)) {
                    vw.style.aspectRatio = w + '/' + h;
                    vw.style.maxWidth = w + 'px';
                }
            }
            self._syncState();
            // Перепривязать тулбар к враперу (на случай если vw.innerHTML был заменён)
            vw._lneCtxBound = false;
            self._initContextToolbars();
            close();
        });
    }

    // ── Public API ───────────────────────────────────────────────────────

    getContent() {
        this._snapEncode(true);
        return this._cleanForSave(this.ed.innerHTML);
    }
    getText()     { return this.ed.innerText; }

    setContent(html) {
        // A new note is being loaded (or the editor was closed): an unfinished
        // sketch belongs to the previous note, so don't carry it over.
        this._drawDraft = null;
        this.ed.innerHTML = html || '';
        this._snapDecode();
        this._cleanZeroWidthSpans(this.ed);
        this._initAll();
        // Reset history — loading new content is not undoable
        this.undoStack = []; this.redoStack = []; this.lastSnap = null;
        this._saveSnap(); this._updateStatusbar();
        if (this.toolbar) this._syncState();
        // Remove inline styles hljs may have added to code blocks
        if (typeof fixCodeBlockStyles === 'function') fixCodeBlockStyles(this.ed);
    }

    /** Remove leftover zero-width-space spans inserted by old _applySize collapsed logic */
    _cleanZeroWidthSpans(root) {
        root.querySelectorAll('span[style]').forEach(function(sp) {
            if (sp.textContent === '\u200B' || sp.innerHTML === '\u200B') {
                sp.parentNode && sp.parentNode.removeChild(sp);
            }
        });
    }

    _initAll() {
        var self = this;
        // Ensure video wrappers are non-editable atoms so the cursor can't enter them
        this.ed.querySelectorAll('.lne-video-wrapper, .video-embed-wrapper').forEach(function(vw) {
            vw.setAttribute('contenteditable', 'false');
        });
        // Restore target="_blank" — browsers may strip it from contenteditable
        this.ed.querySelectorAll('a[href]').forEach(function(a) {
            if (!a.getAttribute('target')) a.setAttribute('target', '_blank');
            if (!a.getAttribute('rel')) a.setAttribute('rel', 'noopener');
        });
        // Wire table checkboxes — re-attach change listener after innerHTML replace
        this.ed.querySelectorAll('input.tbl-cb').forEach(function(cb) {
            if (cb._lneCbBound) return;
            cb._lneCbBound = true;
            cb.contentEditable = 'false';
            cb.addEventListener('change', function() {
                cb.setAttribute('data-checked', cb.checked ? '1' : '0');
                self._saveSnap();
            });
        });
        this._initWikiLinks();
        this._initChecklists();
        this._initCodeBlocks();
        this._ensureBlockSpacing();
        this._initContextToolbars();
    }

    // Places the caret at a well-defined boundary — the very start of the
    // editor's own content — instead of leaving it to whatever the browser
    // decides on focus(). A raw ed.focus() lets the browser pick where the
    // caret lands, and for a note that opens with a formula chip first,
    // that can dive into its MathML the same way a stray click can (see
    // the mousedown/click and Arrow key handling above). setStart(this.ed,
    // 0) is a boundary of the editor *container* itself, not of any one
    // child, so there's no "first selectable position inside the content"
    // for the browser to resolve into the formula's interior.
    _placeSafeCaret() {
        if (!this.ed.firstChild) return;
        var r = document.createRange();
        r.setStart(this.ed, 0);
        r.collapse(true);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
        this._escapeFormulaCaret('before');
    }

    focus()  { this.ed.focus(); this._placeSafeCaret(); }

    clear()  {
        this.ed.innerHTML = ''; this.undoStack = []; this.redoStack = [];
        this._saveSnap(); this._updateStatusbar();
    }

    destroy() { this.isDestroyed = true; this.container.innerHTML = ''; }

    // ── Inline Find Bar (Ctrl+F) ──────────────────────────────────────────────

    _toggleFindBar() {
        if (this._findBar && this._findBar.parentNode) {
            this._closeFindBar();
        } else {
            this._openFindBar();
        }
    }

    _openFindBar() {
        if (this._findBar) { this._findBar.remove(); }

        var self = this;
        var bar = document.createElement('div');
        bar.className = 'lne-find-bar';
        bar.innerHTML =
            // Row 1 — search
            '<div class="lne-find-bar-row">' +
              '<i class="bi bi-search lne-find-bar-icon"></i>' +
              '<input class="lne-find-bar-inp" type="text" placeholder="' + this._('findText', 'Find') + '…">' +
              '<span class="lne-find-bar-count"></span>' +
              '<button class="lne-find-bar-btn" data-dir="-1" title="' + this._('findPrev', 'Previous') + ' (Shift+Enter)"><i class="bi bi-arrow-up"></i></button>' +
              '<button class="lne-find-bar-btn" data-dir="1"  title="' + this._('findNext', 'Next') + ' (Enter)"><i class="bi bi-arrow-down"></i></button>' +
              '<button class="lne-find-bar-chk lne-find-bar-case" title="' + this._('caseSensitive', 'Case sensitive') + '">Aa</button>' +
              '<button class="lne-find-bar-chk lne-find-bar-word" title="' + this._('wholeWord', 'Whole word') + '">W</button>' +
              '<button class="lne-find-bar-close" title="' + this._('close', 'Close') + ' (Esc)"><i class="bi bi-x-lg"></i></button>' +
            '</div>' +
            // Row 2 — replace
            '<div class="lne-find-bar-row lne-find-bar-row2">' +
              '<i class="bi bi-arrow-left-right lne-find-bar-icon"></i>' +
              '<input class="lne-find-bar-repl" type="text" placeholder="' + this._('replaceWith', 'Replace with') + '…">' +
              '<button class="lne-find-bar-replone" title="' + this._('replace', 'Replace') + ' (Tab)">' + this._('replace', 'Replace') + '</button>' +
              '<button class="lne-find-bar-replall" title="' + this._('replaceAll', 'Replace all') + '">' + this._('replaceAll', 'All') + '</button>' +
            '</div>';

        // Insert at top of editor body, adjust editor padding
        this.body.style.position = 'relative';
        this.body.insertBefore(bar, this.body.firstChild);
        this.wrapper.classList.add('lne-find-open');
        this._findBar = bar;

        var inp     = bar.querySelector('.lne-find-bar-inp');
        var replInp = bar.querySelector('.lne-find-bar-repl');
        var count   = bar.querySelector('.lne-find-bar-count');
        var caseBtn = bar.querySelector('.lne-find-bar-case');
        var wordBtn = bar.querySelector('.lne-find-bar-word');
        var _idx    = [0];

        var buildRe = function() {
            var q = inp.value;
            if (!q) return null;
            var pat = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            if (wordBtn.classList.contains('active')) pat = '\\b' + pat + '\\b';
            var flags = caseBtn.classList.contains('active') ? 'g' : 'gi';
            try { return new RegExp(pat, flags); } catch(e) { return null; }
        };

        var clearMarks = function() {
            self.ed.querySelectorAll('.lne-find-mark').forEach(function(el) {
                var p = el.parentNode;
                while (el.firstChild) p.insertBefore(el.firstChild, el);
                p.removeChild(el); p.normalize();
            });
        };

        var highlight = function() {
            clearMarks();
            _idx[0] = 0;
            var re = buildRe();
            if (!re) { count.textContent = ''; return; }
            var total = 0;
            var walk = function(node) {
                if (node.nodeType === 3) {
                    if (!node.textContent.match(re)) return;
                    var frag = document.createDocumentFragment();
                    var text = node.textContent, last = 0, match;
                    re.lastIndex = 0;
                    while ((match = re.exec(text)) !== null) {
                        if (match.index > last) frag.appendChild(document.createTextNode(text.slice(last, match.index)));
                        var mark = document.createElement('mark');
                        mark.className = 'lne-find-mark';
                        mark.textContent = match[0];
                        frag.appendChild(mark);
                        last = match.index + match[0].length;
                        total++;
                    }
                    if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
                    node.parentNode.replaceChild(frag, node);
                } else if (node.nodeType === 1 && node.tagName !== 'SCRIPT' && node.tagName !== 'STYLE') {
                    Array.from(node.childNodes).forEach(walk);
                }
            };
            walk(self.ed);
            var all = self.ed.querySelectorAll('.lne-find-mark');
            count.textContent = total ? '1/' + total : (inp.value ? '0/0' : '');
            count.style.color = (total === 0 && inp.value) ? '#e74c3c' : '';
            if (all.length) { all[0].classList.add('lne-find-cur'); all[0].scrollIntoView({ block: 'center', behavior: 'smooth' }); }
        };

        var navigate = function(dir) {
            var all = Array.from(self.ed.querySelectorAll('.lne-find-mark'));
            if (!all.length) return;
            all.forEach(function(m) { m.classList.remove('lne-find-cur'); });
            _idx[0] = ((_idx[0] + dir) + all.length) % all.length;
            all[_idx[0]].classList.add('lne-find-cur');
            all[_idx[0]].scrollIntoView({ block: 'center', behavior: 'smooth' });
            count.textContent = (_idx[0] + 1) + '/' + all.length;
        };

        var replaceCurrent = function() {
            var cur = self.ed.querySelector('.lne-find-mark.lne-find-cur');
            if (!cur) { navigate(1); return; }
            var repl = replInp.value;
            self._saveSnap();
            cur.outerHTML = repl;
            highlight();
        };

        var replaceAll = function() {
            var re = buildRe();
            if (!re) return;
            clearMarks();
            self._saveSnap();
            var repl = replInp.value;
            var walk = function(node) {
                if (node.nodeType === 3) {
                    if (!node.textContent.match(re)) return;
                    re.lastIndex = 0;
                    var newText = node.textContent.replace(re, repl);
                    node.nodeValue = newText;
                } else if (node.nodeType === 1 && node.tagName !== 'SCRIPT' && node.tagName !== 'STYLE') {
                    Array.from(node.childNodes).forEach(walk);
                }
            };
            walk(self.ed);
            count.textContent = '0/0';
            self._saveSnap();
        };

        inp.addEventListener('input', highlight);
        [caseBtn, wordBtn].forEach(function(btn) {
            btn.addEventListener('click', function() { btn.classList.toggle('active'); highlight(); });
        });
        inp.addEventListener('keydown', function(e) {
            if (e.key === 'Enter')  { e.preventDefault(); navigate(e.shiftKey ? -1 : 1); }
            if (e.key === 'Escape') { e.preventDefault(); self._closeFindBar(); }
            if (e.key === 'Tab')    { e.preventDefault(); replaceCurrent(); }
        });
        replInp.addEventListener('keydown', function(e) {
            if (e.key === 'Escape') { e.preventDefault(); self._closeFindBar(); }
            if (e.key === 'Enter')  { e.preventDefault(); replaceCurrent(); }
        });
        bar.querySelectorAll('.lne-find-bar-btn').forEach(function(btn) {
            btn.addEventListener('click', function() { navigate(parseInt(btn.dataset.dir)); });
        });
        bar.querySelector('.lne-find-bar-replone').addEventListener('click', replaceCurrent);
        bar.querySelector('.lne-find-bar-replall').addEventListener('click', replaceAll);
        bar.querySelector('.lne-find-bar-close').addEventListener('click', function() { self._closeFindBar(); });

        setTimeout(function() { inp.focus(); }, 50);
    }

    _closeFindBar() {
        if (this._findBar) {
            // Clear highlights
            this.ed.querySelectorAll('.lne-find-mark').forEach(function(el) {
                var p = el.parentNode;
                while (el.firstChild) p.insertBefore(el.firstChild, el);
                p.removeChild(el); p.normalize();
            });
            this._findBar.remove();
            this._findBar = null;
            this.wrapper.classList.remove('lne-find-open');
        }
    }

    // ── Slash Menu ────────────────────────────────────────────────────────────

    _triggerSlashMenu(caretRect) {
        this._saveRange();
        var sel = window.getSelection();
        if (!sel.rangeCount) return;
        var range = sel.getRangeAt(0);
        this._slashTriggerPos = { node: range.startContainer, offset: range.startOffset };
        this._slashMenuOpen = true;
        this._showSlashMenu(caretRect);
    }

    _showSlashMenu(caretRect) {
        if (this._slashMenu) this._slashMenu.remove();

        var commands = [
            { icon: 'bi-type-h1',       label: this._('slashHeading1', 'Heading 1'),           cmd: 'h1' },
            { icon: 'bi-type-h2',       label: this._('slashHeading2', 'Heading 2'),           cmd: 'h2' },
            { icon: 'bi-type-h3',       label: this._('slashHeading3', 'Heading 3'),           cmd: 'h3' },
            { icon: 'bi-list-ul',       label: this._('slashBulletList', 'Bullet List'),       cmd: 'ul' },
            { icon: 'bi-list-ol',       label: this._('slashNumberedList', 'Numbered List'),   cmd: 'ol' },
            { icon: 'bi-check2-square', label: this._('slashCheckbox', 'Checkbox'),            cmd: 'checklist' },
            { icon: 'bi-table',         label: this._('slashTable', 'Table'),                 cmd: 'table' },
            { icon: 'bi-code-slash',    label: this._('slashCodeBlock', 'Code Block'),         cmd: 'code' },
            { icon: 'bi-chat-quote',    label: this._('slashQuote', 'Quote'),                 cmd: 'quote' },
            { icon: 'bi-dash-lg',       label: this._('slashHorizontalRule', 'Horizontal Rule'), cmd: 'hr' },
            { icon: 'bi-image',         label: this._('slashImage', 'Image'),                 cmd: 'image' },
            { icon: 'bi-play-circle',   label: this._('slashVideo', 'Video'),                 cmd: 'video' },
            { icon: 'bi-brush',         label: this._('slashDrawing', 'Drawing'),             cmd: 'drawing' }
        ];

        var self = this;
        this._slashMenu = document.createElement('div');
        this._slashMenu.className = 'lne-slash-menu';
        
        // Add header with hotkey hint
        var headerHtml = '<div class="lne-slash-header">' + 
            this._('slashMenuTitle', 'Quick Insert') + 
            '<small>' + this._('slashMenuHotkeys', '/ or Ctrl+Space') + '</small></div>';
        
        this._slashMenu.innerHTML = headerHtml + commands.map(function(cmd, i) {
            return '<div class="lne-slash-item' + (i === 0 ? ' lne-slash-active' : '') +
                   '" data-cmd="' + cmd.cmd + '">' +
                   '<i class="bi ' + cmd.icon + '"></i><span>' + cmd.label + '</span></div>';
        }).join('');

        // ── Position: use pre-captured caret rect, fallback to editor top-left
        var rect = caretRect;
        if (!rect || (rect.left === 0 && rect.top === 0)) {
            var edRect = this.ed.getBoundingClientRect();
            rect = { top: edRect.top + 20, bottom: edRect.top + 36, left: edRect.left + 18 };
        }
        var menuW  = 260;
        var menuH  = Math.min(commands.length * 44 + 12, 320);
        var margin = 8;
        var top    = rect.bottom + 6;
        var left   = rect.left;
        if (top + menuH > window.innerHeight - margin) top = Math.max(margin, rect.top - menuH - 6);
        if (left + menuW > window.innerWidth  - margin) left = window.innerWidth - menuW - margin;
        if (left < margin) left = margin;

        this._slashMenu.style.cssText =
            'position:fixed;top:' + top + 'px;left:' + left + 'px;width:' + menuW + 'px;z-index:99999;';

        document.body.appendChild(this._slashMenu);
        this._slashMenuIndex = 0;

        // ── Interactions
        this._slashMenu.querySelectorAll('.lne-slash-item').forEach(function(item, idx) {
            item.addEventListener('mousedown', function(e) { e.preventDefault(); });
            item.addEventListener('mouseenter', function() {
                self._slashMenu.querySelectorAll('.lne-slash-item')
                    .forEach(function(i) { i.classList.remove('lne-slash-active'); });
                item.classList.add('lne-slash-active');
                self._slashMenuIndex = idx;
            });
            item.addEventListener('click', function() {
                var cmd = item.dataset.cmd;
                self._closeSlashMenu();
                self._executeSlashCommand(cmd);
            });
        });
    }

    _slashMenuMove(dir) {
        if (!this._slashMenu) return;
        var items = this._slashMenu.querySelectorAll('.lne-slash-item');
        if (!items.length) return;
        items[this._slashMenuIndex].classList.remove('lne-slash-active');
        this._slashMenuIndex = ((this._slashMenuIndex + dir) + items.length) % items.length;
        items[this._slashMenuIndex].classList.add('lne-slash-active');
        items[this._slashMenuIndex].scrollIntoView({ block: 'nearest' });
    }

    _slashMenuSelect() {
        var activeItem = this._slashMenu.querySelector('.lne-slash-active');
        if (activeItem) {
            var cmd = activeItem.dataset.cmd;
            this._closeSlashMenu();
            this._executeSlashCommand(cmd);
        }
    }

    _closeSlashMenu() {
        if (this._slashMenu) {
            this._slashMenu.remove();
            this._slashMenu = null;
        }
        this._slashMenuOpen = false;
        this._slashTriggerPos = null;
    }

    _executeSlashCommand(cmd) {
        this._restoreRange();
        this._saveSnap();
        
        switch(cmd) {
            case 'h1': case 'h2': case 'h3':
                document.execCommand('formatBlock', false, cmd);
                break;
            case 'ul':
                document.execCommand('insertUnorderedList');
                break;
            case 'ol':
                document.execCommand('insertOrderedList');
                break;
            case 'checklist':
                this._insertChecklist();
                break;
            case 'table':
                this._modalTable();
                break;
            case 'code':
                this._insertCodeBlock();
                break;
            case 'quote':
                this._insertBlockquote();
                break;
            case 'hr':
                document.execCommand('insertHorizontalRule');
                break;
            case 'image':
                this._modalImage();
                break;
            case 'video':
                this._modalVideo();
                break;
            case 'drawing':
                this._modalDrawing();
                break;
        }
    }

    // ── Focus Mode ────────────────────────────────────────────────────────────

    _toggleFocusMode() {
        this._focusMode = !this._focusMode;
        this.wrapper.classList.toggle('lne-focus-mode', this._focusMode);
        
        // Update button state
        var btn = this.toolbar.querySelector('[data-cmd="focusMode"]');
        if (btn) btn.classList.toggle('active', this._focusMode);
        
        if (this._focusMode) {
            // Scroll current paragraph into center
            this._scrollToCurrentParagraph();
        }
    }

    _scrollToCurrentParagraph() {
        var sel = window.getSelection();
        if (!sel.rangeCount) return;
        
        var node = sel.getRangeAt(0).commonAncestorContainer;
        if (node.nodeType === 3) node = node.parentNode;
        
        var para = node.closest('p, h1, h2, h3, h4, h5, h6, li, div');
        if (para && para.closest('.lne-editor')) {
            para.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    // ── Bubble Toolbar ────────────────────────────────────────────────────────

    _initBubbleToolbar() {
        var self = this;
        var _ = this._.bind(this);

        // Create bubble toolbar
        this._bubbleToolbar = document.createElement('div');
        this._bubbleToolbar.className = 'lne-bubble-toolbar';
        this._bubbleToolbar.innerHTML = `
            <button data-cmd="bold" title="${_('bold','Bold')}"><i class="bi bi-type-bold"></i></button>
            <button data-cmd="italic" title="${_('italic','Italic')}"><i class="bi bi-type-italic"></i></button>
            <button data-cmd="underline" title="${_('underline','Underline')}"><i class="bi bi-type-underline"></i></button>
            <div class="lne-bubble-sep"></div>
            <button data-cmd="insertLink" title="${_('insertLink','Insert link')}"><i class="bi bi-link-45deg"></i></button>
            <button data-cmd="hiliteColor" title="${_('highlightColor','Highlight')}"><i class="bi bi-highlighter"></i></button>
        `;
        
        // Wire buttons
        this._bubbleToolbar.querySelectorAll('button').forEach(btn => {
            btn.addEventListener('mousedown', e => { e.preventDefault(); self._saveRange(); });
            btn.addEventListener('click', e => {
                e.preventDefault();
                self._exec(btn.dataset.cmd, btn);
            });
        });
        
        document.body.appendChild(this._bubbleToolbar);
    }

    _showBubbleToolbar() {
        if (!this._bubbleToolbar) this._initBubbleToolbar();
        
        var sel = window.getSelection();
        if (!sel.rangeCount || sel.isCollapsed) {
            this._hideBubbleToolbar();
            return;
        }
        
        var rect = sel.getRangeAt(0).getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
            this._hideBubbleToolbar();
            return;
        }
        
        var toolbarRect = this._bubbleToolbar.getBoundingClientRect();
        var left = rect.left + (rect.width - toolbarRect.width) / 2;
        var top = rect.top - toolbarRect.height - 8;
        
        // Keep in viewport
        if (left < 8) left = 8;
        if (left + toolbarRect.width > window.innerWidth - 8) {
            left = window.innerWidth - toolbarRect.width - 8;
        }
        if (top < 8) top = rect.bottom + 8;
        
        this._bubbleToolbar.style.cssText = `
            position: fixed;
            top: ${top}px;
            left: ${left}px;
            z-index: 99998;
            opacity: 1;
            visibility: visible;
            transform: translateY(0);
        `;
        
        this._bubbleVisible = true;
    }

    _hideBubbleToolbar() {
        if (this._bubbleToolbar) {
            this._bubbleToolbar.style.cssText = `
                position: fixed;
                opacity: 0;
                visibility: hidden;
                transform: translateY(-8px);
                z-index: 99998;
            `;
        }
        this._bubbleVisible = false;
    }

    // ── Enhanced Status Bar ───────────────────────────────────────────────────

    _updateStatusbar() {
        if (!this.statusbar) return;
        var raw = this.ed.innerText || '';
        var text = raw.replace(/\u200B/g, '').trim();
        var words = text.length ? text.split(/\s+/).filter(w => w.length > 0).length : 0;
        var chars = text.length;
        var charsNoSpaces = text.replace(/\s/g, '').length;
        var paragraphs = this.ed.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li').length;
        var readingTime = Math.max(1, Math.ceil(words / 200)); // 200 WPM average
        
        var selInfo = '';
        var _sel = window.getSelection();
        if (_sel && _sel.rangeCount && !_sel.isCollapsed && this.ed.contains(_sel.anchorNode)) {
            var _st = _sel.toString().replace(/\u200B/g, '').trim();
            var _sw = _st ? _st.split(/\s+/).length : 0;
            if (_sw) selInfo = `<span class="lne-sb-sel">${this._('statusSelected','Selected')}: <b>${_sw}</b></span>`;
        }
        var _box = this.statusbar.querySelector('.lne-sb-stats') || this.statusbar;
        _box.innerHTML = `
            ${selInfo}
            <span>${this._('words','Words')}: <b>${words}</b></span>
            <span>${this._('characters','Characters')}: <b>${chars}</b></span>
            <span>${this._('charsNoSpaces','Chars (no spaces)')}: <b>${charsNoSpaces}</b></span>
            <span>${this._('statusParagraphs','Paragraphs')}: <b>${paragraphs}</b></span>
            <span>${this._('statusReadingTime','Reading time')}: <b>${readingTime} ${this._('statusMin','min')}</b></span>
        `;
    }

    // compat aliases (undo()/redo() live above — they must also run _snapDecode/_initAll)
    insertImage()       { this._modalImage(); }
    insertVideo()       { this._modalVideo(); }
    insertDrawing()     { this._modalDrawing(); }
    insertChecklistItem(){ this._insertChecklist(); }
    execCommand(cmd,ui,val){ this._saveSnap(); document.execCommand(cmd, ui!==undefined?ui:false, val||null); }
}

if (typeof module !== 'undefined' && module.exports) module.exports = LocalNotesEditor;