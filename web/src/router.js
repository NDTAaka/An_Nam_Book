// Keep bookmarks from the original hash router, including its featured-book page.
export function currentPath() {
  const legacy = location.hash.startsWith('#/');
  const url = new URL(location.href);
  if (legacy) {
    const route = location.hash.slice(1);
    const split = route.indexOf('?');
    url.pathname = split < 0 ? route : route.slice(0, split);
    url.search = split < 0 ? '' : route.slice(split);
    url.hash = '';
    if (url.pathname === '/gioi-thieu') url.pathname = '/sach-noi-bat/nha-gia-kim';
  }
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  if (url.pathname === '/sach') url.pathname = '/danh-muc-sach';
  const sections = {'sach-moi':'/sach-moi','goi-y':'/sach-ban-chay','tin-sach':'/tin-sach'};
  const section = url.searchParams.get('muc');
  if (url.pathname === '/' && Object.hasOwn(sections, section)) {
    url.pathname = sections[section];
    url.searchParams.delete('muc');
  }
  if (url.href !== location.href) history.replaceState(null, '', url.href);
  return url.pathname + url.search;
}

export function go(path) {
  const url = new URL(path, location.origin);
  if (url.origin !== location.origin) return;
  if (url.href !== location.href) history.pushState(null, '', url.href);
  window.dispatchEvent(new Event('popstate'));
}

export function followLink(event) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest?.('a[href]');
  if (!link || link.target || link.hasAttribute('download')) return;
  const href = link.getAttribute('href');
  if (!href.startsWith('/') || href.startsWith('//')) return;
  event.preventDefault();
  go(href);
}
