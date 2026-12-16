import React, { useEffect, useMemo, useRef, useState } from 'react';
import { __, _n, sprintf } from '@wordpress/i18n';
import { callWpApi, describeApiError } from '../../utils/callWpApi';
import { createGenerationSession, isAbortError } from '../../utils/generationRequest';
import { htmlToText, sanitizeAiHtml } from '../../utils/sanitizeHtml';
import { getToneOptions, getDefaultTone, getLanguageOptions, getDefaultLanguage, toneLabel, languageLabel } from '../../utils/variables';
import { Notice, Status, Icon, Loading, ErrorNotice, useUid, InlineConfirm } from '../../ui';
import { HtmlReviewField, ReviewHints, charCount } from '../Assist';

const cfg = () => window.wacdmgAdmin || {};
const LIMIT = 20;

/** Fields Bulk Fill can generate. Images are left to the product editor. */
const FIELDS = ['content', 'excerpt', 'tags', 'categories', 'seo'];
const GAP_FOR_FIELD = { content: 'description', excerpt: 'excerpt', tags: 'tags', categories: 'categories', seo: 'seo' };

const fieldLabel = (field) => ({
    content: __('Description', 'wacdmg-ai-content-assistant'),
    excerpt: __('Short description', 'wacdmg-ai-content-assistant'),
    tags: __('Tags', 'wacdmg-ai-content-assistant'),
    categories: __('Categories', 'wacdmg-ai-content-assistant'),
    seo: __('SEO title and description', 'wacdmg-ai-content-assistant'),
}[field] || field);

const gapLabel = (gap, product) => {
    if (gap === 'description') {
        return product.description_state === 'thin'
            ? __('Description (short)', 'wacdmg-ai-content-assistant')
            : __('Description', 'wacdmg-ai-content-assistant');
    }
    return fieldLabel({ excerpt: 'excerpt', tags: 'tags', categories: 'categories', seo: 'seo' }[gap] || gap);
};

const parseIds = () => {
    const params = new URLSearchParams(window.location.search);
    // "wacdmg_ids": WordPress removes a plain "ids" argument from admin URLs on load.
    const all = (params.get('wacdmg_ids') || params.get('ids') || '')
        .split(',')
        .map((id) => parseInt(id, 10))
        .filter((id) => id > 0);
    return { ids: all.slice(0, LIMIT), extra: Math.max(0, all.length - LIMIT) };
};

const excerptOf = (html, length = 160) => {
    const text = htmlToText(html || '').replace(/\s+/g, ' ').trim();
    return text.length > length ? `${text.slice(0, length)}…` : text;
};

/** Fields of this product that Bulk Fill should generate, given the fields the user chose. */
const wantedFields = (product, chosen) => FIELDS.filter((f) => chosen[f] && (product.gaps || []).includes(GAP_FOR_FIELD[f]));

const STATUS = {
    waiting: { tone: 'neutral', text: () => __('Not generated', 'wacdmg-ai-content-assistant') },
    queued: { tone: 'neutral', text: () => __('Queued', 'wacdmg-ai-content-assistant') },
    generating: { tone: 'warning', text: () => __('Generating…', 'wacdmg-ai-content-assistant') },
    ready: { tone: 'success', text: () => __('Ready to review', 'wacdmg-ai-content-assistant') },
    partial: { tone: 'warning', text: () => __('Partly generated', 'wacdmg-ai-content-assistant') },
    failed: { tone: 'error', text: () => __('Failed', 'wacdmg-ai-content-assistant') },
    stopped: { tone: 'neutral', text: () => __('Stopped', 'wacdmg-ai-content-assistant') },
    nothing: { tone: 'neutral', text: () => __('Nothing to fill', 'wacdmg-ai-content-assistant') },
    notitle: { tone: 'warning', text: () => __('Skipped: no product name', 'wacdmg-ai-content-assistant') },
    applied: { tone: 'success', text: () => __('Applied', 'wacdmg-ai-content-assistant') },
    attention: { tone: 'warning', text: () => __('Needs attention', 'wacdmg-ai-content-assistant') },
};

/** Errors that will fail every following request too, so the run stops instead of repeating them. */
const FATAL_CODES = ['site_limit', 'rate_limited', 'missing_config', 'missing_key', 'invalid_key', 'access_denied', 'insufficient_credits', 'model_unavailable'];

const listText = (fields) => fields.map(fieldLabel).join(', ');

