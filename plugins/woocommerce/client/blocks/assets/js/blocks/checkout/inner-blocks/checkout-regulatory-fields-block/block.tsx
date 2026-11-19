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

const Block = (): JSX.Element => {
	const fields = useRegulatoryFields();
	const values = useSelect(
		( select ) => select( checkoutStore ).getRegulatoryFields(),
		[]
	);
	// The server's message for a rejected value is shown in the notice above the fields,
	// so the input only shows its error state and does not repeat the message.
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
			<StoreNoticesContainer
				context={ noticeContexts.REGULATORY_FIELDS }
			/>
			{ fields.map( ( field ) => (
				<ValidatedTextInput
					key={ field.id }
					id={ `regulatory-${ field.id }` }
					errorId={ `regulatory_${ field.id }` }
					type="text"
					label={ field.label }
					required={ field.required }
					showError={ ! hasServerErrorNotice }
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
