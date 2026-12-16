import React, { useState, useRef } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { callWpApi, describeApiError } from '../../utils/callWpApi';
import { syncSeoEditors, seoSyncNotice } from '../../utils/seoEditorSync';
import { createGenerationSession, isAbortError } from '../../utils/generationRequest';
import { readWpEditorContent, writeWpEditorContent } from '../../utils/wpEditor';
import { sanitizeAiHtml, htmlToText } from '../../utils/sanitizeHtml';
import ProductPromptGenerator from '../../utils/PromptGenerator';
import { getDefaultLanguage, languageLabel } from '../../utils/variables';
import { Menu, Loading, ErrorNotice, Notice } from '../../ui';
import { ComposePanel, SuggestionReview, SeoReview, metaLine } from '../Assist';

const readTermName = () => (
    document.getElementById('name')
    || document.getElementById('tag-name')
    || document.querySelector('input[name="name"]')
)?.value?.trim() || '';

const readDescription = () => readWpEditorContent('description', 'html') || readWpEditorContent('tag-description', 'html');

/**
 * AI helper on taxonomy term edit screens (categories, tags, brands, attributes' terms).
 * Suggestions are reviewed first: the term description changes only on Insert/Replace, and
 * SEO values are saved only on "Apply selected".
 */
const TermAssistant = () => {
    const cfg = window.wacdmgAdmin || {};
    const taxonomy = cfg.taxonomy || 'category';
    const termId = parseInt(cfg.termId, 10) || 0;
    const genSession = useRef(createGenerationSession()).current;
    const [compose, setCompose] = useState(null);
    const [loading, setLoading] = useState('');
    const [result, setResult] = useState(null);
    const [error, setError] = useState(null);
    const [notice, setNotice] = useState(null);
    const [busy, setBusy] = useState(false);
    const lastRun = useRef(null);

    const taxonomyLabels = {
        product_tag: 'product tag',
        product_cat: 'product category',
        product_brand: 'product brand',
        post_tag: 'tag',
        category: 'category',
    };
    // Used inside English prompts only (not shown in the interface).
    const taxonomyPromptLabel = taxonomyLabels[taxonomy] || taxonomy.replace(/_/g, ' ');

    const actions = {
        generate: { title: __('Generate description', 'wacdmg-ai-content-assistant') },
        improve: { title: __('Improve description', 'wacdmg-ai-content-assistant') },
        seo: { title: __('Generate SEO metadata', 'wacdmg-ai-content-assistant'), showTone: false },
    };

    const open = (id) => {
        setNotice(null);
        setError(null);
        setResult(null);
        if (!readTermName()) {
            setError({ message: __('Enter the name first.', 'wacdmg-ai-content-assistant') });
            return;
        }
        if (id === 'improve' && !htmlToText(readDescription()).trim()) {
            setError({ message: __('Add a description first, or choose “Generate description”.', 'wacdmg-ai-content-assistant') });
            return;
        }
        setCompose({ id });
    };

    const generate = async (id, opts) => {
        lastRun.current = { id, opts };
        const name = readTermName();
        const current = readDescription();
        const tone = opts.tone;
        const language = opts.language;
        const g = new ProductPromptGenerator({ tone, language });
        setCompose(null);
        setError(null);
        setResult(null);
        setLoading(actions[id].title);
        const signal = genSession.start();
        try {
            if (id === 'seo') {
                const response = await callWpApi('/generate-seo-meta', 'POST', {
                    title_prompt: g.seoMetaTitle(name),
                    desc_prompt: g.seoMetaDescription(name, current),
                    kw_prompt: g.seoFocusKeywords(name, current),
                    term_id: termId,
                    taxonomy,
                }, { signal });
                const d = response.data || {};
                setResult({
                    id, tone, language,
                    seo: { seo_title: d.seo_title || '', meta_description: d.meta_description || '', focus_keywords: d.focus_keywords || '' },
                    warning: d.failed && d.failed.length ? __('Some fields could not be generated. Review the others, or retry.', 'wacdmg-ai-content-assistant') : '',
                });
            } else {
                const prompt = id === 'generate'
                    ? g.termArchiveDescription(name, taxonomyPromptLabel)
                    : g.improveTermDescription(name, current, taxonomyPromptLabel);
                const response = await callWpApi('/generate-description', 'POST', { prompt, tone, language }, { signal });
                if (!response.success) {
                    throw new Error((response.data && response.data.message) || __('Generation failed.', 'wacdmg-ai-content-assistant'));
                }
                setResult({ id, tone, language, value: response.data.description || response.data.content || '', source: current });
            }
        } catch (err) {
            if (!isAbortError(err)) {
                setError({ ...describeApiError(err, __('Generation failed.', 'wacdmg-ai-content-assistant')), retry: () => generate(id, opts) });
            }
        } finally {
            if (genSession.settle(signal)) {
                setLoading('');
            }
        }
    };

    const retry = () => lastRun.current && generate(lastRun.current.id, lastRun.current.opts);

    const applyDescription = () => {
        const html = sanitizeAiHtml(result.value);
        if (writeWpEditorContent('description', html) || writeWpEditorContent('tag-description', html)) {
            setResult(null);
            setNotice({ tone: 'success', text: __('Description updated. Click Update to save it.', 'wacdmg-ai-content-assistant') });
        } else {
            setError({ message: __('The description field was not found on this screen.', 'wacdmg-ai-content-assistant') });
        }
    };

    const applySeo = async (selected) => {
        if (!termId) {
            setResult((prev) => ({ ...prev, seoStatus: { text: __('Save the term first, then apply.', 'wacdmg-ai-content-assistant') } }));
            return;
        }
        const payload = { term_id: termId, taxonomy };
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
            const parts = [];
            if (d.saved && d.saved.length) {
                parts.push(sprintf(/* translators: %s: comma-separated field names. */ __('Saved: %s.', 'wacdmg-ai-content-assistant'), d.saved.map((k) => names[k] || k).join(', ')));
            }
            if (d.failed && d.failed.length) {
                parts.push(sprintf(/* translators: %s: comma-separated field names. */ __('Not saved: %s.', 'wacdmg-ai-content-assistant'), d.failed.map((k) => names[k] || k).join(', ')));
            }
            if (d.note) {
                parts.push(d.note);
            }
            const syncText = seoSyncNotice(syncSeoEditors(payload, d));
            if (syncText) {
                parts.push(syncText);
            }
            setResult(null);
            setNotice({ tone: d.failed && d.failed.length ? 'warning' : 'success', text: parts.join(' ') });
        } catch (err) {
            setResult((prev) => ({ ...prev, seoStatus: { text: describeApiError(err, __('The SEO values were not saved.', 'wacdmg-ai-content-assistant')).message } }));
        }
        setBusy(false);
    };

    const discard = () => setResult(null);
    const hasDescription = !!htmlToText(readDescription()).trim();

    return (
        <div className="wacdmg-ui wacdmg-assistant">
            <div className="wacdmg-assistant-bar">
                <Menu
                    id="wacdmg-term-ai"
                    label={__('Write with AI', 'wacdmg-ai-content-assistant')}
                    disabled={!!loading}
                    groups={[
                        { items: [
                            { id: 'generate', label: actions.generate.title, onSelect: () => open('generate') },
                            { id: 'improve', label: actions.improve.title, onSelect: () => open('improve') },
                        ] },
                        { items: [{ id: 'seo', label: actions.seo.title, onSelect: () => open('seo') }] },
                    ]}
                />
            </div>
            {compose && (
                <ComposePanel
                    title={actions[compose.id].title}
                    showTone={actions[compose.id].showTone !== false}
                    tone="informative"
                    language={getDefaultLanguage()}
                    onGenerate={(opts) => generate(compose.id, opts)}
                    onCancel={() => setCompose(null)}
                />
            )}
            {loading && <Loading text={loading} onCancel={() => { genSession.cancel(); setLoading(''); }} />}
            <ErrorNotice error={error} onRetry={error && error.retry} />
            {result && !loading && result.id !== 'seo' && (
                <SuggestionReview
                    label={__('AI suggestion', 'wacdmg-ai-content-assistant')}
                    meta={metaLine(result.tone, result.language)}
                    value={result.value}
                    onChange={(value) => setResult((prev) => ({ ...prev, value }))}
                    html
                    actions={[{
                        id: hasDescription ? 'replace' : 'insert',
                        label: hasDescription ? __('Replace', 'wacdmg-ai-content-assistant') : __('Insert', 'wacdmg-ai-content-assistant'),
                        primary: true,
                        confirm: () => {
                            const now = readDescription();
                            if (now !== result.source) {
                                return __('The description was changed after this suggestion was requested. Replace it anyway?', 'wacdmg-ai-content-assistant');
                            }
                            return htmlToText(now).trim() ? __('Replace the current description with this text?', 'wacdmg-ai-content-assistant') : null;
                        },
                        onClick: applyDescription,
                    }]}
                    onRetry={retry}
                    onDiscard={discard}
                    note={__('Nothing has been changed yet.', 'wacdmg-ai-content-assistant')}
                />
            )}
            {result && !loading && result.id === 'seo' && (
                <SeoReview
                    values={result.seo}
                    onChange={(seo) => setResult((prev) => ({ ...prev, seo }))}
                    onApply={applySeo}
                    onDiscard={discard}
                    onRetry={retry}
                    busy={busy}
                    meta={languageLabel(result.language)}
                    warning={result.warning}
                    status={result.seoStatus}
                />
            )}
            {notice && <Notice tone={notice.tone}><p>{notice.text}</p></Notice>}
        </div>
    );
};

export default TermAssistant;
