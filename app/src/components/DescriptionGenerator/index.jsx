import React, { useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { __, _n, sprintf } from '@wordpress/i18n';
import { callWpApi, describeApiError } from '../../utils/callWpApi';
import { syncSeoEditors, seoSyncNotice } from '../../utils/seoEditorSync';
import { createGenerationSession, isAbortError } from '../../utils/generationRequest';
import {
    readWpEditorContent, writeWpEditorContent, appendWpEditorContent, writePostTitle,
    writeProductAttributes, writeTaxonomyTags, addTaxonomyChecklistTerms,
} from '../../utils/wpEditor';
import { sanitizeAiHtml, sanitizeTranslation, htmlToText } from '../../utils/sanitizeHtml';
import { getDefaultTone, getDefaultLanguage, languageLabel } from '../../utils/variables';
import { Menu, Loading, ErrorNotice, Notice, Icon } from '../../ui';
import { ComposePanel, SuggestionReview, SeoReview, ChoiceReview, metaLine, charCount } from '../Assist';

const cfg = window.wacdmgAdmin || {};
const isProduct = cfg.isProduct === true || cfg.postType === 'product' || cfg.currentPage === 'product-editor';
const translationLangs = Array.isArray(cfg.translationLangs) ? cfg.translationLangs : [];

const thinChars = Number(cfg.thinChars) > 0 ? Number(cfg.thinChars) : 160;

// ---------------------------------------------------------------- page readers
const getPostId = () => {
    const field = document.getElementById('post_ID');
    const fromField = field ? parseInt(field.value, 10) : 0;
    if (fromField > 0) {
        return fromField;
    }
    const match = window.location.search.match(/[?&]post=(\d+)/);
    return match ? parseInt(match[1], 10) : 0;
};
const readTitle = () => {
    const input = document.getElementById('title') || document.querySelector('input[name="post_title"]');
    return input ? input.value.trim() : '';
};
const readContentHtml = () => readWpEditorContent('content', 'html');
const readContentText = () => readWpEditorContent('content', 'text');
const readExcerptText = () => htmlToText(readWpEditorContent('excerpt', 'html')).trim();
const purchaseNoteField = () => document.getElementById('_purchase_note') || document.querySelector('textarea[name="_purchase_note"]');
const readPurchaseNote = () => { const el = purchaseNoteField(); return el ? el.value : ''; };
const normText = (html) => htmlToText(String(html || '')).replace(/\s+/g, ' ').trim();
/** Values as they were saved (the page's initial field values), to tell unsaved edits apart. */
const savedValues = () => {
    const content = document.getElementById('content');
    const excerpt = document.getElementById('excerpt');
    const title = document.getElementById('title');
    return {
        content: content ? normText(content.defaultValue) : null,
        excerpt: excerpt ? normText(excerpt.defaultValue) : null,
        title: title ? String(title.defaultValue || '').trim() : null,
    };
};
/** Tag count from the tags box, or null when the box is not on the screen. */
const readTagCount = () => {
    const box = document.querySelector(isProduct ? '#tagsdiv-product_tag' : '#tagsdiv-post_tag');
    if (!box) {
        return null;
    }
    const field = box.querySelector('textarea.the-tags');
    if (field) {
        return field.value.split(',').map((t) => t.trim()).filter(Boolean).length;
    }
    return box.querySelectorAll('.tagchecklist li').length;
};
/** Ticked categories (the default "Uncategorized" does not count), or null without the box. */
const readCategoryCount = () => {
    const list = document.getElementById(isProduct ? 'product_catchecklist' : 'categorychecklist');
    if (!list) {
        return null;
    }
    return Array.from(list.querySelectorAll('input[type="checkbox"]:checked'))
        .filter((input) => {
            const label = input.closest('label');
            return !(label && /^\s*(uncategori[sz]ed)\s*$/i.test(label.textContent || ''));
        }).length;
};
/** Unsaved editor values sent with a request: used for this generation only, never saved. */
const readDraft = () => ({
    title: readTitle(),
    content: readContentHtml(),
    excerpt: readWpEditorContent('excerpt', 'html'),
});

// ---------------------------------------------------------------- anchors
/**
 * Creates (once) a plugin-owned container next to a host field, for its compact AI trigger and
 * review. Returns null when the host field is not on the screen; the action then stays in the
 * "More AI tools" menu and its review appears under the main bar.
 */
const ensureAnchor = (id, find) => {
    const existing = document.getElementById(id);
    if (existing) {
        return existing;
    }
    const spot = find();
    if (!spot || !spot.el) {
        return null;
    }
    const node = document.createElement('div');
    node.id = id;
    node.className = 'wacdmg-ui wacdmg-field-anchor';
    if (spot.where === 'after') {
        spot.el.parentNode.insertBefore(node, spot.el.nextSibling);
    } else if (spot.where === 'append') {
        spot.el.appendChild(node);
    } else {
        spot.el.insertBefore(node, spot.el.firstChild);
    }
    return node;
};

const ANCHOR_FINDERS = {
    excerpt: () => ({ el: document.querySelector('#postexcerpt .inside'), where: 'prepend' }),
    tags: () => ({ el: document.querySelector(isProduct ? '#tagsdiv-product_tag .inside' : '#tagsdiv-post_tag .inside'), where: 'append' }),
    categories: () => ({ el: document.querySelector(isProduct ? '#product_catdiv .inside' : '#categorydiv .inside'), where: 'append' }),
    brands: () => ({ el: document.querySelector('#product_branddiv .inside'), where: 'append' }),
    purchase_note: () => ({ el: document.querySelector('._purchase_note_field'), where: 'after' }),
    attributes: () => {
        const top = document.querySelector('#product_attributes .toolbar-top');
        return top ? { el: top, where: 'after' } : { el: document.getElementById('product_attributes'), where: 'prepend' };
    },
    gallery: () => ({ el: document.querySelector('#woocommerce-product-images .inside'), where: 'append' }),
};

/**
 * Makes an anchored host box visible before its compose box opens there: switches to the
 * WooCommerce product data tab that holds it (Attributes, Advanced), opens a collapsed
 * meta box and scrolls it into view. Without this the review could open in a hidden panel.
 */
const revealAnchor = (key) => {
    const node = document.getElementById('wacdmg-anchor-' + key);
    if (!node) {
        return;
    }
    const panel = node.closest('.woocommerce_options_panel, .panel.wc-metaboxes-wrapper');
    if (panel && panel.id && window.getComputedStyle(panel).display === 'none') {
        const tab = document.querySelector('.product_data_tabs a[href="#' + panel.id + '"]');
        if (tab) {
            tab.click();
        }
    }
    const box = node.closest('.postbox.closed');
    if (box) {
        box.classList.remove('closed');
    }
    window.requestAnimationFrame(() => {
        if (node.scrollIntoView) {
            node.scrollIntoView({ block: 'nearest' });
        }
    });
};

// ---------------------------------------------------------------- component
const DescriptionGenerator = () => {
    const genSession = useRef(createGenerationSession()).current;
    const [templates, setTemplates] = useState([]);
    const [gaps, setGaps] = useState([]);
    const [anchors, setAnchors] = useState({});
    // Active work: one target at a time.
    const [compose, setCompose] = useState(null); // { action }
    const [loading, setLoading] = useState(null); // { action, label }
    const [result, setResult] = useState(null);   // { action, target, value, ... }
    const [error, setError] = useState(null);     // { target, message, settingsUrl, retry }
    const [notice, setNotice] = useState(null);   // { target, text, tone }
    const [busy, setBusy] = useState(false);       // applying
    const [announce, setAnnounce] = useState('');
    const lastRun = useRef(null);
    const prefs = useRef({ tone: getDefaultTone(), language: getDefaultLanguage() });
    const saved = useRef(savedValues());
    const [, setTick] = useState(0);
    const refreshStatus = () => setTick((t) => t + 1);
    const [seoDone, setSeoDone] = useState(false);
    const [toolbarSlot, setToolbarSlot] = useState(null);

    useEffect(() => {
        callWpApi('/get-templates', 'GET')
            .then((res) => { if (res.success && Array.isArray(res.data)) setTemplates(res.data.filter((t) => ['product', 'post', 'page', 'general'].indexOf(t.type || 'general') !== -1)); })
            .catch(() => {});
        const postId = getPostId();
        if (postId && isProduct) {
            callWpApi(`/product-content-status?post_id=${postId}`, 'GET')
                .then((res) => { if (res.success && res.data && Array.isArray(res.data.gaps)) setGaps(res.data.gaps); })
                .catch(() => {});
        }
        const found = {};
        Object.keys(ANCHOR_FINDERS).forEach((key) => {
            if (!isProduct && ['brands', 'purchase_note', 'attributes', 'gallery'].indexOf(key) !== -1) {
                return;
            }
            if (key === 'brands' && !cfg.hasBrands) {
                return;
            }
            found[key] = ensureAnchor(`wacdmg-anchor-${key}`, ANCHOR_FINDERS[key]);
        });
        setAnchors(found);
        setToolbarSlot(document.getElementById('wacdmg-editor-toolbar-slot'));

        // Keep the content status current while the user types (debounced; reads only).
        let timer = 0;
        const later = () => {
            window.clearTimeout(timer);
            timer = window.setTimeout(refreshStatus, 400);
        };
        document.addEventListener('input', later, true);
        document.addEventListener('change', later, true);
        const hookEditors = () => {
            ['content', 'excerpt'].forEach((id) => {
                const ed = window.tinymce && window.tinymce.get ? window.tinymce.get(id) : null;
                if (ed && !ed.wacdmgStatusHooked) {
                    ed.wacdmgStatusHooked = true;
                    ed.on('change keyup undo redo SetContent', later);
                }
            });
            refreshStatus();
        };
        const t1 = window.setTimeout(hookEditors, 600);
        const t2 = window.setTimeout(hookEditors, 2500);
        return () => {
            document.removeEventListener('input', later, true);
            document.removeEventListener('change', later, true);
            window.clearTimeout(timer);
            window.clearTimeout(t1);
            window.clearTimeout(t2);
        };
    }, []);

    // ------------------------------------------------------------ actions
    const L = {
        item: isProduct ? __('product', 'wacdmg-ai-content-assistant') : __('post', 'wacdmg-ai-content-assistant'),
    };

    const actions = {
        'gen-desc': {
            target: 'description',
            title: __('Generate description', 'wacdmg-ai-content-assistant'),
            hint: isProduct
                ? __('From the product details', 'wacdmg-ai-content-assistant')
                : __('From the title', 'wacdmg-ai-content-assistant'),
            requires: ['title'],
        },
        improve: { target: 'description', title: __('Improve writing', 'wacdmg-ai-content-assistant'), requires: ['title', 'content'] },
        'improve-prompt': {
            target: 'description',
            title: __('Rewrite with instructions', 'wacdmg-ai-content-assistant'),
            needsPrompt: true,
            promptLabel: __('How should it be rewritten?', 'wacdmg-ai-content-assistant'),
            requires: ['content'],
        },
        translate: {
            target: 'description',
            title: __('Translate', 'wacdmg-ai-content-assistant'),
            hint: __('Into the output language, keeping the formatting', 'wacdmg-ai-content-assistant'),
            requires: ['content'],
            showTone: false,
        },
        'translate-for': {
            target: 'description',
            title: __('Translate for a translation', 'wacdmg-ai-content-assistant'),
            hint: __('Review, then save it to the translated item', 'wacdmg-ai-content-assistant'),
            requires: ['content'],
            showTone: false,
            showLanguage: false,
            translation: true,
            available: translationLangs.length > 0,
        },
        template: {
            target: 'description',
            title: __('Use template', 'wacdmg-ai-content-assistant'),
            templates: true,
            available: templates.length > 0,
        },
        prompt: {
            target: 'description',
            title: __('Custom prompt', 'wacdmg-ai-content-assistant'),
            needsPrompt: true,
            promptLabel: __('What should the AI write?', 'wacdmg-ai-content-assistant'),
        },
        summarize: {
            target: 'excerpt',
            title: isProduct ? __('Summarize into short description', 'wacdmg-ai-content-assistant') : __('Summarize into excerpt', 'wacdmg-ai-content-assistant'),
            requires: ['content'],
        },
        excerpt: {
            target: 'excerpt',
            title: isProduct ? __('Generate short description', 'wacdmg-ai-content-assistant') : __('Generate excerpt', 'wacdmg-ai-content-assistant'),
            requires: ['title'],
        },
        title: { target: 'title', title: __('Improve title', 'wacdmg-ai-content-assistant'), requires: ['title'] },
        'title-prompt': {
            target: 'title',
            title: __('Rewrite title with instructions', 'wacdmg-ai-content-assistant'),
            needsPrompt: true,
            promptLabel: __('How should the title change?', 'wacdmg-ai-content-assistant'),
            requires: ['title'],
        },
        tags: { target: 'tags', title: __('Suggest tags', 'wacdmg-ai-content-assistant'), requires: ['title'] },
        categories: { target: 'categories', title: __('Suggest categories', 'wacdmg-ai-content-assistant'), requires: ['title'], showTone: false },
        brands: { target: 'brands', title: __('Suggest brands', 'wacdmg-ai-content-assistant'), requires: ['title'], showTone: false, available: isProduct && !!cfg.hasBrands },
        attributes: { target: 'attributes', title: __('Suggest attributes', 'wacdmg-ai-content-assistant'), requires: ['title'], showTone: false, available: isProduct },
        'purchase-note': { target: 'purchase_note', title: __('Write purchase note', 'wacdmg-ai-content-assistant'), requires: ['title'], available: isProduct },
        seo: { target: 'seo', title: __('Generate SEO metadata', 'wacdmg-ai-content-assistant'), requires: ['title'], showTone: false },
        image: {
            target: 'image',
            title: __('Create image', 'wacdmg-ai-content-assistant'),
            needsPrompt: true,
            promptLabel: __('Describe the image', 'wacdmg-ai-content-assistant'),
            showTone: false,
            showLanguage: false,
        },
        gallery: {
            target: 'gallery',
            title: __('Fill empty gallery alt text', 'wacdmg-ai-content-assistant'),
            showTone: false,
            available: isProduct,
        },
    };

    const isAvailable = (id) => actions[id] && actions[id].available !== false;

    // ------------------------------------------------------------ helpers
    const clearTarget = () => {
        setCompose(null);
        setResult(null);
        setError(null);
    };

    // err: an Error from callWpApi (message + optional Settings link) or a plain { message }.
    const fail = (target, err, fallback = '', retry = null) => {
        const described = err instanceof Error
            ? describeApiError(err, fallback)
            : { message: (err && err.message) || fallback, settingsUrl: '' };
        setError({ target, ...described, retry });
        setAnnounce(described.message);
    };

    const validate = (action) => {
        const req = action.requires || [];
        if (req.indexOf('title') !== -1 && !readTitle()) {
            return isProduct
                ? __('Enter the product name first.', 'wacdmg-ai-content-assistant')
                : __('Enter the title first.', 'wacdmg-ai-content-assistant');
        }
        if (req.indexOf('content') !== -1 && !readContentText().trim()) {
            return isProduct
                ? __('Write or generate a description first.', 'wacdmg-ai-content-assistant')
                : __('Add some content first.', 'wacdmg-ai-content-assistant');
        }
        return '';
    };

    const open = (id) => {
        const action = actions[id];
        if (!action || loading) {
            return;
        }
        setNotice(null);
        setResult(null);
        setError(null);
        const problem = validate(action);
        if (problem) {
            setCompose(null);
            setError({ target: action.target, message: problem });
            setAnnounce(problem);
            if (anchors[action.target]) {
                revealAnchor(action.target);
            }
            return;
        }
        setCompose({ id, action });
        if (anchors[action.target]) {
            revealAnchor(action.target);
        }
    };

    // ------------------------------------------------------------ generation
    const generate = async (id, opts) => {
        const action = actions[id];
        const target = action.target;
        const tone = opts.tone || prefs.current.tone;
        const language = opts.language || prefs.current.language;
        const title = readTitle();
        const contentHtml = readContentHtml();
        const contentText = readContentText();
        // Snapshot of the target field when the request started (stale-result detection).
        const source = {
            content: contentHtml,
            excerpt: readExcerptText(),
            title,
            purchaseNote: readPurchaseNote(),
        };

        lastRun.current = { id, opts };
        setCompose(null);
        setError(null);
        setResult(null);
        setNotice(null);
        setLoading({ id, target, label: sprintf(
            /* translators: %s: action name, e.g. "Generate description". */
            __('%s…', 'wacdmg-ai-content-assistant'), action.title) });
        const signal = genSession.start();
        const done = (res) => {
            setResult({ id, target, tone, language, source, ...res });
            setAnnounce(__('Suggestion ready for review.', 'wacdmg-ai-content-assistant'));
        };

        try {
            const textRequest = async (prompt, method) => {
                const response = await callWpApi('/generate-description', 'POST', { prompt, method, tone, language }, { signal });
                if (!response.success) {
                    throw new Error((response.data && response.data.message) || __('Generation failed.', 'wacdmg-ai-content-assistant'));
                }
                return response.data.description || '';
            };
            // Server-built prompt: the server reads the item's facts (and the unsaved values sent
            // here) and builds the prompt. Returns the response data.
            const taskRequest = async (route, task, extra = {}) => {
                const response = await callWpApi(route, 'POST', {
                    task,
                    post_id: getPostId(),
                    post_type: cfg.postType || (isProduct ? 'product' : 'post'),
                    draft: readDraft(),
                    tone,
                    language,
                    ...extra,
                }, { signal });
                if (!response.success) {
                    throw new Error((response.data && response.data.message) || __('Generation failed.', 'wacdmg-ai-content-assistant'));
                }
                return response.data || {};
            };
            const checks = (d) => ({ warnings: d.warnings || [], limited: !!d.limited });

            switch (id) {
                case 'gen-desc': {
                    const existing = contentText.trim();
                    const expand = isProduct && existing && charCount(existing) < thinChars;
                    const d = await taskRequest('/generate-description', 'description', expand ? { mode: 'expand' } : {});
                    done({ value: d.description || '', html: true, mode: 'new', ...checks(d) });
                    break;
                }
                case 'improve': {
                    const d = await taskRequest('/generate-description', 'improve');
                    done({ value: d.description || '', html: true, mode: 'rewrite', ...checks(d) });
                    break;
                }
                case 'improve-prompt': {
                    const d = await taskRequest('/generate-description', 'rewrite', { instructions: opts.prompt });
                    done({ value: d.description || '', html: true, mode: 'rewrite', ...checks(d) });
                    break;
                }
                case 'prompt': {
                    const d = await taskRequest('/generate-description', 'custom', { instructions: opts.prompt });
                    done({ value: d.description || '', html: true, mode: 'new', ...checks(d) });
                    break;
                }
                case 'template': {
                    const tpl = templates.find((t) => t.id === opts.template);
                    const d = await taskRequest('/generate-description', 'template', { template_id: opts.template });
                    done({ value: d.description || '', html: true, mode: 'new', templateName: tpl ? tpl.name : '', ...checks(d) });
                    break;
                }
                case 'translate':
                case 'translate-for': {
                    const guard = window.wacdmgTranslationGuard;
                    if (!guard) {
                        throw new Error(__('The translation helper did not load. Reload the page and try again.', 'wacdmg-ai-content-assistant'));
                    }
                    const picked = id === 'translate-for' ? translationLangs.find((l) => l.code === opts.translationLang) : null;
                    const targetLang = picked ? { name: picked.name, code: picked.code } : { name: language, code: '' };
                    const state = guard.protect(contentHtml);
                    if (state.error) {
                        throw new Error(state.error);
                    }
                    const raw = await textRequest(guard.buildPrompt(state, targetLang.name, isProduct ? 'product description' : 'content'), 'translate');
                    const checked = guard.restore(raw, state);
                    if (!checked.ok) {
                        throw new Error(checked.error);
                    }
                    done({ value: checked.html, html: true, mode: 'translate', translationTarget: targetLang });
                    break;
                }
                case 'summarize':
                case 'excerpt': {
                    const d = await taskRequest('/generate-short-description', id === 'summarize' ? 'summarize' : 'short_description');
                    done({ value: d.short_description || '', html: false, ...checks(d) });
                    break;
                }
                case 'title':
                case 'title-prompt': {
                    const d = await taskRequest('/generate-description', id === 'title' ? 'title' : 'rewrite_title', id === 'title' ? {} : { instructions: opts.prompt });
                    done({ value: d.description || '', html: false, ...checks(d) });
                    break;
                }
                case 'purchase-note': {
                    const d = await taskRequest('/generate-description', 'purchase_note');
                    done({ value: d.description || '', html: false, ...checks(d) });
                    break;
                }
                case 'tags': {
                    const d = await taskRequest('/generate-tags', 'tags');
                    done({ items: d.tags || [] });
                    break;
                }
                case 'categories':
                case 'brands': {
                    const taxonomy = id === 'brands' ? 'product_brand' : (isProduct ? 'product_cat' : 'category');
                    const d = await taskRequest('/generate-categories', id, { taxonomy });
                    done({ items: d.categories || [], taxonomy: d.taxonomy || taxonomy });
                    break;
                }
                case 'attributes': {
                    const d = await taskRequest('/generate-attributes', 'attributes');
                    done({ attributes: d.attributes || [] });
                    break;
                }
                case 'seo': {
                    // One request returns the title, description and keyword.
                    const d = await taskRequest('/generate-seo-meta', 'seo');
                    done({
                        seo: { seo_title: d.seo_title || '', meta_description: d.meta_description || '', focus_keywords: d.focus_keywords || '' },
                        warning: d.failed && d.failed.length
                            ? __('Some fields could not be generated. Review the others, or retry.', 'wacdmg-ai-content-assistant')
                            : '',
                        seoStatus: null,
                        ...checks(d),
                    });
                    break;
                }
                case 'image': {
                    const response = await callWpApi('/generate-image', 'POST', {
                        prompt: opts.prompt,
                        save_to_library: true,
                        set_as_featured: false,
                        post_id: getPostId(),
                    }, { signal });
                    done({ image: response.data || {} });
                    break;
                }
                case 'gallery': {
                    const input = document.getElementById('product_image_gallery');
                    const ids = (input ? input.value : '').split(',').map((v) => parseInt(v, 10)).filter((v) => v > 0).slice(0, 10);
                    if (!ids.length) {
                        throw new Error(__('Add gallery images first.', 'wacdmg-ai-content-assistant'));
                    }
                    let filled = 0;
                    let skipped = 0;
                    for (const attachmentId of ids) {
                        // eslint-disable-next-line no-await-in-loop
                        const response = await callWpApi('/generate-alt-text', 'POST', {
                            attachment_id: attachmentId, context: title, skip_if_filled: true, save: true,
                        }, { signal });
                        if (response.success && !(response.data && response.data.skipped)) {
                            filled += 1;
                        } else {
                            skipped += 1;
                        }
                    }
                    setNotice({
                        target: 'gallery',
                        tone: 'success',
                        text: filled
                            ? sprintf(/* translators: 1: images given alt text, 2: images skipped because they already had alt text. */ __('Alt text saved for %1$d image(s). %2$d already had alt text and were not changed.', 'wacdmg-ai-content-assistant'), filled, skipped)
                            : __('All gallery images already have alt text. Nothing was changed.', 'wacdmg-ai-content-assistant'),
                    });
                    break;
                }
                default:
                    break;
            }
        } catch (err) {
            if (!isAbortError(err)) {
                fail(target, err, __('Generation failed.', 'wacdmg-ai-content-assistant'), () => generate(id, opts));
            }
        } finally {
            if (genSession.settle(signal)) {
                setLoading(null);
            }
        }
    };

    const cancel = () => {
        genSession.cancel();
        setLoading(null);
        setAnnounce(__('Cancelled.', 'wacdmg-ai-content-assistant'));
    };

    const retry = () => {
        if (lastRun.current) {
            generate(lastRun.current.id, lastRun.current.opts);
        }
    };

    const finish = (target, text, tone = 'success') => {
        setResult(null);
        setNotice({ target, text, tone });
        setAnnounce(text);
        if (target === 'seo' && tone === 'success') {
            setSeoDone(true);
        }
        refreshStatus();
    };

    // ------------------------------------------------------------ apply
    const prepareDescription = (r) => (r.mode === 'translate' ? sanitizeTranslation(r.value, r.source.content) : sanitizeAiHtml(r.value));

    const applyDescription = (mode) => {
        const r = result;
        const html = prepareDescription(r);
        const ok = mode === 'append'
            ? appendWpEditorContent('content', html, { prepared: true })
            : writeWpEditorContent('content', html, { prepared: true });
        if (!ok) {
            fail('description', { message: __('The description editor was not found on this screen.', 'wacdmg-ai-content-assistant') });
            return;
        }
        finish('description', mode === 'append'
            ? sprintf(
                /* translators: %s: "product" or "post". */
                __('Added below the current description. Update the %s to save it, or undo in the editor.', 'wacdmg-ai-content-assistant'), L.item)
            : sprintf(
                /* translators: %s: "product" or "post". */
                __('Description updated. Update the %s to save it, or undo in the editor.', 'wacdmg-ai-content-assistant'), L.item));
    };

    const saveToTranslation = async () => {
        const r = result;
        const postId = getPostId();
        if (!postId) {
            fail('description', { message: __('Save this item first.', 'wacdmg-ai-content-assistant') });
            return;
        }
        setBusy(true);
        try {
            const response = await callWpApi('/apply-translation', 'POST', { post_id: postId, lang: r.translationTarget.code, content: prepareDescription(r) });
            if (response.success) {
                finish('description', sprintf(/* translators: %s: language name. */ __('Saved to the %s translation. Its title and short description were not changed.', 'wacdmg-ai-content-assistant'), r.translationTarget.name));
            } else {
                fail('description', { message: (response.data && response.data.message) || __('No translation exists yet.', 'wacdmg-ai-content-assistant') });
            }
        } catch (err) {
            fail('description', err, __('The translation was not saved.', 'wacdmg-ai-content-assistant'));
        }
        setBusy(false);
    };

    const applyExcerpt = () => {
        if (writeWpEditorContent('excerpt', result.value)) {
            finish('excerpt', isProduct
                ? __('Short description updated. Update the product to save it.', 'wacdmg-ai-content-assistant')
                : __('Excerpt updated. Update the post to save it.', 'wacdmg-ai-content-assistant'));
        } else {
            fail('excerpt', { message: __('The short description editor was not found on this screen.', 'wacdmg-ai-content-assistant') });
        }
    };

    const applyTitle = () => {
        if (writePostTitle(result.value)) {
            finish('title', sprintf(
                /* translators: %s: "product" or "post". */
                __('Title updated. Update the %s to save it.', 'wacdmg-ai-content-assistant'), L.item));
        } else {
            fail('title', { message: __('The title field was not found on this screen.', 'wacdmg-ai-content-assistant') });
        }
    };

    const applyPurchaseNote = () => {
        const el = purchaseNoteField();
        if (!el) {
            fail('purchase_note', { message: __('The purchase note field (Advanced tab) was not found on this screen.', 'wacdmg-ai-content-assistant') });
            return;
        }
        el.value = String(result.value || '');
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        finish('purchase_note', __('Purchase note filled in on the Advanced tab. Update the product to save it.', 'wacdmg-ai-content-assistant'));
    };

    const applyTags = (selected) => {
        const taxonomy = isProduct ? 'product_tag' : 'post_tag';
        if (!writeTaxonomyTags(taxonomy, selected)) {
            fail('tags', { message: __('The tags box was not found on this screen.', 'wacdmg-ai-content-assistant') });
            return;
        }
        finish('tags', sprintf(
            /* translators: %d: number of tags. */
            _n('%d tag added. Existing tags were kept. Update to save.', '%d tags added. Existing tags were kept. Update to save.', selected.length, 'wacdmg-ai-content-assistant'), selected.length));
    };

    const applyTerms = async (selected) => {
        const r = result;
        const target = r.target;
        setBusy(true);
        try {
            const response = await callWpApi('/resolve-terms', 'POST', { taxonomy: r.taxonomy, names: selected, post_id: getPostId() });
            const d = response.data || {};
            const terms = Array.isArray(d.terms) ? d.terms : [];
            if (!terms.length) {
                fail(target, {
                    message: d.skipped && d.skipped.length
                        ? sprintf(/* translators: %s: comma-separated names. */ __('None of these exist yet, and you are not allowed to create new ones: %s', 'wacdmg-ai-content-assistant'), d.skipped.join(', '))
                        : __('Nothing to add.', 'wacdmg-ai-content-assistant'),
                });
            } else if (!addTaxonomyChecklistTerms(r.taxonomy, terms)) {
                fail(target, { message: __('The box for these terms was not found on this screen.', 'wacdmg-ai-content-assistant') });
            } else {
                const parts = [sprintf(
                    /* translators: %d: number of terms. */
                    _n('%d term ticked. Existing selections were kept. Update to save.', '%d terms ticked. Existing selections were kept. Update to save.', terms.length, 'wacdmg-ai-content-assistant'), terms.length)];
                if (d.created && d.created.length) {
                    parts.push(sprintf(/* translators: %s: comma-separated names. */ __('Created: %s.', 'wacdmg-ai-content-assistant'), d.created.join(', ')));
                }
                if (d.skipped && d.skipped.length) {
                    parts.push(sprintf(/* translators: %s: comma-separated names. */ __('Skipped (you cannot create new terms): %s.', 'wacdmg-ai-content-assistant'), d.skipped.join(', ')));
                }
                finish(target, parts.join(' '), d.skipped && d.skipped.length ? 'warning' : 'success');
            }
        } catch (err) {
            fail(target, err, __('The terms could not be added.', 'wacdmg-ai-content-assistant'));
        }
        setBusy(false);
    };

    const applyAttributes = (selectedKeys) => {
        const attrs = result.attributes.filter((a, i) => selectedKeys.indexOf(String(i)) !== -1);
        const res = writeProductAttributes(attrs);
        if (!res.written) {
            fail('attributes', {
                message: res.skipped.length
                    ? sprintf(/* translators: %s: comma-separated attribute names. */ __('These attributes already exist on the product and were not changed: %s', 'wacdmg-ai-content-assistant'), res.skipped.join(', '))
                    : __('The product attributes box was not found on this screen.', 'wacdmg-ai-content-assistant'),
            });
            return;
        }
        finish('attributes', res.skipped.length
            ? sprintf(/* translators: %s: comma-separated attribute names. */ __('Attributes added. Already present and not changed: %s. Update the product to save.', 'wacdmg-ai-content-assistant'), res.skipped.join(', '))
            : __('Attributes added on the Attributes tab. Update the product to save.', 'wacdmg-ai-content-assistant'));
    };

    const applySeo = async (selected) => {
        const postId = getPostId();
        if (!postId) {
            setResult((prev) => ({ ...prev, seoStatus: { tone: 'error', text: __('Save the item as a draft first, then apply.', 'wacdmg-ai-content-assistant') } }));
            return;
        }
        const payload = { post_id: postId };
        selected.forEach((k) => { payload[k] = String(result.seo[k] || '').trim(); });
        setBusy(true);
        try {
            const response = await callWpApi('/apply-seo-meta', 'POST', payload);
            const d = response.data || {};
            const names = {
                seo_title: __('SEO title', 'wacdmg-ai-content-assistant'),
                meta_description: __('meta description', 'wacdmg-ai-content-assistant'),
                focus_keywords: __('focus keyword', 'wacdmg-ai-content-assistant'),
            };
            const saved = (d.saved || []).map((k) => names[k] || k);
            const failed = (d.failed || []).map((k) => names[k] || k);
            const parts = [];
            if (saved.length) {
                parts.push(sprintf(/* translators: %s: comma-separated field names. */ __('Saved: %s.', 'wacdmg-ai-content-assistant'), saved.join(', ')));
            }
            if (failed.length) {
                parts.push(sprintf(/* translators: %s: comma-separated field names. */ __('Not saved: %s.', 'wacdmg-ai-content-assistant'), failed.join(', ')));
            }
            if (d.note) {
                parts.push(d.note);
            }
            const syncText = seoSyncNotice(syncSeoEditors(payload, d));
            if (syncText) {
                parts.push(syncText);
            }
            finish('seo', parts.join(' '), failed.length ? 'warning' : 'success');
        } catch (err) {
            setResult((prev) => ({ ...prev, seoStatus: { tone: 'error', text: describeApiError(err, __('The SEO values were not saved.', 'wacdmg-ai-content-assistant')).message } }));
        }
        setBusy(false);
    };

    // ------------------------------------------------------------ rendering
    const replaceConfirm = (readCurrent, snapshot, label) => () => {
        const current = readCurrent();
        if (current !== snapshot) {
            return sprintf(/* translators: %s: field name, e.g. "description". */ __('The %s was changed after this suggestion was requested. Replace it anyway?', 'wacdmg-ai-content-assistant'), label);
        }
        if (String(current).trim()) {
            return sprintf(/* translators: %s: field name, e.g. "description". */ __('Replace the current %s with this text? You can undo it in the editor (Ctrl+Z) or leave without saving.', 'wacdmg-ai-content-assistant'), label);
        }
        return null;
    };

    const insertConfirm = (readCurrent, label) => () => (String(readCurrent()).trim()
        ? sprintf(/* translators: %s: field name, e.g. "description". */ __('The %s is no longer empty. Replace it with this text?', 'wacdmg-ai-content-assistant'), label)
        : null);

    const renderResult = (r) => {
        const meta = metaLine(r.id === 'translate' || r.id === 'translate-for' ? '' : r.tone, r.translationTarget ? r.translationTarget.name : r.language);
        const discard = () => { setResult(null); setAnnounce(__('Suggestion discarded. Nothing was changed.', 'wacdmg-ai-content-assistant')); };
        const onChange = (value) => setResult((prev) => ({ ...prev, value }));
        const descriptionLabel = __('description', 'wacdmg-ai-content-assistant');

        switch (r.target) {
            case 'description': {
                const currentEmpty = !readContentText().trim();
                let applyActions;
                if (r.mode === 'translate' && r.translationTarget && r.translationTarget.code) {
                    applyActions = [
                        {
                            id: 'save-translation',
                            label: sprintf(/* translators: %s: language name. */ __('Save to %s translation', 'wacdmg-ai-content-assistant'), r.translationTarget.name),
                            primary: true,
                            confirm: sprintf(/* translators: %s: language name. */ __('Replace the description of the %s translation with this text? Its title and short description are not changed.', 'wacdmg-ai-content-assistant'), r.translationTarget.name),
                            onClick: saveToTranslation,
                            disabled: busy,
                        },
                    ];
                } else if (currentEmpty) {
                    applyActions = [{ id: 'insert', label: __('Insert', 'wacdmg-ai-content-assistant'), primary: true, confirm: insertConfirm(readContentText, descriptionLabel), onClick: () => applyDescription('replace') }];
                } else if (r.mode === 'new') {
                    applyActions = [
                        { id: 'append', label: __('Add below', 'wacdmg-ai-content-assistant'), primary: true, onClick: () => applyDescription('append') },
                        { id: 'replace', label: __('Replace', 'wacdmg-ai-content-assistant'), confirm: replaceConfirm(readContentHtml, r.source.content, descriptionLabel), onClick: () => applyDescription('replace') },
                    ];
                } else {
                    applyActions = [{
                        id: 'replace',
                        label: r.mode === 'translate' ? __('Replace with translation', 'wacdmg-ai-content-assistant') : __('Replace', 'wacdmg-ai-content-assistant'),
                        primary: true,
                        confirm: replaceConfirm(readContentHtml, r.source.content, descriptionLabel),
                        onClick: () => applyDescription('replace'),
                    }];
                }
                return (
                    <SuggestionReview
                        label={r.mode === 'translate'
                            ? sprintf(/* translators: %s: language name. */ __('Translation (%s)', 'wacdmg-ai-content-assistant'), r.translationTarget ? r.translationTarget.name : languageLabel(r.language))
                            : (r.templateName
                                ? sprintf(/* translators: %s: template name. */ __('Suggestion from “%s”', 'wacdmg-ai-content-assistant'), r.templateName)
                                : __('AI suggestion', 'wacdmg-ai-content-assistant'))}
                        meta={meta}
                        value={r.value}
                        onChange={onChange}
                        html
                        actions={applyActions}
                        onRetry={retry}
                        onDiscard={discard}
                        warnings={r.warnings}
                        limited={r.limited}
                        note={__('Nothing has been changed yet.', 'wacdmg-ai-content-assistant')}
                    />
                );
            }
            case 'excerpt': {
                const label = isProduct ? __('short description', 'wacdmg-ai-content-assistant') : __('excerpt', 'wacdmg-ai-content-assistant');
                const empty = !readExcerptText();
                return (
                    <SuggestionReview
                        label={__('AI suggestion', 'wacdmg-ai-content-assistant')}
                        meta={meta}
                        value={r.value}
                        onChange={onChange}
                        rows={4}
                        warnings={r.warnings}
                        limited={r.limited}
                        actions={[{
                            id: empty ? 'insert' : 'replace',
                            label: empty ? __('Insert', 'wacdmg-ai-content-assistant') : __('Replace', 'wacdmg-ai-content-assistant'),
                            primary: true,
                            confirm: empty ? insertConfirm(readExcerptText, label) : replaceConfirm(readExcerptText, r.source.excerpt, label),
                            onClick: applyExcerpt,
                        }]}
                        onRetry={retry}
                        onDiscard={discard}
                    />
                );
            }
            case 'title':
                return (
                    <SuggestionReview
                        label={__('Suggested title', 'wacdmg-ai-content-assistant')}
                        meta={meta}
                        value={r.value}
                        onChange={onChange}
                        rows={2}
                        warnings={r.warnings}
                        actions={[{
                            id: 'replace',
                            label: __('Use this title', 'wacdmg-ai-content-assistant'),
                            primary: true,
                            confirm: () => (readTitle() !== r.source.title
                                ? __('The title was changed after this suggestion was requested. Replace it anyway?', 'wacdmg-ai-content-assistant')
                                : null),
                            onClick: applyTitle,
                        }]}
                        onRetry={retry}
                        onDiscard={discard}
                    />
                );
            case 'purchase_note': {
                const label = __('purchase note', 'wacdmg-ai-content-assistant');
                const empty = !readPurchaseNote().trim();
                return (
                    <SuggestionReview
                        label={__('AI suggestion', 'wacdmg-ai-content-assistant')}
                        meta={meta}
                        value={r.value}
                        onChange={onChange}
                        rows={3}
                        warnings={r.warnings}
                        actions={[{
                            id: empty ? 'insert' : 'replace',
                            label: empty ? __('Insert', 'wacdmg-ai-content-assistant') : __('Replace', 'wacdmg-ai-content-assistant'),
                            primary: true,
                            confirm: empty ? insertConfirm(readPurchaseNote, label) : replaceConfirm(readPurchaseNote, r.source.purchaseNote, label),
                            onClick: applyPurchaseNote,
                        }]}
                        onRetry={retry}
                        onDiscard={discard}
                    />
                );
            }
            case 'tags':
                if (!r.items.length) {
                    return <Notice tone="warning" actions={<button type="button" className="button button-small" onClick={retry}>{__('Retry', 'wacdmg-ai-content-assistant')}</button>}><p>{__('No tags were suggested.', 'wacdmg-ai-content-assistant')}</p></Notice>;
                }
                return (
                    <ChoiceReview
                        label={__('Suggested tags', 'wacdmg-ai-content-assistant')}
                        meta={meta}
                        items={r.items.map((t) => ({ key: t, label: t }))}
                        applyLabel={__('Add selected tags', 'wacdmg-ai-content-assistant')}
                        onApply={applyTags}
                        onRetry={retry}
                        onDiscard={discard}
                        note={__('Existing tags are kept.', 'wacdmg-ai-content-assistant')}
                    />
                );
            case 'categories':
            case 'brands':
                if (!r.items.length) {
                    return <Notice tone="warning" actions={<button type="button" className="button button-small" onClick={retry}>{__('Retry', 'wacdmg-ai-content-assistant')}</button>}><p>{__('Nothing was suggested.', 'wacdmg-ai-content-assistant')}</p></Notice>;
                }
                return (
                    <ChoiceReview
                        label={r.target === 'brands' ? __('Suggested brands', 'wacdmg-ai-content-assistant') : __('Suggested categories', 'wacdmg-ai-content-assistant')}
                        meta={meta}
                        items={r.items.map((t) => ({ key: t, label: t }))}
                        applyLabel={r.target === 'brands' ? __('Add selected brands', 'wacdmg-ai-content-assistant') : __('Add selected categories', 'wacdmg-ai-content-assistant')}
                        onApply={applyTerms}
                        onRetry={retry}
                        onDiscard={discard}
                        busy={busy}
                        note={__('Existing selections are kept. New terms are created only if you are allowed to create them.', 'wacdmg-ai-content-assistant')}
                    />
                );
            case 'attributes':
                if (!r.attributes.length) {
                    return <Notice tone="warning" actions={<button type="button" className="button button-small" onClick={retry}>{__('Retry', 'wacdmg-ai-content-assistant')}</button>}><p>{__('No attributes were suggested.', 'wacdmg-ai-content-assistant')}</p></Notice>;
                }
                return (
                    <ChoiceReview
                        label={__('Suggested attributes', 'wacdmg-ai-content-assistant')}
                        meta={meta}
                        items={r.attributes.map((a, i) => ({ key: String(i), label: `${a.name}: ${a.value}` }))}
                        applyLabel={__('Add selected attributes', 'wacdmg-ai-content-assistant')}
                        onApply={applyAttributes}
                        onRetry={retry}
                        onDiscard={discard}
                        note={__('Attributes that already exist on the product are not changed.', 'wacdmg-ai-content-assistant')}
                    />
                );
            case 'seo':
                return (
                    <SeoReview
                        values={r.seo}
                        onChange={(seo) => setResult((prev) => ({ ...prev, seo }))}
                        onApply={applySeo}
                        onDiscard={discard}
                        onRetry={retry}
                        busy={busy}
                        meta={languageLabel(r.language)}
                        warning={r.warning}
                        warnings={r.warnings}
                        limited={r.limited}
                        status={r.seoStatus}
                    />
                );
            case 'image': {
                const img = r.image || {};
                return (
                    <section className="wacdmg-review" aria-label={__('Created image', 'wacdmg-ai-content-assistant')}>
                        {img.url && <img src={img.url} alt="" style={{ maxWidth: '320px', width: '100%', height: 'auto', display: 'block' }} />}
                        <p className="wacdmg-review-note" role="status">
                            {img.attachment_id
                                ? __('Saved to the Media Library. Set it as the product or featured image from the image box.', 'wacdmg-ai-content-assistant')
                                : (img.save_error || __('The image was not saved.', 'wacdmg-ai-content-assistant'))}
                        </p>
                        <div className="wacdmg-review-actions">
                            <button type="button" className="button" onClick={discard}>{__('Close', 'wacdmg-ai-content-assistant')}</button>
                        </div>
                    </section>
                );
            }
            default:
                return null;
        }
    };

    /** Everything shown for one target: compose, loading, error, result, notice. */
    const renderTarget = (target) => {
        const parts = [];
        if (compose && compose.action.target === target) {
            const a = compose.action;
            parts.push(
                <ComposePanel
                    key="compose"
                    title={a.title}
                    needsPrompt={!!a.needsPrompt}
                    promptLabel={a.promptLabel}
                    templates={a.templates ? templates : null}
                    translationLangs={a.translation ? translationLangs : null}
                    showTone={a.showTone !== false}
                    showLanguage={a.showLanguage !== false}
                    tone={prefs.current.tone}
                    language={prefs.current.language}
                    onGenerate={(opts) => generate(compose.id, opts)}
                    onCancel={() => setCompose(null)}
                />,
            );
        }
        if (loading && loading.target === target) {
            parts.push(<Loading key="loading" text={loading.label} onCancel={cancel} />);
        }
        if (error && error.target === target) {
            parts.push(<ErrorNotice key="error" error={error} onRetry={error.retry} />);
        }
        if (result && result.target === target && !loading) {
            parts.push(<React.Fragment key="result">{renderResult(result)}</React.Fragment>);
        }
        if (notice && notice.target === target) {
            parts.push(<Notice key="notice" tone={notice.tone || 'success'}><p>{notice.text}</p></Notice>);
        }
        return parts;
    };

    const busyAny = !!loading;
    const item = (id, extra = {}) => (isAvailable(id) ? { id, label: actions[id].title, hint: actions[id].hint, onSelect: () => open(id), ...extra } : null);
    const compact = (list) => list.filter(Boolean);

    // ------------------------------------------------------------ content status
    // Read live from the editor: missing, short (under the "thin" length), filled, and whether
    // the text differs from what was saved. Terms and SEO use the saved state from the server
    // when their boxes are not on the screen.
    const stateLabel = {
        missing: __('Missing', 'wacdmg-ai-content-assistant'),
        short: __('Short', 'wacdmg-ai-content-assistant'),
        ok: __('Filled', 'wacdmg-ai-content-assistant'),
    };
    const contentStatus = () => {
        const list = [];
        const desc = readContentText().trim();
        const descLen = charCount(desc);
        list.push({
            key: 'description',
            label: __('Description', 'wacdmg-ai-content-assistant'),
            state: !desc ? 'missing' : (descLen < thinChars ? 'short' : 'ok'),
            detail: desc && descLen < thinChars
                ? sprintf(/* translators: 1: characters in the description, 2: characters for a full description. */ __('%1$d of %2$d characters', 'wacdmg-ai-content-assistant'), descLen, thinChars)
                : '',
            unsaved: saved.current.content !== null && normText(readContentHtml()) !== saved.current.content,
            action: 'gen-desc',
        });
        const excerpt = readExcerptText();
        list.push({
            key: 'excerpt',
            label: __('Short description', 'wacdmg-ai-content-assistant'),
            state: excerpt ? 'ok' : 'missing',
            unsaved: saved.current.excerpt !== null && normText(readWpEditorContent('excerpt', 'html')) !== saved.current.excerpt,
            action: 'excerpt',
        });
        const tags = readTagCount();
        list.push({ key: 'tags', label: __('Tags', 'wacdmg-ai-content-assistant'), state: (tags === null ? gaps.indexOf('tags') !== -1 : tags === 0) ? 'missing' : 'ok', action: 'tags' });
        const cats = readCategoryCount();
        list.push({ key: 'categories', label: __('Categories', 'wacdmg-ai-content-assistant'), state: (cats === null ? gaps.indexOf('categories') !== -1 : cats === 0) ? 'missing' : 'ok', action: 'categories' });
        list.push({ key: 'seo', label: __('SEO title and description', 'wacdmg-ai-content-assistant'), state: !seoDone && gaps.indexOf('seo') !== -1 ? 'missing' : 'ok', action: 'seo' });
        return list;
    };
    const statusList = isProduct ? contentStatus() : [];
    const toFill = statusList.filter((f) => f.state !== 'ok');
    const unsavedAny = statusList.some((f) => f.unsaved);
    const statusMenu = isProduct ? (
        <span className="wacdmg-status-menu" onMouseEnter={refreshStatus} onFocusCapture={refreshStatus}>
            <Menu
                id="wacdmg-content-status"
                label={toFill.length
                    ? sprintf(/* translators: %d: number of product fields that are missing or short. */ _n('%d field to fill', '%d fields to fill', toFill.length, 'wacdmg-ai-content-assistant'), toFill.length)
                    : __('Content filled', 'wacdmg-ai-content-assistant')}
                icon={null}
                className={`button wacdmg-status-button ${toFill.length ? 'is-warning' : 'is-success'}`}
                disabled={busyAny}
                groups={[{
                    heading: unsavedAny ? __('Product content (unsaved changes)', 'wacdmg-ai-content-assistant') : __('Product content', 'wacdmg-ai-content-assistant'),
                    items: statusList
                        .slice()
                        .sort((a, b) => (a.state === 'ok') - (b.state === 'ok'))
                        .map((f) => ({
                            id: `status-${f.key}`,
                            label: f.label,
                            hint: [stateLabel[f.state], f.detail, f.unsaved ? __('unsaved changes', 'wacdmg-ai-content-assistant') : ''].filter(Boolean).join(' · '),
                            onSelect: () => open(f.action),
                            disabled: !isAvailable(f.action),
                        })),
                }]}
            />
        </span>
    ) : null;

    const descriptionMenu = [
        { items: compact([item('gen-desc'), item('improve'), item('improve-prompt'), item('translate'), item('translate-for'), item('summarize')]) },
        { items: compact([item('template'), item('prompt')]) },
    ];

    // Targets that have no anchor on this screen are listed here and reviewed under the main bar.
    const anchored = (key) => !!anchors[key];
    const moreMenu = [
        {
            heading: isProduct ? __('This product', 'wacdmg-ai-content-assistant') : __('This post', 'wacdmg-ai-content-assistant'),
            items: compact([
                item('title'),
                item('title-prompt'),
                item('excerpt'),
                item('tags'),
                item('categories'),
                item('brands'),
                item('attributes'),
                item('purchase-note'),
            ]),
        },
        {
            heading: __('SEO and images', 'wacdmg-ai-content-assistant'),
            items: compact([item('seo'), item('image'), item('gallery')]),
        },
    ];

    const mainTargets = ['description', 'title', 'seo', 'image']
        .concat(['excerpt', 'tags', 'categories', 'brands', 'attributes', 'purchase_note', 'gallery'].filter((k) => !anchored(k)));

    // Compact trigger shown inside an anchored host box.
    const anchorTrigger = (key) => {
        const isActive = (compose && compose.action.target === key) || (loading && loading.target === key) || (result && result.target === key);
        if (isActive) {
            return null;
        }
        if (key === 'excerpt') {
            return (
                <Menu
                    label={__('Write with AI', 'wacdmg-ai-content-assistant')}
                    className="button button-small is-compact"
                    disabled={busyAny}
                    groups={[{ items: compact([item('excerpt'), item('summarize')]) }]}
                />
            );
        }
        const map = { tags: 'tags', categories: 'categories', brands: 'brands', attributes: 'attributes', purchase_note: 'purchase-note', gallery: 'gallery' };
        const id = map[key];
        if (!isAvailable(id)) {
            return null;
        }
        return (
            <button type="button" className="button button-small wacdmg-ai-trigger is-compact" disabled={busyAny} onClick={() => open(id)} data-action={id}>
                <Icon name="sparkle" />
                {key === 'purchase_note' ? __('Write with AI', 'wacdmg-ai-content-assistant') : actions[id].title}
            </button>
        );
    };

    // In the editor toolbar (next to "Add Media") when that slot exists, else above the editor.
    const barMenus = (
        <>
            <Menu
                id="wacdmg-write-with-ai"
                label={__('Write with AI', 'wacdmg-ai-content-assistant')}
                groups={descriptionMenu}
                disabled={busyAny}
            />
            <Menu
                id="wacdmg-more-ai"
                label={__('More AI tools', 'wacdmg-ai-content-assistant')}
                icon={null}
                groups={moreMenu}
                disabled={busyAny}
            />
            {statusMenu}
        </>
    );

    return (
        <div className={`wacdmg-ui wacdmg-assistant${toolbarSlot ? ' is-in-toolbar' : ''}`}>
            {toolbarSlot
                ? ReactDOM.createPortal(barMenus, toolbarSlot)
                : <div className="wacdmg-assistant-bar" role="toolbar" aria-label={__('AI writing tools', 'wacdmg-ai-content-assistant')}>{barMenus}</div>}
            <div className="wacdmg-sr-only" aria-live="polite" aria-atomic="true">{announce}</div>
            {mainTargets.map((t) => <React.Fragment key={t}>{renderTarget(t)}</React.Fragment>)}
            {Object.keys(anchors).map((key) => (anchors[key]
                ? ReactDOM.createPortal(
                    <div className="wacdmg-field-ai">
                        {anchorTrigger(key)}
                        {renderTarget(key)}
                    </div>,
                    anchors[key],
                    key,
                )
                : null))}
        </div>
    );
};

export default DescriptionGenerator;
