/**
 * Internal dependencies
 */
import type {
	DraftCartItem,
	ProductScope,
	ProductScopeContext,
	ProductScopesState,
} from '../product-scopes';
import type { Store as CartStore } from '../cart/types';
import parity from './product-scopes-parity.json';

type State = ProductScopesState & CartStore[ 'state' ];

const mockStates: Record< string, Record< string, unknown > > = {};
const mockWatchers: ( () => unknown )[] = [];
let mockContext: ProductScopeContext | undefined;
let mockServerState: Record< string, unknown > = {};

jest.mock(
	'@wordpress/interactivity',
	() => ( {
		getContext: jest.fn( () => mockContext ),
		getServerState: jest.fn( () =>
			JSON.parse( JSON.stringify( mockServerState ) )
		),
		watch: jest.fn( ( callback: () => unknown ) => {
			mockWatchers.push( callback );
			callback();
		} ),
		// Each namespace gets one state object, and every `store()` call for it
		// merges its `state` descriptors (getters included) onto that object, as
		// the library does when several modules contribute to the same store.
		store: jest.fn( ( namespace: string, definition ) => {
			mockStates[ namespace ] ??= {};
			if ( definition?.state ) {
				Object.defineProperties(
					mockStates[ namespace ],
					Object.getOwnPropertyDescriptors( definition.state )
				);
			}
			return { state: mockStates[ namespace ] };
		} ),
	} ),
	{ virtual: true }
);

const clone = < T >( value: T ): T => JSON.parse( JSON.stringify( value ) );

const blueMedium = [
	{ attribute: 'Color', value: 'blue' },
	{ attribute: 'Size', value: 'medium' },
];

/**
 * Loads the store against the given server state, as a page load does.
 */
const load = ( serverState: Record< string, unknown > = {} ): State => {
	jest.resetModules();
	Object.keys( mockStates ).forEach( ( key ) => delete mockStates[ key ] );
	mockWatchers.length = 0;
	mockContext = undefined;
	mockServerState = clone( serverState );

	require( '../products' );
	require( '../product-scopes' );

	Object.assign( mockStates[ 'woocommerce/products' ], {
		products: clone( parity.state.products ),
		productVariations: clone( parity.state.productVariations ),
	} );
	mockStates.woocommerce.cart = clone( parity.state.cart );

	return mockStates.woocommerce as unknown as State;
};

/**
 * Replaces the server state with the next page's and reruns the watchers,
 * as client-side navigation does.
 */
const navigate = ( serverState: Record< string, unknown > ) => {
	mockServerState = clone( serverState );
	mockWatchers.forEach( ( callback ) => callback() );
};

/**
 * Reads the scope the given context declares, as a directive inside it does.
 */
const scopeIn = ( state: State, context: ProductScopeContext | undefined ) => {
	mockContext = context;
	return state.productScope;
};

/**
 * The props of a scope, with product data as ids and the cart line as its key.
 */
const summarize = ( scope: ProductScope ) => ( {
	scopeName: scope.scopeName,
	productId: scope.productId,
	variation: scope.variation,
	draftCartItem: { ...scope.draftCartItem },
	baseProduct: scope.baseProduct?.id ?? null,
	productVariation: scope.productVariation?.id ?? null,
	product: scope.product?.id ?? null,
	cartItem: scope.cartItem?.key ?? null,
} );

