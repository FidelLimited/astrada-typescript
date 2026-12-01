/* Hand-written (not generated): the SDK version, sent in the User-Agent header of every request.
 * scripts/public-export.sh writes the release version here and in package.json; a test checks that
 * the two agree.
 *
 * In this private repository both stay 1.0.0 (package.json's placeholder): only the public export
 * carries the release version. So a local or test build sends `astrada-typescript/1.0.0`; that is
 * expected, not a bug. The published package sends its real version. */

/** This SDK's version. */
export const VERSION = '3.0.0';

/** The User-Agent the SDK sends: `astrada-typescript/<version>`. */
export const USER_AGENT = `astrada-typescript/${VERSION}`;
