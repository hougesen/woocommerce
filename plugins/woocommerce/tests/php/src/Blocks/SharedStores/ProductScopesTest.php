<?php
declare( strict_types = 1 );

namespace Automattic\WooCommerce\Tests\Blocks\SharedStores;

use Automattic\WooCommerce\Blocks\SharedStores\ProductDataView;
use Automattic\WooCommerce\Blocks\SharedStores\ProductScopes;
use Automattic\WooCommerce\Blocks\SharedStores\ProductsStore;
use Automattic\WooCommerce\Blocks\Templates\SingleProductTemplate;
use Automattic\WooCommerce\Blocks\Utils\BlocksSharedState;
use WC_Helper_Product;
use WC_Unit_Test_Case;

/**
 * Tests for the product scopes of the `woocommerce` store during server rendering.
 */
class ProductScopesTest extends WC_Unit_Test_Case {

	/**
	 * Start from an empty interactivity state and ProductsStore statics, which other test classes fill.
	 */
	public function setUp(): void {
		parent::setUp();
		$this->reset_static_state();
	}

	/**
	 * Clear the interactivity state and ProductsStore statics, which no base class resets.
	 */
	public function tearDown(): void {
		try {
			$this->reset_static_state();
		} finally {
			parent::tearDown();
		}
	}

	/**
	 * The cases the client store resolves to the same expected outputs.
	 *
	 * @return array
	 */
	public function provide_parity_cases(): array {
		$cases = array();
		foreach ( $this->get_parity_fixture()['cases'] as $parity_case ) {
			$cases[ $parity_case['name'] ] = array( $parity_case );
		}
		return $cases;
	}

	/**
	 * @testdox Resolves each scope prop from the context or ref, the records, the template, the products and the cart, as the client store does.
	 * @dataProvider provide_parity_cases
	 *
	 * @param array $parity_case The input and the expected output.
	 */
	public function test_resolves_scopes_as_the_client_does( array $parity_case ): void {
		$this->load_parity_state();

		if ( isset( $parity_case['ref'] ) ) {
			$scope = wp_interactivity_state( 'woocommerce' )['findProductScope']( $parity_case['ref'] );
		} else {
			$scope = $this->resolve_in_context( $parity_case['context'] );
		}

		$this->assertEquals( $parity_case['expected'], $this->summarize( $scope ) );
	}

	/**
	 * @testdox Registers the scope members once a product loader or the cart loader runs, keeping seeds and the template set before or after.
	 */
	public function test_registers_scope_members_with_each_loader(): void {
		wp_interactivity_state( 'woocommerce', array( 'productScopes' => array( 'early' => array( 'draftCartItem' => array( 'id' => 1 ) ) ) ) );
		BlocksSharedState::load_cart_state( 'I acknowledge that using private APIs means my theme or plugin will inevitably break in the next version of WooCommerce' );
		wp_interactivity_state( 'woocommerce', array( 'productScopes' => array( 'late' => array( 'draftCartItem' => array( 'id' => 2 ) ) ) ) );

		$state = wp_interactivity_state( 'woocommerce' );
		$this->assertInstanceOf( \Closure::class, $state['productScope'] );
		$this->assertInstanceOf( \Closure::class, $state['findProductScope'] );
		$this->assertSame( array( 'early', 'late' ), array_keys( $state['productScopes'] ) );
		$this->assertSame(
			array(
				'productId' => null,
				'variation' => null,
			),
			$state['template']
		);

		$this->reset_static_state();
		wp_interactivity_state( 'woocommerce', array( 'template' => array( 'productId' => 10 ) ) );
		ProductsStore::load_product( 'I acknowledge that using experimental APIs means my theme or plugin will inevitably break in the next version of WooCommerce', WC_Helper_Product::create_simple_product()->get_id() );

		$state = wp_interactivity_state( 'woocommerce' );
		$this->assertInstanceOf( \Closure::class, $state['productScope'] );
		$this->assertSame( array(), $state['productScopes'] );
		$this->assertSame( array( 'productId' => 10 ), $state['template'] );
	}

