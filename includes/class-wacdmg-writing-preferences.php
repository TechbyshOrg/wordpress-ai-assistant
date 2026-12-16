<?php
/**
 * Optional writing preferences (Settings → Writing Preferences → Advanced).
 *
 * Stored per site in the "wacdmg_writing_preferences" option. Every field is optional and
 * empty by default, so sites that never open these settings generate exactly as before.
 * Default tone and output language stay in "wacdmg_ai_creds" (default_tone, default_language).
 *
 * What is sent to the AI provider: the non-empty values below, as part of the instructions for
 * writing tasks (descriptions, short descriptions, titles, SEO, templates, custom prompts).
 * They are never sent with translations or with tag, category, brand or attribute suggestions.
 *
 * @package WACDMG
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class WACDMG_Writing_Preferences {

    const OPTION = 'wacdmg_writing_preferences';

    /** Field => max characters. */
    const FIELDS = array(
        'audience'     => 150,
        'length'       => 10,
        'brand_name'   => 80,
        'brand_voice'  => 500,
        'avoid'        => 300,
        'instructions' => 500,
    );

    const LENGTHS = array( '', 'short', 'medium', 'long' );

    /**
     * Defaults: everything empty ("not set").
     *
     * @return array
     */
    public static function defaults() {
        return array_fill_keys( array_keys( self::FIELDS ), '' );
    }

    /**
     * Stored preferences merged over the defaults.
     *
     * @return array
     */
    public static function get() {
        $stored = get_option( self::OPTION, array() );
        return self::sanitize( is_array( $stored ) ? $stored : array() );
    }

    /**
     * Clean submitted values. Unknown keys are dropped; long values are shortened.
     *
     * @param array $input Raw values (keys as in FIELDS, or camelCase from the Settings form).
     * @return array
     */
    public static function sanitize( $input ) {
        $out   = self::defaults();
        $input = is_array( $input ) ? $input : array();
        $camel = array(
            'brandName'  => 'brand_name',
            'brandVoice' => 'brand_voice',
        );
        foreach ( $camel as $from => $to ) {
            if ( isset( $input[ $from ] ) && ! isset( $input[ $to ] ) ) {
                $input[ $to ] = $input[ $from ];
            }
        }
        foreach ( self::FIELDS as $key => $max ) {
            if ( ! isset( $input[ $key ] ) || ! is_scalar( $input[ $key ] ) ) {
                continue;
            }
            $value = in_array( $key, array( 'brand_voice', 'instructions' ), true )
                ? sanitize_textarea_field( (string) $input[ $key ] )
                : sanitize_text_field( (string) $input[ $key ] );
            $out[ $key ] = WACDMG_Product_Context::limit( trim( $value ), $max );
        }
        if ( ! in_array( $out['length'], self::LENGTHS, true ) ) {
            $out['length'] = '';
        }
        return $out;
    }

    /**
     * Save preferences.
     *
     * @param array $input Raw values.
     * @return array Saved values.
     */
    public static function save( $input ) {
        $clean = self::sanitize( $input );
        if ( $clean === self::defaults() ) {
            delete_option( self::OPTION );
        } else {
            update_option( self::OPTION, $clean, false );
        }
        return $clean;
    }

    /**
     * Restore defaults (deletes the option). Tone and language are reset by the caller.
     */
    public static function reset() {
        delete_option( self::OPTION );
    }
}
