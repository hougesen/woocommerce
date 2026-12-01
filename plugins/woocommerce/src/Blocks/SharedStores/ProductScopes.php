<?php
declare(strict_types=1);

namespace Automattic\WooCommerce\Blocks\SharedStores;

/**
 * Resolves product scopes in the `woocommerce` Interactivity API store during server rendering.
 *
 * It registers `productScope` and `findProductScope` as closures in the `woocommerce` state, and
 * defaults for `productScopes` and `template`. The closures read only that state and the element's
 * context, and resolve as the client store does (client/blocks/assets/js/base/stores/woocommerce/product-scopes.ts).
 *
 * @internal
 */
final class ProductScopes {

	/**
	 * The store namespace.
	 *
	 * @var string
	 */
	private const STORE_NAMESPACE = 'woocommerce';

	/**
	 * The name of a scope whose context declares none.
	 *
	 * @var string
	 */
	private const DEFAULT_SCOPE_NAME = '_default';

	/**
	 * Register the scope members in the `woocommerce` state, once per request.
	 *
	 * The defaults of `productScopes` and `template` never overwrite values already set.
	 *
	 * @return void
	 */
	public static function register(): void {
		$state = wp_interactivity_state( self::STORE_NAMESPACE );

		if ( ( $state['productScope'] ?? null ) instanceof \Closure ) {
			return;
		}

		$members = array(
			'productScope'     => static function () {
				return self::resolve_named_scope( wp_interactivity_get_context( self::STORE_NAMESPACE ) );
			},
			'findProductScope' => static function ( $ref ) {
				$ref = is_array( $ref ) ? $ref : array();

				return null !== ( $ref['scopeName'] ?? null )
					? self::resolve_named_scope( $ref )
					: self::resolve_ref_scope( $ref );
			},
		);

		if ( ! array_key_exists( 'productScopes', $state ) ) {
			$members['productScopes'] = array();
		}

		if ( ! array_key_exists( 'template', $state ) ) {
			$members['template'] = array(
				'productId' => null,
				'variation' => null,
			);
		}

		wp_interactivity_state( self::STORE_NAMESPACE, $members );
	}

	/**
	 * Resolve the scope a context, or a ref with a `scopeName`, declares.
	 *
	 * @param array $declared The context or ref.
	 * @return array The scope's props.
	 */
	private static function resolve_named_scope( array $declared ): array {
		$scope_name = is_scalar( $declared['scopeName'] ?? null ) ? (string) $declared['scopeName'] : self::DEFAULT_SCOPE_NAME;
		$records    = self::get_state()['productScopes'] ?? array();
		$record     = is_array( $records ) ? ( $records[ $scope_name ] ?? null ) : null;

		return self::build_scope( $scope_name, is_array( $record ) ? $record : null, self::declared_identity( $declared ), $declared['cartItemKey'] ?? null );
	}

	/**
	 * Resolve a ref without a `scopeName`: its draft is the one record for the ref's product, and selection when
	 * the ref gives one.
	 *
	 * @param array $ref The ref.
	 * @return array The scope's props.
	 */
	private static function resolve_ref_scope( array $ref ): array {
		$product_id = $ref['productId'] ?? null;
		$records    = self::get_state()['productScopes'] ?? array();
		$matches    = array();

		if ( null !== $product_id && is_array( $records ) ) {
			$base_product = self::resolve_product_data(
				array(
					'productId' => $product_id,
					'variation' => null,
				),
				null
			)['baseProduct'];

			foreach ( $records as $name => $record ) {
				$draft = is_array( $record ) ? ( $record['draftCartItem'] ?? null ) : null;
				if (
					is_array( $draft ) && ( $draft['id'] ?? null ) === $product_id &&
					( empty( $ref['variation'] ) || self::selections_match( $draft['variation'] ?? null, $ref['variation'], $base_product ) )
				) {
					$matches[ $name ] = $record;
				}
			}
		}

		if ( null !== $product_id ) {
			$identity = self::declared_identity( $ref );
		} else {
			$identity = self::line_identity( $ref['cartItemKey'] ?? null ) ?? self::declared_identity( $ref );
		}

		if ( 1 === count( $matches ) ) {
			return self::build_scope( (string) array_key_first( $matches ), reset( $matches ), $identity, $ref['cartItemKey'] ?? null );
		}

		return self::build_scope( null, null, $identity, $ref['cartItemKey'] ?? null );
	}

