<?php
/**
 * Template variables: {{product_name}}, {{categories}}, …
 *
 * Syntax: {{name}} (lower case, letters, digits and underscores). The 2.1 bracket names keep
 * working: [PRODUCT_NAME], [TITLE], [CONTENT] and [KEYWORDS]. Rendering is plain string
 * replacement: nothing is executed (no PHP, JavaScript or shortcodes) and only the context
 * built by WACDMG_Product_Context is read, never arbitrary meta.
 *
 * Short values are written into the instructions. Long values ({{description}},
 * {{short_description}}) are attached as separate data blocks, so product text can never be
 * read as part of the template's instructions.
 *
 * @package WACDMG
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class WACDMG_Template_Variables {

    /** Inline values longer than this are shortened. */
    const INLINE_MAX = 300;

    /** Placeholder used for a known variable with no value. The prompt tells the model to leave it out. */
    const UNKNOWN = '(unknown)';

    /**
     * Variables: name => [ label, description, scope (product|any), block (bool) ].
     *
     * @return array
     */
    public static function definitions() {
        return array(
            'product_name'         => array( __( 'Product name', 'wacdmg-ai-content-assistant' ), __( 'The product title, including unsaved changes.', 'wacdmg-ai-content-assistant' ), 'product', false ),
            'product_type'         => array( __( 'Product type', 'wacdmg-ai-content-assistant' ), __( 'Simple, variable, grouped or external.', 'wacdmg-ai-content-assistant' ), 'product', false ),
            'brand'                => array( __( 'Brand', 'wacdmg-ai-content-assistant' ), __( 'The product’s brand, if one is assigned.', 'wacdmg-ai-content-assistant' ), 'product', false ),
            'categories'           => array( __( 'Categories', 'wacdmg-ai-content-assistant' ), __( 'Assigned categories, comma separated.', 'wacdmg-ai-content-assistant' ), 'any', false ),
            'tags'                 => array( __( 'Tags', 'wacdmg-ai-content-assistant' ), __( 'Assigned tags, comma separated.', 'wacdmg-ai-content-assistant' ), 'any', false ),
            'attributes'           => array( __( 'Attributes', 'wacdmg-ai-content-assistant' ), __( 'Visible attributes, such as Material: Cotton.', 'wacdmg-ai-content-assistant' ), 'product', false ),
            'variation_attributes' => array( __( 'Variation options', 'wacdmg-ai-content-assistant' ), __( 'Options shoppers choose from, such as Size: S, M, L.', 'wacdmg-ai-content-assistant' ), 'product', false ),
            'description'          => array( __( 'Description', 'wacdmg-ai-content-assistant' ), __( 'The current description, attached as source text.', 'wacdmg-ai-content-assistant' ), 'any', true ),
            'short_description'    => array( __( 'Short description', 'wacdmg-ai-content-assistant' ), __( 'The current short description or excerpt, attached as source text.', 'wacdmg-ai-content-assistant' ), 'any', true ),
            'title'                => array( __( 'Title', 'wacdmg-ai-content-assistant' ), __( 'The post or product title.', 'wacdmg-ai-content-assistant' ), 'any', false ),
            'focus_keyword'        => array( __( 'Focus keyword', 'wacdmg-ai-content-assistant' ), __( 'The focus keyword set in your SEO plugin, if any.', 'wacdmg-ai-content-assistant' ), 'any', false ),
            'target_audience'      => array( __( 'Target audience', 'wacdmg-ai-content-assistant' ), __( 'From Writing Preferences.', 'wacdmg-ai-content-assistant' ), 'any', false ),
            'tone'                 => array( __( 'Tone', 'wacdmg-ai-content-assistant' ), __( 'The tone chosen for this generation.', 'wacdmg-ai-content-assistant' ), 'any', false ),
            'language'             => array( __( 'Language', 'wacdmg-ai-content-assistant' ), __( 'The output language for this generation.', 'wacdmg-ai-content-assistant' ), 'any', false ),
            'brand_voice'          => array( __( 'Brand voice', 'wacdmg-ai-content-assistant' ), __( 'From Writing Preferences.', 'wacdmg-ai-content-assistant' ), 'any', false ),
        );
    }

    /**
     * 2.1 bracket names and the variables they map to.
     *
     * @return array
     */
    public static function legacy_aliases() {
        return array(
            'PRODUCT_NAME' => 'product_name',
            'TITLE'        => 'title',
            'CONTENT'      => 'description',
            'KEYWORDS'     => 'focus_keyword',
        );
    }

    /**
     * Variables used in a template, unknown ones included.
     *
     * @param string $template Template text.
     * @return array { known: string[], unknown: string[] }
     */
    public static function scan( $template ) {
        $known   = array();
        $unknown = array();
        $defs    = self::definitions();
        if ( preg_match_all( '/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/', (string) $template, $m ) ) {
            foreach ( $m[1] as $name ) {
                $key = strtolower( $name );
                if ( isset( $defs[ $key ] ) ) {
                    $known[] = $key;
                } else {
                    $unknown[] = $name;
                }
            }
        }
        foreach ( self::legacy_aliases() as $legacy => $key ) {
            if ( false !== stripos( (string) $template, '[' . $legacy . ']' ) ) {
                $known[] = $key;
            }
        }
        return array(
            'known'   => array_values( array_unique( $known ) ),
            'unknown' => array_values( array_unique( $unknown ) ),
        );
    }

    /**
     * Values of every variable for a context.
     *
     * @param array $ctx   Context from WACDMG_Product_Context.
     * @param array $prefs Writing preferences.
     * @param array $opts  tone label, language, focus_keyword.
     * @return array name => string ('' when unknown)
     */
    public static function values( $ctx, $prefs, $opts = array() ) {
        $attributes = array();
        $options    = array();
        foreach ( (array) ( $ctx['attributes'] ?? array() ) as $attribute ) {
            $line = $attribute['name'] . ': ' . implode( ', ', $attribute['values'] );
            if ( ! empty( $attribute['variation'] ) ) {
                $options[] = $line;
            } else {
                $attributes[] = $line;
            }
        }
        if ( ! empty( $ctx['variation']['attributes'] ) ) {
            foreach ( $ctx['variation']['attributes'] as $name => $value ) {
                $options[] = $name . ': ' . $value;
            }
        }
        $types = array(
            'simple'   => 'simple product',
            'variable' => 'product with options',
            'grouped'  => 'product group',
            'external' => 'external product',
        );
        $type = (string) ( $ctx['product_type'] ?? '' );
        return array(
            'product_name'         => (string) ( $ctx['title'] ?? '' ),
            'title'                => (string) ( $ctx['title'] ?? '' ),
            'product_type'         => isset( $types[ $type ] ) ? $types[ $type ] : $type,
            'brand'                => implode( ', ', (array) ( $ctx['brands'] ?? array() ) ),
            'categories'           => implode( ', ', (array) ( $ctx['categories'] ?? array() ) ),
            'tags'                 => implode( ', ', (array) ( $ctx['tags'] ?? array() ) ),
            'attributes'           => implode( '; ', $attributes ),
            'variation_attributes' => implode( '; ', $options ),
            'description'          => (string) ( $ctx['description'] ?? '' ),
            'short_description'    => (string) ( $ctx['short_description'] ?? '' ),
            'focus_keyword'        => (string) ( $opts['focus_keyword'] ?? '' ),
            'target_audience'      => (string) ( $prefs['audience'] ?? '' ),
            'tone'                 => (string) ( $opts['tone'] ?? '' ),
            'language'             => (string) ( $opts['language'] ?? ( $ctx['language'] ?? '' ) ),
            'brand_voice'          => (string) ( $prefs['brand_voice'] ?? '' ),
        );
    }

    /**
     * Render a template for a context.
     *
     * @param string $template Template text.
     * @param array  $ctx      Context.
     * @param array  $prefs    Writing preferences.
     * @param array  $opts     tone, language, focus_keyword.
     * @return array { text: string, blocks: array name => text, unknown: string[], empty: string[] }
     */
    public static function render( $template, $ctx, $prefs, $opts = array() ) {
        $defs    = self::definitions();
        $values  = self::values( $ctx, $prefs, $opts );
        $blocks  = array();
        $unknown = array();
        $empty   = array();
        $text    = (string) $template;

        // Legacy names first, rewritten to the {{}} form.
        foreach ( self::legacy_aliases() as $legacy => $key ) {
            $text = str_ireplace( '[' . $legacy . ']', '{{' . $key . '}}', $text );
        }

        $text = preg_replace_callback( '/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/', function ( $m ) use ( $defs, $values, &$blocks, &$unknown, &$empty ) {
            $key = strtolower( $m[1] );
            if ( ! isset( $defs[ $key ] ) ) {
                $unknown[] = $m[1];
                return '';
            }
            $value = trim( (string) $values[ $key ] );
            if ( '' === $value ) {
                $empty[] = $key;
                return self::UNKNOWN;
            }
            if ( $defs[ $key ][3] ) {
                $blocks[ $key ] = $value;
                return 'description' === $key ? 'the current description (attached below)' : 'the current short description (attached below)';
            }
            return WACDMG_Product_Context::clean_line( $value, self::INLINE_MAX );
        }, $text );

        return array(
            'text'    => trim( preg_replace( "/[ \t]+/", ' ', (string) $text ) ),
            'blocks'  => $blocks,
            'unknown' => array_values( array_unique( $unknown ) ),
            'empty'   => array_values( array_unique( $empty ) ),
        );
    }

    /**
     * Variable list for the template editor (name, label, description, scope).
     *
     * @return array[]
     */
    public static function for_editor() {
        $out = array();
        foreach ( self::definitions() as $name => $def ) {
            $out[] = array(
                'name'        => $name,
                'label'       => $def[0],
                'description' => $def[1],
                'scope'       => $def[2],
            );
        }
        return $out;
    }
}
