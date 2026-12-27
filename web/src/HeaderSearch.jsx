import {track} from './tracking.js';
import React, { useEffect, useRef, useState } from 'react';
import { api, Cover, go, money, recordSearchClick } from './ui.jsx';

export default function HeaderSearch({ query, open, show, close, trigger }) {
  const [value, setValue] = useState(query), [active, select] = useState(-1);
  const [response, setResponse] = useState(null), [attempt, retry] = useState(0);
  const list = useRef(null);
  const term = value.trim();
  const all = '/danh-muc-sach?' + new URLSearchParams({ q: term });
  useEffect(() => { setValue(query); }, [query]);
  useEffect(() => {
    select(-1);
    setResponse(null);
    if (!open) return;
    let current = true;
    const timer = setTimeout(() => {
      api('/search?' + new URLSearchParams({ q: term })).then(
        data => { if (current) {
          setResponse({term,data});
        } },
        e => { if (current) setResponse({ term, error: e.message }); });
    }, term ? 250 : 0);
    return () => { clearTimeout(timer); current = false; };
  }, [term, open, attempt]);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const result = response?.term === term ? response : null;
  const categories = result?.data?.categories || [], books = result?.data?.books || [];
  const choices = [
    ...categories.map(c => ({ label:c.name, href:'/danh-muc-sach?' + new URLSearchParams({ category:c.id }) })),
    ...books.map(book => ({ label:book.name, book, href:'/sach/' + encodeURIComponent(book.id) })),
    ...(term ? [{ label:'Xem tất cả kết quả cho “' + term + '”', href:all }] : [])
  ];
  function selectBook(book) {
    if (term) track('search',{keyword:term});
    recordSearchClick(book.id);
  }
  function option(index) {
    const { href, label, book } = choices[index];
    return <a key={href} role="option" id={'suggestion-'+index} aria-selected={active === index}
      href={href} tabIndex={-1} onClick={() => { if (book) selectBook(book); close(); }}>
      {book ? <><span className="suggest-cover"><Cover book={book}/></span>
        <span><strong>{label}</strong><small>{book.author}</small></span><b>{money(book.price)}</b></> : label}
    </a>;
  }
  function submit(event) {
    event.preventDefault();
    const choice = open && choices[active];
    if (choice?.book) selectBook(choice.book);
    close(); go(choice?.href || all);
  }
  return <form className="header-search" data-panel="search" role="search" onSubmit={submit}>
    <button aria-label="Tìm kiếm"><i className="icon search-icon" aria-hidden="true"/></button>
    <input ref={trigger} role="combobox" aria-autocomplete="list" aria-expanded={open}
      aria-controls={open ? 'book-suggestions' : undefined} aria-activedescendant={open && active >= 0 ? 'suggestion-'+active : undefined}
      aria-label="Tìm tên sách, tác giả, thể loại" type="search" maxLength={180} autoComplete="off"
      placeholder="Tìm kiếm sách, tác giả..." value={value} onFocus={show} onClick={show}
      onChange={e => { setValue(e.target.value); select(-1); show(); }}
      onKeyDown={e => {
        if (!['ArrowDown','ArrowUp'].includes(e.key)) return;
        e.preventDefault(); show();
        if (choices.length) select(i => e.key === 'ArrowDown' ? (i + 1) % choices.length : (i <= 0 ? choices.length - 1 : i - 1));
      }}/>
    {open && <div className="header-popup search-popup">
      {!result && <p role="status">Đang tìm sách…</p>}
      {result?.error && <div role="alert">{result.error} <button type="button" className="text-button" onClick={() => retry(n => n + 1)}>Thử lại</button></div>}
      <div id="book-suggestions" role="listbox" aria-label="Gợi ý tìm kiếm" ref={list}>
        {!term && result?.data && <div role="group" aria-label="Khám phá thể loại"><h3>Khám phá thể loại</h3>
          <div className="suggest-categories">{categories.map((_, i) => option(i))}</div></div>}
        {result?.data && <div role="group" aria-label={term ? 'Kết quả' : 'Sách được quan tâm'}>
          {!term && <h3>Sách được quan tâm</h3>}
          {books.map((_, i) => option(categories.length+i))}
          {!books.length && <p role="status">{term ? 'Không tìm thấy sách phù hợp.' : 'Chưa có lượt xem sách.'}</p>}
        </div>}
        {term && option(choices.length-1)}
      </div>
    </div>}
  </form>;
}