	/**
	 * Build a scope's props from its record, or its declared identity when it has none.
	 *
	 * @param string|null $scope_name    The scope name.
	 * @param array|null  $record        The record at that name.
	 * @param array       $identity      The declared identity: `productId` and `variation`.
	 * @param mixed       $cart_item_key The cart item key the scope declares.
	 * @return array The scope's props.
	 */
	private static function build_scope( ?string $scope_name, ?array $record, array $identity, $cart_item_key ): array {
		$draft = is_array( $record['draftCartItem'] ?? null ) ? $record['draftCartItem'] : null;

		if ( null !== $record ) {
			$identity = array(
				'productId' => $draft['id'] ?? null,
				'variation' => $draft['variation'] ?? null,
			);
		}

		$draft_cart_item = array_merge(
			$draft ?? array(),
			array(
				'id'        => $identity['productId'],
				'variation' => $identity['variation'],
				'quantity'  => $draft['quantity'] ?? 1,
			)
		);

		return array_merge(
			array(
				'scopeName'     => $scope_name,
				'productId'     => $identity['productId'],
				'variation'     => $identity['variation'],
				'draftCartItem' => $draft_cart_item,
			),
			self::resolve_product_data( $identity, $cart_item_key )
		);
	}

	/**
	 * The identity a context or ref declares: its own product and selection, or the template's when it declares
	 * no product.
	 *
	 * @param array $declared The context or ref.
	 * @return array The identity: `productId` and `variation`.
	 */
	private static function declared_identity( array $declared ): array {
		if ( null !== ( $declared['productId'] ?? null ) ) {
			return array(
				'productId' => $declared['productId'],
				'variation' => $declared['variation'] ?? null,
			);
		}

		$template = self::get_state()['template'] ?? null;

		return array(
			'productId' => is_array( $template ) ? ( $template['productId'] ?? null ) : null,
			'variation' => is_array( $template ) ? ( $template['variation'] ?? null ) : null,
		);
	}

	/**
	 * The identity of the cart line with the given key: its id and selection.
	 *
	 * @param mixed $cart_item_key The cart item key.
	 * @return array|null The identity, or null when no line has that key.
	 */
	private static function line_identity( $cart_item_key ): ?array {
		$line = null === $cart_item_key ? null : self::find_cart_line(
			static fn( array $item ): bool => ( $item['key'] ?? null ) === $cart_item_key
		);

		if ( null === $line ) {
			return null;
		}

		return array(
			'productId' => $line['id'] ?? null,
			'variation' => array_map(
				static fn( $entry ): array => array(
					'attribute' => $entry['attribute'] ?? '',
					'value'     => $entry['value'] ?? '',
				),
				is_array( $line['variation'] ?? null ) ? $line['variation'] : array()
			),
		);
	}

