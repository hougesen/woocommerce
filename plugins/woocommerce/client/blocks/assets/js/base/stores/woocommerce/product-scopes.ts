/**
 * External dependencies
 */
import {
	getContext,
	getServerState,
	store,
	// eslint-disable-next-line import/named -- WordPress 7.0's runtime exports it; the pinned package doesn't (see the declaration below).
	watch,
} from '@wordpress/interactivity';
import type { CartItem, ProductResponseItem } from '@woocommerce/types';

/**
 * Internal dependencies
 */
import { attributeNamesMatch } from '../../utils/variations/attribute-matching';
import type { SelectedAttributes } from './types';
import type { ProductDataState } from './products';
import type { OptimisticCartItem, Store as CartStore } from './cart/types';

declare module '@wordpress/interactivity' {
	/**
	 * Runs `callback` now, and again whenever a store value it read changes.
	 * Exported by WordPress 7.0's `@wordpress/interactivity` script module.
	 *
	 * @return A function that stops watching.
	 */
	export function watch( callback: () => unknown ): () => void;
}

/**
 * A scope's selected attributes. Each value names a term by its slug
 * (`blue`) or by its name (`Blue`).
 */
export type ScopeSelection = SelectedAttributes[];

/**
 * The item as it would be posted to the cart: `id`, `variation`, `quantity`
 * and any extension props, such as `'wc-gift-demo/message'`.
 */
export type DraftCartItem = {
	id: number | null;
	variation?: ScopeSelection | null;
	/** What the shopper set, or 1 until then. */
	quantity: number;
	[ extensionProp: string ]: unknown;
};

/**
 * A scope's unsaved input, held in `state.productScopes` at its scope name.
 * A seeded record's `draftCartItem` carries `id`.
 */
export type ProductScopeRecord = { draftCartItem: Partial< DraftCartItem > };

/**
 * The `woocommerce` context props that declare a scope. A
 * `findProductScope` ref has the same shape, with `productId` or
 * `cartItemKey`.
 */
export type ProductScopeContext = {
	productId?: number | null;
	variation?: ScopeSelection | null;
	scopeName?: string | null;
	cartItemKey?: string | null;
};

/**
 * The product a scope addresses, its data, its cart line and its unsaved
 * input. `productId`, `variation` and `draftCartItem` are writable.
 */
export type ProductScope = {
	/** Where its record sits in `state.productScopes`, or `null` for a `findProductScope` ref without a `scopeName` that matches no single record. */
	readonly scopeName: string | null;
	productId: number | null;
	variation: ScopeSelection | null;
	draftCartItem: DraftCartItem;
	readonly baseProduct: ProductResponseItem | null;
	readonly productVariation: ProductResponseItem | null;
	readonly product: ProductResponseItem | null;
	readonly cartItem: CartItem | OptimisticCartItem | null;
};

/**
 * The product the page renders, or none.
 */
export type ProductScopeTemplate = {
	readonly productId: number | null;
	readonly variation: ScopeSelection | null;
};

/**
 * Product scopes in the `woocommerce` store.
 */
export type ProductScopesState = {
	/** Every scope's record, by scope name. Kept across client-side navigation. */
	productScopes: Record< string, ProductScopeRecord >;
	/** The scope the `woocommerce` context around the element declares. */
	readonly productScope: ProductScope;
	/** The scope a ref declares, for a product the surrounding markup does not declare. */
	findProductScope: ( ref: ProductScopeContext ) => ProductScope;
	readonly template: ProductScopeTemplate;
};

const DEFAULT_SCOPE_NAME = '_default';

// Stores are locked to prevent 3PD usage until the API is stable.
const universalLock =
	'I acknowledge that using a private store means my plugin will inevitably break on the next store release.';

type ScopeIdentity = {
	productId: number | null;
	variation: ScopeSelection | null;
};

type ScopeSource = {
	/** The scope name, or `null` when the scope has no record to address. */
	scopeName: () => string | null;
	record: () => ProductScopeRecord | undefined;
	/** The context or ref the scope is declared by. */
	declared: () => ProductScopeContext | undefined;
	/** The identity when there is no record. */
	identity: () => ScopeIdentity;
	writable: boolean;
};

// The records live in their own store, where no page's server state is ever
// merged, so a record the client holds never gains fields from a seed.
const { state: recordsState } = store(
	'woocommerce/product-scopes',
	{ state: { records: {} as Record< string, ProductScopeRecord > } },
	{ lock: true }
);

