/* Hand-written (not generated), internal: not exported from the package.
 *
 * The brand each error class carries, so `instanceof` works across copies of the SDK: the package's
 * CommonJS and ES module builds are two copies, and an app that loads both (an ES module app using a
 * CommonJS library that throws these errors) would otherwise get false from every
 * `instanceof NotFoundError`. AstradaError's Symbol.hasInstance matches a value whose prototype
 * chain has a constructor with the same brand. A class without its own brand (your own subclass)
 * uses the usual check.
 */
export const BRAND = Symbol.for('@astrada.co/ts-astrada-sdk/error-brand');

export function brand(target: Function, name: string): void {
    Object.defineProperty(target, BRAND, { value: name });
}
