<?php
/**
 * Plugin Name: WACDMG test: editor fixtures (TEST SITES ONLY)
 * Description: Registers synthetic Meta Box fields and can switch products to the block editor, for
 *              the browser tests. Install as a mu-plugin on a disposable test site only, next to
 *              mock-provider.php. Not part of the plugin package (tests/ is distignored).
 *
 * Options (set by the specs, removed when they finish):
 * - wacdmg_test_metabox:        register a "WACDMG E2E fields" Meta Box on posts.
 * - wacdmg_test_product_blocks: edit products in the block editor (product AI panel).
 */

defined( 'ABSPATH' ) || exit;

if ( ! defined( 'WACDMG_TEST_SITE' ) || ! WACDMG_TEST_SITE ) {
	return;
}

add_filter(
	'rwmb_meta_boxes',
	function ( $boxes ) {
		if ( ! get_option( 'wacdmg_test_metabox' ) ) {
			return $boxes;
		}
		$boxes[] = array(
			'title'      => 'WACDMG E2E fields',
			'post_types' => array( 'post' ),
			'fields'     => array(
				array( 'id' => 'e2e_mb_text', 'name' => 'E2E MB text', 'type' => 'text' ),
				array( 'id' => 'e2e_mb_textarea', 'name' => 'E2E MB textarea', 'type' => 'textarea' ),
			),
		);
		return $boxes;
	}
);

add_filter(
	'use_block_editor_for_post_type',
	function ( $use, $post_type ) {
		return ( 'product' === $post_type && get_option( 'wacdmg_test_product_blocks' ) ) ? true : $use;
	},
	100,
	2
);
