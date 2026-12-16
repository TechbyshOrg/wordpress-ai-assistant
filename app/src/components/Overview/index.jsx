import React, { useEffect, useState } from 'react';
import { __, sprintf } from '@wordpress/i18n';
import { callWpApi } from '../../utils/callWpApi';
import { Status, Notice, Loading, formatDateTime, formatNumber } from '../../ui';
import ProviderConnection from '../ProviderConnection';
import ContentOverview from './ContentOverview';

const cfg = () => window.wacdmgAdmin || {};

const connectionStatus = (connection) => {
    if (!connection || connection.status === 'not_configured') {
        return { tone: 'neutral', text: __('Not connected', 'wacdmg-ai-content-assistant') };
    }
    if (connection.status === 'connected') {
        return { tone: 'success', text: __('Connected', 'wacdmg-ai-content-assistant') };
    }
    return { tone: 'warning', text: __('Saved, not tested', 'wacdmg-ai-content-assistant') };
};

/** Next steps after connecting: products when WooCommerce is active, posts otherwise. */
const NextSteps = () => {
    const urls = cfg().urls || {};
    return (
        <ul className="wacdmg-links">
            {urls.products ? (
                <li>
                    <a href={urls.products}>{__('Open your products', 'wacdmg-ai-content-assistant')}</a>
                    <span>{__('Edit a product and choose “Write with AI” above the description.', 'wacdmg-ai-content-assistant')}</span>
                </li>
            ) : urls.posts ? (
                <li>
                    <a href={urls.posts}>{__('Open your posts', 'wacdmg-ai-content-assistant')}</a>
                    <span>{__('Edit a post and use the AI tools in the editor sidebar or above the content.', 'wacdmg-ai-content-assistant')}</span>
                </li>
            ) : null}
            {urls.bulkFill && (
                <li>
                    <a href={urls.bulkFill}>{__('Fill empty product content in bulk', 'wacdmg-ai-content-assistant')}</a>
                    <span>{__('Generate missing descriptions, tags and SEO for up to 20 products, then review before applying.', 'wacdmg-ai-content-assistant')}</span>
                </li>
            )}
            {urls.settings && (
                <li>
                    <a href={`${urls.settings}#writing`}>{__('Set your writing preferences', 'wacdmg-ai-content-assistant')}</a>
                    <span>{__('Default tone and output language for every editor.', 'wacdmg-ai-content-assistant')}</span>
                </li>
            )}
        </ul>
    );
};

const Setup = ({ onConnected, onDismiss }) => {
    const [settings, setSettings] = useState(null);
    const [loadError, setLoadError] = useState('');

    useEffect(() => {
        callWpApi('/get-settings', 'GET')
            .then((res) => setSettings((res && res.data) || {}))
            .catch((e) => setLoadError((e && e.message) || __('Could not load the settings.', 'wacdmg-ai-content-assistant')));
    }, []);

    return (
        <div className="wacdmg-overview">
            <section className="wacdmg-panel wacdmg-onboarding" aria-labelledby="wacdmg-setup-title">
                <h2 id="wacdmg-setup-title">{__('Connect your AI provider', 'wacdmg-ai-content-assistant')}</h2>
                <p className="wacdmg-panel-intro">
                    {__('Use your own API key to generate and review content inside WordPress. Nothing is written to your site until you apply it.', 'wacdmg-ai-content-assistant')}
                </p>
                {loadError && <Notice tone="error"><p>{loadError}</p></Notice>}
                {!settings && !loadError && <Loading text={__('Loading…', 'wacdmg-ai-content-assistant')} />}
                {settings && (
                    <ProviderConnection
                        settings={settings}
                        connection={null}
                        compact
                        headingId="wacdmg-setup-title"
                        onConnected={onConnected}
                    />
                )}
                <hr className="wacdmg-divider" />
                <button type="button" className="wacdmg-link-button" onClick={onDismiss} data-action="dismiss-setup">
                    {__('Skip setup for now', 'wacdmg-ai-content-assistant')}
                </button>
            </section>

            <aside className="wacdmg-panel" aria-labelledby="wacdmg-how-title">
                <h2 id="wacdmg-how-title">{__('How it works', 'wacdmg-ai-content-assistant')}</h2>
                <ol className="wacdmg-steps">
                    <li>{__('Connect your provider.', 'wacdmg-ai-content-assistant')}</li>
                    <li>{cfg().hasWoo ? __('Open a product or post.', 'wacdmg-ai-content-assistant') : __('Open a post or page.', 'wacdmg-ai-content-assistant')}</li>
                    <li>{__('Review the suggestion, then apply it.', 'wacdmg-ai-content-assistant')}</li>
                </ol>
                <hr className="wacdmg-divider" />
                <h3 className="wacdmg-panel-title">{__('Billing and privacy', 'wacdmg-ai-content-assistant')}</h3>
                <p className="wacdmg-muted">
                    {__('Your provider bills your own account for each request; this plugin adds no fees. When you generate, the text you work on (such as a product name or description) is sent to the provider you choose, under its privacy terms.', 'wacdmg-ai-content-assistant')}
                </p>
            </aside>
        </div>
    );
};

