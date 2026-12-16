<?php
/**
 * Normalized facts about the item being written for (product, variation or post).
 *
 * The prompt builder picks the parts each task needs from this array. Only public, descriptive
 * store data is read. Never included: prices, stock, SKU, purchase notes, private or arbitrary
 * meta, customer or order data, internal URLs, images. Developers can add approved data through
 * the "wacdmg_product_context" filter.
 *
 * @package WACDMG
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class WACDMG_Product_Context {

    /** Most attributes / values / terms sent, so one product never produces an unbounded prompt. */
    const MAX_ATTRIBUTES = 15;
    const MAX_VALUES     = 12;
    const MAX_TERMS      = 10;
    const MAX_DESCRIPTION_CHARS = 4000;

    /** Brand taxonomies, in order of preference (WooCommerce core first). */
    const BRAND_TAXONOMIES = array( 'product_brand', 'pwb-brand', 'yith_product_brand' );

    /**
     * Build the context for a post, product or variation.
     *
     * @param int   $post_id Post, product or variation ID (0 for a new item with only draft values).
     * @param array $args    {
     *     @type array  $draft     Unsaved editor values: title, content (HTML), excerpt, variation_attributes.
     *     @type string $post_type Post type of a new, unsaved item.
     *     @type string $task      Task the context is for (passed to the filter).
     *     @type string $language  Output language; resolved from the content or site when empty.
     * }
     * @return array
     */
    public static function build( $post_id, $args = array() ) {
        $post_id = (int) $post_id;
        $draft   = isset( $args['draft'] ) && is_array( $args['draft'] ) ? self::clean_draft( $args['draft'] ) : array();
        $post    = $post_id ? get_post( $post_id ) : null;

        $ctx = array(
            'kind'              => 'post',
            'id'                => $post ? (int) $post->ID : 0,
            'post_type'         => $post ? $post->post_type : sanitize_key( (string) ( $args['post_type'] ?? 'post' ) ),
            'title'             => $post ? (string) $post->post_title : '',
            'product_type'      => '',
            // Stored content is filtered like a draft (wp_kses_post): no scripts or unsafe markup in prompts.
            'description_html'  => $post ? wp_kses_post( (string) $post->post_content ) : '',
            'short_description' => $post ? self::to_text( $post->post_excerpt ) : '',
            'categories'        => array(),
            'tags'              => array(),
            'brands'            => array(),
            'attributes'        => array(),
            'variations'        => array(),
            'variation'         => array(),
            'specs'             => array(),
            'language'          => '',
            'draft_fields'      => array(),
        );

        if ( $post && 'product_variation' === $post->post_type ) {
            $ctx = self::add_variation( $ctx, $post, $draft );
        } elseif ( $post && 'product' === $post->post_type ) {
            $ctx = self::add_product( $ctx, $post_id );
        } elseif ( $post ) {
            $ctx['categories'] = self::term_names( $post_id, 'category' );
            $ctx['tags']       = self::term_names( $post_id, 'post_tag' );
        } elseif ( 'product' === $ctx['post_type'] ) {
            $ctx['kind'] = 'product';
        }

        // Unsaved editor values win over stored ones, for this request only. Nothing is saved here.
        foreach ( array( 'title' => 'title', 'content' => 'description_html', 'excerpt' => 'short_description' ) as $from => $to ) {
            if ( isset( $draft[ $from ] ) ) {
                $ctx[ $to ]             = 'excerpt' === $from ? self::to_text( $draft[ $from ] ) : $draft[ $from ];
                $ctx['draft_fields'][] = $from;
            }
        }

        $ctx['description'] = self::bound_text( self::to_text( $ctx['description_html'] ), self::MAX_DESCRIPTION_CHARS );
        $ctx['language']    = ! empty( $args['language'] ) ? self::clean_line( $args['language'], 60 ) : self::default_language( $ctx );

        /**
         * Filter the facts sent to the AI provider for one generation.
         *
         * Add only data that is safe to send to a third-party AI provider and useful for the task.
         * Keys the prompt builder knows: title, product_type, description, short_description,
         * categories, tags, brands, attributes (list of name + values), variations, variation,
         * specs (label => value). Extra plain-text facts can be added under 'extra' as label => value;
         * they are listed with the product facts.
         *
         * @param array  $ctx     Context.
         * @param int    $post_id Post, product or variation ID.
         * @param string $task    Task, e.g. 'description', 'seo', 'tags'.
         */
        $filtered = apply_filters( 'wacdmg_product_context', $ctx, $post_id, (string) ( $args['task'] ?? '' ) );
        return is_array( $filtered ) ? self::normalize( $filtered ) : $ctx;
    }

    /**
     * Product facts: type, terms, visible attributes, variation summary, weight and dimensions.
     *
     * @param array $ctx     Context so far.
     * @param int   $post_id Product ID.
     * @return array
     */
    private static function add_product( $ctx, $post_id ) {
        $ctx['kind']       = 'product';
        $ctx['categories'] = self::term_names( $post_id, 'product_cat', array( 'uncategorized' ) );
        $ctx['tags']       = self::term_names( $post_id, 'product_tag' );
        $ctx['brands']     = self::brand_names( $post_id );

        if ( ! function_exists( 'wc_get_product' ) ) {
            return $ctx;
        }
        $product = wc_get_product( $post_id );
        if ( ! $product ) {
            return $ctx;
        }
        $ctx['product_type'] = (string) $product->get_type();
        $ctx['attributes']   = self::product_attributes( $product );
        $ctx['specs']        = self::specs( $product );

        if ( $product->is_type( 'variable' ) ) {
            $options = array();
            foreach ( $ctx['attributes'] as $attribute ) {
                if ( ! empty( $attribute['variation'] ) ) {
                    $options[ $attribute['name'] ] = $attribute['values'];
                }
            }
            // The count comes from the child ID list (one cached query); variations are not loaded.
            $ctx['variations'] = array(
                'count'   => count( $product->get_children() ),
                'options' => $options,
            );
        }
        return $ctx;
    }

    /**
     * Variation facts: the parent's shared facts plus only this variation's own attribute values.
     *
     * Values of other variations are never included, so a "Red" variation is not described with
     * the parent's full colour list.
     *
     * @param array   $ctx   Context so far.
     * @param WP_Post $post  Variation post.
     * @param array   $draft Draft values (variation_attributes may hold unsaved selections).
     * @return array
     */
    private static function add_variation( $ctx, $post, $draft ) {
        $parent_id = (int) $post->post_parent;
        $ctx       = self::add_product( $ctx, $parent_id );
        $parent    = get_post( $parent_id );

        $ctx['kind']              = 'variation';
        $ctx['parent_id']         = $parent_id;
        $ctx['title']             = $parent ? (string) $parent->post_title : $ctx['title'];
        $ctx['description_html']  = $parent ? wp_kses_post( (string) $parent->post_content ) : '';
        $ctx['short_description'] = $parent ? self::to_text( $parent->post_excerpt ) : '';
        $ctx['variations']        = array();

        $own   = array();
        $label = array();
        if ( function_exists( 'wc_get_product' ) ) {
            $variation = wc_get_product( $post->ID );
            if ( $variation && method_exists( $variation, 'get_variation_attributes' ) ) {
                foreach ( $variation->get_attributes() as $taxonomy => $slug ) {
                    $label[ $taxonomy ] = wc_attribute_label( $taxonomy );
                    $own[ $taxonomy ]   = self::variation_value( $taxonomy, (string) $slug );
                }
                $ctx['variation']['description'] = self::to_text( $variation->get_description() );
                $specs                           = self::specs( $variation );
                if ( $specs ) {
                    $ctx['specs'] = $specs;
                }
            }
        }
        // Unsaved selections from the variation form, accepted only for attributes the variation has.
        if ( ! empty( $draft['variation_attributes'] ) ) {
            foreach ( $draft['variation_attributes'] as $taxonomy => $value ) {
                if ( isset( $own[ $taxonomy ] ) ) {
                    $own[ $taxonomy ] = self::variation_value( $taxonomy, $value );
                }
            }
        }
        $chosen = array();
        foreach ( $own as $taxonomy => $value ) {
            $chosen[ $label[ $taxonomy ] ] = '' === $value ? 'any' : $value;
        }
        $ctx['variation']['attributes'] = $chosen;

        // Keep shared (non-variation) attributes; variation attributes are replaced by this variation's values.
        $ctx['attributes'] = array_values( array_filter( $ctx['attributes'], function ( $attribute ) {
            return empty( $attribute['variation'] );
        } ) );
        return $ctx;
    }

    /**
     * Display name of a variation's attribute value (term name for global attributes).
     *
     * @param string $taxonomy Attribute key, e.g. pa_size or a custom attribute slug.
     * @param string $slug     Stored value.
     * @return string
     */
    private static function variation_value( $taxonomy, $slug ) {
        $slug = self::clean_line( $slug, 100 );
        if ( '' === $slug ) {
            return '';
        }
        if ( taxonomy_exists( $taxonomy ) ) {
            $term = get_term_by( 'slug', $slug, $taxonomy );
            if ( $term && ! is_wp_error( $term ) ) {
                return (string) $term->name;
            }
        }
        return $slug;
    }

    /**
     * Visible attributes and every variation attribute, with display names and values.
     *
     * Hidden, non-variation attributes are left out: the store chose not to show them to shoppers.
     *
     * @param WC_Product $product Product.
     * @return array<int, array{name:string, values:string[], variation:bool}>
     */
    private static function product_attributes( $product ) {
        $out = array();
        foreach ( $product->get_attributes() as $attribute ) {
            if ( ! is_object( $attribute ) || ! method_exists( $attribute, 'get_name' ) ) {
                continue;
            }
            $is_variation = (bool) $attribute->get_variation();
            if ( ! $attribute->get_visible() && ! $is_variation ) {
                continue;
            }
            $name = $attribute->get_name();
            if ( $attribute->is_taxonomy() ) {
                $values = wc_get_product_terms( $product->get_id(), $name, array( 'fields' => 'names' ) );
            } else {
                $values = $attribute->get_options();
            }
            $values = array_slice( array_values( array_filter( array_map( function ( $v ) {
                return self::clean_line( $v, 100 );
            }, is_array( $values ) ? $values : array() ) ) ), 0, self::MAX_VALUES );
            if ( ! $values ) {
                continue;
            }
            $out[] = array(
                'name'      => self::clean_line( wc_attribute_label( $name, $product ), 80 ),
                'values'    => $values,
                'variation' => $is_variation,
            );
            if ( count( $out ) >= self::MAX_ATTRIBUTES ) {
                break;
            }
        }
        return $out;
    }

    /**
     * Weight and dimensions with units, when set. Shipping-only data such as classes is not sent.
     *
     * @param WC_Product $product Product or variation.
     * @return array<string,string> Label => value.
     */
    private static function specs( $product ) {
        $specs = array();
        if ( ! method_exists( $product, 'has_weight' ) || ( method_exists( $product, 'is_virtual' ) && $product->is_virtual() ) ) {
            return $specs;
        }
        if ( $product->has_weight() ) {
            $specs[ 'Weight' ] = $product->get_weight() . ' ' . get_option( 'woocommerce_weight_unit', 'kg' );
        }
        if ( $product->has_dimensions() ) {
            $dims = array_filter( array( $product->get_length(), $product->get_width(), $product->get_height() ), 'strlen' );
            $specs[ 'Dimensions' ] = implode( ' × ', $dims ) . ' ' . get_option( 'woocommerce_dimension_unit', 'cm' );
        }
        return $specs;
    }

    /**
     * Term names of a post in a taxonomy, bounded.
     *
     * @param int      $post_id  Post ID.
     * @param string   $taxonomy Taxonomy.
     * @param string[] $skip     Slugs to leave out (e.g. "uncategorized").
     * @return string[]
     */
    private static function term_names( $post_id, $taxonomy, $skip = array() ) {
        if ( ! taxonomy_exists( $taxonomy ) ) {
            return array();
        }
        $terms = get_the_terms( $post_id, $taxonomy );
        if ( ! is_array( $terms ) ) {
            return array();
        }
        $names = array();
        foreach ( $terms as $term ) {
            if ( in_array( $term->slug, $skip, true ) ) {
                continue;
            }
            $names[] = self::clean_line( $term->name, 80 );
        }
        return array_slice( array_values( array_unique( array_filter( $names ) ) ), 0, self::MAX_TERMS );
    }

    /**
     * Brand names from the first brand taxonomy that exists.
     *
     * @param int $post_id Product ID.
     * @return string[]
     */
    private static function brand_names( $post_id ) {
        foreach ( self::BRAND_TAXONOMIES as $taxonomy ) {
            if ( taxonomy_exists( $taxonomy ) ) {
                return array_slice( self::term_names( $post_id, $taxonomy ), 0, 3 );
            }
        }
        return array();
    }

    /**
     * Existing terms worth offering for reuse (most used first), never the whole taxonomy.
     *
     * @param string $taxonomy Taxonomy.
     * @param int    $limit    Most names returned.
     * @return string[] Names; child categories as "Parent > Child".
     */
    public static function existing_terms( $taxonomy, $limit = 40 ) {
        if ( ! taxonomy_exists( $taxonomy ) ) {
            return array();
        }
        // The default product category is skipped here rather than with 'exclude', so one extra term is fetched.
        $default = 'product_cat' === $taxonomy ? (int) get_option( 'default_product_cat', 0 ) : 0;
        $terms   = get_terms( array(
            'taxonomy'   => $taxonomy,
            'hide_empty' => false,
            'orderby'    => 'count',
            'order'      => 'DESC',
            'number'     => (int) $limit + ( $default ? 1 : 0 ),
        ) );
        if ( ! is_array( $terms ) ) {
            return array();
        }
        $kept = array();
        foreach ( $terms as $term ) {
            if ( (int) $term->term_id !== $default ) {
                $kept[] = $term;
            }
        }
        $terms = array_slice( $kept, 0, (int) $limit );
        $by_id = array();
        foreach ( $terms as $term ) {
            $by_id[ $term->term_id ] = $term;
        }
        $names = array();
        foreach ( $terms as $term ) {
            if ( 'uncategorized' === $term->slug ) {
                continue;
            }
            $name = $term->name;
            if ( $term->parent && isset( $by_id[ $term->parent ] ) ) {
                $name = $by_id[ $term->parent ]->name . ' > ' . $name;
            }
            $names[] = self::clean_line( $name, 120 );
        }
        return $names;
    }

    /**
     * Output language for the item: its Polylang/WPML language, else the site language.
     * (The Settings choice and per-generation overrides are passed in by the caller.)
     *
     * @param array $ctx Context.
     * @return string English language name.
     */
    private static function default_language( $ctx ) {
        if ( class_exists( 'WACDMG_Admin' ) && method_exists( 'WACDMG_Admin', 'wacdmg_resolve_output_language' ) ) {
            return WACDMG_Admin::wacdmg_resolve_output_language( (int) ( $ctx['parent_id'] ?? $ctx['id'] ) );
        }
        return 'English';
    }

    /**
     * Validate unsaved editor values sent by the browser.
     *
     * @param array $draft Raw values.
     * @return array
     */
    public static function clean_draft( $draft ) {
        $out = array();
        if ( isset( $draft['title'] ) && is_scalar( $draft['title'] ) ) {
            $out['title'] = self::clean_line( $draft['title'], 300 );
        }
        if ( isset( $draft['content'] ) && is_scalar( $draft['content'] ) ) {
            $out['content'] = wp_kses_post( self::limit( (string) $draft['content'], 60000 ) );
        }
        if ( isset( $draft['excerpt'] ) && is_scalar( $draft['excerpt'] ) ) {
            $out['excerpt'] = wp_kses_post( self::limit( (string) $draft['excerpt'], 5000 ) );
        }
        if ( isset( $draft['variation_attributes'] ) && is_array( $draft['variation_attributes'] ) ) {
            $attrs = array();
            foreach ( array_slice( $draft['variation_attributes'], 0, self::MAX_ATTRIBUTES, true ) as $key => $value ) {
                if ( is_scalar( $value ) ) {
                    $attrs[ sanitize_title( (string) $key ) ] = self::clean_line( $value, 100 );
                }
            }
            $out['variation_attributes'] = $attrs;
        }
        return $out;
    }

    /**
     * Keep the known keys in a safe shape after the filter ran.
     *
     * @param array $ctx Filtered context.
     * @return array
     */
    private static function normalize( $ctx ) {
        foreach ( array( 'title', 'product_type', 'description', 'short_description', 'language' ) as $key ) {
            $ctx[ $key ] = isset( $ctx[ $key ] ) && is_scalar( $ctx[ $key ] ) ? (string) $ctx[ $key ] : '';
        }
        foreach ( array( 'categories', 'tags', 'brands' ) as $key ) {
            $ctx[ $key ] = isset( $ctx[ $key ] ) && is_array( $ctx[ $key ] ) ? array_values( array_filter( array_map( function ( $v ) {
                return is_scalar( $v ) ? self::clean_line( $v, 120 ) : '';
            }, $ctx[ $key ] ) ) ) : array();
        }
        foreach ( array( 'attributes', 'variations', 'variation', 'specs', 'extra' ) as $key ) {
            $ctx[ $key ] = isset( $ctx[ $key ] ) && is_array( $ctx[ $key ] ) ? $ctx[ $key ] : array();
        }
        return $ctx;
    }

    // ----------------------------------------------------------------- text helpers

    /**
     * Plain text from HTML: block elements and list items become lines, shortcodes are kept
     * as written (they are part of the source and are not run).
     *
     * @param string $html HTML.
     * @return string
     */
    public static function to_text( $html ) {
        $html = (string) $html;
        if ( '' === $html ) {
            return '';
        }
        $html = preg_replace( '/<li[^>]*>/i', "\n- ", $html );
        // A list item already starts on a new line, so </li> adds nothing (no blank line between items).
        $html = preg_replace( '/<\/li>/i', '', $html );
        $html = preg_replace( '/<\/(p|div|h[1-6]|ul|ol|tr|table|blockquote)>|<br\s*\/?>/i', "\n", $html );
        $text = wp_strip_all_tags( $html );
        $text = html_entity_decode( $text, ENT_QUOTES, get_bloginfo( 'charset' ) ? get_bloginfo( 'charset' ) : 'UTF-8' );
        $text = preg_replace( "/[ \t\x{00A0}]+/u", ' ', (string) $text );
        $text = preg_replace( "/ *\n */", "\n", $text );
        $text = preg_replace( "/\n{3,}/", "\n\n", $text );
        return trim( (string) $text );
    }

    /**
     * Shorten text to a character budget, keeping specification-like lines first
     * ("Material: …", list items, lines with numbers), then the rest in order.
     *
     * @param string $text  Plain text.
     * @param int    $limit Character budget.
     * @return string
     */
    public static function bound_text( $text, $limit ) {
        $text = (string) $text;
        if ( self::length( $text ) <= $limit ) {
            return $text;
        }
        $lines    = preg_split( "/\n+/", $text );
        $priority = array();
        $rest     = array();
        foreach ( $lines as $i => $line ) {
            $line = trim( $line );
            if ( '' === $line ) {
                continue;
            }
            if ( preg_match( '/^(-|\d+[.)])\s|^[^.:]{1,40}:\s|\d/u', $line ) && self::length( $line ) < 200 ) {
                $priority[ $i ] = $line;
            } else {
                $rest[ $i ] = $line;
            }
        }
        $keep  = array();
        $used  = 0;
        $limit = max( 1, (int) $limit - 2 ); // Room for the trailing "\n…" marker.
        foreach ( array( $priority, $rest ) as $group ) {
            foreach ( $group as $i => $line ) {
                $len = self::length( $line ) + 1;
                if ( $used + $len > $limit ) {
                    if ( ! $keep && $group === $rest ) {
                        $keep[ $i ] = self::limit( $line, $limit - 1 ) . '…';
                    }
                    continue;
                }
                $keep[ $i ] = $line;
                $used      += $len;
            }
        }
        ksort( $keep );
        return implode( "\n", $keep ) . "\n…";
    }

    /**
     * One-line, tag-free value of at most $max characters.
     *
     * @param mixed $value Value.
     * @param int   $max   Max characters.
     * @return string
     */
    public static function clean_line( $value, $max = 200 ) {
        $value = trim( preg_replace( '/\s+/u', ' ', wp_strip_all_tags( (string) $value ) ) );
        return self::limit( $value, $max );
    }

    /**
     * Unicode-aware character count.
     *
     * @param string $text Text.
     * @return int
     */
    public static function length( $text ) {
        return function_exists( 'mb_strlen' ) ? mb_strlen( (string) $text, 'UTF-8' ) : strlen( (string) $text );
    }

    /**
     * Length as a reader counts it (grapheme clusters, as the editor's character counts do), so
     * emoji, combining marks and Indic scripts are not over-counted. Falls back to code points
     * when the intl extension is missing.
     *
     * @param string $text Text.
     * @return int
     */
    public static function display_length( $text ) {
        $text = (string) $text;
        if ( function_exists( 'grapheme_strlen' ) ) {
            $n = grapheme_strlen( $text );
            if ( is_int( $n ) ) {
                return $n;
            }
        }
        return self::length( $text );
    }

    /**
     * Unicode-aware truncation.
     *
     * @param string $text Text.
     * @param int    $max  Max characters.
     * @return string
     */
    public static function limit( $text, $max ) {
        $text = (string) $text;
        return function_exists( 'mb_substr' ) ? mb_substr( $text, 0, max( 0, (int) $max ), 'UTF-8' ) : substr( $text, 0, max( 0, (int) $max ) );
    }

    /**
     * Synthetic sample product, for template previews without a real product.
     *
     * @return array
     */
    public static function sample() {
        return self::normalize( array(
            'kind'              => 'product',
            'id'                => 0,
            'post_type'         => 'product',
            'title'             => __( 'Organic Cotton Crew Tee', 'wacdmg-ai-content-assistant' ),
            'product_type'      => 'variable',
            'description_html'  => '',
            'description'       => __( 'A crew-neck T-shirt made from 100% organic cotton.', 'wacdmg-ai-content-assistant' ),
            'short_description' => '',
            'categories'        => array( __( 'T-shirts', 'wacdmg-ai-content-assistant' ) ),
            'tags'              => array( __( 'cotton', 'wacdmg-ai-content-assistant' ) ),
            'brands'            => array( 'Northfield' ),
            'attributes'        => array(
                array( 'name' => __( 'Material', 'wacdmg-ai-content-assistant' ), 'values' => array( __( '100% organic cotton', 'wacdmg-ai-content-assistant' ) ), 'variation' => false ),
                array( 'name' => __( 'Size', 'wacdmg-ai-content-assistant' ), 'values' => array( 'S', 'M', 'L' ), 'variation' => true ),
            ),
            'variations'        => array( 'count' => 3, 'options' => array( __( 'Size', 'wacdmg-ai-content-assistant' ) => array( 'S', 'M', 'L' ) ) ),
            'variation'         => array(),
            'specs'             => array(),
            'language'          => 'English',
            'draft_fields'      => array(),
            'sample'            => true,
        ) );
    }
}
