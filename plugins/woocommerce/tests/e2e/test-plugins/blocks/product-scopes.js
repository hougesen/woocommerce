/**
 * Drives the woocommerce store's product scopes from the markup that
 * product-scopes.php renders. Each action reads its value from the input of
 * the surface it was clicked in.
 */
import {
	store,
	getElement,
	getServerContext,
	getServerState,
} from '@wordpress/interactivity';

const lock =
	'I acknowledge that using a private store means my plugin will inevitably break on the next store release.';

const { state, actions } = store( 'woocommerce', {}, { lock } );

const inputValue = () =>
	getElement().ref.closest( 'section' ).querySelector( 'input' ).value;

store( 'woocommerce-blocks-test-product-scopes', {
	state: {
		get variation() {
			const variation = state.productScope.variation;
			return variation
				? variation
						.map(
							( { attribute, value } ) =>
								`${ attribute }=${ value }`
						)
						.join( ',' )
				: 'none';
		},
		get message() {
			return (
				state.productScope.draftCartItem[ 'wc-gift-demo/message' ] ?? ''
			);
		},
		get records() {
			return JSON.stringify( state.productScopes );
		},
	},
	actions: {
		setQuantity() {
			state.productScope.draftCartItem.quantity = Number( inputValue() );
		},
		setVariation() {
			state.productScope.variation = JSON.parse( inputValue() );
		},
		setProductId() {
			state.productScope.productId = Number( inputValue() );
		},
		setMessage() {
			state.productScope.draftCartItem[ 'wc-gift-demo/message' ] =
				inputValue();
		},
		// The add-to-cart call the store's README documents.
		*addDraftToCart() {
			const { id, quantity, variation } =
				state.productScope.draftCartItem;
			yield actions.addCartItem( {
				id,
				quantity,
				variation: variation ?? undefined,
			} );
		},
		*updateLine() {
			yield actions.updateCartItem( {
				key: state.productScope.cartItem.key,
				quantity: Number( inputValue() ),
			} );
		},
		// The reset the store's README documents.
		reset() {
			const { scopeName } = state.productScope;
			const declared = getServerContext( 'woocommerce' );
			const seed =
				getServerState( 'woocommerce' ).productScopes?.[ scopeName ];

			state.productScope.productId = declared?.productId ?? null;
			state.productScope.variation = declared?.variation ?? null;

			if ( seed ) {
				state.productScopes[ scopeName ] = seed;
			} else {
				delete state.productScopes[ scopeName ];
			}
		},
	},
} );
