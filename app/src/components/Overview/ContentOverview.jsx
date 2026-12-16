import React, { useEffect, useRef, useState } from 'react';
import { __, sprintf, _n } from '@wordpress/i18n';
import { callWpApi, apiErrorMessage } from '../../utils/callWpApi';
import { Notice, Loading, Spinner, formatDateTime, formatNumber } from '../../ui';

const SEO_NAMES = { yoast: 'Yoast SEO', rankmath: 'Rank Math', aioseo: 'All in One SEO', seopress: 'SEOPress' };

const withParams = (url, params) => {
    if (!url) {
        return '';
    }
    const qs = Object.keys(params).map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`).join('&');
    return url + (url.indexOf('?') === -1 ? '?' : '&') + qs;
};

/**
 * Content Overview: catalogue counts calculated on request, in small batches.
 * Loading the page only reads the stored result; it never starts a scan or calls an AI provider.
 */
const ContentOverview = () => {
    const [state, setState] = useState(null);
    const [error, setError] = useState('');
    const [scanning, setScanning] = useState(false);
    const stopRef = useRef(false);

    useEffect(() => {
        let alive = true;
        callWpApi('/content-insights', 'GET')
            .then((res) => { if (alive) setState((res && res.data) || { status: 'none' }); })
            .catch((e) => { if (alive) setError(apiErrorMessage(e, __('Could not load the Content Overview.', 'wacdmg-ai-content-assistant'))); });
        return () => { alive = false; stopRef.current = true; };
    }, []);

    // resume: continue a check that was interrupted (page closed or reloaded while it ran).
    const scan = async (resume = false) => {
        setError('');
        setScanning(true);
        stopRef.current = false;
        try {
            let res;
            let next = { status: 'running' };
            if (!resume) {
                res = await callWpApi('/content-insights-scan', 'POST', { action: 'start' });
                next = (res && res.data) || {};
                setState(next);
            }
            let guard = 0;
            while (!stopRef.current && next.status === 'running' && guard < 2000) {
                guard += 1;
                if (next.busy) {
                    await new Promise((r) => setTimeout(r, 1500));
                }
                res = await callWpApi('/content-insights-scan', 'POST', { action: 'continue' });
                next = (res && res.data) || {};
                setState(next);
            }
        } catch (e) {
            setError(apiErrorMessage(e, __('The scan stopped. The previous result is not complete.', 'wacdmg-ai-content-assistant')));
        } finally {
            setScanning(false);
        }
    };

    const titleId = 'wacdmg-insights-title';
    const header = (
        <div className="wacdmg-page-title">
            <h2 id={titleId}>{__('Content Overview', 'wacdmg-ai-content-assistant')}</h2>
        </div>
    );

    if (!state && !error) {
        return (
            <section className="wacdmg-panel wacdmg-insights" aria-labelledby={titleId}>
                {header}
                <Loading text={__('Loading…', 'wacdmg-ai-content-assistant')} />
            </section>
        );
    }

    const status = state ? state.status : 'error';
    if (status === 'unsupported') {
        return null;
    }

    const counts = (state && state.counts) || {};
    // A stored "running" state without a request in progress here means the check was interrupted.
    const running = scanning;
    const interrupted = status === 'running' && !scanning;
    const done = status === 'done';
    const total = (state && state.total) || 0;
    const processed = (state && state.processed) || 0;
    const percent = total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0;
    const seo = state && (done ? state.scannedSeo : state.seoTarget);
    const thin = (state && state.thinChars) || 160;

    const bulkLink = (metric) => {
        const ids = state && state.sample && state.sample[metric];
        return ids && ids.length ? withParams(state.bulkFillUrl, { wacdmg_ids: ids.join(',') }) : '';
    };

    const rows = [
        { metric: 'missing_description', label: __('Products without a description', 'wacdmg-ai-content-assistant'), bulk: true },
        {
            metric: 'short_description',
            label: sprintf(/* translators: %s: number of characters. */ __('Descriptions shorter than %s characters', 'wacdmg-ai-content-assistant'), formatNumber(thin)),
            bulk: true,
        },
        { metric: 'missing_short', label: __('Products without a short description', 'wacdmg-ai-content-assistant'), bulk: true },
        { metric: 'missing_seo', label: __('Products without an SEO title or meta description', 'wacdmg-ai-content-assistant'), bulk: true, seo: true },
        { metric: 'missing_alt', label: __('Product images without alt text', 'wacdmg-ai-content-assistant'), image: true },
    ];

    return (
        <section className="wacdmg-panel wacdmg-insights" aria-labelledby={titleId} aria-busy={running ? 'true' : 'false'}>
            {header}
            <p className="wacdmg-panel-intro">
                {__('Counts of product content that is missing or short. They are calculated only when you ask, in batches, without any AI request.', 'wacdmg-ai-content-assistant')}
            </p>

            {error && <Notice tone="error"><p>{error}</p></Notice>}
            {status === 'error' && !error && (
                <Notice tone="error"><p>{__('The last scan did not finish. Run it again.', 'wacdmg-ai-content-assistant')}</p></Notice>
            )}
            {done && state.stale && !running && (
                <Notice tone="info">
                    <p>{__('Products have changed since these counts were calculated. Refresh to update them.', 'wacdmg-ai-content-assistant')}</p>
                </Notice>
            )}

            {interrupted && (
                <Notice tone="warning">
                    <p>
                        {total > 0
                            ? sprintf(/* translators: 1: products checked, 2: total products. */ __('The last check stopped after %1$s of %2$s products, for example because the page was closed. Continue it to finish the counts.', 'wacdmg-ai-content-assistant'), formatNumber(processed), formatNumber(total))
                            : __('The last check stopped before it finished. Continue it to finish the counts.', 'wacdmg-ai-content-assistant')}
                    </p>
                </Notice>
            )}

            {status === 'none' && !running && (
                <p className="wacdmg-muted" id="wacdmg-insights-empty">{__('No counts yet. Scanning reads your products in batches of 500 and may take a moment on large stores.', 'wacdmg-ai-content-assistant')}</p>
            )}

            {running && (
                <div className="wacdmg-insights-progress" role="status">
                    <Spinner />
                    <span>
                        {total > 0
                            ? sprintf(/* translators: 1: products checked, 2: total products. */ __('Checked %1$s of %2$s products…', 'wacdmg-ai-content-assistant'), formatNumber(processed), formatNumber(total))
                            : __('Starting…', 'wacdmg-ai-content-assistant')}
                    </span>
                    {total > 0 && <div className="wacdmg-meter" aria-hidden="true"><span style={{ width: `${percent}%` }} /></div>}
                </div>
            )}

            {done && !running && (
                <>
                    {total === 0 ? (
                        <p className="wacdmg-muted">{__('There are no products to check yet.', 'wacdmg-ai-content-assistant')}</p>
                    ) : (
                        <table className="wacdmg-insights-table">
                            <caption className="screen-reader-text">{__('Product content counts', 'wacdmg-ai-content-assistant')}</caption>
                            <tbody>
                                {rows.map((row) => {
                                    const n = counts[row.metric] || 0;
                                    if (row.seo && !seo) {
                                        return (
                                            <tr key={row.metric} data-metric={row.metric}>
                                                <th scope="row">{row.label}</th>
                                                <td className="wacdmg-insights-count">—</td>
                                                <td className="wacdmg-insights-actions wacdmg-muted">{__('Not checked: no supported SEO plugin is active.', 'wacdmg-ai-content-assistant')}</td>
                                            </tr>
                                        );
                                    }
                                    const listUrl = row.image
                                        ? withParams(state.mediaUrl, { wacdmg_insight: row.metric })
                                        : withParams(state.productsUrl, { wacdmg_insight: row.metric });
                                    const bulk = row.bulk && n > 0 ? bulkLink(row.metric) : '';
                                    return (
                                        <tr key={row.metric} data-metric={row.metric} className={n > 0 ? 'has-items' : 'is-clear'}>
                                            <th scope="row">
                                                {row.label}
                                                {row.seo && <span className="wacdmg-help">{sprintf(/* translators: %s: SEO plugin name. */ __('Checked in %s', 'wacdmg-ai-content-assistant'), SEO_NAMES[seo] || seo)}</span>}
                                            </th>
                                            <td className="wacdmg-insights-count">{formatNumber(n)}</td>
                                            <td className="wacdmg-insights-actions">
                                                {n > 0 ? (
                                                    <>
                                                        <a href={listUrl}>{row.image ? __('View images', 'wacdmg-ai-content-assistant') : __('View products', 'wacdmg-ai-content-assistant')}</a>
                                                        {bulk && (
                                                            <a href={bulk} className="wacdmg-insights-bulk">
                                                                {sprintf(
                                                                    /* translators: %s: number of products (at most 20). */
                                                                    _n('Bulk Fill %s product', 'Bulk Fill first %s products', Math.min(20, n), 'wacdmg-ai-content-assistant'),
                                                                    formatNumber(Math.min(20, n))
                                                                )}
                                                            </a>
                                                        )}
                                                    </>
                                                ) : (
                                                    <span className="wacdmg-muted">{__('None', 'wacdmg-ai-content-assistant')}</span>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    )}
                    <p className="wacdmg-help" id="wacdmg-insights-meta">
                        {sprintf(
                            /* translators: 1: number of products, 2: number of images, 3: date and time. */
                            __('%1$s products and %2$s images checked · calculated %3$s', 'wacdmg-ai-content-assistant'),
                            formatNumber(counts.products || total),
                            formatNumber(counts.images || 0),
                            formatDateTime(state.calculatedAt ? new Date(state.calculatedAt * 1000).toISOString() : '')
                        )}
                    </p>
                </>
            )}

            <div className="wacdmg-actions">
                <button
                    type="button"
                    className={done || status === 'error' ? 'button' : 'button button-primary'}
                    onClick={() => scan(interrupted)}
                    disabled={running}
                    data-action="scan-content"
                >
                    {interrupted
                        ? __('Continue checking', 'wacdmg-ai-content-assistant')
                        : (done ? __('Refresh counts', 'wacdmg-ai-content-assistant') : __('Check product content', 'wacdmg-ai-content-assistant'))}
                </button>
            </div>
        </section>
    );
};

export default ContentOverview;
