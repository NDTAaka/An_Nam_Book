import React, { useState } from 'react';
import ArticleBody from '../ArticleBody.jsx';
import { api, fallbackCover, useLoad, Result } from '../ui.jsx';
import { roles, useTask, Modal } from './Common.jsx';
function ArticleEditor({ value, disabled, update }) {
  const ref = React.useRef(null);
  function format(marker) {
    const { selectionStart: start, selectionEnd: end } = ref.current;
    const selected = value.slice(start, end) || 'Nội dung';
    const head = value.slice(0, start);
    const insert =
      marker === '**'
        ? marker + selected + marker
        : (head && !head.endsWith('\n') ? '\n' : '') +
          selected
            .split('\n')
            .map((s) => marker + s)
            .join('\n');
    update('content', head + insert + value.slice(end));
    requestAnimationFrame(() => {
      const field = ref.current;
      field?.focus();
      const offset = head.length + insert.indexOf(selected.split('\n')[0]);
      field?.setSelectionRange(offset, offset + selected.length);
    });
  }
  return (
    <div className="wide">
      {!disabled && (
        <div className="tools">
          <button type="button" onClick={() => format('## ')}>
            Tiêu đề phụ
          </button>
          <button type="button" onClick={() => format('**')}>
            In đậm
          </button>
          <button type="button" onClick={() => format('- ')}>
            Danh sách
          </button>
        </div>
      )}
      <label>
        Nội dung bài viết
        <textarea
          ref={ref}
          rows={12}
          name="content"
          required
          maxLength={50000}
          value={value || ''}
          disabled={disabled}
          onChange={(e) => update('content', e.target.value)}
        />
      </label>
      <details open={disabled}>
        <summary>Xem trước nội dung</summary>
        <ArticleBody content={value || ''} />
      </details>
    </div>
  );
}
export const kinds = {
  in: 'Nhập kho',
  out: 'Xuất kho',
  adjust: 'Điều chỉnh tồn',
  threshold: 'Đặt ngưỡng cảnh báo',
  sale: 'Bán sách',
  return: 'Hoàn kho',
};
const slugify = (v) =>
  v
    .normalize('NFD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const state = ['visible', 'Hiển thị', 'checkbox'],
  period = [
    ['start', 'Bắt đầu', 'datetime-local', true],
    ['end', 'Kết thúc', 'datetime-local', true],
  ];
const name = ['name', 'Tên', 'text', true],
  position = ['position', 'Thứ tự', 'number'],
  image = ['image', 'Hình ảnh', 'image'];
const heading = ['title', 'Tiêu đề', 'text', true],
  slug = ['slug', 'Đường dẫn', 'text', true];
const lock = [
  ['locked', 'Khóa tài khoản', 'checkbox'],
  ['reason', 'Lý do', 'textarea', true],
];
const info = ['description', 'Mô tả', 'textarea'];
const taxonomy = [name, position, image, info, state];
const options = (rows) =>
  Object.fromEntries((rows || []).map((r) => [r.id, r.name + (r.visible ? '' : ' (đã ẩn)')]));
function schema(page, row, refs) {
  const categories = options(refs?.categories?.filter((c) => c.id !== row.id));
  const forms = {
    books: [
      ['id', 'Mã sách', 'text', true],
      ['name', 'Tên sách', 'text', true],
      slug,
      ['isbn', 'ISBN'],
      ['author', 'Tác giả (phân cách bằng dấu chấm phẩy)', 'authors', true],
      ['categoryId', 'Danh mục', categories, true],
      ...(row.categoryInferred ? [['confirmCategory', 'Xác nhận danh mục AI đề xuất', 'checkbox']] : []),
      ['publisherId', 'Nhà xuất bản', options(refs?.publishers)],
      ['releasedAt', 'Ngày phát hành', 'date'],
      ['year', 'Năm xuất bản', 'number'],
      ['language', 'Ngôn ngữ'],
      ['pages', 'Số trang', 'number'],
      ['dimensions', 'Kích thước'],
      ['weight', 'Trọng lượng (g)', 'number'],
      ['binding', 'Loại bìa'],
      ['cost', 'Giá nhập', 'number'],
      ['listPrice', 'Giá niêm yết', 'number'],
      ['price', 'Giá bán / khuyến mãi', 'number'],
      ['stock', 'Tồn kho', 'number'],
      ['coverUrl', 'Bìa chính', 'image'],
      ['gallery', 'Ảnh phụ', 'gallery'],
      ['summary', 'Mô tả ngắn', 'textarea'],
      ['description', 'Nội dung chi tiết', 'textarea', true],
      ['keywords', 'Từ khóa'],
      ['featured', 'Sách nổi bật', 'checkbox'],
      ['isNew', 'Sách mới', 'checkbox'],
      ['visible', 'Đang kinh doanh', 'checkbox'],
    ],
    categories: [...taxonomy, ['parentId', 'Danh mục cha', categories]],
    authors: taxonomy,
    publishers: taxonomy,
    inventory: [
      ['kind', 'Giao dịch', Object.fromEntries(Object.entries(kinds).slice(0, 4)), true],
      ['quantity', 'Số lượng / mức tồn mới', 'number', true],
      ['reason', 'Lý do', 'textarea', true],
    ],
    users: row.id
      ? [['role', 'Vai trò', roles, true], ...lock]
      : [
          name,
          ['email', 'Email', 'email', true],
          ['password', 'Mật khẩu ban đầu', 'password', true],
          ['role', 'Vai trò', roles, true],
        ],
    customers: lock,
    reviews: [
      ['reply', 'Phản hồi', 'textarea'],
      ['visible', 'Duyệt hiển thị', 'checkbox'],
    ],
    banners: [heading, info, image, ['link', 'Liên kết nội bộ', 'text', true], ...period, position, state],
    posts: [
      heading,
      slug,
      ['tag', 'Danh mục bài viết', 'text', true],
      image,
      ['summary', 'Tóm tắt', 'textarea', true],
      ['content', 'Nội dung bài viết', 'textarea', true],
      ['seoTitle', 'Tiêu đề SEO'],
      ['seoDescription', 'Mô tả SEO', 'textarea'],
      ['visible', 'Xuất bản', 'checkbox'],
    ],
    coupons: [
      ['code', 'Mã giảm giá', 'text', true],
      [
        'kind',
        'Hình thức',
        { percent: 'Phần trăm', fixed: 'Số tiền cố định', shipping: 'Miễn phí giao hàng' },
        true,
      ],
      ['value', 'Mức giảm', 'number'],
      ['minimum', 'Đơn tối thiểu', 'number', true],
      ['maximum', 'Giảm tối đa', 'number'],
      ['quota', 'Tổng lượt', 'number', true],
      ['perUser', 'Lượt mỗi khách', 'number', true],
      ...period,
      ['books', 'Mã sách, cách nhau bằng dấu phẩy', 'ids'],
      ['categories', 'Danh mục áp dụng', 'multiple'],
      state,
    ],
    settings: [
      ['name', 'Tên cửa hàng', 'text', true],
      ['logo', 'Logo', 'image'],
      ['email', 'Email liên hệ', 'email'],
      ['hotline', 'Hotline'],
      ['address', 'Địa chỉ'],
      ['social', 'Liên kết mạng xã hội', 'url'],
      ['shippingFee', 'Phí giao hàng', 'number', true],
      ['freeAt', 'Miễn phí từ (0 để tắt)', 'number', true],
      ['minStock', 'Ngưỡng cảnh báo tồn', 'number', true],
      ['notifications', 'Thông báo đơn hàng và kho', 'checkbox'],
      ['returns', 'Chính sách đổi trả', 'textarea'],
      ['delivery', 'Chính sách giao hàng', 'textarea'],
    ],
  };
  return forms[page];
}
function localTime(v) {
  return v ? new Date(+new Date(v) + 25200000).toISOString().slice(0, 16) : '';
}
function readImage(file) {
  if (file.size > 1300000) throw Error('Chọn ảnh dưới 1,3 MB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('Không đọc được ảnh.'));
    reader.readAsDataURL(file);
  });
}
function BookPreview({ row, full }) {
  const similar = useLoad(full ? '/admin/books/' + row.id + '/similar' : null);
  return (
    <section className="book-preview">
      {row.coverUrl && <img onError={fallbackCover} src={row.coverUrl} loading="lazy" alt={'Bìa ' + row.name} />}
      <div>
        <strong>{row.name}</strong>
        <p>{row.author}</p>
        {row.importInfo?.originalAuthor && row.importInfo.originalAuthor !== row.author && (
          <p>Ghi công gốc · {row.importInfo.originalAuthor}</p>
        )}
        <p>Nhà cung cấp · {row.supplier?.name}</p>
        {row.category?.name==='Sách khác' && <p className="review-flag">Cần kiểm tra danh mục. Gợi ý từ AI · {row.importInfo?.suggestedCategory}</p>}
        {row.categoryInferred && (
          <p className="review-flag">
            AI đề xuất {row.category.name}. Hãy kiểm tra trước khi hiện sách.
            {row.importInfo?.similarity != null && (
              <>
                {' '}
                Độ tương đồng cosine{' '}
                {row.importInfo.similarity.toLocaleString('vi-VN', { maximumFractionDigits: 3 })}.
              </>
            )}
          </p>
        )}
      </div>
      {full && (
        <div className="wide">
          <p style={{ whiteSpace: 'pre-wrap' }}>{row.description}</p>
          <strong>Sách tương tự theo nội dung</strong>
          <Result state={similar}>
            {(rows) => (
              <ul>
                {rows.map((b) => (
                  <li key={b.id}>
                    {b.name} · {b.score.toLocaleString('vi-VN', { maximumFractionDigits: 3 })}
                  </li>
                ))}
              </ul>
            )}
          </Result>
        </div>
      )}
    </section>
  );
}
export function Editor({ page, row, refs, title, close, saved, readOnly = false }) {
  const fields = schema(page, row, refs),
    task = useTask();
  const [requestId] = useState(() => crypto.randomUUID());
  const [form, set] = useState(() => ({
    visible: page !== 'posts' && page !== 'reviews',
    stock: 0,
    position: 0,
    minimum: 0,
    perUser: 1,
    shippingFee: 0,
    freeAt: 0,
    minStock: 5,
    notifications: true,
    ...row,
    ...row.details,
    slug: row.slug || slugify(row.name || row.title || ''),
    listPrice: row.listPrice,
    start: localTime(row.start),
    end: localTime(row.end),
    releasedAt: row.releasedAt?.slice(0, 10),
  }));
  function update(key, value) {
    set((prev) => ({
      ...prev,
      [key]: value,
      ...(!row.id && ['title', 'name'].includes(key) ? { slug: slugify(value) } : {}),
    }));
  }
  function control([key, label, type = 'text', required]) {
    const value = form[key] ?? '';
    const props = {
      required,
      disabled: readOnly || task.busy,
      value,
      onChange: (e) => update(key, e.target.value),
      name: key,
    };
    if (type === 'checkbox')
      return (
        <input
          type="checkbox"
          checked={!!value}
          disabled={props.disabled}
          onChange={(e) => update(key, e.target.checked)}
        />
      );
    if (type === 'textarea') return <textarea {...props} rows={key === 'content' ? 12 : 3} />;
    if (type === 'multiple')
      return (
        <select
          {...props}
          multiple
          value={value || []}
          onChange={(e) =>
            update(
              key,
              [...e.target.selectedOptions].map((o) => o.value),
            )
          }
        >
          {refs?.categories?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      );
    if (typeof type === 'object')
      return (
        <select {...props}>
          <option value="">Chọn {label.toLowerCase()}</option>
          {Object.entries(type).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      );
    if (type === 'image' || type === 'gallery') {
      const many = type === 'gallery',
        urls = many ? value || [] : value ? [value] : [];
      return (
        <div>
          {urls.map((url, i) => (
            <div key={i}>
              <img className="preview" loading="lazy" src={url} alt={label} />
              {!readOnly && (
                <button
                  type="button"
                  onClick={() => update(key, many ? urls.filter((_, j) => i !== j) : null)}
                >
                  Xóa ảnh
                </button>
              )}
            </div>
          ))}
          {!readOnly && (
            <input
              type="file"
              disabled={task.busy}
              accept="image/png,image/jpeg,image/webp"
              multiple={many}
              onChange={(e) => {
                const files = [...e.target.files];
                e.target.value = '';
                if (files.length)
                  task.run(async () => {
                    const next = [];
                    for (const file of files)
                      next.push((await api('/admin/media', 'POST', { data: await readImage(file) })).url);
                    update(key, many ? [...urls, ...next] : next[0]);
                    return 'Đã tải ảnh.';
                  });
              }}
            />
          )}
        </div>
      );
    }
    return (
      <input
        {...props}
        type={['ids', 'authors'].includes(type) ? 'text' : type}
        min={type === 'number' ? 0 : undefined}
        list={type === 'authors' ? 'author-options' : undefined}
        readOnly={!!row.id && ['code', 'id'].includes(key)}
        pattern={key === 'isbn' ? '[0-9X]{10}|[0-9]{13}' : key === 'id' ? '[a-zA-Z0-9_\\-]+' : undefined}
        minLength={type === 'password' ? 10 : undefined}
      />
    );
  }
  function submit(e) {
    e.preventDefault();
    task.run(async () => {
      const data = {};
      for (const [k, , t] of fields) {
        let v = form[k];
        if (t === 'number') v = v == null || v === '' ? null : Number(v);
        if (t === 'checkbox') v = !!v;
        if (t === 'datetime-local') v = new Date(v + ':00+07:00').toISOString();
        if (t === 'ids')
          v = String(v || '')
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean);
        data[k] = v;
      }
      if (page === 'inventory') data.requestId = requestId;
      if (page === 'books') {
        if (
          data.visible &&
          (data.price == null ||
            (row.source === 'FAHASA' && !data.price) ||
            data.stock == null ||
            (row.categoryInferred && !data.confirmCategory && row.categoryId === data.categoryId))
        )
          throw Error('Hãy nhập giá bán, tồn kho và xác nhận hoặc đổi danh mục.');
        data.updatedAt = row.updatedAt;
        if (data.listPrice != null && data.price > data.listPrice) throw Error('Giá bán vượt giá niêm yết.');
        data.originalStock = row.stock;
        data.details = Object.fromEntries(
          ['year', 'language', 'pages', 'dimensions', 'weight', 'binding', 'summary', 'keywords'].map((k) => [
            k,
            data[k],
          ]),
        );
      }
      if (data.start && data.end && data.start >= data.end)
        throw Error('Thời gian kết thúc phải sau thời gian bắt đầu.');
      const method =
        page === 'settings'
          ? 'PUT'
          : page === 'inventory' || !row.id
            ? 'POST'
            : ['users', 'customers'].includes(page)
              ? 'PATCH'
              : 'PUT';
      const resource = page === 'books' ? 'products' : page;
      await api('/admin/' + resource + (row.id ? '/' + encodeURIComponent(row.id) : ''), method, data);
      saved?.();
    });
  }
  const body = (
    <form className="stack" onSubmit={submit}>
      {page === 'books' && row.source === 'FAHASA' && <BookPreview row={row} full={readOnly} />}
      <datalist id="author-options">
        {refs?.authors
          ?.filter((a) => a.visible)
          .map((a) => (
            <option key={a.id} value={a.name} />
          ))}
      </datalist>
      {page === 'reviews' && (
        <p>
          {row.user.name} · {row.content}
        </p>
      )}
      {page === 'inventory' && (
        <p>
          {row.name} · {row.stock == null ? 'Chưa nhập tồn kho' : 'Tồn ' + row.stock + ' cuốn'}
        </p>
      )}
      {row.lockReason && <p>Lý do gần nhất · {row.lockReason}</p>}
      <div className="fields">
        {fields.map((f) =>
          f[0] === 'content' && page === 'posts' ? (
            <ArticleEditor
              key="content"
              value={form.content}
              disabled={readOnly || task.busy}
              update={update}
            />
          ) : (
            <label key={f[0]} className={f[2] === 'textarea' ? 'wide' : ''}>
              {f[1]}
              {control(f)}
            </label>
          ),
        )}
      </div>
      {page === 'banners' && form.image && (
        <div>
          <h2>{form.title}</h2>
          <img className="preview" src={form.image} alt="Xem trước" />
          <p>{form.description}</p>
        </div>
      )}
      {!readOnly && (
        <button disabled={task.busy}>{page === 'inventory' ? 'Xác nhận giao dịch' : 'Lưu thay đổi'}</button>
      )}
      {task.toast}
    </form>
  );
  return page === 'settings' ? (
    <section className="card">{body}</section>
  ) : (
    <Modal title={title} close={close}>
      {body}
    </Modal>
  );
}
