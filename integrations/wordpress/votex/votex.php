<?php
/**
 * Plugin Name:       Votex Voting
 * Plugin URI:        https://votex.eventpeepo.com
 * Description:       Show Votex voting for your event on any page: a shortcode and a block. Voters pay with mobile money or card inside a secure frame.
 * Version:           1.0.0
 * Requires at least: 6.1
 * Requires PHP:      7.4
 * Author:            Event Peepo
 * License:           GPL-2.0-or-later
 * Text Domain:       votex
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'VOTEX_VERSION', '1.0.0' );
define( 'VOTEX_DEFAULT_HOST', 'https://votex.eventpeepo.com' );

/** Address of the Votex site. Can be changed in Settings → Votex (for staging). */
function votex_host() {
	$host = get_option( 'votex_host', VOTEX_DEFAULT_HOST );
	$host = esc_url_raw( untrailingslashit( (string) $host ), array( 'https' ) );
	return $host ? $host : VOTEX_DEFAULT_HOST;
}

/**
 * Builds the voting frame. Same rules as the Votex loader (votex.js): event slug, optional category id,
 * light or dark look, optional transparent background. The frame sizes itself with votex.js.
 */
function votex_render( $atts ) {
	$a = shortcode_atts(
		array(
			'event'      => '',
			'category'   => '',
			'theme'      => '',
			'background' => '',
		),
		(array) $atts,
		'votex'
	);

	$event    = strtolower( trim( (string) $a['event'] ) );
	$category = strtolower( trim( (string) $a['category'] ) );
	$theme    = strtolower( trim( (string) $a['theme'] ) );

	if ( ! preg_match( '/^[a-z0-9-]{1,60}$/', $event ) ) {
		return current_user_can( 'edit_posts' )
			? '<p class="votex-note">' . esc_html__( 'Votex: add your event link name, for example [votex event="ama-2026"].', 'votex' ) . '</p>'
			: '';
	}

	$attrs = array(
		'src'        => votex_host() . '/votex.js',
		'data-event' => $event,
	);
	if ( preg_match( '/^[0-9a-f-]{36}$/', $category ) ) {
		$attrs['data-category'] = $category;
	}
	if ( 'light' === $theme || 'dark' === $theme ) {
		$attrs['data-theme'] = $theme;
	}
	if ( 'transparent' === $a['background'] ) {
		$attrs['data-background'] = 'transparent';
	}

	$html = '<div class="votex-embed">';
	$html .= '<script';
	foreach ( $attrs as $k => $v ) {
		$html .= ' ' . $k . '="' . esc_attr( $v ) . '"';
	}
	$html .= ' async></script>';
	// Without JavaScript the frame still works, at a fixed height.
	$query = array();
	if ( isset( $attrs['data-category'] ) ) {
		$query['c'] = $attrs['data-category'];
	}
	if ( isset( $attrs['data-theme'] ) ) {
		$query['theme'] = $attrs['data-theme'];
	}
	$src   = add_query_arg( $query, votex_host() . '/embed/' . $event );
	$html .= '<noscript><iframe src="' . esc_url( $src ) . '" title="' . esc_attr__( 'Vote', 'votex' ) . '" width="100%" height="760" style="border:0" loading="lazy" allow="payment"></iframe></noscript>';
	$html .= '</div>';
	return $html;
}
add_shortcode( 'votex', 'votex_render' );

/** Block: same output as the shortcode, rendered on the server. */
function votex_register_block() {
	if ( ! function_exists( 'register_block_type' ) ) {
		return;
	}
	register_block_type(
		__DIR__ . '/block',
		array(
			'render_callback' => function ( $attributes ) {
				return votex_render(
					array(
						'event'      => isset( $attributes['event'] ) ? $attributes['event'] : '',
						'category'   => isset( $attributes['category'] ) ? $attributes['category'] : '',
						'theme'      => isset( $attributes['theme'] ) ? $attributes['theme'] : '',
						'background' => ! empty( $attributes['transparent'] ) ? 'transparent' : '',
					)
				);
			},
		)
	);
}
add_action( 'init', 'votex_register_block' );

/** Settings → Votex: only the site address, for testing against a staging copy. */
function votex_settings_init() {
	register_setting(
		'votex',
		'votex_host',
		array(
			'type'              => 'string',
			'sanitize_callback' => function ( $v ) {
				$v = esc_url_raw( untrailingslashit( trim( (string) $v ) ), array( 'https' ) );
				return $v ? $v : VOTEX_DEFAULT_HOST;
			},
			'default'           => VOTEX_DEFAULT_HOST,
		)
	);
}
add_action( 'admin_init', 'votex_settings_init' );

function votex_settings_menu() {
	add_options_page( 'Votex', 'Votex', 'manage_options', 'votex', 'votex_settings_page' );
}
add_action( 'admin_menu', 'votex_settings_menu' );

function votex_settings_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	?>
	<div class="wrap">
		<h1><?php esc_html_e( 'Votex', 'votex' ); ?></h1>
		<p><?php esc_html_e( 'Add voting to a page with the Votex block, or paste the shortcode from your event’s Share page in Votex.', 'votex' ); ?></p>
		<p><code>[votex event="ama-2026"]</code> &nbsp; <code>[votex event="ama-2026" category="…" theme="dark"]</code></p>
		<form method="post" action="options.php">
			<?php settings_fields( 'votex' ); ?>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="votex_host"><?php esc_html_e( 'Votex address', 'votex' ); ?></label></th>
					<td>
						<input name="votex_host" id="votex_host" type="url" class="regular-text" value="<?php echo esc_attr( votex_host() ); ?>" />
						<p class="description"><?php esc_html_e( 'Leave as it is unless Votex support asks you to change it.', 'votex' ); ?></p>
					</td>
				</tr>
			</table>
			<?php submit_button(); ?>
		</form>
	</div>
	<?php
}

function votex_action_links( $links ) {
	array_unshift( $links, '<a href="' . esc_url( admin_url( 'options-general.php?page=votex' ) ) . '">' . esc_html__( 'Settings', 'votex' ) . '</a>' );
	return $links;
}
add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), 'votex_action_links' );
