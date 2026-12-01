/* Hand-written (not generated): the SDK version, sent in the User-Agent header of every request.
 * The release writes the version here and in package.json, and a test checks that the two agree.
 * A build from source between releases carries the placeholder 1.0.0 and sends
 * `astrada-typescript/1.0.0`; a published package sends its own version. */

/** This SDK's version. */
export const VERSION = '3.0.3';

/** The User-Agent the SDK sends: `astrada-typescript/<version>`. */
export const USER_AGENT = `astrada-typescript/${VERSION}`;
