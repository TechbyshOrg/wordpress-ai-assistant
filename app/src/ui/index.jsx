import React, { useEffect, useRef, useState, useCallback } from 'react';
import { __ } from '@wordpress/i18n';

/**
 * Small shared component kit for the admin app (styles: css/admin-style.css).
 * WordPress buttons (.button, .button-primary) are used as they are.
 */

let idCounter = 0;
/** Stable unique id (React 17 compatible: no useId). */
export function useUid(prefix = 'wacdmg') {
    const ref = useRef('');
    if (!ref.current) {
        idCounter += 1;
        ref.current = `${prefix}-${idCounter}`;
    }
    return ref.current;
}

export function Icon({ name, className = '' }) {
    const cls = `wacdmg-icon ${className}`.trim();
    if (name === 'chevron') {
        return (
            <svg className={`${cls} wacdmg-chevron`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                <path d="M17.5 11.6 12 16l-5.5-4.4.9-1.2L12 14l4.5-3.6 1 1.2z" />
            </svg>
        );
    }
    // Sparkle: the plugin's single AI marker.
    return (
        <svg className={cls} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5zm6.5 11 .9 2.6 2.6.9-2.6.9-.9 2.6-.9-2.6-2.6-.9 2.6-.9.9-2.6z" />
        </svg>
    );
}

export function Spinner({ label }) {
    return (
        <span className="wacdmg-spinner" role={label ? 'img' : undefined} aria-label={label || undefined} aria-hidden={label ? undefined : 'true'} />
    );
}

/** Loading row with an optional Cancel button. Announced politely. */
export function Loading({ text, onCancel }) {
    return (
        <div className="wacdmg-loading" role="status" aria-live="polite">
            <Spinner />
            <span>{text}</span>
            {onCancel && (
                <button type="button" className="button button-small" onClick={onCancel}>
                    {__('Cancel', 'wacdmg-ai-content-assistant')}
                </button>
            )}
        </div>
    );
}

/**
 * Inline notice. tone: info | success | warning | error. Errors use role="alert".
 */
export function Notice({ tone = 'info', children, actions = null, className = '' }) {
    return (
        <div className={`wacdmg-notice is-${tone} ${className}`.trim()} role={tone === 'error' ? 'alert' : 'status'}>
            <div className="wacdmg-notice-body">{children}</div>
            {actions && <div className="wacdmg-notice-actions">{actions}</div>}
        </div>
    );
}

/** Error notice with an "Open Settings" link for setup errors. error: { message, settingsUrl } */
export function ErrorNotice({ error, onRetry = null }) {
    if (!error || !error.message) {
        return null;
    }
    const actions = (error.settingsUrl || onRetry) ? (
        <>
            {onRetry && (
                <button type="button" className="button button-small" onClick={onRetry}>
                    {__('Try again', 'wacdmg-ai-content-assistant')}
                </button>
            )}
            {error.settingsUrl && (
                <a className="button button-small" href={error.settingsUrl}>
                    {__('Open Settings', 'wacdmg-ai-content-assistant')}
                </a>
            )}
        </>
    ) : null;
    return (
        <Notice tone="error" actions={actions}>
            <p>{error.message}</p>
            <ErrorDetails details={error.details} />
        </Notice>
    );
}

/** The provider's own error text, collapsed: the notice leads with the explanation and next step. */
export function ErrorDetails({ details }) {
    if (!details) {
        return null;
    }
    return (
        <details className="wacdmg-error-details">
            <summary>{__('Technical details', 'wacdmg-ai-content-assistant')}</summary>
            <p className="wacdmg-ltr" dir="ltr">{details}</p>
        </details>
    );
}

/** Status with a dot and text (never colour alone). tone: neutral | success | warning | error */
export function Status({ tone = 'neutral', children }) {
    return <span className={`wacdmg-status is-${tone}`}>{children}</span>;
}

/**
 * Inline confirmation used instead of window.confirm(). Focuses its confirm button and
 * returns focus to the opener when cancelled with Escape.
 */
export function InlineConfirm({ message, confirmLabel, onConfirm, onCancel, destructive = false }) {
    const confirmRef = useRef(null);
    useEffect(() => {
        if (confirmRef.current) {
            confirmRef.current.focus();
        }
    }, []);
    const onKeyDown = (e) => {
        if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
        }
    };
    return (
        <div className="wacdmg-confirm" role="alertdialog" aria-label={confirmLabel} onKeyDown={onKeyDown}>
            <p>{message}</p>
            <button
                type="button"
                ref={confirmRef}
                className={destructive ? 'button button-secondary wacdmg-destructive' : 'button button-primary'}
                onClick={onConfirm}
            >
                {confirmLabel}
            </button>
            <button type="button" className="button" onClick={onCancel}>
                {__('Cancel', 'wacdmg-ai-content-assistant')}
            </button>
        </div>
    );
}

/**
 * Accessible menu button.
 *
 * groups: [{ heading?, items: [{ id, label, hint?, onSelect, disabled? }] }]
 * Arrow keys move between items, Home/End jump, Escape closes and returns focus.
 */
