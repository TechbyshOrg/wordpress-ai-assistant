import { __, sprintf } from '@wordpress/i18n';

// Keep this file identical in app/src/utils and block-app/src/utils.

// HTTP statuses a web server or proxy returns when it gives up waiting for PHP.
export const GATEWAY_TIMEOUT_STATUSES = [502, 504, 524];

export async function callWpApi(path = '', method = 'GET', body = null, options = {}) {
  const url = `${wacdmgAdmin.apiBaseUrl}${path}`;
  const signal = options && options.signal ? options.signal : undefined;
  const headers = {
    'X-WP-Nonce': wacdmgAdmin.rest_nonce,
  };

  const fetchOptions = {
    method,
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
  };

  if (signal) {
    fetchOptions.signal = signal;
  }

  if (body !== null && body !== undefined && method !== 'GET') {
    headers['Content-Type'] = 'application/json';
    fetchOptions.body = JSON.stringify(body);
  }

  const res = await fetch(url, fetchOptions);

  let data = null;
  try {
    data = await res.json();
  } catch (e) {
    data = null;
  }

  if (!res.ok) {
    // A web server or proxy that stops waiting for PHP (502, 504, Cloudflare 524) answers with an HTML page, not JSON.
    const gatewayTimeout = !data && GATEWAY_TIMEOUT_STATUSES.includes(res.status);
    const msg =
      (data && data.data && data.data.message) ||
      (data && data.message) ||
      (gatewayTimeout && sprintf(
        /* translators: %d: HTTP status code. */
        __('Your web server stopped waiting before the AI answered (error %d). This usually means a hosting time limit is shorter than the AI model needs. Try again, choose a faster model, or ask your host to allow requests of at least 2 minutes.', 'wacdmg-ai-content-assistant'),
        res.status
      )) ||
      sprintf(/* translators: %d: HTTP status code. */ __('The request failed (error %d).', 'wacdmg-ai-content-assistant'), res.status);
    const err = new Error(msg);
    err.status = res.status;
    err.data = data;
    // Stable error code: the plugin's classified code (missing_config, invalid_key, ...) or WordPress's REST code.
    err.code = (data && data.data && data.data.error_code) || (data && data.code) || (gatewayTimeout ? 'gateway_timeout' : '');
    // Only present for users who can manage settings.
    err.settingsUrl = (data && data.data && data.data.settings_url) || '';
    // The provider's own error text (redacted), shown in a "Technical details" disclosure.
    err.details = (data && data.data && typeof data.data.details === 'string' && data.data.details) || '';
    throw err;
  }

  return data;
}

/**
 * Human message for a failed request, with a hint for permission errors.
 *
 * @param {Error} err Error thrown by callWpApi.
 * @param {string} fallback Message when the error has none.
 * @return {string}
 */
export function apiErrorMessage(err, fallback = '') {
  const generic = fallback || __('The request failed. Try again.', 'wacdmg-ai-content-assistant');
  if (!err) {
    return generic;
  }
  if (err.name === 'TypeError' && !err.status) {
    return __('Could not reach your site. Check your connection and try again.', 'wacdmg-ai-content-assistant');
  }
  if ((err.status === 401 || err.status === 403) && !err.settingsUrl) {
    return err.message && err.data
      ? err.message
      : __('You do not have permission to use AI generation here. Ask an administrator.', 'wacdmg-ai-content-assistant');
  }
  return err.message || generic;
}

/**
 * Settings URL to offer with a setup error (no provider, bad key, retired model, no credit),
 * or '' when the error is not a setup problem or the user cannot manage settings.
 * Screens show it as an inline "Open Settings" link; no dialog is used.
 *
 * @param {Error} err Error thrown by callWpApi.
 * @return {string}
 */
export function settingsLinkFor(err) {
  return err && err.settingsUrl ? String(err.settingsUrl) : '';
}

/**
 * Normalized error for inline notices: { message, settingsUrl, details }.
 *
 * @param {Error} err Error thrown by callWpApi.
 * @param {string} fallback Fallback message.
 * @return {{message: string, settingsUrl: string, details: string}}
 */
export function describeApiError(err, fallback = '') {
  return {
    message: apiErrorMessage(err, fallback),
    settingsUrl: settingsLinkFor(err),
    details: (err && typeof err.details === 'string' && err.details) || '',
  };
}
