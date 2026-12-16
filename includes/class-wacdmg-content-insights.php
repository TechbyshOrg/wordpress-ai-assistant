<?php
/**
 * Content Overview: counts of WooCommerce products with content gaps, for the Overview page.
 *
 * No AI request is made here. A scan runs only when an administrator starts it, in batches of
 * BATCH products (one request each, driven by the browser), with a few bounded queries per batch.
 * Results are kept in one non-autoloaded option with the time they were calculated; any product,
 * image or SEO change marks them as out of date, and the page offers a refresh. There is no cron.
 *
 * The product list (edit.php) and the Media Library list view (upload.php?mode=list) accept
 * ?wacdmg_insight=<metric> to show the products or images behind a count (at most MAX_IDS).
 *
 * @package WACDMG
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class WACDMG_Content_Insights {

    const OPTION       = 'wacdmg_content_insights';
    const STALE_OPTION = 'wacdmg_content_insights_stale';
    const LOCK         = 'wacdmg_content_insights_lock';
    const BATCH        = 500;
    const MAX_IDS      = 1000;
    const STATUSES     = array( 'publish', 'draft', 'pending', 'private', 'future' );

    /** Product metrics (link to the product list) and image metrics (link to the Media Library). */
    const PRODUCT_METRICS = array( 'missing_description', 'short_description', 'missing_short', 'missing_seo' );
    const IMAGE_METRICS   = array( 'missing_alt' );

    /** Meta keys whose change makes the results out of date. */
    const WATCHED_META = array(
        '_wp_attachment_image_alt',
        '_thumbnail_id',
        '_product_image_gallery',
        '_yoast_wpseo_title',
        '_yoast_wpseo_metadesc',
        'rank_math_title',
        'rank_math_description',
        '_seopress_titles_title',
        '_seopress_titles_desc',
        '_aioseo_title',
        '_aioseo_description',
    );

    /**
     * Hooks: out-of-date marking and the list filters.
     */
    public static function init() {
        foreach ( array( 'save_post_product', 'save_post_product_variation' ) as $hook ) {
            add_action( $hook, array( __CLASS__, 'mark_stale' ) );
        }
        add_action( 'before_delete_post', array( __CLASS__, 'maybe_mark_stale_for_post' ) );
        add_action( 'trashed_post', array( __CLASS__, 'maybe_mark_stale_for_post' ) );
        add_action( 'untrashed_post', array( __CLASS__, 'maybe_mark_stale_for_post' ) );
        foreach ( array( 'added_post_meta', 'updated_post_meta', 'deleted_post_meta' ) as $hook ) {
            add_action( $hook, array( __CLASS__, 'maybe_mark_stale_for_meta' ), 10, 3 );
        }
        if ( is_admin() ) {
            add_action( 'pre_get_posts', array( __CLASS__, 'filter_list' ) );
            add_action( 'admin_notices', array( __CLASS__, 'list_notice' ) );
        }
    }

    /**
     * Whether the overview applies: WooCommerce products exist as a post type.
     *
     * @return bool
     */
    public static function available() {
        return class_exists( 'WooCommerce' ) && post_type_exists( 'product' );
    }

    /**
     * Who may run and see the scan: users who can edit every product. Counts are site-wide.
     *
     * @return bool
     */
    public static function user_can() {
        return current_user_can( 'edit_others_products' ) || current_user_can( 'manage_options' );
    }

    /**
     * Mark stored results as out of date (one write, only the first time).
     */
    public static function mark_stale() {
        if ( false === get_option( self::STALE_OPTION, false ) && false !== get_option( self::OPTION, false ) ) {
            update_option( self::STALE_OPTION, time(), false );
        }
    }

    /**
     * @param int $post_id Post ID.
     */
    public static function maybe_mark_stale_for_post( $post_id ) {
        if ( in_array( get_post_type( $post_id ), array( 'product', 'product_variation', 'attachment' ), true ) ) {
            self::mark_stale();
        }
    }

    /**
     * @param int|array $meta_id  Meta ID(s).
     * @param int       $post_id  Post ID.
     * @param string    $meta_key Meta key.
     */
    public static function maybe_mark_stale_for_meta( $meta_id, $post_id, $meta_key ) {
        if ( in_array( $meta_key, self::WATCHED_META, true ) ) {
            self::mark_stale();
        }
    }

    /**
     * The SEO integration whose fields are checked, or '' when there is none to check.
     *
     * @return string yoast|rankmath|aioseo|seopress|''
     */
    public static function seo_target() {
        if ( ! class_exists( 'WACDMG_SEO' ) ) {
            return '';
        }
        $target = ( new WACDMG_SEO() )->wacdmg_get_seo_target();
        return in_array( $target, array( 'yoast', 'rankmath', 'aioseo', 'seopress' ), true ) ? $target : '';
    }

    /**
     * Characters below which a description counts as short (same rule as the product editor).
     *
     * @return int
     */
    public static function thin_chars() {
        /** This filter is documented in includes/class-wacdmg-admin-api.php */
        return max( 1, (int) apply_filters( 'wacdmg_thin_description_chars', 160 ) );
    }

    // ------------------------------------------------------------------ state

    /**
     * Stored state, or a "not scanned" state.
     *
     * @return array
     */
    public static function get_state() {
        $state = get_option( self::OPTION, false );
        if ( ! is_array( $state ) || empty( $state['status'] ) ) {
            return array( 'status' => 'none' );
        }
        return $state;
    }

    /**
     * State for the browser: counts, a few IDs for Bulk Fill and links. No content.
     *
     * @return array
     */
    public static function public_state() {
        if ( ! self::available() ) {
            return array( 'status' => 'unsupported' );
        }
        $state = self::get_state();
        $out   = array(
            'status'       => $state['status'],
            'seoTarget'    => self::seo_target(),
            'thinChars'    => self::thin_chars(),
            'batch'        => self::BATCH,
            'maxIds'       => self::MAX_IDS,
            'productsUrl'  => admin_url( 'edit.php?post_type=product' ),
            'mediaUrl'     => admin_url( 'upload.php?mode=list' ),
            'bulkFillUrl'  => admin_url( 'admin.php?page=wacdmg-bulk-products' ),
        );
        if ( 'none' === $state['status'] ) {
            return $out;
        }
        $out['total']        = (int) ( $state['total'] ?? 0 );
        $out['processed']    = (int) ( $state['processed'] ?? 0 );
        $out['startedAt']    = (int) ( $state['started_at'] ?? 0 );
        $out['calculatedAt'] = (int) ( $state['calculated_at'] ?? 0 );
        $out['stale']        = 'done' === $state['status'] && false !== get_option( self::STALE_OPTION, false );
        $out['scannedSeo']   = (string) ( $state['seo'] ?? '' );
        $out['counts']       = array_map( 'intval', (array) ( $state['counts'] ?? array() ) );
        $out['sample']       = array();
        foreach ( self::PRODUCT_METRICS as $metric ) {
            $out['sample'][ $metric ] = array_slice( array_map( 'intval', (array) ( $state['ids'][ $metric ] ?? array() ) ), 0, 20 );
        }
        if ( 'error' === $state['status'] ) {
            $out['error'] = (string) ( $state['error'] ?? '' );
        }
        return $out;
    }

    /**
     * Start a new scan (replaces any previous result).
     *
     * @return array Public state.
     */
    public static function start() {
        global $wpdb;
        $statuses = implode( ', ', array_fill( 0, count( self::STATUSES ), '%s' ) );
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare -- placeholder list only.
        $total = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM {$wpdb->posts} WHERE post_type = 'product' AND post_status IN ($statuses)", ...self::STATUSES ) );
        $state = array(
            'version'       => 1,
            'status'        => 'running',
            'started_at'    => time(),
            'calculated_at' => 0,
            'cursor'        => 0,
            'total'         => $total,
            'processed'     => 0,
            'seo'           => self::seo_target(),
            'counts'        => array_fill_keys( array_merge( array( 'products', 'images' ), self::PRODUCT_METRICS, self::IMAGE_METRICS ), 0 ),
            'ids'           => array_fill_keys( array_merge( self::PRODUCT_METRICS, self::IMAGE_METRICS ), array() ),
            'seen_images'   => array(),
        );
        update_option( self::OPTION, $state, false );
        delete_option( self::STALE_OPTION );
        delete_transient( self::LOCK );
        return self::step();
    }

    /**
     * Process the next batch.
     *
     * @return array Public state, with 'busy' => true when another request holds the batch lock.
     */
    public static function step() {
        $state = self::get_state();
        if ( 'running' !== $state['status'] ) {
            return self::public_state();
        }
        if ( get_transient( self::LOCK ) ) {
            return array_merge( self::public_state(), array( 'busy' => true ) );
        }
        set_transient( self::LOCK, 1, 60 );
        try {
            $state = self::process_batch( $state );
        } catch ( Exception $e ) {
            $state['status'] = 'error';
            $state['error']  = 'scan_failed';
        }
        update_option( self::OPTION, $state, false );
        delete_transient( self::LOCK );
        return self::public_state();
    }

    /**
     * Classify one batch of products.
     *
     * @param array $state Scan state.
     * @return array
     */
    private static function process_batch( $state ) {
        global $wpdb;
        $statuses = implode( ', ', array_fill( 0, count( self::STATUSES ), '%s' ) );
        // Only the first 3,000 characters of each description are read; longer ones are read in
        // full only when that start is not enough to decide.
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQLPlaceholders.ReplacementsWrongNumber -- placeholder list only, all values prepared.
        $rows = $wpdb->get_results( $wpdb->prepare( "SELECT ID, post_excerpt, CHAR_LENGTH(post_content) AS clen, LEFT(post_content, 3000) AS head FROM {$wpdb->posts} WHERE post_type = 'product' AND post_status IN ($statuses) AND ID > %d ORDER BY ID ASC LIMIT %d", array_merge( self::STATUSES, array( (int) $state['cursor'], self::BATCH ) ) ) );

        if ( ! $rows ) {
            $state['status']        = 'done';
            $state['calculated_at'] = time();
            unset( $state['seen_images'] );
            return $state;
        }

        $thin = self::thin_chars();
        $ids  = array();
        foreach ( $rows as $row ) {
            $id    = (int) $row->ID;
            $ids[] = $id;
            $text  = self::plain( $row->head );
            if ( (int) $row->clen > 3000 && self::length( $text ) < $thin ) {
                $text = self::plain( (string) get_post_field( 'post_content', $id, 'raw' ) );
            }
            if ( '' === $text ) {
                self::add( $state, 'missing_description', $id );
            } elseif ( self::length( $text ) < $thin ) {
                self::add( $state, 'short_description', $id );
            }
            if ( '' === self::plain( $row->post_excerpt ) ) {
                self::add( $state, 'missing_short', $id );
            }
        }
        $state['counts']['products'] += count( $ids );

        if ( '' !== $state['seo'] ) {
            $with_seo = self::ids_with_seo( $ids, $state['seo'] );
            foreach ( array_diff( $ids, $with_seo ) as $id ) {
                self::add( $state, 'missing_seo', $id );
            }
        }

        // Images: featured, gallery and variation images, each counted once.
        $images = self::product_images( $ids );
        $seen   = isset( $state['seen_images'] ) && is_array( $state['seen_images'] ) ? $state['seen_images'] : array();
        $new    = array_values( array_diff( $images, array_keys( $seen ) ) );
        if ( $new ) {
            $id_list = implode( ',', array_map( 'intval', $new ) );
            // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- integer list.
            $real = array_map( 'intval', $wpdb->get_col( "SELECT ID FROM {$wpdb->posts} WHERE ID IN ($id_list) AND post_type = 'attachment' AND post_mime_type LIKE 'image/%'" ) );
            if ( $real ) {
                $real_list = implode( ',', $real );
                // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- integer list.
                $with_alt = array_map( 'intval', $wpdb->get_col( "SELECT DISTINCT post_id FROM {$wpdb->postmeta} WHERE meta_key = '_wp_attachment_image_alt' AND meta_value <> '' AND post_id IN ($real_list)" ) );
                $state['counts']['images'] += count( $real );
                foreach ( array_diff( $real, $with_alt ) as $attachment_id ) {
                    self::add( $state, 'missing_alt', $attachment_id );
                }
            }
            foreach ( $new as $attachment_id ) {
                $seen[ $attachment_id ] = 1;
            }
        }
        $state['seen_images'] = $seen;
        $state['cursor']      = max( $ids );
        $state['processed']  += count( $ids );
        if ( count( $rows ) < self::BATCH ) {
            $state['status']        = 'done';
            $state['calculated_at'] = time();
            unset( $state['seen_images'] );
        }
        return $state;
    }

    /**
     * Count a gap and keep the ID (up to MAX_IDS) for the list filter.
     */
    private static function add( &$state, $metric, $id ) {
        $state['counts'][ $metric ]++;
        if ( count( $state['ids'][ $metric ] ) < self::MAX_IDS ) {
            $state['ids'][ $metric ][] = (int) $id;
        }
    }

    /**
     * Products in the list that have a custom SEO title or meta description.
     *
     * @param int[]  $ids    Product IDs.
     * @param string $target SEO integration.
     * @return int[]
     */
    private static function ids_with_seo( $ids, $target ) {
        global $wpdb;
        $list = implode( ',', array_map( 'intval', $ids ) );
        if ( 'aioseo' === $target ) {
            $table = $wpdb->prefix . 'aioseo_posts';
            // phpcs:ignore WordPress.DB.DirectDatabaseQuery
            if ( $table === $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $table ) ) ) ) {
                $placeholders = implode( ', ', array_fill( 0, count( $ids ), '%d' ) );
                // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare, PluginCheck.Security.DirectDB.UnescapedDBParameter -- fixed prefixed table, placeholder list only.
                return array_map( 'intval', $wpdb->get_col( $wpdb->prepare( "SELECT post_id FROM {$table} WHERE post_id IN ($placeholders) AND ( ( title IS NOT NULL AND title <> '' ) OR ( description IS NOT NULL AND description <> '' ) )", array_map( 'intval', $ids ) ) ) );
            }
        }
        $keys = array(
            'yoast'    => array( '_yoast_wpseo_title', '_yoast_wpseo_metadesc' ),
            'rankmath' => array( 'rank_math_title', 'rank_math_description' ),
            'seopress' => array( '_seopress_titles_title', '_seopress_titles_desc' ),
            'aioseo'   => array( '_aioseo_title', '_aioseo_description' ),
        );
        $pair = $keys[ $target ];
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- integer list, prepared keys.
        return array_map( 'intval', $wpdb->get_col( $wpdb->prepare( "SELECT DISTINCT post_id FROM {$wpdb->postmeta} WHERE meta_key IN (%s, %s) AND meta_value <> '' AND post_id IN ($list)", $pair[0], $pair[1] ) ) );
    }

    /**
     * Attachment IDs used by the products: featured, gallery and variation images.
     *
     * @param int[] $ids Product IDs.
     * @return int[]
     */
    private static function product_images( $ids ) {
        global $wpdb;
        $list = implode( ',', array_map( 'intval', $ids ) );
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- integer list.
        $rows = $wpdb->get_col( "SELECT meta_value FROM {$wpdb->postmeta} WHERE meta_key IN ('_thumbnail_id', '_product_image_gallery') AND post_id IN ($list)" );
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- integer list.
        $variation = $wpdb->get_col( "SELECT pm.meta_value FROM {$wpdb->postmeta} pm INNER JOIN {$wpdb->posts} p ON p.ID = pm.post_id WHERE p.post_type = 'product_variation' AND p.post_parent IN ($list) AND pm.meta_key = '_thumbnail_id'" );
        $out = array();
        foreach ( array_merge( $rows, $variation ) as $value ) {
            foreach ( explode( ',', (string) $value ) as $part ) {
                $id = (int) $part;
                if ( $id > 0 ) {
                    $out[ $id ] = $id;
                }
            }
        }
        return array_values( $out );
    }

    /**
     * Text of HTML, as the product editor measures it.
     *
     * @param string $html HTML.
     * @return string
     */
    private static function plain( $html ) {
        // Entities decoded, so "&amp;" counts as one character, as in the editor.
        return trim( html_entity_decode( wp_strip_all_tags( (string) $html ), ENT_QUOTES, 'UTF-8' ) );
    }

    /**
     * @param string $text Text.
     * @return int
     */
    private static function length( $text ) {
        // The same count as the product editor's "N of 160 characters".
        return WACDMG_Product_Context::display_length( $text );
    }

    // ------------------------------------------------------------------ list filters

    /**
     * Requested metric for the current list screen, or ''.
     *
     * @return string
     */
    private static function requested_metric() {
        // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only list filter.
        $metric = isset( $_GET['wacdmg_insight'] ) ? sanitize_key( wp_unslash( $_GET['wacdmg_insight'] ) ) : '';
        return in_array( $metric, array_merge( self::PRODUCT_METRICS, self::IMAGE_METRICS ), true ) ? $metric : '';
    }

    /**
     * Limit the product list or the Media Library list to the items behind a count.
     *
     * @param WP_Query $query Query.
     */
    public static function filter_list( $query ) {
        if ( ! $query->is_main_query() || ! self::available() ) {
            return;
        }
        $metric = self::requested_metric();
        if ( '' === $metric || ! self::user_can() ) {
            return;
        }
        global $pagenow;
        $is_products = 'edit.php' === $pagenow && 'product' === $query->get( 'post_type' ) && in_array( $metric, self::PRODUCT_METRICS, true );
        $is_media    = 'upload.php' === $pagenow && in_array( $metric, self::IMAGE_METRICS, true );
        if ( ! $is_products && ! $is_media ) {
            return;
        }
        $state = self::get_state();
        $ids   = array_map( 'intval', (array) ( $state['ids'][ $metric ] ?? array() ) );
        $query->set( 'post__in', $ids ? $ids : array( 0 ) );
    }

    /**
     * Explain the filtered list and offer the way back.
     */
    public static function list_notice() {
        $metric = self::requested_metric();
        if ( '' === $metric || ! self::user_can() || ! function_exists( 'get_current_screen' ) ) {
            return;
        }
        $screen = get_current_screen();
        if ( ! $screen || ! in_array( $screen->id, array( 'edit-product', 'upload' ), true ) ) {
            return;
        }
        $state  = self::get_state();
        $count  = (int) ( $state['counts'][ $metric ] ?? 0 );
        $labels = array(
            /* translators: %s: number of products. */
            'missing_description' => _n( '%s product without a description', '%s products without a description', $count, 'wacdmg-ai-content-assistant' ),
            /* translators: %s: number of products. */
            'short_description'   => _n( '%s product with a very short description', '%s products with a very short description', $count, 'wacdmg-ai-content-assistant' ),
            /* translators: %s: number of products. */
            'missing_short'       => _n( '%s product without a short description', '%s products without a short description', $count, 'wacdmg-ai-content-assistant' ),
            /* translators: %s: number of products. */
            'missing_seo'         => _n( '%s product without an SEO title or meta description', '%s products without an SEO title or meta description', $count, 'wacdmg-ai-content-assistant' ),
            /* translators: %s: number of images. */
            'missing_alt'         => _n( '%s product image without alt text', '%s product images without alt text', $count, 'wacdmg-ai-content-assistant' ),
        );
        $back = 'upload' === $screen->id ? admin_url( 'upload.php?mode=list' ) : admin_url( 'edit.php?post_type=product' );
        echo '<div class="notice notice-info wacdmg-insight-notice"><p>';
        echo esc_html( sprintf( $labels[ $metric ], number_format_i18n( $count ) ) );
        if ( ! empty( $state['calculated_at'] ) ) {
            echo ' &middot; ' . esc_html(
                sprintf(
                    /* translators: %s: date and time. */
                    __( 'Content Overview, calculated %s', 'wacdmg-ai-content-assistant' ),
                    wp_date( get_option( 'date_format' ) . ' ' . get_option( 'time_format' ), (int) $state['calculated_at'] )
                )
            );
        }
        if ( $count > self::MAX_IDS ) {
            echo ' &middot; ' . esc_html(
                sprintf(
                    /* translators: %s: maximum number of items listed. */
                    __( 'Showing the first %s.', 'wacdmg-ai-content-assistant' ),
                    number_format_i18n( self::MAX_IDS )
                )
            );
        }
        if ( false !== get_option( self::STALE_OPTION, false ) ) {
            echo ' &middot; ' . esc_html__( 'Some items have changed since; refresh the overview for current numbers.', 'wacdmg-ai-content-assistant' );
        }
        echo ' <a href="' . esc_url( $back ) . '">' . esc_html__( 'Show all', 'wacdmg-ai-content-assistant' ) . '</a>';
        echo ' &middot; <a href="' . esc_url( admin_url( 'admin.php?page=wacdmg-overview' ) ) . '">' . esc_html__( 'Back to Overview', 'wacdmg-ai-content-assistant' ) . '</a>';
        echo '</p></div>';
    }
}