export function Menu({ label, groups, className = 'button', icon = 'sparkle', align = 'start', disabled = false, id }) {
    const [open, setOpen] = useState(false);
    const uid = useUid('wacdmg-menu');
    const buttonId = id || `${uid}-button`;
    const wrapRef = useRef(null);
    const buttonRef = useRef(null);
    const listRef = useRef(null);

    const items = () => (listRef.current ? Array.from(listRef.current.querySelectorAll('[role="menuitem"]')) : []);

    const close = useCallback((restoreFocus = true) => {
        setOpen(false);
        if (restoreFocus && buttonRef.current) {
            buttonRef.current.focus();
        }
    }, []);

    useEffect(() => {
        if (!open) {
            return undefined;
        }
        const first = items().find((el) => el.getAttribute('aria-disabled') !== 'true');
        if (first) {
            first.focus();
        }
        const onDocDown = (e) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', onDocDown);
        document.addEventListener('touchstart', onDocDown);
        return () => {
            document.removeEventListener('mousedown', onDocDown);
            document.removeEventListener('touchstart', onDocDown);
        };
    }, [open]);

    const onMenuKeyDown = (e) => {
        const list = items();
        const index = list.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            list[(index + 1) % list.length].focus();
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            list[(index - 1 + list.length) % list.length].focus();
        } else if (e.key === 'Home') {
            e.preventDefault();
            list[0].focus();
        } else if (e.key === 'End') {
            e.preventDefault();
            list[list.length - 1].focus();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close(true);
        } else if (e.key === 'Tab') {
            setOpen(false);
        }
    };

    const onButtonKeyDown = (e) => {
        if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
        }
    };

    const select = (item) => {
        if (item.disabled) {
            return;
        }
        setOpen(false);
        if (buttonRef.current) {
            buttonRef.current.focus();
        }
        item.onSelect();
    };

    const visibleGroups = groups.filter((g) => g && g.items && g.items.length);

    return (
        <div className="wacdmg-menu" ref={wrapRef}>
            <button
                type="button"
                id={buttonId}
                ref={buttonRef}
                className={`${className} wacdmg-ai-trigger`}
                aria-haspopup="menu"
                aria-expanded={open ? 'true' : 'false'}
                aria-controls={`${uid}-list`}
                disabled={disabled}
                onClick={() => setOpen(!open)}
                onKeyDown={onButtonKeyDown}
            >
                {icon && <Icon name={icon} />}
                <span>{label}</span>
                <Icon name="chevron" />
            </button>
            {open && (
                <div
                    id={`${uid}-list`}
                    ref={listRef}
                    className={`wacdmg-menu-popover${align === 'end' ? ' is-end' : ''}`}
                    role="menu"
                    aria-labelledby={buttonId}
                    onKeyDown={onMenuKeyDown}
                >
                    {visibleGroups.map((group, gi) => (
                        <div key={gi} className="wacdmg-menu-group" role="group" aria-label={group.heading || undefined}>
                            {group.heading && <div className="wacdmg-menu-heading" aria-hidden="true">{group.heading}</div>}
                            {group.items.map((item) => (
                                <button
                                    key={item.id}
                                    type="button"
                                    role="menuitem"
                                    tabIndex={-1}
                                    className="wacdmg-menu-item"
                                    data-action={item.id}
                                    aria-disabled={item.disabled ? 'true' : undefined}
                                    title={item.disabled && item.disabledReason ? item.disabledReason : undefined}
                                    onClick={() => select(item)}
                                >
                                    {item.label}
                                    {item.hint && <small>{item.hint}</small>}
                                </button>
                            ))}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

/**
 * Review surface for an AI suggestion. Children hold the editable content.
 */
export function Review({ label, meta, children, actions, secondary, note, className = '', id }) {
    return (
        <section className={`wacdmg-review ${className}`.trim()} aria-label={label} id={id}>
            <div className="wacdmg-review-head">
                <span className="wacdmg-review-label"><Icon name="sparkle" />{label}</span>
                {meta && <span className="wacdmg-review-meta">{meta}</span>}
            </div>
            {children}
            {(actions || secondary) && (
                <div className="wacdmg-review-actions">
                    {actions}
                    {secondary && <div className="wacdmg-review-secondary">{secondary}</div>}
                </div>
            )}
            {note && <p className="wacdmg-review-note" role="status">{note}</p>}
        </section>
    );
}

/** Copy text to the clipboard; resolves to true on success. */
export function copyText(text) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(String(text)).then(() => true, () => false);
    }
    return Promise.resolve(false);
}

/** Plain-language relative date for an ISO or MySQL datetime string. */
export function formatDateTime(value) {
    if (!value) {
        return '';
    }
    const d = new Date(String(value).replace(' ', 'T'));
    if (Number.isNaN(d.getTime())) {
        return String(value);
    }
    try {
        return d.toLocaleString(document.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' });
    } catch (e) {
        return d.toLocaleString();
    }
}

/** Format a number for the admin language. */
export function formatNumber(n) {
    try {
        return Number(n || 0).toLocaleString(document.documentElement.lang || undefined);
    } catch (e) {
        return String(n || 0);
    }
}
