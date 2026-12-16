(function ($) {
    'use strict';

    var i18n = window.wp && window.wp.i18n;

    function __(text, domain) {
        return i18n && typeof i18n.__ === 'function' ? i18n.__(text, domain) : text;
    }

    function getConfig() {
        return window.wacdmgMediaAlt || {};
    }

    function findStatus($btn, className) {
        var $status = $btn.siblings('.' + className);
        if (!$status.length) {
            $status = $btn.parent().find('.' + className);
        }
        return $status;
    }

    function setStatus($status, text, isError, settingsUrl, details) {
        $status.text(text || '');
        $status.toggleClass('is-error', !!isError && !!text).toggleClass('is-success', !isError && !!text);
        if (isError && settingsUrl && /^https?:\/\//.test(settingsUrl)) {
            $status.append(' ', $('<a target="_blank" rel="noopener"></a>').attr('href', settingsUrl).text(__('Open Settings', 'wacdmg-ai-content-assistant')));
        }
        if (isError && details && typeof details === 'string') {
            $status.append(
                $('<details class="wacdmg-error-details"></details>')
                    .append($('<summary></summary>').text(__('Technical details', 'wacdmg-ai-content-assistant')))
                    .append($('<p dir="ltr"></p>').text(details))
            );
        }
    }

    /**
     * Ask the server to look at the image and write alt text or a caption.
     * The result is shown for review; the server does not save it.
     */
    function requestImageText(attachmentId, target) {
        var cfg = getConfig();
        return fetch(cfg.apiBaseUrl + '/generate-alt-text', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
                'Content-Type': 'application/json',
                'X-WP-Nonce': cfg.restNonce || '',
            },
            body: JSON.stringify({
                attachment_id: attachmentId,
                target: target,
            }),
        }).then(function (res) {
            return res.json().catch(function () {
                return null;
            }).then(function (data) {
                var payload = (data && data.data) || {};
                var text = target === 'caption' ? payload.caption : payload.alt_text;
                if (!res.ok || !text) {
                    var fallback = __('Generation failed.', 'wacdmg-ai-content-assistant');
                    // A web server or proxy that stopped waiting answers with an HTML page (same text as callWpApi.js).
                    if (!data && [502, 504, 524].indexOf(res.status) !== -1) {
                        /* translators: %d: HTTP status code. */
                        fallback = __('Your web server stopped waiting before the AI answered (error %d). This usually means a hosting time limit is shorter than the AI model needs. Try again, choose a faster model, or ask your host to allow requests of at least 2 minutes.', 'wacdmg-ai-content-assistant').replace('%d', String(res.status));
                    }
                    var error = new Error(payload.message || (data && data.message) || fallback);
                    error.settingsUrl = payload.settings_url || '';
                    error.details = typeof payload.details === 'string' ? payload.details : '';
                    throw error;
                }
                return text;
            });
        });
    }

    /**
     * The alt text or caption field of the same attachment as the button.
     *
     * The search stays inside the attachment view that holds the button (media modal sidebar or
     * the attachment edit screen), so a result can never be written to a different image.
     */
    function findField($btn, attachmentId, isCaption) {
        var $scope = $btn.closest('.attachment-details, .media-sidebar');
        if (!$scope.length) {
            $scope = $btn.closest('form');
        }
        if (!$scope.length) {
            $scope = $(document.body);
        }
        var selectors = isCaption
            ? ['[data-setting="caption"] textarea', 'textarea[name="attachments[' + attachmentId + '][post_excerpt]"]', '#attachment_caption']
            : ['[data-setting="alt"] textarea', '[data-setting="alt"] input', 'textarea[name="attachments[' + attachmentId + '][image_alt]"]', 'input[name="attachments[' + attachmentId + '][image_alt]"]', '#attachment_alt'];
        for (var i = 0; i < selectors.length; i++) {
            var $field = $scope.find(selectors[i]).first();
            if ($field.length) {
                return $field;
            }
        }
        return $();
    }

    function closeReview($btn) {
        $btn.closest('.wacdmg-media-ai').parent().find('.wacdmg-media-review').remove();
    }

    function inlineConfirm($box, $opener, message, confirmLabel, onConfirm) {
        $box.find('.wacdmg-confirm').remove();
        var $wrap = $('<div class="wacdmg-confirm" role="group"></div>');
        var $yes = $('<button type="button" class="button button-primary"></button>').text(confirmLabel);
        var $no = $('<button type="button" class="button"></button>').text(__('Cancel', 'wacdmg-ai-content-assistant'));
        var close = function () {
            $wrap.remove();
            $opener.trigger('focus');
        };
        $wrap.append($('<p></p>').text(message), $yes, ' ', $no);
        $yes.on('click', function (e) {
            e.preventDefault();
            $wrap.remove();
            onConfirm();
        });
        $no.on('click', function (e) {
            e.preventDefault();
            close();
        });
        $wrap.on('keydown', function (e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                close();
            }
        });
        $box.append($wrap);
        $yes.trigger('focus');
    }

    /**
     * Show the generated text for review. Nothing is written until the user applies it; in the
     * media modal WordPress then saves the field as it does for any edit.
     */
    function showReview($btn, $status, text, isCaption, attachmentId, base) {
        closeReview($btn);
        var $field = findField($btn, attachmentId, isCaption);
        var current = $field.length ? String($field.val() || '') : '';
        var populated = current.trim() !== '';

        var $box = $('<div class="wacdmg-scope wacdmg-review wacdmg-media-review" role="group"></div>')
            .attr('aria-label', isCaption ? __('Suggested caption', 'wacdmg-ai-content-assistant') : __('Suggested alt text', 'wacdmg-ai-content-assistant'));
        var $head = $('<div class="wacdmg-review-head"></div>').append(
            $('<span class="wacdmg-review-label"></span>').text(isCaption ? __('Suggested caption', 'wacdmg-ai-content-assistant') : __('Suggested alt text', 'wacdmg-ai-content-assistant'))
        );
        var $area = $('<textarea rows="3" class="widefat wacdmg-review-editor"></textarea>')
            .attr('aria-label', __('Edit the suggestion before using it', 'wacdmg-ai-content-assistant'))
            .val(text);
        var $use = $('<button type="button" class="button button-primary" data-action="apply"></button>')
            .text(populated ? __('Replace', 'wacdmg-ai-content-assistant') : __('Insert', 'wacdmg-ai-content-assistant'));
        var $retry = $('<button type="button" class="button" data-action="retry"></button>').text(__('Retry', 'wacdmg-ai-content-assistant'));
        var $discard = $('<button type="button" class="button" data-action="discard"></button>').text(__('Discard', 'wacdmg-ai-content-assistant'));
        $box.append($head);
        if (populated) {
            $box.append($('<p class="wacdmg-review-meta"></p>').text(__('Current:', 'wacdmg-ai-content-assistant') + ' ' + current));
        }
        $box.append(
            $area,
            $('<div class="wacdmg-review-actions"></div>').append($use, ' ', $retry, ' ', $discard),
            $('<p class="wacdmg-review-note"></p>').text(__('Nothing has been changed yet.', 'wacdmg-ai-content-assistant'))
        );
        $btn.closest('.wacdmg-media-ai').after($box);
        setStatus($status, '', false);
        $area.trigger('focus');

        var apply = function () {
            var $target = findField($btn, attachmentId, isCaption);
            if (!$target.length) {
                setStatus($status, __('The field was not found on this screen. Copy the text instead.', 'wacdmg-ai-content-assistant'), true);
                return;
            }
            $target.val($area.val()).trigger('input').trigger('change');
            closeReview($btn);
            var saved = $('#attachment_alt').length
                ? __('Updated. Click Update to save the image.', 'wacdmg-ai-content-assistant')
                : __('Updated and saved with the image.', 'wacdmg-ai-content-assistant');
            setStatus($status, saved, false);
            $btn.trigger('focus');
        };

        $use.on('click', function (e) {
            e.preventDefault();
            var $target = findField($btn, attachmentId, isCaption);
            var now = $target.length ? String($target.val() || '') : '';
            // The field was edited after the request: confirm before replacing the newer text.
            if (now !== base) {
                inlineConfirm($box, $use, __('This field was changed after the suggestion was requested. Replace it anyway?', 'wacdmg-ai-content-assistant'), __('Replace', 'wacdmg-ai-content-assistant'), apply);
                return;
            }
            apply();
        });
        $retry.on('click', function (e) {
            e.preventDefault();
            generate($btn, isCaption ? 'caption' : 'alt');
        });
        $discard.on('click', function (e) {
            e.preventDefault();
            closeReview($btn);
            setStatus($status, __('Discarded. Nothing changed.', 'wacdmg-ai-content-assistant'), false);
            $btn.trigger('focus');
        });
    }

    function generate($btn, target) {
        var cfg = getConfig();
        var attachmentId = parseInt($btn.attr('data-attachment-id'), 10) || 0;
        if (!attachmentId || !cfg.apiBaseUrl || $btn.prop('disabled')) {
            return;
        }

        var isCaption = target === 'caption';
        var $status = findStatus($btn, isCaption ? 'wacdmg-caption-status' : 'wacdmg-alt-status');
        var $field = findField($btn, attachmentId, isCaption);
        var base = $field.length ? String($field.val() || '') : '';

        closeReview($btn);
        $btn.prop('disabled', true);
        setStatus($status, __('Looking at the image…', 'wacdmg-ai-content-assistant'), false);

        requestImageText(attachmentId, target)
            .then(function (text) {
                // The view was re-rendered (another image was opened): drop the result.
                if (!document.body.contains($btn[0])) {
                    return;
                }
                showReview($btn, $status, text, isCaption, attachmentId, base);
            })
            .catch(function (error) {
                setStatus($status, (error && error.message) || __('Network error. Check your connection and try again.', 'wacdmg-ai-content-assistant'), true, error && error.settingsUrl, error && error.details);
            })
            .finally(function () {
                $btn.prop('disabled', false);
            });
    }

    $(document).on('click', '.wacdmg-gen-alt-btn', function (e) {
        e.preventDefault();
        generate($(this), 'alt');
    });

    $(document).on('click', '.wacdmg-gen-caption-btn', function (e) {
        e.preventDefault();
        generate($(this), 'caption');
    });
})(jQuery);
