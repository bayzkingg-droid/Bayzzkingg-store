const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = +process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const UP = path.join(DATA, 'uploads');
fs.mkdirSync(UP, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'bayz.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE, wa_number TEXT NOT NULL,
 password_hash TEXT NOT NULL, saldo INTEGER NOT NULL DEFAULT 0 CHECK(saldo>=0),
 role TEXT NOT NULL DEFAULT 'user' CHECK(role IN('super_admin','admin_stok','reseller','user')));
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, nama TEXT NOT NULL, deskripsi TEXT NOT NULL DEFAULT '',
 harga_biasa INTEGER NOT NULL, harga_vip INTEGER NOT NULL, harga_reseller INTEGER NOT NULL,
 stok INTEGER NOT NULL CHECK(stok>=0), file_zip_url TEXT, aktif INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, kode_struk TEXT UNIQUE, user_id INTEGER NOT NULL REFERENCES users(id),
 product_id INTEGER NOT NULL REFERENCES products(id), jumlah_file INTEGER NOT NULL, paket TEXT NOT NULL CHECK(paket IN('biasa','vip+')),
 total_harga INTEGER NOT NULL, wa_number TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN('menunggu_bayar','antrean','diproses','selesai','ditolak')),
 bukti_bayar_url TEXT, zip_url TEXT, token_unduh TEXT UNIQUE, saldo_dipakai INTEGER NOT NULL DEFAULT 0,
 diskon INTEGER NOT NULL DEFAULT 0, komisi INTEGER NOT NULL DEFAULT 0, catatan TEXT,
 dibuat_at INTEGER NOT NULL, expired_at INTEGER NOT NULL, verified_at INTEGER);
