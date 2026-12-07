import React, { useState } from 'react';
import { Field, Result, api, useAction, useLoad } from './ui.jsx';
import { AddressForm, DeliveryText, draftAddress } from './AddressForm.jsx';
import { Orders } from './Orders.jsx';

function Profile({ user, onProfile }) {
  const action = useAction();
  return <section className="panel"><h2>Thông tin cá nhân</h2>
    <form onSubmit={e => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget));
      action.run(async () => { onProfile(await api('/profile', 'PATCH', data)); return 'Đã lưu thông tin cá nhân.'; });
    }}>
      <Field label="Họ tên" name="name" autoComplete="name" maxLength={100} required defaultValue={user.name}/>
      <Field label={user.emailVerified ? 'Email đã xác minh' : 'Email tài khoản'} value={user.email} readOnly/>
      <Field label="Số điện thoại" name="phone" type="tel" autoComplete="tel" maxLength={15} defaultValue={user.phone || ''}/>
      <button disabled={action.busy}>Lưu thông tin</button><p role="status">{action.message}</p>
    </form></section>;
}
function AddressBook({ user }) {
  const rows = useLoad('/addresses'), directory = useLoad('/address-directory'), action = useAction();
  const [edit, setEdit] = useState(null), [draft, setDraft] = useState(null);
  function open(row) { setEdit(row); setDraft(draftAddress(user, row)); }
  async function mutate(path, method, data) {
    await api('/addresses' + path, method, data);
    setDraft(null); rows.retry();
    return 'Đã cập nhật sổ địa chỉ.';
  }
  return <section><h2>Sổ địa chỉ</h2>
    <Result state={rows} empty={null}>{addresses => <>
      {!addresses.length && <p className="notice">Bạn chưa lưu địa chỉ nào.</p>}
      {addresses.map(row => <article key={row.id} className="panel address-card">
        {row.isDefault && <small className="default-address">Mặc định</small>}<DeliveryText row={row}/>
        <div className="actions">
          <button className="secondary" disabled={action.busy} onClick={() => open(row)}>Sửa</button>
          {!row.isDefault && <button className="secondary" disabled={action.busy} onClick={() => action.run(() => mutate('/'+row.id+'/default','PUT'))}>Đặt mặc định</button>}
          <button className="text-button" disabled={action.busy} onClick={() => action.run(() => mutate('/'+row.id,'DELETE'))}>Xóa</button>
        </div></article>)}
      {!draft && <button disabled={action.busy} onClick={() => open(null)}>Thêm địa chỉ mới</button>}
    </>}</Result>
    {draft && <section className="panel"><h3>{edit ? 'Sửa địa chỉ' : 'Thêm địa chỉ mới'}</h3>
      <Result state={directory}>{data => <form onSubmit={e => {
        e.preventDefault(); action.run(() => mutate(edit ? '/'+edit.id : '', edit ? 'PUT' : 'POST', draft));
      }}>
        <AddressForm key={edit?.id || 'new'} draft={draft} setDraft={setDraft} directory={data} original={edit}/>
        <div className="actions"><button disabled={action.busy}>Lưu địa chỉ</button>
          <button type="button" className="secondary" disabled={action.busy} onClick={() => setDraft(null)}>Hủy chỉnh sửa</button></div>
      </form>}</Result></section>}
    <p role="status">{action.message}</p></section>;
}
export default function Account({ tab, user, onProfile }) {
  const tabs = [['thong-tin','Thông tin cá nhân'],['dia-chi','Sổ địa chỉ'],['don-mua','Đơn mua']];
  return <><h1>Tài khoản</h1>
    <nav className="tabs" aria-label="Tài khoản">{tabs.map(([id,label]) =>
      <a key={id} href={'/tai-khoan?muc='+id} aria-current={(tab || 'thong-tin') === id ? 'page' : undefined}>{label}</a>)}</nav>
    {tab === 'don-mua' ? <Orders embedded/> : tab === 'dia-chi' ? <AddressBook user={user}/> : <Profile user={user} onProfile={onProfile}/>}
  </>;
}
