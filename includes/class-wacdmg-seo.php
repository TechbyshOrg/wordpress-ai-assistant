<?php
/**
 * WACDMG SEO Integration Class
 *
 * Handles writing AI-generated SEO meta to popular SEO plugins.
 * Supports Yoast SEO, Rank Math, AIOSEO, and SEOPress with automatic detection.
 *
 * @package WACDMG
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class WACDMG_SEO {

    /**
     * Resolve the configured SEO integration target.
     *
     * @return string auto|yoast|rankmath|aioseo|seopress|generic
     */
    public function wacdmg_get_integration_target() {
        $creds  = get_option( 'wacdmg_ai_creds', array() );
        $target = isset( $creds['seo_integration'] ) ? sanitize_key( $creds['seo_integration'] ) : 'auto';
        $allowed = array( 'auto', 'yoast', 'rankmath', 'aioseo', 'seopress', 'generic' );
        return in_array( $target, $allowed, true ) ? $target : 'auto';
    }

    /**
     * Whether SEOPress is active.
     *
     * @return bool
     */
    public function wacdmg_is_seopress_active() {
        return defined( 'SEOPRESS_VERSION' ) || defined( 'SEOPRESS_PRO_VERSION' ) || function_exists( 'seopress_get_toggle_option' );
    }

    /**
     * Write a post meta key only when it is currently empty.
     *
     * @param int    $post_id Post ID.
     * @param string $key     Meta key.
     * @param string $value   Value.
     * @return bool
     */
    private function wacdmg_write_meta_if_empty( $post_id, $key, $value ) {
        if ( $value === '' ) {
            return false;
        }
        $existing = get_post_meta( $post_id, $key, true );
        if ( $existing !== '' && $existing !== null ) {
            return false;
        }
        update_post_meta( $post_id, $key, $value );
        return true;
    }

    /**
     * Copy title/description into Open Graph and Twitter keys when those keys are empty.
     *
     * @param int    $post_id   Post ID.
     * @param string $seo_title Title.
     * @param string $meta_desc Description.
     * @param string $plugin    Active writer slug.
     */
    private function wacdmg_write_social_if_empty( $post_id, $seo_title, $meta_desc, $plugin ) {
        if ( 'yoast' === $plugin ) {
            $this->wacdmg_write_meta_if_empty( $post_id, '_yoast_wpseo_opengraph-title', $seo_title );
            $this->wacdmg_write_meta_if_empty( $post_id, '_yoast_wpseo_opengraph-description', $meta_desc );
            $this->wacdmg_write_meta_if_empty( $post_id, '_yoast_wpseo_twitter-title', $seo_title );
            $this->wacdmg_write_meta_if_empty( $post_id, '_yoast_wpseo_twitter-description', $meta_desc );
        } elseif ( 'rankmath' === $plugin ) {
            $this->wacdmg_write_meta_if_empty( $post_id, 'rank_math_facebook_title', $seo_title );
            $this->wacdmg_write_meta_if_empty( $post_id, 'rank_math_facebook_description', $meta_desc );
            $this->wacdmg_write_meta_if_empty( $post_id, 'rank_math_twitter_title', $seo_title );
            $this->wacdmg_write_meta_if_empty( $post_id, 'rank_math_twitter_description', $meta_desc );
        } elseif ( 'seopress' === $plugin ) {
            $this->wacdmg_write_meta_if_empty( $post_id, '_seopress_social_fb_title', $seo_title );
            $this->wacdmg_write_meta_if_empty( $post_id, '_seopress_social_fb_desc', $meta_desc );
            $this->wacdmg_write_meta_if_empty( $post_id, '_seopress_social_twitter_title', $seo_title );
            $this->wacdmg_write_meta_if_empty( $post_id, '_seopress_social_twitter_desc', $meta_desc );
        }
    }

    /**
     * Write SEO meta data to the active SEO plugin
     *
     * @param int         $post_id Post ID to update.
     * @param array       $meta    Array with keys: seo_title, meta_description, focus_keywords.
     * @param string|null $target  Optional override for seo_integration.
     * @return bool True if at least one field was written.
     */
    public function wacdmg_write_seo_meta( $post_id, $meta, $target = null ) {
        if ( ! current_user_can( 'edit_post', $post_id ) ) {
            return false;
        }

        $written = false;

        $seo_title = isset( $meta['seo_title'] ) ? sanitize_text_field( $meta['seo_title'] ) : '';
        $meta_desc = isset( $meta['meta_description'] ) ? sanitize_textarea_field( $meta['meta_description'] ) : '';
        $focus_kw  = isset( $meta['focus_keywords'] ) ? sanitize_text_field( $meta['focus_keywords'] ) : '';

        if ( null === $target ) {
            $target = $this->wacdmg_get_integration_target();
        }

        $has_yoast    = defined( 'WPSEO_VERSION' );
        $has_rankmath = defined( 'RANK_MATH_VERSION' );
        $has_aioseo   = class_exists( 'AIOSEO\Plugin\AIOSEO' );
        $has_seopress = $this->wacdmg_is_seopress_active();

        $write_yoast    = ( 'yoast' === $target ) || ( 'auto' === $target && $has_yoast );
        $write_rankmath = ( 'rankmath' === $target ) || ( 'auto' === $target && $has_rankmath );
        $write_aioseo   = ( 'aioseo' === $target ) || ( 'auto' === $target && $has_aioseo );
        $write_seopress = ( 'seopress' === $target ) || ( 'auto' === $target && $has_seopress && ! $has_yoast && ! $has_rankmath && ! $has_aioseo );
        $write_generic  = ( 'generic' === $target );

        // --- Yoast SEO ---
        if ( $write_yoast ) {
            if ( ! empty( $seo_title ) ) {
                update_post_meta( $post_id, '_yoast_wpseo_title', $seo_title );
                $written = true;
            }
            if ( ! empty( $meta_desc ) ) {
                update_post_meta( $post_id, '_yoast_wpseo_metadesc', $meta_desc );
                $written = true;
            }
            if ( ! empty( $focus_kw ) ) {
                update_post_meta( $post_id, '_yoast_wpseo_focuskw', $focus_kw );
                $written = true;
            }
            $this->wacdmg_write_social_if_empty( $post_id, $seo_title, $meta_desc, 'yoast' );
        }

        // --- Rank Math ---
        if ( $write_rankmath ) {
            if ( ! empty( $seo_title ) ) {
                update_post_meta( $post_id, 'rank_math_title', $seo_title );
                $written = true;
            }
            if ( ! empty( $meta_desc ) ) {
                update_post_meta( $post_id, 'rank_math_description', $meta_desc );
                $written = true;
            }
            if ( ! empty( $focus_kw ) ) {
                update_post_meta( $post_id, 'rank_math_focus_keyword', $focus_kw );
                $written = true;
            }
            $this->wacdmg_write_social_if_empty( $post_id, $seo_title, $meta_desc, 'rankmath' );
        }

        // --- AIOSEO ---
        // AIOSEO 4+ keeps post SEO in its own table; the _aioseo_* post meta is only a mirror for
        // translation plugins. Write through its model so the table (and the mirror) are updated.
        if ( $write_aioseo ) {
            if ( $this->wacdmg_aioseo_model_available() ) {
                $data = array();
                if ( ! empty( $seo_title ) ) {
                    $data['title'] = $seo_title;
                }
                if ( ! empty( $meta_desc ) ) {
                    $data['description'] = $meta_desc;
                }
                if ( ! empty( $focus_kw ) ) {
                    $keyphrases                      = $this->wacdmg_aioseo_keyphrases( $post_id );
                    $keyphrases['focus']['keyphrase'] = $focus_kw;
                    $keyphrases['focus']['score']     = 0;
                    $keyphrases['focus']['analysis']  = array();
                    $data['keyphrases']               = $keyphrases;
                }
                if ( $data ) {
                    $error = \AIOSEO\Plugin\Common\Models\Post::savePost( $post_id, $data );
                    if ( ! is_string( $error ) ) {
                        $written = true;
                    }
                }
            } else {
                if ( ! empty( $seo_title ) ) {
                    update_post_meta( $post_id, '_aioseo_title', $seo_title );
                    $written = true;
                }
                if ( ! empty( $meta_desc ) ) {
                    update_post_meta( $post_id, '_aioseo_description', $meta_desc );
                    $written = true;
                }
                if ( ! empty( $focus_kw ) ) {
                    update_post_meta( $post_id, '_aioseo_focus_keyword', $focus_kw );
                    $written = true;
                }
            }
        }

        // --- SEOPress ---
        if ( $write_seopress ) {
            if ( ! empty( $seo_title ) ) {
                update_post_meta( $post_id, '_seopress_titles_title', $seo_title );
                $written = true;
            }
            if ( ! empty( $meta_desc ) ) {
                update_post_meta( $post_id, '_seopress_titles_desc', $meta_desc );
                $written = true;
            }
            if ( ! empty( $focus_kw ) ) {
                update_post_meta( $post_id, '_seopress_analysis_target_kw', $focus_kw );
                $written = true;
            }
            $this->wacdmg_write_social_if_empty( $post_id, $seo_title, $meta_desc, 'seopress' );
        }

        // --- Generic fallback (custom meta) ---
        if ( $write_generic || ! $written ) {
            if ( ! empty( $seo_title ) ) {
                update_post_meta( $post_id, '_wacdmg_seo_title', $seo_title );
                $written = true;
            }
            if ( ! empty( $meta_desc ) ) {
                update_post_meta( $post_id, '_wacdmg_meta_description', $meta_desc );
                $written = true;
            }
            if ( ! empty( $focus_kw ) ) {
                update_post_meta( $post_id, '_wacdmg_focus_keywords', $focus_kw );
                $written = true;
            }
        }

        return $written;
    }

    /**
     * Write SEO meta for a taxonomy term.
     *
     * @param int    $term_id  Term ID.
     * @param array  $meta     seo_title, meta_description, focus_keywords.
     * @param string $taxonomy Taxonomy slug.
     * @return bool
     */
    public function wacdmg_write_term_seo_meta( $term_id, $meta, $taxonomy = '' ) {
        $term_id = intval( $term_id );
        if ( ! $term_id || ! current_user_can( 'edit_term', $term_id ) ) {
            return false;
        }

        $term = get_term( $term_id );
        if ( ! $term || is_wp_error( $term ) ) {
            return false;
        }
        if ( $taxonomy === '' ) {
            $taxonomy = $term->taxonomy;
        }

        $seo_title = isset( $meta['seo_title'] ) ? sanitize_text_field( $meta['seo_title'] ) : '';
        $meta_desc = isset( $meta['meta_description'] ) ? sanitize_textarea_field( $meta['meta_description'] ) : '';
        $focus_kw  = isset( $meta['focus_keywords'] ) ? sanitize_text_field( $meta['focus_keywords'] ) : '';

        $target       = $this->wacdmg_get_integration_target();
        $has_yoast    = defined( 'WPSEO_VERSION' );
        $has_rankmath = defined( 'RANK_MATH_VERSION' );
        $has_aioseo   = class_exists( 'AIOSEO\Plugin\AIOSEO' );
        $has_seopress = $this->wacdmg_is_seopress_active();

        $write_yoast    = ( 'yoast' === $target ) || ( 'auto' === $target && $has_yoast );
        $write_rankmath = ( 'rankmath' === $target ) || ( 'auto' === $target && $has_rankmath );
        $write_aioseo   = ( 'aioseo' === $target ) || ( 'auto' === $target && $has_aioseo );
        $write_seopress = ( 'seopress' === $target ) || ( 'auto' === $target && $has_seopress && ! $has_yoast && ! $has_rankmath && ! $has_aioseo );

        $written = false;

        if ( $write_yoast ) {
            if ( class_exists( 'WPSEO_Taxonomy_Meta' ) && method_exists( 'WPSEO_Taxonomy_Meta', 'set_values' ) && method_exists( 'WPSEO_Taxonomy_Meta', 'get_term_meta' ) ) {
                // set_values() replaces the term's whole Yoast array, so start from the stored values:
                // one call per field would keep only the last field and reset unrelated term SEO.
                $values = WPSEO_Taxonomy_Meta::get_term_meta( (int) $term_id, $taxonomy );
                $values = is_array( $values ) ? $values : array();
                if ( $seo_title !== '' ) {
                    $values['wpseo_title'] = $seo_title;
                    $written               = true;
                }
                if ( $meta_desc !== '' ) {
                    $values['wpseo_desc'] = $meta_desc;
                    $written              = true;
                }
                if ( $focus_kw !== '' ) {
                    $values['wpseo_focuskw'] = $focus_kw;
                    $written                 = true;
                }
                if ( $written ) {
                    WPSEO_Taxonomy_Meta::set_values( (int) $term_id, $taxonomy, $values );
                }
            } else {
                if ( $seo_title !== '' ) {
                    update_term_meta( $term_id, 'wpseo_title', $seo_title );
                    $written = true;
                }
                if ( $meta_desc !== '' ) {
                    update_term_meta( $term_id, 'wpseo_desc', $meta_desc );
                    $written = true;
                }
                if ( $focus_kw !== '' ) {
                    update_term_meta( $term_id, 'wpseo_focuskw', $focus_kw );
                    $written = true;
                }
            }
        }

        if ( $write_rankmath ) {
            if ( $seo_title !== '' ) {
                update_term_meta( $term_id, 'rank_math_title', $seo_title );
                $written = true;
            }
            if ( $meta_desc !== '' ) {
                update_term_meta( $term_id, 'rank_math_description', $meta_desc );
                $written = true;
            }
            if ( $focus_kw !== '' ) {
                update_term_meta( $term_id, 'rank_math_focus_keyword', $focus_kw );
                $written = true;
            }
        }

        if ( $write_aioseo ) {
            if ( $seo_title !== '' ) {
                update_term_meta( $term_id, '_aioseo_title', $seo_title );
                $written = true;
            }
            if ( $meta_desc !== '' ) {
                update_term_meta( $term_id, '_aioseo_description', $meta_desc );
                $written = true;
            }
            if ( $focus_kw !== '' ) {
                update_term_meta( $term_id, '_aioseo_keywords', $focus_kw );
                $written = true;
            }
        }

        if ( $write_seopress ) {
            if ( $seo_title !== '' ) {
                update_term_meta( $term_id, '_seopress_titles_title', $seo_title );
                $written = true;
            }
            if ( $meta_desc !== '' ) {
                update_term_meta( $term_id, '_seopress_titles_desc', $meta_desc );
                $written = true;
            }
            if ( $focus_kw !== '' ) {
                update_term_meta( $term_id, '_seopress_analysis_target_kw', $focus_kw );
                $written = true;
            }
        }

        if ( ! $written ) {
            if ( $seo_title !== '' ) {
                update_term_meta( $term_id, '_wacdmg_seo_title', $seo_title );
                $written = true;
            }
            if ( $meta_desc !== '' ) {
                update_term_meta( $term_id, '_wacdmg_meta_description', $meta_desc );
                $written = true;
            }
            if ( $focus_kw !== '' ) {
                update_term_meta( $term_id, '_wacdmg_focus_keywords', $focus_kw );
                $written = true;
            }
        }

        return $written;
    }

    /**
     * Detect which SEO plugin is active
     *
     * @return array List of active SEO plugin slugs.
     */
    public function wacdmg_detect_seo_plugins() {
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
        if ( $this->wacdmg_is_seopress_active() ) {
            $plugins[] = 'seopress';
        }

        return $plugins;
    }

    /**
     * Get existing SEO meta for a post
     *
     * @param int $post_id Post ID.
     * @return array Existing meta values.
     */
    public function wacdmg_get_existing_seo_meta( $post_id ) {
        $meta = array(
            'seo_title'        => '',
            'meta_description' => '',
            'focus_keywords'   => '',
            'plugin'           => 'none',
        );

        $target = $this->wacdmg_get_integration_target();

        if ( 'yoast' === $target || ( 'auto' === $target && defined( 'WPSEO_VERSION' ) ) ) {
            $meta['seo_title']        = get_post_meta( $post_id, '_yoast_wpseo_title', true );
            $meta['meta_description'] = get_post_meta( $post_id, '_yoast_wpseo_metadesc', true );
            $meta['focus_keywords']   = get_post_meta( $post_id, '_yoast_wpseo_focuskw', true );
            $meta['plugin']           = 'yoast';
        } elseif ( 'rankmath' === $target || ( 'auto' === $target && defined( 'RANK_MATH_VERSION' ) ) ) {
            $meta['seo_title']        = get_post_meta( $post_id, 'rank_math_title', true );
            $meta['meta_description'] = get_post_meta( $post_id, 'rank_math_description', true );
            $meta['focus_keywords']   = get_post_meta( $post_id, 'rank_math_focus_keyword', true );
            $meta['plugin']           = 'rankmath';
        } elseif ( 'aioseo' === $target || ( 'auto' === $target && class_exists( 'AIOSEO\Plugin\AIOSEO' ) ) ) {
            if ( $this->wacdmg_aioseo_model_available() ) {
                $aioseo_post              = \AIOSEO\Plugin\Common\Models\Post::getPost( $post_id );
                $keyphrases               = $this->wacdmg_aioseo_keyphrases( $post_id );
                $meta['seo_title']        = (string) $aioseo_post->title;
                $meta['meta_description'] = (string) $aioseo_post->description;
                $meta['focus_keywords']   = (string) $keyphrases['focus']['keyphrase'];
            } else {
                $meta['seo_title']        = get_post_meta( $post_id, '_aioseo_title', true );
                $meta['meta_description'] = get_post_meta( $post_id, '_aioseo_description', true );
                $meta['focus_keywords']   = get_post_meta( $post_id, '_aioseo_focus_keyword', true );
            }
            $meta['plugin']           = 'aioseo';
        } elseif ( 'seopress' === $target || ( 'auto' === $target && $this->wacdmg_is_seopress_active() ) ) {
            $meta['seo_title']        = get_post_meta( $post_id, '_seopress_titles_title', true );
            $meta['meta_description'] = get_post_meta( $post_id, '_seopress_titles_desc', true );
            $meta['focus_keywords']   = get_post_meta( $post_id, '_seopress_analysis_target_kw', true );
            $meta['plugin']           = 'seopress';
        } else {
            $meta['seo_title']        = get_post_meta( $post_id, '_wacdmg_seo_title', true );
            $meta['meta_description'] = get_post_meta( $post_id, '_wacdmg_meta_description', true );
            $meta['focus_keywords']   = get_post_meta( $post_id, '_wacdmg_focus_keywords', true );
            $meta['plugin']           = 'generic';
        }

        return $meta;
    }

    /**
     * Whether AIOSEO's post model (4.0.3+) is available.
     *
     * @return bool
     */
    private function wacdmg_aioseo_model_available() {
        return class_exists( '\\AIOSEO\\Plugin\\Common\\Models\\Post' )
            && method_exists( '\\AIOSEO\\Plugin\\Common\\Models\\Post', 'savePost' )
            && method_exists( '\\AIOSEO\\Plugin\\Common\\Models\\Post', 'getPost' );
    }

    /**
     * AIOSEO keyphrases for a post as an array, with the focus keyphrase slot present.
     *
     * @param int $post_id Post ID.
     * @return array
     */
    private function wacdmg_aioseo_keyphrases( $post_id ) {
        $value = \AIOSEO\Plugin\Common\Models\Post::getPost( $post_id )->keyphrases;
        if ( is_string( $value ) ) {
            $value = json_decode( $value, true );
        } elseif ( is_object( $value ) ) {
            $value = json_decode( wp_json_encode( $value ), true );
        }
        if ( ! is_array( $value ) ) {
            $value = array();
        }
        if ( ! isset( $value['focus'] ) || ! is_array( $value['focus'] ) ) {
            $value['focus'] = array();
        }
        $value['focus'] = array_merge( array( 'keyphrase' => '', 'score' => 0, 'analysis' => array() ), $value['focus'] );
        if ( ! isset( $value['additional'] ) || ! is_array( $value['additional'] ) ) {
            $value['additional'] = array();
        }
        return $value;
    }

    /**
     * The integration that receives values first: the configured target, or the first active
     * SEO plugin in 'auto' mode, or 'generic' when none is active.
     *
     * @return string yoast|rankmath|aioseo|seopress|generic
     */
    public function wacdmg_get_seo_target() {
        $target = $this->wacdmg_get_integration_target();
        if ( 'auto' !== $target ) {
            return $target;
        }
        $active = $this->wacdmg_detect_seo_plugins();
        return $active ? $active[0] : 'generic';
    }

    /**
     * Get existing SEO meta for a taxonomy term, from the same integration the writer uses first.
     *
     * @param int    $term_id  Term ID.
     * @param string $taxonomy Taxonomy slug.
     * @return array seo_title, meta_description, focus_keywords, plugin.
     */
    public function wacdmg_get_existing_term_seo_meta( $term_id, $taxonomy = '' ) {
        $term_id = intval( $term_id );
        $meta    = array(
            'seo_title'        => '',
            'meta_description' => '',
            'focus_keywords'   => '',
            'plugin'           => 'none',
        );
        $term = get_term( $term_id );
        if ( ! $term || is_wp_error( $term ) ) {
            return $meta;
        }
        if ( '' === $taxonomy ) {
            $taxonomy = $term->taxonomy;
        }

        $plugin = $this->wacdmg_get_seo_target();
        $keys   = array(
            'rankmath' => array( 'rank_math_title', 'rank_math_description', 'rank_math_focus_keyword' ),
            'aioseo'   => array( '_aioseo_title', '_aioseo_description', '_aioseo_keywords' ),
            'seopress' => array( '_seopress_titles_title', '_seopress_titles_desc', '_seopress_analysis_target_kw' ),
            'generic'  => array( '_wacdmg_seo_title', '_wacdmg_meta_description', '_wacdmg_focus_keywords' ),
            'yoast'    => array( 'wpseo_title', 'wpseo_desc', 'wpseo_focuskw' ),
        );

        if ( 'yoast' === $plugin && class_exists( 'WPSEO_Taxonomy_Meta' ) && method_exists( 'WPSEO_Taxonomy_Meta', 'get_term_meta' ) ) {
            $meta['seo_title']        = (string) WPSEO_Taxonomy_Meta::get_term_meta( $term_id, $taxonomy, 'title' );
            $meta['meta_description'] = (string) WPSEO_Taxonomy_Meta::get_term_meta( $term_id, $taxonomy, 'desc' );
            $meta['focus_keywords']   = (string) WPSEO_Taxonomy_Meta::get_term_meta( $term_id, $taxonomy, 'focuskw' );
        } else {
            $k = isset( $keys[ $plugin ] ) ? $keys[ $plugin ] : $keys['generic'];
            $meta['seo_title']        = (string) get_term_meta( $term_id, $k[0], true );
            $meta['meta_description'] = (string) get_term_meta( $term_id, $k[1], true );
            $meta['focus_keywords']   = (string) get_term_meta( $term_id, $k[2], true );
        }
        $meta['plugin'] = $plugin;
        return $meta;
    }
}
