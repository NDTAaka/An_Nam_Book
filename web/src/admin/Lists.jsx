import React, { useState, useEffect } from 'react';
import { api, useLoad, date, money, statuses, categoryArt, fallbackCover } from '../ui.jsx';
import {
  Pager,
  Modal,
  Load,
  Table,
  OrdersTable,
  roles,
  payment,
  workbook,
  useTask,
  Panel,
  useRange,
  Range,
} from './Common.jsx';
import { BookBusiness } from './BookBusiness.jsx';
import { Editor, kinds } from './Editor.jsx';
import { Customer } from './Order.jsx';

const modules = {
  books: 'sách',
  authors: 'tác giả',
  categories: 'danh mục',
  publishers: 'nhà xuất bản',
  coupons: 'mã giảm giá',
  banners: 'banner',
  posts: 'bài viết',
  users: 'nhân viên',
};
const columns = [
  'id',
  'name',
  'author',
  'categoryId',
  'publisherId',
  'isbn',
  'listPrice',
  'price',
  'stock',
  'description',
  'cost',
  'slug',
  'visible',
];
const labels = [
  'Mã sách',
  'Tên sách',
  'Tác giả',
  'Mã danh mục',
  'Mã NXB',
  'ISBN',
  'Giá niêm yết',
  'Giá bán',
  'Tồn kho',
  'Mô tả',
  'Giá nhập',
  'Đường dẫn',
  'Hiển thị',
];
async function importFile(file) {
  const { default: Excel } = await import('exceljs');
  const book = new Excel.Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheet = book.worksheets[0];
  if (!sheet || sheet.rowCount > 301 || labels.some((h, i) => sheet.getRow(1).getCell(i + 1).text !== h))
    throw Error('Sử dụng tiêu đề của tệp xuất Excel và tối đa 300 dòng.');
  const rows = [];
  for (let n = 2; n <= sheet.rowCount; n++) {
    const row = {};
    columns.forEach((key, i) => {
      const cell = sheet.getRow(n).getCell(i + 1);
      if (cell.formula) throw Error('Không hỗ trợ công thức ở dòng ' + n);
      row[key] = ['price', 'stock', 'cost', 'listPrice'].includes(key) ? cell.value : cell.text;
    });
    if (
      !['Có', 'Không'].includes(row.visible) ||
      !row.name ||
      !row.id ||
      !Number.isInteger(row.price) ||
      !Number.isInteger(row.stock)
    )
      throw Error('Kiểm tra mã, tên, giá, tồn và hiển thị ở dòng ' + n);
    row.visible = row.visible === 'Có';
    rows.push(row);
  }
  await api('/admin/books/import', 'POST', { rows });
}
async function exportFile(page, params) {
  const rows = [];
  for (let n = 1; ; n++) {
    const result = await api('/admin/' + page + '?' + new URLSearchParams({ ...params, page: n, size: 100 }));
    rows.push(...result.rows);
    if (rows.length >= result.total || !result.rows.length) break;
  }
  if (page === 'books')
    await workbook('Danh sách sách', {
      Sách: [
        labels,
        ...rows.map((r) => columns.map((k) => (k === 'visible' ? (r.visible ? 'Có' : 'Không') : r[k]))),
      ],
    });
  else
    await workbook('Đơn hàng', {
      'Đơn hàng': [
        [
          'Mã đơn',
          'Ngày',
          'Khách',
          'Điện thoại',
          'Số sách',
          'Tổng',
          'Hình thức',
          'Thanh toán',
          'Trạng thái',
          'Giao hàng',
          'Mã vận đơn',
          'Mã ưu đãi',
          'Giảm',
          'Phí giao',
        ],
        ...rows.map((o) => [
          o.code,
          date(o.createdAt),
          o.user.name,
          o.phone,
          o.items.reduce((sum, i) => sum + i.quantity, 0),
          o.total,
          o.method,
          payment[o.payment],
          statuses[o.status],
          o.carrier,
          o.tracking,
          o.coupon,
          o.discount,
          o.shippingFee,
        ]),
      ],
    });
}
function Movements({ id }) {
  const [range, set] = useRange(),
    [page, go] = useState(1);
  const state = useLoad('/admin/movements?' + new URLSearchParams({ ...range, productId: id, page }));
  return (
    <Panel title={'Biến động kho ' + id}>
      <Range
        range={range}
        set={(v) => {
          go(1);
          set(v);
        }}
      />
      <Load state={state}>
        {(r) => (
          <>
            <p>{r.stats.map((s) => kinds[s.kind] + ' ' + s._sum.delta).join(' · ')}</p>
            <Table
              heads={[
                'Lúc',
                'Mã sách',
                'Loại',
                'Trước',
                'Thay đổi',
                'Sau',
                'Người thực hiện',
                'Lý do',
                'Đơn',
              ]}
              rows={r.rows}
              render={(m) => [
                date(m.at),
                m.productId,
                kinds[m.kind],
                m.before,
                m.delta,
                m.after,
                m.actor,
                m.reason,
                m.orderId && <a href={'/admin/orders/' + m.orderId}>Xem đơn</a>,
              ]}
            />
            <Pager page={page} set={go} total={r.total} />
          </>
        )}
      </Load>
    </Panel>
  );
}
function thumb(url, title = '') {
  return url && <img className="thumb" loading="lazy" decoding="async" src={url} alt={title} onError={fallbackCover} />;
}
export function Lists({ page, query, user }) {
  const [params, setParams] = useState(() => {
    const q = new URLSearchParams(query);
    return {
      page: 1,
      q: q.get('q') || '',
      stock: q.get('stock') || '',
      ...(page === 'books' ? { source: q.get('source') || '', missing: q.get('missing') || '' } : {}),
      status: q.get('status') || '',
      payment: q.get('payment') || '',
    };
  });
  const [term, search] = useState(params.q || ''),
    [edit, setEdit] = useState(null),
    [selection, select] = useState([]),
    [bulk, setBulk] = useState(null);
  const [profile, showProfile] = useState(null),
    [product, showProduct] = useState('');
  const task = useTask(),
    state = useLoad('/admin/' + page + '?' + new URLSearchParams(params));
  const options = useLoad(
    ['books', 'categories', 'coupons'].includes(page)
      ? '/admin/options'
      : page === 'inventory'
        ? '/admin/alerts'
        : null,
  );
  const refs = options.data;
  const update = (values) => {
    setParams((prev) => ({ ...prev, page: 1, ...values }));
    select([]);
  };
  useEffect(() => {
    if ((params.q || '') === term) return;
    const timer = setTimeout(() => update({ q: term }), 320);
    return () => clearTimeout(timer);
  }, [term]);
  function refresh() {
    state.retry();
    options.retry();
    select([]);
    setEdit(null);
  }
  const open = (row, readOnly = false) => setEdit({ row, readOnly });
  const filter = (key, label, values) => (
    <select aria-label={label} value={params[key] || ''} onChange={(e) => update({ [key]: e.target.value })}>
      <option value="">{label}</option>
      {Object.entries(values).map(([v, text]) => (
        <option key={v} value={v}>
          {text}
        </option>
      ))}
    </select>
  );
  const input = (key, label, type) => (
    <label>
      {label}
      <input
        type={type}
        min={type === 'number' ? 0 : undefined}
        value={params[key] || ''}
        onChange={(e) => update({ [key]: e.target.value })}
      />
    </label>
  );
  function actions(row) {
    const disabled = row.id === user.id && page === 'users';
    return (
      <div className="tools">
        {page === 'customers' ? (
          <button className="plain" onClick={() => showProfile(row)}>
            Hồ sơ
          </button>
        ) : page === 'inventory' ? (
          <button className="plain" onClick={() => showProduct(row.id)}>
            Lịch sử
          </button>
        ) : (
          page !== 'users' && (
            <button className="plain" onClick={() => open(row, true)}>
              Xem
            </button>
          )
        )}
        {!disabled && !row.deletedAt && (
          <button onClick={() => open(row)}>
            {page === 'inventory' ? 'Giao dịch' : page === 'customers' ? 'Đổi trạng thái' : 'Sửa'}
          </button>
        )}
        {page === 'books' && (
          <button
            className="plain"
            onClick={() => {
              select([row.id]);
              setBulk(row.deletedAt ? 'restore' : row.visible ? 'hide' : 'show');
            }}
          >
            {row.deletedAt ? 'Khôi phục' : row.visible ? 'Ẩn' : 'Hiện'}
          </button>
        )}
      </div>
    );
  }
  function table(rows) {
    if (page === 'orders') return <OrdersTable rows={rows} />;
    const all = (
      <input
        type="checkbox"
        aria-label="Chọn tất cả"
        checked={!!rows.length && selection.length === rows.length}
        onChange={(e) => select(e.target.checked ? rows.map((r) => r.id) : [])}
      />
    );
    const definitions = {
      books: [
        [
          all,
          'Bìa',
          'Mã',
          'Tên sách',
          'ISBN',
          'Tác giả',
          'Danh mục',
          'Nhà xuất bản',
          'Giá gốc',
          'Giá bán',
          'Tồn',
          'Đã bán',
          'Trạng thái',
        ],
        (r) => [
          <input
            type="checkbox"
            aria-label={'Chọn ' + r.id}
            checked={selection.includes(r.id)}
            onChange={(e) =>
              select(e.target.checked ? [...selection, r.id] : selection.filter((v) => v !== r.id))
            }
          />,
          thumb(r.coverUrl || categoryArt(r.categoryId), r.name),
          <>
            {r.id}
            <br />
            <small>{r.source === 'DEMO' ? 'Sách mẫu' : r.source === 'MANUAL' ? 'Nhập tay' : r.source}</small>
          </>,
          <>
            {r.name}
            {(r.categoryInferred || r.category?.name === 'Sách khác') && <small className="review-flag">Chờ duyệt danh mục</small>}
          </>,
          r.isbn,
          r.author,
          r.category.name,
          r.publisher?.name,
          r.listPrice == null ? '—' : money(r.listPrice),
          r.price == null ? 'Chưa nhập' : money(r.price),
          r.stock ?? 'Chưa nhập',
          r.sold,
          r.deletedAt ? 'Đã xóa' : r.publication === 'DRAFT' ? 'Bản nháp' : r.visible ? 'Đang bán' : 'Ẩn',
        ],
      ],
      inventory: [
        ['Mã', 'Tên sách', 'Tồn', 'Ngưỡng', 'Tình trạng'],
        (r) => [
          r.id,
          r.name,
          r.stock,
          r.minStock ?? 'Mặc định',
          r.stock == null
            ? 'Chưa nhập'
            : !r.stock
              ? 'Hết hàng'
              : r.stock <= (r.minStock ?? refs?.threshold ?? 5)
                ? 'Sắp hết'
                : 'Còn hàng',
        ],
      ],
      customers: [
        [
          '',
          'Họ tên',
          'Email',
          'Điện thoại',
          'Đăng ký',
          'Số đơn',
          'Chi tiêu',
          'Mua gần nhất',
          'Nhóm',
          'Trạng thái',
        ],
        (r) => [
          <span className="avatar">{r.name[0]}</span>,
          r.name,
          r.email,
          r.phone,
          r.createdAt && date(r.createdAt),
          r._count.orders,
          money(r.spent),
          r.last && date(r.last),
          r.segment,
          r.locked ? 'Đã khóa' : 'Hoạt động',
        ],
      ],
      users: [
        ['Họ tên', 'Email', 'Vai trò', 'Trạng thái'],
        (r) => [r.name, r.email, roles[r.role], r.locked ? 'Đã khóa' : 'Hoạt động'],
      ],
      coupons: [
        ['Mã', 'Giảm', 'Đơn tối thiểu', 'Đã dùng', 'Kết thúc', 'Trạng thái'],
        (r) => [
          r.code,
          r.kind === 'percent'
            ? r.value + '%'
            : r.kind === 'shipping'
              ? 'Miễn phí giao hàng'
              : money(r.value),
          money(r.minimum),
          r.used + ' / ' + r.quota,
          date(r.end),
          r.visible ? 'Bật' : 'Tắt',
        ],
      ],
      reviews: [
        ['Sách', 'Người đánh giá', 'Số sao', 'Đã mua', 'Trạng thái'],
        (r) => [
          r.product.name,
          r.user.name,
          r.stars,
          r.purchased ? 'Có' : 'Chưa',
          r.visible ? 'Đã duyệt' : 'Ẩn',
        ],
      ],
      banners: [
        ['Ảnh', 'Tiêu đề', 'Thứ tự', 'Từ', 'Đến', 'Trạng thái'],
        (r) => [thumb(r.image), r.title, r.position, date(r.start), date(r.end), r.visible ? 'Bật' : 'Tắt'],
      ],
      posts: [
        ['Ảnh', 'Tiêu đề', 'Chủ đề', 'Ngày tạo', 'Trạng thái'],
        (r) => [thumb(r.image), r.title, r.tag, date(r.createdAt), r.visible ? 'Đã xuất bản' : 'Bản nháp'],
      ],
      audit: [
        ['Lúc', 'Thao tác', 'Người thực hiện', 'Đối tượng'],
        (r) => [date(r.at), r.action, r.actor, r.target],
      ],
    };
    const [heads, render] = definitions[page] || [
      ['Ảnh', 'Tên', 'Sách liên quan', 'Thứ tự', 'Trạng thái'],
      (r) => [thumb(r.image), r.name, r._count.products, r.position, r.visible ? 'Hiển thị' : 'Đã ẩn'],
    ];
    if (page === 'audit') return <Table {...{ rows, heads, render }} />;
    return <Table rows={rows} heads={[...heads, 'Thao tác']} render={(r) => [...render(r), actions(r)]} />;
  }
  const bulkNames =
    params.status === 'deleted' ? { restore: 'Khôi phục' } : { show: 'Hiện', hide: 'Ẩn', delete: 'Xóa mềm' };
  return (
    <>
      <div className="tools">
        <input
          type="search"
          placeholder={
            page === 'books' ? 'Tên, ISBN, tác giả…' : page === 'reviews' ? 'Tên sách…' : 'Tìm kiếm…'
          }
          aria-label="Tìm kiếm"
          value={term}
          onChange={(e) => search(e.target.value)}
        />
        {page === 'orders' && (
          <>
            {filter('status', 'Tất cả trạng thái', statuses)}
            {filter('payment', 'Tất cả thanh toán', payment)}
            {input('from', 'Từ', 'date')}
            {input('to', 'Đến', 'date')}
          </>
        )}
        {page === 'reviews' && filter('stars', 'Số sao', { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 })}
        {page === 'customers' && filter('status', 'Trạng thái', { active: 'Hoạt động', locked: 'Đã khóa' })}
        {page === 'books' && (
          <>
            {filter('source', 'Nguồn sách', { FAHASA: 'FAHASA', DEMO: 'Sách mẫu', MANUAL: 'Nhập tay' })}
            {filter('missing', 'Kiểm tra dữ liệu', {
              price: 'Chưa có giá bán',
              stock: 'Chưa nhập tồn',
              details: 'Thiếu thông tin',
              review: 'Chờ duyệt danh mục',
            })}
            {filter('status', 'Trạng thái sách', {
              draft: 'Bản nháp',
              visible: 'Đang bán',
              hidden: 'Ẩn',
              deleted: 'Đã xóa',
            })}
            {filter(
              'categoryId',
              'Danh mục',
              Object.fromEntries((refs?.categories || []).map((c) => [c.id, c.name])),
            )}
            {input('min', 'Giá từ', 'number')}
            {input('max', 'Đến', 'number')}
          </>
        )}
        {['books', 'inventory'].includes(page) && (
          <>
            {filter('stock', 'Tồn kho', { low: 'Sắp hết', empty: 'Hết hàng', available: 'Còn hàng' })}
            {filter('sort', 'Sắp xếp', { name: 'Tên', price: 'Giá', stock: 'Tồn', createdAt: 'Ngày thêm' })}
            {filter('dir', 'Tăng dần', { desc: 'Giảm dần' })}
          </>
        )}
        {modules[page] && <button onClick={() => open({})}>Thêm {modules[page]}</button>}
        {['orders', 'books'].includes(page) && (
          <button
            disabled={task.busy}
            onClick={() =>
              task.run(async () => {
                await exportFile(page, params);
                return 'Đã xuất Excel.';
              })
            }
          >
            Xuất Excel
          </button>
        )}
        {page === 'books' && (
          <>
            <label>
              Nhập Excel
              <input
                disabled={task.busy}
                type="file"
                accept=".xlsx"
                onChange={(e) => {
                  const file = e.target.files[0];
                  e.target.value = '';
                  if (file) setBulk(file);
                }}
              />
            </label>
            {selection.length > 0 &&
              Object.entries(bulkNames).map(([k, v]) => (
                <button key={k} onClick={() => setBulk(k)}>
                  {v} ({selection.length})
                </button>
              ))}
          </>
        )}
      </div>
      {page === 'customers' && (
        <p className="quiet">
          Theo đơn hoàn thành · Lâu chưa mua từ 91 ngày, VIP từ 3 triệu đồng, thường xuyên từ 3 đơn. Các khách
          còn lại thuộc nhóm mới.
        </p>
      )}
      {page === 'books' && <BookBusiness selection={selection} data={state.data} refresh={refresh} />}
      <div className="card">
        <Load state={state}>
          {(result) => (
            <>
              {table(result.rows)}
              <Pager
                size={page === 'books' ? 20 : 15}
                total={result.total}
                page={Number(params.page)}
                set={(page) => update({ page })}
              />
            </>
          )}
        </Load>
      </div>
      {edit && (
        <Editor
          {...edit}
          page={page}
          refs={refs}
          title={edit.readOnly ? 'Chi tiết' : edit.row.id ? 'Cập nhật' : 'Thêm ' + modules[page]}
          close={() => setEdit(null)}
          saved={() => {
            refresh();
            task.success();
          }}
        />
      )}
      {bulk && (
        <Modal title="Xác nhận thao tác" close={() => setBulk(null)}>
          <p>
            {typeof bulk === 'string'
              ? bulkNames[bulk] + ' ' + selection.length + ' sách?'
              : 'Nhập sách từ ' + bulk.name + '?'}
          </p>
          <button
            disabled={task.busy}
            onClick={() =>
              task.run(async () => {
                if (typeof bulk === 'string')
                  await api('/admin/books', 'PATCH', { ids: selection, action: bulk });
                else await importFile(bulk);
                setBulk(null);
                refresh();
              })
            }
          >
            Xác nhận
          </button>
          {task.toast}
        </Modal>
      )}
      {profile && <Customer row={profile} close={() => showProfile(null)} />}
      {page === 'inventory' && (
        <Movements key={product + state.data?.rows?.map((r) => r.stock)} id={product} />
      )}
      {page === 'users' && (
        <Panel title="Nhật ký quản trị">
          <Lists page="audit" user={user} />
        </Panel>
      )}
      {!bulk && task.toast}
    </>
  );
}
