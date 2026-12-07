import React, { useState } from 'react';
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
  const [search, setSearch] = useState('');
  const matches = options.filter(row => fold(row.name).includes(fold(search)));
  return <div className="unit-select">
    <Field type="search" label={'Tìm ' + label.toLocaleLowerCase('vi')} value={search}
      placeholder="Gõ có dấu hoặc không dấu" onChange={e => setSearch(e.target.value)}/>
    <label>{label}<select aria-label={label} required value={value} onChange={e => { change(e.target.value); setSearch(''); }}>
      <option value="">Chọn {label.toLocaleLowerCase('vi')}</option>
      {options.filter(row => row.code === value || matches.includes(row)).map(row =>
        <option key={row.code} value={row.code}>{row.name}</option>)}
    </select></label>
    {search && !matches.length && <small role="status">Không tìm thấy kết quả.</small>}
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
    <small className="meta">Danh mục {directory.version} · <a href="https://diachiviet.com/du-lieu-mo/">Địa Chỉ Việt</a> · CC BY 4.0</small>
  </div>;
}