	/**
	 * The product data and cart line of a product and selection, from what the page loaded and the cart.
	 *
	 * @param array $identity      The identity: `productId` and `variation`.
	 * @param mixed $cart_item_key The cart item key the scope declares.
	 * @return array `baseProduct`, `productVariation`, `product` and `cartItem`, each null when there is none.
	 */
	private static function resolve_product_data( array $identity, $cart_item_key ): array {
		$state             = self::get_state();
		$product_id        = $identity['productId'];
		$variation         = is_array( $identity['variation'] ) ? $identity['variation'] : null;
		$base_product      = null;
		$product_variation = null;
		$paired_id         = $product_id;
		// Whether every line holding the paired id holds the same attribute values, so a line pairs without a
		// selection to match.
		$pairs_any_line = false;

		if ( null !== $product_id ) {
			$own_variation = $state['productVariations'][ $product_id ] ?? null;

			if ( is_array( $own_variation ) ) {
				$base_product      = $state['products'][ $own_variation['parent'] ?? 0 ] ?? null;
				$product_variation = $own_variation;
				$pairs_any_line    = empty( $variation ) && self::leaves_no_attribute_as_any( $base_product, $product_id );
			} else {
				$base_product = $state['products'][ $product_id ] ?? null;

				if ( is_array( $base_product ) && 'variable' === ( $base_product['type'] ?? null ) && null !== $variation ) {
					foreach ( self::field( $base_product, 'variations' ) ?? array() as $summary ) {
						if ( self::selection_matches_entries( $variation, self::field( $summary, 'attributes' ) ?? array(), $base_product ) ) {
							$paired_id         = self::field( $summary, 'id' );
							$product_variation = $state['productVariations'][ $paired_id ] ?? null;
							break;
						}
					}
				}
			}
		}

		$base_product      = is_array( $base_product ) ? $base_product : null;
		$product_variation = is_array( $product_variation ) ? $product_variation : null;

		if ( null !== $cart_item_key && '' !== $cart_item_key ) {
			$cart_item = self::find_cart_line(
				static fn( array $item ): bool => ( $item['key'] ?? null ) === $cart_item_key
			);
		} elseif ( null !== $paired_id ) {
			$cart_item = self::find_cart_line(
				static fn( array $item ): bool => ( $item['id'] ?? null ) === $paired_id && (
					'variation' !== ( $item['type'] ?? null ) ||
					$pairs_any_line ||
					self::selection_matches_entries(
						$variation,
						array_map(
							static fn( $entry ): array => array(
								'name'  => $entry['attribute'] ?? '',
								'value' => $entry['value'] ?? null,
							),
							is_array( $item['variation'] ?? null ) ? $item['variation'] : array()
						),
						$base_product
					)
				)
			);
		} else {
			$cart_item = null;
		}

		return array(
			'baseProduct'      => $base_product,
			'productVariation' => $product_variation,
			'product'          => $product_variation ?? $base_product,
			'cartItem'         => $cart_item,
		);
	}

	/**
	 * Whether the parent's variation summary gives each of the variation's attributes a value, leaving none as "any".
	 *
	 * @param mixed $base_product The parent product.
	 * @param mixed $variation_id The variation id.
	 * @return bool False when the parent or its summary of the variation is not loaded.
	 */
	private static function leaves_no_attribute_as_any( $base_product, $variation_id ): bool {
		foreach ( self::field( $base_product, 'variations' ) ?? array() as $summary ) {
			if ( self::field( $summary, 'id' ) !== $variation_id ) {
				continue;
			}

			foreach ( self::field( $summary, 'attributes' ) ?? array() as $attribute ) {
				if ( null === self::field( $attribute, 'value' ) ) {
					return false;
				}
			}

			return true;
		}

		return false;
	}

	/**
	 * The first cart line the predicate accepts.
	 *
	 * @param callable $predicate Receives each cart line.
	 * @return array|null The cart line, or null when none is accepted.
	 */
	private static function find_cart_line( callable $predicate ): ?array {
		$items = self::get_state()['cart']['items'] ?? array();

		foreach ( is_array( $items ) ? $items : array() as $item ) {
			if ( is_array( $item ) && $predicate( $item ) ) {
				return $item;
			}
		}

		return null;
	}

