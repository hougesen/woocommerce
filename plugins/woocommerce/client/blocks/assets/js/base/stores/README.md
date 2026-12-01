# WooCommerce Interactivity API stores

This folder contains the Interactivity API (iAPI) stores that WooCommerce blocks use on the frontend. All stores here are **locked** (`lock: true`) and private by design — they are not intended for third-party extension, and removing or changing their state is **not** a breaking change. See the "Interactivity API Stores" section in `client/blocks/CLAUDE.md` and the [WordPress Private Stores reference](https://developer.wordpress.org/block-editor/reference-guides/interactivity-api/api-reference#private-stores).

Stores in this folder:

-   [`woocommerce/products`](#woocommerceproducts-store) — server-populated cache of product and variation data in Store API format.
-   [`woocommerce`](#woocommerce-store) — loaded from the `@woocommerce/stores/woocommerce` script module; the product and variation data of `woocommerce/products`, read-only, product scopes, and cart state and actions (with mutation batching for performance). `addCartItem` resolves with a structured per-call outcome (`AddCartItemOutcome`) instead of `void`, and the store's cross-cutting side effects (sync event, legacy event, screen-reader announcement) fire exactly once per batch cycle, not once per request — see below.

---

## `woocommerce/products` store

A locked, server-populated iAPI store that exposes WooCommerce products and variations in Store API format (`ProductResponseItem`) to interactive blocks. PHP loaders populate the raw data during render; JS and PHP derived getters expose the "current" product for the surrounding context so that directives like `data-wp-text="state.productInContext.sku"` resolve correctly on both the server (SSR) and the client.

**Source files:**

-   JS: `plugins/woocommerce/client/blocks/assets/js/base/stores/products.ts`
-   PHP: `plugins/woocommerce/src/Blocks/SharedStores/ProductsStore.php`
-   PHP procedural wrappers: `plugins/woocommerce/includes/wc-interactivity-api-functions.php`
-   Behavioral tests: `plugins/woocommerce/client/blocks/assets/js/base/stores/test/products.test.ts`

### When to use it

Use this store when an interactive block needs to read product fields (price, SKU, stock, attributes, …) inside a directive, and the surrounding markup implies a single "current" product — a single product page, a product in a product-collection loop, a grouped-product child, a variation inside a variable product, etc.

### Architecture at a glance

```text
PHP                                                  Client
┌───────────────────────────────────┐               ┌───────────────────────────────────┐
│ ProductsStore::load_product()     │               │ store<ProductsStore>(             │
│ ProductsStore::load_variations()  │  populates    │   'woocommerce/products'          │
│ ProductsStore::load_purchasable_  │──────────────▶│ )                                 │
│   child_products()                │               │                                   │
└────────────┬──────────────────────┘               │ state.products                    │
             │                                      │ state.productVariations           │
             ▼                                      │                                   │
   wp_interactivity_state(                          │ Derived getters:                  │
     'woocommerce/products',                        │ • state.mainProductInContext      │
     [ 'products' => ..., ... ]                     │ • state.productVariationInContext │
   )                                                │ • state.productInContext          │
                                                    └─────────────────┬─────────────────┘
                                                                 │
 Selection (one of):                                             ▼
 • Global: wp_interactivity_state(..., [        Directives bound in markup:
     'productId' => N, 'variationId' => null   data-wp-interactive="woocommerce/products"
   ])                                          data-wp-text="state.productInContext.sku"
 • Local context: data-wp-context=
     'woocommerce/products::{"productId":N}'
```

Two planes:

1. **Raw data** — `state.products` and `state.productVariations`, both keyed by ID. Populated from PHP.
2. **Selection** — `state.productId` / `state.variationId` identify the "current" product/variation. Can be set globally via `wp_interactivity_state`, or via local context with `data-wp-context`. **Local context takes precedence over global state.**

Derived getters mirror each other in JS (`products.ts`) and PHP (`ProductsStore::register_getters`) so that directive bindings resolve during SSR as well as on the client.

### State reference

| Property                    | Type                                                          | Origin                    | Notes                                                                                                                                                                                                                         |
| --------------------------- | ------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `products`                  | `Record<number, ProductResponseItem>`                         | Populated from PHP        | Keyed by product ID.                                                                                                                                                                                                          |
| `productVariations`         | `Record<number, ProductResponseItem>`                         | Populated from PHP        | Keyed by variation ID.                                                                                                                                                                                                        |
| `productId`                 | `number`                                                      | Populated / local context | Current product ID.                                                                                                                                                                                                           |
| `variationId`               | `number \| null`                                              | Populated / local context | Current variation ID, or `null`.                                                                                                                                                                                              |
| `mainProductInContext`      | `ProductResponseItem \| null`                                 | Derived                   | The top-level product for the current context. Always the parent product, **never** a variation.                                                                                                                              |
| `productVariationInContext` | `ProductResponseItem \| null`                                 | Derived                   | Currently selected variation, or `null` for simple/grouped/non-selected.                                                                                                                                                      |
| `productInContext`          | `ProductResponseItem \| null`                                 | Derived                   | `productVariationInContext ?? mainProductInContext`. Bind to this in the common case.                                                                                                                                         |
| `findProduct`               | `({ id, selectedAttributes }) => ProductResponseItem \| null` | Function                  | If `id` is a variation ID, returns it directly. For variable products with `selectedAttributes`, resolves to the matching variation. For any other product type (simple, grouped, external, etc.), returns the product as-is. |

### Populating state (PHP)

All loaders require a consent statement (they are experimental APIs). The literal to pass is:

```php
'I acknowledge that using experimental APIs means my theme or plugin will inevitably break in the next version of WooCommerce'
```

Loaders are idempotent — calling them multiple times for the same ID (or the same variation parent) is cheap.

#### Load a single product

Use `wc_interactivity_api_load_product( $consent, $product_id )`.

From `SingleProduct` block (`src/Blocks/BlockTypes/SingleProduct.php`):

```php
// Load product into the shared products store.
wc_interactivity_api_load_product(
    'I acknowledge that using experimental APIs means my theme or plugin will inevitably break in the next version of WooCommerce',
    $product->get_id()
);
```

#### Load purchasable child products of a grouped product

Use `wc_interactivity_api_load_purchasable_child_products( $consent, $parent_id )`. This uses the Store API `include[]` filter (not `parent[]`) because grouped-product children are standalone products, not variations. Only products whose `is_purchasable` is `true` are added to state.

#### Load variations of a variable product

Use `wc_interactivity_api_load_variations( $consent, $parent_id )`. This fetches `/wc/store/v1/products?parent[]=<id>&type=variation` and populates `state.productVariations`, keyed by variation ID. Variations for a given parent are only loaded once per request.

### Setting the "current" product

There are two ways to point the store at a specific product. **Local context always wins over global state.** Choose based on how the consuming block is rendered.

#### Globally (template-level)

Set `productId` / `variationId` on the store once for the page. Used when there is exactly one product on the page — e.g. the single product template.

From `SingleProductTemplate.php`:

```php
$product = wc_get_product( $post->ID );
if ( $product ) {
    $consent = 'I acknowledge that using experimental APIs means my theme or plugin will inevitably break in the next version of WooCommerce';

    // Load the product data into the products store so derived
    // state closures can resolve it during server-side rendering.
    ProductsStore::load_product( $consent, $product->get_id() );

    wp_interactivity_state(
        'woocommerce/products',
        array(
            'productId'   => $product->get_id(),
            'variationId' => null,
        )
    );
}
```

#### Local context (block-level)

Set `productId` / `variationId` on a wrapper element via `data-wp-context`. Use this whenever the same block type can appear multiple times on a page for different products (product loops, grouped product children, variations).

Use `wp_interactivity_data_wp_context()` to generate the properly encoded attribute. From `SingleProduct.php`:

```php
wc_interactivity_api_load_product(
    'I acknowledge that using experimental APIs means my theme or plugin will inevitably break in the next version of WooCommerce',
    $product->get_id()
);

$context = array(
    'productId'   => $product->get_id(),
    'variationId' => null,
);

printf(
    '<div data-wp-interactive="woocommerce/single-product" %s>%s</div>',
    wp_interactivity_data_wp_context( $context, 'woocommerce/products' ),
    $content
);
```

The second argument to `wp_interactivity_data_wp_context` (`'woocommerce/products'`) namespaces the context to the `woocommerce/products` store; the JS store's `getContext< ProductContext >( 'woocommerce/products' )` calls read from it.

### Reading product data in a block

Once state is populated and a current product is set, blocks read from it either through directives (SSR + client) or through a JS store reference.

#### From PHP / directives (SSR)

The derived getters are registered on the PHP side via `ProductsStore::register_getters()`, so bindings resolve during server render — no client-side flash during hydration.

From `ProductSKU.php`:

```php
$interactive_attributes = $is_interactive
    ? 'data-wp-interactive="woocommerce/products" data-wp-text="state.productInContext.sku"'
    : '';
```

Any `ProductResponseItem` field except `images` can be bound the same way, e.g. `state.productInContext.price_html`, `state.productInContext.stock_availability.text`, `state.mainProductInContext.name`. The `images` field is temporarily left out of the store's state, on both the server and the client.

#### From JS (client)

Import the store for its side effects and reference it with the `ProductsStore` type.

From `blocks/product-elements-blocks/button/frontend.ts`:

```ts
import { store } from '@wordpress/interactivity';
import '@woocommerce/stores/woocommerce/products';
import type { ProductsStore } from '@woocommerce/stores/woocommerce/products';

// Stores are locked to prevent 3PD usage until the API is stable.
const universalLock =
	'I acknowledge that using a private store means my plugin will inevitably break on the next store release.';

const { state: productsState } = store< ProductsStore >(
	'woocommerce/products',
	{},
	{ lock: universalLock }
);

// Later, in a getter or action:
const product = productsState.productInContext;
if ( ! product ) {
	return;
}
// product.id, product.sku, product.prices.price, ...
```

#### Resolving a variation by attributes

Use `state.findProduct({ id, selectedAttributes })` when you have a product or variation ID. If the ID is a variation, it returns it directly. For variable products with `selectedAttributes`, it resolves to the matching variation. For any other product type (simple, grouped, external, etc.), it returns the product as-is.

From `base/utils/variations/does-cart-item-match-attributes.ts`:

```ts
const { state: productsState } = store< ProductsStore >(
	'woocommerce/products',
	{},
	{ lock: universalLock }
);

const parentProductId = productsState.productVariations[ cartItem.id ]?.parent;
const productAttributes =
	productsState.products[ parentProductId ]?.attributes ?? [];
```

For variable products, `findProduct` returns `null` when no variation matches the given attributes. For simple, grouped, external, or any other non-variable product type, it returns the product itself.

### Patterns and pitfalls

-   **Always load before you bind.** If `wc_interactivity_api_load_product` was never called for the current `productId`, `state.mainProductInContext` resolves to `null` and directive bindings silently render empty.
-   **Prefer `productInContext`** for "whatever is currently being shown". Use `mainProductInContext` / `productVariationInContext` only when the distinction matters (e.g. rendering a variation-specific description vs. the parent title).
-   **`data-wp-context` sets local context.** Use it whenever the same block type can appear multiple times on a page for different products.
-   **Local context beats state.** If a block is wrapped in a `data-wp-context="woocommerce/products::{ ... }"` element, its `productId` / `variationId` override any globally-set values for descendants of that element. See `test/products.test.ts` for the exact precedence rules — notably, a context that has `productId` but no `variationId` key does **not** fall back to the global `variationId`.
-   **Keep the consent string in sync.** The literal string is defined in `ProductsStore::$consent_statement` (PHP) and `universalLock` (JS). They are intentionally different (loaders vs. store lock); copy-paste from this README or the source files.
-   **Do not extend this store from third-party code.** It is `lock: true` and private by design; anything here can change or disappear without notice.

---

## `woocommerce` store

The `woocommerce` Interactivity API store (`base/stores/woocommerce/`) is served as the script module `@woocommerce/stores/woocommerce`, and blocks load it from that id. It holds cart state and actions, with mutation batching for performance, exposes the product data of `woocommerce/products`, and resolves product scopes. This section covers that product data, product scopes, the `addCartItem` outcome contract, and the once-per-cycle cross-cutting side effects below — it is not a write-up of the store's full state shape, its other actions, or the rest of the mutation batcher's internals.

### Product data

`state.products` and `state.productVariations` hold the same products and variations as the [`woocommerce/products` store](#woocommerceproducts-store), keyed by ID, in Store API format (`ProductResponseItem`, without `images`). An ID with no entry reads as `undefined` on the client and `null` on the server. The data is loaded the same way as for `woocommerce/products`, through the `ProductsStore` loaders, and it is read-only: nothing writes product data to the `woocommerce` store.

Read it in directives, on the server and the client:

```html
<div data-wp-interactive="woocommerce">
	<span data-wp-text="state.products.42.name"></span>
</div>
```

From PHP, while directives are processed, index the state by ID:

```php
$state   = wp_interactivity_state( 'woocommerce' );
$product = $state['products'][ $product_id ] ?? null;
```

From JS, with the `ProductDataState` type exported by `@woocommerce/stores/woocommerce`:

```ts
import type { ProductDataState } from '@woocommerce/stores/woocommerce';

const { state } = store< { state: ProductDataState } >(
	'woocommerce',
	{},
	{ lock: universalLock }
);

const product = state.products[ productId ];
```

For now the `woocommerce` store reads this data from `woocommerce/products` instead of holding a copy, so each record is sent to the page once. This has two consequences:

-   On the server, `products` and `productVariations` aren't arrays, so read them by ID only. `is_array()` is false for them, `foreach` finds no entries, and array functions such as `array_key_exists()` don't accept them (a `TypeError` on PHP 8). They exist only once a loader has loaded data in the request.
-   In the serialized interactivity data, `woocommerce` carries them as empty objects. The client reads the data once the `@woocommerce/stores/woocommerce` module loads, so a block that binds it must load that module.

### Product scopes

A product scope is the markup about one product: a product form, a tile in a collection, a row in a grouped product. It declares its product through the `woocommerce` context, and `state.productScope` reads, for the element's context, the product, the variation the selection matches, the cart line, and the shopper's unsaved input. No block reads scopes yet.

**Source files:**

-   JS: `woocommerce/product-scopes.ts`, with its types (`ProductScope`, `ProductScopeContext`, `ProductScopeRecord`, `DraftCartItem`, …) exported by `@woocommerce/stores/woocommerce`
-   PHP: `plugins/woocommerce/src/Blocks/SharedStores/ProductScopes.php`
-   Tests: `woocommerce/test/product-scopes.ts` and `tests/php/src/Blocks/SharedStores/ProductScopesTest.php`, which check both sides against the same inputs and outputs in `woocommerce/test/product-scopes-parity.json`

The context a scope declares:

| Prop          | Meaning                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------- |
| `productId`   | The product the scope addresses. Without it, the scope reads `state.template`'s product and selection. |
| `variation`   | The selected attributes, `[ { attribute, value } ]`. A value names a term by its slug (`blue`) or its name (`Blue`). |
| `scopeName`   | The key of the scope's record in `state.productScopes`. Any string; `_default` when absent or `null`. |
| `cartItemKey` | Pairs the scope with the cart line that has this key.                                                |

A scope reads a prop its own context doesn't declare from an ancestor's, as any `woocommerce` context does. So a scope inside another scope's markup declares its own `productId`, `scopeName` and `variation`, `null` for a selection it doesn't have. Otherwise it reads the outer scope's record or selection, and writing a selection changes the outer element's context.

The state:

| Property                  | Notes                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `productScope`            | The scope the element's `woocommerce` context declares, ancestors included.                                               |
| `findProductScope( ref )` | The same, for a ref shaped like the context, with `productId` or `cartItemKey`. See below.                                |
| `productScopes`           | Every scope's record, `{ draftCartItem }`, by scope name. Kept across client-side navigation; a full page load starts from the page's seeds. |
| `template`                | `{ productId, variation }`: the product the page renders. On a block theme, the Single Product template names its product; other pages, and a classic theme's product pages, name none. Read-only; it follows client-side navigation. |

A scope's props:

| Prop               | Notes                                                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `scopeName`        | Read-only.                                                                                                    |
| `productId`        | Writable. The record's `draftCartItem.id` when the scope has a record, else the context's, else the template's. |
| `variation`        | Writable. The record's selection when the scope has a record (none when it holds none), else as `productId`.   |
| `draftCartItem`    | Writable. The item as it would be posted to the cart: `id` and `variation` (the same facts as above), `quantity` (1 until written), and any extension prop, such as `'wc-gift-demo/message'`. |
| `baseProduct`      | Read-only. The product's entry in `state.products`, or the parent's for a variation.                          |
| `productVariation` | Read-only. The loaded variation the selection matches, or `null`. An attribute the variation leaves as "any" matches any value the selection gives it, and doesn't match a selection that leaves it out. |
| `product`          | Read-only. `productVariation` when there is one, else `baseProduct`.                                          |
| `cartItem`         | Read-only. The line with the scope's `cartItemKey`; otherwise the line holding the product, or the variation the selection matches with the same attribute values. A `productId` that names a variation pairs without a selection only when the variation leaves no attribute as "any". It follows the cart. |

Product and cart data the page did not load reads as `null`, so load the products, variations and cart the markup binds, as for `woocommerce/products`. The server resolves every prop from the same state the client reads, so directives render on first paint and hydration keeps them:

```html
<div data-wp-interactive="woocommerce" data-wp-context='{ "productId": 6, "scopeName": "t-shirt-form" }'>
	<h2 data-wp-text="state.productScope.product.name"></h2>
	<input type="number" data-wp-bind--value="state.productScope.draftCartItem.quantity" />
	<span data-wp-text="state.productScope.cartItem.quantity"></span>
</div>
```

On the server, the scope members exist once a `ProductsStore` loader or `BlocksSharedState::load_cart_state()` has run in the request, and PHP reads a scope as an array: `wp_interactivity_state( 'woocommerce' )['findProductScope']( array( 'productId' => 6 ) )`. `productScope` reads the element's context, so it resolves only while directives are processed: called from PHP elsewhere, it triggers a `_doing_it_wrong` notice and reads the `_default` scope. A directive can't pass a ref, so call `findProductScope` from code; bound in a directive, it renders nothing.

#### Writing

Writes go through `state.productScope`, or through a `findProductScope` ref that has a `scopeName`, on the client. The first write creates the scope's record, holding its current product and selection:

```ts
// Product and selection: written to the record and to the context of the element written from.
state.productScope.variation = [ { attribute: 'Color', value: 'Blue' } ];
state.productScope.productId = 100; // A different product also clears the selection.

// Everything else: written to the record only.
state.productScope.draftCartItem.quantity = 2;
state.productScope.draftCartItem[ 'wc-gift-demo/message' ] = 'Happy birthday!';
```

`draftCartItem.id` and `draftCartItem.variation` are the same setters as `productId` and `variation`, and writing `null` to the selection clears it. Deleting `draftCartItem.quantity` makes it read 1 again. Every scope with the same `scopeName` reads and writes one record, including one that declares no `productId`. The record's product comes before the one the markup declares, so scopes that share a name share their product too, across pages included. Scopes that declare no name all share the `_default` record, so give each form its own name. `delete state.productScopes[ name ]` makes those scopes read their context or the template again, and `state.productScopes[ name ] = record` makes them read `record`. The store never clears a record by itself, after an add or otherwise.

#### Records across navigation, and seeds

A record stays in memory across client-side navigation, so a scope with the same name on the next page, or on the same page after going back, reads it. A selection cleared in a record stays cleared, whatever the next page declares. A full page load loses every record.

The server seeds a record with `wp_interactivity_state()`. The seed's `draftCartItem` carries `id`:

```php
wp_interactivity_state(
	'woocommerce',
	array(
		'productScopes' => array(
			't-shirt-form' => array(
				'draftCartItem' => array( 'id' => 6, 'quantity' => 2 ),
			),
		),
	)
);
```

A seed is the scope's record during server rendering and when the page loads. On a page reached by client-side navigation, it becomes the record only when the client holds no record at that name: a record the client holds keeps every field and gains none from the seed.

#### `findProductScope( ref )`

With a `scopeName`, the ref reads and writes as `state.productScope` does in markup that declares that context, and a product or selection written through it is also written to the ref object. Without one, it is read-only, and a write throws a `TypeError`. Its draft is the one record whose `id` is the ref's `productId`, and whose selection matches the ref's when the ref gives one. When no record or several match, it reads the ref's product with quantity 1 and `scopeName` `null`. `cartItem` pairs by the ref either way, so a widget can read a product's cart line:

```ts
const line = state.findProductScope( { productId: 11 } ).cartItem;
```

A ref with only a `cartItemKey` addresses that line's product and selection.

#### Adding a scope's draft to the cart

Post the draft with `addCartItem`, which needs the payload: called without one, it throws rather than posting the scope's draft. Extension props in the draft, such as `'wc-gift-demo/message'`, are not posted:

```ts
*addToCart() {
	const { id, quantity, variation } = state.productScope.draftCartItem;
	yield actions.addCartItem( { id, quantity, variation: variation ?? undefined } );
},
```

The record stays as it is. Delete it, or reset the scope, when the page should start over after an add.

#### Resetting a scope

Write the product and selection back, then delete the record, or put back the page's seed:

```ts
import { getServerContext, getServerState } from '@wordpress/interactivity';

reset() {
	const { scopeName } = state.productScope;
	const declared = getServerContext( 'woocommerce' );
	const seed = getServerState( 'woocommerce' ).productScopes?.[ scopeName ];

	state.productScope.productId = declared?.productId ?? null;
	state.productScope.variation = declared?.variation ?? null;

	if ( seed ) {
		state.productScopes[ scopeName ] = seed;
	} else {
		delete state.productScopes[ scopeName ];
	}
},
```

The scope then reads its seed, or its declared product and selection with quantity 1: the template's, when the markup declares no `productId`. Deleting the record alone is not enough: a product or selection written through the scope stays in the element's context, and the scope reads it after the delete.

### The `addCartItem` outcome contract

`addCartItem` returns `Promise< AddCartItemOutcome >` — a structured per-call outcome — instead of `Promise< void >`:

```ts
export type AddCartItemError = {
	/** Server error code for a per-item rejection (e.g. `woocommerce_rest_product_out_of_stock`),
	 *  or the batcher's `unknown_error` fallback. Absent on whole-batch/transport failures. */
	code?: string;
	/** Human-readable failure description. Always present. */
	message: string;
};

export type AddCartItemOutcome =
	| { success: true }
	| { success: false; error: AddCartItemError };
```

Both types are exported from the `woocommerce` store's module, `@woocommerce/stores/woocommerce`, and reach consumers through a type-only import:

```ts
import type { AddCartItemOutcome } from '@woocommerce/stores/woocommerce';
```

**`addCartItem` stays fire-and-forget.** It never rejects because of a request or server failure — every request path, whether the Store API accepts or rejects it, resolves with an outcome instead of throwing.

Read the outcome from a consuming generator:

```ts
const outcome = ( yield cartActions.addCartItem( {
	id,
	quantity,
} ) ) as AddCartItemOutcome;

if ( ! outcome.success ) {
	// outcome.error.code   — may be absent (e.g. transport/whole-batch failures)
	// outcome.error.message — always present
	return;
}
```

**`success: true` means the Store API accepted the request — nothing more needs checking.** That includes a brand-new standalone cart line (e.g. a bundle/booking/add-on "meta" line) as much as an incremented existing line, and a silently server-normalized quantity (capped to a maximum, bumped to a minimum/multiple, or forced to one for a sold-individually product) as much as an exact one. A caller never needs to inspect or diff cart lines to interpret the outcome.

**Attribution is per-call, never per-batch.** When several `addCartItem` calls are dispatched within the same tick and coalesced into one `wc/store/v1/batch` request, or issued one after another in a loop, each call's outcome reflects only that call's own product result — never a shared or last-write-wins value from a sibling call, even when calls in the same batch land different outcomes (one product accepted, another rejected).

**`addCartItem` only adds.** It takes an `AddCartItemPayload` — `{ id, quantity?, variation? }` — and always posts to `add-item`, where `quantity` is the amount to add (1 when omitted), never the line's new total. `batchAddCartItems` takes the same payload for each item. To set a cart line's quantity, call `updateCartItem( { key, quantity } )`, which posts to `update-item`.

**`updateCartItem`, `removeCartItem` and `batchAddCartItems` do not share this contract.** All three are typed `Promise<void>` and swallow their own request errors: a failed request shows an error notice and the call still resolves. `updateCartItem` rejects only when called without a `key`, before sending anything. Don't assume parity when touching any of them — extending this contract to other cart actions is a separate decision, not something the store does today.

For a worked example, see `onClickMoveToCart` in `saved-for-later/frontend.ts` and `onClickAddToCart` in `wishlist/frontend.ts` — both read the outcome and gate a destructive list-removal on `outcome.success`.

### Once-per-cycle cross-cutting side effects

The store emits three cart-wide side effects whenever a mutation succeeds:

-   the cross-store sync event (`wc-blocks_store_sync_required`, `detail.type: 'from_iAPI'`), which drives the legacy `@wordpress/data` cart store's `GET /wc/store/v1/cart` resync (notice suppression and per-line pending flags included);
-   the legacy `wc-blocks_added_to_cart` event (payload `{ preserveCartData: true }`), consumed outside this store;
-   the screen-reader "added to cart" announcement, made only when the store is configured with an `addedToCartText` message.

These fire **exactly once per mutation batch cycle, not once per request**. When the mutation batcher (`woocommerce/cart/mutation-batcher.ts`) coalesces several concurrent mutations — e.g. N concurrent `addCartItem` calls issued in the same tick — into one processing cycle and one `/wc/store/v1/batch` request, each of the three effects fires only once for that cycle, not once per coalesced request. Before this mechanism existed, each of the three effects was wired per request rather than per cycle, so N coalesced mutations produced N sync events (N redundant resync GETs), N legacy events, and N announcements; a single successful mutation still produces exactly one of each, unchanged.

**Mechanism.** Every action that calls `sendCartRequest` attaches a per-request `meta: { quantityChanges, origin }` (type `CartMutationMeta`) describing that one mutation: `quantityChanges` is its contribution to the sync event's payload (`productsPendingAdd` / `cartItemsPendingQuantity` / `cartItemsPendingDelete`), and `origin` is `'add'` (set by `addCartItem` and `batchAddCartItems`, which post to `add-item`, and by `updateCartItem`, which posts to `update-item`) or `'remove'` (set by `removeCartItem`). The batcher carries `meta` through unchanged and, once a cycle settles — synchronously, after the cycle's server state is committed (or rolled back) and before the queue's `isProcessing` state clears — invokes the mutation queue's `onCycleSettled` config callback exactly once, with one `{ success, meta }` entry per request in the cycle. The `onCycleSettled` callback built into the queue passed to `createMutationQueue` inside `sendCartRequest` is the single place in `woocommerce/cart/actions.ts` that emits the three effects; no action emits them itself.

**Gates.** The callback applies three rules to the cycle's successful entries (`entry.success && entry.meta`):

-   **No successful entry** (every mutation in the cycle failed) → nothing fires: no sync event, no legacy event, no announcement.
-   **At least one successful entry, of any origin** → exactly one sync event, whose `quantityChanges` is the union of every successful entry's `quantityChanges` (via the module-level `mergeQuantityChanges` helper — duplicates collapsed, a key absent from every entry stays absent). A mixed cycle of successful adds and removes still fires only one sync event, carrying both the added product ids and the removed line keys.
-   **At least one successful entry with `origin: 'add'`** → exactly one legacy event and one announcement, in addition to the sync event above (the legacy event dispatches before the sync event, preserving the existing relative order). A remove-only cycle — however many concurrent removals — still fires the sync event, but never the legacy event or the announcement.

Per-item error notices and each action's own info-notice update (including its `removeOthers` behavior) are untouched by this mechanism — they remain per-action and per-item, raised from each action's own request handling, not collapsed into the once-per-cycle effects.

**`batchAddCartItems`.** A single `batchAddCartItems` call is just a cycle whose requests all originate from one call, so it goes through the exact same `onCycleSettled` mechanism as `addCartItem`/`removeCartItem`: each item submits its own `meta` (all `origin: 'add'`), and the call still produces one sync event, one legacy event, and one announcement when at least one item succeeds. Its merged sync `quantityChanges` is the union of only the *successful* items' entries — a failed item contributes nothing, since it made no server change.

**Stays internal.** This is purely store-side wiring: no new option, export, or event was added for consumers to orchestrate or suppress these effects. `addCartItem` and `batchAddCartItems` still expose only their existing `showCartUpdatesNotices` option, which does not touch these three effects, and the `woocommerce` store remains private — see the note at the top of this file.
