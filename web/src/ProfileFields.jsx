import React from 'react';
import { Field } from './ui.jsx';

export function ProfileFields({ user = {} }) {
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0,10);
  return <>
    <Field label="Họ tên" name="name" autoComplete="name" maxLength={100} required defaultValue={user.name}/>
    <Field label="Số điện thoại" name="phone" autoComplete="tel" type="tel" required={!user.id}
      maxLength={24} defaultValue={user.phone || ''}/>
    <div className="columns"><label>Giới tính (tùy chọn)
      <select name="gender" defaultValue={user.gender || ''}><option value="">Chưa chọn</option>
        <option value="nam">Nam</option><option value="nu">Nữ</option><option value="khac">Khác</option></select></label>
      <Field label="Ngày sinh (tùy chọn)" name="birthDate" type="date" min="0001-01-01" max={today} defaultValue={user.birthDate || ''}/>
    </div>
  </>;
}
