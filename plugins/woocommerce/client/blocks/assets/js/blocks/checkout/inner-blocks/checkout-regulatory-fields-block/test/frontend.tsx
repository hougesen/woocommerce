/**
 * External dependencies
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { dispatch, select } from '@wordpress/data';
import { store as noticesStore } from '@wordpress/notices';
import {
	cartStore,
	checkoutStore,
	validationStore,
} from '@woocommerce/block-data';
import type { CartResponseRegulatoryField } from '@woocommerce/types';

/**
 * Internal dependencies
 */
import FrontendBlock from '../frontend';
import { previewCart } from '../../../../../previews/cart';

const BRAZIL_TAX_ID: CartResponseRegulatoryField = {
	id: 'br_tax_id',
	label: 'CPF/CNPJ',
	required: true,
};

/**
 * Renders the section for a cart the server lists the given regulatory fields for.
 *
 * @param regulatoryFields Fields the cart response lists.
 */
const renderWith = ( regulatoryFields: CartResponseRegulatoryField[] ) => {
	act( () => {
		dispatch( cartStore ).finishResolution( 'getCartData' );
		dispatch( cartStore ).receiveCart( {
			...previewCart,
			regulatory_fields: regulatoryFields,
		} );
	} );

	return render(
		<FrontendBlock title="Identification details" description="">
			<></>
		</FrontendBlock>
	);
};

const REJECTION_NOTICE_CONTEXT = 'wc/checkout/regulatory-fields';

/**
 * Adds the notice the checkout shows when the server rejects a regulatory field value.
 */
const rejectValue = () => {
	act( () => {
		void dispatch( noticesStore ).createErrorNotice(
			'Please enter a valid CPF or CNPJ.',
			{
				id: 'woocommerce_rest_invalid_regulatory_field',
				context: REJECTION_NOTICE_CONTEXT,
			}
		);
	} );
};

const getRejectionNotices = () =>
	select( noticesStore ).getNotices( REJECTION_NOTICE_CONTEXT );

describe( 'Checkout regulatory fields block', () => {
	afterEach( () => {
		act( () => {
			void dispatch( noticesStore ).removeNotice(
				'woocommerce_rest_invalid_regulatory_field',
				REJECTION_NOTICE_CONTEXT
			);
			void dispatch( checkoutStore ).__internalSetRegulatoryFields( {
				br_tax_id: '',
			} );
		} );
	} );

	it( 'keeps the rejection notice while the shopper has not changed the rejected value', () => {
		renderWith( [ BRAZIL_TAX_ID ] );

		rejectValue();

		expect( getRejectionNotices() ).toHaveLength( 1 );
	} );

	it( 'removes the rejection notice once the shopper changes the value', async () => {
		const user = userEvent.setup();
		renderWith( [ BRAZIL_TAX_ID ] );
		rejectValue();

		// eslint-disable-next-line testing-library/no-unnecessary-act -- The store updates each keystroke triggers settle after user.type() returns.
		await act( async () => {
			await user.type(
				screen.getByRole( 'textbox', { name: 'CPF/CNPJ' } ),
				'5'
			);
		} );

		expect( getRejectionNotices() ).toHaveLength( 0 );
	} );

	it( 'removes the rejection notice when no regulatory field applies to the cart any more', () => {
		renderWith( [ BRAZIL_TAX_ID ] );
		rejectValue();

		act( () => {
			dispatch( cartStore ).receiveCart( {
				...previewCart,
				regulatory_fields: [],
			} );
		} );

		expect( getRejectionNotices() ).toHaveLength( 0 );
	} );

	it( 'shows nothing when no regulatory field applies to the cart', () => {
		const { container } = renderWith( [] );

		expect( container ).toBeEmptyDOMElement();
	} );

	it( 'asks for the CPF/CNPJ as a required field when the cart lists it', () => {
		renderWith( [ BRAZIL_TAX_ID ] );

		expect(
			screen.getByRole( 'heading', {
				name: 'Identification details',
			} )
		).toBeInTheDocument();
		expect(
			screen.getByRole( 'textbox', { name: 'CPF/CNPJ' } )
		).toBeRequired();
	} );

	it( 'keeps what the shopper types so it is sent with the order', async () => {
		const user = userEvent.setup();
		renderWith( [ BRAZIL_TAX_ID ] );

		// eslint-disable-next-line testing-library/no-unnecessary-act -- The store updates each keystroke triggers settle after user.type() returns.
		await act( async () => {
			await user.type(
				screen.getByRole( 'textbox', { name: 'CPF/CNPJ' } ),
				'529.982.247-25'
			);
		} );

		expect( select( checkoutStore ).getRegulatoryFields() ).toEqual( {
			br_tax_id: '529.982.247-25',
		} );
	} );

	it( 'marks the field as invalid when the server rejects its value, with the message shown once', () => {
		renderWith( [ BRAZIL_TAX_ID ] );

		act( () => {
			dispatch( noticesStore ).createErrorNotice(
				'Please enter a valid CPF or CNPJ.',
				{
					id: 'woocommerce_rest_invalid_regulatory_field',
					context: 'wc/checkout/regulatory-fields',
				}
			);
			dispatch( validationStore ).setValidationErrors( {
				regulatory_br_tax_id: {
					message: 'Please enter a valid CPF or CNPJ.',
					hidden: false,
				},
			} );
		} );

		const input = screen.getByRole( 'textbox', { name: 'CPF/CNPJ' } );
		expect( input ).toBeInvalid();
		expect( input ).toHaveAccessibleDescription(
			expect.stringContaining( 'Please enter a valid CPF or CNPJ.' )
		);
		// The notice is also announced to screen readers in a hidden live region, which is not counted here.
		expect(
			screen.getAllByText( 'Please enter a valid CPF or CNPJ.', {
				ignore: '.a11y-speak-region',
			} )
		).toHaveLength( 1 );
	} );
} );