const { state } = store< {
	state: ProductScopesState & ProductDataState & CartStore[ 'state' ];
} >( 'woocommerce', {}, { lock: universalLock } );

const isPlainObject = ( value: unknown ): value is Record< string, unknown > =>
	typeof value === 'object' && value !== null && ! Array.isArray( value );

const copySelection = (
	selection: ScopeSelection | null | undefined
): ScopeSelection | null =>
	Array.isArray( selection )
		? selection.map( ( { attribute, value } ) => ( { attribute, value } ) )
		: null;

/**
 * Whether two values of an attribute name the same term, by slug or name,
 * per the base product's terms for that attribute.
 */
const valuesMatch = (
	attributeName: string,
	value: string | null | undefined,
	other: string | null | undefined,
	baseProduct: ProductResponseItem | null
): boolean => {
	if ( value === other ) {
		return true;
	}
	const term = baseProduct?.attributes
		?.find( ( attribute ) =>
			attributeNamesMatch( attribute.name, attributeName )
		)
		?.terms?.find( ( { slug, name } ) => slug === value || name === value );
	return !! term && ( term.slug === other || term.name === other );
};

/**
 * Whether the selection gives each attribute the term the entry gives it.
 * An entry with a `null` value (an "any" attribute) matches any value the
 * selection gives it.
 */
const selectionMatchesEntries = (
	selection: ScopeSelection | null,
	entries: { name: string; value: string | null }[],
	baseProduct: ProductResponseItem | null
): boolean =>
	entries.every( ( entry ) => {
		const selected = selection?.find( ( { attribute } ) =>
			attributeNamesMatch( attribute, entry.name )
		);
		return (
			!! selected &&
			( entry.value === null ||
				valuesMatch(
					entry.name,
					entry.value,
					selected.value,
					baseProduct
				) )
		);
	} );

const selectionsMatch = (
	selection: ScopeSelection | null,
	other: ScopeSelection | null,
	baseProduct: ProductResponseItem | null
): boolean =>
	( selection?.length ?? 0 ) === ( other?.length ?? 0 ) &&
	selectionMatchesEntries(
		selection,
		( other ?? [] ).map( ( { attribute, value } ) => ( {
			name: attribute,
			value,
		} ) ),
		baseProduct
	);

/**
 * The product data and cart line of a product and selection, from what the
 * page has loaded and the cart.
 */
const resolveProductData = (
	{ productId, variation }: ScopeIdentity,
	cartItemKey: string | null | undefined
) => {
	let baseProduct: ProductResponseItem | null = null;
	let productVariation: ProductResponseItem | null = null;
	let pairedId = productId;
	// Whether every line holding the paired id holds the same attribute
	// values, so a line pairs without a selection to match.
	let pairsAnyLine = false;

	if ( productId !== null ) {
		const ownVariation = state.productVariations?.[ productId ];
		if ( ownVariation ) {
			baseProduct = state.products?.[ ownVariation.parent ] ?? null;
			productVariation = ownVariation;
			pairsAnyLine =
				! variation?.length &&
				!! baseProduct?.variations
					?.find( ( summary ) => summary.id === productId )
					?.attributes.every( ( { value } ) => value !== null );
		} else {
			baseProduct = state.products?.[ productId ] ?? null;
			const matched =
				baseProduct?.type === 'variable' && variation
					? baseProduct.variations?.find( ( summary ) =>
							selectionMatchesEntries(
								variation,
								summary.attributes,
								baseProduct
							)
						)
					: undefined;
			if ( matched ) {
				pairedId = matched.id;
				productVariation =
					state.productVariations?.[ matched.id ] ?? null;
			}
		}
	}

	const items = state.cart?.items ?? [];
	let cartItem: CartItem | OptimisticCartItem | null = null;
	if ( cartItemKey ) {
		cartItem = items.find( ( { key } ) => key === cartItemKey ) ?? null;
	} else if ( pairedId !== null ) {
		cartItem =
			items.find(
				( item ) =>
					item.id === pairedId &&
					( ! ( 'type' in item ) ||
						item.type !== 'variation' ||
						pairsAnyLine ||
						selectionMatchesEntries(
							variation,
							( item.variation ?? [] ).map(
								( { attribute, value } ) => ( {
									name: attribute,
									value,
								} )
							),
							baseProduct
						) )
			) ?? null;
	}

	return {
		baseProduct,
		productVariation,
		product: productVariation ?? baseProduct,
		cartItem,
	};
};

