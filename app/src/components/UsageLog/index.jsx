import React, { useState, useEffect } from 'react';
import { __, _n, sprintf } from '@wordpress/i18n';
import { callWpApi, apiErrorMessage } from '../../utils/callWpApi';
import { Notice, InlineConfirm, Loading, formatNumber } from '../../ui';

/** Translated label for a usage type recorded by wacdmg_log_usage(). */
const typeLabel = (type) => {
    const labels = {
        description: __('Descriptions and text', 'wacdmg-ai-content-assistant'),
        short_description: __('Short descriptions', 'wacdmg-ai-content-assistant'),
        tags: __('Tags', 'wacdmg-ai-content-assistant'),
        categories: __('Categories', 'wacdmg-ai-content-assistant'),
        attributes: __('Attributes', 'wacdmg-ai-content-assistant'),
        seo_meta: __('SEO meta', 'wacdmg-ai-content-assistant'),
        alt_text: __('Alt text and captions', 'wacdmg-ai-content-assistant'),
        image: __('Images', 'wacdmg-ai-content-assistant'),
        chat: __('Chat', 'wacdmg-ai-content-assistant'),
        improve: __('Improvements', 'wacdmg-ai-content-assistant'),
        auto_seo: __('Auto SEO on publish', 'wacdmg-ai-content-assistant'),
    };
    return labels[type] || String(type).replace(/_/g, ' ');
};

const sum = (obj) => Object.values(obj || {}).reduce((a, b) => a + (Number(b) || 0), 0);

/** Adds up token records { input, output, total, reported, unreported } for the given days. */
const addTokens = (records) => records.reduce((acc, r) => ({
    input: acc.input + (Number(r && r.input) || 0),
    output: acc.output + (Number(r && r.output) || 0),
    total: acc.total + (Number(r && r.total) || 0),
    reported: acc.reported + (Number(r && r.reported) || 0),
    unreported: acc.unreported + (Number(r && r.unreported) || 0),
}), { input: 0, output: 0, total: 0, reported: 0, unreported: 0 });

/** Token cell: numbers only when the provider reported them; never estimated. */
const TokenCell = ({ t }) => {
    if (!t || !t.reported) {
        return <span className="wacdmg-muted" title={__('The provider did not report token counts.', 'wacdmg-ai-content-assistant')}>—</span>;
    }
    return (
        <>
            {formatNumber(t.total)}
            <span className="wacdmg-help wacdmg-token-split">
                {sprintf(/* translators: 1: input tokens, 2: output tokens. */ __('%1$s in · %2$s out', 'wacdmg-ai-content-assistant'), formatNumber(t.input), formatNumber(t.output))}
                {t.unreported > 0 && ` · ${sprintf(
                    /* translators: %s: number of requests. */
                    _n('%s request not reported', '%s requests not reported', t.unreported, 'wacdmg-ai-content-assistant'),
                    formatNumber(t.unreported)
                )}`}
            </span>
        </>
    );
};

