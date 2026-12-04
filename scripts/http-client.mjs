export function client(base) {
  const cookies = new Map();
  return async function call(path, method = 'GET', body) {
    const res = await fetch(base + path, { method, headers: { 'X-An-Nam-Request': '1', cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; '),
        ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000) });
    for (const item of res.headers.getSetCookie()) {
      const [key, value] = item.split(';')[0].split('=');
      if (value) cookies.set(key, value);
      else cookies.delete(key);
    }
    return { status: res.status, data: await res.json() };
  };
}