/**
 * The identity a context or ref declares: its own product and selection, or
 * the template's when it declares no product.
 */
const declaredIdentity = (
	declared: ProductScopeContext | undefined
): ScopeIdentity => {
	if ( ( declared?.productId ?? null ) !== null ) {
		return {
			productId: declared?.productId ?? null,
			variation: declared?.variation ?? null,
		};
	}
	return {
		productId: state.template.productId,
		variation: state.template.variation,
	};
};

/**
 * Builds the getters and setters of a scope over its source.
 */
const createProductScope = ( source: ScopeSource ): ProductScope => {
	const identity = (): ScopeIdentity => {
		const record = source.record();
		return record
			? {
					productId: record.draftCartItem?.id ?? null,
					variation: record.draftCartItem?.variation ?? null,
				}
			: source.identity();
	};

	// The first write creates the record, with the scope's current product
	// and selection, so a preselected scope keeps its selection.
	const ensureRecord = (): ProductScopeRecord => {
		const scopeName = source.scopeName() as string;
		if ( ! recordsState.records[ scopeName ] ) {
			const { productId, variation } = identity();
			recordsState.records[ scopeName ] = {
				draftCartItem: variation
					? { id: productId, variation: copySelection( variation ) }
					: { id: productId },
			};
		}
		return recordsState.records[ scopeName ];
	};

	const setVariation = ( variation: ScopeSelection | null ) => {
		const { draftCartItem } = ensureRecord();
		if ( variation ) {
			draftCartItem.variation = copySelection( variation );
		} else {
			delete draftCartItem.variation;
		}
		const declared = source.declared();
		if ( declared ) {
			declared.variation = copySelection( variation );
		}
	};

	const setProductId = ( productId: number | null ) => {
		const isNewProduct = identity().productId !== productId;
		ensureRecord().draftCartItem.id = productId;
		const declared = source.declared();
		if ( declared ) {
			declared.productId = productId;
		}
		if ( isNewProduct ) {
			setVariation( null );
		}
	};

	// Props the draft always has: deleting `quantity` makes it read 1 again,
	// and the product and selection are cleared by writing `null` instead.
	const alwaysPresentKeys = [ 'id', 'variation', 'quantity' ];
	const hasDraftKey = ( key: string | symbol ): boolean =>
		alwaysPresentKeys.includes( key as string ) ||
		key in ( source.record()?.draftCartItem ?? {} );
	const readDraft = ( key: string ): unknown => {
		if ( key === 'id' ) {
			return identity().productId;
		}
		if ( key === 'variation' ) {
			return identity().variation;
		}
		const draft = source.record()?.draftCartItem;
		return key === 'quantity' ? ( draft?.quantity ?? 1 ) : draft?.[ key ];
	};

	const draftCartItem = new Proxy( {} as DraftCartItem, {
		get: ( _target, key ) =>
			typeof key === 'string' ? readDraft( key ) : undefined,
		set: ( _target, key, value ) => {
			if ( ! source.writable || typeof key !== 'string' ) {
				return false;
			}
			if ( key === 'id' ) {
				setProductId( value );
			} else if ( key === 'variation' ) {
				setVariation( value );
			} else {
				ensureRecord().draftCartItem[ key ] = value;
			}
			return true;
		},
		deleteProperty: ( _target, key ) => {
			if ( ! source.writable || key === 'id' || key === 'variation' ) {
				return false;
			}
			const draft = source.record()?.draftCartItem;
			if ( draft ) {
				delete draft[ key as string ];
			}
			return true;
		},
		ownKeys: () => [
			...new Set( [
				...alwaysPresentKeys,
				...Object.keys( source.record()?.draftCartItem ?? {} ),
			] ),
		],
		has: ( _target, key ) => hasDraftKey( key ),
		getOwnPropertyDescriptor: ( _target, key ) =>
			typeof key === 'string' && hasDraftKey( key )
				? {
						configurable: true,
						enumerable: true,
						writable: source.writable,
						value: readDraft( key ),
					}
				: undefined,
	} );

	const productData = () =>
		resolveProductData( identity(), source.declared()?.cartItemKey );

	// A scope without a writable source has getters only, so a write throws.
	const writable = < T >( setter: ( value: T ) => void ) =>
		source.writable ? setter : undefined;

	return Object.defineProperties( {} as ProductScope, {
		scopeName: { get: () => source.scopeName(), enumerable: true },
		productId: {
			get: () => identity().productId,
			set: writable( setProductId ),
			enumerable: true,
		},
		variation: {
			get: () => identity().variation,
			set: writable( setVariation ),
			enumerable: true,
		},
		draftCartItem: { get: () => draftCartItem, enumerable: true },
		baseProduct: {
			get: () => productData().baseProduct,
			enumerable: true,
		},
		productVariation: {
			get: () => productData().productVariation,
			enumerable: true,
		},
		product: { get: () => productData().product, enumerable: true },
		cartItem: { get: () => productData().cartItem, enumerable: true },
	} );
};

