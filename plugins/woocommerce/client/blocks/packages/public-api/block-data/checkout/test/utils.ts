/**
 * External dependencies
 */
import { dispatch, select } from '@wordpress/data';
import { store as noticesStore } from '@wordpress/notices';

/**
 * Internal dependencies
 */
import { clearFieldErrorNotices } from '../utils';

const REGULATORY_FIELDS_CONTEXT = 'wc/checkout/regulatory-fields';

const getRegulatoryNoticeIds = () =>
	select( noticesStore )
		.getNotices( REGULATORY_FIELDS_CONTEXT )
		.map( ( notice ) => notice.id );

describe( 'clearFieldErrorNotices', () => {
	beforeEach( () => {
		void dispatch( noticesStore ).createErrorNotice(
			'Please enter a valid CPF or CNPJ.',
			{
				id: 'woocommerce_rest_invalid_regulatory_field',
				context: REGULATORY_FIELDS_CONTEXT,
			}
		);
	} );

	afterEach( () => {
		void dispatch( noticesStore ).removeNotice(
			'woocommerce_rest_invalid_regulatory_field',
			REGULATORY_FIELDS_CONTEXT
		);
	} );

	it( 'removes the rejected regulatory field notice once a changed value is saved', () => {
		clearFieldErrorNotices( {
			regulatory_fields: { br_tax_id: '529.982.247-25' },
		} );

		expect( getRegulatoryNoticeIds() ).toEqual( [] );
	} );

	it.each( [
		[ 'order notes', { order_notes: 'Leave at the door' } ],
		[ 'a payment method', { payment_method: 'bacs' } ],
	] )(
		'keeps the rejected regulatory field notice when only %s was saved',
		( _name, data ) => {
			clearFieldErrorNotices( data );

			expect( getRegulatoryNoticeIds() ).toEqual( [
				'woocommerce_rest_invalid_regulatory_field',
			] );
		}
	);
} );