CREATE TABLE IF NOT EXISTS redeem_codes(id INTEGER PRIMARY KEY, kode TEXT UNIQUE NOT NULL COLLATE NOCASE,
 jenis_hadiah TEXT NOT NULL CHECK(jenis_hadiah IN('saldo','diskon','file_gratis')), nilai_hadiah INTEGER NOT NULL,
 max_penggunaan INTEGER NOT NULL, sudah_digunakan INTEGER NOT NULL DEFAULT 0, expired_at INTEGER NOT NULL, is_active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS redeem_logs(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), kode TEXT NOT NULL COLLATE NOCASE,
 hadiah TEXT NOT NULL, jenis TEXT NOT NULL, nilai INTEGER NOT NULL, order_id INTEGER, dibuat_at INTEGER NOT NULL, UNIQUE(user_id,kode));
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expired_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);`);

if (!db.prepare('PRAGMA table_info(users)').all().some(c => c.name === 'foto')) db.exec('ALTER TABLE users ADD COLUMN foto TEXT');
db.exec('CREATE TABLE IF NOT EXISTS news(id INTEGER PRIMARY KEY, judul TEXT NOT NULL, isi TEXT NOT NULL, dibuat_at INTEGER NOT NULL)');
if (!db.prepare('PRAGMA table_info(orders)').all().some(c => c.name === 'dihapus')) db.exec('ALTER TABLE orders ADD COLUMN dihapus INTEGER NOT NULL DEFAULT 0');
db.exec('CREATE TABLE IF NOT EXISTS notif(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, pesan TEXT NOT NULL, dibaca INTEGER NOT NULL DEFAULT 0)');
if (!db.prepare('PRAGMA table_info(products)').all().some(c => c.name === 'dihapus')) db.exec('ALTER TABLE products ADD COLUMN dihapus INTEGER NOT NULL DEFAULT 0');
db.exec('CREATE TABLE IF NOT EXISTS wa_log(id INTEGER PRIMARY KEY, order_id INTEGER, kode TEXT, tujuan TEXT, status TEXT, dibuat_at INTEGER)');
for (const k of ['kode_pesanan TEXT', 'selesai_at INTEGER']) if (!db.prepare('PRAGMA table_info(orders)').all().some(c => c.name === k.split(' ')[0])) db.exec('ALTER TABLE orders ADD COLUMN ' + k);
const one = (s, ...a) => db.prepare(s).get(...a);
const all = (s, ...a) => db.prepare(s).all(...a);
const run = (s, ...a) => db.prepare(s).run(...a);
const tx = fn => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
const set = (k, v) => run('INSERT INTO settings VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, v);
const get = k => one('SELECT v FROM settings WHERE k=?', k)?.v;

// ===== WhatsApp via Fonnte. Kegagalan hanya dicatat, pesanan tetap jalan =====
const WA_URL = process.env.WA_URL || 'https://api.fonnte.com/send';
async function kirimWA(orderId, kode, tujuan, message) {
  let status = 'WA terkirim';
  try {
    const key = get('wa_key'); if (!key) throw new Error('API key belum diisi');
    if (!tujuan) throw new Error('nomor tujuan belum diisi');
    const r = await fetch(WA_URL, { method: 'POST', headers: { Authorization: key }, body: new URLSearchParams({ target: tujuan, message }), signal: AbortSignal.timeout(8000) });
    const j = await r.json(); if (!r.ok || !j.status) throw new Error(String(j.reason || 'HTTP ' + r.status));
  } catch (e) { status = 'WA gagal: ' + e.message.slice(0, 80); }
  try { run('INSERT INTO wa_log(order_id,kode,tujuan,status,dibuat_at) VALUES(?,?,?,?,?)', orderId, kode, tujuan || '-', status, Date.now()); } catch (e) { console.error(e); }
  return status;
}

class Err extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }
const must = (ok, msg, code) => { if (!ok) throw new Err(msg, code); };
const int = (v, min, max, label) => { const n = Number(v); must(Number.isInteger(n) && n >= min && n <= max, `${label} harus ${min}–${max}`); return n; };
const str = (v, min, max, label) => { const s = String(v ?? '').trim(); must(s.length >= min && s.length <= max, `${label} harus ${min}–${max} karakter`); return s; };
const wa = v => { let s = String(v ?? '').replace(/[\s\-+]/g, ''); must(/^62\d{8,13}$/.test(s), 'Nomor WhatsApp harus diawali 62, contoh 6281234567890'); return s; };
const uname = v => { const s = String(v ?? ''); must(/^\S{4,20}$/.test(s), 'Username 4–20 karakter tanpa spasi'); return s; };
const hash = p => { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + crypto.scryptSync(p, salt, 64).toString('hex'); };
const verify = (p, h) => { const [s, k] = h.split(':'); return crypto.timingSafeEqual(Buffer.from(k, 'hex'), crypto.scryptSync(p, Buffer.from(s, 'hex'), 64)); };

// Data awal (hanya saat database masih kosong)
if (!one('SELECT 1 FROM users')) {
  for (const [u, role] of [['superadmin', 'super_admin'], ['adminstok', 'admin_stok']]) {
    const pw = process.env[u.toUpperCase() + '_PASSWORD'] || crypto.randomBytes(6).toString('base64url');
    run('INSERT INTO users(username,wa_number,password_hash,role) VALUES(?,?,?,?)', u, '620000000000', hash(pw), role);
    console.log(`Akun awal ${role}: ${u} / ${pw}`);
  }
  run('INSERT INTO products(nama,deskripsi,harga_biasa,harga_vip,harga_reseller,stok) VALUES(?,?,?,?,?,?)',
    'Ress Premium', 'File digital premium, dikirim dalam bentuk ZIP.', 3000, 6000, 2500, 100);
  set('benefit_biasa', 'File sesuai jumlah pesanan\nPengiriman ZIP setelah ACC');
  set('benefit_vip', 'Semua benefit Paket Biasa\nFREE bonus (ubah di Super Admin)');
  set('menit_kunci', '30');
}

function releaseOrder(o, catatan) {
  run("UPDATE orders SET status='ditolak', catatan=? WHERE id=?", catatan, o.id);
  run('UPDATE products SET stok=stok+? WHERE id=?', o.jumlah_file, o.product_id);
  run('UPDATE users SET saldo=saldo+? WHERE id=?', o.saldo_dipakai, o.user_id);
  run('UPDATE redeem_logs SET order_id=NULL WHERE order_id=?', o.id);
}
const sweep = () => { const rows = all("SELECT * FROM orders WHERE status='menunggu_bayar' AND expired_at<?", Date.now());
  if (rows.length) tx(() => rows.forEach(o => releaseOrder(o, 'Kadaluarsa: tidak dibayar tepat waktu'))); };
setInterval(sweep, 60_000).unref();

function saveFile(dataUrl, kind) {
  const b64 = String(dataUrl || '').split(',')[1]; must(b64, 'File wajib diunggah');
  const buf = Buffer.from(b64, 'base64'); let ext;
  if (kind === 'zip') { must(buf.length <= 50e6, 'ZIP maksimal 50 MB'); if (buf.subarray(0, 2).toString() === 'PK') ext = 'zip'; }
  else { must(buf.length <= 5e6, 'Gambar maksimal 5 MB'); const h = buf.subarray(0, 12).toString('hex');
    ext = h.startsWith('89504e47') ? 'png' : h.startsWith('ffd8ff') ? 'jpg' : (h.startsWith('52494646') && h.slice(16) === '57454250') ? 'webp' : null; }
  must(ext, kind === 'zip' ? 'File harus ZIP' : 'Gambar harus PNG, JPG, atau WEBP');
  const name = crypto.randomBytes(18).toString('hex') + '.' + ext; fs.writeFileSync(path.join(UP, name), buf); return name;
}
const TYPES = { zip: 'application/zip', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
function sendFile(res, file, download) {
  must(fs.existsSync(file), 'File tidak ditemukan', 404);
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).slice(1)], 'X-Content-Type-Options': 'nosniff',
    ...(download && { 'Content-Disposition': `attachment; filename="${download}"` }) });
  fs.createReadStream(file).pipe(res);
}

const ORDER_SQL = `SELECT o.*, p.nama AS produk, u.username FROM orders o JOIN products p ON p.id=o.product_id JOIN users u ON u.id=o.user_id`;
const view = o => { const { bukti_bayar_url, zip_url, token_unduh, ...r } = o;
  return { ...r, ada_bukti: !!bukti_bayar_url, link: o.status === 'selesai' ? '/d/' + token_unduh : null }; };
const orderById = id => { const o = one(ORDER_SQL + ' WHERE o.id=?', Number(id)); must(o, 'Pesanan tidak ditemukan', 404); return o; };
const finish = (id, zip) => run("UPDATE orders SET status='selesai', zip_url=?, token_unduh=COALESCE(token_unduh,?), selesai_at=? WHERE id=?", zip, crypto.randomBytes(24).toString('hex'), Date.now(), id);

const routes = [];
const route = (method, pattern, roles, fn) => routes.push({ method, re: new RegExp('^' + pattern + '$'), roles, fn });
const ANY = ['super_admin', 'admin_stok', 'reseller', 'user'], BUYER = ['user', 'reseller'], SUPER = ['super_admin'], STAFF = ['super_admin', 'admin_stok'];

const ranking = () => all(`SELECT u.id, u.username, u.foto, u.wa_number AS wa, SUM(o.jumlah_file) AS file, COUNT(*) AS pesanan FROM orders o JOIN users u ON u.id=o.user_id
  WHERE o.status IN('diproses','selesai') GROUP BY u.id ORDER BY file DESC, u.id`);
const foto = f => f ? '/foto/' + f : null;
route('GET', '/api/home', null, ({ user }) => {
  const rank = ranking(), i = rank.findIndex(r => r.id === user?.id);
  return {
    me: user && { id: user.id, username: user.username, wa_number: user.wa_number, saldo: user.saldo, role: user.role, foto: foto(user.foto), total_file: rank[i]?.file || 0, peringkat: i + 1 || null },
    products: all('SELECT id,nama,deskripsi,harga_biasa,harga_vip,harga_reseller,stok FROM products WHERE aktif=1')
      .map(p => user?.role === 'reseller' ? { ...p, harga_vip: p.harga_reseller + p.harga_vip - p.harga_biasa, harga_biasa: p.harga_reseller, harga_reseller: undefined } : { ...p, harga_reseller: undefined }),
    benefit: { biasa: get('benefit_biasa'), vip: get('benefit_vip') },
    notif: user ? all('SELECT id,pesan FROM notif WHERE user_id=? AND dibaca=0 ORDER BY id DESC', user.id) : [],
    aktivitas: all(`SELECT u.username, u.foto, o.jumlah_file AS file, p.nama AS produk FROM orders o JOIN users u ON u.id=o.user_id JOIN products p ON p.id=o.product_id
      WHERE o.status='selesai' AND o.dihapus=0 ORDER BY COALESCE(o.selesai_at,o.verified_at) DESC, o.id DESC LIMIT 5`)
      .map(a => ({ ...a, foto: foto(a.foto), username: a.username.slice(0, Math.max(1, Math.min(7, a.username.length - 3))) + '***' })),
    news: all('SELECT * FROM news ORDER BY id DESC LIMIT 20'),
    stats: one(`SELECT COUNT(DISTINCT user_id) pembeli, COALESCE(SUM(jumlah_file),0) file, COALESCE(SUM(status='selesai'),0) selesai FROM orders WHERE status IN('diproses','selesai')`),
    top: rank.slice(0, 10).map(t => ({ username: t.username, file: t.file, pesanan: t.pesanan, foto: foto(t.foto), wa: t.wa.slice(0, 2) + '********' + t.wa.slice(-4) })),
  };
});
route('POST', '/api/profile', ANY, ({ body, user }) => {
  const u = uname(body.username), n = wa(body.wa_number);
  must(!one('SELECT 1 FROM users WHERE username=? AND id!=?', u, user.id), 'Username sudah dipakai');
  run('UPDATE users SET username=?, wa_number=? WHERE id=?', u, n, user.id);
  if (body.foto) { const f = saveFile(body.foto); run('UPDATE users SET foto=? WHERE id=?', f, user.id); if (user.foto) fs.rmSync(path.join(UP, user.foto), { force: true }); }
  return { ok: true };
});

const fails = new Map();
function login(res, id) {
  const token = crypto.randomBytes(32).toString('hex');
  run('INSERT INTO sessions VALUES(?,?,?)', token, id, Date.now() + 7 * 864e5);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${process.env.SECURE_COOKIE ? '; Secure' : ''}`);
  return { ok: true };
}
route('POST', '/api/register', null, ({ body, res }) => {
  const u = uname(body.username);
  const p = String(body.password ?? ''), n = wa(body.wa_number);
  must(p.length >= 6 && p.length <= 100, 'Password minimal 6 karakter'); must(p === body.konfirmasi, 'Konfirmasi password tidak sama');
  must(!one('SELECT 1 FROM users WHERE username=?', u), 'Username sudah dipakai');
  return login(res, run('INSERT INTO users(username,wa_number,password_hash) VALUES(?,?,?)', u, n, hash(p)).lastInsertRowid);
});
route('POST', '/api/login', null, ({ body, res, req }) => {
  const key = req.socket.remoteAddress + '|' + String(body.username).toLowerCase(), f = fails.get(key);
  must(!f || f.n < 5 || Date.now() - f.t > 300_000, 'Terlalu banyak percobaan, coba 5 menit lagi', 429);
  const u = one('SELECT * FROM users WHERE username=?', String(body.username ?? ''));
  if (!u || !verify(String(body.password ?? ''), u.password_hash)) { fails.set(key, { n: (f?.n || 0) + 1, t: Date.now() }); throw new Err('Username atau password salah', 401); }
  fails.delete(key); return login(res, u.id);
});
route('POST', '/api/logout', ANY, ({ token }) => (run('DELETE FROM sessions WHERE token=?', token), { ok: true }));
route('POST', '/api/password', ANY, ({ body, user }) => {
  must(verify(String(body.lama ?? ''), user.password_hash), 'Password lama salah');
  run('UPDATE users SET password_hash=? WHERE id=?', hash(str(body.baru, 6, 100, 'Password baru')), user.id); return { ok: true };
});

