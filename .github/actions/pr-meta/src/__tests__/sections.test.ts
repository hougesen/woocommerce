import { describe, expect, it } from 'vitest';
import { mergeSection, parseSections } from '../comment.ts';
import { SECTIONS, COMMENT_LIMIT } from '../sections.ts';

const HEAD = 'a'.repeat( 40 );

describe( 'WooCommerce sections', () => {
	it( 'fit in one comment at their full budgets, in registry order', () => {
		let comment: string | undefined;

		// Written in reverse, so the order comes from the registry.
		for ( const section of [ ...SECTIONS ].reverse() ) {
			comment = mergeSection(
				comment,
				{
					id: section.id,
					body: 'x'.repeat( section.budget ),
					sha: HEAD,
					runUrl: 'https://example.com/run',
				},
				HEAD
			).body;
		}

		expect( comment!.length ).toBeLessThan( COMMENT_LIMIT );
		expect( parseSections( comment! ).map( ( s ) => s.id ) ).toEqual( [
			'build',
			'testing',
			'bundle-size',
		] );
	} );
} );
