/**
 * External dependencies
 */
import { noticeContexts } from '@woocommerce/base-context';
import {
	StoreNoticesContainer,
	ValidatedTextInput,
} from '@woocommerce/blocks-components';
import { useDispatch, useSelect } from '@wordpress/data';
import { store as noticesStore } from '@wordpress/notices';
import { checkoutStore } from '@woocommerce/block-data';

/**
 * Internal dependencies
 */
import { useRegulatoryFields } from './use-regulatory-fields';

const NOTICES_ID = 'wc-block-checkout-regulatory-fields-notices';

const Block = (): JSX.Element => {
	const fields = useRegulatoryFields();
	const values = useSelect(
		( select ) => select( checkoutStore ).getRegulatoryFields(),
		[]
	);
	// The server's message for a rejected value is shown in the notice above the fields. The input shows
	// its error state and points to that notice as its description, without repeating the message.
	const hasServerErrorNotice = useSelect(
		( select ) =>
			select( noticesStore )
				.getNotices( noticeContexts.REGULATORY_FIELDS )
				.some( ( notice ) => notice.status === 'error' ),
		[]
	);
	const { __internalSetRegulatoryFields } = useDispatch( checkoutStore );

	return (
		<>
			<div id={ NOTICES_ID }>
				<StoreNoticesContainer
					context={ noticeContexts.REGULATORY_FIELDS }
				/>
			</div>
			{ fields.map( ( field ) => (
				<ValidatedTextInput
					key={ field.id }
					id={ `regulatory-${ field.id }` }
					errorId={ `regulatory_${ field.id }` }
					type="text"
					label={ field.label }
					required={ field.required }
					showError={ ! hasServerErrorNotice }
					ariaDescribedBy={
						hasServerErrorNotice ? NOTICES_ID : undefined
					}
					value={ values[ field.id ] || '' }
					onChange={ ( value ) =>
						__internalSetRegulatoryFields( {
							[ field.id ]: value,
						} )
					}
				/>
			) ) }
		</>
	);
};

export default Block;