route('POST', '/api/orders', BUYER, ({ body, user }) => { const o = tx(() => {
  const jumlah = int(body.jumlah, 1, 50, 'Jumlah file'), nomor = wa(body.wa_number);
  must(['biasa', 'vip+'].includes(body.paket), 'Pilih paket');
  const p = one('SELECT * FROM products WHERE id=? AND aktif=1', Number(body.product_id)); must(p, 'Produk tidak tersedia');
  must(p.stok >= jumlah, `Stok tidak cukup (tersisa ${p.stok})`);
  must(one("SELECT COUNT(*) c FROM orders WHERE user_id=? AND status='menunggu_bayar'", user.id).c < 3, 'Selesaikan dulu pesanan yang belum dibayar');
  const reseller = user.role === 'reseller', selisih = p.harga_vip - p.harga_biasa;
  const normal = body.paket === 'vip+' ? p.harga_vip : p.harga_biasa;
  const harga = reseller ? p.harga_reseller + (body.paket === 'vip+' ? selisih : 0) : normal;
  let total = harga * jumlah, diskon = 0, voucher;
  if (body.voucher_id) {
    voucher = one("SELECT * FROM redeem_logs WHERE id=? AND user_id=? AND order_id IS NULL AND jenis!='saldo'", Number(body.voucher_id), user.id);
    must(voucher, 'Voucher tidak tersedia');
    diskon = voucher.jenis === 'diskon' ? Math.floor(total * voucher.nilai / 100) : harga * Math.min(voucher.nilai, jumlah);
    total -= diskon;
  }
  const saldo = body.pakai_saldo ? Math.min(user.saldo, total) : 0; total -= saldo;
  const now = Date.now(), lock = +get('menit_kunci') * 60_000;
  const id = run(`INSERT INTO orders(user_id,product_id,jumlah_file,paket,total_harga,wa_number,status,saldo_dipakai,diskon,komisi,dibuat_at,expired_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`, user.id, p.id, jumlah, body.paket, total, nomor, total ? 'menunggu_bayar' : 'antrean', saldo, diskon,
    reseller ? (p.harga_biasa - p.harga_reseller) * jumlah : 0, now, now + lock).lastInsertRowid;
  const urut = +(get('urut_pesanan') || one('SELECT COALESCE(MAX(id),1)-1 m FROM orders').m) + 1; set('urut_pesanan', String(urut));
  run('UPDATE orders SET kode_pesanan=? WHERE id=?', 'BAYZ-' + String(urut).padStart(4, '0'), id);
  run('UPDATE products SET stok=stok-? WHERE id=?', jumlah, p.id);
  run('UPDATE users SET saldo=saldo-? WHERE id=?', saldo, user.id);
  if (voucher) run('UPDATE redeem_logs SET order_id=? WHERE id=?', id, voucher.id);
  return view(orderById(id));
});
  kirimWA(o.id, o.kode_pesanan, get('wa_admin'), `Pesanan baru BAYZ! Kode: ${o.kode_pesanan}, User: ${o.username}, Produk: ${o.produk}, Jumlah: ${o.jumlah_file} file, Total: Rp ${o.total_harga.toLocaleString('id-ID')}. Cek di Dashboard Admin Stok.`);
  return o;
});
route('POST', '/api/orders/(\\d+)/bukti', BUYER, ({ body, user, id }) => {
  const o = orderById(id); must(o.user_id === user.id, 'Akses ditolak', 403);
  must(o.status === 'menunggu_bayar', 'Pesanan ini tidak menunggu pembayaran');
  run("UPDATE orders SET bukti_bayar_url=?, status='antrean' WHERE id=?", saveFile(body.file), o.id); return { ok: true };
});
route('POST', '/api/orders/(\\d+)/batal', BUYER, ({ user, id }) => tx(() => {
  const o = orderById(id); must(o.user_id === user.id && o.status === 'menunggu_bayar', 'Tidak bisa dibatalkan'); releaseOrder(o, 'Dibatalkan pembeli'); return { ok: true };
}));
route('GET', '/api/me', ANY, ({ user }) => {
  const orders = all(ORDER_SQL + ' WHERE o.user_id=? ORDER BY o.id DESC', user.id).map(view);
  const ok = orders.filter(o => ['diproses', 'selesai'].includes(o.status));
  return { orders, redeems: all('SELECT * FROM redeem_logs WHERE user_id=? ORDER BY id DESC', user.id),
    reseller: user.role === 'reseller' ? { penjualan: ok.reduce((a, o) => a + o.total_harga + o.saldo_dipakai, 0), file: ok.reduce((a, o) => a + o.jumlah_file, 0), komisi: ok.reduce((a, o) => a + o.komisi, 0) } : null };
});
route('POST', '/api/redeem', BUYER, ({ body, user }) => tx(() => {
  const c = one('SELECT * FROM redeem_codes WHERE kode=?', str(body.kode, 1, 40, 'Kode'));
  must(c && c.is_active, 'Kode tidak valid'); must(c.expired_at > Date.now(), 'Kode sudah expired');
  must(c.sudah_digunakan < c.max_penggunaan, 'Kuota kode sudah habis');
  must(!one('SELECT 1 FROM redeem_logs WHERE user_id=? AND kode=?', user.id, c.kode), 'Kode ini sudah kamu pakai');
  const hadiah = c.jenis_hadiah === 'saldo' ? `Saldo Rp ${c.nilai_hadiah.toLocaleString('id-ID')}` : c.jenis_hadiah === 'diskon' ? `Diskon ${c.nilai_hadiah}%` : `${c.nilai_hadiah} file gratis`;
  run('INSERT INTO redeem_logs(user_id,kode,hadiah,jenis,nilai,dibuat_at) VALUES(?,?,?,?,?,?)', user.id, c.kode, hadiah, c.jenis_hadiah, c.nilai_hadiah, Date.now());
  run('UPDATE redeem_codes SET sudah_digunakan=sudah_digunakan+1 WHERE id=?', c.id);
  if (c.jenis_hadiah === 'saldo') run('UPDATE users SET saldo=saldo+? WHERE id=?', c.nilai_hadiah, user.id);
  return { hadiah };
}));

