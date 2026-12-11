/** Small filesystem helpers shared by the backend services. */

export function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes)
}

export async function exists(path: string): Promise<boolean> {
  try {
    await tjs.stat(path)
    return true
  } catch {
    return false
  }
}
