/**
 * External dependencies
 */
import {
	test,
	expect,
	enableTestPlugin,
	guestFile,
} from '@woocommerce/e2e-utils';
import type { Page } from '@playwright/test';

/**
 * E2E flows for the `woocommerce` store's product scopes.
 *
 * No block binds product scopes yet, so the `product-scopes` test plugin
 * (`test-plugins/blocks/product-scopes.php`) renders the markup: one section
 * per `woocommerce` context listed in the page's `product-scopes` query
 * parameter, with the scope props bound in directives and buttons that write
 * through `state.productScope`, run the README's add-to-cart call and run its
 * reset. The parameter also lists the records the page seeds.
 */

const V_NECK = { id: 6, path: '/product/v-neck-t-shirt/' };
const HOODIE = { id: 7, path: '/product/hoodie/' };
const BEANIE = { id: 10, path: '/product/beanie/' };

type ScopesConfig = {
	surfaces: Record< string, unknown >[];
	seeds?: Record< string, unknown >;
};

const selection = ( color: string, size?: string ) => [
	{ attribute: 'Color', value: color },
	...( size ? [ { attribute: 'Size', value: size } ] : [] ),
];

const scopesUrl = ( path: string, config: ScopesConfig ) =>
	`${ path }?product-scopes=${ encodeURIComponent( JSON.stringify( config ) ) }`;

const surface = ( page: Page, index: number ) =>
	page.getByTestId( `surface-${ index }` );

/**
 * Types the value in a surface's input and clicks one of its buttons.
 */
const act = async (
	page: Page,
	index: number,
	button: string,
	value: unknown = ''
) => {
	await surface( page, index )
		.getByTestId( 'value' )
		.fill( typeof value === 'string' ? value : JSON.stringify( value ) );
	await surface( page, index ).getByTestId( button ).click();
};

/**
 * Opens the page and waits for the client to hydrate it: the `variation`
 * text is rendered only by the client.
 */
const open = async ( page: Page, url: string ) => {
	await page.goto( url );
	await expect(
		surface( page, 0 ).getByTestId( 'variation' )
	).not.toBeEmpty();
};

/**
 * Navigates client-side, as the Interactivity API router does on a link.
 */
const navigate = async ( page: Page, url: string ) => {
	await page.evaluate(
		`import( '@wordpress/interactivity-router' ).then( ( { actions } ) => actions.navigate( ${ JSON.stringify(
			url
		) } ) )`
	);
};

const records = async ( page: Page ) =>
	JSON.parse( ( await page.getByTestId( 'records' ).textContent() ) ?? '{}' );

/**
 * The text each `data-testid` element of the first surface has in the HTML.
 */
const serverTexts = ( html: string, testIds: string[] ) =>
	Object.fromEntries(
		testIds.map( ( testId ) => [
			testId,
			new RegExp( `data-testid="${ testId }"[^>]*>([^<]*)<` ).exec(
				html
			)?.[ 1 ] ?? null,
		] )
	);