// Admin: Admin Stok hanya melihat Antrean / Diproses
const open = (user, o) => must(user.role === 'super_admin' || ['antrean', 'diproses'].includes(o.status), 'Akses ditolak', 403);
route('GET', '/api/admin/orders', STAFF, ({ user }) => all(ORDER_SQL + ' WHERE o.dihapus=0' + (user.role === 'admin_stok' ? " AND o.status IN('antrean','diproses')" : '') + ' ORDER BY o.id DESC LIMIT 200').map(o => ({ ...view(o), wa_status: all('SELECT tujuan,status FROM wa_log WHERE order_id=? AND kode=? ORDER BY id', o.id, o.kode_pesanan || o.kode_struk).map(w => (w.tujuan === o.wa_number ? 'Pembeli' : 'Admin') + ' · ' + w.status) })));
route('GET', '/api/admin/wa', STAFF, () => all("SELECT kode,tujuan,status,dibuat_at FROM wa_log WHERE status!='WA terkirim' ORDER BY id DESC LIMIT 10"));
route('POST', '/api/admin/orders/(\\d+)/(acc|tolak)', STAFF, async ({ user, id, action, body, req }) => {
  const alasan = String(body.alasan || '').trim().slice(0, 200);
  const hasil = tx(() => {
  const o = orderById(id); open(user, o);
  if (action === 'tolak') { must(o.status === 'antrean', 'Hanya pesanan antrean yang bisa ditolak'); releaseOrder(o, 'Ditolak admin');
    run('DELETE FROM orders WHERE id=?', o.id);
    if (o.bukti_bayar_url) fs.rmSync(path.join(UP, o.bukti_bayar_url), { force: true });
    run('INSERT INTO notif(user_id,pesan) VALUES(?,?)', o.user_id, `Pesanan anda ditolak: ${o.produk}, ${o.jumlah_file} file (Rp ${o.total_harga.toLocaleString('id-ID')}). Alasan: ${alasan || 'bukti bayar tidak valid'}. Pesanan sudah dihapus.`);
    return { tolak: o }; }
  must(o.status === 'antrean', 'Pesanan sudah diproses');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date()).replaceAll('-', '');
  const last = one('SELECT kode_struk k FROM orders WHERE kode_struk LIKE ? ORDER BY kode_struk DESC LIMIT 1', `ARV-${day}-%`);
  const kode = `ARV-${day}-${String(last ? +last.k.slice(-4) + 1 : 1).padStart(4, '0')}`;
  run("UPDATE orders SET status='diproses', kode_struk=?, verified_at=?, token_unduh=? WHERE id=?", kode, Date.now(), crypto.randomBytes(24).toString('hex'), o.id);
  const zip = one('SELECT file_zip_url z FROM products WHERE id=?', o.product_id).z; if (zip) finish(o.id, zip);
  const n = orderById(o.id); return { kode, wa_number: n.wa_number, link: view(n).link };
});
  if (hasil.tolak) {
    const o = hasil.tolak, kode = o.kode_pesanan || 'BAYZ-' + String(o.id).padStart(4, '0');
    return { wa: await kirimWA(o.id, kode, o.wa_number, `Maaf pesanan ${kode} ditolak. Alasan: ${alasan || 'bukti bayar tidak valid'}. Stok sudah dikembalikan. Silahkan buat pesanan baru.`) };
  }
  const o = orderById(id), kode = o.kode_pesanan || o.kode_struk;
  const base = (get('url_web') || `http://${req.headers.host}`).replace(/\/+$/, '');
  const wa_status = await kirimWA(o.id, kode, o.wa_number, `Pembayaran kamu di BAYZ LUNAS! Kode: ${kode}, Produk: ${o.produk}, Jumlah: ${o.jumlah_file} file. Download ZIP kamu disini: ${base}/d/${o.token_unduh}. Terima kasih sudah beli di BAYZ!`);
  return { ...hasil, wa_status };
});
route('POST', '/api/admin/orders/(\\d+)/zip', STAFF, ({ user, id, body }) => {
  const o = orderById(id); open(user, o); must(o.status === 'diproses', 'ACC pembayaran dulu');
  finish(o.id, saveFile(body.file, 'zip')); const n = orderById(id); return { link: view(n).link, wa_number: n.wa_number, kode: n.kode_struk };
});

