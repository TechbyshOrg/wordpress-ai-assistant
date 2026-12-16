import React from 'react';
import ReactDOM from 'react-dom';
import DescriptionGenerator from './components/DescriptionGenerator';
import Overview from './components/Overview';
import Settings from './components/Settings';
import ImageGenerator from './components/ImageGenerator';
import ContentTemplates from './components/ContentTemplates';
import UsageLog from './components/UsageLog';
import TermAssistant from './components/TermAssistant';
import BulkFill from './components/BulkFill';

/**
 * Render with the React that WordPress provides (no React is bundled).
 * WordPress 6.2+ ships React 18+ (createRoot); WordPress 6.0/6.1 ship React 17 (render).
 */
const renderInto = (container, element) => {
    if (typeof ReactDOM.createRoot === 'function') {
        ReactDOM.createRoot(container).render(element);
    } else {
        ReactDOM.render(element, container);
    }
};

const mountApp = (elementId, Component) => {
    const container = document.getElementById(elementId);
    if (!container) {
        return;
    }
    renderInto(container, <Component />);
};

const start = () => {
    // Classic post and product editors.
    mountApp('wacdmg-description-container', DescriptionGenerator);

    // Plugin pages.
    mountApp('wacdmg-overview-container', Overview);
    mountApp('wacdmg-settings-container', Settings);
    mountApp('wacdmg-image-generator-container', ImageGenerator);
    mountApp('wacdmg-templates-container', ContentTemplates);
    mountApp('wacdmg-usage-log-container', UsageLog);
    mountApp('wacdmg-term-container', TermAssistant);
    mountApp('wacdmg-bulk-fill-container', BulkFill);
};

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
} else {
    start();
}
