(function () {
    'use strict';

    // Load once, even if the script is printed twice (e.g. Elementor and admin hooks).
    if (window.wacdmgFieldAssistantLoaded) {
        return;
    }
    window.wacdmgFieldAssistantLoaded = true;

    var active = null;
    var targetCounter = 0;
    // Last Elementor panel control the user clicked or focused (the field AI writes to).
    var lastElementorControl = null;

    function cfg() {
        return window.wacdmgFieldAssistant || window.wacdmgAdmin || {};
    }

    function isAbortError(error) {
        return !!error && (error.name === 'AbortError' || error.code === 20);
    }

    // ---------------------------------------------------------------------
    // Translations (wp.i18n, loaded as a dependency; English if it is missing)
    // ---------------------------------------------------------------------

    var i18n = window.wp && window.wp.i18n;

    function __(text, domain) {
        return i18n && typeof i18n.__ === 'function' ? i18n.__(text, domain) : text;
    }

    function sprintf(format) {
        var args = Array.prototype.slice.call(arguments, 1);
        if (i18n && typeof i18n.sprintf === 'function') {
            return i18n.sprintf.apply(null, [format].concat(args));
        }
        var i = 0;
        return String(format).replace(/%(\d+\$)?s/g, function (m, pos) {
            return String(pos ? args[parseInt(pos, 10) - 1] : args[i++]);
        });
    }

    // ---------------------------------------------------------------------
    // Language and tone
    // ---------------------------------------------------------------------

    var LANGUAGE_STORAGE_KEY = 'wacdmgFieldLanguage';

    // [{ value, label }]: the value is the English name used in prompts, the label is translated.
    // Older localizations sent plain names; both are accepted.
    function languages() {
        var list = cfg().languages;
        var out = [];
        (Array.isArray(list) ? list : []).forEach(function (item) {
            if (item && typeof item === 'object' && item.value) {
                out.push({ value: String(item.value), label: String(item.label || item.value) });
            } else if (typeof item === 'string' && item) {
                out.push({ value: item, label: item });
            }
        });
        return out.length ? out : [{ value: 'English', label: 'English' }];
    }

    function hasLanguage(value) {
        return languages().some(function (l) { return l.value === value; });
    }

    function storedLanguage() {
        try {
            var value = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
            return value && hasLanguage(value) ? value : '';
        } catch (e) {
            return '';
        }
    }

    function rememberLanguage(value) {
        try {
            window.localStorage.setItem(LANGUAGE_STORAGE_KEY, value);
        } catch (e) {
            // Storage unavailable (private mode); the choice just isn't remembered.
        }
    }

    function initialLanguage() {
        return storedLanguage() || cfg().defaultLanguage || languages()[0].value;
    }

    function tones() {
        return [
            { value: 'persuasive', label: __('Persuasive', 'wacdmg-ai-content-assistant') },
            { value: 'professional', label: __('Professional', 'wacdmg-ai-content-assistant') },
            { value: 'friendly', label: __('Friendly', 'wacdmg-ai-content-assistant') },
            { value: 'luxury', label: __('Premium', 'wacdmg-ai-content-assistant') },
            { value: 'minimal', label: __('Minimal and direct', 'wacdmg-ai-content-assistant') },
            { value: 'informative', label: __('Informative', 'wacdmg-ai-content-assistant') },
            { value: 'humorous', label: __('Playful', 'wacdmg-ai-content-assistant') },
            { value: 'urgent', label: __('Action-oriented', 'wacdmg-ai-content-assistant') },
        ];
    }

    function defaultTone() {
        var t = cfg().defaultTone;
        return tones().some(function (o) { return o.value === t; }) ? t : 'informative';
    }

    function actionLabel(action) {
        if (action === 'improve') {
            return __('Improve', 'wacdmg-ai-content-assistant');
        }
        if (action === 'translate') {
            return __('Translate', 'wacdmg-ai-content-assistant');
        }
        return __('Write', 'wacdmg-ai-content-assistant');
    }

    // ---------------------------------------------------------------------
    // Compact controls: one "Write with AI" trigger per field. The action buttons printed by
    // PHP (or injected below) become the items of its menu; choosing one opens a compose box.
    // ---------------------------------------------------------------------

    var uid = 0;

    function el(tag, className, text) {
        var node = document.createElement(tag);
        if (className) {
            node.className = className;
        }
        if (text) {
            node.textContent = text;
        }
        return node;
    }

    function isElementorRow(row) {
        return !!(row && row.closest && row.closest('#wacdmg-elementor-ai'));
    }

    function enhanceRow(row) {
        if (!row || row.getAttribute('data-wacdmg-enhanced')) {
            return;
        }
        var items = Array.prototype.slice.call(row.querySelectorAll('.wacdmg-field-ai'));
        if (!items.length) {
            return;
        }
        row.setAttribute('data-wacdmg-enhanced', '1');
        row.classList.add('wacdmg-scope');
        uid += 1;
        var menuId = 'wacdmg-field-ai-menu-' + uid;

        var trigger = el('button', (isElementorRow(row) ? '' : 'button ') + 'wacdmg-field-ai-trigger');
        trigger.type = 'button';
        trigger.setAttribute('aria-expanded', 'false');
        var label = items[0].getAttribute('data-field-label') || '';
        var triggerLabel = __('Write with AI', 'wacdmg-ai-content-assistant');
        if (label) {
            /* translators: %s: field name. */
            triggerLabel = sprintf(__('Write with AI: %s', 'wacdmg-ai-content-assistant'), label);
        }
        trigger.setAttribute('aria-label', triggerLabel);
        var icon = el('span', 'wacdmg-field-ai-icon', '✦');
        icon.setAttribute('aria-hidden', 'true');
        trigger.appendChild(icon);
        trigger.appendChild(document.createTextNode(' ' + __('Write with AI', 'wacdmg-ai-content-assistant')));

        var menu = el('div', 'wacdmg-field-ai-menu');
        menu.id = menuId;
        menu.setAttribute('role', 'menu');
        menu.hidden = true;
        items.forEach(function (item) {
            item.className = 'wacdmg-field-ai';
            item.setAttribute('role', 'menuitem');
            item.setAttribute('tabindex', '-1');
            item.textContent = item.getAttribute('data-action') === 'generate'
                ? __('Write new text', 'wacdmg-ai-content-assistant')
                : actionLabel(item.getAttribute('data-action'));
            menu.appendChild(item);
        });

        if (items.length > 1) {
            trigger.setAttribute('aria-haspopup', 'menu');
            trigger.setAttribute('aria-controls', menuId);
        }

        var status = row.querySelector('.wacdmg-field-ai-status') || el('span', 'wacdmg-field-ai-status');
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        // Remove the old loose buttons/text from the row, then rebuild it.
        while (row.firstChild) {
            row.removeChild(row.firstChild);
        }
        var wrap = el('span', 'wacdmg-field-ai-menuwrap');
        wrap.appendChild(trigger);
        wrap.appendChild(menu);
        row.appendChild(wrap);
        row.appendChild(status);
    }

    function enhanceRows(root) {
        (root || document).querySelectorAll('.wacdmg-field-ai-row').forEach(enhanceRow);
    }

    function closeMenu(menu, focusTrigger) {
        if (!menu || menu.hidden) {
            return;
        }
        menu.hidden = true;
        var trigger = menu.parentNode.querySelector('.wacdmg-field-ai-trigger');
        if (trigger) {
            trigger.setAttribute('aria-expanded', 'false');
            if (focusTrigger) {
                trigger.focus();
            }
        }
    }

    function closeAllMenus(except) {
        document.querySelectorAll('.wacdmg-field-ai-menu').forEach(function (m) {
            if (m !== except) {
                closeMenu(m, false);
            }
        });
    }

    function openMenu(trigger) {
        var menu = trigger.parentNode.querySelector('.wacdmg-field-ai-menu');
        var items = menu ? menu.querySelectorAll('.wacdmg-field-ai') : [];
        if (items.length === 1) {
            // A single action needs no menu: go straight to the compose box.
            openCompose(items[0]);
            return;
        }
        closeAllMenus(menu);
        menu.hidden = false;
        trigger.setAttribute('aria-expanded', 'true');
        var first = menu.querySelector('.wacdmg-field-ai:not([disabled])');
        if (first) {
            first.focus();
        }
    }

    function menuKeydown(e) {
        var menu = e.target.closest('.wacdmg-field-ai-menu');
        if (!menu) {
            return;
        }
        var items = Array.prototype.slice.call(menu.querySelectorAll('.wacdmg-field-ai'));
        var i = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            var next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
            items[next].focus();
        } else if (e.key === 'Home' || e.key === 'End') {
            e.preventDefault();
            items[e.key === 'Home' ? 0 : items.length - 1].focus();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            closeMenu(menu, true);
        } else if (e.key === 'Tab') {
            closeMenu(menu, false);
        }
    }

    function rowOf(btn) {
        return btn.closest('.wacdmg-field-ai-row') || btn.parentNode;
    }

    // Panels (compose, review) are inserted right after the row they belong to.
    function closePanels(row) {
        var next = row && row.nextElementSibling;
        while (next && (next.classList.contains('wacdmg-field-ai-review') || next.classList.contains('wacdmg-field-ai-compose'))) {
            var gone = next;
            next = next.nextElementSibling;
            gone.parentNode.removeChild(gone);
        }
    }

    function focusTrigger(row) {
        var trigger = row && row.querySelector('.wacdmg-field-ai-trigger');
        if (trigger) {
            trigger.focus();
        }
    }

    function makeButton(container, label, primary, onClick, elementor) {
        var b = el('button', (elementor ? '' : 'button ') + (primary ? (elementor ? 'is-primary' : 'button-primary') : ''), label);
        b.type = 'button';
        b.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            onClick(b);
        });
        container.appendChild(b);
        return b;
    }

    function selectControl(labelText, options, value, id) {
        var wrap = el('span', 'wacdmg-field-ai-option');
        var label = el('label', '', labelText);
        label.htmlFor = id;
        var select = el('select');
        select.id = id;
        options.forEach(function (o) {
            var option = el('option', '', o.label);
            option.value = o.value;
            option.selected = o.value === value;
            select.appendChild(option);
        });
        wrap.appendChild(label);
        wrap.appendChild(select);
        return { wrap: wrap, select: select };
    }

    /**
     * Compose box: language, tone and optional instructions, then Generate.
     */
    function openCompose(btn) {
        var row = rowOf(btn);
        var action = btn.getAttribute('data-action') || 'generate';
        var adapter = btn.getAttribute('data-adapter') || 'textarea';
        var elementor = adapter === 'elementor';
        closeAllMenus(null);
        closePanels(row);
        setStatus(btn, '', false);

        var existing = readAdapter(btn);
        if (existing === null && elementor) {
            setStatus(btn, __('Click the Elementor text field you want to work on first.', 'wacdmg-ai-content-assistant'), true);
            return;
        }
        if ((action === 'improve' || action === 'translate')) {
            if (!String(existing == null ? '' : existing).trim()) {
                setStatus(btn, __('Add some text to this field first.', 'wacdmg-ai-content-assistant'), true);
                return;
            }
        }

        uid += 1;
        var box = el('div', 'wacdmg-scope wacdmg-review wacdmg-field-ai-compose' + (elementor ? ' wacdmg-elementor-review' : ''));
        box.setAttribute('role', 'group');
        var fieldLabel = btn.getAttribute('data-field-label') || '';
        var headingText = actionLabel(action);
        if (fieldLabel) {
            /* translators: 1: action such as Write or Improve, 2: field name. */
            headingText = sprintf(__('%1$s: %2$s', 'wacdmg-ai-content-assistant'), headingText, fieldLabel);
        }
        var heading = el('p', 'wacdmg-field-ai-compose-title', headingText);
        heading.id = 'wacdmg-field-ai-compose-' + uid;
        box.setAttribute('aria-labelledby', heading.id);
        box.appendChild(heading);

        var options = el('div', 'wacdmg-field-ai-options');
        var lang = selectControl(
            action === 'translate' ? __('Translate into', 'wacdmg-ai-content-assistant') : __('Language', 'wacdmg-ai-content-assistant'),
            languages(),
            initialLanguage(),
            'wacdmg-field-ai-lang-' + uid
        );
        lang.select.className = 'wacdmg-field-ai-lang';
        lang.select.addEventListener('change', function () {
            rememberLanguage(lang.select.value);
        });
        options.appendChild(lang.wrap);
        var tone = null;
        if (action !== 'translate') {
            tone = selectControl(__('Tone', 'wacdmg-ai-content-assistant'), tones(), defaultTone(), 'wacdmg-field-ai-tone-' + uid);
            tone.select.className = 'wacdmg-field-ai-tone';
            options.appendChild(tone.wrap);
        }
        box.appendChild(options);

        var extra = null;
        if (action !== 'translate') {
            var details = el('details', 'wacdmg-field-ai-more');
            details.appendChild(el('summary', '', __('Add instructions (optional)', 'wacdmg-ai-content-assistant')));
            extra = el('textarea', 'wacdmg-field-ai-extra');
            extra.rows = 2;
            extra.setAttribute('aria-label', __('Instructions for the AI', 'wacdmg-ai-content-assistant'));
            extra.placeholder = __('For example: mention free returns, keep it under 40 words.', 'wacdmg-ai-content-assistant');
            details.appendChild(extra);
            box.appendChild(details);
        }

        var actions = el('div', 'wacdmg-review-actions wacdmg-field-ai-review-actions');
        var run = function () {
            var opts = {
                language: lang.select.value,
                tone: tone ? tone.select.value : defaultTone(),
                extra: extra ? extra.value.trim() : '',
            };
            rememberLanguage(opts.language);
            closePanels(row);
            generate(btn, opts);
        };
        var go = makeButton(actions, __('Generate', 'wacdmg-ai-content-assistant'), true, run, elementor);
        go.className += ' wacdmg-field-ai-go';
        makeButton(actions, __('Cancel', 'wacdmg-ai-content-assistant'), false, function () {
            closePanels(row);
            focusTrigger(row);
        }, elementor);
        box.appendChild(actions);

        box.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                closePanels(row);
                focusTrigger(row);
            } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                run();
            }
        });

        insertPanel(row, box);
        lang.select.focus();
    }

    function insertPanel(row, box) {
        row.parentNode.insertBefore(box, row.nextSibling);
    }

    function startSignal() {
        if (active && active.inFlight) {
            active.inFlight = false;
            active.controller.abort();
        }
        var controller = new AbortController();
        active = { controller: controller, inFlight: true };
        return controller.signal;
    }

    function settle(signal) {
        if (!active || active.controller.signal !== signal) {
            return false;
        }
        active.inFlight = false;
        active = null;
        return true;
    }

    function apiBase() {
        var c = cfg();
        return (c.apiBaseUrl || '').replace(/\/$/, '');
    }

    function restNonce() {
        return cfg().restNonce || cfg().rest_nonce || '';
    }

    function postTitle() {
        var input = document.getElementById('title') || document.querySelector('input[name="post_title"]');
        if (input && input.value) {
            return input.value.trim();
        }
        return '';
    }

    function dispatchEvents(el) {
        if (!el) {
            return;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        if (typeof window.jQuery === 'function') {
            window.jQuery(el).trigger('input').trigger('change');
        }
    }

    function writeInput(el, value) {
        if (!el) {
            return false;
        }
        el.value = value == null ? '' : String(value);
        dispatchEvents(el);
        return true;
    }

    function getTinyMCE(editorId) {
        var tinymce = window.tinymce || window.tinyMCE;
        if (!tinymce || typeof tinymce.get !== 'function') {
            return null;
        }
        var editor = tinymce.get(editorId);
        return editor && !editor.removed ? editor : null;
    }

    function writeTinyMCE(editorId, value) {
        var editor = getTinyMCE(editorId);
        var written = false;
        if (editor) {
            try {
                editor.setContent(String(value || ''), { format: 'html' });
                if (typeof editor.save === 'function') {
                    editor.save();
                }
                written = true;
            } catch (e) {
                written = false;
            }
        }
        var textarea = document.getElementById(editorId);
        if (textarea) {
            writeInput(textarea, value);
            written = true;
        }
        return written;
    }

    function readTinyMCE(editorId) {
        var editor = getTinyMCE(editorId);
        if (editor) {
            try {
                return editor.getContent({ format: 'html' }) || '';
            } catch (e) {
                // Fall through.
            }
        }
        var textarea = document.getElementById(editorId);
        return textarea ? textarea.value : '';
    }

    /**
     * The element that holds the field a button row belongs to. Starts above the button row
     * itself, so the row (a <p>) is never mistaken for the field.
     */
    function closestFieldWrap(el) {
        var row = el.closest('.wacdmg-field-ai-row');
        var start = row ? row.parentNode : el;
        if (!start || !start.closest) {
            return el.parentNode;
        }
        return start.closest('.acf-field, .rwmb-field, .rwmb-input, .form-field, .woocommerce_variation, .yikes_woo_tabs_title_field, .yikes-custom-woo-tab, p, tr') || start;
    }

    /**
     * Tag a field with a unique attribute and return a selector for it, so buttons always
     * read and write that exact field (one per variation, tab, etc.).
     */
    function targetSelectorFor(el) {
        var token = el.getAttribute('data-wacdmg-target');
        if (!token) {
            targetCounter += 1;
            token = 'f' + Date.now().toString(36) + targetCounter;
            el.setAttribute('data-wacdmg-target', token);
        }
        return '[data-wacdmg-target="' + token + '"]';
    }

    // The field element for a non-ACF, non-Elementor button, or null.
    function targetInput(btn) {
        var selector = btn.getAttribute('data-target') || '';
        if (selector) {
            try {
                var found = document.querySelector(selector);
                if (found) {
                    return found;
                }
            } catch (e) {
                // Invalid selector: fall back to the wrap.
            }
        }
        var wrap = closestFieldWrap(btn);
        return wrap ? wrap.querySelector('textarea, input[type="text"], input:not([type])') : null;
    }

    function readAdapter(btn) {
        var adapter = btn.getAttribute('data-adapter') || 'textarea';
        var key = btn.getAttribute('data-field-key') || '';
        var wrap = closestFieldWrap(btn);

        if (adapter === 'acf' && window.acf && typeof window.acf.getField === 'function') {
            var field = window.acf.getField(key) || (wrap ? window.acf.getField(window.jQuery(wrap)) : null);
            if (field && typeof field.val === 'function') {
                return field.val() || '';
            }
        }

        if (adapter === 'elementor') {
            return readElementor();
        }

        if (adapter === 'tinymce' && key) {
            return readTinyMCE(key);
        }

        var input = targetInput(btn);
        if (input && input.id && getTinyMCE(input.id)) {
            return readTinyMCE(input.id);
        }
        return input ? input.value : '';
    }

    var SANITIZE_CONFIG = {
        USE_PROFILES: { html: true },
        FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'option', 'iframe', 'frame', 'object', 'embed', 'base', 'link', 'meta'],
        FORBID_ATTR: ['style', 'srcdoc', 'formaction'],
    };

    /**
     * Sanitize AI output before it is written into a field or editor.
     *
     * Plain text (no angle brackets) is returned unchanged so characters such as "&"
     * are not escaped. Anything containing markup goes through DOMPurify; if DOMPurify
     * is unavailable, the markup is escaped rather than trusted.
     */
    function safeHtml(value) {
        var text = value == null ? '' : String(value);
        if (!/[<>]/.test(text)) {
            return text;
        }
        if (window.DOMPurify && typeof window.DOMPurify.sanitize === 'function') {
            return window.DOMPurify.sanitize(text, SANITIZE_CONFIG);
        }
        return text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // Same token check as sanitizeTranslation() in app/src/utils/sanitizeHtml.js (keep in sync).
    var MARKUP = /<!--[\s\S]*?-->|<(script|style|code|pre|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?[A-Za-z][A-Za-z0-9:-]*(?:\s[^<>]*?)?\/?>/g;

    /**
     * Prepare a guard-checked translation for writing, keeping the original's own markup.
     * Every markup token must occur in the original at least as often and the text between
     * tokens must hold no markup; otherwise the value is sanitized as usual.
     */
    function safeTranslation(value, original) {
        var text = value == null ? '' : String(value);
        var available = {};
        (String(original == null ? '' : original).match(MARKUP) || []).forEach(function (token) {
            available[token] = (available[token] || 0) + 1;
        });
        var fromOriginal = (text.match(MARKUP) || []).every(function (token) {
            if (!available[token]) {
                return false;
            }
            available[token] -= 1;
            return true;
        });
        if (fromOriginal && !/<\/?[A-Za-z!?]/.test(text.replace(MARKUP, ' '))) {
            return text;
        }
        return safeHtml(text);
    }

    // options.prepared: the value is already sanitized (do not sanitize it again).
    // options.elementorTarget: the Elementor control captured when generation started.
    function writeAdapter(btn, rawValue, options) {
        options = options || {};
        var value = options.prepared ? String(rawValue == null ? '' : rawValue) : safeHtml(rawValue);
        var adapter = btn.getAttribute('data-adapter') || 'textarea';
        var key = btn.getAttribute('data-field-key') || '';
        var wrap = closestFieldWrap(btn);

        if (adapter === 'acf' && window.acf && typeof window.acf.getField === 'function') {
            var field = window.acf.getField(key);
            if (!field && wrap && typeof window.jQuery === 'function') {
                field = window.acf.getField(window.jQuery(wrap));
            }
            if (field) {
                if (field.type === 'wysiwyg') {
                    var ta = field.$el ? field.$el.find('textarea').get(0) : null;
                    if (ta && ta.id) {
                        writeTinyMCE(ta.id, value);
                    }
                }
                if (typeof field.val === 'function') {
                    field.val(value);
                    if (field.$el && field.$el.trigger) {
                        field.$el.trigger('change');
                    }
                    return true;
                }
            }
        }

        if (adapter === 'elementor') {
            return writeElementor(value, options.elementorTarget);
        }

        if (adapter === 'tinymce' && key) {
            return writeTinyMCE(key, value);
        }

        var input = targetInput(btn);
        if (input && input.id && getTinyMCE(input.id)) {
            return writeTinyMCE(input.id, value);
        }
        return writeInput(input, value);
    }

    // The control the user last clicked in the Elementor panel, if it is still on screen.
    // With an element, checks that one instead (the field captured when generation started).
    function getElementorControl(element) {
        var el = element || lastElementorControl;
        if (!el || !document.body.contains(el)) {
            return null;
        }
        var wrapper = el.closest('.elementor-control');
        if (wrapper && wrapper.classList.contains('elementor-hidden-control')) {
            return null;
        }
        return el;
    }

    function elementorWysiwygId(el) {
        var wrapper = el.closest('.elementor-control-type-wysiwyg');
        var ta = wrapper ? wrapper.querySelector('textarea') : null;
        return ta && ta.id ? ta.id : '';
    }

    function readElementor() {
        var el = getElementorControl();
        if (!el) {
            return null;
        }
        var editorId = elementorWysiwygId(el);
        if (editorId) {
            return readTinyMCE(editorId);
        }
        return el.value || '';
    }

    /**
     * Write to the Elementor control the user selected. Elementor's control views listen for
     * input events on their inputs, so the native events update the widget model and preview.
     * With an editor TinyMCE (Text Editor widget), the editor is written and its change fired.
     */
    function writeElementor(value, target) {
        // Write only to the field the text was generated for, never to whichever field was clicked last.
        var el = getElementorControl(target || null);
        if (!el) {
            return false;
        }
        var editorId = elementorWysiwygId(el);
        if (editorId) {
            var editor = getTinyMCE(editorId);
            var ok = writeTinyMCE(editorId, value);
            if (editor && typeof editor.fire === 'function') {
                editor.fire('change');
                editor.fire('input');
            }
            return ok;
        }
        return writeInput(el, value);
    }

    function trackElementorControl(e) {
        var t = e.target;
        if (!t || !t.closest || !t.closest('#elementor-controls')) {
            return;
        }
        var control = t.closest('.elementor-control');
        if (!control || !control.matches('.elementor-control-type-text, .elementor-control-type-textarea, .elementor-control-type-wysiwyg')) {
            return;
        }
        var field = (t.matches && t.matches('input, textarea')) ? t : control.querySelector('textarea, input[type="text"], input:not([type])');
        if (field) {
            lastElementorControl = field;
            var box = document.getElementById('wacdmg-elementor-ai');
            var label = control.querySelector('.elementor-control-title');
            var target = box ? box.querySelector('.wacdmg-elementor-target') : null;
            if (target) {
                target.textContent = sprintf(
                    /* translators: %s: name of the Elementor field the AI will write to. */
                    __('Field: %s', 'wacdmg-ai-content-assistant'),
                    label ? label.textContent.trim() : __('selected field', 'wacdmg-ai-content-assistant')
                );
            }
        }
    }

    document.addEventListener('focusin', trackElementorControl, true);
    document.addEventListener('mousedown', trackElementorControl, true);

    // Prompts stay in English: they are instructions to the model, not interface text.
    function promptFor(action, label, current, opts) {
        var title = postTitle();
        var extra = opts.extra ? '\nAdditional instructions: ' + opts.extra : '';
        if (action === 'improve') {
            return 'Improve this "' + label + '" field value.' + (title ? ' Context: "' + title + '".' : '') + '\n\n"' + current + '"\n\nWrite in ' + opts.language + '. Tone: ' + opts.tone + '.' + extra + '\nKeep facts. Return only the improved value.';
        }
        return 'Write content for the "' + label + '" field.' + (title ? ' The content is for: "' + title + '".' : '') + '\nWrite in ' + opts.language + '. Tone: ' + opts.tone + '.' + extra + '\nReturn only the field value. No labels or explanation.';
    }

    // Attribute values of the variation that owns this button (selected options, not every option).
    function variationAttributes(btn) {
        var wrap = btn.closest('.woocommerce_variation');
        if (!wrap) {
            return '';
        }
        var values = [];
        wrap.querySelectorAll('h3 select').forEach(function (select) {
            var opt = select.options[select.selectedIndex];
            if (opt && opt.value) {
                values.push(opt.textContent.trim());
            }
        });
        if (values.length) {
            return values.join(', ');
        }
        var h3 = wrap.querySelector('h3');
        return h3 ? h3.textContent.replace(/\s+/g, ' ').trim().substring(0, 120) : '';
    }

    // Saved variation ID and unsaved attribute selections, for the server-built variation prompt.
    function variationRequest(btn) {
        var wrap = btn.closest('.woocommerce_variation');
        var idInput = wrap ? wrap.querySelector('input.variable_post_id') : null;
        var id = idInput ? parseInt(idInput.value, 10) : 0;
        if (!id) {
            return null;
        }
        var attrs = {};
        wrap.querySelectorAll('select[name^="attribute_"]').forEach(function (select) {
            var key = String(select.name || '').replace(/^attribute_/, '').replace(/\[\d+\]$/, '');
            if (key) {
                attrs[key] = select.value || '';
            }
        });
        return { variation_id: id, draft: { title: postTitle(), variation_attributes: attrs } };
    }

    function variationPrompt(btn, current, opts) {
        var title = postTitle();
        var attrs = variationAttributes(btn);
        var extra = opts.extra ? '\nAdditional instructions: ' + opts.extra : '';
        return 'Write a short WooCommerce variation description for "' + title + '".' + (attrs ? ' Variation attributes: ' + attrs + '.' : '') + (current ? '\nCurrent description: "' + current.substring(0, 300) + '"' : '') + '\nWrite in ' + opts.language + '. Tone: ' + opts.tone + '.' + extra + '\n2-4 sentences. Return only the description as plain text.';
    }

    function setStatus(btn, text, isError) {
        var row = rowOf(btn);
        var status = row.querySelector('.wacdmg-field-ai-status');
        if (!status) {
            status = el('span', 'wacdmg-field-ai-status');
            status.setAttribute('role', 'status');
            row.appendChild(status);
        }
        status.textContent = text || '';
        status.classList.toggle('is-error', !!isError && !!text);
        status.classList.toggle('is-success', !isError && !!text);
        return status;
    }

    function setErrorWithSettings(btn, text, settingsUrl, details) {
        var status = setStatus(btn, text, true);
        if (settingsUrl && /^https?:\/\//.test(settingsUrl)) {
            status.appendChild(document.createTextNode(' '));
            var link = el('a', '', __('Open Settings', 'wacdmg-ai-content-assistant'));
            link.href = settingsUrl;
            link.target = '_blank';
            link.rel = 'noopener';
            status.appendChild(link);
        }
        // The provider's own error text stays collapsed under the explanation.
        if (details && typeof details === 'string') {
            var box = el('details', 'wacdmg-error-details');
            box.appendChild(el('summary', '', __('Technical details', 'wacdmg-ai-content-assistant')));
            var p = el('p', '', details);
            p.setAttribute('dir', 'ltr');
            box.appendChild(p);
            status.appendChild(box);
        }
    }

    function setLoading(btn, onCancel) {
        var status = setStatus(btn, __('Writing…', 'wacdmg-ai-content-assistant'), false);
        status.classList.remove('is-success');
        var spinner = el('span', 'wacdmg-spinner');
        spinner.setAttribute('aria-hidden', 'true');
        status.insertBefore(spinner, status.firstChild);
        status.appendChild(document.createTextNode(' '));
        var cancel = el('button', 'button-link wacdmg-field-ai-cancel', __('Cancel', 'wacdmg-ai-content-assistant'));
        cancel.type = 'button';
        cancel.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            onCancel();
        });
        status.appendChild(cancel);
    }

    function copyText(text) {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
        }
        return Promise.resolve(false);
    }

    // ---------------------------------------------------------------------
    // Review box: generated text is shown here; the field changes only on an explicit action.
    // ---------------------------------------------------------------------

    /**
     * Inline confirmation inside the review box (no window.confirm). Focuses the confirm button;
     * Escape or Cancel returns to the action that opened it.
     */
    function confirmInline(box, opener, message, confirmLabel, onConfirm, elementor) {
        var old = box.querySelector('.wacdmg-confirm');
        if (old) {
            old.parentNode.removeChild(old);
        }
        var wrap = el('div', 'wacdmg-confirm');
        wrap.setAttribute('role', 'group');
        wrap.appendChild(el('p', '', message));
        var close = function () {
            if (wrap.parentNode) {
                wrap.parentNode.removeChild(wrap);
            }
            if (opener) {
                opener.focus();
            }
        };
        var yes = makeButton(wrap, confirmLabel, true, function () {
            if (wrap.parentNode) {
                wrap.parentNode.removeChild(wrap);
            }
            onConfirm();
        }, elementor);
        makeButton(wrap, __('Cancel', 'wacdmg-ai-content-assistant'), false, close, elementor);
        wrap.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close();
            }
        });
        box.appendChild(wrap);
        yes.focus();
    }

    // Text content of field HTML, parsed inertly (no scripts or image loads).
    function textOf(value) {
        var doc = new DOMParser().parseFromString(String(value == null ? '' : value), 'text/html');
        return ((doc.body && doc.body.textContent) || '').trim();
    }

    // options.source: the original of a guard-checked translation. options.elementorTarget: see writeAdapter.
    // options.base: the field value when generation started (stale check). options.retry: regenerate.
    function showReview(btn, text, action, options) {
        options = options || {};
        var adapter = btn.getAttribute('data-adapter') || 'textarea';
        var elementor = adapter === 'elementor';
        var hasSource = typeof options.source === 'string';
        var prepare = function (value) {
            return hasSource ? safeTranslation(value, options.source) : safeHtml(value);
        };
        var row = rowOf(btn);
        closePanels(row);
        var box = el('div', 'wacdmg-scope wacdmg-review wacdmg-field-ai-review' + (elementor ? ' wacdmg-elementor-review' : ''));
        box.setAttribute('role', 'group');
        box.setAttribute('aria-label', __('AI suggestion', 'wacdmg-ai-content-assistant'));
        box.setAttribute('tabindex', '-1');

        var head = el('div', 'wacdmg-review-head');
        head.appendChild(el('span', 'wacdmg-review-label', action === 'translate'
            ? __('Translation', 'wacdmg-ai-content-assistant')
            : __('AI suggestion', 'wacdmg-ai-content-assistant')));
        if (options.language) {
            head.appendChild(el('span', 'wacdmg-review-meta', options.language));
        }
        box.appendChild(head);

        var area = el('textarea', 'wacdmg-review-editor wacdmg-field-ai-review-text');
        area.rows = 5;
        area.value = text;
        area.setAttribute('aria-label', __('Edit the suggestion before using it', 'wacdmg-ai-content-assistant'));
        box.appendChild(area);

        var actions = el('div', 'wacdmg-review-actions wacdmg-field-ai-review-actions');
        var currentNow = function () {
            var v = readAdapter(btn);
            return v == null ? '' : String(v);
        };
        var populated = textOf(currentNow()) !== '';
        var finish = function (message) {
            closePanels(row);
            setStatus(btn, message, false);
            focusTrigger(row);
        };
        var writeFailed = function () {
            setStatus(btn, elementor
                ? __('The Elementor field this text was written for is no longer open. Open that element again, or discard the text.', 'wacdmg-ai-content-assistant')
                : __('Could not write to the field.', 'wacdmg-ai-content-assistant'), true);
        };
        var replace = function () {
            if (!writeAdapter(btn, prepare(area.value), { prepared: true, elementorTarget: options.elementorTarget })) {
                writeFailed();
                return;
            }
            finish(__('Done. Save to keep it.', 'wacdmg-ai-content-assistant'));
        };
        var addBelow = function () {
            // Read the field again now: it may have been edited while the review was open.
            // Only the addition is sanitized; the user's existing content is kept as it is.
            var now = currentNow();
            var joined = now.replace(/\s+$/, '') + (/<\/?[a-z][^>]*>/i.test(now) ? '\n' : '\n\n') + prepare(area.value);
            if (!writeAdapter(btn, joined, { prepared: true })) {
                writeFailed();
                return;
            }
            finish(__('Added. Save to keep it.', 'wacdmg-ai-content-assistant'));
        };
        // Stale check first, then (for new text over existing text) a replace confirmation.
        var guardedReplace = function (opener) {
            var stale = typeof options.base === 'string' && currentNow() !== options.base;
            if (stale) {
                confirmInline(box, opener, __('This field was changed after the suggestion was requested. Replace it anyway?', 'wacdmg-ai-content-assistant'), __('Replace', 'wacdmg-ai-content-assistant'), replace, elementor);
                return;
            }
            if (action === 'generate' && textOf(currentNow()) !== '') {
                confirmInline(box, opener, __('Replace the current text of this field?', 'wacdmg-ai-content-assistant'), __('Replace', 'wacdmg-ai-content-assistant'), replace, elementor);
                return;
            }
            replace();
        };

        // Elementor controls are replaced as a whole; elsewhere new text can go below the current text.
        var canAppend = action === 'generate' && !elementor;
        if (action === 'translate') {
            makeButton(actions, __('Replace with translation', 'wacdmg-ai-content-assistant'), true, guardedReplace, elementor).setAttribute('data-action', 'replace');
            makeButton(actions, __('Copy', 'wacdmg-ai-content-assistant'), false, function () {
                copyText(area.value).then(function (ok) {
                    setStatus(btn, ok ? __('Copied to the clipboard.', 'wacdmg-ai-content-assistant') : __('Copy failed. Select the text and copy it.', 'wacdmg-ai-content-assistant'), !ok);
                });
            }, elementor).setAttribute('data-action', 'copy');
        } else if (!populated) {
            makeButton(actions, __('Insert', 'wacdmg-ai-content-assistant'), true, guardedReplace, elementor).setAttribute('data-action', 'insert');
        } else if (action === 'generate' && canAppend) {
            makeButton(actions, __('Add below', 'wacdmg-ai-content-assistant'), true, addBelow, elementor).setAttribute('data-action', 'append');
            makeButton(actions, __('Replace', 'wacdmg-ai-content-assistant'), false, guardedReplace, elementor).setAttribute('data-action', 'replace');
        } else {
            makeButton(actions, __('Replace', 'wacdmg-ai-content-assistant'), true, guardedReplace, elementor).setAttribute('data-action', 'replace');
        }
        if (options.retry) {
            makeButton(actions, __('Retry', 'wacdmg-ai-content-assistant'), false, function () {
                closePanels(row);
                options.retry();
            }, elementor).setAttribute('data-action', 'retry');
        }
        makeButton(actions, __('Discard', 'wacdmg-ai-content-assistant'), false, function () {
            finish(__('Discarded. Nothing changed.', 'wacdmg-ai-content-assistant'));
        }, elementor).setAttribute('data-action', 'discard');
        box.appendChild(actions);
        box.appendChild(el('p', 'wacdmg-review-note wacdmg-field-ai-review-note', __('Nothing has been changed yet.', 'wacdmg-ai-content-assistant')));
        insertPanel(row, box);
        area.focus();
    }

    function generate(btn, opts) {
        opts = opts || { language: initialLanguage(), tone: defaultTone(), extra: '' };
        var action = btn.getAttribute('data-action') || 'generate';
        var label = btn.getAttribute('data-field-label') || 'content';
        var adapter = btn.getAttribute('data-adapter') || 'textarea';
        var row = rowOf(btn);
        var current = readAdapter(btn);
        if (current === null && adapter === 'elementor') {
            setStatus(btn, __('Click the Elementor text field you want to work on first.', 'wacdmg-ai-content-assistant'), true);
            return;
        }
        current = current == null ? '' : String(current);
        var elementorTarget = adapter === 'elementor' ? getElementorControl() : null;
        if ((action === 'improve' || action === 'translate') && !current.trim()) {
            setStatus(btn, __('Add some text to this field first.', 'wacdmg-ai-content-assistant'), true);
            return;
        }
        // One request at a time per field: a second click while writing is ignored.
        if (row.getAttribute('data-wacdmg-busy')) {
            return;
        }

        var guardState = null;
        var prompt;
        var taskBody = null;
        if (adapter === 'variation' && action === 'generate') {
            // Saved variations get a server-built prompt from the product's facts and only this
            // variation's own values; a variation without an ID yet falls back to a simple prompt.
            var vr = variationRequest(btn);
            if (vr) {
                taskBody = {
                    task: 'variation_description',
                    variation_id: vr.variation_id,
                    post_type: 'product_variation',
                    draft: vr.draft,
                    tone: opts.tone,
                    language: opts.language,
                    instructions: opts.extra || '',
                };
            } else {
                prompt = variationPrompt(btn, current, opts);
            }
        } else if (action === 'translate') {
            var guard = window.wacdmgTranslationGuard;
            if (!guard) {
                setStatus(btn, __('The translation helper did not load. Reload the page.', 'wacdmg-ai-content-assistant'), true);
                return;
            }
            guardState = guard.protect(current);
            if (guardState.error) {
                setStatus(btn, guardState.error, true);
                return;
            }
            prompt = guard.buildPrompt(guardState, opts.language, label);
        } else {
            prompt = promptFor(action, label, current, opts);
        }

        var signal = startSignal();
        var trigger = row.querySelector('.wacdmg-field-ai-trigger');
        var setBusy = function (busy) {
            if (busy) {
                row.setAttribute('data-wacdmg-busy', '1');
            } else {
                row.removeAttribute('data-wacdmg-busy');
            }
            if (trigger) {
                trigger.disabled = busy;
            }
        };
        setBusy(true);
        setLoading(btn, function () {
            if (active && active.controller.signal === signal) {
                active.inFlight = false;
                active.controller.abort();
                active = null;
            }
            setBusy(false);
            setStatus(btn, __('Cancelled.', 'wacdmg-ai-content-assistant'), false);
            focusTrigger(row);
        });

        fetch(apiBase() + '/generate-description', {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: {
                'Content-Type': 'application/json',
                'X-WP-Nonce': restNonce(),
            },
            body: JSON.stringify(taskBody || { prompt: prompt, tone: opts.tone, language: opts.language }),
            signal: signal,
        })
            .then(function (res) {
                return res.json().then(function (data) {
                    return { ok: res.ok, status: res.status, data: data };
                }, function () {
                    return { ok: false, status: res.status, data: null };
                });
            })
            .then(function (result) {
                var payload = (result.data && result.data.data) || {};
                var text = payload.description || payload.content;
                if (!result.ok || !text) {
                    var message = payload.message || (result.data && result.data.message) || '';
                    if (result.status === 401 || result.status === 403) {
                        message = message || __('You do not have permission to use AI writing here.', 'wacdmg-ai-content-assistant');
                    }
                    // A web server or proxy that stopped waiting answers with an HTML page (same text as callWpApi.js).
                    if (!message && !result.data && [502, 504, 524].indexOf(result.status) !== -1) {
                        message = sprintf(
                            /* translators: %d: HTTP status code. */
                            __('Your web server stopped waiting before the AI answered (error %d). This usually means a hosting time limit is shorter than the AI model needs. Try again, choose a faster model, or ask your host to allow requests of at least 2 minutes.', 'wacdmg-ai-content-assistant'),
                            result.status
                        );
                    }
                    setErrorWithSettings(btn, message || __('Generation failed.', 'wacdmg-ai-content-assistant'), payload.settings_url || '', payload.details || '');
                    return;
                }
                if (guardState) {
                    var restored = window.wacdmgTranslationGuard.restore(text, guardState);
                    if (!restored.ok) {
                        setStatus(btn, restored.error, true);
                        return;
                    }
                    text = restored.html;
                }
                setStatus(btn, '', false);
                var source = guardState ? current : null;
                var languageName = (languages().filter(function (l) { return l.value === opts.language; })[0] || {}).label || opts.language;
                showReview(btn, source !== null ? safeTranslation(text, source) : safeHtml(text), action, {
                    source: source,
                    elementorTarget: elementorTarget,
                    base: current,
                    language: languageName,
                    retry: function () { generate(btn, opts); },
                });
            })
            .catch(function (error) {
                if (!isAbortError(error)) {
                    setStatus(btn, __('Network error. Check your connection and try again.', 'wacdmg-ai-content-assistant'), true);
                }
            })
            .finally(function () {
                if (settle(signal)) {
                    setBusy(false);
                }
            });
    }

    document.addEventListener('click', function (e) {
        var trigger = e.target.closest && e.target.closest('.wacdmg-field-ai-trigger');
        if (trigger) {
            e.preventDefault();
            var menu = trigger.parentNode.querySelector('.wacdmg-field-ai-menu');
            if (menu && !menu.hidden) {
                closeMenu(menu, false);
            } else {
                openMenu(trigger);
            }
            return;
        }
        var btn = e.target.closest && e.target.closest('.wacdmg-field-ai');
        if (btn) {
            e.preventDefault();
            openCompose(btn);
            return;
        }
        if (!(e.target.closest && e.target.closest('.wacdmg-field-ai-menu'))) {
            closeAllMenus(null);
        }
    });

    document.addEventListener('keydown', menuKeydown, true);

    // Fill a row with action buttons (enhanceRow turns them into the menu). Built with DOM calls
    // so a translated label can never break the markup.
    function fillRow(row, adapter, label, actionsList) {
        actionsList.forEach(function (action) {
            var b = el('button', 'button wacdmg-field-ai');
            b.type = 'button';
            b.setAttribute('data-action', action);
            b.setAttribute('data-adapter', adapter);
            b.setAttribute('data-field-label', label);
            row.appendChild(b);
        });
        row.appendChild(el('span', 'wacdmg-field-ai-status'));
    }

    function injectVariationButtons(root) {
        var scope = root || document;
        var areas = scope.querySelectorAll('textarea[name^="variable_description"]');
        areas.forEach(function (ta) {
            if (ta.getAttribute('data-wacdmg-row') || ta.parentNode.querySelector('.wacdmg-field-ai-row')) {
                return;
            }
            ta.setAttribute('data-wacdmg-row', '1');
            var selector = targetSelectorFor(ta);
            var row = el('div', 'wacdmg-field-ai-row');
            fillRow(row, 'variation', __('variation description', 'wacdmg-ai-content-assistant'), ['generate', 'improve', 'translate']);
            row.querySelectorAll('.wacdmg-field-ai').forEach(function (b) {
                b.setAttribute('data-target', selector);
            });
            ta.parentNode.insertBefore(row, ta.nextSibling);
            enhanceRow(row);
        });
    }

    function injectYikesButtons(root) {
        var scope = root || document;
        var titles = scope.querySelectorAll('input.yikes_woo_tabs_title, input[name*="yikes_woo_products_tabs"][name*="[title]"]');
        titles.forEach(function (input) {
            if (input.parentNode.querySelector('.wacdmg-field-ai-row')) {
                return;
            }
            var row = el('div', 'wacdmg-field-ai-row');
            fillRow(row, 'textarea', __('product tab title', 'wacdmg-ai-content-assistant'), ['generate']);
            row.querySelector('.wacdmg-field-ai').setAttribute('data-target', targetSelectorFor(input));
            input.parentNode.appendChild(row);
            enhanceRow(row);
        });
        var contents = scope.querySelectorAll('textarea.yikes_woo_tabs_content, textarea[name*="yikes_woo_products_tabs"][name*="[content]"]');
        contents.forEach(function (ta) {
            if (ta.parentNode.querySelector('.wacdmg-field-ai-row')) {
                return;
            }
            var row = el('div', 'wacdmg-field-ai-row');
            fillRow(row, 'tinymce', __('product tab content', 'wacdmg-ai-content-assistant'), ['generate', 'improve']);
            row.querySelectorAll('.wacdmg-field-ai').forEach(function (b) {
                b.setAttribute('data-field-key', ta.id || '');
            });
            ta.parentNode.appendChild(row);
            enhanceRow(row);
        });
    }

    function mountElementorPanel() {
        if (!document.body.classList.contains('elementor-editor-active') && !document.getElementById('elementor-panel')) {
            return;
        }
        if (document.getElementById('wacdmg-elementor-ai')) {
            return;
        }
        // Mount beside the content region, not inside it: Elementor re-renders that region on every
        // widget or tab switch, which would silently discard a review the user has not acted on yet.
        var content = document.getElementById('elementor-panel-content-wrapper');
        var panel = content && content.parentNode ? content.parentNode : document.getElementById('elementor-panel');
        if (!panel) {
            return;
        }
        var box = el('div', 'wacdmg-scope');
        box.id = 'wacdmg-elementor-ai';
        box.appendChild(el('p', 'wacdmg-el-title', __('AI writing', 'wacdmg-ai-content-assistant')));
        box.appendChild(el('p', 'wacdmg-el-target wacdmg-elementor-target', __('Click a text field below, then choose Write with AI.', 'wacdmg-ai-content-assistant')));
        var row = el('div', 'wacdmg-field-ai-row');
        fillRow(row, 'elementor', __('selected field', 'wacdmg-ai-content-assistant'), ['generate', 'improve', 'translate']);
        box.appendChild(row);
        panel.insertBefore(box, content && content.parentNode === panel ? content : panel.firstChild);
        enhanceRow(row);
    }

    /**
     * Add controls to WooCommerce variation descriptions and YIKES product tabs.
     *
     * Those fields only exist inside the classic product data box, and WooCommerce loads
     * variations into it with AJAX. So only that box is watched, and only on product screens.
     * Bursts of DOM changes are batched into one scan per animation frame.
     */
    function observeWoo() {
        // Rows already on the page (e.g. YIKES tabs rendered with the page).
        injectVariationButtons(document);
        injectYikesButtons(document);

        var target = document.getElementById('woocommerce-product-data');
        if (!target || target.getAttribute('data-wacdmg-observed')) {
            return;
        }
        target.setAttribute('data-wacdmg-observed', '1');

        var scheduled = false;
        var schedule = window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
        var scan = function () {
            scheduled = false;
            injectVariationButtons(target);
            injectYikesButtons(target);
        };

        var observer = new MutationObserver(function () {
            if (!scheduled) {
                scheduled = true;
                schedule(scan);
            }
        });
        observer.observe(target, { childList: true, subtree: true });
    }

    var started = false;
    function start() {
        if (started) {
            return;
        }
        started = true;
        enhanceRows(document);
        observeWoo();
        mountElementorPanel();
    }

    if (document.readyState !== 'loading') {
        start();
    } else {
        document.addEventListener('DOMContentLoaded', start);
    }

    if (window.elementor && window.elementor.hooks && typeof window.elementor.hooks.addAction === 'function') {
        window.elementor.hooks.addAction('panel/open_editor/widget', function () {
            mountElementorPanel();
        });
    }

    // ACF and Meta Box add rows for repeater/clone fields after load: enhance those too.
    if (window.MutationObserver) {
        var pending = false;
        new MutationObserver(function () {
            if (pending) {
                return;
            }
            pending = true;
            (window.requestAnimationFrame || setTimeout)(function () {
                pending = false;
                document.querySelectorAll('.wacdmg-field-ai-row:not([data-wacdmg-enhanced])').forEach(enhanceRow);
            });
        }).observe(document.body || document.documentElement, { childList: true, subtree: true });
    }
})();