route('POST', '/api/admin/orders/(\\d+)/hapus', STAFF, ({ user, id }) => tx(() => {
  const o = orderById(id); open(user, o);
  must(o.status !== 'diproses', 'Sudah dibayar: upload ZIP dulu, baru bisa dihapus');
  // Pesanan selesai hanya disembunyikan: omset tetap tercatat dan pembeli tetap bisa download
  if (o.status === 'selesai') { run('UPDATE orders SET dihapus=1 WHERE id=?', o.id); return { ok: true }; }
  if (o.status !== 'ditolak') releaseOrder(o, 'Dihapus admin');
  run('DELETE FROM orders WHERE id=?', o.id);
  if (o.bukti_bayar_url) fs.rmSync(path.join(UP, o.bukti_bayar_url), { force: true });
  return { ok: true };
}));
route('POST', '/api/admin/news', STAFF, ({ body }) => {
  run('INSERT INTO news(judul,isi,dibuat_at) VALUES(?,?,?)', str(body.judul, 3, 100, 'Judul'), str(body.isi, 3, 2000, 'Isi berita'), Date.now()); return { ok: true };
});
route('POST', '/api/admin/news/(\\d+)/hapus', STAFF, ({ id }) => (run('DELETE FROM news WHERE id=?', Number(id)), { ok: true }));

