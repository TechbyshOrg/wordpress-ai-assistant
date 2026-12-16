/**
 * AI Product Assistant — Gutenberg document panel for WooCommerce products.
 *
 * Every generation first shows a review box. Nothing in the editor or the database changes until
 * the user clicks an explicit action (Replace, Add below, Add tags, Apply...). Editor changes go
 * through the editor stores, so they are undoable and saved with the post.
 */
import { registerPlugin } from '@wordpress/plugins';
import { useState, useRef, useEffect } from '@wordpress/element';
import { useSelect, useDispatch } from '@wordpress/data';
import { Button, Dropdown, MenuGroup, MenuItem, SelectControl, TextareaControl, TextControl, CheckboxControl } from '@wordpress/components';
import { __, _n, sprintf } from '@wordpress/i18n';
import { callWpApi } from '../utils/callWpApi';
import { getToneOptions, getDefaultTone, getLanguageOptions, getDefaultLanguage, languageLabel } from '../utils/variables';
import { errorNotice, PanelNotice, SuggestionBox, ReviewHints, useConfirm } from './blockUi';
import { syncSeoEditors, seoSyncNotice } from '../utils/seoEditorSync';
import { createGenerationSession, isAbortError } from '../utils/generationRequest';
import { getPluginDocumentSettingPanel } from '../utils/documentPanel';
import { sanitizeAiHtml, sanitizeTranslation, htmlToText } from '../utils/sanitizeHtml';

const PluginDocumentSettingPanel = getPluginDocumentSettingPanel();

const TERM_LABELS = {
    tags: {
        taxonomy: 'product_tag',
        heading: () => __('Suggested tags', 'wacdmg-ai-content-assistant'),
        add: () => __('Add tags', 'wacdmg-ai-content-assistant'),
    },
    categories: {
        taxonomy: 'product_cat',
        heading: () => __('Suggested categories', 'wacdmg-ai-content-assistant'),
        add: () => __('Add categories', 'wacdmg-ai-content-assistant'),
    },
    brands: {
        taxonomy: 'product_brand',
        heading: () => __('Suggested brands', 'wacdmg-ai-content-assistant'),
        add: () => __('Add brands', 'wacdmg-ai-content-assistant'),
    },
};

const gapName = (gap) => ({
    description: __('description', 'wacdmg-ai-content-assistant'),
    excerpt: __('short description', 'wacdmg-ai-content-assistant'),
    tags: __('tags', 'wacdmg-ai-content-assistant'),
    categories: __('categories', 'wacdmg-ai-content-assistant'),
    seo: __('SEO meta', 'wacdmg-ai-content-assistant'),
}[gap] || gap);

function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(String(text)).catch(() => {});
    }
}

function stripHtml(html) {
    return htmlToText(html);
}

// Convert reviewed HTML into blocks. Serialized block markup keeps its blocks; plain HTML is converted.
// For a translation, source is the content it was made from: its own block comments and markup are
// kept (sanitizeTranslation re-checks that), so blocks keep their types and attributes.
function htmlToBlocks(rawHtml, source = null) {
    const html = source !== null ? sanitizeTranslation(rawHtml, source) : sanitizeAiHtml(rawHtml);
    const blocksApi = window.wp && window.wp.blocks;
    if (!blocksApi) {
        return [];
    }
    if (html.indexOf('<!-- wp:') !== -1 && typeof blocksApi.parse === 'function') {
        return blocksApi.parse(html);
    }
    const blocks = blocksApi.rawHandler({ HTML: html });
    return blocks.length ? blocks : blocksApi.rawHandler({ HTML: `<p>${html}</p>` });
}

// Classic product-data meta box helpers (the WooCommerce meta box is submitted with the post).
function findPurchaseNoteField() {
    return document.getElementById('_purchase_note') || document.querySelector('textarea[name="_purchase_note"]');
}

function appendAttributeRows(pairs) {
    const wrap = document.querySelector('#product_attributes .product_attributes') || document.getElementById('product_attributes');
    const $ = typeof window.jQuery === 'function' ? window.jQuery : null;
    const result = { available: !!(wrap && $), written: [], skipped: [] };
    if (!result.available) {
        return result;
    }
    const existing = Array.prototype.map.call(
        wrap.querySelectorAll('input[name^="attribute_names["]'),
        (input) => String(input.value || '').trim().toLowerCase()
    );
    // Global attributes are stored as pa_slug; match their visible labels too (same as the classic editor).
    const labels = Array.prototype.map.call(
        wrap.querySelectorAll('.woocommerce_attribute h3 strong.attribute_name, .woocommerce_attribute h3 strong'),
        (el) => String(el.textContent || '').trim().toLowerCase()
    );
    pairs.forEach((row) => {
        const key = String(row.name).trim().toLowerCase();
        if (existing.indexOf(key) !== -1 || existing.indexOf('pa_' + key.replace(/\s+/g, '-')) !== -1 || labels.indexOf(key) !== -1) {
            result.skipped.push(row.name);
            return;
        }
        existing.push(key);
        const index = wrap.querySelectorAll('.woocommerce_attribute').length;
        const safeName = String(row.name).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '');
        const safeValue = String(row.value).replace(/&/g, '&amp;').replace(/</g, '&lt;');
        $(wrap).append('<div class="woocommerce_attribute wc-metabox closed">'
            + '<h3><input type="hidden" name="attribute_names[' + index + ']" value="' + safeName + '">'
            + '<input type="hidden" name="attribute_position[' + index + ']" value="' + index + '">'
            + '<input type="hidden" name="attribute_visibility[' + index + ']" value="1">'
            + '<input type="hidden" name="attribute_variation[' + index + ']" value="0">'
            + '<input type="hidden" name="attribute_taxonomy[' + index + ']" value="">'
            + '<strong>' + safeName + '</strong></h3>'
            + '<div class="woocommerce_attribute_data wc-metabox-content" style="display:block">'
            + '<table class="widefat"><tr><td><textarea name="attribute_values[' + index + ']">' + safeValue + '</textarea></td></tr></table>'
            + '</div></div>');
        result.written.push(row.name);
    });
    return result;
}