const UsageLog = () => {
    const [usage, setUsage] = useState(null);
    const [loading, setLoading] = useState(true);
    const [message, setMessage] = useState(null);
    const [confirmReset, setConfirmReset] = useState(false);

    useEffect(() => {
        callWpApi('/get-usage', 'GET')
            .then((res) => { if (res.success) setUsage(res.data || {}); })
            .catch((e) => setMessage({ tone: 'error', text: apiErrorMessage(e, __('Could not load the usage log.', 'wacdmg-ai-content-assistant')) }))
            .then(() => setLoading(false));
    }, []);

    const reset = async () => {
        setConfirmReset(false);
        try {
            await callWpApi('/reset-usage', 'POST');
            setUsage({});
            setMessage({ tone: 'success', text: __('Usage statistics were reset.', 'wacdmg-ai-content-assistant') });
        } catch (e) {
            setMessage({ tone: 'error', text: apiErrorMessage(e, __('Could not reset the usage statistics.', 'wacdmg-ai-content-assistant')) });
        }
    };

    if (loading) {
        return <Loading text={__('Loading usage…', 'wacdmg-ai-content-assistant')} />;
    }

    const today = (usage && usage.today_date) || (window.wacdmgAdmin && window.wacdmgAdmin.wpDate) || '';
    const month = (usage && usage.month_date) || (window.wacdmgAdmin && window.wacdmgAdmin.wpMonth) || '';
    const daily = (usage && usage.daily) || {};
    const byType = (usage && usage.by_type) || {};
    const empty = !usage || !usage.total;
    const days = Object.keys(daily).sort((a, b) => b.localeCompare(a)).slice(0, 30);
    const tokens = (usage && usage.tokens && typeof usage.tokens === 'object') ? usage.tokens : {};
    const monthTokens = addTokens(Object.keys(tokens).filter((d) => month && d.indexOf(month) === 0).map((d) => tokens[d]));

    return (
        <>
            <div className="wacdmg-page-title">
                <h2>{__('Usage log', 'wacdmg-ai-content-assistant')}</h2>
                <p>{__('AI requests sent from this site, counted locally. Your provider’s dashboard shows what you are billed.', 'wacdmg-ai-content-assistant')}</p>
            </div>
            {message && <Notice tone={message.tone}><p>{message.text}</p></Notice>}

            {empty ? (
                <div className="wacdmg-empty">
                    <h3>{__('No usage yet', 'wacdmg-ai-content-assistant')}</h3>
                    <p>{__('Requests appear here after you generate content in the editors, Bulk Fill or the Image Generator.', 'wacdmg-ai-content-assistant')}</p>
                </div>
            ) : (
                <>
                    <section className="wacdmg-panel">
                        <dl className="wacdmg-facts">
                            <div><dt>{__('Today', 'wacdmg-ai-content-assistant')}</dt><dd>{formatNumber(sum(daily[today]))}</dd></div>
                            <div><dt>{__('This month', 'wacdmg-ai-content-assistant')}</dt><dd>{formatNumber((usage.monthly && usage.monthly[month]) || 0)}</dd></div>
                            <div><dt>{__('All time', 'wacdmg-ai-content-assistant')}</dt><dd>{formatNumber(usage.total)}</dd></div>
                            <div><dt>{__('Tokens this month', 'wacdmg-ai-content-assistant')}</dt><dd><TokenCell t={monthTokens} /></dd></div>
                        </dl>
                        <p className="wacdmg-help">
                            {__('Token counts are the numbers your provider returned with each text request; requests without them are shown as not reported and are not estimated. Images and failed requests have no token counts. No prompts or generated text are stored here.', 'wacdmg-ai-content-assistant')}
                        </p>
                    </section>

                    <section className="wacdmg-panel" aria-labelledby="wacdmg-usage-types">
                        <h2 id="wacdmg-usage-types">{__('By type', 'wacdmg-ai-content-assistant')}</h2>
                        <div className="wacdmg-table-wrap">
                            <table className="widefat striped">
                                <thead><tr><th scope="col">{__('Type', 'wacdmg-ai-content-assistant')}</th><th scope="col">{__('Requests', 'wacdmg-ai-content-assistant')}</th></tr></thead>
                                <tbody>
                                    {Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([type, count]) => (
                                        <tr key={type}><td>{typeLabel(type)}</td><td>{formatNumber(count)}</td></tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </section>

                    <section className="wacdmg-panel" aria-labelledby="wacdmg-usage-days">
                        <h2 id="wacdmg-usage-days">{__('Last 30 days', 'wacdmg-ai-content-assistant')}</h2>
                        <div className="wacdmg-table-wrap">
                            <table className="widefat striped">
                                <thead>
                                    <tr>
                                        <th scope="col">{__('Date', 'wacdmg-ai-content-assistant')}</th>
                                        <th scope="col">{__('Requests', 'wacdmg-ai-content-assistant')}</th>
                                        <th scope="col">{__('Tokens', 'wacdmg-ai-content-assistant')}</th>
                                        <th scope="col">{__('Details', 'wacdmg-ai-content-assistant')}</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {days.map((date) => (
                                        <tr key={date}>
                                            <td className="wacdmg-ltr">{date}</td>
                                            <td>{formatNumber(sum(daily[date]))}</td>
                                            <td><TokenCell t={tokens[date]} /></td>
                                            <td>{Object.entries(daily[date] || {}).map(([t, c]) => `${typeLabel(t)}: ${formatNumber(c)}`).join(' · ')}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </section>

                    <div style={{ marginBlockStart: '16px' }}>
                        {!confirmReset ? (
                            <button type="button" className="wacdmg-link-button is-destructive" onClick={() => setConfirmReset(true)}>
                                {__('Reset usage statistics', 'wacdmg-ai-content-assistant')}
                            </button>
                        ) : (
                            <InlineConfirm
                                message={__('Reset all usage statistics? This also resets today’s count toward the daily limit. It cannot be undone.', 'wacdmg-ai-content-assistant')}
                                confirmLabel={__('Reset statistics', 'wacdmg-ai-content-assistant')}
                                destructive
                                onConfirm={reset}
                                onCancel={() => setConfirmReset(false)}
                            />
                        )}
                    </div>
                </>
            )}
        </>
    );
};

export default UsageLog;