route('POST', '/api/notif/(\\d+)/baca', ANY, ({ id, user }) => (run('UPDATE notif SET dibaca=1 WHERE id=? AND user_id=?', Number(id), user.id), { ok: true }));
route('POST', '/api/super/products/(\\d+)/hapus', SUPER, ({ id }) => tx(() => {
  const n = Number(id); must(one('SELECT 1 FROM products WHERE id=? AND dihapus=0', n), 'Produk tidak ditemukan', 404);
  must(!one("SELECT 1 FROM orders WHERE product_id=? AND status IN('menunggu_bayar','antrean','diproses')", n), 'Masih ada pesanan berjalan untuk produk ini, selesaikan dulu');
  // Produk yang punya riwayat hanya disembunyikan supaya struk pembeli tetap ada
  if (one('SELECT 1 FROM orders WHERE product_id=?', n)) run('UPDATE products SET dihapus=1, aktif=0 WHERE id=?', n);
  else run('DELETE FROM products WHERE id=?', n);
  return { ok: true };
}));

route('GET', '/api/super', SUPER, () => ({
  stats: one(`SELECT COALESCE(SUM(total_harga),0) omset, COALESCE(SUM(jumlah_file),0) file, COUNT(DISTINCT user_id) pembeli,
    COALESCE(SUM(status='selesai'),0) selesai FROM orders WHERE status IN('diproses','selesai')`),
  products: all('SELECT *, file_zip_url IS NOT NULL AS ada_zip FROM products WHERE dihapus=0 ORDER BY id').map(({ file_zip_url, ...p }) => p),
  users: all('SELECT id,username,wa_number,saldo,role FROM users ORDER BY id DESC'),
  codes: all('SELECT * FROM redeem_codes ORDER BY id DESC'),
  settings: { benefit_biasa: get('benefit_biasa'), benefit_vip: get('benefit_vip'), menit_kunci: get('menit_kunci'), qris: !!get('qris'), wa_admin: get('wa_admin') || '', url_web: get('url_web') || '', ada_key: !!get('wa_key') },
}));
route('POST', '/api/super/products', SUPER, ({ body }) => {
  const v = [str(body.nama, 1, 80, 'Nama'), str(body.deskripsi, 0, 500, 'Deskripsi'), int(body.harga_biasa, 0, 1e8, 'Harga biasa'),
    int(body.harga_vip, 0, 1e8, 'Harga VIP+'), int(body.harga_reseller, 0, 1e8, 'Harga reseller'), int(body.stok, 0, 1e6, 'Stok'), body.aktif ? 1 : 0];
  must(v[4] <= v[2] && v[3] >= v[2], 'Urutan harga: reseller ≤ biasa ≤ VIP+');
  let id = Number(body.id);
  if (id) run('UPDATE products SET nama=?,deskripsi=?,harga_biasa=?,harga_vip=?,harga_reseller=?,stok=?,aktif=? WHERE id=?', ...v, id);
  else id = run('INSERT INTO products(nama,deskripsi,harga_biasa,harga_vip,harga_reseller,stok,aktif) VALUES(?,?,?,?,?,?,?)', ...v).lastInsertRowid;
  if (body.file) run('UPDATE products SET file_zip_url=? WHERE id=?', saveFile(body.file, 'zip'), id);
  else if (body.hapus_zip) run('UPDATE products SET file_zip_url=NULL WHERE id=?', id);
  return { ok: true };
});
route('POST', '/api/super/users/(\\d+)', SUPER, ({ body, id, user }) => {
  must(ANY.includes(body.role), 'Role tidak valid'); must(Number(id) !== user.id || body.role === 'super_admin', 'Tidak bisa menurunkan role sendiri');
  run('UPDATE users SET role=?, saldo=? WHERE id=?', body.role, int(body.saldo, 0, 1e9, 'Saldo'), Number(id)); return { ok: true };
});
route('POST', '/api/super/codes', SUPER, ({ body }) => {
  const kode = str(body.kode, 3, 40, 'Kode').toUpperCase(), jenis = body.jenis_hadiah;
  must(['saldo', 'diskon', 'file_gratis'].includes(jenis), 'Jenis hadiah tidak valid');
  const nilai = int(body.nilai_hadiah, 1, jenis === 'diskon' ? 100 : jenis === 'file_gratis' ? 50 : 1e8, 'Nilai');
  const exp = Date.parse(body.expired_at + 'T23:59:59+07:00'); must(exp > Date.now(), 'Tanggal expired tidak valid');
  must(!one('SELECT 1 FROM redeem_codes WHERE kode=?', kode) && !one('SELECT 1 FROM redeem_logs WHERE kode=?', kode), 'Kode sudah pernah dipakai');
  run('INSERT INTO redeem_codes(kode,jenis_hadiah,nilai_hadiah,max_penggunaan,expired_at) VALUES(?,?,?,?,?)', kode, jenis, nilai, int(body.max_penggunaan, 1, 1e6, 'Batas pakai'), exp);
  return { ok: true };
});
route('POST', '/api/super/codes/(\\d+)/(toggle|hapus)', SUPER, ({ id, action }) => {
  run(action === 'hapus' ? 'DELETE FROM redeem_codes WHERE id=?' : 'UPDATE redeem_codes SET is_active=1-is_active WHERE id=?', Number(id)); return { ok: true };
});
route('POST', '/api/super/settings', SUPER, ({ body }) => {
  set('benefit_biasa', str(body.benefit_biasa, 0, 1000, 'Benefit')); set('benefit_vip', str(body.benefit_vip, 0, 1000, 'Benefit'));
  set('menit_kunci', String(int(body.menit_kunci, 5, 1440, 'Menit kunci stok')));
  const admin = String(body.wa_admin || '').trim(), url = String(body.url_web || '').trim();
  set('wa_admin', admin && wa(admin)); must(!url || /^https?:\/\/[^\s/]+/.test(url), 'Alamat website harus diawali https://'); set('url_web', url);
  if (body.wa_key) set('wa_key', str(body.wa_key, 4, 200, 'API Key'));
  if (body.file) set('qris', saveFile(body.file)); return { ok: true };
});

