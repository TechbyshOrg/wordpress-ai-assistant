<?php
/**
 * Field UI injections for ACF, Meta Box, and related admin screens.
 *
 * @package WACDMG
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class WACDMG_Field_UI {

    /**
     * Hook field injections.
     */
    public function __construct() {
        add_action( 'acf/render_field', array( $this, 'wacdmg_acf_render_field' ), 20 );
        add_filter( 'rwmb_text_html', array( $this, 'wacdmg_metabox_after_html' ), 20, 2 );
        add_filter( 'rwmb_textarea_html', array( $this, 'wacdmg_metabox_after_html' ), 20, 2 );
        add_filter( 'rwmb_wysiwyg_html', array( $this, 'wacdmg_metabox_after_html' ), 20, 2 );
        add_filter( 'rwmb_wysiwyg_after', array( $this, 'wacdmg_metabox_wysiwyg_after' ), 20, 2 );
    }

    /**
     * Meta Box field IDs that already received buttons in this request.
     *
     * @var array
     */
    private $wacdmg_metabox_done = array();

    /**
     * Whether buttons should be shown: admin screens only (the script is not loaded on the
     * front end, e.g. acf_form()), and only for users who may generate.
     *
     * @return bool
     */
    private function wacdmg_should_render() {
        return is_admin() && class_exists( 'WACDMG_Admin_API' ) && current_user_can( WACDMG_Admin_API::GENERATE_CAP );
    }

    /**
     * Buttons HTML for a third-party field.
     *
     * @param array $args Adapter, key, label.
     * @return string
     */
    public static function wacdmg_buttons_html( $args ) {
        $adapter = isset( $args['adapter'] ) ? sanitize_key( $args['adapter'] ) : 'textarea';
        $key     = isset( $args['key'] ) ? esc_attr( $args['key'] ) : '';
        $label   = isset( $args['label'] ) ? $args['label'] : __( 'field', 'wacdmg-ai-content-assistant' );
        $target  = isset( $args['target'] ) ? esc_attr( $args['target'] ) : '';

        return sprintf(
            '<div class="wacdmg-field-ai-row">'
            . '<button type="button" class="button wacdmg-field-ai" data-action="generate" data-adapter="%1$s" data-field-key="%2$s" data-target="%3$s" data-field-label="%4$s">%5$s</button> '
            . '<button type="button" class="button wacdmg-field-ai" data-action="improve" data-adapter="%1$s" data-field-key="%2$s" data-target="%3$s" data-field-label="%4$s">%6$s</button> '
            . '<button type="button" class="button wacdmg-field-ai" data-action="translate" data-adapter="%1$s" data-field-key="%2$s" data-target="%3$s" data-field-label="%4$s">%7$s</button> '
            . '<span class="wacdmg-field-ai-status"></span>'
            . '</div>',
            esc_attr( $adapter ),
            $key,
            $target,
            esc_attr( wp_strip_all_tags( $label ) ),
            esc_html__( 'Generate with AI', 'wacdmg-ai-content-assistant' ),
            esc_html__( 'Improve', 'wacdmg-ai-content-assistant' ),
            esc_html__( 'Translate', 'wacdmg-ai-content-assistant' )
        );
    }

    /**
     * Markup allowed in wacdmg_buttons_html() output, for wp_kses() at the point of output.
     *
     * @return array
     */
    public static function wacdmg_buttons_allowed_html() {
        $data = array(
            'type'             => true,
            'class'            => true,
            'data-action'      => true,
            'data-adapter'     => true,
            'data-field-key'   => true,
            'data-target'      => true,
            'data-field-label' => true,
        );
        return array(
            'div'    => array( 'class' => true ),
            'button' => $data,
            'span'   => array( 'class' => true ),
        );
    }

    /**
     * ACF text / textarea / wysiwyg buttons.
     *
     * @param array $field Field settings.
     */
    public function wacdmg_acf_render_field( $field ) {
        if ( empty( $field['type'] ) || empty( $field['key'] ) || ! $this->wacdmg_should_render() ) {
            return;
        }
        $allowed = array( 'text', 'textarea', 'wysiwyg' );
        if ( ! in_array( $field['type'], $allowed, true ) ) {
            return;
        }
        $buttons = self::wacdmg_buttons_html( array(
            'adapter' => 'acf',
            'key'     => $field['key'],
            'label'   => ! empty( $field['label'] ) ? $field['label'] : $field['type'],
        ) );
        echo wp_kses( $buttons, self::wacdmg_buttons_allowed_html() );
    }

    /**
     * Meta Box text / textarea / wysiwyg buttons.
     *
     * @param string $html  Existing HTML.
     * @param array  $field Field settings.
     * @return string
     */
    public function wacdmg_metabox_after_html( $html, $field = array() ) {
        if ( ! is_array( $field ) || ! $this->wacdmg_should_render() ) {
            return $html;
        }
        $type = isset( $field['type'] ) ? $field['type'] : '';
        if ( ! in_array( $type, array( 'text', 'textarea', 'wysiwyg' ), true ) ) {
            return $html;
        }
        $id = isset( $field['id'] ) ? $field['id'] : '';
        $buttons = self::wacdmg_buttons_html( array(
            'adapter' => ( 'wysiwyg' === $type ) ? 'tinymce' : 'metabox',
            'key'     => $id,
            'target'  => $id ? '#' . $id : '',
            'label'   => ! empty( $field['name'] ) ? $field['name'] : $type,
        ) );
        if ( $id ) {
            $this->wacdmg_metabox_done[ $id ] = true;
        }
        return $html . $buttons;
    }

    /**
     * Fallback for Meta Box WYSIWYG fields whose _html filter did not run, without adding a second row.
     *
     * @param string $html  Existing HTML.
     * @param array  $field Field settings.
     * @return string
     */
    public function wacdmg_metabox_wysiwyg_after( $html, $field = array() ) {
        $id = is_array( $field ) && isset( $field['id'] ) ? $field['id'] : '';
        if ( $id && isset( $this->wacdmg_metabox_done[ $id ] ) ) {
            return $html;
        }
        return $this->wacdmg_metabox_after_html( $html, $field );
    }
}
