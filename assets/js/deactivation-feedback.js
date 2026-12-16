/**
 * Deactivation feedback modal (Plugins screen only).
 *
 * Intercepts this plugin's "Deactivate" link, asks why, and then continues to the
 * real deactivation URL. Deactivation is never blocked: the redirect happens when the
 * feedback request finishes, fails, or after a short timeout, whichever comes first.
 */
(function ($, config) {
    'use strict';

    if (!config || !config.basename) {
        return;
    }

    var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

    function cssEscape(value) {
        if (window.CSS && typeof window.CSS.escape === 'function') {
            return window.CSS.escape(value);
        }
        return String(value).replace(/["\\]/g, '\\$&');
    }

    $(function () {
        var link = document.querySelector('tr[data-plugin="' + cssEscape(config.basename) + '"] .deactivate a');
        var modal = document.getElementById('wacdmg-df-modal');
        if (!link || !modal) {
            return; // Plugin row or modal not on this page: do nothing.
        }

        var dialog = modal.querySelector('.wacdmg-df-dialog');
        var form = modal.querySelector('#wacdmg-df-form');
        var submitBtn = modal.querySelector('.wacdmg-df-submit');
        var skipBtn = modal.querySelector('.wacdmg-df-skip');
        var spinner = modal.querySelector('.wacdmg-df-spinner');
        var statusText = modal.querySelector('.wacdmg-df-status-text');
        var consent = modal.querySelector('#wacdmg-df-consent');
        var deactivateUrl = link.getAttribute('href');
        var timeout = parseInt(config.timeout, 10) || 3000;
        var maxLength = parseInt(config.maxLength, 10) || 1000;
        var redirected = false;
        var busy = false;

        function radios() {
            return modal.querySelectorAll('input[name="wacdmg_df_reason"]');
        }

        function selectedReason() {
            var checked = modal.querySelector('input[name="wacdmg_df_reason"]:checked');
            return checked ? checked.value : '';
        }

        function detailWrap(reason) {
            return reason ? modal.querySelector('[data-wacdmg-df-detail="' + cssEscape(reason) + '"]') : null;
        }

        // Value of a field inside the selected reason's follow-up area ('details' or 'competitor').
        function fieldValue(reason, role, max) {
            var wrap = detailWrap(reason);
            var field = wrap ? wrap.querySelector('[data-wacdmg-df-role="' + role + '"]') : null;
            return field ? String(field.value || '').slice(0, max) : '';
        }

        function followUp(reason) {
            var wrap = detailWrap(reason);
            var checked = wrap ? wrap.querySelector('.wacdmg-df-followup input[type="radio"]:checked') : null;
            return checked ? checked.value : '';
        }

        function showDetail(reason) {
            modal.querySelectorAll('[data-wacdmg-df-detail]').forEach(function (wrap) {
                wrap.hidden = wrap.getAttribute('data-wacdmg-df-detail') !== reason;
            });
            // Highlight the selected reason card.
            radios().forEach(function (radio) {
                var card = radio.closest('.wacdmg-df-reason');
                if (card) {
                    card.classList.toggle('is-selected', radio.value === reason);
                }
            });
        }

        function goToDeactivation() {
            if (redirected) {
                return;
            }
            redirected = true;
            window.location.href = deactivateUrl;
        }

        function open() {
            modal.hidden = false;
            document.body.classList.add('wacdmg-df-open');
            var first = radios()[0];
            if (first) {
                first.focus();
            }
        }

        function close() {
            if (busy) {
                return;
            }
            modal.hidden = true;
            document.body.classList.remove('wacdmg-df-open');
            link.focus();
        }

        function trapFocus(event) {
            // Skip controls inside hidden detail fields (layout-independent visibility check).
            var items = Array.prototype.filter.call(dialog.querySelectorAll(FOCUSABLE), function (el) {
                return !el.closest('[hidden]');
            });
            if (!items.length) {
                return;
            }
            var first = items[0];
            var last = items[items.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }

        function submit() {
            var reason = selectedReason();
            if (!reason || busy) {
                return;
            }
            busy = true;
            submitBtn.disabled = true;
            skipBtn.disabled = true;
            spinner.classList.add('is-active');
            statusText.textContent = (config.i18n && config.i18n.deactivating) || 'Deactivating...';


            // Whatever happens, deactivate within the timeout.
            window.setTimeout(goToDeactivation, timeout);

            $.ajax({
                url: config.ajaxUrl,
                type: 'POST',
                timeout: timeout,
                data: {
                    action: config.action,
                    nonce: config.nonce,
                    reason: reason,
                    follow_up: followUp(reason),
                    competitor: fieldValue(reason, 'competitor', 100),
                    details: fieldValue(reason, 'details', maxLength),
                    consent: consent && consent.checked ? '1' : '0'
                }
            }).always(goToDeactivation);
        }

        // Open the modal instead of deactivating straight away.
        link.addEventListener('click', function (event) {
            event.preventDefault();
            open();
        });

        // Character counters under the detail fields.
        modal.querySelectorAll('.wacdmg-df-detail').forEach(function (wrap) {
            var field = wrap.querySelector('.wacdmg-df-field');
            var count = wrap.querySelector('.wacdmg-df-count');
            if (!field || !count) {
                return;
            }
            field.addEventListener('input', function () {
                var length = String(field.value || '').length;
                count.textContent = length + ' / ' + (count.getAttribute('data-max') || maxLength);
                count.classList.toggle('is-near-limit', length >= maxLength * 0.9);
            });
        });

        // Keyboard focus on a radio is shown on its card (no ring on the radio itself).
        radios().forEach(function (radio) {
            var card = radio.closest('.wacdmg-df-reason');
            if (!card) {
                return;
            }
            radio.addEventListener('focus', function () {
                var keyboard = true;
                try {
                    keyboard = radio.matches(':focus-visible');
                } catch (e) {
                    // Older browsers without :focus-visible: always show the card focus.
                }
                card.classList.toggle('has-focus', keyboard);
            });
            radio.addEventListener('blur', function () {
                card.classList.remove('has-focus');
            });
        });

        // Reason selection: enable submit and show only the matching detail field.
        radios().forEach(function (radio) {
            radio.addEventListener('change', function () {
                showDetail(radio.value);
                submitBtn.disabled = busy;
            });
        });

        // Close (X and backdrop) without deactivating.
        modal.querySelectorAll('[data-wacdmg-df-close]').forEach(function (el) {
            el.addEventListener('click', close);
        });

        // Listen on the document so Escape works even if focus landed on the page body.
        document.addEventListener('keydown', function (event) {
            if (modal.hidden) {
                return;
            }
            if (event.key === 'Escape' || event.key === 'Esc') {
                event.preventDefault();
                close();
            } else if (event.key === 'Tab') {
                trapFocus(event);
            }
        });

        skipBtn.addEventListener('click', function () {
            if (!busy) {
                goToDeactivation();
            }
        });

        form.addEventListener('submit', function (event) {
            event.preventDefault();
            submit();
        });
    });
})(window.jQuery, window.wacdmgDeactivationFeedback);