http.createServer(async (req, res) => {
  try {
    sweep();
    const url = new URL(req.url, 'http://x'), p = url.pathname;
    const token = /(?:^|; )sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
    const user = token ? one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=? AND s.expired_at>?', token, Date.now()) : null;
    let m;
    if (req.method === 'GET') {
      const PUB = { '/': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css' };
      if (PUB[p]) return sendFile(res, path.join(__dirname, 'public', PUB[p]));
      if ((m = /^\/foto\/([a-f0-9]{36}\.(png|jpg|webp))$/.exec(p))) return sendFile(res, path.join(UP, m[1]));
      if (p === '/qris') { must(get('qris'), 'QRIS belum dipasang', 404); return sendFile(res, path.join(UP, get('qris'))); }
      if ((m = /^\/d\/([a-f0-9]{48})$/.exec(p))) { const o = one('SELECT * FROM orders WHERE token_unduh=?', m[1]); must(o, 'Link tidak valid', 404);
        if (!o.zip_url) { res.writeHead(200, { 'Content-Type': TYPES.html }); return res.end('<meta name="viewport" content="width=device-width"><body style="background:#000;color:#fff;font-family:sans-serif;padding:24px"><h2>BAYZ</h2><p>ZIP sedang disiapkan admin. Buka lagi link ini beberapa saat lagi.</p>'); }
        return sendFile(res, path.join(UP, o.zip_url), o.kode_struk + '.zip'); }
      if ((m = /^\/bukti\/(\d+)$/.exec(p))) { must(user, 'Silakan login', 401); const o = orderById(m[1]);
        if (o.user_id !== user.id) { must(STAFF.includes(user.role), 'Akses ditolak', 403); open(user, o); }
        must(o.bukti_bayar_url, 'Belum ada bukti', 404); return sendFile(res, path.join(UP, o.bukti_bayar_url)); }
    }
    const r = routes.find(r => r.method === req.method && r.re.test(p)); must(r, 'Halaman tidak ditemukan', 404);
    if (r.roles) { must(user, 'Silakan login dulu', 401); must(r.roles.includes(user.role), 'Akses ditolak', 403); }
    let body = {};
    if (req.method === 'POST') {
      must((req.headers['content-type'] || '').startsWith('application/json'), 'Format tidak didukung', 415);
      const limit = STAFF.includes(user?.role) ? 70e6 : user ? 7e6 : 1e4, chunks = []; let size = 0;
      for await (const c of req) { size += c.length; must(size <= limit, 'File terlalu besar', 413); chunks.push(c); }
      try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}') || {}; } catch { throw new Err('Data tidak valid'); }
    }
    const [, id, action] = r.re.exec(p);
    const out = await r.fn({ req, res, body, user, token, id, action });
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(out));
  } catch (e) {
    if (!e.code || typeof e.code !== 'number') console.error(e);
    if (res.headersSent) return res.end();
    res.writeHead(typeof e.code === 'number' ? e.code : 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e instanceof Err ? e.message : 'Terjadi kesalahan server' }));
  }
}).listen(PORT, () => console.log(`BAYZ jalan di http://localhost:${PORT}`));
