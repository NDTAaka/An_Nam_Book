import React, { useState } from 'react';
import { Heart as CardHeart } from 'lucide-react';
import { api, Book, BookActions, Result, useAction, useLoad } from './ui.jsx';

export const favoritesUrl = '/tai-khoan?muc=yeu-thich';
const itemPath = id => '/favorites/'+encodeURIComponent(id);

export function Heart({ filled = false }) {
  return <svg className="icon heart" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'}
    stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M12 20s-8.5-5.5-8.5-11A4.6 4.6 0 0 1 12 6.5 4.6 4.6 0 0 1 20.5 9C20.5 14.5 12 20 12 20Z"/>
  </svg>;
}

export function FavoriteButton({ id, compact = false, name, onChange }) {
  const { marks, mark, saved } = React.useContext(BookActions);
  const action = useAction(), active = marks.has(id);
  const label = active ? 'Bỏ yêu thích' : 'Yêu thích';
  const tooltip = saved.error ? 'Thử lại' : label;
  return <span className="favorite-control"><button type="button" className="favorite"
    title={compact ? tooltip : undefined} aria-label={compact ? tooltip+' '+name : label} aria-pressed={active}
    disabled={action.busy || (!saved.error && !saved.data)} onClick={() => {
      if (saved.error) return saved.retry();
      action.run(async () => {
        const result = await api(itemPath(id), active ? 'DELETE' : 'PUT');
        mark(id, result.favorite);
        onChange?.(result.favorite);
      });
    }}>{compact ? <CardHeart size={20} strokeWidth={1.5} aria-hidden="true"/> :
      <><Heart filled={active}/>{saved.error ? 'Thử lại' : 'Yêu thích'}</>}</button>
    {action.message && <small role="alert">{action.message}</small>}</span>;
}

// The old browser marks have no account identifier. Import them only on request.
const legacyPrefix = 'favorite-book-';
function deviceMarks() {
  return Object.keys(localStorage).filter(key => key.startsWith(legacyPrefix) && localStorage.getItem(key) === '1');
}
export function Favorites() {
  const { saved } = React.useContext(BookActions);
  const books = useLoad('/favorites'), action = useAction(), [legacy, setLegacy] = useState(deviceMarks);
  async function importMarks() {
    try {
      for (const key of legacy) {
        try { await api(itemPath(key.slice(legacyPrefix.length)), 'PUT'); }
        catch (error) { if (error.status === 404) continue; throw error; }
        localStorage.removeItem(key);
      }
    } finally { books.retry(); saved.retry(); setLegacy(deviceMarks()); }
    return deviceMarks().length ? 'Một số sách đã ngừng bán hoặc không còn trong danh mục.' : '';
  }
  return <section><h2>Yêu thích</h2>
    {legacy.length > 0 && <button className="secondary" disabled={action.busy}
      onClick={() => action.run(importMarks)}>Nhập sách yêu thích từ trình duyệt này</button>}
    <Result state={books} empty={null}>{rows => rows.length ? <div className="shelf favorite-shelf">{rows.map(book =>
      <div key={book.id}><Book book={book} onFavoriteChange={books.retry}/></div>)}</div> :
      <p className="notice">Bạn chưa có sách yêu thích <a href="/danh-muc-sach">Khám phá sách</a></p>}</Result>
    <p role="status">{action.message}</p></section>;
}
