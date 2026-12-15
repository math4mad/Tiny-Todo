/**
 * Node ESM resolve hook for TypeDoc.
 *
 * Redirects `typescript` to the `typescript-docs` devDependency alias so only
 * the docs toolchain sees TypeScript 6; the app keeps TypeScript 7.
 */
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'typescript') {
    return nextResolve('typescript-docs', context)
  }
  return nextResolve(specifier, context)
}