	/**
	 * @testdox Renders directives bound to scope props in the server's HTML.
	 */
	public function test_renders_scope_props_in_directives(): void {
		$this->load_parity_state();

		$html = wp_interactivity_process_directives(
			'<div data-wp-interactive="woocommerce" data-wp-context=\'{"scopeName":"vneck-form"}\'>' .
				'<span id="name" data-wp-text="state.productScope.product.name"></span>' .
				'<span id="quantity" data-wp-text="state.productScope.draftCartItem.quantity"></span>' .
				'<span id="variation" data-wp-text="state.productScope.productVariation.id"></span>' .
				'<span id="line" data-wp-text="state.productScope.cartItem.quantity"></span>' .
				'<span id="template" data-wp-text="state.template.productId"></span>' .
			'</div>' .
			'<div data-wp-interactive="woocommerce"><span id="default" data-wp-text="state.productScope.product.name"></span></div>'
		);

		$this->assertStringContainsString( '<span id="name" data-wp-text="state.productScope.product.name">V-Neck T-Shirt - Blue</span>', $html );
		$this->assertStringContainsString( '<span id="quantity" data-wp-text="state.productScope.draftCartItem.quantity">2</span>', $html );
		$this->assertStringContainsString( '<span id="variation" data-wp-text="state.productScope.productVariation.id">22</span>', $html );
		$this->assertStringContainsString( '<span id="line" data-wp-text="state.productScope.cartItem.quantity">3</span>', $html );
		$this->assertStringContainsString( '<span id="template" data-wp-text="state.template.productId">10</span>', $html );
		$this->assertStringContainsString( '<span id="default" data-wp-text="state.productScope.product.name">Beanie</span>', $html );
	}

	/**
	 * @testdox Resolves the variation and the cart line from the product and cart data the loaders load.
	 */
	public function test_resolves_scopes_from_loaded_store_api_data(): void {
		$product      = WC_Helper_Product::create_variation_product();
		$variation_id = end( $product->get_children() );
		WC()->cart->empty_cart();
		WC()->cart->add_to_cart(
			$variation_id,
			2,
			0,
			array(
				'attribute_pa_size'   => 'huge',
				'attribute_pa_colour' => 'blue',
				'attribute_pa_number' => '1',
			)
		);
		ProductsStore::load_product( 'I acknowledge that using experimental APIs means my theme or plugin will inevitably break in the next version of WooCommerce', $product->get_id() );
		ProductsStore::load_variations( 'I acknowledge that using experimental APIs means my theme or plugin will inevitably break in the next version of WooCommerce', $product->get_id() );
		BlocksSharedState::load_cart_state( 'I acknowledge that using private APIs means my theme or plugin will inevitably break in the next version of WooCommerce' );

		$scope = wp_interactivity_state( 'woocommerce' )['findProductScope'](
			array(
				'productId' => $product->get_id(),
				'scopeName' => 'form',
				'variation' => array(
					array(
						'attribute' => 'size',
						'value'     => 'huge',
					),
					array(
						'attribute' => 'colour',
						'value'     => 'blue',
					),
					array(
						'attribute' => 'number',
						'value'     => '1',
					),
				),
			)
		);

		$this->assertSame( $variation_id, $scope['productVariation']['id'] ?? null );
		$this->assertSame( 2, $scope['cartItem']['quantity'] ?? null );
	}

	/**
	 * @testdox The single product template names the page's product as the woocommerce store's template.
	 */
	public function test_single_product_template_names_the_product(): void {
		$product = WC_Helper_Product::create_simple_product();
		$this->go_to( get_permalink( $product->get_id() ) );
		$GLOBALS['post'] = get_post( $product->get_id() ); // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited -- The template reads the queried product from the global post.

		( new SingleProductTemplate() )->render_block_template();

		$this->assertSame(
			array(
				'productId' => $product->get_id(),
				'variation' => null,
			),
			wp_interactivity_state( 'woocommerce' )['template']
		);
	}

