export class AdminError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

export async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch('/api/admin' + path, options);
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new AdminError(data?.error || 'Не удалось выполнить запрос', res.status);
  }
  return res.status === 204 ? undefined as T : await res.json();
}

export function showError(error: unknown) {
  return error instanceof AdminError ? error.message : 'Нет связи с сервером. Попробуйте ещё раз.';
}

