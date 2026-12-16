import React, { useEffect, useRef, useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { getToneOptions, getLanguageOptions, toneLabel, languageLabel } from '../../utils/variables';
import { sanitizeAiHtml } from '../../utils/sanitizeHtml';
import { Review, InlineConfirm, useUid, copyText, Icon, Menu } from '../../ui';

/** "Persuasive · German" line shown on compose panels and reviews. */
export const metaLine = (tone, language) => [tone ? toneLabel(tone) : '', language ? languageLabel(language) : ''].filter(Boolean).join(' · ');

/**
 * Compose step: shows the chosen action with sensible defaults. Tone and language sit behind
 * a disclosure; per-generation changes never change the saved defaults.
 *
 * props: title, onGenerate({ prompt, template, tone, language, translationLang }), onCancel,
 * needsPrompt, promptLabel, templates (array, when choosing a template), translationLangs,
 * showTone (default true), tone, language, busy.
 */
export function ComposePanel({
    title, onGenerate, onCancel, needsPrompt = false, promptLabel = '', templates = null,
    translationLangs = null, showTone = true, showLanguage = true, tone, language, busy = false, id,
}) {
    const uid = useUid('wacdmg-compose');
    const [prompt, setPrompt] = useState('');
    const [template, setTemplate] = useState(templates && templates.length ? templates[0].id : '');
    const [localTone, setLocalTone] = useState(tone);
    const [localLanguage, setLocalLanguage] = useState(language);
    const [translationLang, setTranslationLang] = useState(translationLangs && translationLangs.length ? translationLangs[0].code : '');
    const [showPrefs, setShowPrefs] = useState(false);
    const firstRef = useRef(null);

    useEffect(() => {
        if (firstRef.current) {
            firstRef.current.focus();
        }
    }, []);

    const canGenerate = !busy && (!needsPrompt || prompt.trim()) && (!templates || template) && (!translationLangs || translationLang);
    const submit = () => {
        if (canGenerate) {
            onGenerate({ prompt: prompt.trim(), template, tone: localTone, language: localLanguage, translationLang });
        }
    };
    const onKeyDown = (e) => {
        if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
        }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            submit();
        }
    };
    const selected = templates ? templates.find((t) => t.id === template) : null;

    return (
        <div className="wacdmg-compose" role="group" aria-labelledby={`${uid}-title`} onKeyDown={onKeyDown} id={id}>
            <div className="wacdmg-compose-head">
                <span id={`${uid}-title`}><Icon name="sparkle" /> {title}</span>
                {(showTone || showLanguage) && (
                    <button type="button" className="wacdmg-link-button" aria-expanded={showPrefs ? 'true' : 'false'} aria-controls={`${uid}-prefs`} onClick={() => setShowPrefs(!showPrefs)}>
                        {showPrefs
                            ? __('Hide options', 'wacdmg-ai-content-assistant')
                            : sprintf(/* translators: %s: tone and language, e.g. "Persuasive · German". */ __('Options: %s', 'wacdmg-ai-content-assistant'), metaLine(showTone ? localTone : '', showLanguage ? localLanguage : ''))}
                    </button>
                )}
            </div>
            {showPrefs && (
                <div className="wacdmg-compose-options" id={`${uid}-prefs`}>
                    {showTone && (
                        <label>
                            {__('Tone', 'wacdmg-ai-content-assistant')}
                            <select value={localTone} onChange={(e) => setLocalTone(e.target.value)}>
                                {getToneOptions().map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                            </select>
                        </label>
                    )}
                    {showLanguage && (
                        <label>
                            {__('Output language', 'wacdmg-ai-content-assistant')}
                            <select value={localLanguage} onChange={(e) => setLocalLanguage(e.target.value)}>
                                {getLanguageOptions().map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
                            </select>
                        </label>
                    )}
                </div>
            )}
            {translationLangs && (
                <div className="wacdmg-field">
                    <label htmlFor={`${uid}-tl`}>{__('Translation', 'wacdmg-ai-content-assistant')}</label>
                    <select id={`${uid}-tl`} ref={firstRef} value={translationLang} onChange={(e) => setTranslationLang(e.target.value)}>
                        {translationLangs.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
                    </select>
                </div>
            )}
            {templates && (
                <div className="wacdmg-field">
                    <label htmlFor={`${uid}-tpl`}>{__('Template', 'wacdmg-ai-content-assistant')}</label>
                    <select id={`${uid}-tpl`} ref={firstRef} value={template} onChange={(e) => setTemplate(e.target.value)} className="wacdmg-control">
                        {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                    {selected && selected.description && <p className="wacdmg-help">{selected.description}</p>}
                </div>
            )}
            {needsPrompt && (
                <div className="wacdmg-field">
                    <label htmlFor={`${uid}-prompt`}>{promptLabel || __('Instructions', 'wacdmg-ai-content-assistant')}</label>
                    <textarea id={`${uid}-prompt`} ref={firstRef} className="wacdmg-control" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
                </div>
            )}
            <div className="wacdmg-row">
                <button type="button" className="button button-primary" onClick={submit} disabled={!canGenerate} ref={!needsPrompt && !templates && !translationLangs ? firstRef : undefined} data-action="generate">
                    {__('Generate', 'wacdmg-ai-content-assistant')}
                </button>
                <button type="button" className="button" onClick={onCancel}>{__('Cancel', 'wacdmg-ai-content-assistant')}</button>
            </div>
        </div>
    );
}

/**
 * Characters as a reader counts them (grapheme clusters where the browser supports it), so
 * emoji, combining marks and non-Latin scripts are not over-counted.
 */
export const charCount = (value) => {
    const text = String(value || '');
    if (typeof Intl !== 'undefined' && Intl.Segmenter) {
        let n = 0;
        // eslint-disable-next-line no-unused-vars
        for (const part of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)) {
            n += 1;
        }
        return n;
    }
    return Array.from(text).length;
};

/** Reviewer warnings from the server (unsupported claims, removed placeholders) and the limited-context hint. */
export function ReviewHints({ warnings = [], limited = false }) {
    if (!(warnings && warnings.length) && !limited) {
        return null;
    }
    return (
        <div className="wacdmg-review-hints">
            {(warnings || []).map((w) => <p key={w} className="wacdmg-hint is-warning" role="status">{w}</p>)}
            {limited && (
                <p className="wacdmg-hint is-info">
                    {__('Few product details are known, so this text is kept short and general. Add attributes or a description for a more specific result.', 'wacdmg-ai-content-assistant')}
                </p>
            )}
        </div>
    );
}

/**
 * HTML suggestion field with three views: Preview (sanitized, links not followed), Visual (light
 * editing: bold, italic, list) and HTML (source). The text is only changed when the user edits
 * it; switching views never reformats it. "Restore suggestion" brings back the original.
 *
 * props: value, onChange, original, label, rows
 */
export function HtmlReviewField({ value, onChange, original, label, rows = 8 }) {
    const uid = useUid('wacdmg-html');
    const [mode, setMode] = useState('preview');
    const visualRef = useRef(null);
    const safe = sanitizeAiHtml(value);

    // Load the current value into the visual editor when it opens (not on every keystroke,
    // which would move the caret).
    useEffect(() => {
        if (mode === 'visual' && visualRef.current) {
            visualRef.current.innerHTML = safe;
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode]);

    const onVisualInput = () => {
        if (visualRef.current) {
            onChange(sanitizeAiHtml(visualRef.current.innerHTML));
        }
    };
    const format = (command) => {
        if (visualRef.current) {
            visualRef.current.focus();
            document.execCommand(command, false, null);
            onVisualInput();
        }
    };
    const stopLinks = (e) => {
        const link = e.target && e.target.closest ? e.target.closest('a') : null;
        if (link) {
            e.preventDefault();
        }
    };
    const modes = [
        { id: 'preview', label: __('Preview', 'wacdmg-ai-content-assistant') },
        { id: 'visual', label: __('Edit', 'wacdmg-ai-content-assistant') },
        { id: 'source', label: __('HTML', 'wacdmg-ai-content-assistant') },
    ];

    return (
        <div className="wacdmg-html-field">
            <div className="wacdmg-html-toolbar">
                <div className="wacdmg-segmented" role="group" aria-label={__('View', 'wacdmg-ai-content-assistant')}>
                    {modes.map((m) => (
                        <button
                            key={m.id}
                            type="button"
                            className="wacdmg-segment"
                            aria-pressed={mode === m.id ? 'true' : 'false'}
                            data-mode={m.id}
                            onClick={() => setMode(m.id)}
                        >
                            {m.label}
                        </button>
                    ))}
                </div>
                {mode === 'visual' && (
                    <div className="wacdmg-format" role="group" aria-label={__('Formatting', 'wacdmg-ai-content-assistant')}>
                        <button type="button" className="wacdmg-format-button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('bold')} aria-label={__('Bold', 'wacdmg-ai-content-assistant')}><strong>B</strong></button>
                        <button type="button" className="wacdmg-format-button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('italic')} aria-label={__('Italic', 'wacdmg-ai-content-assistant')}><em>I</em></button>
                        <button type="button" className="wacdmg-format-button" onMouseDown={(e) => e.preventDefault()} onClick={() => format('insertUnorderedList')} aria-label={__('Bulleted list', 'wacdmg-ai-content-assistant')}>•</button>
                    </div>
                )}
                {original !== undefined && value !== original && (
                    <button type="button" className="wacdmg-link-button" onClick={() => { onChange(original); if (mode === 'visual' && visualRef.current) { visualRef.current.innerHTML = sanitizeAiHtml(original); } }} data-action="restore-suggestion">
                        {__('Restore suggestion', 'wacdmg-ai-content-assistant')}
                    </button>
                )}
            </div>
            {mode === 'preview' && (
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
                <div className="wacdmg-review-content" dir="auto" onClick={stopLinks} dangerouslySetInnerHTML={{ __html: safe }} />
            )}
            {mode === 'visual' && (
                <div
                    ref={visualRef}
                    className="wacdmg-review-content wacdmg-visual-editor"
                    contentEditable
                    suppressContentEditableWarning
                    role="textbox"
                    aria-multiline="true"
                    aria-label={label || __('Edit the suggestion', 'wacdmg-ai-content-assistant')}
                    dir="auto"
                    onInput={onVisualInput}
                />
            )}
            {mode === 'source' && (
                <>
                    <label className="wacdmg-sr-only" htmlFor={`${uid}-src`}>{__('HTML source of the suggestion', 'wacdmg-ai-content-assistant')}</label>
                    <textarea
                        id={`${uid}-src`}
                        className="wacdmg-review-editor wacdmg-control wacdmg-ltr"
                        dir="ltr"
                        rows={rows}
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                    />
                </>
            )}
        </div>
    );
}

/**
 * Review of a text or HTML suggestion.
 *
 * props:
 * - label, meta, value, onChange, html (HtmlReviewField: preview / edit / HTML views)
 * - actions: [{ id, label, primary?, onClick, confirm?: string|function, confirmLabel? }] apply actions
 * - onRetry, onDiscard, allowCopy, note, warnings (string[]), limited (bool)
 * Less used actions (Copy, Retry) sit in a "More" menu so the row stays compact.
 */
export function SuggestionReview({ label, meta, value, onChange, html = false, actions = [], onRetry, onDiscard, allowCopy = true, note, rows = 6, className = '', warnings = [], limited = false }) {
    const uid = useUid('wacdmg-review');
    const [confirming, setConfirming] = useState(null);
    const [copied, setCopied] = useState('');
    const headRef = useRef(null);
    const original = useRef(value).current;

    useEffect(() => {
        // Move focus to the suggestion so keyboard and screen reader users land on it.
        if (headRef.current) {
            headRef.current.focus();
        }
    }, []);

    // action.confirm may be a string or a function evaluated at click time (so a field that
    // changed while the suggestion was being written is detected before anything is replaced).
    const run = (action) => {
        const message = typeof action.confirm === 'function' ? action.confirm() : action.confirm;
        if (message) {
            setConfirming({ ...action, message });
            return;
        }
        action.onClick();
    };

    const moreItems = [
        allowCopy ? {
            id: 'copy',
            label: __('Copy', 'wacdmg-ai-content-assistant'),
            onSelect: () => copyText(value).then((ok) => setCopied(ok ? __('Copied.', 'wacdmg-ai-content-assistant') : __('Copying is not available in this browser.', 'wacdmg-ai-content-assistant'))),
        } : null,
        onRetry ? { id: 'retry', label: __('Retry', 'wacdmg-ai-content-assistant'), onSelect: onRetry } : null,
        !html && value !== original ? { id: 'restore-suggestion', label: __('Restore suggestion', 'wacdmg-ai-content-assistant'), onSelect: () => onChange(original) } : null,
    ].filter(Boolean);

    return (
        <Review
            className={className}
            label={label}
            meta={meta}
            actions={(
                <>
                    {actions.map((a) => (
                        <button
                            key={a.id}
                            type="button"
                            data-action={a.id}
                            className={a.primary ? 'button button-primary' : 'button'}
                            disabled={!!confirming || a.disabled}
                            onClick={() => run(a)}
                        >
                            {a.label}
                        </button>
                    ))}
                </>
            )}
            secondary={(
                <>
                    {onDiscard && (
                        <button type="button" className="wacdmg-link-button" onClick={onDiscard} data-action="discard">{__('Discard', 'wacdmg-ai-content-assistant')}</button>
                    )}
                    {moreItems.length > 0 && (
                        <Menu
                            label={__('More', 'wacdmg-ai-content-assistant')}
                            icon={null}
                            className="button button-small wacdmg-overflow"
                            align="end"
                            groups={[{ items: moreItems }]}
                        />
                    )}
                </>
            )}
            note={copied || note}
        >
            <div tabIndex={-1} ref={headRef} className="wacdmg-sr-only">{label}</div>
            <ReviewHints warnings={warnings} limited={limited} />
            {html ? (
                <HtmlReviewField value={value} onChange={onChange} original={original} label={label} rows={Math.max(rows, 8)} />
            ) : (
                <>
                    <label className="wacdmg-sr-only" htmlFor={`${uid}-text`}>{__('Edit the suggestion', 'wacdmg-ai-content-assistant')}</label>
                    <textarea
                        id={`${uid}-text`}
                        className="wacdmg-review-editor wacdmg-control"
                        dir="auto"
                        rows={rows}
                        value={value}
                        onChange={(e) => onChange(e.target.value)}
                    />
                </>
            )}
            {confirming && (
                <InlineConfirm
                    message={confirming.message}
                    confirmLabel={confirming.confirmLabel || confirming.label}
                    onConfirm={() => { const a = confirming; setConfirming(null); a.onClick(); }}
                    onCancel={() => setConfirming(null)}
                />
            )}
        </Review>
    );
}

/**
 * Review of SEO suggestions: each field can be edited and included or left out.
 *
 * props: values {seo_title, meta_description, focus_keywords}, onChange(values),
 * onApply(selectedKeys), onDiscard, onRetry, status {tone, text}, busy, meta, warning
 */
export function SeoReview({ values, onChange, onApply, onDiscard, onRetry, status, busy = false, meta, warning, applyLabel, warnings = [], limited = false }) {
    const uid = useUid('wacdmg-seo');
    const [include, setInclude] = useState({
        seo_title: !!(values.seo_title || '').trim(),
        meta_description: !!(values.meta_description || '').trim(),
        focus_keywords: !!(values.focus_keywords || '').trim(),
    });
    const fields = [
        { key: 'seo_title', label: __('SEO title', 'wacdmg-ai-content-assistant'), hint: 60, multiline: false },
        { key: 'meta_description', label: __('Meta description', 'wacdmg-ai-content-assistant'), hint: 155, multiline: true },
        { key: 'focus_keywords', label: __('Focus keyword', 'wacdmg-ai-content-assistant'), hint: 0, multiline: false },
    ];
    const selected = fields.filter((f) => include[f.key] && (values[f.key] || '').trim()).map((f) => f.key);

    return (
        <Review
            label={__('SEO suggestions', 'wacdmg-ai-content-assistant')}
            meta={meta}
            actions={(
                <button type="button" className="button button-primary" disabled={busy || !selected.length} onClick={() => onApply(selected)} data-action="apply-seo">
                    {busy ? __('Applying…', 'wacdmg-ai-content-assistant') : (applyLabel || __('Apply selected', 'wacdmg-ai-content-assistant'))}
                </button>
            )}
            secondary={(
                <>
                    {onRetry && <button type="button" className="wacdmg-link-button" onClick={onRetry} data-action="retry">{__('Retry', 'wacdmg-ai-content-assistant')}</button>}
                    <button type="button" className="wacdmg-link-button" onClick={onDiscard} data-action="discard">{__('Discard', 'wacdmg-ai-content-assistant')}</button>
                </>
            )}
            note={status && status.text ? status.text : __('Nothing is saved until you apply. Applying replaces these values in your SEO plugin for this item.', 'wacdmg-ai-content-assistant')}
        >
            {warning && <p className="wacdmg-help" role="status">{warning}</p>}
            <ReviewHints warnings={warnings} limited={limited} />
            <div className="wacdmg-seo-fields">
                {fields.map((f) => {
                    const v = values[f.key] || '';
                    return (
                        <div key={f.key} className="wacdmg-field">
                            <div className="wacdmg-row">
                                <input
                                    type="checkbox"
                                    id={`${uid}-${f.key}-on`}
                                    checked={!!include[f.key]}
                                    disabled={!v.trim()}
                                    onChange={(e) => setInclude((prev) => ({ ...prev, [f.key]: e.target.checked }))}
                                />
                                <label htmlFor={`${uid}-${f.key}-on`} className="wacdmg-label" style={{ margin: 0 }}>{f.label}</label>
                                {f.hint > 0 && (
                                    <span className={`wacdmg-count${charCount(v) > f.hint ? ' is-over' : ''}`} aria-live="off">
                                        {sprintf(/* translators: 1: current length, 2: recommended length. */ __('%1$d / about %2$d characters', 'wacdmg-ai-content-assistant'), charCount(v), f.hint)}
                                    </span>
                                )}
                            </div>
                            {f.multiline ? (
                                <textarea aria-label={f.label} className="wacdmg-control wacdmg-control-wide" dir="auto" rows={2} value={v} onChange={(e) => onChange({ ...values, [f.key]: e.target.value })} />
                            ) : (
                                <input aria-label={f.label} type="text" className="wacdmg-control wacdmg-control-wide" dir="auto" value={v} onChange={(e) => onChange({ ...values, [f.key]: e.target.value })} />
                            )}
                        </div>
                    );
                })}
            </div>
        </Review>
    );
}

/**
 * Review of suggested terms (tags, categories, brands) or attributes as checkable chips.
 *
 * props: label, items [{ key, label }], onApply(selectedKeys), applyLabel, onDiscard, onRetry, note, meta
 */
export function ChoiceReview({ label, items, onApply, applyLabel, onDiscard, onRetry, note, meta, busy = false }) {
    const [picked, setPicked] = useState(() => items.reduce((acc, it) => ({ ...acc, [it.key]: true }), {}));
    const selected = items.filter((it) => picked[it.key]).map((it) => it.key);
    return (
        <Review
            label={label}
            meta={meta}
            actions={(
                <button type="button" className="button button-primary" disabled={busy || !selected.length} onClick={() => onApply(selected)} data-action="apply-choices">
                    {applyLabel}
                </button>
            )}
            secondary={(
                <>
                    {onRetry && <button type="button" className="wacdmg-link-button" onClick={onRetry} data-action="retry">{__('Retry', 'wacdmg-ai-content-assistant')}</button>}
                    <button type="button" className="wacdmg-link-button" onClick={onDiscard} data-action="discard">{__('Discard', 'wacdmg-ai-content-assistant')}</button>
                </>
            )}
            note={note}
        >
            <ul className="wacdmg-chips">
                {items.map((it) => (
                    <li key={it.key}>
                        <label className="wacdmg-chip" dir="auto">
                            <input type="checkbox" checked={!!picked[it.key]} onChange={(e) => setPicked((prev) => ({ ...prev, [it.key]: e.target.checked }))} />
                            {it.label}
                        </label>
                    </li>
                ))}
            </ul>
        </Review>
    );
}
