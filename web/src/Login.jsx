import React, { useEffect, useState } from 'react';
import { api, Field, go, useAction } from './ui.jsx';

export default function Login({ mode, next, onUser, completed }) {
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [ticket, setTicket] = useState('');
  const [code, setCode] = useState('');
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const action = useAction();
  const login = mode === 'login', register = mode === 'register';
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [seconds, until]);
  async function send() {
    const result = await api('/auth/' + mode + '/otp', 'POST', { email });
    const time = Date.now();
    setNow(time); setUntil(time + 60000); setCode(''); setTicket(''); setStep('code');
    return mode === 'reset' ? '' : result.message;
  }
  async function submit(data) {
    if (login) {
      onUser(await api('/login', 'POST', data));
      go(next?.startsWith('/') ? next : '/');
    } else if (step === 'email') return send();
    else if (step === 'code') {
      const result = await api('/auth/' + mode + '/verify', 'POST', { email, code });
      setCode(''); setTicket(result.ticket); setStep('password');
    } else {
      await api(register ? '/register' : '/reset-password', 'POST', { ...data, email, ticket });
      onUser(); go('/dang-nhap?' + new URLSearchParams({ 'hoan-tat': mode, next }));
    }
  }
  const heading = login ? 'Đăng nhập' : register ? 'Tạo tài khoản' : 'Quên mật khẩu';
  return <section className="panel narrow">
    <h1>{heading}</h1>
    {login && completed === 'reset' && <p role="status">Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.</p>}
    {login && completed === 'register' && <p role="status">Đã tạo tài khoản. Bạn có thể đăng nhập.</p>}
    {!login && step !== 'email' && <p>Email xác minh · <strong>{email}</strong></p>}
    {mode === 'reset' && step !== 'password' && <p>Nếu email đã đăng ký, bạn sẽ nhận được mã xác minh. Nếu chưa thấy thư, hãy kiểm tra thư rác hoặc gửi lại sau 60 giây.</p>}
    <form key={step} onSubmit={event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget));
      action.run(() => submit(data));
    }}>
      {(login || step === 'email') && <Field label="Email" name="email" type="email" autoComplete="email"
        value={email} onChange={e=>setEmail(e.target.value)} required/>}
      {!login && step === 'code' && <Field label="Mã xác minh gồm 6 chữ số" name="code" inputMode="numeric"
        autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value)} required/>}
      {step === 'password' && register && <Field label="Họ tên" name="name" autoComplete="name" required/>}
      {(login || step === 'password') && <Field label={login ? 'Mật khẩu' : 'Mật khẩu mới (ít nhất 10 ký tự)'}
        name="password" type="password" minLength={login ? undefined : 10} maxLength={256}
        autoComplete={login ? 'current-password' : 'new-password'} required/>}
      <button disabled={action.busy}>{login ? heading : step === 'email' ? 'Gửi mã xác minh' :
        step === 'code' ? 'Xác minh' : register ? 'Hoàn tất đăng ký' : 'Đổi mật khẩu'}</button>
    </form>
    <p role="status">{action.message}</p>
    {!login && step !== 'email' && <button className="secondary" disabled={action.busy || seconds > 0}
      onClick={()=>action.run(send)}>{seconds ? 'Gửi lại sau ' + seconds + ' giây' : 'Gửi lại mã'}</button>}
    {login ? <p><a href={'/dang-ky?next='+encodeURIComponent(next)}>Đăng ký tài khoản mới</a> · <a href={'/quen-mat-khau?next='+encodeURIComponent(next)}>Quên mật khẩu?</a></p> :
      <p><a href={'/dang-nhap?next='+encodeURIComponent(next)}>Về trang đăng nhập</a></p>}
  </section>;
}