describe( 'woocommerce store – product scopes', () => {
	describe( 'resolution, with the same expected outputs as the server', () => {
		it.each( parity.cases )( '$name', ( { context, ref, expected } ) => {
			const state = load( {
				template: parity.state.template,
				productScopes: parity.state.productScopes,
			} );

			const scope = ref
				? state.findProductScope( ref as ProductScopeContext )
				: scopeIn( state, context as ProductScopeContext );

			expect( summarize( scope ) ).toEqual( expected );
		} );
	} );

	it( 'exposes the scope members with the props of a scope', () => {
		const state = load();

		expect( state.productScopes ).toEqual( {} );
		expect( state.template ).toEqual( {
			productId: null,
			variation: null,
		} );
		expect( Object.keys( scopeIn( state, { productId: 10 } ) ) ).toEqual( [
			'scopeName',
			'productId',
			'variation',
			'draftCartItem',
			'baseProduct',
			'productVariation',
			'product',
			'cartItem',
		] );
		expect(
			Object.keys( state.findProductScope( { productId: 10 } ) )
		).toHaveLength( 8 );
	} );

	it( 'shares one record between the scopes with one name, and uses _default for a scope with none', () => {
		const state = load();
		const first = scopeIn( state, { productId: 10, scopeName: 'beanie' } );
		const second = scopeIn( state, { productId: 10, scopeName: 'beanie' } );
		const unnamed = scopeIn( state, { productId: 11 } );

		first.draftCartItem.quantity = 3;
		unnamed.draftCartItem.quantity = 2;

		expect( second.draftCartItem.quantity ).toBe( 3 );
		expect( state.productScopes ).toEqual( {
			beanie: { draftCartItem: { id: 10, quantity: 3 } },
			_default: { draftCartItem: { id: 11, quantity: 2 } },
		} );
	} );

	it( 'creates a record that keeps the declared selection on the first write, and updates every surface with a later selection', () => {
		const state = load( { template: { productId: 6, variation: null } } );
		const form = { productId: 6, scopeName: 'form', variation: blueMedium };
		const bar = { productId: 6, scopeName: 'form' };
		const templateSurface = { scopeName: 'form' };

		scopeIn( state, form ).draftCartItem.quantity = 2;

		expect( state.productScopes.form.draftCartItem ).toEqual( {
			id: 6,
			variation: blueMedium,
			quantity: 2,
		} );

		const small = [
			{ attribute: 'Color', value: 'Blue' },
			{ attribute: 'Size', value: 'Small' },
		];
		scopeIn( state, bar ).variation = small;

		for ( const surface of [
			scopeIn( state, form ),
			scopeIn( state, templateSurface ),
			state.findProductScope( { scopeName: 'form' } ),
		] ) {
			expect( surface.variation ).toEqual( small );
			expect( surface.productVariation?.id ).toBe( 22 );
			expect( surface.draftCartItem.quantity ).toBe( 2 );
		}
		expect( bar.variation ).toEqual( small );
	} );

	it( 'writes the product and selection to the record and the context, under either name', () => {
		const state = load();
		const context: ProductScopeContext = {
			productId: 6,
			scopeName: 'form',
		};
		const scope = scopeIn( state, context );

		scope.draftCartItem.variation = blueMedium;
		expect( context.variation ).toEqual( blueMedium );
		expect( state.productScopes.form.draftCartItem.variation ).toEqual(
			blueMedium
		);

		scope.variation = null;
		expect( scope.variation ).toBeNull();
		expect( context.variation ).toBeNull();
		expect( state.productScopes.form.draftCartItem ).toEqual( { id: 6 } );

		scope.draftCartItem.id = 7;
		expect( context.productId ).toBe( 7 );
		expect( scope.productId ).toBe( 7 );
	} );

	it( 'clears the selection and keeps the quantity and extension props when the product changes', () => {
		const state = load();
		const context: ProductScopeContext = {
			productId: 6,
			scopeName: 'picker',
			variation: blueMedium,
		};
		const scope = scopeIn( state, context );
		scope.draftCartItem.quantity = 3;
		scope.draftCartItem[ 'wc-gift-demo/message' ] = 'Happy birthday!';

		scope.productId = 11;

		expect( scope.variation ).toBeNull();
		expect( context ).toEqual( {
			productId: 11,
			scopeName: 'picker',
			variation: null,
		} );
		expect( state.productScopes.picker ).toEqual( {
			draftCartItem: {
				id: 11,
				quantity: 3,
				'wc-gift-demo/message': 'Happy birthday!',
			},
		} );
		expect( scope.draftCartItem[ 'wc-gift-demo/message' ] ).toBe(
			'Happy birthday!'
		);
	} );

	it( 'reads the declared context again after the record is deleted, and an assigned record after it is assigned', () => {
		const state = load();
		const context: ProductScopeContext = {
			productId: 6,
			scopeName: 'form',
		};
		const sibling = { productId: 6, scopeName: 'form' };
		const scope = scopeIn( state, context );
		scope.variation = blueMedium;
		scope.draftCartItem.quantity = 4;

		delete state.productScopes.form;

		expect( scope.variation ).toEqual( blueMedium );
		expect( scope.draftCartItem.quantity ).toBe( 1 );
		expect( scopeIn( state, sibling ).variation ).toBeNull();

		state.productScopes.form = {
			draftCartItem: { id: 11, quantity: 5 },
		};

		expect( summarize( scopeIn( state, sibling ) ) ).toMatchObject( {
			productId: 11,
			variation: null,
			draftCartItem: { id: 11, quantity: 5 },
			product: 11,
			cartItem: 'cap',
		} );
	} );

	it( 'reports only the draft props it holds as its own, and reads quantity 1 once it is deleted', () => {
		const state = load();
		const { draftCartItem } = scopeIn( state, {
			productId: 10,
			scopeName: 'beanie',
		} );
		draftCartItem.quantity = 3;

		expect( Object.hasOwn( draftCartItem, 'quantity' ) ).toBe( true );
		expect( Object.hasOwn( draftCartItem, 'wc-gift-demo/message' ) ).toBe(
			false
		);

		delete ( draftCartItem as Partial< DraftCartItem > ).quantity;

		expect( draftCartItem.quantity ).toBe( 1 );
		expect( state.productScopes.beanie ).toEqual( {
			draftCartItem: { id: 10 },
		} );
	} );

	it( 'does not write through a ref without a scopeName', () => {
		const state = load();
		const ref = { productId: 10 };
		const scope = state.findProductScope( ref );

		expect( () => {
			scope.productId = 11;
		} ).toThrow( TypeError );
		expect( () => {
			scope.draftCartItem.quantity = 2;
		} ).toThrow( TypeError );
		expect( state.productScopes ).toEqual( {} );
		expect( ref ).toEqual( { productId: 10 } );
	} );

	it( 'follows the cart as it changes', () => {
		const state = load();
		const scope = scopeIn( state, { productId: 11 } );
		expect( scope.cartItem?.quantity ).toBe( 2 );

		state.cart.items = state.cart.items.map( ( item ) =>
			item.key === 'cap' ? { ...item, quantity: 5 } : item
		);

		expect( scope.cartItem?.quantity ).toBe( 5 );
	} );

	it( 'reads the template of the page navigated to', () => {
		const state = load( { template: { productId: 7, variation: null } } );
		expect( state.template.productId ).toBe( 7 );

		navigate( { template: { productId: 10, variation: null } } );
		expect( state.template.productId ).toBe( 10 );

		navigate( {} );
		expect( state.template ).toEqual( {
			productId: null,
			variation: null,
		} );
	} );

	it( 'adopts a seed only at a name the client holds no record for, and keeps records across navigation', () => {
		const state = load( {
			productScopes: { form: { draftCartItem: { id: 6, quantity: 2 } } },
		} );
		expect( state.productScopes.form.draftCartItem ).toEqual( {
			id: 6,
			quantity: 2,
		} );

		const scope = scopeIn( state, { productId: 6, scopeName: 'form' } );
		scope.draftCartItem.quantity = 3;
		scope.variation = null;
		scopeIn( state, { productId: 10, scopeName: 'other' } ).productId = 10;

		navigate( {
			productScopes: {
				form: {
					draftCartItem: {
						id: 6,
						variation: blueMedium,
						quantity: 9,
						'wc-gift-demo/message': 'Seeded',
					},
				},
				fresh: { draftCartItem: { id: 11, quantity: 4 } },
			},
		} );

		expect( state.productScopes ).toEqual( {
			form: { draftCartItem: { id: 6, quantity: 3 } },
			other: { draftCartItem: { id: 10 } },
			fresh: { draftCartItem: { id: 11, quantity: 4 } },
		} );
		expect(
			scopeIn( state, {
				productId: 6,
				scopeName: 'form',
				variation: blueMedium,
			} ).variation
		).toBeNull();
	} );

	it( 'adopts seeds named 0, 1, …, which the server serializes as a list', () => {
		const state = load( {
			productScopes: [
				{ draftCartItem: { id: 6, quantity: 2 } },
				{ draftCartItem: { id: 10 } },
			],
		} );

		expect(
			scopeIn( state, { productId: 6, scopeName: '0' } ).draftCartItem
				.quantity
		).toBe( 2 );
		expect( Object.keys( state.productScopes ) ).toEqual( [ '0', '1' ] );
	} );

	it( 'adopts a seed again on a later page after its record is deleted', () => {
		const seeded = {
			productScopes: { form: { draftCartItem: { id: 6, quantity: 2 } } },
		};
		const state = load( seeded );
		delete state.productScopes.form;

		navigate( seeded );

		expect( state.productScopes.form.draftCartItem.quantity ).toBe( 2 );
	} );
} );
