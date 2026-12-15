import React, { useState } from 'react';
import { api, Book, Result, useAction, useLoad } from './ui.jsx';

export const favoritesUrl = '/tai-khoan?muc=yeu-thich';
const itemPath = id => '/favorites/'+encodeURIComponent(id);

export function Heart({ filled = false }) {
  return <svg className="icon heart" viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'}
    stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M12 20s-8.5-5.5-8.5-11A4.6 4.6 0 0 1 12 6.5 4.6 4.6 0 0 1 20.5 9C20.5 14.5 12 20 12 20Z"/>
  </svg>;
}

export function FavoriteButton({ id }) {
  const path = itemPath(id), state = useLoad(path), action = useAction();
  const active = state.data?.favorite;
  return <span className="favorite-control"><button type="button" className="favorite" aria-pressed={!!active}
    disabled={action.busy || (!state.error && !state.data)} onClick={() => {
      if (state.error) return state.retry();
      action.run(async () => { state.setData(await api(path, active ? 'DELETE' : 'PUT')); });
    }}><Heart filled={active}/>{state.error ? 'Thử lại' : 'Yêu thích'}</button>
    {(state.error || action.message) && <small role="alert">{state.error || action.message}</small>}</span>;
}

// The old browser marks have no account identifier. Import them only on request.
const legacyPrefix = 'favorite-book-';
function deviceMarks() {
  return Object.keys(localStorage).filter(key => key.startsWith(legacyPrefix) && localStorage.getItem(key) === '1');
}
export function Favorites() {
  const books = useLoad('/favorites'), action = useAction(), [legacy, setLegacy] = useState(deviceMarks);
  async function importMarks() {
    try {
      for (const key of legacy) {
        try { await api(itemPath(key.slice(legacyPrefix.length)), 'PUT'); }
        catch (error) { if (error.status === 404) continue; throw error; }
        localStorage.removeItem(key);
      }
    } finally { books.retry(); setLegacy(deviceMarks()); }
    return deviceMarks().length ? 'Một số sách đã ngừng bán hoặc không còn trong danh mục.' : '';
  }
  return <section><h2>Yêu thích</h2>
    {legacy.length > 0 && <button className="secondary" disabled={action.busy}
      onClick={() => action.run(importMarks)}>Nhập sách yêu thích từ trình duyệt này</button>}
    <Result state={books} empty={null}>{rows => rows.length ? <div className="shelf favorite-shelf">{rows.map(book =>
      <div key={book.id}><Book book={book}/><button className="text-button favorite-remove" disabled={action.busy}
        aria-label={'Bỏ yêu thích '+book.name} onClick={() => action.run(async () => {
          await api(itemPath(book.id), 'DELETE'); books.retry();
        })}><Heart filled/> Bỏ yêu thích</button></div>)}</div> :
      <p className="notice">Bạn chưa có sách yêu thích <a href="/danh-muc-sach">Khám phá sách</a></p>}</Result>
    <p role="status">{action.message}</p></section>;
}
