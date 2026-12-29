/**
 * In local development `?as=someone@coditas.com` on the page signs this tab in as
 * someone else. The server ignores it on the lab.
 */
export function withAs(path: string, search: string): string {
  const as = new URLSearchParams(search).get('as');
  if (!as) return path;
  return `${path}${path.includes('?') ? '&' : '?'}as=${encodeURIComponent(as)}`;
}

/** Throws an Error whose message can be shown to the player. */
export async function api<T>(path: string, method: 'GET' | 'POST' = 'GET'): Promise<T> {
  const res = await fetch(withAs(path, location.search), { method }).catch(() => undefined);
  if (!res) throw new Error('The server is not answering. Try again.');
  const body = await res.json().catch(() => undefined);
  if (!res.ok) throw new ApiError(res.status, body?.error ?? 'Something went wrong. Try again.');
  return body as T;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
