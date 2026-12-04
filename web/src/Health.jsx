import React, { useEffect, useState } from 'react';



const messages = {
  loading: 'Đang kiểm tra kết nối…',
  online: 'API đã kết nối',
  offline: 'Không thể kết nối với API. Hãy kiểm tra máy chủ rồi thử lại.',
};

export default function Health() {
  const [status, setStatus] = useState('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    let active = true;

    async function checkHealth() {
      try {
        const response = await fetch('/api/health', {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok || (await response.json())?.status !== 'ok') {
          throw new Error('Phản hồi API không hợp lệ');
        }
        if (active) setStatus('online');
      } catch {
        if (active) setStatus('offline');
      } finally {
        clearTimeout(timeout);
      }
    }

    checkHealth();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  function retry() {
    setStatus('loading');
    setAttempt(value => value + 1);
  }

  return (
    <>
        <h1>Kết nối hệ thống</h1>
        <section aria-labelledby="api-title">
          <div>
            <h2 id="api-title">Máy chủ nhà sách</h2>
            <code>GET /api/health</code>
          </div>
          <div className="actions">
            <p role="status" data-state={status}>{messages[status]}</p>
            <button onClick={retry} disabled={status === 'loading'}>Kiểm tra lại</button>
          </div>
        </section>
    </>
  );
}