/**
 * A scope that reads and writes the record at the name its context or ref
 * declares, or `_default`.
 */
const createNamedProductScope = (
	declared: () => ProductScopeContext | undefined
): ProductScope => {
	const scopeName = () => declared()?.scopeName ?? DEFAULT_SCOPE_NAME;
	return createProductScope( {
		scopeName,
		record: () => recordsState.records[ scopeName() ],
		declared,
		identity: () => declaredIdentity( declared() ),
		writable: true,
	} );
};

/**
 * A read-only scope for a ref without a `scopeName`. Its draft is the one
 * record for the ref's product, and selection when the ref gives one.
 */
const createRefProductScope = ( ref: ProductScopeContext ): ProductScope => {
	const match = (): [ string, ProductScopeRecord ] | null => {
		const productId = ref.productId ?? null;
		if ( productId === null ) {
			return null;
		}
		const baseProduct = resolveProductData(
			{ productId, variation: null },
			null
		).baseProduct;
		const matches = Object.entries( recordsState.records ).filter(
			( [ , record ] ) =>
				record?.draftCartItem?.id === productId &&
				( ! ref.variation?.length ||
					selectionsMatch(
						record.draftCartItem.variation ?? null,
						ref.variation,
						baseProduct
					) )
		);
		return matches.length === 1 ? matches[ 0 ] : null;
	};

	const lineIdentity = (): ScopeIdentity | null => {
		const line = ref.cartItemKey
			? state.cart?.items?.find( ( { key } ) => key === ref.cartItemKey )
			: undefined;
		return line
			? {
					productId: line.id,
					variation: copySelection( line.variation ),
				}
			: null;
	};

	return createProductScope( {
		scopeName: () => match()?.[ 0 ] ?? null,
		record: () => match()?.[ 1 ],
		declared: () => ref,
		identity: () =>
			( ref.productId ?? null ) === null
				? ( lineIdentity() ?? declaredIdentity( ref ) )
				: declaredIdentity( ref ),
		writable: false,
	} );
};

store< { state: ProductScopesState } >(
	'woocommerce',
	{
		state: {
			get productScopes() {
				return recordsState.records;
			},
			get productScope() {
				const context = getContext< ProductScopeContext | undefined >(
					'woocommerce'
				);
				return createNamedProductScope( () => context );
			},
			findProductScope( ref: ProductScopeContext ) {
				return ( ref?.scopeName ?? null ) !== null
					? createNamedProductScope( () => ref )
					: createRefProductScope( ref ?? {} );
			},
			get template() {
				const template = getServerState( 'woocommerce' )?.template as
					Partial< ProductScopeTemplate > | undefined;
				return Object.freeze( {
					productId: template?.productId ?? null,
					variation: template?.variation ?? null,
				} );
			},
		},
	},
	{ lock: universalLock }
);

// Adopts the seeds of each page, on load and after each client-side
// navigation, at the names the client holds no record for. PHP serializes
// seeds named 0, 1, … as a list, whose indexes are their names.
watch( () => {
	const seeds = getServerState( 'woocommerce' )?.productScopes;
	if ( typeof seeds !== 'object' || seeds === null ) {
		return;
	}
	Object.entries( seeds ).forEach( ( [ scopeName, seed ] ) => {
		if (
			! ( scopeName in recordsState.records ) &&
			isPlainObject( seed )
		) {
			recordsState.records[ scopeName ] = seed as ProductScopeRecord;
		}
	} );
} );