const BulkFill = () => {
    const { ids, extra } = useMemo(parseIds, []);
    const over = Math.max(extra, parseInt(cfg().bulkOver, 10) || 0);
    const uid = useUid('wacdmg-bulk');
    const [products, setProducts] = useState([]);
    const [scan, setScan] = useState(ids.length ? 'loading' : 'empty');
    const [scanError, setScanError] = useState(null);
    const [chosen, setChosen] = useState({ content: true, excerpt: true, tags: true, categories: true, seo: true });
    const [tone, setTone] = useState(getDefaultTone());
    const [language, setLanguage] = useState(getDefaultLanguage());
    // Per product: { status, results: {field: value}, errors: {field: message}, picks: {field: bool}, outcome }
    const [rows, setRows] = useState({});
    const [open, setOpen] = useState({});
    const [running, setRunning] = useState(null); // { done, total, currentId }
    const [runError, setRunError] = useState(null);
    const [applying, setApplying] = useState(false);
    const [summary, setSummary] = useState(null);
    const [announce, setAnnounce] = useState('');
    const [confirmStop, setConfirmStop] = useState(false);
    // The settings collapse into a one-line summary once generation starts; results are kept.
    const [configOpen, setConfigOpen] = useState(true);
    const stopRef = useRef(false);
    const genSession = useRef(createGenerationSession()).current;

    const patchRow = (id, patch) => setRows((prev) => ({ ...prev, [id]: { ...(prev[id] || {}), ...(typeof patch === 'function' ? patch(prev[id] || {}) : patch) } }));

    const loadScan = async () => {
        if (!ids.length) {
            return;
        }
        setScan('loading');
        setScanError(null);
        try {
            const res = await callWpApi('/products-content-scan', 'POST', { ids });
            const list = (res.data && res.data.products) || [];
            setProducts(list);
            setScan('ready');
        } catch (err) {
            setScanError(describeApiError(err, __('The selected products could not be loaded.', 'wacdmg-ai-content-assistant')));
            setScan('error');
        }
    };

    useEffect(() => { loadScan(); }, []);
    useEffect(() => () => genSession.cancel(), []);

    const productsToRun = (onlyFailed) => products.filter((p) => {
        const row = rows[p.id] || {};
        if (!p.has_title || !wantedFields(p, chosen).length) {
            return false;
        }
        if (onlyFailed) {
            return row.status === 'failed' || row.status === 'partial' || row.status === 'stopped';
        }
        // Completed results are kept: never request them again.
        return !['ready', 'partial', 'applied', 'attention'].includes(row.status);
    });

    /**
     * One field for one product. The server builds the prompt from the saved product, so the
     * suggestion uses its attributes, categories and brand, not only its name.
     * Returns { value, warnings, limited }.
     */
    const generateField = async (field, product, signal) => {
        const send = (route, task, extra = {}) => callWpApi(route, 'POST', { task, post_id: product.id, tone, language, ...extra }, { signal });
        if (field === 'content') {
            // A short existing description is expanded from its own text, not replaced from the name alone.
            const res = await send('/generate-description', 'description', product.description_state === 'thin' ? { mode: 'expand' } : {});
            const d = res.data || {};
            return { value: d.description || '', warnings: d.warnings || [], limited: !!d.limited };
        }
        if (field === 'excerpt') {
            const d = (await send('/generate-short-description', 'short_description')).data || {};
            return { value: d.short_description || '', warnings: d.warnings || [], limited: !!d.limited };
        }
        if (field === 'tags') {
            const d = (await send('/generate-tags', 'tags')).data || {};
            return { value: (d.tags || []).join(', ') };
        }
        if (field === 'categories') {
            const d = (await send('/generate-categories', 'categories')).data || {};
            return { value: (d.categories || []).join(', ') };
        }
        const d = (await send('/generate-seo-meta', 'seo')).data || {};
        if (!d.seo_title && !d.meta_description) {
            throw new Error(__('No SEO values were returned.', 'wacdmg-ai-content-assistant'));
        }
        return { value: { seo_title: d.seo_title || '', meta_description: d.meta_description || '', focus_keywords: d.focus_keywords || '' }, warnings: d.warnings || [], limited: !!d.limited };
    };

    /** Generate one product. Returns false when the whole run must stop (limits, bad key). */
    const generateProduct = async (product) => {
        const row = rows[product.id] || {};
        const results = { ...(row.results || {}) };
        const checks = { ...(row.checks || {}) };
        const errors = {};
        // Only fields without a result are requested, so a retry never repeats finished work.
        const fields = wantedFields(product, chosen).filter((f) => !(f in results));
        patchRow(product.id, { status: 'generating', outcome: null });
        let fatal = null;
        for (const field of fields) {
            if (stopRef.current) {
                break;
            }
            const signal = genSession.start();
            try {
                const out = await generateField(field, product, signal);
                results[field] = out.value;
                checks[field] = { warnings: out.warnings || [], limited: !!out.limited };
            } catch (err) {
                if (isAbortError(err)) {
                    break;
                }
                const info = describeApiError(err, __('Generation failed.', 'wacdmg-ai-content-assistant'));
                errors[field] = info.message;
                if (FATAL_CODES.includes(err.code)) {
                    fatal = info;
                    break;
                }
            } finally {
                genSession.settle(signal);
            }
        }
        const got = Object.keys(results);
        const missing = wantedFields(product, chosen).filter((f) => !(f in results));
        let status = 'ready';
        if (!got.length) {
            status = Object.keys(errors).length ? 'failed' : 'stopped';
        } else if (missing.length) {
            status = 'partial';
        }
        // A replacement for an existing (short) description is never pre-ticked.
        const picks = {};
        got.forEach((f) => { picks[f] = (row.picks && f in row.picks) ? row.picks[f] : !(f === 'content' && product.description_state === 'thin'); });
        patchRow(product.id, { status, results, checks, errors, picks });
        return fatal;
    };

    const run = async (onlyFailed = false) => {
        const queue = productsToRun(onlyFailed);
        if (!queue.length) {
            return;
        }
        stopRef.current = false;
        setRunError(null);
        setSummary(null);
        setConfirmStop(false);
        setConfigOpen(false);
        queue.forEach((p) => patchRow(p.id, (r) => ({ status: 'queued', results: r.results, checks: r.checks, errors: r.errors, picks: r.picks })));
        setRunning({ done: 0, total: queue.length, currentId: queue[0].id });
        for (let i = 0; i < queue.length; i++) {
            if (stopRef.current) {
                queue.slice(i).forEach((p) => patchRow(p.id, (r) => ({ status: r.results && Object.keys(r.results).length ? 'partial' : 'stopped' })));
                break;
            }
            setRunning({ done: i, total: queue.length, currentId: queue[i].id });
            const fatal = await generateProduct(queue[i]);
            if (fatal) {
                setRunError(fatal);
                queue.slice(i + 1).forEach((p) => patchRow(p.id, { status: 'stopped' }));
                break;
            }
        }
        setRunning(null);
        setAnnounce(stopRef.current
            ? __('Generation stopped. Finished results are kept.', 'wacdmg-ai-content-assistant')
            : __('Generation finished. Review the suggestions, then apply the ones you want.', 'wacdmg-ai-content-assistant'));
    };

    const stop = () => {
        stopRef.current = true;
        genSession.cancel();
        setConfirmStop(false);
    };

    const setResult = (id, field, value) => patchRow(id, (r) => ({ results: { ...(r.results || {}), [field]: value } }));
    const togglePick = (id, field) => patchRow(id, (r) => ({ picks: { ...(r.picks || {}), [field]: !(r.picks || {})[field] } }));

    const selectedFields = (product) => {
        const row = rows[product.id] || {};
        if (!row.results || row.status === 'applied') {
            return [];
        }
        return Object.keys(row.results).filter((f) => (row.picks || {})[f] && row.results[f] && (f !== 'seo' || row.results.seo.seo_title || row.results.seo.meta_description));
    };

    const pending = products.map((p) => ({ product: p, fields: selectedFields(p) })).filter((x) => x.fields.length);
    const pendingFieldCount = pending.reduce((n, x) => n + x.fields.length, 0);

    const apply = async () => {
        setApplying(true);
        setSummary(null);
        const totals = { applied: 0, kept: 0, conflicts: 0, failed: 0, products: 0 };
        for (const { product, fields } of pending) {
            const row = rows[product.id];
            const payload = { post_id: product.id, replace: [], expected: product.fingerprint || {} };
            fields.forEach((f) => {
                const v = row.results[f];
                payload[f] = (f === 'tags' || f === 'categories')
                    ? String(v).split(',').map((s) => s.trim()).filter(Boolean)
                    : v;
            });
            // The only field a reviewer can choose to overwrite is a short existing description.
            if (payload.content && product.description_state === 'thin') {
                payload.replace.push('content');
            }
            try {
                const res = await callWpApi('/apply-product-content', 'POST', payload);
                const d = res.data || {};
                const outcome = {
                    applied: d.applied || [],
                    kept: d.kept || [],
                    conflicts: d.conflicts || [],
                    failed: d.failed || [],
                };
                totals.applied += outcome.applied.length;
                totals.kept += outcome.kept.length;
                totals.conflicts += outcome.conflicts.length;
                totals.failed += outcome.failed.length;
                totals.products += outcome.applied.length ? 1 : 0;
                const clean = !outcome.kept.length && !outcome.conflicts.length && !outcome.failed.length;
                const { applied: _a, kept: _k, conflicts: _c, failed: _f, ...status } = d;
                setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, ...status } : p)));
                patchRow(product.id, (r) => {
                    // Fields that were written are done; anything else stays available for review.
                    const results = { ...r.results };
                    outcome.applied.forEach((f) => { delete results[f]; });
                    // A field that changed meanwhile is unticked: the response carries the new
                    // fingerprint, so applying it again would overwrite the newer text.
                    const picks = { ...(r.picks || {}) };
                    outcome.conflicts.forEach((f) => { picks[f] = false; });
                    const conflicts = { ...(r.conflicts || {}) };
                    outcome.applied.forEach((f) => { delete conflicts[f]; });
                    outcome.conflicts.forEach((f) => { conflicts[f] = true; });
                    return { status: clean ? 'applied' : 'attention', outcome, results, picks, conflicts };
                });
                if (!clean) {
                    setOpen((prev) => ({ ...prev, [product.id]: true }));
                }
            } catch (err) {
                totals.failed += fields.length;
                patchRow(product.id, { status: 'attention', outcome: { applied: [], kept: [], conflicts: [], failed: fields, message: describeApiError(err, __('The product could not be updated.', 'wacdmg-ai-content-assistant')).message } });
                setOpen((prev) => ({ ...prev, [product.id]: true }));
            }
        }
        setApplying(false);
        setSummary(totals);
        setAnnounce(sprintf(
            /* translators: 1: number of fields written, 2: number of products. */
            _n('%1$d field applied across %2$d product.', '%1$d fields applied across %2$d products.', totals.products, 'wacdmg-ai-content-assistant'),
            totals.applied,
            totals.products,
        ));
    };

    const urls = cfg().urls || {};

    // ------------------------------------------------------------------ empty state
    if (scan === 'empty') {
        return (
            <div className="wacdmg-empty">
                <h2>{__('Fill empty product content in one pass', 'wacdmg-ai-content-assistant')}</h2>
                <p>
                    {sprintf(
                        /* translators: %d: maximum number of products. */
                        __('Select up to %d products in Products, then choose Bulk actions → “AI fill empty content”. Only empty fields are filled, and nothing is saved until you review and apply it.', 'wacdmg-ai-content-assistant'),
                        LIMIT,
                    )}
                </p>
                {urls.products && <p><a className="button button-primary" href={urls.products}>{__('Go to Products', 'wacdmg-ai-content-assistant')}</a></p>}
            </div>
        );
    }

    if (scan === 'loading') {
        return <Loading text={__('Checking the selected products…', 'wacdmg-ai-content-assistant')} />;
    }

    if (scan === 'error') {
        return <ErrorNotice error={scanError} onRetry={loadScan} />;
    }

    const runnable = productsToRun(false);
    const retryable = productsToRun(true);
    const noTitle = products.filter((p) => !p.has_title).length;
    const withGaps = products.filter((p) => wantedFields(p, chosen).length).length;
    const skippedByAccess = ids.length - products.length;
    const current = running && products.find((p) => p.id === running.currentId);
    const chosenList = FIELDS.filter((f) => chosen[f]);

    // Counts shown above the list and in the footer.
    const counts = products.reduce((acc, p) => {
        const row = rows[p.id] || {};
        const got = row.results ? Object.keys(row.results).length : 0;
        if (got || row.status === 'applied') {
            acc.generated += 1;
        }
        if (got && row.status !== 'applied') {
            acc.review += 1;
        }
        return acc;
    }, { generated: 0, review: 0 });

    return (
        <div className={`wacdmg-bulk${pendingFieldCount > 0 || summary ? ' has-applybar' : ''}`}>
            <div className="wacdmg-sr-only" role="status" aria-live="polite">{announce}</div>

            {over > 0 && (
                <Notice tone="warning">
                    <p>
                        {sprintf(
                            /* translators: 1: maximum number of products, 2: number of products not loaded. */
                            _n('Bulk Fill handles up to %1$d products at a time. %2$d selected product was not loaded: select it in a second batch.', 'Bulk Fill handles up to %1$d products at a time. %2$d selected products were not loaded: select them in a second batch.', over, 'wacdmg-ai-content-assistant'),
                            LIMIT,
                            over,
                        )}
                    </p>
                </Notice>
            )}
            {skippedByAccess > 0 && (
                <Notice tone="info">
                    <p>
                        {sprintf(
                            /* translators: %d: number of products. */
                            _n('%d selected item is not a product you can edit, so it is not listed.', '%d selected items are not products you can edit, so they are not listed.', skippedByAccess, 'wacdmg-ai-content-assistant'),
                            skippedByAccess,
                        )}
                    </p>
                </Notice>
            )}

            <div className="wacdmg-panel">
                <dl className="wacdmg-bulk-counts" aria-label={__('Bulk Fill counts', 'wacdmg-ai-content-assistant')}>
                    <div><dt>{__('Selected', 'wacdmg-ai-content-assistant')}</dt><dd>{products.length}</dd></div>
                    <div><dt>{__('With fields to fill', 'wacdmg-ai-content-assistant')}</dt><dd>{withGaps}</dd></div>
                    <div><dt>{__('Generated', 'wacdmg-ai-content-assistant')}</dt><dd>{counts.generated}</dd></div>
                    <div><dt>{__('Awaiting review', 'wacdmg-ai-content-assistant')}</dt><dd>{counts.review}</dd></div>
                </dl>
                {configOpen ? (
                    <>
                        <fieldset className="wacdmg-fieldset" disabled={!!running || applying}>
                            <legend>{__('Fields to fill when empty', 'wacdmg-ai-content-assistant')}</legend>
                            <div className="wacdmg-chips">
                                {FIELDS.map((f) => (
                                    <label key={f} className="wacdmg-check">
                                        <input type="checkbox" checked={!!chosen[f]} onChange={() => setChosen((c) => ({ ...c, [f]: !c[f] }))} />
                                        {fieldLabel(f)}
                                    </label>
                                ))}
                            </div>
                            <div className="wacdmg-toolbar">
                                <div className="wacdmg-field">
                                    <label htmlFor={`${uid}-tone`}>{__('Tone', 'wacdmg-ai-content-assistant')}</label>
                                    <select id={`${uid}-tone`} className="wacdmg-control" value={tone} onChange={(e) => setTone(e.target.value)}>
                                        {getToneOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                    </select>
                                </div>
                                <div className="wacdmg-field">
                                    <label htmlFor={`${uid}-lang`}>{__('Language', 'wacdmg-ai-content-assistant')}</label>
                                    <select id={`${uid}-lang`} className="wacdmg-control" value={language} onChange={(e) => setLanguage(e.target.value)}>
                                        {getLanguageOptions().map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                    </select>
                                </div>
                            </div>
                        </fieldset>
                        <p className="description">
                            {__('Each suggestion uses the product’s saved details (name, attributes, categories, brand and description). Images are not generated here. A short description is expanded from its own text and replaces it only if you tick it. Each field is one request to your AI provider.', 'wacdmg-ai-content-assistant')}
                        </p>
                    </>
                ) : (
                    <div className="wacdmg-bulk-config-summary" id={`${uid}-config-summary`}>
                        <p>
                            <strong>{__('Settings:', 'wacdmg-ai-content-assistant')}</strong>{' '}
                            {[listText(chosenList), toneLabel(tone), languageLabel(language)].filter(Boolean).join(' · ')}
                        </p>
                        <button type="button" className="wacdmg-link-button" aria-expanded="false" disabled={!!running || applying} onClick={() => setConfigOpen(true)} data-action="change-settings">
                            {__('Change', 'wacdmg-ai-content-assistant')}
                        </button>
                    </div>
                )}
                <div className="wacdmg-settings-actions">
                    {!running && runnable.length > 0 && (
                        <button type="button" id="wacdmg-bulk-generate" className="button button-primary" disabled={applying} onClick={() => run(false)}>
                            {sprintf(
                                /* translators: %d: number of products. */
                                _n('Generate for %d product', 'Generate for %d products', runnable.length, 'wacdmg-ai-content-assistant'),
                                runnable.length,
                            )}
                        </button>
                    )}
                    {!running && runnable.length === 0 && (
                        <span className="description" id="wacdmg-bulk-nothing">
                            {counts.generated
                                ? __('Every selected product with empty fields has suggestions. Review them below.', 'wacdmg-ai-content-assistant')
                                : __('None of the selected products has an empty field of the kinds chosen above.', 'wacdmg-ai-content-assistant')}
                        </span>
                    )}
                    {!running && retryable.length > 0 && (
                        <button type="button" id="wacdmg-bulk-retry" className="button" disabled={applying} onClick={() => run(true)}>
                            {sprintf(
                                /* translators: %d: number of products. */
                                _n('Retry %d product', 'Retry %d products', retryable.length, 'wacdmg-ai-content-assistant'),
                                retryable.length,
                            )}
                        </button>
                    )}
                    {noTitle > 0 && (
                        <span className="description">
                            {sprintf(
                                /* translators: %d: number of products. */
                                _n('%d product has no name and is skipped.', '%d products have no name and are skipped.', noTitle, 'wacdmg-ai-content-assistant'),
                                noTitle,
                            )}
                        </span>
                    )}
                </div>
            </div>

            {running && (
                <div className="wacdmg-progress" role="group" aria-label={__('Generation progress', 'wacdmg-ai-content-assistant')}>
                    <span className="wacdmg-spinner" aria-hidden="true" />
                    <span>
                        {sprintf(
                            /* translators: 1: products finished, 2: products in this run, 3: product name. */
                            __('%1$d of %2$d done. Now: %3$s', 'wacdmg-ai-content-assistant'),
                            running.done,
                            running.total,
                            current ? current.title : '',
                        )}
                    </span>
                    <progress max={running.total} value={running.done} aria-label={__('Products finished', 'wacdmg-ai-content-assistant')} />
                    {confirmStop ? (
                        <InlineConfirm
                            message={__('Stop after the current field? Finished results are kept.', 'wacdmg-ai-content-assistant')}
                            confirmLabel={__('Stop remaining', 'wacdmg-ai-content-assistant')}
                            onConfirm={stop}
                            onCancel={() => setConfirmStop(false)}
                        />
                    ) : (
                        <button type="button" id="wacdmg-bulk-stop" className="button" onClick={() => setConfirmStop(true)}>
                            {__('Stop remaining', 'wacdmg-ai-content-assistant')}
                        </button>
                    )}
                </div>
            )}

            <ErrorNotice error={runError} />

            <ul className="wacdmg-bulk-list">
                {products.map((product) => {
                    const row = rows[product.id] || {};
                    const gaps = (product.gaps || []).filter((g) => g !== 'image');
                    const statusKey = !product.has_title ? 'notitle' : (row.status || (wantedFields(product, chosen).length ? 'waiting' : 'nothing'));
                    const st = STATUS[statusKey] || STATUS.waiting;
                    const isOpen = !!open[product.id];
                    const bodyId = `${uid}-body-${product.id}`;
                    const results = row.results || {};
                    const hasBody = Object.keys(results).length || (row.errors && Object.keys(row.errors).length) || row.outcome;
                    return (
                        <li key={product.id} className="wacdmg-bulk-item" data-product-id={product.id}>
                            <div className="wacdmg-bulk-head">
                                {product.thumbnail
                                    ? <img className="wacdmg-bulk-thumb" src={product.thumbnail} alt="" loading="lazy" width="40" height="40" />
                                    : <span className="wacdmg-bulk-thumb is-placeholder" aria-hidden="true"><span className="dashicons dashicons-format-image" /></span>}
                                <div className="wacdmg-bulk-name">
                                    <strong><a href={product.edit_url}>{product.title || __('(no name)', 'wacdmg-ai-content-assistant')}</a></strong>
                                    <span>
                                        {product.sku && <bdi dir="ltr">{sprintf(/* translators: %s: product SKU. */ __('SKU: %s', 'wacdmg-ai-content-assistant'), product.sku)}</bdi>}
                                        {product.sku && ' · '}
                                        {gaps.length
                                            ? sprintf(/* translators: %s: comma-separated list of fields that are empty or short. */ __('To fill: %s', 'wacdmg-ai-content-assistant'), gaps.map((g) => gapLabel(g, product)).join(', '))
                                            : __('No empty fields', 'wacdmg-ai-content-assistant')}
                                    </span>
                                </div>
                                <Status tone={st.tone}>{st.text()}</Status>
                                <button
                                    type="button"
                                    className="button wacdmg-bulk-toggle"
                                    aria-expanded={isOpen}
                                    aria-controls={bodyId}
                                    disabled={!hasBody}
                                    onClick={() => setOpen((prev) => ({ ...prev, [product.id]: !prev[product.id] }))}
                                >
                                    {isOpen ? __('Hide', 'wacdmg-ai-content-assistant') : __('Review', 'wacdmg-ai-content-assistant')}
                                    <Icon name="chevron" className="wacdmg-chevron" />
                                </button>
                            </div>
                            {isOpen && hasBody ? (
                                <div className="wacdmg-bulk-body" id={bodyId}>
                                    {row.outcome && <Outcome outcome={row.outcome} />}
                                    {Object.keys(results).map((field) => (
                                        <BulkField
                                            key={field}
                                            uid={`${uid}-${product.id}-${field}`}
                                            field={field}
                                            product={product}
                                            value={results[field]}
                                            checks={(row.checks || {})[field]}
                                            conflict={!!(row.conflicts || {})[field]}
                                            checked={!!(row.picks || {})[field]}
                                            disabled={applying || !!running}
                                            onToggle={() => togglePick(product.id, field)}
                                            onChange={(v) => setResult(product.id, field, v)}
                                        />
                                    ))}
                                    {row.errors && Object.keys(row.errors).length > 0 && (
                                        <ul className="wacdmg-bulk-results">
                                            {Object.keys(row.errors).map((f) => (
                                                <li key={f}><Status tone="error">{fieldLabel(f)}</Status> {row.errors[f]}</li>
                                            ))}
                                        </ul>
                                    )}
                                </div>
                            ) : null}
                        </li>
                    );
                })}
            </ul>

            {(pendingFieldCount > 0 || summary) && (
                <div className="wacdmg-applybar">
                    <div>
                        {pendingFieldCount > 0 && (
                            <p className="wacdmg-count">
                                {sprintf(
                                    /* translators: 1: number of fields, 2: number of products. */
                                    _n('%1$d field selected across %2$d product.', '%1$d fields selected across %2$d products.', pending.length, 'wacdmg-ai-content-assistant'),
                                    pendingFieldCount,
                                    pending.length,
                                )}
                            </p>
                        )}
                        {summary && (
                            <dl>
                                <div><dt>{__('Applied', 'wacdmg-ai-content-assistant')}</dt><dd>{summary.applied}</dd></div>
                                <div><dt>{__('Skipped (kept existing)', 'wacdmg-ai-content-assistant')}</dt><dd>{summary.kept}</dd></div>
                                <div><dt>{__('Conflicts', 'wacdmg-ai-content-assistant')}</dt><dd>{summary.conflicts}</dd></div>
                                <div><dt>{__('Failed', 'wacdmg-ai-content-assistant')}</dt><dd>{summary.failed}</dd></div>
                            </dl>
                        )}
                    </div>
                    {pendingFieldCount > 0 && (
                        <button type="button" id="wacdmg-bulk-apply" className="button button-primary" disabled={applying || !!running} onClick={apply}>
                            {applying ? __('Applying…', 'wacdmg-ai-content-assistant') : __('Apply selected', 'wacdmg-ai-content-assistant')}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};

function Outcome({ outcome }) {
    const lines = [];
    if (outcome.applied.length) {
        lines.push(['success', sprintf(/* translators: %s: comma-separated field names. */ __('Applied: %s.', 'wacdmg-ai-content-assistant'), listText(outcome.applied))]);
    }
    if (outcome.kept.length) {
        lines.push(['neutral', sprintf(/* translators: %s: comma-separated field names. */ __('Kept the existing value: %s.', 'wacdmg-ai-content-assistant'), listText(outcome.kept))]);
    }
    if (outcome.conflicts.length) {
        lines.push(['warning', sprintf(/* translators: %s: comma-separated field names. */ __('Not applied because the product changed after it was checked: %s. Compare it with the current text and tick it again only if you still want to replace it.', 'wacdmg-ai-content-assistant'), listText(outcome.conflicts))]);
    }
    if (outcome.failed.length) {
        lines.push(['error', outcome.message || sprintf(/* translators: %s: comma-separated field names. */ __('Could not be saved: %s.', 'wacdmg-ai-content-assistant'), listText(outcome.failed))]);
    }
    return (
        <ul className="wacdmg-bulk-results">
            {lines.map(([tone, text], i) => <li key={i}><Status tone={tone}>{text}</Status></li>)}
        </ul>
    );
}

/** The product's current value for a field, as text, for comparison. */
const currentValue = (field, product) => {
    if (field === 'content') return product.content || '';
    if (field === 'excerpt') return product.excerpt || '';
    if (field === 'tags') return (product.tag_names || []).join(', ');
    if (field === 'categories') return (product.category_names || []).join(', ');
    const seo = product.seo_current || {};
    return [seo.seo_title, seo.meta_description].filter(Boolean).join(' — ');
};

function BulkField({ uid, field, product, value, checks, conflict, checked, disabled, onToggle, onChange }) {
    const replaces = field === 'content' && product.description_state === 'thin';
    const original = useRef(value).current;
    let label = fieldLabel(field);
    if (conflict) {
        label = sprintf(/* translators: %s: field name. */ __('%s: replace the newer text with this suggestion', 'wacdmg-ai-content-assistant'), fieldLabel(field));
    } else if (replaces) {
        label = __('Description (replaces the current short text)', 'wacdmg-ai-content-assistant');
    }
    let editor;
    if (field === 'seo') {
        editor = (
            <>
                <div className="wacdmg-field">
                    <label htmlFor={`${uid}-t`}>{__('SEO title', 'wacdmg-ai-content-assistant')} <span className="wacdmg-count">{sprintf(/* translators: 1: current length, 2: recommended length. */ __('%1$d / about %2$d characters', 'wacdmg-ai-content-assistant'), charCount(value.seo_title), 60)}</span></label>
                    <input id={`${uid}-t`} type="text" className="wacdmg-control" dir="auto" value={value.seo_title} disabled={disabled} onChange={(e) => onChange({ ...value, seo_title: e.target.value })} />
                </div>
                <div className="wacdmg-field">
                    <label htmlFor={`${uid}-d`}>{__('Meta description', 'wacdmg-ai-content-assistant')} <span className="wacdmg-count">{sprintf(/* translators: 1: current length, 2: recommended length. */ __('%1$d / about %2$d characters', 'wacdmg-ai-content-assistant'), charCount(value.meta_description), 155)}</span></label>
                    <textarea id={`${uid}-d`} className="wacdmg-control" dir="auto" rows={2} value={value.meta_description} disabled={disabled} onChange={(e) => onChange({ ...value, meta_description: e.target.value })} />
                </div>
            </>
        );
    } else if (field === 'tags' || field === 'categories') {
        editor = (
            <input
                id={`${uid}-v`}
                type="text"
                className="wacdmg-control"
                dir="auto"
                aria-label={sprintf(/* translators: %s: field name. */ __('%s, separated by commas', 'wacdmg-ai-content-assistant'), fieldLabel(field))}
                value={value}
                disabled={disabled}
                onChange={(e) => onChange(e.target.value)}
            />
        );
    } else if (field === 'content') {
        editor = disabled
            ? <div className="wacdmg-review-content" dir="auto" dangerouslySetInnerHTML={{ __html: sanitizeAiHtml(value) }} />
            : <HtmlReviewField value={value} onChange={onChange} original={original} label={fieldLabel(field)} rows={8} />;
    } else {
        editor = (
            <textarea
                id={`${uid}-v`}
                className="wacdmg-control"
                dir="auto"
                rows={3}
                aria-label={fieldLabel(field)}
                value={value}
                disabled={disabled}
                onChange={(e) => onChange(e.target.value)}
            />
        );
    }
    const now = currentValue(field, product);
    return (
        <div className={`wacdmg-bulk-field${conflict ? ' is-conflict' : ''}`} data-field={field}>
            <div className="wacdmg-bulk-field-head">
                <label>
                    <input type="checkbox" checked={checked} disabled={disabled} onChange={onToggle} />
                    {label}
                </label>
            </div>
            {conflict && (
                <div className="wacdmg-bulk-compare" role="group" aria-label={__('Current text and suggestion', 'wacdmg-ai-content-assistant')}>
                    <p className="wacdmg-hint is-warning">
                        {sprintf(/* translators: %s: field name. */ __('The %s changed after it was checked, so it was not replaced. Compare the current text with the suggestion; tick the box only if the suggestion should replace it.', 'wacdmg-ai-content-assistant'), fieldLabel(field).toLowerCase())}
                    </p>
                    <div className="wacdmg-bulk-current" dir="auto">
                        <strong>{__('Current', 'wacdmg-ai-content-assistant')}</strong>
                        <span>{now ? excerptOf(now, 400) : __('(empty)', 'wacdmg-ai-content-assistant')}</span>
                    </div>
                </div>
            )}
            {checks && <ReviewHints warnings={checks.warnings} limited={checks.limited} />}
            {editor}
            {replaces && !conflict && (
                <p className="wacdmg-bulk-current">
                    {sprintf(/* translators: %s: start of the current description. */ __('Current: %s', 'wacdmg-ai-content-assistant'), excerptOf(product.content, 200))}
                </p>
            )}
        </div>
    );
}

export default BulkFill;
