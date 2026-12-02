/**
 * External dependencies
 */
import { hasBlockSupport, getBlockSupport } from '@wordpress/blocks';
import { Fill, Notice } from '@wordpress/components';
import { useSelect } from '@wordpress/data';
import { __ } from '@wordpress/i18n';

export const hasBackgroundImageSupport = ( nameOrType: string ) => {
	const backgroundSupport = getBlockSupport(
		nameOrType, // @ts-expect-error not yet supported in the types
		'background'
	) as Record< string, boolean >;

	return backgroundSupport && backgroundSupport?.backgroundImage !== false;
};

type BackgroundSettings = { background?: { backgroundImage?: boolean } };

type ThemeFeatures = BackgroundSettings & {
	blocks?: Record< string, BackgroundSettings >;
};

export function BlockCompatibilityWarnings(): JSX.Element {
	// Select the currently selected block
	const selectedBlock = useSelect(
		( sel ) => sel( 'core/block-editor' ).getSelectedBlock(),
		[]
	);

	// This component renders outside of the block, so useSettings() can't read the block's own settings here.
	const isBackgroundImageEnabled = useSelect(
		( sel ) => {
			const { __experimentalFeatures: features } = sel(
				'core/block-editor'
			).getSettings() as { __experimentalFeatures?: ThemeFeatures };
			return (
				features?.blocks?.[ selectedBlock?.name ]?.background
					?.backgroundImage ??
				features?.background?.backgroundImage ??
				false
			);
		},
		[ selectedBlock?.name ]
	);

	// Check if the selected block has enabled border configuration
	const hasBorderSupport =
		hasBlockSupport(
			selectedBlock?.name,
			// @ts-expect-error Border is not yet supported in the types
			'border',
			false
		) ||
		// Core blocks and core's border support still use the __experimentalBorder key.
		hasBlockSupport(
			selectedBlock?.name,
			// @ts-expect-error Border is not yet supported in the types
			'__experimentalBorder',
			false
		);

	return (
		<>
			{ hasBorderSupport && (
				<Fill name="InspectorControlsBorder">
					<Notice
						className="woocommerce-grid-full-width"
						status="warning"
						isDismissible={ false }
					>
						{ __(
							'Border display may vary or be unsupported in some email clients.',
							__i18n_text_domain__
						) }
						<br />
						{ __(
							'Units other than pixels (px) lack support in old email clients.',
							__i18n_text_domain__
						) }
					</Notice>
				</Fill>
			) }
			{ isBackgroundImageEnabled &&
				hasBackgroundImageSupport( selectedBlock?.name ) && (
					<Fill name="InspectorControlsBackground">
						<Notice
							className="woocommerce-grid-full-width"
							status="warning"
							isDismissible={ false }
						>
							{ __(
								'Select a background color for email clients that do not support background images.',
								__i18n_text_domain__
							) }
						</Notice>
					</Fill>
				) }
		</>
	);
}