test.describe( 'woocommerce store: product scopes', () => {
	// A guest gets a new, empty cart in each test.
	test.use( { storageState: guestFile } );

	test.beforeEach( async ( { context } ) => {
		await enableTestPlugin( context, 'product-scopes' );
	} );

	test( 'The server renders the values the client resolves, and hydration keeps them', async ( {
		page,
	} ) => {
		await page.goto(
			'/?add-to-cart=22&attribute_pa_color=blue&attribute_pa_size=medium'
		);
		const url = scopesUrl( V_NECK.path, {
			surfaces: [ { scopeName: 'form' } ],
			seeds: {
				form: {
					draftCartItem: {
						id: V_NECK.id,
						variation: selection( 'blue', 'medium' ),
						quantity: 3,
					},
				},
			},
		} );
		const testIds = [
			'product-name',
			'quantity',
			'product-variation',
			'cart-quantity',
			'template-product-id',
		];

		const html = await ( await page.request.get( url ) ).text();
		const fromServer = serverTexts( html, testIds );

		expect( fromServer ).toMatchObject( {
			quantity: '3',
			'product-variation': '22',
			'cart-quantity': '1',
			'template-product-id': String( V_NECK.id ),
		} );
		expect( fromServer[ 'product-name' ] ).toContain( 'V-Neck T-Shirt' );

		await open( page, url );
		for ( const testId of testIds ) {
			await expect( page.getByTestId( testId ).first() ).toHaveText(
				fromServer[ testId ] as string
			);
		}
	} );

	test( 'Scopes with one name share one record, and a scope with no name uses _default', async ( {
		page,
	} ) => {
		await open(
			page,
			scopesUrl( V_NECK.path, {
				surfaces: [
					{ productId: V_NECK.id, scopeName: 'tee' },
					{ productId: V_NECK.id, scopeName: 'tee' },
					{ scopeName: 'tee' },
					{ productId: BEANIE.id },
				],
			} )
		);

		await act( page, 0, 'set-quantity', '2' );
		await expect( surface( page, 1 ).getByTestId( 'quantity' ) ).toHaveText(
			'2'
		);

		await act( page, 1, 'set-variation', selection( 'blue', 'medium' ) );
		for ( const index of [ 0, 2 ] ) {
			await expect(
				surface( page, index ).getByTestId( 'variation' )
			).toHaveText( 'Color=blue,Size=medium' );
			await expect(
				surface( page, index ).getByTestId( 'product-variation' )
			).toHaveText( '22' );
			await expect(
				surface( page, index ).getByTestId( 'quantity' )
			).toHaveText( '2' );
		}

		await act( page, 3, 'set-quantity', '5' );
		expect( await records( page ) ).toEqual( {
			tee: {
				draftCartItem: {
					id: V_NECK.id,
					quantity: 2,
					variation: selection( 'blue', 'medium' ),
				},
			},
			_default: { draftCartItem: { id: BEANIE.id, quantity: 5 } },
		} );
	} );

	test( "The documented add-to-cart call adds the draft, and the paired line follows the cart's quantity", async ( {
		page,
	} ) => {
		await open(
			page,
			scopesUrl( V_NECK.path, {
				surfaces: [ { productId: V_NECK.id, scopeName: 'tee' } ],
			} )
		);
		await act( page, 0, 'set-variation', selection( 'Blue', 'Medium' ) );
		await act( page, 0, 'set-quantity', '2' );
		await act( page, 0, 'set-message', 'Happy birthday!' );

		const request = page.waitForRequest( /wc\/store\/v1\/batch/ );
		await act( page, 0, 'add-to-cart' );
		const body = ( await request ).postData() ?? '';

		await expect(
			surface( page, 0 ).getByTestId( 'cart-quantity' )
		).toHaveText( '2' );
		expect( body ).toContain( '"quantity":2' );
		expect( body ).not.toContain( 'wc-gift-demo/message' );

		await act( page, 0, 'update-line', '4' );
		await expect(
			surface( page, 0 ).getByTestId( 'cart-quantity' )
		).toHaveText( '4' );
	} );

	test( 'Records survive client-side navigation, seeds fill only names without a record, and the template follows the page', async ( {
		page,
	} ) => {
		const pageA = scopesUrl( HOODIE.path, {
			surfaces: [
				{ productId: V_NECK.id, scopeName: 'nav' },
				{
					productId: V_NECK.id,
					scopeName: 'cleared',
					variation: selection( 'blue', 'small' ),
				},
				{
					productId: V_NECK.id,
					scopeName: 'switched',
					variation: selection( 'blue', 'small' ),
				},
				{ scopeName: 'template' },
			],
		} );
		const pageB = scopesUrl( BEANIE.path, {
			surfaces: [
				{ productId: V_NECK.id, scopeName: 'nav' },
				{
					productId: V_NECK.id,
					scopeName: 'cleared',
					variation: selection( 'green', 'small' ),
				},
				{
					productId: V_NECK.id,
					scopeName: 'switched',
					variation: selection( 'green', 'small' ),
				},
				{ scopeName: 'template' },
				{ productId: 11, scopeName: 'fresh' },
			],
			seeds: {
				nav: {
					draftCartItem: {
						id: V_NECK.id,
						variation: selection( 'green', 'small' ),
						quantity: 9,
						'wc-gift-demo/message': 'Seeded',
					},
				},
				cleared: {
					draftCartItem: {
						id: V_NECK.id,
						variation: selection( 'red', 'large' ),
					},
				},
				fresh: { draftCartItem: { id: 11, quantity: 4 } },
			},
		} );
		const noProductPage = scopesUrl( '/shop/', {
			surfaces: [ { scopeName: 'template' } ],
		} );
		const template = page.getByTestId( 'template-product-id' );

		await open( page, pageA );
		await expect( template ).toHaveText( String( HOODIE.id ) );
		await expect(
			surface( page, 3 ).getByTestId( 'product-name' )
		).toHaveText( 'Hoodie' );

		await act( page, 0, 'set-variation', selection( 'blue', 'medium' ) );
		await act( page, 0, 'set-quantity', '3' );
		await act( page, 0, 'set-message', 'Hi' );
		await act( page, 1, 'set-variation', 'null' );
		await act( page, 2, 'set-quantity', '2' );
		await act( page, 2, 'set-product', String( BEANIE.id ) );
		await expect(
			surface( page, 2 ).getByTestId( 'variation' )
		).toHaveText( 'none' );

		await navigate( page, pageB );
		await expect( template ).toHaveText( String( BEANIE.id ) );
		await expect(
			surface( page, 3 ).getByTestId( 'product-name' )
		).toHaveText( 'Beanie' );
		await expect( surface( page, 0 ) ).toContainText(
			/3\s*Color=blue,Size=medium\s*Hi/
		);
		await expect(
			surface( page, 1 ).getByTestId( 'variation' )
		).toHaveText( 'none' );
		await expect(
			surface( page, 2 ).getByTestId( 'variation' )
		).toHaveText( 'none' );
		await expect( surface( page, 2 ).getByTestId( 'quantity' ) ).toHaveText(
			'2'
		);
		await expect( surface( page, 4 ).getByTestId( 'quantity' ) ).toHaveText(
			'4'
		);
		expect( ( await records( page ) ).nav ).toEqual( {
			draftCartItem: {
				id: V_NECK.id,
				variation: selection( 'blue', 'medium' ),
				quantity: 3,
				'wc-gift-demo/message': 'Hi',
			},
		} );

		await navigate( page, noProductPage );
		await expect( template ).toHaveText( '' );

		await page.goBack();
		await expect( template ).toHaveText( String( BEANIE.id ) );
		await page.goBack();
		await expect( template ).toHaveText( String( HOODIE.id ) );
		await expect( surface( page, 0 ).getByTestId( 'quantity' ) ).toHaveText(
			'3'
		);

		await open( page, pageB );
		await expect( surface( page, 0 ) ).toContainText(
			/9\s*Color=green,Size=small\s*Seeded/
		);
		await expect(
			surface( page, 1 ).getByTestId( 'variation' )
		).toHaveText( 'Color=red,Size=large' );
		await expect( surface( page, 2 ).getByTestId( 'quantity' ) ).toHaveText(
			'1'
		);
	} );

	test( 'The documented reset returns a scope to its seeded or declared selection and quantity', async ( {
		page,
	} ) => {
		const seed = {
			draftCartItem: {
				id: V_NECK.id,
				variation: selection( 'green', 'medium' ),
				quantity: 2,
			},
		};
		await open(
			page,
			scopesUrl( V_NECK.path, {
				surfaces: [
					{
						productId: V_NECK.id,
						scopeName: 'seeded',
						variation: selection( 'blue', 'small' ),
					},
					{
						productId: V_NECK.id,
						scopeName: 'declared',
						variation: selection( 'blue', 'small' ),
					},
				],
				seeds: { seeded: seed },
			} )
		);

		for ( const index of [ 0, 1 ] ) {
			await act(
				page,
				index,
				'set-variation',
				selection( 'red', 'large' )
			);
			await act( page, index, 'set-quantity', '5' );
			await act( page, index, 'reset' );
		}

		await expect( surface( page, 0 ) ).toContainText(
			/2\s*Color=green,Size=medium/
		);
		await expect( surface( page, 1 ) ).toContainText(
			/1\s*Color=blue,Size=small/
		);
		expect( await records( page ) ).toEqual( { seeded: seed } );
	} );
} );
