import { db } from '../api/prisma/store.js';
import { hashPassword } from '../api/src/security.js';
import assert from 'node:assert/strict';

const { DATABASE_URL, SIM_ADMIN_EMAIL, SIM_ADMIN_PASSWORD } = process.env;
assert(/^\/ans_sim_\d+$/.test(new URL(DATABASE_URL).pathname), 'Cần database mô phỏng riêng.');
const email = SIM_ADMIN_EMAIL?.trim().toLowerCase();
assert(/^[^@\s]+@[^@\s]+\.(test|invalid)$/.test(email), 'Dùng địa chỉ thử có đuôi .test hoặc .invalid.');
assert(SIM_ADMIN_PASSWORD?.length >= 16, 'Dùng mật khẩu thử ngẫu nhiên dài ít nhất 16 ký tự.');
try {
  assert(await db.researchRun.count({ where: { kind: 'simulation' } }), 'Chưa có bộ dữ liệu mô phỏng.');
  const passwordHash = await hashPassword(SIM_ADMIN_PASSWORD);
  await db.user.create({
    data: {
      email,
      passwordHash,
      name: 'Quản trị thực nghiệm',
      role: 'admin',
      emailVerified: true,
      analytics: false,
    },
  });
  console.log('Đã tạo tài khoản quản trị thử nghiệm riêng.');
} finally {
  await db.$disconnect();
}
