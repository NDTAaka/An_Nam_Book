import directory from '../data/administrative-units.json' with { type: 'json' };
import { db } from '../prisma/store.js';
import { fail, publicUser, string } from './security.js';

export async function lockUser(tx, id) {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id"=${id} FOR UPDATE`;
}
function phoneNumber(value) {
  const phone = string(value, 'số điện thoại', 24).replace(/[ ().-]/g, '').replace(/^\+84/, '0');
  if (!/^0[1-9]\d{8,9}$/.test(phone)) fail(400, 'Số điện thoại cần bắt đầu bằng 0 hoặc +84 và có đủ số.');
  return phone;
}
export function profileData(body) {
  const name = string(body.name, 'họ tên', 100);
  const phone = body.phone === '' ? null : phoneNumber(body.phone);
  const data = { name, phone };
  if (body.gender !== undefined) {
    if (!['','nam','nu','khac'].includes(body.gender)) fail(400, 'Giới tính không hợp lệ.');
    data.gender = body.gender || null;
  }
  if (body.birthDate !== undefined) {
    const value = body.birthDate;
    const date = new Date(value + 'T00:00:00Z');
    const today = new Date(Date.now() + 7*3600000).toISOString().slice(0,10);
    if (value !== '' && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-01' || !Number.isFinite(+date)
      || date.toISOString().slice(0,10) !== value || value > today)) fail(400, 'Ngày sinh không hợp lệ hoặc ở tương lai.');
    data.birthDate = value ? date : null;
  }
  return data;
}
export function destination(raw) {
  const province = directory.provinces.find(p => p.code === raw?.provinceCode);
  const ward = province?.wards.find(w => w.code === raw.wardCode);
  if (!ward) fail(400, 'Hãy chọn xã/phường/đặc khu thuộc tỉnh đã chọn.');
  const detail = string(raw.detail, 'địa chỉ chi tiết', 350);
  return { recipient: string(raw.recipient, 'tên người nhận', 100), phone: phoneNumber(raw.phone),
    provinceCode: province.code, wardCode: ward.code, detail, address: [detail, ward.name, province.name].join(', '),
    note: raw.note ? string(raw.note, 'ghi chú giao hàng', 500) : '' };
}
export async function ownedAddress(tx, userId, id) {
  const address = await tx.address.findFirst({ where: { userId, id: string(id, 'mã địa chỉ') } });
  if (!address) fail(404, 'Địa chỉ không còn trong sổ của bạn.');
  return address;
}
export function isCurrent(row) {
  const p = directory.provinces.find(p => p.code === row.provinceCode);
  const w = p?.wards.find(w => w.code === row.wardCode);
  return Boolean(w && row.address === [row.detail, w.name, p.name].join(', '));
}
// Caller holds the account row lock, including when saving during checkout.
export async function addAddress(tx, userId, data) {
  const isDefault = !await tx.address.count({ where: { userId } });
  return tx.address.create({ data: { ...data, userId, isDefault } });
}
export function installAccount(api, customer) {
  api.get('/address-directory', (_req, res) => res.json(directory));
  api.patch('/profile', customer, async (req, res) => {
    res.json(publicUser(await db.user.update({ where: { id: req.user.id }, data: profileData(req.body) })));
  });
  api.get('/addresses', customer, async (req, res) => {
    const rows = await db.address.findMany({ where: { userId: req.user.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }] });
    res.json(rows.map(row => ({ ...row, current: isCurrent(row) })));
  });
  function mutate(method, path, fn) {
    api[method](path, customer, async (req, res) => {
      const userId = req.user.id;
      res.json(await db.$transaction(async tx => {
        await lockUser(tx, userId);
        const row = req.params.id && await ownedAddress(tx, userId, req.params.id);
        return fn(tx, userId, row, req.body);
      }));
    });
  }
  mutate('post', '/addresses', (tx, userId, _, data) => addAddress(tx, userId, destination(data)));
  mutate('put', '/addresses/:id', (tx, _, row, data) =>
    tx.address.update({ where: { id: row.id }, data: destination(data) }));
  mutate('put', '/addresses/:id/default', async (tx, userId, row) => {
    await tx.address.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
    return tx.address.update({ where: { id: row.id }, data: { isDefault: true } });
  });
  mutate('delete', '/addresses/:id', async (tx, userId, row) => {
    await tx.address.delete({ where: { id: row.id } });
    if (row.isDefault) {
      const next = await tx.address.findFirst({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
      if (next) await tx.address.update({ where: { id: next.id }, data: { isDefault: true } });
    }
    return { deleted: true };
  });
}
