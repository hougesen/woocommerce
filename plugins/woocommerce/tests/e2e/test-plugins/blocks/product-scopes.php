<?php
/**
 * Plugin Name: WooCommerce Blocks Test Product Scopes
 * Description: Renders markup bound to the woocommerce store's product scopes, for blocks e2e tests.
 * Plugin URI: https://github.com/woocommerce/woocommerce
 * Author: WooCommerce
 *
 * @package woocommerce-blocks-test-product-scopes
 */

declare(strict_types=1);

use Automattic\WooCommerce\Blocks\SharedStores\ProductsStore;
use Automattic\WooCommerce\Blocks\Utils\BlocksSharedState;

// Only requests from specs that enable this plugin send the cookie.
if ( ! isset( $_COOKIE['woocommerce-blocks-test-product-scopes'] ) ) {
	return;
}

/**
 * The page's scopes, from the `product-scopes` query parameter: JSON with `surfaces`, a list of
 * `woocommerce` contexts, and `seeds`, the records the page seeds.
 *
 * @return array|null The configuration, or null when the page has none.
 */
function woocommerce_blocks_test_product_scopes_config(): ?array {
	// phpcs:ignore WordPress.Security.NonceVerification.Recommended, WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- Test-only configuration, decoded as JSON.
	$config = isset( $_GET['product-scopes'] ) ? json_decode( wp_unslash( $_GET['product-scopes'] ), true ) : null;

	return is_array( $config ) ? $config : null;
}

add_action(
	'wp_enqueue_scripts',
	function () {
		if ( null === woocommerce_blocks_test_product_scopes_config() ) {
			return;
		}

		wp_enqueue_script_module(
			'woocommerce-blocks-test-product-scopes',
			plugins_url( 'product-scopes.js', __FILE__ ),
			array(
				'@wordpress/interactivity',
				'@woocommerce/stores/woocommerce',
				array(
					'id'     => '@wordpress/interactivity-router',
					'import' => 'dynamic',
				),
			),
			(string) filemtime( plugin_dir_path( __FILE__ ) . 'product-scopes.js' )
		);
	}
);

add_action(
	'wp_footer',
	function () {
		$config = woocommerce_blocks_test_product_scopes_config();
		if ( null === $config ) {
			return;
		}

		// Load what the bound props read, as a block that binds them does.
		$consent = 'I acknowledge that using experimental APIs means my theme or plugin will inevitably break in the next version of WooCommerce';
		$product_ids = array_merge(
			array_column( $config['surfaces'] ?? array(), 'productId' ),
			array_column( array_column( $config['seeds'] ?? array(), 'draftCartItem' ), 'id' )
		);
		foreach ( array_unique( array_map( 'intval', $product_ids ) ) as $product_id ) {
			ProductsStore::load_product( $consent, $product_id );
			ProductsStore::load_variations( $consent, $product_id );
		}
		BlocksSharedState::load_cart_state( 'I acknowledge that using private APIs means my theme or plugin will inevitably break in the next version of WooCommerce' );

		if ( ! empty( $config['seeds'] ) ) {
			wp_interactivity_state( 'woocommerce', array( 'productScopes' => $config['seeds'] ) );
		}

		$surfaces = '';
		foreach ( $config['surfaces'] ?? array() as $index => $context ) {
			$surfaces .= sprintf(
				'<section data-testid="surface-%1$d" %2$s>
					<span data-testid="scope-name" data-wp-text="state.productScope.scopeName"></span>
					<span data-testid="product-id" data-wp-text="state.productScope.productId"></span>
					<span data-testid="product-name" data-wp-text="state.productScope.product.name"></span>
					<span data-testid="product-variation" data-wp-text="state.productScope.productVariation.id"></span>
					<span data-testid="quantity" data-wp-text="state.productScope.draftCartItem.quantity"></span>
					<span data-testid="cart-quantity" data-wp-text="state.productScope.cartItem.quantity"></span>
					<span data-testid="variation" data-wp-text="woocommerce-blocks-test-product-scopes::state.variation"></span>
					<span data-testid="message" data-wp-text="woocommerce-blocks-test-product-scopes::state.message"></span>
					<input data-testid="value" />
					<button data-testid="set-quantity" data-wp-on--click="woocommerce-blocks-test-product-scopes::actions.setQuantity">Set quantity</button>
					<button data-testid="set-variation" data-wp-on--click="woocommerce-blocks-test-product-scopes::actions.setVariation">Set variation</button>
					<button data-testid="set-product" data-wp-on--click="woocommerce-blocks-test-product-scopes::actions.setProductId">Set product</button>
					<button data-testid="set-message" data-wp-on--click="woocommerce-blocks-test-product-scopes::actions.setMessage">Set message</button>
					<button data-testid="add-to-cart" data-wp-on--click="woocommerce-blocks-test-product-scopes::actions.addDraftToCart">Add to cart</button>
					<button data-testid="update-line" data-wp-on--click="woocommerce-blocks-test-product-scopes::actions.updateLine">Update line</button>
					<button data-testid="reset" data-wp-on--click="woocommerce-blocks-test-product-scopes::actions.reset">Reset</button>
				</section>',
				$index,
				wp_interactivity_data_wp_context( $context, 'woocommerce' )
			);
		}

		// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Markup built above, with escaped contexts.
		echo wp_interactivity_process_directives(
			'<div data-wp-interactive="woocommerce" data-wp-router-region="woocommerce-blocks-test-product-scopes">
				<span data-testid="template-product-id" data-wp-text="state.template.productId"></span>
				<pre data-testid="records" data-wp-text="woocommerce-blocks-test-product-scopes::state.records"></pre>' .
				$surfaces .
			'</div>'
		);
	},
	1
);