const Connected = ({ connection }) => (
    <div className="wacdmg-overview">
        <section className="wacdmg-panel" aria-labelledby="wacdmg-connected-title">
            <h2 id="wacdmg-connected-title">{__('You are connected', 'wacdmg-ai-content-assistant')}</h2>
            <p className="wacdmg-panel-intro">
                {connection && connection.model
                    ? sprintf(/* translators: %s: model ID. */ __('Generation will use %s. You can change it at any time in Settings.', 'wacdmg-ai-content-assistant'), connection.model)
                    : __('You can change the provider at any time in Settings.', 'wacdmg-ai-content-assistant')}
            </p>
            <NextSteps />
        </section>
    </div>
);

const Dashboard = ({ data, onReopenSetup }) => {
    const urls = cfg().urls || {};
    const connection = data.connection || {};
    const st = connectionStatus(connection);
    const configured = connection.status && connection.status !== 'not_configured';
    const limit = data.dailyLimit || 0;
    const percent = limit > 0 ? Math.min(100, Math.round((data.usageToday / limit) * 100)) : 0;

    return (
        <div className="wacdmg-overview">
            <div className="wacdmg-stack">
                {!configured && (
                    <Notice
                        tone="warning"
                        actions={<button type="button" className="button button-small" onClick={onReopenSetup}>{__('Connect a provider', 'wacdmg-ai-content-assistant')}</button>}
                    >
                        <p>{__('No AI provider is connected yet, so AI tools in the editors cannot generate content.', 'wacdmg-ai-content-assistant')}</p>
                    </Notice>
                )}
                <section className="wacdmg-panel" aria-labelledby="wacdmg-status-title">
                    <div className="wacdmg-page-title">
                        <h2 id="wacdmg-status-title">{__('AI provider', 'wacdmg-ai-content-assistant')}</h2>
                        {urls.settings && <a href={urls.settings}>{__('Change', 'wacdmg-ai-content-assistant')}</a>}
                    </div>
                    <dl className="wacdmg-facts">
                        <div>
                            <dt>{__('Provider', 'wacdmg-ai-content-assistant')}</dt>
                            <dd>{configured ? data.providerLabel : '—'}</dd>
                        </div>
                        <div>
                            <dt>{__('Model', 'wacdmg-ai-content-assistant')}</dt>
                            <dd className="wacdmg-ltr">{configured && connection.model ? connection.model : '—'}</dd>
                        </div>
                        <div>
                            <dt>{__('Connection', 'wacdmg-ai-content-assistant')}</dt>
                            <dd>
                                <Status tone={st.tone}>{st.text}</Status>
                                {connection.status === 'connected' && connection.checked_at && (
                                    <div className="wacdmg-help">
                                        {sprintf(/* translators: %s: date and time. */ __('Tested %s', 'wacdmg-ai-content-assistant'), formatDateTime(connection.checked_at))}
                                    </div>
                                )}
                            </dd>
                        </div>
                        <div>
                            <dt>{__('Images', 'wacdmg-ai-content-assistant')}</dt>
                            <dd>
                                {data.imageReady
                                    ? (data.imageProvider === 'together' ? 'FLUX (Together.ai)' : 'OpenAI GPT Image')
                                    : <span className="wacdmg-muted">{__('Not set up', 'wacdmg-ai-content-assistant')}</span>}
                            </dd>
                        </div>
                    </dl>
                </section>

                {cfg().canInsights && <ContentOverview />}

                <section className="wacdmg-panel" aria-labelledby="wacdmg-usage-title">
                    <div className="wacdmg-page-title">
                        <h2 id="wacdmg-usage-title">{__('Usage', 'wacdmg-ai-content-assistant')}</h2>
                        {urls.usageLog && <a href={urls.usageLog}>{__('View usage log', 'wacdmg-ai-content-assistant')}</a>}
                    </div>
                    <dl className="wacdmg-facts">
                        <div>
                            <dt>{__('Today', 'wacdmg-ai-content-assistant')}</dt>
                            <dd>
                                {limit > 0
                                    ? sprintf(/* translators: 1: requests today, 2: daily limit. */ __('%1$s of %2$s requests', 'wacdmg-ai-content-assistant'), formatNumber(data.usageToday), formatNumber(limit))
                                    : formatNumber(data.usageToday)}
                                {limit > 0 && (
                                    <div className="wacdmg-meter" role="img" aria-label={sprintf(
                                        /* translators: %d: percentage of the daily limit used. */
                                        __('%d%% of the daily limit used', 'wacdmg-ai-content-assistant'), percent)}
                                    >
                                        <span style={{ width: `${percent}%` }} />
                                    </div>
                                )}
                            </dd>
                        </div>
                        <div>
                            <dt>{__('This month', 'wacdmg-ai-content-assistant')}</dt>
                            <dd>{formatNumber(data.usageMonth)}</dd>
                        </div>
                        <div>
                            <dt>{__('Daily limit', 'wacdmg-ai-content-assistant')}</dt>
                            <dd>{limit > 0 ? formatNumber(limit) : __('No limit', 'wacdmg-ai-content-assistant')}</dd>
                        </div>
                        <div>
                            <dt>{__('Auto SEO on publish', 'wacdmg-ai-content-assistant')}</dt>
                            <dd>{data.autoSeo ? __('On', 'wacdmg-ai-content-assistant') : __('Off', 'wacdmg-ai-content-assistant')}</dd>
                        </div>
                    </dl>
                    <p className="wacdmg-help">
                        {__('Counts requests sent from this site. Your provider’s dashboard shows actual billing.', 'wacdmg-ai-content-assistant')}
                    </p>
                </section>
            </div>

            <aside className="wacdmg-panel" aria-labelledby="wacdmg-shortcuts-title">
                <h2 id="wacdmg-shortcuts-title">{__('Shortcuts', 'wacdmg-ai-content-assistant')}</h2>
                <ul className="wacdmg-links">
                    {urls.products && (
                        <li>
                            <a href={urls.products}>{__('Products', 'wacdmg-ai-content-assistant')}</a>
                            <span>{__('Open a product and choose “Write with AI”.', 'wacdmg-ai-content-assistant')}</span>
                        </li>
                    )}
                    {!urls.products && urls.posts && (
                        <li>
                            <a href={urls.posts}>{__('Posts', 'wacdmg-ai-content-assistant')}</a>
                            <span>{__('Open a post to use the AI tools in the editor.', 'wacdmg-ai-content-assistant')}</span>
                        </li>
                    )}
                    {urls.bulkFill && (
                        <li>
                            <a href={urls.bulkFill}>{__('Bulk Fill', 'wacdmg-ai-content-assistant')}</a>
                            <span>{__('Fill empty product fields for up to 20 products at once.', 'wacdmg-ai-content-assistant')}</span>
                        </li>
                    )}
                    <li>
                        <a href={urls.imageGenerator}>{__('Image Generator', 'wacdmg-ai-content-assistant')}</a>
                        <span>{__('Create images and save them to the Media Library.', 'wacdmg-ai-content-assistant')}</span>
                    </li>
                    <li>
                        <a href={urls.templates}>{__('Templates', 'wacdmg-ai-content-assistant')}</a>
                        <span>{__('Reusable prompts for descriptions, posts and SEO.', 'wacdmg-ai-content-assistant')}</span>
                    </li>
                    <li>
                        <a href={urls.settings}>{__('Settings', 'wacdmg-ai-content-assistant')}</a>
                        <span>{__('Provider, writing preferences, SEO and limits.', 'wacdmg-ai-content-assistant')}</span>
                    </li>
                </ul>
            </aside>
        </div>
    );
};

const Overview = () => {
    const initial = cfg().overview || {};
    const [data, setData] = useState(initial);
    const [mode, setMode] = useState(() => {
        const unconfigured = !initial.connection || initial.connection.status === 'not_configured';
        return unconfigured && !initial.setupDismissed ? 'setup' : 'dashboard';
    });

    const dismiss = async (dismissed = true) => {
        setMode(dismissed ? 'dashboard' : 'setup');
        setData((prev) => ({ ...prev, setupDismissed: dismissed }));
        try {
            await callWpApi('/dismiss-setup', 'POST', { dismissed });
        } catch (e) {
            // Only affects whether setup shows next time.
        }
    };

    const onConnected = (connection) => {
        setData((prev) => ({ ...prev, connection: connection || prev.connection }));
        setMode('connected');
    };

    if (mode === 'setup') {
        return <Setup onConnected={onConnected} onDismiss={() => dismiss(true)} />;
    }
    if (mode === 'connected') {
        return <Connected connection={data.connection} />;
    }
    return <Dashboard data={data} onReopenSetup={() => dismiss(false)} />;
};

export default Overview;
