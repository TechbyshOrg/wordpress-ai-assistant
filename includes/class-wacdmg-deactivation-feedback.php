<?php
/**
 * Optional deactivation feedback survey.
 *
 * When an admin clicks "Deactivate" for this plugin on the Plugins screen, a modal asks
 * why. Nothing is sent unless the admin clicks "Submit & Deactivate". The site URL and
 * admin email are only included when the admin ticks the opt-in checkbox.
 *
 * The answer is posted (form-encoded) from the server to a Google Apps Script web app,
 * which appends it to a Google Sheet. Until a valid https endpoint is configured the
 * feature sends nothing and deactivation works normally.
 *
 * Configuration (any of):
 * - Edit ENDPOINT_URL / SECRET_TOKEN below.
 * - Define WACDMG_FEEDBACK_URL / WACDMG_FEEDBACK_TOKEN (e.g. in wp-config.php).
 * - Filter wacdmg_deactivation_feedback_url / wacdmg_deactivation_feedback_token.
 *
 * Note: this plugin's code is public, so SECRET_TOKEN only deters casual abuse of the
 * endpoint. Treat incoming rows as untrusted and rotate the token if needed.
 *
 * @package WACDMG
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class WACDMG_Deactivation_Feedback {

    /**
     * Google Apps Script web app URL (ends with /exec).
     *
     * @var string
     */
    const ENDPOINT_URL = 'https://script.google.com/macros/s/AKfycbxH4AIQgQpxVqcGsIutXYaWL5Nx-Wg5AVsaLbfo2_I5MhWrjUzrK9V0Rjam5M077X7b/exec';

    /**
     * Shared secret checked by the Apps Script.
     *
     * @var string
     */
    const SECRET_TOKEN = 'RObugXJsyrGIlwX4UEpXS591iPqcrkNftrZZBoWn';

    /**
     * AJAX action name.
     *
     * @var string
     */
    const AJAX_ACTION = 'wacdmg_deactivation_feedback';

    /**
     * Maximum length of the free-text details field.
     *
     * @var int
     */
    const DETAILS_MAX_LENGTH = 1000;

    /**
     * Milliseconds the browser waits for the AJAX request before deactivating anyway.
     *
     * @var int
     */
    const CLIENT_TIMEOUT_MS = 3000;

    /**
     * Register hooks. Call once, in the admin only.
     */
    public static function init() {
        add_action( 'admin_enqueue_scripts', array( __CLASS__, 'enqueue_assets' ) );
        add_action( 'admin_footer', array( __CLASS__, 'render_modal' ) );
        add_action( 'wp_ajax_' . self::AJAX_ACTION, array( __CLASS__, 'handle_ajax' ) );
    }

    /**
     * Allowed reasons and their labels.
     *
     * The reason IDs are what the receiving script accepts; keep them stable. Each detail key is
     * 'none', 'input' (single line) or 'textarea'.
     *
     * @return array<string, array{label: string, detail: string, placeholder: string}>
     */
    private static function get_reasons() {
        return array(
            'no_longer_needed' => array(
                'label'       => __( 'I no longer need it', 'wacdmg-ai-content-assistant' ),
                'detail'      => 'none',
                'placeholder' => '',
            ),
            'better_plugin'    => array(
                'label'       => __( 'I found a better plugin', 'wacdmg-ai-content-assistant' ),
                'detail'      => 'input',
                'placeholder' => __( 'Which plugin? (optional)', 'wacdmg-ai-content-assistant' ),
            ),
            'missing_feature'  => array(
                'label'       => __( 'A feature I need is missing', 'wacdmg-ai-content-assistant' ),
                'detail'      => 'textarea',
                'placeholder' => __( 'Anything else we should know? (optional)', 'wacdmg-ai-content-assistant' ),
            ),
            'not_working'      => array(
                'label'       => __( 'I had a technical problem', 'wacdmg-ai-content-assistant' ),
                'detail'      => 'textarea',
                'placeholder' => __( 'What happened? (optional)', 'wacdmg-ai-content-assistant' ),
            ),
            'broke_site'       => array(
                'label'       => __( 'It broke my site or conflicts with another plugin', 'wacdmg-ai-content-assistant' ),
                'detail'      => 'textarea',
                'placeholder' => __( 'Which plugin or theme conflicts, or what broke? (optional)', 'wacdmg-ai-content-assistant' ),
            ),
            'too_complicated'  => array(
                'label'       => __( 'It was too complicated to use', 'wacdmg-ai-content-assistant' ),
                'detail'      => 'textarea',
                'placeholder' => __( 'What was confusing? (optional)', 'wacdmg-ai-content-assistant' ),
            ),
            'temporary'        => array(
                'label'       => __( "It's temporary, I'm troubleshooting", 'wacdmg-ai-content-assistant' ),
                'detail'      => 'none',
                'placeholder' => '',
            ),
            'other'            => array(
                'label'       => __( 'Other', 'wacdmg-ai-content-assistant' ),
                'detail'      => 'textarea',
                'placeholder' => __( 'Tell us more (optional)', 'wacdmg-ai-content-assistant' ),
            ),
        );
    }

    /**
     * Structured follow-up choices for some reasons: question => code => label.
     *
     * Only the code is sent (inside the details text), so the receiver needs no new columns.
     *
     * @return array<string, array{question: string, choices: array<string, string>}>
     */
    private static function get_followups() {
        return array(
            'better_plugin'   => array(
                'question' => __( 'What was better about it?', 'wacdmg-ai-content-assistant' ),
                'choices'  => array(
                    'easier_to_use'     => __( 'Easier to use', 'wacdmg-ai-content-assistant' ),
                    'better_results'    => __( 'Better AI results', 'wacdmg-ai-content-assistant' ),
                    'no_api_key'        => __( 'No API key required', 'wacdmg-ai-content-assistant' ),
                    'better_free_usage' => __( 'Better free usage', 'wacdmg-ai-content-assistant' ),
                    'better_bulk'       => __( 'Better bulk generation', 'wacdmg-ai-content-assistant' ),
                    'better_languages'  => __( 'Better language support', 'wacdmg-ai-content-assistant' ),
                    'more_features'     => __( 'More features', 'wacdmg-ai-content-assistant' ),
                    'other'             => __( 'Other', 'wacdmg-ai-content-assistant' ),
                ),
            ),
            'missing_feature' => array(
                'question' => __( 'Which kind of feature?', 'wacdmg-ai-content-assistant' ),
                'choices'  => array(
                    'bulk'          => __( 'Bulk generation capabilities', 'wacdmg-ai-content-assistant' ),
                    'providers'     => __( 'Additional AI providers', 'wacdmg-ai-content-assistant' ),
                    'languages'     => __( 'Language support', 'wacdmg-ai-content-assistant' ),
                    'seo'           => __( 'SEO functionality', 'wacdmg-ai-content-assistant' ),
                    'images'        => __( 'Image generation', 'wacdmg-ai-content-assistant' ),
                    'customization' => __( 'Product customization', 'wacdmg-ai-content-assistant' ),
                    'editors'       => __( 'Editor integration', 'wacdmg-ai-content-assistant' ),
                    'automation'    => __( 'Automation', 'wacdmg-ai-content-assistant' ),
                    'other'         => __( 'Other', 'wacdmg-ai-content-assistant' ),
                ),
            ),
            'not_working'     => array(
                'question' => __( 'What went wrong?', 'wacdmg-ai-content-assistant' ),
                'choices'  => array(
                    'connection'    => __( 'Connection or setup', 'wacdmg-ai-content-assistant' ),
                    'generation'    => __( 'Generation failed', 'wacdmg-ai-content-assistant' ),
                    'output'        => __( 'Incorrect AI output', 'wacdmg-ai-content-assistant' ),
                    'slow'          => __( 'Slow performance', 'wacdmg-ai-content-assistant' ),
                    'editor_compat' => __( 'Editor compatibility', 'wacdmg-ai-content-assistant' ),
                    'other'         => __( 'Other', 'wacdmg-ai-content-assistant' ),
                ),
            ),
        );
    }

    /**
     * Validate a submission and build the form fields sent to the endpoint.
     *
     * The structured follow-up and the competitor name are folded into the existing "details"
     * field ("Follow-up: code | Plugin: name | Note: text"), so the receiver and the sheet keep
     * their columns. Unknown reasons become "other"; unknown follow-up codes are dropped.
     *
     * @param array $input   Raw fields: reason, follow_up, competitor, details (already unslashed).
     * @param bool  $consent Whether the admin opted in to sharing the site URL and admin email.
     * @return array
     */
    public static function build_payload( $input, $consent ) {
        $reasons = self::get_reasons();
        $reason  = isset( $input['reason'] ) ? sanitize_key( (string) $input['reason'] ) : '';
        if ( ! isset( $reasons[ $reason ] ) ) {
            $reason = 'other';
        }

        $parts     = array();
        $followups = self::get_followups();
        $follow_up = isset( $input['follow_up'] ) ? sanitize_key( (string) $input['follow_up'] ) : '';
        if ( '' !== $follow_up && isset( $followups[ $reason ]['choices'][ $follow_up ] ) ) {
            $parts[] = 'Follow-up: ' . $follow_up;
        }
        if ( 'better_plugin' === $reason && isset( $input['competitor'] ) ) {
            $competitor = trim( sanitize_text_field( (string) $input['competitor'] ) );
            $competitor = function_exists( 'mb_substr' ) ? mb_substr( $competitor, 0, 100 ) : substr( $competitor, 0, 100 );
            if ( '' !== $competitor ) {
                $parts[] = 'Plugin: ' . $competitor;
            }
        }
        $note = isset( $input['details'] ) ? trim( sanitize_textarea_field( (string) $input['details'] ) ) : '';
        if ( '' !== $note ) {
            $parts[] = ( $parts ? 'Note: ' : '' ) . $note;
        }
        $details = implode( ' | ', $parts );
        $details = trim( function_exists( 'mb_substr' ) ? mb_substr( $details, 0, self::DETAILS_MAX_LENGTH ) : substr( $details, 0, self::DETAILS_MAX_LENGTH ) );

        $theme = wp_get_theme();

        return array(
            'token'          => self::get_token(),
            'plugin'         => self::get_slug(),
            'plugin_version' => self::get_version(),
            'reason'         => $reason,
            'details'        => $details,
            'wp_version'     => get_bloginfo( 'version' ),
            'php_version'    => PHP_VERSION,
            'locale'         => get_locale(),
            'multisite'      => is_multisite() ? 'yes' : 'no',
            'active_theme'   => $theme ? (string) $theme->get( 'Name' ) : '',
            'site_url'       => $consent ? home_url() : '',
            'admin_email'    => $consent ? (string) get_option( 'admin_email' ) : '',
        );
    }

    /**
     * Plugin basename (folder/main-file.php), computed from the main file.
     *
     * @return string
     */
    private static function get_basename() {
        return plugin_basename( WACDMG_PLUGIN_FILE );
    }

    /**
     * Plugin slug (folder name).
     *
     * @return string
     */
    private static function get_slug() {
        return dirname( self::get_basename() );
    }

    /**
     * Plugin version, from the existing constant or the plugin header.
     *
     * @return string
     */
    private static function get_version() {
        static $version = null;
        if ( null === $version ) {
            if ( defined( 'WACDMG_PLUGIN_VERSION' ) ) {
                $version = WACDMG_PLUGIN_VERSION;
            } else {
                $data    = get_file_data( WACDMG_PLUGIN_FILE, array( 'Version' => 'Version' ) );
                $version = isset( $data['Version'] ) ? (string) $data['Version'] : '';
            }
        }
        return $version;
    }

    /**
     * Translated plugin name from the plugin header.
     *
     * @return string
     */
    private static function get_plugin_name() {
        static $name = null;
        if ( null === $name ) {
            $data = get_file_data( WACDMG_PLUGIN_FILE, array( 'Name' => 'Plugin Name' ) );
            $name = ! empty( $data['Name'] )
                ? translate( $data['Name'], 'wacdmg-ai-content-assistant' ) // phpcs:ignore WordPress.WP.I18n.LowLevelTranslationFunction,WordPress.WP.I18n.NonSingularStringLiteralText
                : self::get_slug();
        }
        return $name;
    }

    /**
     * Endpoint URL: constant override, then class constant, then filter.
     *
     * @return string
     */
    private static function get_endpoint_url() {
        $url = defined( 'WACDMG_FEEDBACK_URL' ) ? (string) WACDMG_FEEDBACK_URL : self::ENDPOINT_URL;

        /**
         * Filter the deactivation feedback endpoint URL.
         *
         * @param string $url Google Apps Script web app URL.
         */
        return (string) apply_filters( 'wacdmg_deactivation_feedback_url', $url );
    }

    /**
     * Shared secret token: constant override, then class constant, then filter.
     *
     * @return string
     */
    private static function get_token() {
        $token = defined( 'WACDMG_FEEDBACK_TOKEN' ) ? (string) WACDMG_FEEDBACK_TOKEN : self::SECRET_TOKEN;

        /**
         * Filter the deactivation feedback secret token.
         *
         * @param string $token Shared secret.
         */
        return (string) apply_filters( 'wacdmg_deactivation_feedback_token', $token );
    }

    /**
     * Whether a usable endpoint is configured (https and not the placeholder).
     *
     * @param string $url Endpoint URL.
     * @return bool
     */
    private static function is_valid_endpoint( $url ) {
        if ( '' === $url || false !== strpos( $url, 'PASTE_YOUR' ) ) {
            return false;
        }
        return 'https' === wp_parse_url( $url, PHP_URL_SCHEME ) && false !== wp_http_validate_url( $url );
    }

    /**
     * Whether the current screen is the (network) Plugins screen.
     *
     * The hook suffix is "plugins.php" on both the site and network admin Plugins screens.
     *
     * @param string $hook_suffix Current admin page hook suffix.
     * @return bool
     */
    private static function is_plugins_screen( $hook_suffix ) {
        return 'plugins.php' === $hook_suffix && current_user_can( 'activate_plugins' );
    }

    /**
     * Enqueue the modal script and styles on the Plugins screen only.
     *
     * @param string $hook_suffix Current admin page hook suffix.
     */
    public static function enqueue_assets( $hook_suffix ) {
        if ( ! self::is_plugins_screen( $hook_suffix ) ) {
            return;
        }

        $version = self::get_version();

        wp_enqueue_style(
            'wacdmg-deactivation-feedback',
            WACDMG_PLUGIN_URL . 'css/deactivation-feedback.css',
            array(),
            $version
        );

        wp_enqueue_script(
            'wacdmg-deactivation-feedback',
            WACDMG_PLUGIN_URL . 'assets/js/deactivation-feedback.js',
            array( 'jquery' ),
            $version,
            true
        );

        wp_localize_script(
            'wacdmg-deactivation-feedback',
            'wacdmgDeactivationFeedback',
            array(
                'ajaxUrl'   => admin_url( 'admin-ajax.php' ),
                'action'    => self::AJAX_ACTION,
                'nonce'     => wp_create_nonce( self::AJAX_ACTION ),
                'basename'  => self::get_basename(),
                'timeout'   => self::CLIENT_TIMEOUT_MS,
                'maxLength' => self::DETAILS_MAX_LENGTH,
                'i18n'      => array(
                    'deactivating' => __( 'Deactivating...', 'wacdmg-ai-content-assistant' ),
                    'submit'       => __( 'Submit & Deactivate', 'wacdmg-ai-content-assistant' ),
                ),
            )
        );
    }

    /**
     * Print the (hidden) modal markup in the Plugins screen footer.
     */
    public static function render_modal() {
        global $hook_suffix;
        if ( ! self::is_plugins_screen( (string) $hook_suffix ) ) {
            return;
        }

        $followups = self::get_followups();
        ?>
        <div id="wacdmg-df-modal" class="wacdmg-df-modal" hidden>
            <div class="wacdmg-df-backdrop" data-wacdmg-df-close="1"></div>
            <div class="wacdmg-df-dialog" role="dialog" aria-modal="true" aria-labelledby="wacdmg-df-title" aria-describedby="wacdmg-df-subtitle">
                <div class="wacdmg-df-header">
                    <div class="wacdmg-df-heading">
                        <h2 id="wacdmg-df-title" class="wacdmg-df-title"><?php esc_html_e( "Could you tell us why you're leaving?", 'wacdmg-ai-content-assistant' ); ?></h2>
                        <p id="wacdmg-df-subtitle" class="wacdmg-df-subtitle">
                            <?php
                            echo esc_html(
                                sprintf(
                                    /* translators: %s: plugin name */
                                    __( 'Optional feedback about %s. Choose a reason, or skip.', 'wacdmg-ai-content-assistant' ),
                                    self::get_plugin_name()
                                )
                            );
                            ?>
                        </p>
                    </div>
                    <button type="button" class="wacdmg-df-close" data-wacdmg-df-close="1" aria-label="<?php esc_attr_e( 'Close and keep the plugin active', 'wacdmg-ai-content-assistant' ); ?>">
                        <span class="dashicons dashicons-no-alt" aria-hidden="true"></span>
                    </button>
                </div>

                <form id="wacdmg-df-form" class="wacdmg-df-form" novalidate>
                    <div class="wacdmg-df-body">
                        <fieldset class="wacdmg-df-reasons">
                            <legend class="screen-reader-text"><?php esc_html_e( 'Reason for deactivating', 'wacdmg-ai-content-assistant' ); ?></legend>
                            <?php foreach ( self::get_reasons() as $value => $reason ) : ?>
                                <?php $input_id = 'wacdmg-df-reason-' . $value; ?>
                                <div class="wacdmg-df-reason">
                                    <label for="<?php echo esc_attr( $input_id ); ?>" class="wacdmg-df-reason-label">
                                        <input type="radio" id="<?php echo esc_attr( $input_id ); ?>" name="wacdmg_df_reason" value="<?php echo esc_attr( $value ); ?>" />
                                        <span><?php echo esc_html( $reason['label'] ); ?></span>
                                    </label>
                                    <?php if ( 'none' !== $reason['detail'] || isset( $followups[ $value ] ) ) : ?>
                                        <div class="wacdmg-df-detail" data-wacdmg-df-detail="<?php echo esc_attr( $value ); ?>" hidden>
                                            <?php if ( isset( $followups[ $value ] ) ) : ?>
                                                <fieldset class="wacdmg-df-followup">
                                                    <legend><?php echo esc_html( $followups[ $value ]['question'] ); ?></legend>
                                                    <div class="wacdmg-df-chips">
                                                        <?php foreach ( $followups[ $value ]['choices'] as $code => $choice ) : ?>
                                                            <?php $choice_id = 'wacdmg-df-fu-' . $value . '-' . $code; ?>
                                                            <label for="<?php echo esc_attr( $choice_id ); ?>" class="wacdmg-df-chip">
                                                                <input type="radio" id="<?php echo esc_attr( $choice_id ); ?>" name="<?php echo esc_attr( 'wacdmg_df_followup_' . $value ); ?>" value="<?php echo esc_attr( $code ); ?>" />
                                                                <span><?php echo esc_html( $choice ); ?></span>
                                                            </label>
                                                        <?php endforeach; ?>
                                                    </div>
                                                </fieldset>
                                            <?php endif; ?>
                                            <?php if ( 'none' !== $reason['detail'] ) : ?>
                                                <?php $detail_id = 'wacdmg-df-detail-' . $value; ?>
                                                <label for="<?php echo esc_attr( $detail_id ); ?>" class="wacdmg-df-detail-label"><?php echo esc_html( $reason['placeholder'] ); ?></label>
                                                <?php if ( 'input' === $reason['detail'] ) : ?>
                                                    <input type="text" id="<?php echo esc_attr( $detail_id ); ?>" class="wacdmg-df-field" data-wacdmg-df-role="competitor" maxlength="100" autocomplete="off" />
                                                <?php else : ?>
                                                    <textarea id="<?php echo esc_attr( $detail_id ); ?>" class="wacdmg-df-field" data-wacdmg-df-role="details" rows="3" maxlength="<?php echo esc_attr( self::DETAILS_MAX_LENGTH ); ?>"></textarea>
                                                    <?php $max_label = number_format_i18n( self::DETAILS_MAX_LENGTH ); ?>
                                                    <span class="wacdmg-df-count" data-max="<?php echo esc_attr( $max_label ); ?>" aria-hidden="true">0 / <?php echo esc_html( $max_label ); ?></span>
                                                <?php endif; ?>
                                            <?php endif; ?>
                                        </div>
                                    <?php endif; ?>
                                </div>
                            <?php endforeach; ?>
                        </fieldset>

                        <div class="wacdmg-df-consent">
                            <label for="wacdmg-df-consent">
                                <input type="checkbox" id="wacdmg-df-consent" name="wacdmg_df_consent" value="1" />
                                <span><?php esc_html_e( 'You may contact me about this: include my site address and admin email.', 'wacdmg-ai-content-assistant' ); ?></span>
                            </label>
                        </div>
                        <p class="wacdmg-df-privacy">
                            <?php esc_html_e( 'Sent only if you click Submit & Deactivate: your answer, the plugin, WordPress and PHP versions, site language and theme name. Your site address and email are sent only if you tick the box above.', 'wacdmg-ai-content-assistant' ); ?>
                        </p>
                    </div>

                    <div class="wacdmg-df-footer">
                        <button type="button" class="button wacdmg-df-skip"><?php esc_html_e( 'Skip & Deactivate', 'wacdmg-ai-content-assistant' ); ?></button>
                        <span class="wacdmg-df-status" aria-live="polite">
                            <span class="spinner wacdmg-df-spinner"></span>
                            <span class="wacdmg-df-status-text"></span>
                        </span>
                        <button type="submit" class="button button-primary wacdmg-df-submit" disabled><?php esc_html_e( 'Submit & Deactivate', 'wacdmg-ai-content-assistant' ); ?></button>
                    </div>
                </form>
            </div>
        </div>
        <?php
    }

    /**
     * AJAX: validate the answer and forward it to the endpoint.
     *
     * Always responds with success so the browser proceeds to deactivate,
     * whatever happens with the remote request. Nothing is stored locally.
     */
    public static function handle_ajax() {
        check_ajax_referer( self::AJAX_ACTION, 'nonce' );

        if ( ! current_user_can( 'activate_plugins' ) ) {
            wp_send_json_error( null, 403 );
        }

        $url = self::get_endpoint_url();
        if ( ! self::is_valid_endpoint( $url ) ) {
            // Not configured yet: send nothing, let deactivation continue.
            wp_send_json_success();
        }

        $consent = isset( $_POST['consent'] ) && in_array( wp_unslash( $_POST['consent'] ), array( '1', 'true', 'yes' ), true ); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- compared against a fixed list.

        // Each field is sanitized inside build_payload().
        $payload = self::build_payload(
            array(
                'reason'     => isset( $_POST['reason'] ) ? sanitize_key( wp_unslash( $_POST['reason'] ) ) : '',
                'follow_up'  => isset( $_POST['follow_up'] ) ? sanitize_key( wp_unslash( $_POST['follow_up'] ) ) : '',
                'competitor' => isset( $_POST['competitor'] ) ? sanitize_text_field( wp_unslash( $_POST['competitor'] ) ) : '',
                'details'    => isset( $_POST['details'] ) ? sanitize_textarea_field( wp_unslash( $_POST['details'] ) ) : '',
            ),
            $consent
        );

        /**
         * Filter the deactivation feedback payload before it is sent.
         *
         * @param array $payload Form fields posted to the endpoint.
         */
        $payload = apply_filters( 'wacdmg_deactivation_feedback_payload', $payload );

        // The browser may move on to the deactivation URL before this finishes; keep going.
        ignore_user_abort( true );

        wp_remote_post(
            $url,
            array(
                'body'        => is_array( $payload ) ? $payload : array(),
                'timeout'     => 5,
                'blocking'    => false,
                'redirection' => 0,
            )
        );

        wp_send_json_success();
    }
}
