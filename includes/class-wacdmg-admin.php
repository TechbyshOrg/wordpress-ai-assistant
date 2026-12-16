<?php
/**
 * WACDMG Admin Class
 *
 * Handles admin-side functionality including menu setup, scripts/styles, and UI elements.
 *
 * @package WACDMG
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class WACDMG_Admin {

    /**
     * Constructor to initialize hooks and actions.
     */
    public function __construct() {
        $this->wacdmg_init_hooks();
    }

    /**
     * Initialize hooks for admin functionality.
     */
    public function wacdmg_init_hooks() {
        add_action( 'edit_form_after_title', array( $this, 'wacdmg_add_div_above_product_description' ) );
        add_action( 'media_buttons', array( $this, 'wacdmg_editor_toolbar_slot' ), 20 );
        add_action( 'admin_menu', array( $this, 'wacdmg_register_admin_menus' ) );
        add_action( 'admin_enqueue_scripts', array( $this, 'wacdmg_enqueue_admin_scripts' ) );
        add_action( 'enqueue_block_editor_assets', array( $this, 'wacdmg_enqueue_admin_block_scripts' ) );
        add_action( 'elementor/editor/after_enqueue_scripts', array( $this, 'wacdmg_enqueue_field_assistant' ) );
        add_action( 'admin_init', array( $this, 'wacdmg_register_term_panels' ) );
        add_filter( 'plugin_action_links_' . plugin_basename( WACDMG_PLUGIN_FILE ), array( $this, 'wacdmg_plugin_action_links' ) );
        add_filter( 'attachment_fields_to_edit', array( $this, 'wacdmg_attachment_alt_field' ), 10, 2 );
        add_filter( 'bulk_actions-edit-product', array( $this, 'wacdmg_register_product_bulk_action' ) );
        add_filter( 'handle_bulk_actions-edit-product', array( $this, 'wacdmg_handle_product_bulk_action' ), 10, 3 );
        add_action( 'admin_init', array( $this, 'wacdmg_add_privacy_policy_content' ) );
        add_filter( 'submenu_file', array( $this, 'wacdmg_highlight_submenu' ) );
        add_action( 'admin_head', array( $this, 'wacdmg_hide_secondary_submenus' ) );
        add_action( 'admin_init', array( $this, 'wacdmg_flag_contributor_notice' ) );
        add_action( 'admin_notices', array( $this, 'wacdmg_render_contributor_notice' ) );
        add_action( 'admin_post_wacdmg_dismiss_contributor_notice', array( $this, 'wacdmg_dismiss_contributor_notice' ) );
    }

    /** Option: 'pending' while the Contributor access notice should show, 'done' afterwards (per site). */
    const CONTRIBUTOR_NOTICE_OPTION = 'wacdmg_contributor_notice';

    /**
     * Decide once per site whether to tell administrators that Contributors lost AI access by default.
     *
     * Shown only on sites that used the plugin before (settings already saved) and have at least
     * one Contributor; a fresh installation records 'done' and never shows it.
     */
    public function wacdmg_flag_contributor_notice() {
        if ( false !== get_option( self::CONTRIBUTOR_NOTICE_OPTION, false ) ) {
            return;
        }
        $existing_install = false !== get_option( 'wacdmg_ai_creds', false );
        $has_contributors = $existing_install && ! WACDMG_Admin_API::wacdmg_contributors_allowed() && (bool) get_users(
            array(
                'role'        => 'contributor',
                'number'      => 1,
                'fields'      => 'ID',
                'count_total' => false,
            )
        );
        add_option( self::CONTRIBUTOR_NOTICE_OPTION, $has_contributors ? 'pending' : 'done' );
    }

    /**
     * Mark the Contributor access notice as handled for this site.
     */
    public static function wacdmg_close_contributor_notice() {
        update_option( self::CONTRIBUTOR_NOTICE_OPTION, 'done' );
    }

    /**
     * The one-time notice, for administrators, on the Dashboard, Plugins, Updates and the plugin's pages.
     */
    public function wacdmg_render_contributor_notice() {
        if ( 'pending' !== get_option( self::CONTRIBUTOR_NOTICE_OPTION ) || ! current_user_can( 'manage_options' ) ) {
            return;
        }
        if ( WACDMG_Admin_API::wacdmg_contributors_allowed() ) {
            self::wacdmg_close_contributor_notice();
            return;
        }
        $screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
        $id     = $screen ? (string) $screen->id : '';
        if ( ! in_array( $id, array( 'dashboard', 'plugins', 'update-core' ), true ) && false === strpos( $id, 'wacdmg' ) ) {
            return;
        }
        $dismiss = wp_nonce_url( admin_url( 'admin-post.php?action=wacdmg_dismiss_contributor_notice' ), 'wacdmg_dismiss_contributor_notice' );
        $link    = admin_url( 'admin.php?page=wacdmg-settings#usage' );
        printf(
            '<div class="notice notice-info is-dismissible" id="wacdmg-contributor-notice" data-dismiss-url="%1$s"><p>%2$s <a href="%3$s">%4$s</a> &middot; <a href="%1$s" class="wacdmg-contributor-notice-dismiss">%5$s</a></p></div>',
            esc_url( $dismiss ),
            esc_html__( 'AI access for Contributors is now disabled by default. You can enable it in Settings if Contributors need to generate AI content.', 'wacdmg-ai-content-assistant' ),
            esc_url( $link ),
            esc_html__( 'Open the setting', 'wacdmg-ai-content-assistant' ),
            esc_html__( 'Dismiss', 'wacdmg-ai-content-assistant' )
        );
        // WordPress's close button only hides the notice; also record the dismissal.
        wp_print_inline_script_tag( "document.addEventListener('click',function(e){var b=e.target.closest&&e.target.closest('#wacdmg-contributor-notice .notice-dismiss');if(b){var n=document.getElementById('wacdmg-contributor-notice');fetch(n.getAttribute('data-dismiss-url')+'&ajax=1',{credentials:'same-origin'});}});" );
    }

    /**
     * Permanently dismiss the Contributor access notice (admin-post, nonce-checked).
     */
    public function wacdmg_dismiss_contributor_notice() {
        if ( ! current_user_can( 'manage_options' ) ) {
            wp_die( esc_html__( 'Sorry, you are not allowed to do that.', 'wacdmg-ai-content-assistant' ), 403 );
        }
        check_admin_referer( 'wacdmg_dismiss_contributor_notice' );
        self::wacdmg_close_contributor_notice();
        if ( ! empty( $_GET['ajax'] ) ) {
            wp_die( '', '', array( 'response' => 204 ) );
        }
        wp_safe_redirect( wp_get_referer() ? wp_get_referer() : admin_url() );
        exit;
    }

    /**
     * Suggest privacy policy text (Settings → Privacy → Policy Guide).
     *
     * The plugin collects nothing from site visitors. It only sends content that logged-in
     * staff choose to generate from to the AI provider configured in Settings.
     */
    public function wacdmg_add_privacy_policy_content() {
        if ( ! function_exists( 'wp_add_privacy_policy_content' ) ) {
            return;
        }

        $content = '<p class="privacy-policy-tutorial">'
            . esc_html__( 'AI Product Descriptions & SEO Meta for WooCommerce does not collect data from site visitors and sets no cookies. The text below describes how site staff use AI services; review it and keep only what applies to your site.', 'wacdmg-ai-content-assistant' )
            . '</p>'
            . '<p><strong class="privacy-policy-tutorial">' . esc_html__( 'Suggested text:', 'wacdmg-ai-content-assistant' ) . ' </strong>'
            . esc_html__( 'We use third-party artificial intelligence (AI) services to help write and edit content on this website, such as product descriptions, page text, image descriptions, and search engine metadata. When our staff use these tools, the content being worked on (for example a product name, existing text, or an image from our media library) is sent to the AI provider we have chosen to generate a suggestion. We do not send visitor or customer personal data, such as order details, to these services. The providers we may use include OpenAI, Google (Gemini), Anthropic (Claude), Mistral AI, Groq, OpenRouter, and Together AI, each under its own privacy policy.', 'wacdmg-ai-content-assistant' )
            . '</p>';

        wp_add_privacy_policy_content(
            __( 'AI Product Descriptions & SEO Meta for WooCommerce', 'wacdmg-ai-content-assistant' ),
            wp_kses_post( $content )
        );
    }

    /**
     * Add a Settings link next to Activate/Deactivate on the Plugins screen.
     *
     * @param array $links Existing plugin action links.
     * @return array
     */
    public function wacdmg_plugin_action_links( $links ) {
        if ( ! current_user_can( 'manage_options' ) ) {
            return $links;
        }

        $settings_link = sprintf(
            '<a href="%s">%s</a>',
            esc_url( admin_url( 'admin.php?page=wacdmg-settings' ) ),
            esc_html__( 'Settings', 'wacdmg-ai-content-assistant' )
        );

        array_unshift( $links, $settings_link );

        return $links;
    }

    /**
     * Admin page hook suffixes, keyed by page slug.
     *
     * Recorded from add_menu_page()/add_submenu_page() instead of hard-coding
     * "ai-assistant_page_…": WordPress builds that prefix from the translated menu title,
     * so hard-coded names broke the plugin screens in non-English admin languages.
     *
     * @var array
     */
    private $page_hooks = array();

    /**
     * Plugin admin pages: slug => current page key used by the React app.
     */
    const PAGES = array(
        'wacdmg-overview'          => 'overview',
        'wacdmg-bulk-products'     => 'bulk-products',
        'wacdmg-content-templates' => 'content-templates',
        'wacdmg-settings'          => 'settings',
        'wacdmg-image-generator'   => 'image-generator',
        'wacdmg-usage-log'         => 'usage-log',
    );

    /**
     * Whether Bulk Fill is available: it fills WooCommerce products only.
     *
     * @return bool
     */
    private function wacdmg_bulk_fill_available() {
        return post_type_exists( 'product' ) && current_user_can( 'edit_products' ) && $this->wacdmg_user_can_generate();
    }

    /**
     * Register the main menu and all sub-menu pages.
     *
     * Sidebar: Overview, Bulk Fill, Templates, Settings. Image Generator and Usage Log stay
     * registered at their old URLs and are reached from Overview and Settings.
     */
    public function wacdmg_register_admin_menus() {
        $this->page_hooks['wacdmg-overview'] = add_menu_page(
            __( 'AI Assistant', 'wacdmg-ai-content-assistant' ),
            __( 'AI Assistant', 'wacdmg-ai-content-assistant' ),
            'manage_options',
            'wacdmg-overview',
            array( $this, 'wacdmg_render_overview_page' ),
            'data:image/svg+xml;base64,' . base64_encode( file_get_contents( WACDMG_PLUGIN_DIR . 'assets/images/main-icon.svg' ) ),
            56
        );

        $this->page_hooks['wacdmg-overview'] = add_submenu_page(
            'wacdmg-overview',
            __( 'Overview', 'wacdmg-ai-content-assistant' ),
            __( 'Overview', 'wacdmg-ai-content-assistant' ),
            'manage_options',
            'wacdmg-overview',
            array( $this, 'wacdmg_render_overview_page' )
        );

        // Bulk Fill edits WooCommerce products: shown only when WooCommerce is active.
        if ( $this->wacdmg_bulk_fill_available() ) {
            $this->page_hooks['wacdmg-bulk-products'] = add_submenu_page(
                'wacdmg-overview',
                __( 'Bulk Fill', 'wacdmg-ai-content-assistant' ),
                __( 'Bulk Fill', 'wacdmg-ai-content-assistant' ),
                WACDMG_Admin_API::GENERATE_CAP,
                'wacdmg-bulk-products',
                array( $this, 'wacdmg_render_bulk_products_page' )
            );
        }

        $this->page_hooks['wacdmg-content-templates'] = add_submenu_page(
            'wacdmg-overview',
            __( 'Templates', 'wacdmg-ai-content-assistant' ),
            __( 'Templates', 'wacdmg-ai-content-assistant' ),
            'manage_options',
            'wacdmg-content-templates',
            array( $this, 'wacdmg_render_content_templates_page' )
        );

        $this->page_hooks['wacdmg-settings'] = add_submenu_page(
            'wacdmg-overview',
            __( 'Settings', 'wacdmg-ai-content-assistant' ),
            __( 'Settings', 'wacdmg-ai-content-assistant' ),
            'manage_options',
            'wacdmg-settings',
            array( $this, 'wacdmg_render_settings_page' )
        );

        // Supporting pages: registered (old links keep working) but not listed in the sidebar.
        $this->page_hooks['wacdmg-image-generator'] = add_submenu_page(
            'wacdmg-overview',
            __( 'Image Generator', 'wacdmg-ai-content-assistant' ),
            __( 'Image Generator', 'wacdmg-ai-content-assistant' ),
            'manage_options',
            'wacdmg-image-generator',
            array( $this, 'wacdmg_render_image_generator_page' )
        );

        $this->page_hooks['wacdmg-usage-log'] = add_submenu_page(
            'wacdmg-overview',
            __( 'Usage Log', 'wacdmg-ai-content-assistant' ),
            __( 'Usage Log', 'wacdmg-ai-content-assistant' ),
            'manage_options',
            'wacdmg-usage-log',
            array( $this, 'wacdmg_render_usage_log_page' )
        );

    }

    /**
     * Hide the supporting pages (Image Generator, Usage Log) from the sidebar. They stay
     * registered and reachable from the in-page navigation. This runs on admin_head, after
     * WordPress has checked access to the current page: removing them on admin_menu would make
     * WordPress refuse to open them.
     */
    public function wacdmg_hide_secondary_submenus() {
        remove_submenu_page( 'wacdmg-overview', 'wacdmg-image-generator' );
        remove_submenu_page( 'wacdmg-overview', 'wacdmg-usage-log' );
    }

    /**
     * Keep the sidebar highlight on a listed item while a supporting page is open.
     *
     * @param string|null $submenu_file Current submenu file.
     * @return string|null
     */
    public function wacdmg_highlight_submenu( $submenu_file ) {
        $page = isset( $_GET['page'] ) ? sanitize_key( wp_unslash( $_GET['page'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only page slug.
        if ( 'wacdmg-image-generator' === $page ) {
            return 'wacdmg-overview';
        }
        if ( 'wacdmg-usage-log' === $page ) {
            return 'wacdmg-settings';
        }
        return $submenu_file;
    }

    /**
     * The plugin page slug for an admin hook suffix, or ''.
     *
     * @param string $hook Admin hook suffix.
     * @return string
     */
    private function wacdmg_page_for_hook( $hook ) {
        $slug = array_search( $hook, $this->page_hooks, true );
        return false === $slug ? '' : $slug;
    }

    /**
     * Header shared by every plugin page: title plus the compact horizontal navigation.
     *
     * @param string $current Current page slug.
     * @param string $title   Page heading.
     */
    public function wacdmg_render_page_header( $current, $title ) {
        $primary = array(
            'wacdmg-overview'          => __( 'Overview', 'wacdmg-ai-content-assistant' ),
            'wacdmg-bulk-products'     => __( 'Bulk Fill', 'wacdmg-ai-content-assistant' ),
            'wacdmg-content-templates' => __( 'Templates', 'wacdmg-ai-content-assistant' ),
            'wacdmg-settings'          => __( 'Settings', 'wacdmg-ai-content-assistant' ),
        );
        if ( ! $this->wacdmg_bulk_fill_available() ) {
            unset( $primary['wacdmg-bulk-products'] );
        }
        $can_manage = current_user_can( 'manage_options' );
        if ( ! $can_manage ) {
            $primary = array_intersect_key( $primary, array( 'wacdmg-bulk-products' => true ) );
        }
        $secondary = $can_manage ? array(
            'wacdmg-image-generator' => __( 'Image Generator', 'wacdmg-ai-content-assistant' ),
            'wacdmg-usage-log'       => __( 'Usage Log', 'wacdmg-ai-content-assistant' ),
        ) : array();
        ?>
        <div class="wacdmg-page-head wacdmg-ui">
            <h1><?php echo esc_html( $title ); ?></h1>
        </div>
        <nav class="wacdmg-page-head wacdmg-ui wacdmg-page-nav" aria-label="<?php esc_attr_e( 'AI Assistant', 'wacdmg-ai-content-assistant' ); ?>">
            <ul class="wacdmg-nav">
                <?php foreach ( $primary as $slug => $label ) : ?>
                    <li><a href="<?php echo esc_url( admin_url( 'admin.php?page=' . $slug ) ); ?>"<?php echo $slug === $current ? ' aria-current="page"' : ''; ?>><?php echo esc_html( $label ); ?></a></li>
                <?php endforeach; ?>
            </ul>
            <?php if ( $secondary ) : ?>
                <div class="wacdmg-nav-secondary">
                    <?php foreach ( $secondary as $slug => $label ) : ?>
                        <a href="<?php echo esc_url( admin_url( 'admin.php?page=' . $slug ) ); ?>"<?php echo $slug === $current ? ' aria-current="page"' : ''; ?>><?php echo esc_html( $label ); ?></a>
                    <?php endforeach; ?>
                </div>
                <?php // Small screens: secondary links behind "More" (no script needed); desktop keeps the row above. ?>
                <details class="wacdmg-nav-more"<?php echo isset( $secondary[ $current ] ) ? ' data-current="1"' : ''; ?>>
                    <summary><?php esc_html_e( 'More', 'wacdmg-ai-content-assistant' ); ?></summary>
                    <ul>
                        <?php foreach ( $secondary as $slug => $label ) : ?>
                            <li><a href="<?php echo esc_url( admin_url( 'admin.php?page=' . $slug ) ); ?>"<?php echo $slug === $current ? ' aria-current="page"' : ''; ?>><?php echo esc_html( $label ); ?></a></li>
                        <?php endforeach; ?>
                    </ul>
                </details>
            <?php endif; ?>
        </nav>
        <?php
    }

    /**
     * Whether the current user may use AI generation (see WACDMG_Admin_API::wacdmg_filter_generate_cap()).
     *
     * @return bool
     */
    private function wacdmg_user_can_generate() {
        return current_user_can( WACDMG_Admin_API::GENERATE_CAP );
    }

    /**
     * Register the translation guard shared by the React bundles and the field assistant.
     */
    private function wacdmg_register_translation_guard() {
        if ( ! wp_script_is( 'wacdmg-translation-guard', 'registered' ) ) {
            wp_register_script(
                'wacdmg-translation-guard',
                WACDMG_PLUGIN_URL . 'assets/js/translation-guard.js',
                array( 'wp-i18n' ),
                WACDMG_PLUGIN_VERSION,
                true
            );
            wp_set_script_translations( 'wacdmg-translation-guard', 'wacdmg-ai-content-assistant', WACDMG_PLUGIN_DIR . 'languages' );
        }
    }

    /**
     * REST base URL for the plugin namespace (works with plain permalinks too).
     *
     * @return string
     */
    private function wacdmg_api_base_url() {
        $api_namespace = defined( 'WACDMG_API_NAMESPACE' ) ? WACDMG_API_NAMESPACE : 'wacdmg/v1';
        $api_base_url  = rest_url( $api_namespace );
        if ( strpos( $api_base_url, '?rest_route=' ) !== false ) {
            $api_base_url = home_url( "/wp-json/{$api_namespace}" );
        }
        return $api_base_url;
    }

    /**
     * Enqueue admin scripts and styles.
     *
     * @param string $hook The current admin page hook suffix.
     */
    public function wacdmg_enqueue_admin_scripts( $hook ) {
        $plugin_page        = $this->wacdmg_page_for_hook( $hook );
        $is_product_page    = $this->wacdmg_is_classic_product_screen( $hook );
        $is_classic_editor  = $this->wacdmg_is_classic_editor_screen( $hook );
        $is_term_page       = $this->wacdmg_is_term_screen();

        // Editor and term screens only get the assistant when the user may generate.
        $can_generate   = $this->wacdmg_user_can_generate();
        $should_enqueue = '' !== $plugin_page || ( $can_generate && ( $is_classic_editor || $is_term_page ) );

        $this->wacdmg_enqueue_media_alt_script( $hook );
        $this->wacdmg_enqueue_field_assistant( $hook );

        if ( ! $should_enqueue ) {
            return;
        }

        wp_enqueue_style(
            'wacdmg-admin-style',
            WACDMG_PLUGIN_URL . 'css/admin-style.css',
            array(),
            WACDMG_PLUGIN_VERSION
        );

        // Main JS bundle. React and ReactDOM come from WordPress; none is bundled.
        $this->wacdmg_register_translation_guard();
        wp_enqueue_script(
            'wacdmg-admin-script',
            WACDMG_PLUGIN_URL . 'assets/js/app.js',
            array( 'react', 'react-dom', 'wp-i18n', 'wacdmg-translation-guard' ),
            WACDMG_PLUGIN_VERSION,
            true
        );
        wp_set_script_translations( 'wacdmg-admin-script', 'wacdmg-ai-content-assistant', WACDMG_PLUGIN_DIR . 'languages' );

        $screen      = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
        $post_type   = ( $screen && ! empty( $screen->post_type ) ) ? $screen->post_type : '';
        $seo_plugins = $this->wacdmg_detect_seo_plugins();

        $current_page = 'other';
        if ( '' !== $plugin_page ) {
            $current_page = self::PAGES[ $plugin_page ];
        } elseif ( $is_product_page ) {
            $current_page = 'product-editor';
        } elseif ( $is_classic_editor ) {
            $current_page = 'post-editor';
        } elseif ( $is_term_page ) {
            $current_page = 'term-editor';
        }

        $taxonomy = '';
        if ( $is_term_page ) {
            $taxonomy = ( $screen && ! empty( $screen->taxonomy ) ) ? $screen->taxonomy : '';
        }

        $term_id = 0;
        if ( $is_term_page && isset( $_GET['tag_ID'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
            $term_id = intval( $_GET['tag_ID'] );
        }

        $post_id = 0;
        if ( ( $is_classic_editor || $is_product_page ) && isset( $_GET['post'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
            $post_id = intval( $_GET['post'] );
        }

        $writing = $this->wacdmg_get_writing_languages( $post_id, $term_id );
        $data    = array(
            'ajax_url'         => admin_url( 'admin-ajax.php' ),
            'nonce'            => wp_create_nonce( 'wacdmg_admin_nonce' ),
            'rest_nonce'       => wp_create_nonce( 'wp_rest' ),
            'apiBaseUrl'       => esc_url_raw( $this->wacdmg_api_base_url() ),
            'currentPage'      => $current_page,
            'seoPlugins'       => $seo_plugins,
            'pluginUrl'        => WACDMG_PLUGIN_URL,
            'adminUrl'         => admin_url(),
            'wpDate'           => current_time( 'Y-m-d' ),
            'wpMonth'          => current_time( 'Y-m' ),
            'taxonomy'         => $taxonomy,
            'termId'           => $term_id,
            'postType'         => $post_type,
            'isProduct'        => ( $post_type === 'product' ),
            'hasWoo'           => post_type_exists( 'product' ),
            'hasBrands'        => taxonomy_exists( 'product_brand' ),
            /** This filter is documented in includes/class-wacdmg-admin-api.php */
            'thinChars'        => max( 1, (int) apply_filters( 'wacdmg_thin_description_chars', 160 ) ),
            'canInsights'      => class_exists( 'WACDMG_Content_Insights' ) && WACDMG_Content_Insights::available() && WACDMG_Content_Insights::user_can(),
            'hasWpml'          => defined( 'ICL_SITEPRESS_VERSION' ),
            'hasPolylang'      => function_exists( 'pll_get_post' ),
            'hasYikesTabs'     => class_exists( 'YIKES_Custom_Product_Tabs' ) || defined( 'YIKES_CUSTOM_PRODUCT_TABS_VERSION' ),
            'translationLangs' => $this->wacdmg_get_translation_languages(),
            'languages'        => $writing['options'],
            'defaultLanguage'  => $writing['default'],
            'siteLanguage'     => $writing['site'],
            'languageSource'   => $writing['source'],
            'defaultTone'      => $this->wacdmg_get_default_tone(),
            'settingsUrl'      => admin_url( 'admin.php?page=wacdmg-settings' ),
            'canManage'        => current_user_can( 'manage_options' ),
            'canGenerate'      => $can_generate,
            'urls'             => $this->wacdmg_admin_urls(),
        );

        if ( 'overview' === $current_page && class_exists( 'WACDMG_Admin_API' ) ) {
            $data['overview'] = WACDMG_Admin_API::wacdmg_instance()->wacdmg_get_overview_data();
        }
        if ( 'bulk-products' === $current_page ) {
            $data['bulkLimit'] = 20;
            $data['bulkOver']  = isset( $_GET['wacdmg_over'] ) ? max( 0, intval( $_GET['wacdmg_over'] ) ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Display-only count.
        }

        wp_localize_script( 'wacdmg-admin-script', 'wacdmgAdmin', $data );
    }

    /**
     * Admin URLs used by the React screens for navigation shortcuts.
     *
     * @return array
     */
    private function wacdmg_admin_urls() {
        $has_woo = post_type_exists( 'product' );
        return array(
            'overview'       => admin_url( 'admin.php?page=wacdmg-overview' ),
            'settings'       => admin_url( 'admin.php?page=wacdmg-settings' ),
            'templates'      => admin_url( 'admin.php?page=wacdmg-content-templates' ),
            'imageGenerator' => admin_url( 'admin.php?page=wacdmg-image-generator' ),
            'usageLog'       => admin_url( 'admin.php?page=wacdmg-usage-log' ),
            'bulkFill'       => $this->wacdmg_bulk_fill_available() ? admin_url( 'admin.php?page=wacdmg-bulk-products' ) : '',
            'products'       => $has_woo && current_user_can( 'edit_products' ) ? admin_url( 'edit.php?post_type=product' ) : '',
            'newProduct'     => $has_woo && current_user_can( 'edit_products' ) ? admin_url( 'post-new.php?post_type=product' ) : '',
            'posts'          => current_user_can( 'edit_posts' ) ? admin_url( 'edit.php' ) : '',
            'newPost'        => current_user_can( 'edit_posts' ) ? admin_url( 'post-new.php' ) : '',
            'media'          => current_user_can( 'upload_files' ) ? admin_url( 'upload.php' ) : '',
        );
    }

    /**
     * Default writing tone from Settings → Writing Preferences.
     *
     * @return string
     */
    private function wacdmg_get_default_tone() {
        $creds = get_option( 'wacdmg_ai_creds', array() );
        $tone  = is_array( $creds ) && ! empty( $creds['default_tone'] ) ? sanitize_key( $creds['default_tone'] ) : 'persuasive';
        return in_array( $tone, WACDMG_Admin_API::TONES, true ) ? $tone : 'persuasive';
    }

    /**
     * Whether the current admin screen is a classic WooCommerce product editor.
     *
     * @param string $hook Current admin hook.
     * @return bool
     */
    private function wacdmg_is_classic_product_screen( $hook ) {
        if ( $hook !== 'post.php' && $hook !== 'post-new.php' ) {
            return false;
        }

        $screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
        if ( $screen && isset( $screen->post_type ) && $screen->post_type === 'product' ) {
            return true;
        }

        if ( isset( $_GET['post_type'] ) && sanitize_key( wp_unslash( $_GET['post_type'] ) ) === 'product' ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
            return true;
        }

        if ( $hook === 'post.php' && isset( $_GET['post'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
            $post_id = intval( $_GET['post'] );
            return $post_id && get_post_type( $post_id ) === 'product';
        }

        return false;
    }

    /**
     * Whether the current screen is a classic (non-block) post editor.
     *
     * @param string $hook Current admin hook.
     * @return bool
     */
    private function wacdmg_is_classic_editor_screen( $hook ) {
        if ( $hook !== 'post.php' && $hook !== 'post-new.php' ) {
            return false;
        }

        $screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
        if ( $screen && ! empty( $screen->is_block_editor ) ) {
            return false;
        }

        $post_type = '';
        if ( $screen && ! empty( $screen->post_type ) ) {
            $post_type = $screen->post_type;
        } elseif ( isset( $_GET['post_type'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
            $post_type = sanitize_key( wp_unslash( $_GET['post_type'] ) );
        } elseif ( $hook === 'post-new.php' ) {
            $post_type = 'post';
        } elseif ( $hook === 'post.php' && isset( $_GET['post'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended
            $post_type = get_post_type( intval( $_GET['post'] ) );
        }

        if ( ! $post_type || $post_type === 'attachment' ) {
            return false;
        }

        $object = get_post_type_object( $post_type );
        return $object && ! empty( $object->show_ui );
    }

    /**
     * Whether the current screen is a public taxonomy term editor.
     *
     * @return bool
     */
    private function wacdmg_is_term_screen() {
        $screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
        if ( ! $screen || empty( $screen->taxonomy ) ) {
            return false;
        }
        $taxonomy = get_taxonomy( $screen->taxonomy );
        return $taxonomy && ! empty( $taxonomy->show_ui );
    }

    /**
     * Back-compat alias.
     *
     * @return bool
     */
    private function wacdmg_is_product_term_screen() {
        return $this->wacdmg_is_term_screen();
    }

    /**
     * Detect active SEO plugins.
     *
     * @return array
     */
    private function wacdmg_detect_seo_plugins() {
        if ( class_exists( 'WACDMG_SEO' ) ) {
            $seo = new WACDMG_SEO();
            return $seo->wacdmg_detect_seo_plugins();
        }
        $plugins = array();
        if ( defined( 'WPSEO_VERSION' ) ) {
            $plugins[] = 'yoast';
        }
        if ( defined( 'RANK_MATH_VERSION' ) ) {
            $plugins[] = 'rankmath';
        }
        if ( class_exists( 'AIOSEO\Plugin\AIOSEO' ) ) {
            $plugins[] = 'aioseo';
        }
        return $plugins;
    }

    /**
     * AI output languages: locale or language code => English name sent to the AI.
     *
     * The English name is what the prompt uses ("Write in German"); the label shown in the
     * interface is translated separately (see wacdmg_language_label()).
     *
     * @return array
     */
    public static function wacdmg_language_catalog() {
        return array(
            'en'    => 'English',
            'pt_PT' => 'Portuguese',
            'pt_BR' => 'Portuguese (Brazil)',
            'es'    => 'Spanish',
            'fr'    => 'French',
            'de'    => 'German',
            'it'    => 'Italian',
            'nl'    => 'Dutch',
            'pl'    => 'Polish',
            'el'    => 'Greek',
            'tr'    => 'Turkish',
            'ru'    => 'Russian',
            'uk'    => 'Ukrainian',
            'cs'    => 'Czech',
            'ro'    => 'Romanian',
            'hu'    => 'Hungarian',
            'sv'    => 'Swedish',
            'da'    => 'Danish',
            'nb'    => 'Norwegian',
            'fi'    => 'Finnish',
            'ar'    => 'Arabic',
            'fa'    => 'Persian',
            'he'    => 'Hebrew',
            'ur'    => 'Urdu',
            'hi'    => 'Hindi',
            'bn'    => 'Bengali',
            'ml'    => 'Malayalam',
            'ta'    => 'Tamil',
            'id'    => 'Indonesian',
            'vi'    => 'Vietnamese',
            'th'    => 'Thai',
            'zh_CN' => 'Chinese (Simplified)',
            'zh_TW' => 'Chinese (Traditional)',
            'ja'    => 'Japanese',
            'ko'    => 'Korean',
        );
    }

    /**
     * Translated interface label for an English language name from the catalog.
     *
     * @param string $name English language name.
     * @return string
     */
    public static function wacdmg_language_label( $name ) {
        $labels = array(
            'English'               => __( 'English', 'wacdmg-ai-content-assistant' ),
            'Portuguese'            => __( 'Portuguese', 'wacdmg-ai-content-assistant' ),
            'Portuguese (Brazil)'   => __( 'Portuguese (Brazil)', 'wacdmg-ai-content-assistant' ),
            'Spanish'               => __( 'Spanish', 'wacdmg-ai-content-assistant' ),
            'French'                => __( 'French', 'wacdmg-ai-content-assistant' ),
            'German'                => __( 'German', 'wacdmg-ai-content-assistant' ),
            'Italian'               => __( 'Italian', 'wacdmg-ai-content-assistant' ),
            'Dutch'                 => __( 'Dutch', 'wacdmg-ai-content-assistant' ),
            'Polish'                => __( 'Polish', 'wacdmg-ai-content-assistant' ),
            'Greek'                 => __( 'Greek', 'wacdmg-ai-content-assistant' ),
            'Turkish'               => __( 'Turkish', 'wacdmg-ai-content-assistant' ),
            'Russian'               => __( 'Russian', 'wacdmg-ai-content-assistant' ),
            'Ukrainian'             => __( 'Ukrainian', 'wacdmg-ai-content-assistant' ),
            'Czech'                 => __( 'Czech', 'wacdmg-ai-content-assistant' ),
            'Romanian'              => __( 'Romanian', 'wacdmg-ai-content-assistant' ),
            'Hungarian'             => __( 'Hungarian', 'wacdmg-ai-content-assistant' ),
            'Swedish'               => __( 'Swedish', 'wacdmg-ai-content-assistant' ),
            'Danish'                => __( 'Danish', 'wacdmg-ai-content-assistant' ),
            'Norwegian'             => __( 'Norwegian', 'wacdmg-ai-content-assistant' ),
            'Finnish'               => __( 'Finnish', 'wacdmg-ai-content-assistant' ),
            'Arabic'                => __( 'Arabic', 'wacdmg-ai-content-assistant' ),
            'Persian'               => __( 'Persian', 'wacdmg-ai-content-assistant' ),
            'Hebrew'                => __( 'Hebrew', 'wacdmg-ai-content-assistant' ),
            'Urdu'                  => __( 'Urdu', 'wacdmg-ai-content-assistant' ),
            'Hindi'                 => __( 'Hindi', 'wacdmg-ai-content-assistant' ),
            'Bengali'               => __( 'Bengali', 'wacdmg-ai-content-assistant' ),
            'Malayalam'             => __( 'Malayalam', 'wacdmg-ai-content-assistant' ),
            'Tamil'                 => __( 'Tamil', 'wacdmg-ai-content-assistant' ),
            'Indonesian'            => __( 'Indonesian', 'wacdmg-ai-content-assistant' ),
            'Vietnamese'            => __( 'Vietnamese', 'wacdmg-ai-content-assistant' ),
            'Thai'                  => __( 'Thai', 'wacdmg-ai-content-assistant' ),
            'Chinese (Simplified)'  => __( 'Chinese (Simplified)', 'wacdmg-ai-content-assistant' ),
            'Chinese (Traditional)' => __( 'Chinese (Traditional)', 'wacdmg-ai-content-assistant' ),
            'Japanese'              => __( 'Japanese', 'wacdmg-ai-content-assistant' ),
            'Korean'                => __( 'Korean', 'wacdmg-ai-content-assistant' ),
        );
        return isset( $labels[ $name ] ) ? $labels[ $name ] : $name;
    }

    /**
     * English language name for a WordPress locale (de_DE, pt_BR, zh_TW…).
     *
     * Uses the built-in catalog, then WordPress's cached language list (never a remote
     * request on page load), then the locale code itself, which AI models understand.
     *
     * @param string $locale Locale.
     * @return string
     */
    public static function wacdmg_language_for_locale( $locale ) {
        $locale  = (string) $locale;
        $catalog = self::wacdmg_language_catalog();
        if ( '' === $locale ) {
            return 'English';
        }
        if ( isset( $catalog[ $locale ] ) ) {
            return $catalog[ $locale ];
        }
        $prefix = strtolower( substr( $locale, 0, 2 ) );
        if ( 'pt' === $prefix ) {
            return 'pt_BR' === $locale ? $catalog['pt_BR'] : $catalog['pt_PT'];
        }
        if ( 'zh' === $prefix ) {
            return in_array( $locale, array( 'zh_TW', 'zh_HK' ), true ) ? $catalog['zh_TW'] : $catalog['zh_CN'];
        }
        if ( 'nn' === $prefix || 'no' === $prefix ) {
            return $catalog['nb'];
        }
        if ( isset( $catalog[ $prefix ] ) ) {
            return $catalog[ $prefix ];
        }
        $translations = get_site_transient( 'available_translations' );
        if ( is_array( $translations ) && ! empty( $translations[ $locale ]['english_name'] ) ) {
            return (string) $translations[ $locale ]['english_name'];
        }
        return $locale;
    }

    /**
     * Locale of a post or term in Polylang or WPML, or ''.
     *
     * @param int $post_id Post ID.
     * @param int $term_id Term ID.
     * @return string
     */
    private static function wacdmg_content_locale( $post_id = 0, $term_id = 0 ) {
        if ( $post_id ) {
            if ( function_exists( 'pll_get_post_language' ) ) {
                $locale = pll_get_post_language( $post_id, 'locale' );
                if ( $locale ) {
                    return (string) $locale;
                }
            }
            if ( has_filter( 'wpml_post_language_details' ) ) {
                $details = apply_filters( 'wpml_post_language_details', null, $post_id );
                if ( is_array( $details ) && ! empty( $details['locale'] ) ) {
                    return (string) $details['locale'];
                }
            }
        }
        if ( $term_id && function_exists( 'pll_get_term_language' ) ) {
            $locale = pll_get_term_language( $term_id, 'locale' );
            if ( $locale ) {
                return (string) $locale;
            }
        }
        // New content in a multilingual site: the language being edited in the admin.
        if ( function_exists( 'pll_current_language' ) ) {
            $locale = pll_current_language( 'locale' );
            if ( $locale ) {
                return (string) $locale;
            }
        }
        if ( defined( 'ICL_LANGUAGE_CODE' ) && has_filter( 'wpml_active_languages' ) ) {
            $languages = apply_filters( 'wpml_active_languages', null, array( 'skip_missing' => 0 ) );
            if ( is_array( $languages ) && ! empty( $languages[ ICL_LANGUAGE_CODE ]['default_locale'] ) ) {
                return (string) $languages[ ICL_LANGUAGE_CODE ]['default_locale'];
            }
        }
        return '';
    }

    /**
     * Default AI output language for an item, resolved on the server: the Settings choice, then
     * the content's own language (Polylang or WPML), then the site language.
     *
     * @param int $post_id Post ID (0 for none).
     * @param int $term_id Term ID (0 for none).
     * @return string English language name.
     */
    public static function wacdmg_resolve_output_language( $post_id = 0, $term_id = 0 ) {
        $creds  = get_option( 'wacdmg_ai_creds', array() );
        $chosen = is_array( $creds ) && ! empty( $creds['default_language'] ) ? (string) $creds['default_language'] : 'auto';
        if ( 'auto' !== $chosen ) {
            return $chosen;
        }
        $locale = self::wacdmg_content_locale( (int) $post_id, (int) $term_id );
        return self::wacdmg_language_for_locale( '' !== $locale ? $locale : get_locale() );
    }

    /**
     * AI output languages for the editors, and the default for the item being edited.
     *
     * Order: the language chosen in Settings → Writing Preferences, then the content's own
     * language (Polylang or WPML), then the site language. The admin interface language is
     * never used: an English-speaking editor may write a German shop.
     *
     * @param int $post_id Post being edited, if any.
     * @param int $term_id Term being edited, if any.
     * @return array { languages: string[], options: array[], default: string, site: string, source: string }
     */
    public function wacdmg_get_writing_languages( $post_id = 0, $term_id = 0 ) {
        $site    = self::wacdmg_language_for_locale( get_locale() );
        $creds   = get_option( 'wacdmg_ai_creds', array() );
        $chosen  = is_array( $creds ) && ! empty( $creds['default_language'] ) ? (string) $creds['default_language'] : 'auto';
        $default = '';
        $source  = 'site';

        if ( 'auto' !== $chosen ) {
            $default = $chosen;
            $source  = 'settings';
        } else {
            $content_locale = self::wacdmg_content_locale( (int) $post_id, (int) $term_id );
            if ( '' !== $content_locale ) {
                $default = self::wacdmg_language_for_locale( $content_locale );
                $source  = 'content';
            }
        }
        if ( '' === $default ) {
            $default = '' !== $site ? $site : 'English';
        }

        $names = array_values( array_unique( self::wacdmg_language_catalog() ) );
        foreach ( array( $site, $default ) as $extra ) {
            if ( '' !== $extra && ! in_array( $extra, $names, true ) ) {
                array_unshift( $names, $extra );
            }
        }

        $options = array();
        foreach ( $names as $name ) {
            $options[] = array(
                'value' => $name,
                'label' => self::wacdmg_language_label( $name ),
            );
        }

        return array(
            'languages' => $names,
            'options'   => $options,
            'default'   => $default,
            'site'      => $site,
            'source'    => $source,
        );
    }

    /**
     * Other languages available for WPML / Polylang.
     *
     * @return array
     */
    private function wacdmg_get_translation_languages() {
        $langs = array();
        $current = '';
        if ( defined( 'ICL_LANGUAGE_CODE' ) ) {
            $current = ICL_LANGUAGE_CODE;
        } elseif ( function_exists( 'pll_current_language' ) ) {
            $current = pll_current_language();
        }

        if ( has_filter( 'wpml_active_languages' ) ) {
            $wpml = apply_filters( 'wpml_active_languages', null, array( 'skip_missing' => 0 ) );
            if ( is_array( $wpml ) ) {
                foreach ( $wpml as $code => $data ) {
                    if ( $current && $code === $current ) {
                        continue;
                    }
                    $langs[] = array(
                        'code' => $code,
                        'name' => isset( $data['native_name'] ) ? $data['native_name'] : $code,
                    );
                }
            }
        } elseif ( function_exists( 'pll_languages_list' ) ) {
            $list = pll_languages_list( array( 'fields' => 'slug' ) );
            $names = function_exists( 'pll_languages_list' ) ? pll_languages_list( array( 'fields' => 'name' ) ) : array();
            if ( is_array( $list ) ) {
                foreach ( $list as $i => $code ) {
                    if ( $current && $code === $current ) {
                        continue;
                    }
                    $langs[] = array(
                        'code' => $code,
                        'name' => isset( $names[ $i ] ) ? $names[ $i ] : $code,
                    );
                }
            }
        }
        return $langs;
    }

    /**
     * Register the term assistant on public taxonomies.
     */
    public function wacdmg_register_term_panels() {
        $taxes = get_taxonomies( array( 'show_ui' => true ), 'names' );
        if ( ! is_array( $taxes ) ) {
            return;
        }
        foreach ( $taxes as $taxonomy ) {
            add_action( $taxonomy . '_edit_form', array( $this, 'wacdmg_render_term_panel' ) );
        }
    }

    /**
     * Enqueue Media Library alt-text helper on upload and editor screens.
     *
     * @param string $hook Current admin hook.
     */
    private function wacdmg_enqueue_media_alt_script( $hook ) {
        $media_hooks = array( 'upload.php', 'post.php', 'post-new.php', 'media.php' );
        if ( ! in_array( $hook, $media_hooks, true ) ) {
            return;
        }
        if ( ! current_user_can( 'upload_files' ) || ! $this->wacdmg_user_can_generate() ) {
            return;
        }

        wp_enqueue_style(
            'wacdmg-admin-style',
            WACDMG_PLUGIN_URL . 'css/admin-style.css',
            array(),
            WACDMG_PLUGIN_VERSION
        );

        wp_enqueue_script(
            'wacdmg-media-alt',
            WACDMG_PLUGIN_URL . 'assets/js/media-alt.js',
            array( 'jquery', 'wp-i18n' ),
            WACDMG_PLUGIN_VERSION,
            true
        );
        wp_set_script_translations( 'wacdmg-media-alt', 'wacdmg-ai-content-assistant', WACDMG_PLUGIN_DIR . 'languages' );

        wp_localize_script(
            'wacdmg-media-alt',
            'wacdmgMediaAlt',
            array(
                'apiBaseUrl'  => esc_url_raw( $this->wacdmg_api_base_url() ),
                'restNonce'   => wp_create_nonce( 'wp_rest' ),
                'settingsUrl' => current_user_can( 'manage_options' ) ? admin_url( 'admin.php?page=wacdmg-settings' ) : '',
            )
        );
    }

    /**
     * Enqueue field-assistant on post, term, and Elementor editor screens.
     *
     * @param string $hook Current admin hook or empty on Elementor.
     */
    public function wacdmg_enqueue_field_assistant( $hook = '' ) {
        $media_hooks = array( 'post.php', 'post-new.php', 'edit-tags.php', 'term.php' );
        $is_elementor = doing_action( 'elementor/editor/after_enqueue_scripts' );
        if ( ! $is_elementor && ! in_array( $hook, $media_hooks, true ) ) {
            return;
        }
        if ( ! $this->wacdmg_user_can_generate() ) {
            return;
        }

        wp_enqueue_style(
            'wacdmg-admin-style',
            WACDMG_PLUGIN_URL . 'css/admin-style.css',
            array(),
            WACDMG_PLUGIN_VERSION
        );

        // DOMPurify (MPL-2.0 OR Apache-2.0), used to sanitize AI-generated HTML before it reaches an editor.
        wp_register_script(
            'wacdmg-dompurify',
            WACDMG_PLUGIN_URL . 'assets/js/lib/purify.min.js',
            array(),
            '3.4.17',
            true
        );

        $this->wacdmg_register_translation_guard();
        wp_enqueue_script(
            'wacdmg-field-assistant',
            WACDMG_PLUGIN_URL . 'assets/js/field-assistant.js',
            array( 'wacdmg-dompurify', 'wacdmg-translation-guard', 'wp-i18n' ),
            WACDMG_PLUGIN_VERSION,
            true
        );
        wp_set_script_translations( 'wacdmg-field-assistant', 'wacdmg-ai-content-assistant', WACDMG_PLUGIN_DIR . 'languages' );

        $post_id = 0;
        if ( isset( $_GET['post'] ) ) { // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only ID for the language default.
            $post_id = intval( $_GET['post'] );
        }
        $term_id = isset( $_GET['tag_ID'] ) ? intval( $_GET['tag_ID'] ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only ID for the language default.
        $writing = $this->wacdmg_get_writing_languages( $post_id, $term_id );

        wp_localize_script(
            'wacdmg-field-assistant',
            'wacdmgFieldAssistant',
            array(
                'apiBaseUrl'      => esc_url_raw( $this->wacdmg_api_base_url() ),
                'restNonce'       => wp_create_nonce( 'wp_rest' ),
                'languages'       => $writing['options'],
                'defaultLanguage' => $writing['default'],
                'defaultTone'     => $this->wacdmg_get_default_tone(),
                'settingsUrl'     => current_user_can( 'manage_options' ) ? admin_url( 'admin.php?page=wacdmg-settings' ) : '',
            )
        );
    }

    /**
     * Add an AI alt-text button to the attachment edit form.
     *
     * @param array   $fields Existing attachment fields.
     * @param WP_Post $post   Attachment post.
     * @return array
     */
    public function wacdmg_attachment_alt_field( $fields, $post ) {
        if ( ! $post || ! wp_attachment_is_image( $post->ID ) || ! current_user_can( 'edit_post', $post->ID ) || ! $this->wacdmg_user_can_generate() ) {
            return $fields;
        }

        $fields['wacdmg_ai_alt'] = array(
            'label' => __( 'AI Alt Text', 'wacdmg-ai-content-assistant' ),
            'input' => 'html',
            'html'  => sprintf(
                '<span class="wacdmg-scope wacdmg-media-ai"><button type="button" class="button wacdmg-gen-alt-btn" data-attachment-id="%1$d"><span class="wacdmg-field-ai-icon" aria-hidden="true">&#10022;</span> %2$s</button> <span class="wacdmg-alt-status wacdmg-field-ai-status" role="status" aria-live="polite"></span></span>',
                intval( $post->ID ),
                esc_html__( 'Write alt text with AI', 'wacdmg-ai-content-assistant' )
            ),
        );

        $fields['wacdmg_ai_caption'] = array(
            'label' => __( 'AI Caption', 'wacdmg-ai-content-assistant' ),
            'input' => 'html',
            'html'  => sprintf(
                '<span class="wacdmg-scope wacdmg-media-ai"><button type="button" class="button wacdmg-gen-caption-btn" data-attachment-id="%1$d"><span class="wacdmg-field-ai-icon" aria-hidden="true">&#10022;</span> %2$s</button> <span class="wacdmg-caption-status wacdmg-field-ai-status" role="status" aria-live="polite"></span></span>',
                intval( $post->ID ),
                esc_html__( 'Write caption with AI', 'wacdmg-ai-content-assistant' )
            ),
        );

        return $fields;
    }

    /**
     * Enqueue scripts for the Gutenberg block editor.
     */
    public function wacdmg_enqueue_admin_block_scripts() {
        if ( ! $this->wacdmg_user_can_generate() ) {
            return;
        }
        $this->wacdmg_register_translation_guard();
        wp_enqueue_script(
            'wacdmg-block-enhancer',
            WACDMG_PLUGIN_URL . 'assets/js/block-enhancer.js',
            array(
                'wacdmg-translation-guard',
                'wp-blocks',
                'wp-element',
                'wp-editor',
                'wp-components',
                'wp-hooks',
                'wp-i18n',
                'wp-data',
                'wp-block-editor',
                'wp-plugins',
            ),
            WACDMG_PLUGIN_VERSION,
            true
        );
        wp_set_script_translations( 'wacdmg-block-enhancer', 'wacdmg-ai-content-assistant', WACDMG_PLUGIN_DIR . 'languages' );

        // Block editor panels use the shared review styles.
        wp_enqueue_style(
            'wacdmg-admin-style',
            WACDMG_PLUGIN_URL . 'css/admin-style.css',
            array(),
            WACDMG_PLUGIN_VERSION
        );

        $seo_plugins = $this->wacdmg_detect_seo_plugins();
        $post_id     = isset( $_GET['post'] ) ? intval( $_GET['post'] ) : 0; // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- Read-only ID for the language default.
        $writing     = $this->wacdmg_get_writing_languages( $post_id );

        wp_localize_script( 'wacdmg-block-enhancer', 'wacdmgAdmin', array(
            'ajax_url'         => admin_url( 'admin-ajax.php' ),
            'nonce'            => wp_create_nonce( 'wacdmg_admin_nonce' ),
            'rest_nonce'       => wp_create_nonce( 'wp_rest' ),
            'apiBaseUrl'       => esc_url_raw( $this->wacdmg_api_base_url() ),
            'seoPlugins'       => $seo_plugins,
            'pluginUrl'        => WACDMG_PLUGIN_URL,
            'adminUrl'         => admin_url(),
            'wpDate'           => current_time( 'Y-m-d' ),
            'wpMonth'          => current_time( 'Y-m' ),
            'hasBrands'        => taxonomy_exists( 'product_brand' ),
            'hasWpml'          => defined( 'ICL_SITEPRESS_VERSION' ),
            'hasPolylang'      => function_exists( 'pll_get_post' ),
            'translationLangs' => $this->wacdmg_get_translation_languages(),
            'languages'        => $writing['options'],
            'defaultLanguage'  => $writing['default'],
            'siteLanguage'     => $writing['site'],
            'languageSource'   => $writing['source'],
            'defaultTone'      => $this->wacdmg_get_default_tone(),
            'settingsUrl'      => admin_url( 'admin.php?page=wacdmg-settings' ),
            'canManage'        => current_user_can( 'manage_options' ),
            'canGenerate'      => true,
        ) );
    }

    /**
     * Render a plugin page: shared header and navigation, then the React mount point.
     *
     * @param string $slug         Page slug.
     * @param string $title        Page heading.
     * @param string $container_id React container ID.
     */
    private function wacdmg_render_app_page( $slug, $title, $container_id ) {
        echo '<div class="wrap wacdmg-wrap">';
        $this->wacdmg_render_page_header( $slug, $title );
        printf(
            '<div id="%1$s" class="wacdmg-ui wacdmg-page"><p class="wacdmg-loading"><span class="wacdmg-spinner" aria-hidden="true"></span>%2$s</p><noscript><p>%3$s</p></noscript></div>',
            esc_attr( $container_id ),
            esc_html__( 'Loading…', 'wacdmg-ai-content-assistant' ),
            esc_html__( 'This screen needs JavaScript.', 'wacdmg-ai-content-assistant' )
        );
        echo '</div>';
    }

    /**
     * Render the Overview page.
     */
    public function wacdmg_render_overview_page() {
        if ( ! current_user_can( 'manage_options' ) ) {
            return;
        }
        $this->wacdmg_render_app_page( 'wacdmg-overview', __( 'AI Assistant', 'wacdmg-ai-content-assistant' ), 'wacdmg-overview-container' );
    }

    /**
     * Render the Settings page.
     */
    public function wacdmg_render_settings_page() {
        if ( ! current_user_can( 'manage_options' ) ) {
            return;
        }
        $this->wacdmg_render_app_page( 'wacdmg-settings', __( 'AI Assistant Settings', 'wacdmg-ai-content-assistant' ), 'wacdmg-settings-container' );
    }

    /**
     * Render the Image Generator page.
     */
    public function wacdmg_render_image_generator_page() {
        if ( ! current_user_can( 'manage_options' ) ) {
            return;
        }
        $this->wacdmg_render_app_page( 'wacdmg-image-generator', __( 'Image Generator', 'wacdmg-ai-content-assistant' ), 'wacdmg-image-generator-container' );
    }

    /**
     * Render the Templates page.
     */
    public function wacdmg_render_content_templates_page() {
        if ( ! current_user_can( 'manage_options' ) ) {
            return;
        }
        $this->wacdmg_render_app_page( 'wacdmg-content-templates', __( 'Templates', 'wacdmg-ai-content-assistant' ), 'wacdmg-templates-container' );
    }

    /**
     * Render the Usage Log page.
     */
    public function wacdmg_render_usage_log_page() {
        if ( ! current_user_can( 'manage_options' ) ) {
            return;
        }
        $this->wacdmg_render_app_page( 'wacdmg-usage-log', __( 'Usage Log', 'wacdmg-ai-content-assistant' ), 'wacdmg-usage-log-container' );
    }

    /**
     * Render the Bulk Fill page.
     */
    public function wacdmg_render_bulk_products_page() {
        if ( ! $this->wacdmg_user_can_generate() ) {
            return;
        }
        $this->wacdmg_render_app_page( 'wacdmg-bulk-products', __( 'Bulk Fill', 'wacdmg-ai-content-assistant' ), 'wacdmg-bulk-fill-container' );
    }

    /**
     * Mount the AI assistant on product category and tag edit screens.
     */
    public function wacdmg_render_term_panel( $term = null ) {
        if ( ! $this->wacdmg_user_can_generate() ) {
            return;
        }
        if ( $term instanceof WP_Term && ! current_user_can( 'edit_term', $term->term_id ) ) {
            return;
        }
        echo '<div id="wacdmg-term-container" class="wacdmg-term-container"></div>';
    }

    /**
     * Add a Products list bulk action for empty-field fill.
     *
     * @param array $actions Bulk actions.
     * @return array
     */
    public function wacdmg_register_product_bulk_action( $actions ) {
        if ( ! $this->wacdmg_user_can_generate() ) {
            return $actions;
        }
        $actions['wacdmg_fill_empty'] = __( 'AI fill empty content', 'wacdmg-ai-content-assistant' );
        return $actions;
    }

    /**
     * Send selected products to the bulk fill review screen.
     *
     * @param string $redirect Redirect URL.
     * @param string $action   Bulk action slug.
     * @param array  $post_ids Selected IDs.
     * @return string
     */
    public function wacdmg_handle_product_bulk_action( $redirect, $action, $post_ids ) {
        if ( $action !== 'wacdmg_fill_empty' || ! $this->wacdmg_user_can_generate() ) {
            return $redirect;
        }
        $all = array_values( array_unique( array_filter( array_map( 'intval', $post_ids ) ) ) );
        $ids = array_slice( $all, 0, 20 );
        $args = array(
            'page'       => 'wacdmg-bulk-products',
            // Not "ids": WordPress strips that from admin URLs (wp_removable_query_args) before the page reads it.
            'wacdmg_ids' => implode( ',', $ids ),
        );
        // Bulk Fill reviews up to 20 products at a time; tell the page how many were left out.
        if ( count( $all ) > count( $ids ) ) {
            $args['wacdmg_over'] = count( $all ) - count( $ids );
        }
        return add_query_arg( $args, admin_url( 'admin.php' ) );
    }

    /**
     * Add a React mount div above the product description in the WooCommerce product edit screen.
     *
     * @param WP_Post $post The current post object.
     */
    public function wacdmg_add_div_above_product_description( $post ) {
        if ( ! $post || empty( $post->post_type ) || $post->post_type === 'attachment' ) {
            return;
        }

        $object = get_post_type_object( $post->post_type );
        if ( ! $object || empty( $object->show_ui ) ) {
            return;
        }

        if ( ! $this->wacdmg_user_can_generate() || ! current_user_can( 'edit_post', $post->ID ) ) {
            return;
        }

        if ( $post->post_type !== 'product' ) {
            $screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
            if ( $screen && ! empty( $screen->is_block_editor ) ) {
                return;
            }
        }

        echo '<div id="wacdmg-description-container" class="wacdmg-description-container"></div>';
        $this->wacdmg_container_printed = true;
    }

    /**
     * Whether the editor assistant container was printed on this screen.
     *
     * @var bool
     */
    private $wacdmg_container_printed = false;

    /**
     * Slot in the description editor's toolbar (next to "Add Media"), where the compact
     * "Write with AI" menu is shown. Uses the core media_buttons hook; only for the main editor
     * and only where the assistant itself is shown. Without it, the menu stays above the editor.
     *
     * @param string $editor_id Editor ID.
     */
    public function wacdmg_editor_toolbar_slot( $editor_id ) {
        if ( 'content' !== $editor_id || ! $this->wacdmg_container_printed ) {
            return;
        }
        echo '<span id="wacdmg-editor-toolbar-slot" class="wacdmg-ui wacdmg-toolbar-slot"></span>';
    }
}