	/**
	 * Put the parity fixture's products, cart, template and records in the interactivity state.
	 */
	private function load_parity_state(): void {
		$fixture = $this->get_parity_fixture()['state'];

		wp_interactivity_state(
			'woocommerce/products',
			array(
				'products'          => $fixture['products'],
				'productVariations' => $fixture['productVariations'],
			)
		);
		wp_interactivity_state(
			'woocommerce',
			array(
				'products'          => new ProductDataView( 'products' ),
				'productVariations' => new ProductDataView( 'productVariations' ),
				'cart'              => $fixture['cart'],
				'template'          => $fixture['template'],
				'productScopes'     => $fixture['productScopes'],
			)
		);
		ProductScopes::register();
	}

	/**
	 * The inputs and expected outputs shared with the client store's tests.
	 *
	 * @return array
	 */
	private function get_parity_fixture(): array {
		$path = dirname( __DIR__, 5 ) . '/client/blocks/assets/js/base/stores/woocommerce/test/product-scopes-parity.json';

		return json_decode( (string) file_get_contents( $path ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- A local fixture file.
	}

	/**
	 * Resolve `state.productScope` inside an element that declares the given context.
	 *
	 * @param array $context The element's `woocommerce` context.
	 * @return array The scope's props.
	 */
	private function resolve_in_context( array $context ): array {
		$scope = array();
		wp_interactivity_state(
			'woocommerce',
			array(
				'captureScope' => function () use ( &$scope ) {
					$scope = wp_interactivity_state( 'woocommerce' )['productScope']();
					return '';
				},
			)
		);

		wp_interactivity_process_directives(
			sprintf(
				'<div data-wp-interactive="woocommerce" data-wp-context="%s"><span data-wp-text="state.captureScope"></span></div>',
				esc_attr( (string) wp_json_encode( (object) $context ) )
			)
		);

		return $scope;
	}

	/**
	 * The props of a scope, with product data as ids and the cart line as its key.
	 *
	 * @param array $scope The scope's props.
	 * @return array
	 */
	private function summarize( array $scope ): array {
		return array(
			'scopeName'        => $scope['scopeName'],
			'productId'        => $scope['productId'],
			'variation'        => $scope['variation'],
			'draftCartItem'    => $scope['draftCartItem'],
			'baseProduct'      => $scope['baseProduct']['id'] ?? null,
			'productVariation' => $scope['productVariation']['id'] ?? null,
			'product'          => $scope['product']['id'] ?? null,
			'cartItem'         => $scope['cartItem']['key'] ?? null,
		);
	}

	/**
	 * Clear the interactivity state and the ProductsStore statics. WordPress core does not expose a public reset.
	 */
	private function reset_static_state(): void {
		$api        = wp_interactivity();
		$reflection = new \ReflectionClass( $api );
		foreach ( array( 'state_data', 'config_data', 'derived_state_closures' ) as $name ) {
			if ( $reflection->hasProperty( $name ) ) {
				$property = $reflection->getProperty( $name );
				$property->setAccessible( true );
				$property->setValue( $api, array() );
			}
		}

		$reflection = new \ReflectionClass( ProductsStore::class );
		foreach ( array( 'products', 'product_variations', 'loaded_variation_parents' ) as $name ) {
			$property = $reflection->getProperty( $name );
			$property->setAccessible( true );
			$property->setValue( null, array() );
		}
		$property = $reflection->getProperty( 'getters_registered' );
		$property->setAccessible( true );
		$property->setValue( null, false );

		$property = ( new \ReflectionClass( BlocksSharedState::class ) )->getProperty( 'blocks_shared_cart_state' );
		$property->setAccessible( true );
		$property->setValue( null, null );
	}
}
