import React, { useId, useEffect, useRef, useState } from 'react';
import { Field } from './ui.jsx';

export function draftAddress(user, row) {
  return { recipient: row?.recipient ?? user.name, phone: row?.phone ?? user.phone ?? '',
    provinceCode: row?.current ? row.provinceCode : '', wardCode: row?.current ? row.wardCode : '',
    detail: row?.detail ?? '', note: row?.note ?? '' };
}
function fold(text) {
  return text.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd').trim();
}
function UnitSelect({ label, options, value, change }) {
  const id = useId(), input = useRef(null);
  const [open, setOpen] = useState(false), [typed, setTyped] = useState(''), [index, setIndex] = useState(-1);
  const selected = options.find(row => row.code === value);
  const needle = fold(typed);
  const matches = options.filter(row => fold(row.name).includes(needle));
  function choose(row) {
    change(row.code); setTyped(''); setIndex(-1); setOpen(false);
  }
  useEffect(() => {
    input.current.setCustomValidity(value ? '' : 'Vui lòng chọn ' + label.toLocaleLowerCase('vi') + ' từ danh sách.');
  }, [value,label]);
  useEffect(() => {
    if (open && index >= 0) document.getElementById(id+'-'+index)?.scrollIntoView({block:'nearest'});
  }, [open,index,id]);
  return <div className="unit-picker">
    <label htmlFor={id}>{label}</label>
    <input id={id} ref={input} role="combobox" required autoComplete="off" aria-autocomplete="list"
      aria-expanded={open} aria-controls={open ? id+'-list' : undefined}
      aria-activedescendant={open && index >= 0 ? id+'-'+index : undefined} placeholder="Chọn hoặc gõ để tìm"
      value={selected?.name ?? typed} onFocus={e => { setOpen(true); e.target.select(); }} onClick={() => setOpen(true)}
      onBlur={() => { setOpen(false); setIndex(-1); }}
      onChange={e => { setTyped(e.target.value); if (value) change(''); setIndex(-1); setOpen(true); }}
      onKeyDown={e => {
        if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); setIndex(-1); }
        if (e.key === 'Enter' && open && matches.length) { e.preventDefault(); choose(matches[Math.max(0,index)]); }
        if (['ArrowDown','ArrowUp'].includes(e.key) && matches.length) {
          e.preventDefault(); setOpen(true);
          setIndex(i => e.key === 'ArrowDown' ? (i+1)%matches.length : (i <= 0 ? matches.length-1 : i-1));
        }
      }}/>
    {open && <div className="unit-options" role="listbox" id={id+'-list'} aria-label={'Danh sách '+label.toLocaleLowerCase('vi')}>
      {matches.map((row,i) => <div role="option" aria-selected={index===i || (index<0 && value===row.code)}
        id={id+'-'+i} key={row.code} onMouseDown={e => e.preventDefault()} onClick={() => choose(row)}>{row.name}</div>)}
      {!matches.length && <p role="status">Không tìm thấy kết quả.</p>}
    </div>}
  </div>;
}
export function formattedAddress(draft, provinces) {
  const province = provinces.find(p => p.code === draft.provinceCode);
  const ward = province?.wards.find(w => w.code === draft.wardCode);
  return [draft.detail.trim(), ward?.name, province?.name].filter(Boolean).join(', ');
}
export function DeliveryText({ row }) {
  return <div className="delivery-text"><strong>{row.recipient}</strong><span>{row.phone}</span>
    <p>{row.address}</p>{row.note && <small>Ghi chú · {row.note}</small>}</div>;
}
export function AddressForm({ draft, setDraft, directory, original }) {
  const change = (key, value) => setDraft(prev => ({ ...prev, [key]: value }));
  const province = directory.provinces.find(p => p.code === draft.provinceCode);
  return <div className="address-fields">
    {original && !original.current && <div className="notice"><strong>Địa chỉ đã lưu</strong>
      <p>{original.address}</p><p>Hãy xác nhận tỉnh và xã hiện tại rồi điền lại phần địa chỉ chi tiết.</p></div>}
    <div className="columns">
      <Field label="Tên người nhận" required maxLength={100} autoComplete="name" value={draft.recipient} onChange={e => change('recipient', e.target.value)}/>
      <Field label="Số điện thoại" required type="tel" autoComplete="tel" maxLength={15} value={draft.phone} onChange={e => change('phone', e.target.value)}/>
    </div>
    <UnitSelect label="Tỉnh/thành phố" options={directory.provinces} value={draft.provinceCode}
      change={provinceCode => setDraft(prev => ({ ...prev, provinceCode, wardCode: '' }))}/>
    {province && <UnitSelect key={province.code} label="Xã/phường/đặc khu" options={province.wards} value={draft.wardCode} change={v => change('wardCode', v)}/>}
    <Field label="Địa chỉ chi tiết" required maxLength={350} value={draft.detail} autoComplete="address-line1"
      placeholder="Số nhà, đường, ngõ/hẻm, tòa nhà hoặc thôn/ấp/bản" onChange={e => change('detail', e.target.value)}/>
    <label>Ghi chú giao hàng (tùy chọn)<textarea rows={2} maxLength={500} value={draft.note} onChange={e => change('note', e.target.value)}/></label>
    {draft.detail && <p>Địa chỉ đầy đủ · {formattedAddress(draft, directory.provinces)}</p>}
    <small className="meta">Danh mục {directory.version} · <a href="https://diachiviet.com/du-lieu-mo/">Địa Chỉ Việt</a> · CC BY 4.0</small>
  </div>;
}