const ProductAiPanel = () => {
    const [loading, setLoading] = useState(false);
    const [notice, setNotice] = useState({ text: '', status: '' });
    const [tone, setTone] = useState(getDefaultTone());
    const [language, setLanguage] = useState(getDefaultLanguage());
    const [templates, setTemplates] = useState([]);
    const [selectedTemplate, setSelectedTemplate] = useState('');
    const [gaps, setGaps] = useState([]);
    const [emptyGalleryAlts, setEmptyGalleryAlts] = useState([]);
    const [translationLang, setTranslationLang] = useState('');
    // The result waiting for review: { kind, value, ... }.
    const [pending, setPending] = useState(null);
    const genSession = useRef(createGenerationSession()).current;
    const [confirmNode, ask] = useConfirm();
    // The last generation, for Retry, and the description it was made from, to detect later edits.
    const lastRunRef = useRef(null);
    const baseRef = useRef('');
    const hasBrands = !!window.wacdmgAdmin?.hasBrands;
    const translationLangs = Array.isArray(window.wacdmgAdmin?.translationLangs) ? window.wacdmgAdmin.translationLangs : [];

    const postType = useSelect(select => select('core/editor').getCurrentPostType());
    const postId = useSelect(select => select('core/editor').getCurrentPostId());
    const title = useSelect(select => select('core/editor').getEditedPostAttribute('title') || '');
    const content = useSelect(select => select('core/editor').getEditedPostAttribute('content') || '');
    const excerpt = useSelect(select => select('core/editor').getEditedPostAttribute('excerpt') || '');
    const { editPost, resetEditorBlocks } = useDispatch('core/editor');
    const { insertBlocks } = useDispatch('core/block-editor');

    useEffect(() => {
        callWpApi('/get-templates', 'GET')
            .then(res => {
                if (res.success && Array.isArray(res.data)) {
                    setTemplates(res.data.filter(t => !t.type || t.type === 'product' || t.type === 'general'));
                }
            })
            .catch(() => {});
    }, []);

    useEffect(() => {
        if (!postId || postType !== 'product') {
            return;
        }
        callWpApi('/product-content-status?post_id=' + postId, 'GET')
            .then(res => {
                if (res.success && Array.isArray(res.data.gaps)) {
                    setGaps(res.data.gaps);
                }
                if (res.success && Array.isArray(res.data.empty_gallery_alts)) {
                    setEmptyGalleryAlts(res.data.empty_gallery_alts);
                }
            })
            .catch(() => {});
    }, [postId, postType]);

    if (postType !== 'product' || !PluginDocumentSettingPanel) {
        return null;
    }

    const contentText = stripHtml(content);
    const done = (text) => { setPending(null); setNotice({ text, status: 'success' }); };
    const fail = (text) => setNotice({ text, status: 'error' });

    const run = async (request, needsTitle = true) => {
        lastRunRef.current = () => run(request, needsTitle);
        baseRef.current = content;
        if (needsTitle && !title) {
            fail(__('Please add a product title first.', 'wacdmg-ai-content-assistant'));
            return;
        }
        setLoading(true);
        setNotice({ text: '', status: '' });
        setPending(null);
        const signal = genSession.start();
        try {
            await request(signal);
        } catch (error) {
            if (!isAbortError(error)) {
                setNotice(errorNotice(error, __('Generation failed.', 'wacdmg-ai-content-assistant')));
            }
        } finally {
            if (genSession.settle(signal)) {
                setLoading(false);
            }
        }
    };

    // The server builds the prompt from the product's saved details plus these unsaved editor
    // values; only the task and options are sent from here.
    const taskRequest = async (signal, route, task, extra = {}) => {
        const response = await callWpApi(route, 'POST', {
            task,
            post_id: postId,
            post_type: 'product',
            draft: { title, content, excerpt },
            tone,
            language,
            ...extra,
        }, { signal });
        if (!response.success) {
            throw new Error(response.data?.message || __('Generation failed.', 'wacdmg-ai-content-assistant'));
        }
        return response.data || {};
    };
    const checks = (d) => ({ warnings: Array.isArray(d.warnings) ? d.warnings : [], limited: !!d.limited });
    const thinChars = Number(window.wacdmgAdmin?.thinChars) || 160;

    // ---------------------------------------------------------------------
    // Apply actions (only called from the review box)
    // ---------------------------------------------------------------------

    const replaceDescription = (html, source = null, confirmed = false) => {
        if (!confirmed && content !== baseRef.current) {
            ask(__('The description was edited after this suggestion was requested. Replace it anyway?', 'wacdmg-ai-content-assistant'), () => replaceDescription(html, source, true), { confirmLabel: __('Replace', 'wacdmg-ai-content-assistant') });
            return;
        }
        if (!confirmed && contentText.trim()) {
            ask(__('Replace the whole product description with this text? You can undo it with Ctrl+Z.', 'wacdmg-ai-content-assistant'), () => replaceDescription(html, source, true), { confirmLabel: __('Replace', 'wacdmg-ai-content-assistant') });
            return;
        }
        const blocks = htmlToBlocks(html, source);
        if (!blocks.length) {
            fail(__('The text could not be converted to blocks. Nothing was changed.', 'wacdmg-ai-content-assistant'));
            return;
        }
        resetEditorBlocks(blocks);
        done(__('Description replaced. Undo with Ctrl+Z, or save the product to keep it.', 'wacdmg-ai-content-assistant'));
    };

    const appendDescription = (html) => {
        const blocks = htmlToBlocks(html);
        if (!blocks.length) {
            fail(__('The text could not be converted to blocks. Nothing was changed.', 'wacdmg-ai-content-assistant'));
            return;
        }
        insertBlocks(blocks);
        done(__('Added below the current description. Your existing blocks were kept.', 'wacdmg-ai-content-assistant'));
    };

    const applyExcerpt = (text, confirmed = false) => {
        if (!confirmed && stripHtml(excerpt).trim()) {
            ask(__('Replace the current short description?', 'wacdmg-ai-content-assistant'), () => applyExcerpt(text, true), { confirmLabel: __('Replace', 'wacdmg-ai-content-assistant') });
            return;
        }
        editPost({ excerpt: stripHtml(text).trim() });
        done(__('Short description updated. Save the product to keep it.', 'wacdmg-ai-content-assistant'));
    };

    const applyTerms = async (kind, names) => {
        const cfg = TERM_LABELS[kind];
        setLoading(true);
        try {
            const response = await callWpApi('/resolve-terms', 'POST', { taxonomy: cfg.taxonomy, names, post_id: postId });
            const d = response.data || {};
            const ids = Array.isArray(d.term_ids) ? d.term_ids : [];
            if (!ids.length) {
                fail(d.skipped && d.skipped.length
                    ? sprintf(/* translators: %s: comma-separated term names. */ __('These terms do not exist and you cannot create new ones: %s', 'wacdmg-ai-content-assistant'), d.skipped.join(', '))
                    : __('Nothing to add.', 'wacdmg-ai-content-assistant'));
                return;
            }
            const restBase = d.rest_base || cfg.taxonomy;
            const current = window.wp.data.select('core/editor').getEditedPostAttribute(restBase) || [];
            const merged = Array.from(new Set([...current.map(Number), ...ids.map(Number)]));
            editPost({ [restBase]: merged });
            let text = sprintf(/* translators: %s: comma-separated term names. */ __('Added: %s. Existing terms were kept. Save the product to keep them.', 'wacdmg-ai-content-assistant'), (d.terms || []).map(t => t.name).join(', '));
            if (d.created && d.created.length) {
                text += ' ' + sprintf(/* translators: %s: comma-separated term names. */ __('New terms created: %s.', 'wacdmg-ai-content-assistant'), d.created.join(', '));
            }
            if (d.skipped && d.skipped.length) {
                text += ' ' + sprintf(/* translators: %s: comma-separated term names. */ __('Skipped (cannot create): %s.', 'wacdmg-ai-content-assistant'), d.skipped.join(', '));
            }
            done(text);
        } catch (error) {
            setNotice(errorNotice(error, __('Could not add the terms.', 'wacdmg-ai-content-assistant')));
        } finally {
            setLoading(false);
        }
    };

    const applyAttributes = async (pairs, confirmed = false) => {
        const dom = appendAttributeRows(pairs);
        if (dom.available) {
            if (!dom.written.length) {
                fail(sprintf(/* translators: %s: comma-separated attribute names. */ __('These attributes already exist and were not changed: %s', 'wacdmg-ai-content-assistant'), dom.skipped.join(', ')));
                return;
            }
            done(sprintf(/* translators: %s: comma-separated attribute names. */ __('Attributes added to the Product data box: %s. Save the product to keep them.', 'wacdmg-ai-content-assistant'), dom.written.join(', ')));
            return;
        }
        // No product data box on this screen: save directly, after confirmation. Existing attributes are never changed.
        if (!confirmed) {
            ask(__('The Product data box is not on this screen, so the attributes will be saved to the product now. Existing attributes are not changed. Continue?', 'wacdmg-ai-content-assistant'), () => applyAttributes(pairs, true), { confirmLabel: __('Save attributes', 'wacdmg-ai-content-assistant') });
            return;
        }
        setLoading(true);
        try {
            const response = await callWpApi('/generate-attributes', 'POST', { attributes: pairs, apply: true, post_id: postId });
            if (response.data && response.data.applied) {
                done(__('Attributes saved to the product.', 'wacdmg-ai-content-assistant'));
            } else {
                fail(__('The attributes could not be saved.', 'wacdmg-ai-content-assistant'));
            }
        } catch (error) {
            setNotice(errorNotice(error, __('The attributes could not be saved.', 'wacdmg-ai-content-assistant')));
        } finally {
            setLoading(false);
        }
    };

    const applyPurchaseNote = async (note, confirmed = false) => {
        const field = findPurchaseNoteField();
        if (field) {
            if (!confirmed && field.value.trim()) {
                ask(__('Replace the existing purchase note?', 'wacdmg-ai-content-assistant'), () => applyPurchaseNote(note, true), { confirmLabel: __('Replace', 'wacdmg-ai-content-assistant') });
                return;
            }
            field.value = note;
            field.dispatchEvent(new Event('input', { bubbles: true }));
            field.dispatchEvent(new Event('change', { bubbles: true }));
            done(__('Purchase note filled in (Product data → Advanced). Save the product to keep it.', 'wacdmg-ai-content-assistant'));
            return;
        }
        if (!confirmed) {
            ask(__('The purchase note field is not on this screen, so the note will be saved to the product now. Continue?', 'wacdmg-ai-content-assistant'), () => applyPurchaseNote(note, true), { confirmLabel: __('Save note', 'wacdmg-ai-content-assistant') });
            return;
        }
        setLoading(true);
        try {
            const response = await callWpApi('/apply-product-content', 'POST', { post_id: postId, purchase_note: note });
            const kept = response.data && Array.isArray(response.data.kept) && response.data.kept.indexOf('purchase_note') !== -1;
            if (kept) {
                fail(__('The product already has a purchase note, so it was not replaced.', 'wacdmg-ai-content-assistant'));
            } else {
                done(__('Purchase note saved.', 'wacdmg-ai-content-assistant'));
            }
        } catch (error) {
            setNotice(errorNotice(error, __('Could not save the purchase note.', 'wacdmg-ai-content-assistant')));
        } finally {
            setLoading(false);
        }
    };

    const applySeo = async (seo, include = {}) => {
        const payload = { post_id: postId };
        ['seo_title', 'meta_description', 'focus_keywords'].forEach((k) => {
            if (include[k] !== false && (seo[k] || '').trim()) {
                payload[k] = seo[k].trim();
            }
        });
        setLoading(true);
        try {
            const response = await callWpApi('/apply-seo-meta', 'POST', payload);
            const d = response.data || {};
            const names = {
                seo_title: __('SEO title', 'wacdmg-ai-content-assistant'),
                meta_description: __('meta description', 'wacdmg-ai-content-assistant'),
                focus_keywords: __('focus keyword', 'wacdmg-ai-content-assistant'),
            };
            const list = (keys) => keys.map((k) => names[k] || k).join(', ');
            let text = sprintf(/* translators: %s: comma-separated field names. */ __('SEO meta saved: %s.', 'wacdmg-ai-content-assistant'), list(d.saved || []));
            if (d.failed && d.failed.length) {
                text += ' ' + sprintf(/* translators: %s: comma-separated field names. */ __('Not saved: %s.', 'wacdmg-ai-content-assistant'), list(d.failed));
            }
            if (d.note) {
                text += ' ' + d.note;
            }
            const syncText = seoSyncNotice(syncSeoEditors(payload, d));
            if (syncText) {
                text += ' ' + syncText;
            }
            if (d.failed && d.failed.length) {
                fail(text);
            } else {
                done(text);
            }
        } catch (error) {
            setNotice(errorNotice(error, __('Could not apply the SEO meta.', 'wacdmg-ai-content-assistant')));
        } finally {
            setLoading(false);
        }
    };

    const saveTranslation = async (html, target, source, confirmed = false) => {
        if (!confirmed) {
            ask(
                sprintf(/* translators: %s: language name. */ __('Replace the description of the %s translation with this text? Its title and short description are not changed.', 'wacdmg-ai-content-assistant'), target.name),
                () => saveTranslation(html, target, source, true),
                { confirmLabel: __('Save to translation', 'wacdmg-ai-content-assistant') }
            );
            return;
        }
        setLoading(true);
        try {
            const response = await callWpApi('/apply-translation', 'POST', {
                post_id: postId,
                lang: target.code,
                content: sanitizeTranslation(html, source),
            });
            if (!response.success) {
                throw new Error(response.data?.message || __('No translation exists.', 'wacdmg-ai-content-assistant'));
            }
            done(sprintf(/* translators: %s: language name. */ __('Saved to the %s translation.', 'wacdmg-ai-content-assistant'), target.name));
        } catch (error) {
            setNotice(errorNotice(error, __('Could not save the translation.', 'wacdmg-ai-content-assistant')));
        } finally {
            setLoading(false);
        }
    };

    const translate = (forTranslation) => run(async (signal) => {
        const guard = window.wacdmgTranslationGuard;
        if (!guard) {
            throw new Error(__('The translation helper did not load. Reload the editor.', 'wacdmg-ai-content-assistant'));
        }
        const picked = forTranslation ? translationLangs.find(l => l.code === translationLang) : null;
        const target = picked ? { name: picked.name, code: picked.code } : { name: language, code: '' };
        const state = guard.protect(content);
        if (state.error) {
            throw new Error(state.error);
        }
        // Translation keeps the client-built guard prompt (placeholders protect blocks and markup).
        const response = await callWpApi('/generate-description', 'POST', { prompt: guard.buildPrompt(state, target.name, 'product description'), method: 'translate', tone, language }, { signal });
        if (!response.success) {
            throw new Error(response.data?.message || __('Generation failed.', 'wacdmg-ai-content-assistant'));
        }
        const output = response.data.description || '';
        const restored = guard.restore(output, state);
        if (!restored.ok) {
            throw new Error(restored.error);
        }
        setPending({ kind: 'translation', value: restored.html, target, source: content });
    }, false);

    // ---------------------------------------------------------------------
    // Review box
    // ---------------------------------------------------------------------

    const renderReview = () => {
        if (!pending) {
            return null;
        }
        const update = (value) => setPending({ ...pending, value });
        // Term and attribute lists are edited as raw text and parsed only on apply, so typing a
        // comma, colon or new line is not undone by a re-parse after every keystroke.
        const parseTerms = (text) => text.split(',').map(s => s.trim()).filter(Boolean);
        const parseAttributes = (text) => text.split('\n').map((line) => {
            const i = line.indexOf(':');
            return i > 0 ? { name: line.slice(0, i).trim(), value: line.slice(i + 1).trim() } : null;
        }).filter(a => a && a.name && a.value);
        const setRaw = (text) => setPending({ ...pending, raw: text });
        const discard = () => { setPending(null); setNotice({ text: '', status: '' }); };
        const retry = { label: __('Retry', 'wacdmg-ai-content-assistant'), onClick: () => lastRunRef.current && lastRunRef.current() };

        if (pending.kind === 'description') {
            const populated = contentText.trim() !== '';
            return (
                <SuggestionBox
                    label={__('Suggested description', 'wacdmg-ai-content-assistant')}
                    value={pending.value}
                    onChange={update}
                    onDiscard={discard}
                    actions={populated ? [
                        { label: __('Add below', 'wacdmg-ai-content-assistant'), primary: true, onClick: () => appendDescription(pending.value) },
                        { label: __('Replace', 'wacdmg-ai-content-assistant'), onClick: () => replaceDescription(pending.value) },
                        retry,
                    ] : [
                        { label: __('Insert', 'wacdmg-ai-content-assistant'), primary: true, onClick: () => replaceDescription(pending.value) },
                        retry,
                    ]}
                />
            );
        }
        if (pending.kind === 'translation') {
            return (
                <SuggestionBox
                    label={sprintf(/* translators: %s: language name. */ __('Translation (%s)', 'wacdmg-ai-content-assistant'), pending.target.name)}
                    value={pending.value}
                    onChange={update}
                    onDiscard={discard}
                    actions={[
                        pending.target.code
                            ? { label: sprintf(/* translators: %s: language name. */ __('Save to %s translation', 'wacdmg-ai-content-assistant'), pending.target.name), primary: true, onClick: () => saveTranslation(pending.value, pending.target, pending.source) }
                            : { label: __('Replace with translation', 'wacdmg-ai-content-assistant'), primary: true, onClick: () => replaceDescription(pending.value, pending.source) },
                        pending.target.code ? { label: __('Replace with translation', 'wacdmg-ai-content-assistant'), onClick: () => replaceDescription(pending.value, pending.source) } : null,
                        { label: __('Copy', 'wacdmg-ai-content-assistant'), onClick: () => { copyToClipboard(pending.value); setNotice({ text: __('Copied to the clipboard.', 'wacdmg-ai-content-assistant'), status: 'success' }); } },
                        retry,
                    ]}
                />
            );
        }
        if (pending.kind === 'title' || pending.kind === 'excerpt' || pending.kind === 'purchase_note') {
            const labels = {
                title: [__('Suggested title', 'wacdmg-ai-content-assistant'), __('Replace title', 'wacdmg-ai-content-assistant')],
                excerpt: [__('Suggested short description', 'wacdmg-ai-content-assistant'), stripHtml(excerpt).trim() ? __('Replace', 'wacdmg-ai-content-assistant') : __('Insert', 'wacdmg-ai-content-assistant')],
                purchase_note: [__('Suggested purchase note', 'wacdmg-ai-content-assistant'), __('Use as purchase note', 'wacdmg-ai-content-assistant')],
            }[pending.kind];
            const apply = () => {
                if (pending.kind === 'title') {
                    editPost({ title: pending.value.trim() });
                    done(__('Title updated. Undo with Ctrl+Z, or save the product to keep it.', 'wacdmg-ai-content-assistant'));
                } else if (pending.kind === 'excerpt') {
                    applyExcerpt(pending.value);
                } else {
                    applyPurchaseNote(pending.value.trim());
                }
            };
            return (
                <SuggestionBox
                    label={labels[0]}
                    value={pending.value}
                    html={false}
                    onChange={update}
                    onDiscard={discard}
                    actions={[
                        { label: labels[1], primary: true, onClick: apply, disabled: !pending.value.trim() },
                        retry,
                    ]}
                />
            );
        }
        if (TERM_LABELS[pending.kind]) {
            const cfgTerm = TERM_LABELS[pending.kind];
            const raw = typeof pending.raw === 'string' ? pending.raw : pending.value.join(', ');
            return (
                <div className="wacdmg-scope wacdmg-review wacdmg-block-review" role="group" aria-label={cfgTerm.heading()}>
                    <div className="wacdmg-review-head"><span className="wacdmg-review-label">{cfgTerm.heading()}</span></div>
                    <TextControl
                        label={__('Separated by commas', 'wacdmg-ai-content-assistant')}
                        value={raw}
                        onChange={setRaw}
                    />
                    <div className="wacdmg-review-actions">
                        <Button variant="primary" disabled={loading || !parseTerms(raw).length} onClick={() => applyTerms(pending.kind, parseTerms(raw))}>
                            {cfgTerm.add()}
                        </Button>
                        <Button variant="secondary" disabled={loading} onClick={retry.onClick}>{retry.label}</Button>
                        <Button variant="tertiary" onClick={discard}>{__('Discard', 'wacdmg-ai-content-assistant')}</Button>
                    </div>
                    <p className="wacdmg-review-note">{__('Existing terms are kept. Nothing has been changed yet.', 'wacdmg-ai-content-assistant')}</p>
                </div>
            );
        }
        if (pending.kind === 'attributes') {
            const raw = typeof pending.raw === 'string' ? pending.raw : pending.value.map(a => `${a.name}: ${a.value}`).join('\n');
            return (
                <div className="wacdmg-scope wacdmg-review wacdmg-block-review" role="group" aria-label={__('Suggested attributes', 'wacdmg-ai-content-assistant')}>
                    <div className="wacdmg-review-head"><span className="wacdmg-review-label">{__('Suggested attributes', 'wacdmg-ai-content-assistant')}</span></div>
                    <TextareaControl
                        label={__('One per line: Name: value | value', 'wacdmg-ai-content-assistant')}
                        value={raw}
                        onChange={setRaw}
                        rows={4}
                    />
                    <div className="wacdmg-review-actions">
                        <Button variant="primary" disabled={loading || !parseAttributes(raw).length} onClick={() => applyAttributes(parseAttributes(raw))}>
                            {__('Add attributes', 'wacdmg-ai-content-assistant')}
                        </Button>
                        <Button variant="secondary" disabled={loading} onClick={retry.onClick}>{retry.label}</Button>
                        <Button variant="tertiary" onClick={discard}>{__('Discard', 'wacdmg-ai-content-assistant')}</Button>
                    </div>
                    <p className="wacdmg-review-note">{__('Existing attributes are not changed. Nothing has been changed yet.', 'wacdmg-ai-content-assistant')}</p>
                </div>
            );
        }
        if (pending.kind === 'seo') {
            const seo = pending.value;
            const include = pending.include || { seo_title: !!seo.seo_title, meta_description: !!seo.meta_description, focus_keywords: !!seo.focus_keywords };
            const set = (k) => (v) => update({ ...seo, [k]: v });
            const toggle = (k) => (v) => setPending({ ...pending, include: { ...include, [k]: v } });
            const any = ['seo_title', 'meta_description', 'focus_keywords'].some((k) => include[k] && (seo[k] || '').trim());
            return (
                <div className="wacdmg-scope wacdmg-review wacdmg-block-review" role="group" aria-label={__('SEO suggestions', 'wacdmg-ai-content-assistant')}>
                    <div className="wacdmg-review-head"><span className="wacdmg-review-label">{__('SEO suggestions', 'wacdmg-ai-content-assistant')}</span></div>
                    {pending.failed && pending.failed.length > 0 && (
                        <p className="wacdmg-review-meta">{__('Some fields could not be generated. Review the others, or retry.', 'wacdmg-ai-content-assistant')}</p>
                    )}
                    <CheckboxControl label={__('Include SEO title', 'wacdmg-ai-content-assistant')} checked={!!include.seo_title} onChange={toggle('seo_title')} />
                    <TextControl
                        label={__('SEO title', 'wacdmg-ai-content-assistant')}
                        help={sprintf(/* translators: %d: number of characters. */ __('%d characters. About 60 or fewer is best.', 'wacdmg-ai-content-assistant'), (seo.seo_title || '').length)}
                        value={seo.seo_title}
                        onChange={set('seo_title')}
                        disabled={!include.seo_title}
                    />
                    <CheckboxControl label={__('Include meta description', 'wacdmg-ai-content-assistant')} checked={!!include.meta_description} onChange={toggle('meta_description')} />
                    <TextareaControl
                        label={__('Meta description', 'wacdmg-ai-content-assistant')}
                        help={sprintf(/* translators: %d: number of characters. */ __('%d characters. About 120 to 160 is best.', 'wacdmg-ai-content-assistant'), (seo.meta_description || '').length)}
                        value={seo.meta_description}
                        onChange={set('meta_description')}
                        rows={3}
                        disabled={!include.meta_description}
                    />
                    <CheckboxControl label={__('Include focus keyword', 'wacdmg-ai-content-assistant')} checked={!!include.focus_keywords} onChange={toggle('focus_keywords')} />
                    <TextControl label={__('Focus keyword', 'wacdmg-ai-content-assistant')} value={seo.focus_keywords} onChange={set('focus_keywords')} disabled={!include.focus_keywords} />
                    <div className="wacdmg-review-actions">
                        <Button variant="primary" disabled={loading || !any} onClick={() => applySeo(seo, include)}>
                            {__('Apply selected', 'wacdmg-ai-content-assistant')}
                        </Button>
                        <Button variant="secondary" disabled={loading} onClick={retry.onClick}>{retry.label}</Button>
                        <Button variant="tertiary" onClick={discard}>{__('Discard', 'wacdmg-ai-content-assistant')}</Button>
                    </div>
                    <p className="wacdmg-review-note">{__('Apply saves the selected values to your SEO plugin right away.', 'wacdmg-ai-content-assistant')}</p>
                </div>
            );
        }
        return null;
    };

    const fillGalleryAlts = () => run(async (signal) => {
        let filled = 0;
        for (const attachmentId of emptyGalleryAlts.slice(0, 10)) {
            const response = await callWpApi('/generate-alt-text', 'POST', {
                attachment_id: attachmentId,
                context: title,
                skip_if_filled: true,
                save: true,
            }, { signal });
            if (response.success && !response.data?.skipped) {
                filled += 1;
            }
        }
        setEmptyGalleryAlts([]);
        setNotice({
            text: sprintf(/* translators: %d: number of images. */ _n('Alt text saved for %d gallery image.', 'Alt text saved for %d gallery images.', filled, 'wacdmg-ai-content-assistant'), filled),
            status: 'success',
        });
    });


    // Everything the panel can do, grouped for the "Write with AI" menu. Only real capabilities.
    const menuGroups = [
        {
            label: __('Description', 'wacdmg-ai-content-assistant'),
            items: [
                {
                    id: 'description',
                    label: contentText.trim() ? __('Write a new description', 'wacdmg-ai-content-assistant') : __('Write description', 'wacdmg-ai-content-assistant'),
                    onClick: () => run(async (signal) => {
                        const existing = contentText.trim();
                        const expand = existing && Array.from(existing).length < thinChars;
                        const d = await taskRequest(signal, '/generate-description', 'description', expand ? { mode: 'expand' } : {});
                        setPending({ kind: 'description', value: d.description || '', ...checks(d) });
                    }),
                },
                {
                    id: 'improve',
                    label: __('Improve description', 'wacdmg-ai-content-assistant'),
                    disabled: !contentText.trim(),
                    onClick: () => run(async (signal) => {
                        const d = await taskRequest(signal, '/generate-description', 'improve');
                        setPending({ kind: 'description', value: d.description || '', ...checks(d) });
                    }),
                },
                {
                    id: 'translate',
                    label: sprintf(/* translators: %s: language name. */ __('Translate into %s', 'wacdmg-ai-content-assistant'), languageLabel(language)),
                    disabled: !contentText.trim(),
                    onClick: () => translate(false),
                },
            ],
        },
        {
            label: __('Short text', 'wacdmg-ai-content-assistant'),
            items: [
                {
                    id: 'excerpt',
                    label: __('Write short description', 'wacdmg-ai-content-assistant'),
                    onClick: () => run(async (signal) => {
                        const d = await taskRequest(signal, '/generate-short-description', 'short_description');
                        setPending({ kind: 'excerpt', value: stripHtml(d.short_description || ''), ...checks(d) });
                    }),
                },
                {
                    id: 'summarize',
                    label: __('Summarize description as short description', 'wacdmg-ai-content-assistant'),
                    disabled: !contentText.trim(),
                    onClick: () => run(async (signal) => {
                        const d = await taskRequest(signal, '/generate-short-description', 'summarize');
                        setPending({ kind: 'excerpt', value: stripHtml(d.short_description || ''), ...checks(d) });
                    }),
                },
                {
                    id: 'title',
                    label: __('Improve title', 'wacdmg-ai-content-assistant'),
                    onClick: () => run(async (signal) => {
                        const d = await taskRequest(signal, '/generate-description', 'title');
                        setPending({ kind: 'title', value: stripHtml(d.description || '').replace(/^["']|["']$/g, '').trim(), ...checks(d) });
                    }),
                },
                {
                    id: 'purchase-note',
                    label: __('Write purchase note', 'wacdmg-ai-content-assistant'),
                    onClick: () => run(async (signal) => {
                        const d = await taskRequest(signal, '/generate-description', 'purchase_note');
                        setPending({ kind: 'purchase_note', value: stripHtml(d.description || ''), ...checks(d) });
                    }),
                },
            ],
        },
        {
            label: __('Organize', 'wacdmg-ai-content-assistant'),
            items: [
                {
                    id: 'tags',
                    label: __('Suggest tags', 'wacdmg-ai-content-assistant'),
                    onClick: () => run(async (signal) => {
                        const d = await taskRequest(signal, '/generate-tags', 'tags');
                        setPending({ kind: 'tags', value: d.tags || [] });
                    }),
                },
                {
                    id: 'categories',
                    label: __('Suggest categories', 'wacdmg-ai-content-assistant'),
                    onClick: () => run(async (signal) => {
                        const d = await taskRequest(signal, '/generate-categories', 'categories', { taxonomy: 'product_cat' });
                        setPending({ kind: 'categories', value: d.categories || [] });
                    }),
                },
                hasBrands ? {
                    id: 'brands',
                    label: __('Suggest brands', 'wacdmg-ai-content-assistant'),
                    onClick: () => run(async (signal) => {
                        const d = await taskRequest(signal, '/generate-categories', 'brands', { taxonomy: 'product_brand' });
                        setPending({ kind: 'brands', value: d.categories || [] });
                    }),
                } : null,
                {
                    id: 'attributes',
                    label: __('Extract attributes', 'wacdmg-ai-content-assistant'),
                    onClick: () => run(async (signal) => {
                        const d = await taskRequest(signal, '/generate-attributes', 'attributes');
                        setPending({ kind: 'attributes', value: d.attributes || [] });
                    }),
                },
            ].filter(Boolean),
        },
        {
            label: __('SEO and images', 'wacdmg-ai-content-assistant'),
            items: [
                {
                    id: 'seo',
                    label: __('Write SEO title and description', 'wacdmg-ai-content-assistant'),
                    onClick: () => run(async (signal) => {
                        // One request returns the title, description and keyword.
                        const d = await taskRequest(signal, '/generate-seo-meta', 'seo');
                        setPending({
                            kind: 'seo',
                            value: { seo_title: d.seo_title || '', meta_description: d.meta_description || '', focus_keywords: d.focus_keywords || '' },
                            failed: d.failed || [],
                            ...checks(d),
                        });
                    }),
                },
                emptyGalleryAlts.length > 0 ? {
                    id: 'gallery-alts',
                    label: __('Fill empty gallery alt text', 'wacdmg-ai-content-assistant'),
                    onClick: () => ask(
                        __('Generate and save alt text for gallery images that have none? Images that already have alt text are skipped.', 'wacdmg-ai-content-assistant'),
                        fillGalleryAlts,
                        { confirmLabel: __('Fill alt text', 'wacdmg-ai-content-assistant') }
                    ),
                } : null,
            ].filter(Boolean),
        },
    ];

    return (
        <PluginDocumentSettingPanel
            name="wacdmg-product-ai-panel"
            title={__('AI Product Assistant', 'wacdmg-ai-content-assistant')}
            className="wacdmg-product-ai-panel"
        >
            {gaps.filter(g => g !== 'image').length > 0 && (
                <p className="components-base-control__help">
                    {sprintf(/* translators: %s: comma-separated list of fields that are empty or short. */ __('To fill: %s', 'wacdmg-ai-content-assistant'), gaps.filter(g => g !== 'image').map(gapName).join(', '))}
                </p>
            )}
            <div className="wacdmg-block-actions">
                <Dropdown
                    className="wacdmg-block-menu"
                    contentClassName="wacdmg-block-menu-popover"
                    renderToggle={({ isOpen, onToggle }) => (
                        <Button
                            id="wacdmg-product-write-ai"
                            variant="primary"
                            onClick={onToggle}
                            aria-expanded={isOpen}
                            aria-haspopup="true"
                            disabled={loading}
                        >
                            {'✦ '}{__('Write with AI', 'wacdmg-ai-content-assistant')}
                        </Button>
                    )}
                    renderContent={({ onClose }) => (
                        <div className="wacdmg-block-menu-content">
                            {menuGroups.filter(g => g.items.length).map((group) => (
                                <MenuGroup key={group.label} label={group.label}>
                                    {group.items.map((item) => (
                                        <MenuItem
                                            key={item.id}
                                            data-action={item.id}
                                            disabled={item.disabled}
                                            onClick={() => { onClose(); item.onClick(); }}
                                        >
                                            {item.label}
                                        </MenuItem>
                                    ))}
                                </MenuGroup>
                            ))}
                        </div>
                    )}
                />
                {loading && (
                    <Button variant="tertiary" onClick={() => { genSession.cancel(); setLoading(false); }}>
                        {__('Cancel', 'wacdmg-ai-content-assistant')}
                    </Button>
                )}
            </div>
            {loading && <p className="components-base-control__help" role="status">{__('Writing…', 'wacdmg-ai-content-assistant')}</p>}
            {pending && <ReviewHints warnings={pending.warnings} limited={pending.limited} />}
            {renderReview()}
            {confirmNode}
            <PanelNotice notice={notice} />
            <details className="wacdmg-block-details">
                <summary>{__('Options: tone, language, template', 'wacdmg-ai-content-assistant')}</summary>
                <SelectControl
                    label={__('Tone', 'wacdmg-ai-content-assistant')}
                    value={tone}
                    options={getToneOptions()}
                    onChange={setTone}
                />
                <SelectControl
                    label={__('Language', 'wacdmg-ai-content-assistant')}
                    value={language}
                    options={getLanguageOptions().some(o => o.value === language) ? getLanguageOptions() : [{ label: language, value: language }, ...getLanguageOptions()]}
                    onChange={setLanguage}
                />
                {templates.length > 0 && (
                    <>
                        <SelectControl
                            label={__('Template', 'wacdmg-ai-content-assistant')}
                            value={selectedTemplate}
                            options={[
                                { label: __('Select template...', 'wacdmg-ai-content-assistant'), value: '' },
                                ...templates.map(tpl => ({ label: tpl.name, value: tpl.id })),
                            ]}
                            onChange={setSelectedTemplate}
                        />
                        <Button
                            variant="secondary"
                            disabled={loading || !selectedTemplate}
                            onClick={() => run(async (signal) => {
                                const d = await taskRequest(signal, '/generate-description', 'template', { template_id: selectedTemplate });
                                setPending({ kind: 'description', value: d.description || '', ...checks(d) });
                            })}
                        >
                            {__('Write with template', 'wacdmg-ai-content-assistant')}
                        </Button>
                    </>
                )}
                {translationLangs.length > 0 && (
                    <>
                        <SelectControl
                            label={__('Translation', 'wacdmg-ai-content-assistant')}
                            value={translationLang}
                            options={[
                                { label: __('Choose a translation...', 'wacdmg-ai-content-assistant'), value: '' },
                                ...translationLangs.map(l => ({ label: l.name, value: l.code })),
                            ]}
                            onChange={setTranslationLang}
                        />
                        <Button
                            variant="secondary"
                            disabled={loading || !translationLang || !contentText.trim()}
                            onClick={() => translate(true)}
                        >
                            {__('Translate for this translation', 'wacdmg-ai-content-assistant')}
                        </Button>
                    </>
                )}
            </details>
        </PluginDocumentSettingPanel>
    );
};

if (PluginDocumentSettingPanel) {
    registerPlugin('wacdmg-product-ai-panel', { render: ProductAiPanel });
}
