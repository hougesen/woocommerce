/**
 * One bot comment per pull request, split into sections.
 *
 * Each workflow writes only its own section and keeps the others as they are.
 * Writers must share the `pr-comment-<number>` concurrency group with
 * `queue: max`, or two writers can read the same comment and the second write
 * drops the first one's section.
 */

const COMMENT_MARKER = '<!-- woocommerce-pr-comment -->';
const BOT_LOGIN = 'github-actions[bot]';

/*
 * Render order. `legacy` finds the standalone comment a section replaces, so it
 * can be deleted once the section is written.
 */
const SECTIONS = [
	{
		id: 'build',
		heading: '🧪 Test the build',
		legacy: ( body ) =>
			body.includes( '## Test the build' ) ||
			body.includes( 'Test using WordPress Playground' ),
	},
	{
		id: 'testing',
		heading: '📋 Testing guidelines',
		legacy: ( body ) =>
			body.includes( 'Apart from reviewing the code changes' ),
	},
	{
		id: 'size',
		heading: '📦 Bundle size',
		legacy: ( body ) =>
			body.includes( '<sub>compressed-size-action</sub>' ),
	},
];

const SECTION_PATTERN =
	/<!-- pr-comment:section:([a-z-]+) -->\n([\s\S]*?)\n<!-- \/pr-comment:section:\1 -->/g;

/**
 * Reads the sections of a comment this module wrote.
 *
 * @param {string} body Comment body.
 * @return {Map<string, string>} Section bodies by section ID.
 */
const parseSections = ( body ) =>
	new Map(
		[ ...body.matchAll( SECTION_PATTERN ) ].map( ( [ , id, content ] ) => [
			id,
			content,
		] )
	);

/**
 * Renders the whole comment.
 *
 * Sections this revision does not know come last, so a workflow running from
 * an older branch never drops a section a newer one wrote.
 *
 * @param {Map<string, string>} sections Section bodies by section ID.
 * @return {string} Comment body, or an empty string when no section is left.
 */
const renderComment = ( sections ) => {
	const known = SECTIONS.map( ( { id } ) => id );
	const ids = [
		...known.filter( ( id ) => sections.has( id ) ),
		...[ ...sections.keys() ].filter( ( id ) => ! known.includes( id ) ),
	];

	if ( ids.length === 0 ) {
		return '';
	}

	const rendered = ids.map( ( id ) => {
		const heading = SECTIONS.find(
			( section ) => section.id === id
		)?.heading;
		return `${ heading ? `### ${ heading }\n\n` : '' }<!-- pr-comment:section:${ id } -->\n${ sections.get(
			id
		) }\n<!-- /pr-comment:section:${ id } -->`;
	} );

	return `${ COMMENT_MARKER }\n${ rendered.join( '\n\n' ) }\n`;
};

/**
 * Writes one section of the pull request comment.
 *
 * An empty body removes the section, and the comment goes once no section is
 * left. The standalone comment the section replaces is deleted.
 *
 * @param {Object} options
 * @param {Object} options.github  Octokit client from actions/github-script.
 * @param {Object} options.context Workflow context from actions/github-script.
 * @param {string} options.id      Section ID, one of SECTIONS.
 * @param {string} options.body    Section body in Markdown.
 */
async function writeSection( { github, context, id, body } ) {
	const definition = SECTIONS.find( ( section ) => section.id === id );
	if ( ! definition ) {
		throw new Error( `Unknown section "${ id }".` );
	}

	const issue = {
		owner: context.repo.owner,
		repo: context.repo.repo,
		issue_number: context.issue.number,
	};
	const comments = (
		await github.paginate( github.rest.issues.listComments, {
			...issue,
			per_page: 100,
		} )
	).filter( ( comment ) => comment.user.login === BOT_LOGIN );
	const existing = comments.find( ( comment ) =>
		comment.body.startsWith( COMMENT_MARKER )
	);

	const sections = existing ? parseSections( existing.body ) : new Map();
	const content = body.trim();
	if ( content ) {
		sections.set( id, content );
	} else {
		sections.delete( id );
	}
	const next = renderComment( sections );

	if ( existing && ! next ) {
		await github.rest.issues.deleteComment( {
			...issue,
			comment_id: existing.id,
		} );
	} else if ( existing && next !== existing.body ) {
		await github.rest.issues.updateComment( {
			...issue,
			comment_id: existing.id,
			body: next,
		} );
	} else if ( ! existing && next ) {
		await github.rest.issues.createComment( { ...issue, body: next } );
	}

	for ( const comment of comments ) {
		if (
			! comment.body.startsWith( COMMENT_MARKER ) &&
			definition.legacy( comment.body )
		) {
			await github.rest.issues.deleteComment( {
				...issue,
				comment_id: comment.id,
			} );
		}
	}
}

// GitHub rejects a comment over 65,536 characters, and that would block every section.
const SIZE_TABLE_LIMIT = 20000;

/**
 * Turns the comment compressed-size-action renders into the size section.
 *
 * The headline stays visible and the table folds. A table too long for the
 * comment is left to the Compressed Size check.
 *
 * @param {string} report The action's `comment-body` output.
 * @return {string} Section body.
 */
const formatSizeSection = ( report ) => {
	const lines = report
		.split( '\n' )
		.filter(
			( line ) => ! line.includes( 'compressed-size-action</sub>' )
		);
	const headline =
		lines
			.find( ( line ) => line.startsWith( '**Size Change:**' ) )
			?.trim() ?? '**Size Change:** unknown';
	const details = lines
		.filter( ( line ) => ! line.startsWith( '**Size Change:**' ) )
		.join( '\n' )
		.trim();
	const table =
		details.length > SIZE_TABLE_LIMIT
			? 'The table is too long for this comment. See the **Compressed Size** check.'
			: details;

	return `<details>\n<summary>${ headline.replace(
		/\*\*/g,
		''
	) }</summary>\n\n${ table }\n\n</details>`;
};

module.exports = {
	COMMENT_MARKER,
	SECTIONS,
	parseSections,
	renderComment,
	writeSection,
	formatSizeSection,
};
