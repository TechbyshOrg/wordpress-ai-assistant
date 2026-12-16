/**
 * Small shared UI pieces for the block editor panels: an inline confirmation (instead of
 * window.confirm), a panel notice with an optional "Open Settings" action, and a review box
 * for AI suggestions. Built on @wordpress/components so they follow the editor's styles.
 */
import { Fragment, useEffect, useRef, useState } from '@wordpress/element';
import { Button, Notice } from '@wordpress/components';
import { __ } from '@wordpress/i18n';
import { describeApiError } from '../utils/callWpApi';
import { sanitizeAiHtml } from '../utils/sanitizeHtml';

/** Notice state for an error thrown by callWpApi. */
export function errorNotice(error, fallback) {
    const info = describeApiError(error, fallback);
    return { text: info.message, status: 'error', settingsUrl: info.settingsUrl, details: info.details };
}

/** Renders { text, status, settingsUrl, details } as an inline notice; nothing when text is empty. */
export function PanelNotice({ notice, onRemove }) {
    if (!notice || !notice.text) {
        return null;
    }
    const status = ['success', 'error', 'warning', 'info'].includes(notice.status) ? notice.status : 'info';
    const actions = notice.settingsUrl
        ? [{ label: __('Open Settings', 'wacdmg-ai-content-assistant'), url: notice.settingsUrl }]
        : [];
    return (
        <div className="wacdmg-block-notice">
            <Notice status={status} isDismissible={!!onRemove} onRemove={onRemove} actions={actions}>
                {notice.text}
                {notice.details && (
                    <details className="wacdmg-error-details">
                        <summary>{__('Technical details', 'wacdmg-ai-content-assistant')}</summary>
                        <p dir="ltr">{notice.details}</p>
                    </details>
                )}
            </Notice>
        </div>
    );
}

/** Inline confirmation. Focuses the confirm button; Escape cancels. */
export function ConfirmBox({ message, confirmLabel, onConfirm, onCancel, destructive = false }) {
    const ref = useRef(null);
    useEffect(() => {
        const button = ref.current && ref.current.querySelector('[data-confirm]');
        if (button) {
            button.focus();
        }
    }, []);
    return (
        <div
            ref={ref}
            className="wacdmg-scope wacdmg-confirm"
            role="group"
            aria-label={__('Confirm', 'wacdmg-ai-content-assistant')}
            onKeyDown={(e) => {
                if (e.key === 'Escape') {
                    e.stopPropagation();
                    onCancel();
                }
            }}
        >
            <p>{message}</p>
            <Button data-confirm variant="primary" isDestructive={destructive} onClick={onConfirm}>
                {confirmLabel || __('Continue', 'wacdmg-ai-content-assistant')}
            </Button>
            <Button variant="tertiary" onClick={onCancel}>
                {__('Cancel', 'wacdmg-ai-content-assistant')}
            </Button>
        </div>
    );
}

/**
 * const [confirmNode, ask] = useConfirm();
 * ask(message, () => doIt(), { confirmLabel, destructive });  // render {confirmNode} where it belongs.
 */
export function useConfirm() {
    const [pending, setPending] = useState(null);
    const ask = (message, onConfirm, opts = {}) => setPending({ message, onConfirm, ...opts });
    const node = pending ? (
        <ConfirmBox
            message={pending.message}
            confirmLabel={pending.confirmLabel}
            destructive={pending.destructive}
            onConfirm={() => {
                const run = pending.onConfirm;
                setPending(null);
                run();
            }}
            onCancel={() => setPending(null)}
        />
    ) : null;
    return [node, ask, () => setPending(null)];
}

/**
 * Review box for a suggestion: preview (HTML, sanitized) or plain edit, then explicit actions.
 * `actions` is a list of { label, onClick, primary }. Exactly one should be primary.
 */
export function SuggestionBox({ label, value, onChange, html = true, actions = [], onDiscard, children }) {
    const [editing, setEditing] = useState(!html);
    return (
        <div className="wacdmg-scope wacdmg-review wacdmg-block-review" role="group" aria-label={label || __('AI suggestion', 'wacdmg-ai-content-assistant')}>
            <div className="wacdmg-review-head">
                <span className="wacdmg-review-label">{label || __('AI suggestion', 'wacdmg-ai-content-assistant')}</span>
                {html && (
                    <Button variant="link" onClick={() => setEditing(!editing)}>
                        {editing ? __('Preview', 'wacdmg-ai-content-assistant') : __('Edit', 'wacdmg-ai-content-assistant')}
                    </Button>
                )}
            </div>
            {editing ? (
                <textarea
                    className="wacdmg-review-editor"
                    aria-label={__('Edit the suggestion', 'wacdmg-ai-content-assistant')}
                    value={value}
                    rows={5}
                    onChange={(e) => onChange(e.target.value)}
                />
            ) : (
                <div className="wacdmg-review-content" dangerouslySetInnerHTML={{ __html: sanitizeAiHtml(value) }} />
            )}
            {children}
            <div className="wacdmg-review-actions">
                {actions.filter(Boolean).map((a, i) => (
                    <Button key={i} variant={a.primary ? 'primary' : 'secondary'} onClick={a.onClick} disabled={a.disabled}>
                        {a.label}
                    </Button>
                ))}
                {onDiscard && (
                    <Button variant="tertiary" onClick={onDiscard}>
                        {__('Discard', 'wacdmg-ai-content-assistant')}
                    </Button>
                )}
            </div>
            <p className="wacdmg-review-note">{__('Nothing has been changed yet.', 'wacdmg-ai-content-assistant')}</p>
        </div>
    );
}

/**
 * Accuracy hints for a suggestion: claims the product data does not support, and a note when
 * the product has few details. Review stays mandatory either way.
 */
export function ReviewHints({ warnings = [], limited = false }) {
    const list = Array.isArray(warnings) ? warnings.filter(Boolean) : [];
    if (!list.length && !limited) {
        return null;
    }
    return (
        <div className="wacdmg-scope wacdmg-review-hints">
            {list.map((w) => <p key={w} className="wacdmg-hint is-warning" role="status">{w}</p>)}
            {limited && (
                <p className="wacdmg-hint is-info">
                    {__('Few product details are known, so this text is kept short and general. Add attributes or a description for a more specific result.', 'wacdmg-ai-content-assistant')}
                </p>
            )}
        </div>
    );
}

export { Fragment };