	/**
	 * Whether the selection gives each attribute the term the entry gives it. An entry with a null value (an
	 * "any" attribute) matches any value the selection gives it.
	 *
	 * @param array|null $selection    The selection: `attribute` and `value` pairs.
	 * @param iterable   $entries      The entries: `name` and `value` pairs, as arrays or objects.
	 * @param array|null $base_product The product whose attribute terms map term names to slugs.
	 * @return bool
	 */
	private static function selection_matches_entries( ?array $selection, iterable $entries, ?array $base_product ): bool {
		foreach ( $entries as $entry ) {
			$name     = (string) self::field( $entry, 'name' );
			$selected = null;

			foreach ( $selection ?? array() as $candidate ) {
				if ( self::attribute_names_match( (string) ( $candidate['attribute'] ?? '' ), $name ) ) {
					$selected = $candidate;
					break;
				}
			}

			if ( null === $selected ) {
				return false;
			}

			if ( null !== self::field( $entry, 'value' ) && ! self::values_match( $name, self::field( $entry, 'value' ), $selected['value'] ?? null, $base_product ) ) {
				return false;
			}
		}

		return true;
	}

	/**
	 * Whether two selections give the same terms to the same attributes.
	 *
	 * @param array|null $selection    A selection.
	 * @param array|null $other        Another selection.
	 * @param array|null $base_product The product whose attribute terms map term names to slugs.
	 * @return bool
	 */
	private static function selections_match( ?array $selection, ?array $other, ?array $base_product ): bool {
		if ( count( $selection ?? array() ) !== count( $other ?? array() ) ) {
			return false;
		}

		return self::selection_matches_entries(
			$selection,
			array_map(
				static fn( $entry ): array => array(
					'name'  => $entry['attribute'] ?? '',
					'value' => $entry['value'] ?? null,
				),
				$other ?? array()
			),
			$base_product
		);
	}

	/**
	 * Whether two values of an attribute name the same term, by slug or name, per the base product's terms.
	 *
	 * @param string     $attribute_name The attribute name.
	 * @param mixed      $value          A value.
	 * @param mixed      $other          Another value.
	 * @param array|null $base_product   The product whose attribute terms map term names to slugs.
	 * @return bool
	 */
	private static function values_match( string $attribute_name, $value, $other, ?array $base_product ): bool {
		if ( $value === $other ) {
			return true;
		}

		foreach ( self::field( $base_product, 'attributes' ) ?? array() as $attribute ) {
			if ( ! self::attribute_names_match( (string) self::field( $attribute, 'name' ), $attribute_name ) ) {
				continue;
			}

			foreach ( self::field( $attribute, 'terms' ) ?? array() as $term ) {
				if ( self::field( $term, 'slug' ) === $value || self::field( $term, 'name' ) === $value ) {
					return self::field( $term, 'slug' ) === $other || self::field( $term, 'name' ) === $other;
				}
			}

			return false;
		}

		return false;
	}

	/**
	 * Whether two attribute names match, ignoring the `attribute_` and `attribute_pa_` prefixes, hyphens and case.
	 *
	 * @param string $name  An attribute name, as a label or a slug.
	 * @param string $other Another attribute name.
	 * @return bool
	 */
	private static function attribute_names_match( string $name, string $other ): bool {
		$normalize = static fn( string $attribute_name ): string => wc_strtolower(
			str_replace( '-', ' ', (string) preg_replace( '/^attribute_(pa_)?/', '', $attribute_name ) )
		);

		return $normalize( $name ) === $normalize( $other );
	}

	/**
	 * A field of product data, which the Store API gives as an array or an object (variation summaries,
	 * attributes and terms).
	 *
	 * @param mixed  $data The product data.
	 * @param string $key  The field.
	 * @return mixed The field's value, or null when there is none.
	 */
	private static function field( $data, string $key ) {
		if ( is_array( $data ) ) {
			return $data[ $key ] ?? null;
		}

		return is_object( $data ) ? ( $data->$key ?? null ) : null;
	}

	/**
	 * The `woocommerce` state.
	 *
	 * @return array
	 */
	private static function get_state(): array {
		return wp_interactivity_state( self::STORE_NAMESPACE );
	}
}
