import React, { useState } from 'react';
import { api } from '../ui.jsx';
import { Modal, useTask, workbook } from './Common.jsx';
import './book-business.css';

const columns = {
  id: 'Mã sách',
  price: 'Giá bán',
  stock: 'Tồn kho',
  cost: 'Giá nhập',
  listPrice: 'Giá niêm yết',
};

export async function parseBusiness(file) {
  if (file.size > 3 * 1024 * 1024) throw Error('Chỉ nhận tệp dưới 3 MB.');
  let table;
  if (/\.csv$/i.test(file.name)) {
    const { default: Papa } = await import('papaparse');
    const csv = Papa.parse(await file.text(), { skipEmptyLines: 'greedy' });
    if (csv.errors.length) throw Error('Kiểm tra dấu phân cách và mã hóa CSV UTF-8.');
    table = csv.data;
  } else {
    const { default: Excel } = await import('exceljs');
    const book = new Excel.Workbook();
    await book.xlsx.load(await file.arrayBuffer());
    const sheet = book.worksheets[0];
    if (!sheet || sheet.rowCount > 1001 || sheet.columnCount > 5)
      throw Error('Tối đa 1.000 dòng và 5 cột theo mẫu.');
    table = [];
    sheet.eachRow((row) => {
      const values = Array.from({ length: sheet.columnCount }, (_, i) => {
        const cell = row.getCell(i + 1);
        if (cell.formula) throw Error('Không dùng công thức tại ô ' + cell.address);
        return cell.text;
      });
      table.push(values);
    });
  }
  if (table.length < 2 || table.length > 1001) throw Error('Cần 1 đến 1.000 dòng dữ liệu.');
  const keys = table.shift().map((h) => Object.keys(columns).find((k) => columns[k] === h.trim()));
  if (!keys.includes('id') || keys.includes(undefined) || new Set(keys).size !== keys.length)
    throw Error('Kiểm tra tiêu đề cột theo mẫu giá và tồn kho.');
  const seen = new Set();
  const updates = table
    .map((values, i) => {
      const error = () => Error('Kiểm tra mã sách, cột trống, số nguyên và dòng trùng tại dòng ' + (i + 2));
      if (values.length !== keys.length) throw error();
      const row = {};
      keys.forEach((key, j) => {
        const value = values[j].trim();
        if (!value) return;
        if (key === 'id') row.id = value;
        else if (/^\d+$/.test(value) && Number.isSafeInteger(+value)) row[key] = Number(value);
        else throw error();
      });
      if (!row.id || seen.has(row.id)) throw error();
      seen.add(row.id);
      return row;
    })
    .filter((row) => Object.keys(row).length > 1);
  if (!updates.length) throw Error('Tệp chưa có giá trị cần cập nhật.');
  return updates;
}

export function BookBusiness({ selection, data, refresh }) {
  const [modal, setModal] = useState(null);
  const task = useTask();
  const selected = (data?.rows || []).filter((r) => selection.includes(r.id));
  const close = () => {
    if (!task.busy) setModal(null);
  };
  function submit(e) {
    e.preventDefault();
    const changes = Object.fromEntries(
      [...new FormData(e.currentTarget)].filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)]),
    );
    task.run(async () => {
      const hiding = modal === 'hide';
      let result;
      if (hiding) result = await api('/admin/books/hide-demo', 'POST', { confirm: true });
      else {
        const rows = modal.rows || selected.map(({ id, updatedAt }) => ({ id, updatedAt, ...changes }));
        if (!modal.rows && !Object.keys(changes).length) throw Error('Hãy nhập ít nhất một giá trị.');
        result = await api('/admin/books/business', 'PATCH', { rows });
      }
      setModal(null);
      refresh();
      return (hiding ? 'Đã ẩn ' : 'Đã cập nhật ') + result.count + ' sách.';
    });
  }
  return (
    <section className="business-tools">
      <div className="tools">
        {!!selected.length && (
          <button onClick={() => setModal('manual')}>Sửa giá và kho ({selected.length})</button>
        )}
        <button
          className="plain"
          disabled={task.busy}
          onClick={() =>
            task.run(async () => {
              const books = selected.length ? selected : data?.rows || [];
              await workbook('Giá và tồn kho', {
                'Cập nhật': [Object.values(columns), ...books.map((r) => [r.id])],
              });
              return 'Đã tải mẫu cho các sách được chọn hoặc trang hiện tại.';
            })
          }
        >
          Tải mẫu giá và kho
        </button>
        <label>
          Nhập giá và kho
          <input
            type="file"
            accept=".csv,.xlsx"
            disabled={task.busy}
            onChange={(e) => {
              const file = e.target.files[0];
              e.target.value = '';
              if (file)
                task.run(async () => {
                  const rows = await parseBusiness(file);
                  setModal({ name: file.name, rows });
                  return 'Đã đọc ' + rows.length + ' dòng.';
                });
            }}
          />
        </label>
        {data?.canHideDemo && (
          <button className="plain" onClick={() => setModal('hide')}>
            Ẩn sách mẫu
          </button>
        )}
      </div>
      <small>
        Chọn sách để sửa hàng loạt hoặc nhập tệp Excel, CSV. Ô trống giữ nguyên dữ liệu. Sách nháp cần được
        duyệt trước khi bán.
      </small>
      {modal ? (
        <Modal title={modal === 'hide' ? 'Ẩn toàn bộ sách mẫu?' : 'Cập nhật giá và tồn kho'} close={close}>
          <form className="stack" onSubmit={submit}>
            {modal === 'hide' ? (
              <p>
                Chỉ ẩn sách nguồn DEMO. Đơn hàng và lịch sử vẫn được giữ. Nếu chưa có sách thật được duyệt,
                cửa hàng sẽ trống.
              </p>
            ) : (
              <>
                <p>
                  {modal.rows
                    ? modal.name + ' · ' + modal.rows.length + ' dòng'
                    : selected.length + ' sách đã chọn'}{' '}
                  · Số tồn mới thay thế số hiện tại.
                </p>
                {modal.rows ? (
                  <div className="price-preview">
                    <table>
                      <thead>
                        <tr>
                          {Object.values(columns).map((c) => (
                            <th key={c}>{c}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {modal.rows.map((r) => (
                          <tr key={r.id}>
                            {Object.keys(columns).map((k) => (
                              <td key={k}>{r[k]?.toLocaleString('vi-VN') ?? '—'}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  Object.entries(columns)
                    .slice(1)
                    .map(([key, label]) => (
                      <label key={key}>
                        {label}
                        <input
                          name={key}
                          type="number"
                          min={key === 'price' ? 1 : 0}
                          max={key === 'stock' ? 1000000 : 100000000}
                          placeholder="Giữ nguyên"
                        />
                      </label>
                    ))
                )}
              </>
            )}
            <div className="tools">
              <button type="button" className="plain" disabled={task.busy} onClick={close}>
                Hủy
              </button>
              <button disabled={task.busy}>Xác nhận</button>
            </div>
            {task.toast}
          </form>
        </Modal>
      ) : (
        task.toast
      )}
    </section>
  );
}
