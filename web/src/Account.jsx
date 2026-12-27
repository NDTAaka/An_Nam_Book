import {Picks} from './Store.jsx';
import React, { useState } from 'react';
import { Field, Result, api, useAction, useLoad } from './ui.jsx';
import { AddressForm, DeliveryText, draftAddress } from './AddressForm.jsx';
import { Orders } from './Orders.jsx';
import { Favorites, Heart } from './Favorites.jsx';
import { ProfileFields } from './ProfileFields.jsx';

function Profile({ user, onProfile }) {
  const action = useAction(), addresses = useLoad('/addresses');
  const primary = addresses.data?.find(row => row.isDefault);
  return <section className="panel"><h2>Hồ sơ cá nhân</h2>
    <form onSubmit={e => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.currentTarget));
      action.run(async () => { onProfile(await api('/profile', 'PATCH', data)); return 'Đã lưu thông tin cá nhân.'; });
    }}>
      <Field label={user.emailVerified ? 'Email đã xác minh' : 'Email tài khoản'} value={user.email} readOnly/>
      <ProfileFields key={JSON.stringify(user)} user={user}/>
      <div className="actions"><button disabled={action.busy}>Lưu thay đổi</button>
        <button type="reset" className="secondary" disabled={action.busy}>Hủy</button></div><p role="status">{action.message}</p>
    </form>{primary && <section><h3>Địa chỉ mặc định</h3><DeliveryText row={primary}/></section>}</section>;
}
function ChangePassword({ signedOut }) {
  const action = useAction();
  return <section className="panel"><h2>Đổi mật khẩu</h2><form onSubmit={e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    action.run(async () => { await api('/profile/password','POST',data); signedOut(); });
  }}>
    <Field label="Mật khẩu hiện tại" name="currentPassword" type="password" autoComplete="current-password" required/>
    <Field label="Mật khẩu mới" name="password" type="password" autoComplete="new-password" minLength={10} maxLength={256} required/>
    <Field label="Xác nhận mật khẩu mới" name="confirmation" type="password" autoComplete="new-password" required/>
    <button disabled={action.busy}>Đổi mật khẩu</button><p role="status">{action.message}</p>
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
export default function Account({ tab, user, onProfile, signedOut }) {
  const tabs = [['thong-tin','Hồ sơ cá nhân'],['dia-chi','Sổ địa chỉ'],['yeu-thich','Yêu thích'],['don-mua','Đơn hàng của tôi'],['mat-khau','Đổi mật khẩu']];
  return <><h1>Tài khoản</h1><div className="account-layout">
    <nav className="account-sidebar" aria-label="Tài khoản"><h2>{user.name}</h2>{tabs.map(([id,label]) =>
      <a key={id} href={'/tai-khoan?muc='+id} aria-current={(tab || 'thong-tin') === id ? 'page' : undefined}>{id === 'yeu-thich' && <Heart/>}{label}</a>)}</nav>
    <div>{tab === 'yeu-thich' ? <Favorites key={user.id}/> : tab === 'don-mua' ? <Orders embedded/> : tab === 'dia-chi' ? <AddressBook user={user}/> :
      tab === 'mat-khau' ? <ChangePassword signedOut={signedOut}/> : <Profile user={user} onProfile={onProfile}/>}</div>
  </div><Picks source="personalized" title="Gợi ý theo sở thích"/><Picks source="purchases" title="Từ những cuốn bạn đã mua"/></>;
}
