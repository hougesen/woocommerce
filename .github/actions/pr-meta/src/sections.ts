/**
 * How a section's content relates to the pull request.
 *
 * `commit` content is only true of the commit it was produced from, so it
 * carries a SHA and goes stale. `pr-state` content describes the pull request
 * as it currently is, so it is only ever current or absent.
 */
export type SectionScope = 'commit' | 'pr-state';

export type SectionDefinition = {
	id: string;
	/*
	 * Led by an emoji, so a reader can pick out their section at a glance.
	 * Omitted for a body that labels itself, such as a badge.
	 */
	heading?: string;
	scope: SectionScope;
	/** Maximum characters of rendered body before the section is truncated. */
	budget: number;
	/** Label for a section long enough to collapse. Omitted leaves it open. */
	summary?: string;
	/** Which end truncation keeps. Defaults to the start. */
	keep?: 'start' | 'end';
};

/*
 * Render order, independent of the order the workflows finish in. The
 * Playground link sits first, because it is what most readers come for.
 */
export const SECTIONS: SectionDefinition[] = [
	{
		id: 'build',
		heading: '🧪 Test the build',
		scope: 'pr-state',
		budget: 6000,
	},
	{
		id: 'testing',
		heading: '📋 Testing guidelines',
		scope: 'pr-state',
		budget: 3000,
	},
	{
		id: 'bundle-size',
		heading: '📦 Bundle size',
		scope: 'commit',
		budget: 20000,
	},
];

/**
 * GitHub rejects a comment body longer than this.
 *
 * @see https://docs.github.com/en/rest/issues/comments
 */
export const COMMENT_LIMIT = 65536;

export function getSection( id: string ): SectionDefinition | undefined {
	return SECTIONS.find( ( section ) => section.id === id );
}
