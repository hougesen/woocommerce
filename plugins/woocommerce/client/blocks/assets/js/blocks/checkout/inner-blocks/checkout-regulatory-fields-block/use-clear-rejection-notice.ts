/**
 * External dependencies
 */
import { useEffect, useRef } from '@wordpress/element';
import { useDispatch, useSelect } from '@wordpress/data';
import { store as noticesStore } from '@wordpress/notices';
import isShallowEqual from '@wordpress/is-shallow-equal';
import { noticeContexts } from '@woocommerce/base-context';
import { checkoutStore } from '@woocommerce/block-data';

/**
 * Internal dependencies
 */
import { useRegulatoryFields } from './use-regulatory-fields';

const REJECTION_NOTICE_ID = 'woocommerce_rest_invalid_regulatory_field';

/**
 * Removes the server's notice for a rejected value once it no longer describes the checkout:
 * the shopper changed a value, or no regulatory field applies to the cart any more.
 */
export const useClearRejectionNotice = (): void => {
	const hasFields = useRegulatoryFields().length > 0;
	const values = useSelect(
		( select ) => select( checkoutStore ).getRegulatoryFields(),
		[]
	);
	const hasRejectionNotice = useSelect(
		( select ) =>
			select( noticesStore )
				.getNotices( noticeContexts.REGULATORY_FIELDS )
				.some( ( notice ) => notice.id === REJECTION_NOTICE_ID ),
		[]
	);
	const { removeNotice } = useDispatch( noticesStore );
	// The values the checkout held when the notice appeared, which are the ones the server rejected.
	const rejectedValues = useRef< Record< string, string > | null >( null );

	useEffect( () => {
		if ( ! hasRejectionNotice ) {
			rejectedValues.current = null;
			return;
		}

		if ( rejectedValues.current === null ) {
			rejectedValues.current = values;
		}

		const hasChangedValue = ! isShallowEqual(
			rejectedValues.current,
			values
		);

		if ( ! hasFields || hasChangedValue ) {
			void removeNotice(
				REJECTION_NOTICE_ID,
				noticeContexts.REGULATORY_FIELDS
			);
		}
	}, [ hasRejectionNotice, hasFields, values, removeNotice ] );
};
