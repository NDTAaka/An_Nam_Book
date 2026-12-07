import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {client} from './http-client.mjs';
if(process.env.ISOLATED_CHECK!=='1') throw Error('Chỉ đặt đơn thử trên project nghiệm thu.');
const call=client('http://127.0.0.1:3001/api');
const login=await call('/login','POST',{email:'ban2@demo.test',password:process.env.DEMO_PASSWORD});
assert.equal(login.status,200);
const seen=await call('/events','POST',{type:'view_product',productId:'S008',eventId:randomUUID()});
assert.equal(seen.status,200);
const rec=await call('/recommendations');
assert.equal(rec.status,200);
assert.equal(rec.data.version,'popular-v1');
assert.ok(rec.data.items.length>0);
assert.equal((await call('/cart/S008','POST',{quantity:1,eventId:randomUUID()})).status,200);
const result=await call('/orders','POST',{requestId:randomUUID(),quote:(await call('/cart')).data.quote,
  delivery:{recipient:'Kiểm thử',phone:'0900000000',detail:'Đơn thử khi dừng AI và Redis',provinceCode:'01',wardCode:'00004'}});
assert.equal(result.status,200);
assert.equal(result.data.status,'pending');
console.log('PASS · API trả baseline và tạo đơn khi hai container AI và Redis đã dừng.');
