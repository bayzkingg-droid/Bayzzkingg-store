const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rp = n => 'Rp ' + Number(n).toLocaleString('id-ID');
const tgl = t => new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' }) + ' WIB';
let S = {}, tab = 'ringkas', pick = null;

async function api(url, body) {
  const r = await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const j = await r.json(); if (!r.ok) throw new Error(j.error); return j;
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(t.t); t.t = setTimeout(() => t.style.display = 'none', 3500); }
// Konfirmasi & pesan gagal di dalam halaman, karena sebagian preview memblokir popup bawaan
function ask(pesan, hanyaInfo, isian) {
  const d = $('#tanya'); $('#pesan').textContent = pesan; $('#ya').textContent = hanyaInfo ? 'Mengerti' : 'Ya, lanjutkan'; $('#tidak').hidden = !!hanyaInfo;
  const a = $('#alasan'); a.hidden = !isian; a.value = '';
  return new Promise(ok => { const tutup = v => { d.close(); ok(v); }; $('#ya').onclick = () => { if (isian && !a.value.trim()) return a.focus(); tutup(isian ? a.value.trim() : true); }; $('#tidak').onclick = () => tutup(false); d.oncancel = () => ok(false); d.showModal(); });
}
const readFile = input => new Promise(ok => { const f = input.files[0]; if (!f) return ok(); const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(f); });
// Semua form: <form data-api="/url">, semua tombol aksi: <button data-post="/url">
async function send(url, body, msg = 'Berhasil') { try { const r = await api(url, body); toast(msg); return r; } catch (e) { toast(e.message); } }

const prodCard = p => `<div class="card"><div class="row"><h3>${esc(p.nama)}</h3><span class="badge ${p.stok ? '' : 'no'}">Stok ${p.stok}</span></div>
 <p class="mut">${esc(p.deskripsi)}</p><div class="row"><div><span class="price">${rp(p.harga_biasa)}</span><span class="mut"> / file</span></div>
 ${p.stok ? `<a class="btn" href="#/pesan/${p.id}">Beli</a>` : '<span class="mut">Habis</span>'}</div></div>`;

function status(o) {
  if (o.status === 'selesai') return '<span class="badge ok">Verified</span> <span class="badge ok">LUNAS</span> <span class="badge ok">ZIP siap unduh</span>';
  if (o.status === 'diproses') return '<span class="badge ok">Verified</span> <span class="badge ok">LUNAS</span> <span class="badge">ZIP disiapkan</span>';
  return `<span class="badge ${o.status === 'ditolak' ? 'no' : ''}">${{ menunggu_bayar: 'Menunggu bayar', antrean: 'Menunggu verifikasi', ditolak: 'Ditolak' }[o.status]}</span>`;
}
const head = o => `<div class="row"><b>${esc(o.kode_struk || o.kode_pesanan || 'Pesanan #' + o.id)}</b><span class="mut">${tgl(o.dibuat_at)}</span></div>
 <p>${esc(o.produk)} · ${o.jumlah_file} file · ${o.paket === 'vip+' ? 'VIP+' : 'Biasa'} · <b>${rp(o.total_harga)}</b></p><p>${status(o)}</p>${o.kode_struk && o.kode_pesanan ? `<p class="mut">Kode pesanan ${esc(o.kode_pesanan)}</p>` : ''}`;
const orderCard = o => `<div class="card">${head(o)}${o.catatan ? `<p class="mut">${esc(o.catatan)}</p>` : ''}
 ${o.status === 'menunggu_bayar' ? `<a class="btn full" href="#/bayar/${o.id}">Bayar & kirim bukti</a>` : ''}
 ${o.link ? `<a class="btn full" href="${o.link}">⬇ Download ZIP</a>` : ''}${o.kode_struk ? `<a class="btn ghost full" href="#/struk/${o.id}">Lihat struk</a>` : ''}</div>`;

const centang = t => (t || '').split('\n').filter(Boolean).map(b => `<li>${esc(b)}</li>`).join('');
async function buyBox(p, pilihProduk) {
  pick = p;
  const buyer = S.me && ['user', 'reseller'].includes(S.me.role);
  const vouchers = buyer ? (await api('/api/me')).redeems.filter(r => r.jenis !== 'saldo' && !r.order_id) : [];
  const paket = (v, label, tag, nama, harga, ket, ben) => `<div class="pk ${v === 'vip+' ? 'vip' : ''}"><div class="row"><span class="eyebrow">${label}</span><span class="badge ${v === 'vip+' ? 'ok' : ''}">${tag}</span></div>
    <h3>${nama}</h3><div><span class="big">${rp(harga)}</span><span class="mut"> / file</span></div><p class="mut">${ket}</p><ul class="cek">${centang(ben)}</ul>
    <div class="row line"><span class="mut" data-qty></span><b class="price" data-total="${v}"></b></div><button type="button" class="full" data-paket="${v}">Pilih ${nama}</button></div>`;
  return `<form class="card flush" id="order"><div class="row strip"><span class="eyebrow">01 / Produk tersedia</span><span class="eyebrow live">Live stock</span></div><div class="pad">
    <div class="row"><div><div class="eyebrow">BAYZ digital inventory</div><h2 class="title">${esc(p.nama)}</h2></div><div class="num">${esc(p.nama.slice(0, 2).toUpperCase())}</div></div>
    <p class="mut">${esc(p.deskripsi)}</p>
    ${pilihProduk ? `<select name="product_id">${S.products.map(x => `<option value="${x.id}" ${x.id === p.id ? 'selected' : ''} ${x.stok ? '' : 'disabled'}>${esc(x.nama)} (stok ${x.stok})</option>`).join('')}</select>` : `<input type="hidden" name="product_id" value="${p.id}">`}
    <div class="stats line"><div class="box"><span class="eyebrow">Harga · Biasa</span><b>${rp(p.harga_biasa)}</b><span class="mut">VIP+ tambah ${rp(p.harga_vip - p.harga_biasa)}</span></div>
    <div class="box"><span class="eyebrow">Stok tersedia</span><b>${p.stok}</b><span class="mut">file tersedia</span></div></div>
    <div class="row line"><div><span class="eyebrow">Jumlah pembelian</span><div class="mut">Maksimal 50 file</div></div>
    <div class="qty"><button type="button" class="ghost" data-q="-1">−</button><input name="jumlah" type="number" min="1" max="50" value="1" required><button type="button" class="ghost" data-q="1">+</button></div></div>
    <div class="line"><span class="eyebrow">Nomor WhatsApp *</span><div class="mut">Wajib diisi, dipakai admin untuk konfirmasi</div><input name="wa_number" type="tel" value="${esc(S.me?.wa_number)}" placeholder="6281234567890" required></div>
    ${vouchers.length ? `<label>Voucher</label><select name="voucher_id"><option value="">Tanpa voucher</option>${vouchers.map(v => `<option value="${v.id}" data-jenis="${v.jenis}" data-nilai="${v.nilai}">${esc(v.hadiah)}</option>`).join('')}</select>` : ''}
    ${buyer && S.me.saldo ? `<label><input type="checkbox" name="pakai_saldo"> Pakai saldo ${rp(S.me.saldo)}</label>` : ''}
    <div class="row line"><span class="eyebrow">Estimasi total · Biasa</span><span class="price" id="total"></span></div>
    <input type="hidden" name="paket">
    ${!S.me ? '<a class="btn full" href="#/akun">Masuk untuk memesan</a>' : !buyer ? '<p class="mut">Akun admin tidak bisa memesan.</p>' : !p.stok ? '<p class="mut">Stok habis.</p>' : '<button type="button" class="full" data-open>Pilih Paket ↗</button>'}
    <p class="mut">Stok dikunci sementara setelah pesanan dibuat dan kedaluwarsa bila tidak diselesaikan.</p></div>
    <dialog id="paket"><div class="row"><span class="eyebrow">BAYZ membership</span><button type="button" class="ghost" data-close aria-label="Tutup">✕</button></div>
    <h2 class="title">Tentukan pengalaman belanja kamu.</h2>
    ${paket('biasa', 'Standard package', 'BASIC', 'Paket Biasa', p.harga_biasa, 'Tanpa biaya tambahan', S.benefit.biasa)}
    ${paket('vip+', 'Exclusive membership', '✦ VIP+', 'Paket VIP+', p.harga_vip, `+${rp(p.harga_vip - p.harga_biasa)} per file dari harga dasar`, S.benefit.vip)}</dialog></form>`;
}
function topBuyers() {
  const t = S.top, max = t[0]?.file || 1, bar = x => `<div class="bar2"><i style="width:${x.file / max * 100}%"></i></div>`;
  const podium = [1, 0, 2].filter(i => t[i]).map(i => `<div class="pod ${['first', '', 'third'][i]}">${i === 0 ? '<div class="crown">♛</div>' : ''}${avatar(t[i], 'big')}<b>@${esc(t[i].username)}</b><div class="mut">WA ${esc(t[i].wa)}</div>${bar(t[i])}<div><b>${t[i].file}</b> FILE <span class="mut">${t[i].pesanan}× order</span></div><span class="badge ${i === 0 ? 'ok' : ''}">#${i + 1}</span></div>`).join('');
  return `<div class="card"><div class="eyebrow">Top file collectors</div><h2 class="title">Top <span class="dim">buyers.</span></h2>
    <p class="mut">Peringkat dihitung dari total file pada transaksi yang sudah disetujui admin.</p>
    <div class="stats line">${[[S.stats.pembeli, 'Pembeli aktif'], [S.stats.file, 'File terjual'], [S.stats.selesai, 'Order selesai'], [t[0] ? '@' + t[0].username : '–', 'Juara bertahan']].map(([v, k]) => `<div class="box"><b>${esc(v)}</b><span class="eyebrow">${k}</span></div>`).join('')}</div>
    ${t.length ? `<div class="podium">${podium}</div>` : '<p class="mut">Belum ada pembelian yang disetujui.</p>'}
    ${t.slice(3).map((x, i) => `<div class="rank"><span class="badge">${String(i + 4).padStart(2, '0')}</span>${avatar(x)}<div class="grow"><b>@${esc(x.username)}</b> <span class="mut">WA ${esc(x.wa)}</span>${bar(x)}</div><div><b>${x.file}</b><div class="eyebrow">file</div></div></div>`).join('')}</div>`;
}

const pages = {
  async home() {
    const p = S.products.find(x => x.stok) || S.products[0];
    const lain = S.products.filter(x => x !== p);
    return `<span class="pill">BAYZ / DIGITAL GOODS</span><h1>Small files.<br><span class="dim">Clean delivery.</span></h1>
    <p class="mut lead">Tempat pembelian file digital dengan stok terdata, pembayaran diverifikasi admin, dan pengiriman ZIP setelah pesanan disetujui.</p>
    <div class="steps">${['Pilih jumlah', 'Bayar & kirim bukti', 'Download ZIP'].map((t, i) => `<div><span class="badge">0${i + 1}</span> ${t}</div>`).join('')}</div>
    ${S.news.length ? `<h2>Berita</h2>${S.news.slice(0, 3).map(n => beritaCard(n)).join('')}` : ''}
    <div class="mock"><span class="float a">ZIP siap unduh</span><span class="float b">Verified</span><div class="card"><div class="row"><div class="num">B.</div><span class="badge">CONTOH STRUK</span></div>
    <p class="eyebrow gap">No. struk</p><b>ARV-YYYYMMDD-XXXX</b><div class="row line"><span class="mut">Jumlah file × harga</span><b>Total</b></div><div class="row"><span class="mut">Metode</span><b>QRIS</b></div>
    <p class="mut line center">Terbit otomatis setelah ACC ✓</p></div></div>
    ${p ? await buyBox(p) : '<div class="card mut">Belum ada produk.</div>'}${lain.map(prodCard).join('')}
    <h2>Aktivitas Terbaru</h2><div class="card">${S.aktivitas.map(a => `<div class="act">${avatar(a)}<div><b>${esc(a.username)}</b> <span class="mut">baru saja membeli</span> <b>${a.file} file</b> <span class="mut">${esc(a.produk)}</span></div></div>`).join('') || '<p class="mut">Belum ada aktivitas.</p>'}</div>
    ${[['✓', 'Verified payment', 'Bukti bayar diperiksa admin. Upload berhasil bukan berarti pembayaran otomatis diterima.'], ['▤', 'File per unit', 'Setiap file stok dihitung satu unit. File yang sudah dipesan tidak dijual ulang.'], ['≡', 'Struk otomatis', 'Begitu di-ACC, struk terbit otomatis dan bisa dicetak atau disimpan sebagai PDF.']].map(([i, t, d]) => `<div class="card step"><div class="num">${i}</div><div><h3>${t}</h3><p class="mut">${d}</p></div></div>`).join('')}
    ${topBuyers()}`;
  },
  async stok() { return `<h2>Stok tersedia</h2>${S.products.map(prodCard).join('') || '<p class="mut">Belum ada produk.</p>'}`; },

  async pesan(id) {
    if (!S.me) return pages.akun();
    const p = S.products.find(x => x.id == id) || S.products.find(x => x.stok) || S.products[0];
    return p ? `<h2>Buat pesanan</h2>${await buyBox(p, true)}` : '<div class="card">Belum ada produk.</div>';
  },
  async bayar(id) {
    const o = (await api('/api/me')).orders.find(x => x.id == id);
    if (!o || o.status !== 'menunggu_bayar') { location.hash = '#/akun'; return ''; }
    return `<h2>Bayar via QRIS</h2><div class="card">${head(o)}<p class="mut">Stok dikunci sampai ${tgl(o.expired_at)}.</p>
    <img class="qris" src="/qris" alt="QRIS belum dipasang admin"><p class="price" style="text-align:center">${rp(o.total_harga)}</p></div>
    <form class="card" data-api="/api/orders/${o.id}/bukti" data-go="#/akun" data-msg="Bukti terkirim, tunggu ACC admin">
    <label>Upload bukti bayar</label><input type="file" name="file" accept="image/png,image/jpeg,image/webp" required><button class="full">Kirim bukti</button>
    <p class="mut">Bukti terkirim belum berarti lunas. Admin akan memeriksa dulu.</p></form>
    <button class="danger full" data-post="/api/orders/${o.id}/batal" data-confirm="Batalkan pesanan?">Batalkan pesanan</button>`;
  },
  async struk(id) {
    const o = (await api('/api/me')).orders.find(x => x.id == id); if (!o?.kode_struk) return '<div class="card">Struk belum terbit.</div>';
    return `<div class="card"><h3>BAYZ</h3><p class="mut">Struk pembayaran</p><dl>
    ${[['Kode', o.kode_struk], ['Diverifikasi', tgl(o.verified_at)], ['Pembeli', '@' + o.username], ['WhatsApp', o.wa_number], ['Produk', o.produk], ['Jumlah', o.jumlah_file + ' file'], ['Paket', o.paket === 'vip+' ? 'VIP+' : 'Biasa'], ['Voucher', '− ' + rp(o.diskon)], ['Saldo dipakai', '− ' + rp(o.saldo_dipakai)], ['Dibayar QRIS', rp(o.total_harga)]].map(([k, v]) => `<dt class="mut">${k}</dt><dd>${esc(v)}</dd>`).join('')}
    </dl><p><span class="badge ok">LUNAS</span> <span class="badge ok">Verified</span></p></div><button class="full noprint" data-print>Cetak / Simpan PDF</button>`;
  },

  async akun() {
    if (!S.me) return `<h2>Masuk</h2><form class="card" data-api="/api/login"><label>Username</label><input name="username" autocomplete="username" required><label>Password</label><input name="password" type="password" autocomplete="current-password" required><button class="full">Masuk</button></form>
      <h2>Belum punya akun?</h2><form class="card" data-api="/api/register"><label>Username (min. 4, tanpa spasi)</label><input name="username" minlength="4" maxlength="20" pattern="\\S+" required><label>Nomor WA (awali 62)</label><input name="wa_number" type="tel" placeholder="6281234567890" pattern="62[0-9]{8,13}" required><label>Password (min. 6)</label><input name="password" type="password" minlength="6" autocomplete="new-password" required><label>Konfirmasi Password</label><input name="konfirmasi" type="password" minlength="6" autocomplete="new-password" required><button class="full">Daftar</button></form>`;
    const foot = `<details class="card"><summary><b>Ganti password</b></summary><form data-api="/api/password"><label>Lama</label><input type="password" name="lama" required><label>Baru</label><input type="password" name="baru" minlength="6" required><button class="full">Simpan</button></form></details>`;
    const hello = t => profil() + `<h2>${t}</h2>`;
    if (S.me.role === 'super_admin') return hello('Super Admin') + await superAdmin() + foot;
    if (S.me.role === 'admin_stok') return hello('Admin Stok') + '<p class="mut">Pesanan antrean & diproses</p>' + await adminOrders() + '<h2>Berita</h2>' + kelolaBerita() + foot;
    const d = await api('/api/me'), rs = d.reseller;
    return `${hello(rs ? 'Dashboard Reseller' : 'Dashboard User')}
    ${rs ? '<div class="stats">' : ''}
    ${rs ? `<div class="card">Total penjualan<b>${rp(rs.penjualan)}</b></div><div class="card">Komisi<b>${rp(rs.komisi)}</b></div></div>` : ''}
    ${rs ? `<h2>Harga reseller</h2>${S.products.map(p => `<div class="card row"><b>${esc(p.nama)}</b><span>Biasa ${rp(p.harga_biasa)}<br>VIP+ ${rp(p.harga_vip)}</span></div>`).join('')}` : ''}
    <h2>Redeem Code</h2><form class="card" data-api="/api/redeem" data-msg="Kode berhasil ditukar"><input name="kode" placeholder="Masukkan kode" required><button class="full">Tukar</button></form>
    <h2>Riwayat pesanan</h2>${d.orders.map(orderCard).join('') || '<p class="mut">Belum ada pesanan.</p>'}
    <h2>Riwayat redeem</h2><div class="card">${d.redeems.map(r => `<div class="row"><span><b>${esc(r.kode)}</b> · ${esc(r.hadiah)}</span><span class="mut">${r.jenis === 'saldo' || r.order_id ? 'terpakai' : 'siap dipakai'}</span></div>`).join('') || '<p class="mut">Belum ada.</p>'}</div>${foot}`;
  },
};

async function adminOrders() {
  const list = await api('/api/admin/orders'), gagal = await api('/api/admin/wa');
  const log = gagal.length ? `<details class="card"><summary><b>WA gagal terbaru (${gagal.length})</b></summary>${gagal.map(w => `<p class="mut">${esc(w.kode)} → ${esc(w.tujuan)} · ${esc(w.status)}</p>`).join('')}</details>` : '';
  return log + (list.map(o => `<div class="card">${head(o)}<p class="mut">@${esc(o.username)} · WA ${esc(o.wa_number)}</p>${(o.wa_status || []).map(w => `<p class="wa">${esc(w)}</p>`).join('')}
   ${o.ada_bukti ? `<a class="btn ghost full" target="_blank" href="/bukti/${o.id}">Lihat bukti bayar</a>` : ''}
   ${o.status === 'antrean' ? `<div class="row"><button class="full" data-post="/api/admin/orders/${o.id}/acc" data-confirm="Uang sudah benar-benar masuk? ACC pesanan ini?">ACC</button><button class="danger full" data-post="/api/admin/orders/${o.id}/tolak" data-confirm="Tulis alasan penolakan. Pesanan akan dihapus.">Tolak</button></div>` : ''}
   ${o.status === 'diproses' ? `<form data-api="/api/admin/orders/${o.id}/zip" data-zip><label>Upload ZIP pesanan</label><input type="file" name="file" accept=".zip" required><button class="full">Upload & selesaikan</button></form>` : ''}
   ${o.kode_struk ? waButton(o) : ''}
   ${o.status !== 'diproses' ? `<button class="danger full" data-post="/api/admin/orders/${o.id}/hapus" data-confirm="${o.status === 'antrean' ? 'Pembeli sudah kirim bukti. Pastikan uang belum masuk. ' : ''}Hapus pesanan ini?">Hapus pesanan</button>` : '<p class="mut">Sudah dibayar: upload ZIP dulu, baru bisa dihapus.</p>'}</div>`).join('') || '<p class="mut">Tidak ada pesanan.</p>');
}
const waUrl = o => `https://wa.me/${encodeURIComponent(o.wa_number)}?text=${encodeURIComponent(`Halo, pembayaran pesanan ${o.kode_struk || o.kode} sudah diterima (LUNAS). ` + (o.link ? `Download ZIP: ${location.origin}${o.link}` : 'File ZIP sedang disiapkan.'))}`;
const waButton = o => `<a class="btn ghost full" target="_blank" rel="noopener" href="${waUrl(o)}">${o.link ? 'Kirim link via WhatsApp' : 'Chat pembeli di WhatsApp'}</a>`;
const beritaCard = (n, admin) => `<div class="card"><div class="eyebrow">${tgl(n.dibuat_at)}</div><h3>${esc(n.judul)}</h3><p class="mut pre">${esc(n.isi)}</p>${admin ? `<button class="danger full" data-post="/api/admin/news/${n.id}/hapus" data-confirm="Hapus berita ini?">Hapus berita</button>` : ''}</div>`;
const kelolaBerita = () => `<form class="card" data-api="/api/admin/news" data-msg="Berita diterbitkan"><label>Judul berita</label><input name="judul" minlength="3" maxlength="100" required><label>Isi</label><textarea name="isi" rows="4" minlength="3" maxlength="2000" required></textarea><button class="full">Terbitkan</button></form>${S.news.map(n => beritaCard(n, true)).join('')}`;

async function superAdmin() {
  const d = await api('/api/super');
  const tabs = `<div class="tabs">${[['ringkas', 'Ringkasan'], ['pesanan', 'Pesanan'], ['produk', 'Produk'], ['user', 'User'], ['kode', 'Redeem'], ['berita', 'Berita'], ['atur', 'Pengaturan']].map(([k, n]) => `<button data-tab="${k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>`;
  const inp = (name, label, value = '', type = 'text') => `<label>${label}</label><input name="${name}" type="${type}" value="${esc(value)}" required>`;
  const prod = p => `<details class="card" ${p.id ? '' : 'open'}><summary><b>${p.id ? esc(p.nama) + ` · stok ${p.stok}` : '+ Produk baru'}</b></summary><form data-api="/api/super/products"><input type="hidden" name="id" value="${p.id || ''}">
    ${inp('nama', 'Nama', p.nama)}<label>Deskripsi</label><textarea name="deskripsi">${esc(p.deskripsi)}</textarea>${inp('harga_biasa', 'Harga Biasa', p.harga_biasa ?? 3000, 'number')}${inp('harga_vip', 'Harga VIP+', p.harga_vip ?? 6000, 'number')}${inp('harga_reseller', 'Harga reseller', p.harga_reseller ?? 2500, 'number')}${inp('stok', 'Stok tersedia', p.stok ?? 0, 'number')}
    <label>ZIP tetap (opsional)</label><p class="mut">Isi hanya jika semua pembeli boleh menerima file yang sama.</p><input type="file" name="file" accept=".zip">${p.ada_zip ? '<label><input type="checkbox" name="hapus_zip"> Hapus ZIP tetap</label>' : ''}
    <label><input type="checkbox" name="aktif" ${p.aktif === 0 ? '' : 'checked'}> Tampilkan di toko</label><button class="full">Simpan</button></form>${p.id ? `<button class="danger full" data-post="/api/super/products/${p.id}/hapus" data-confirm="Hapus produk ini dari daftar?">Hapus produk</button>` : ''}</details>`;
  const body = {
    ringkas: () => `<div class="stats">${[['Omset (QRIS)', rp(d.stats.omset)], ['File terjual', d.stats.file], ['Pembeli aktif', d.stats.pembeli], ['Order selesai', d.stats.selesai]].map(([k, v]) => `<div class="card">${k}<b>${v}</b></div>`).join('')}</div>`,
    pesanan: adminOrders,
    berita: kelolaBerita,
    produk: () => d.products.map(prod).join('') + prod({}),
    user: () => d.users.map(u => `<form class="card" data-api="/api/super/users/${u.id}"><b>@${esc(u.username)}</b> <span class="mut">${esc(u.wa_number)}</span><label>Role</label><select name="role">${['user', 'reseller', 'admin_stok', 'super_admin'].map(r => `<option ${r === u.role ? 'selected' : ''}>${r}</option>`).join('')}</select>${inp('saldo', 'Saldo', u.saldo, 'number')}<button class="full">Simpan</button></form>`).join(''),
    kode: () => `<form class="card" data-api="/api/super/codes">${inp('kode', 'Kode')}<label>Hadiah</label><select name="jenis_hadiah"><option value="saldo">Saldo (Rp)</option><option value="diskon">Diskon (%)</option><option value="file_gratis">File gratis (jumlah)</option></select>${inp('nilai_hadiah', 'Nilai', '', 'number')}${inp('max_penggunaan', 'Batas total pemakaian', 1, 'number')}${inp('expired_at', 'Berlaku sampai', '', 'date')}<button class="full">Buat kode</button></form>
      ${d.codes.map(c => `<div class="card"><div class="row"><b>${esc(c.kode)}</b><span class="badge ${c.is_active ? '' : 'no'}">${c.is_active ? 'Aktif' : 'Nonaktif'}</span></div><p class="mut">${c.jenis_hadiah} ${c.nilai_hadiah} · dipakai ${c.sudah_digunakan}/${c.max_penggunaan} · s.d. ${tgl(c.expired_at)}</p><div class="row"><button class="ghost full" data-post="/api/super/codes/${c.id}/toggle">${c.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button><button class="danger full" data-post="/api/super/codes/${c.id}/hapus" data-confirm="Hapus kode?">Hapus</button></div></div>`).join('')}`,
    atur: () => `<form class="card" data-api="/api/super/settings"><label>Benefit Paket Biasa (satu per baris)</label><textarea name="benefit_biasa" rows="4">${esc(d.settings.benefit_biasa)}</textarea><label>Benefit VIP+</label><textarea name="benefit_vip" rows="4">${esc(d.settings.benefit_vip)}</textarea>${inp('menit_kunci', 'Kunci stok (menit)', d.settings.menit_kunci, 'number')}<label>Nomor WA admin (awali 62)</label><input name="wa_admin" type="tel" value="${esc(d.settings.wa_admin)}" placeholder="6281234567890"><label>API Key Fonnte ${d.settings.ada_key ? '(sudah tersimpan, kosongkan jika tidak diganti)' : ''}</label><input name="wa_key" type="password" autocomplete="off"><label>Alamat website (untuk link download di WA)</label><input name="url_web" type="url" value="${esc(d.settings.url_web)}" placeholder="https://domainkamu.com"><label>Gambar QRIS ${d.settings.qris ? '(sudah terpasang)' : '(belum ada)'}</label><input type="file" name="file" accept="image/png,image/jpeg,image/webp"><button class="full">Simpan</button></form>`,
  };
  return tabs + await body[tab]();
}

function hitung() {
  const f = $('#order'); if (!f) return;
  const n = Math.min(50, Math.max(1, parseInt(f.jumlah.value) || 1)), v = f.voucher_id?.selectedOptions[0];
  const total = harga => {
    let t = harga * n;
    if (v?.value) t -= v.dataset.jenis === 'diskon' ? Math.floor(t * v.dataset.nilai / 100) : harga * Math.min(v.dataset.nilai, n);
    if (f.pakai_saldo?.checked) t -= Math.min(S.me.saldo, t);
    return rp(t);
  };
  $('#total').textContent = total(pick.harga_biasa);
  f.querySelectorAll('[data-total]').forEach(e => e.textContent = total(e.dataset.total === 'vip+' ? pick.harga_vip : pick.harga_biasa));
  f.querySelectorAll('[data-qty]').forEach(e => e.textContent = `Total · ${n} file`);
}

const avatar = (u, size = '') => u.foto ? `<img class="ava ${size}" src="${esc(u.foto)}" alt="">` : `<span class="ava ${size}">${esc(u.username[0].toUpperCase())}</span>`;
// Foto dipotong persegi dan diperkecil sebelum diunggah
const readAvatar = input => new Promise((ok, fail) => { const f = input.files[0]; if (!f) return ok();
  const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 256; const s = Math.min(img.width, img.height);
    c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 256, 256); URL.revokeObjectURL(img.src); ok(c.toDataURL('image/jpeg', .85)); };
  img.onerror = () => fail(new Error('Foto tidak bisa dibaca')); img.src = URL.createObjectURL(f); });
function profil() {
  const m = S.me;
  return `<div class="card profile"><div class="row left">${avatar(m, 'big')}<div><h3>@${esc(m.username)}</h3><div class="mut">WA ${esc(m.wa_number)}</div><div class="mut">ID #${m.id}</div></div></div>
    ${['user', 'reseller'].includes(m.role) ? `<div class="trio"><div>Saldo<b>${rp(m.saldo)}</b></div><div>File dibeli<b>${m.total_file}</b></div><div>Peringkat<b>${m.peringkat ? '#' + m.peringkat : '–'}</b></div></div>` : ''}</div>
    <details class="card"><summary><b>Edit profil</b></summary><form data-api="/api/profile" data-msg="Profil disimpan"><label>Foto profil</label><input type="file" name="foto" accept="image/*">
    <label>Username</label><input name="username" value="${esc(m.username)}" minlength="4" maxlength="20" pattern="\\S+" required><label>Nomor WA (awali 62)</label><input name="wa_number" type="tel" value="${esc(m.wa_number)}" pattern="62[0-9]{8,13}" required><button class="full">Simpan profil</button></form></details>`;
}
let extra = '';
async function render() {
  const [, name = '', id] = location.hash.split('/'); const page = pages[name] ? name : 'home';
  try { S = await api('/api/home'); const notif = (S.notif || []).map(n => `<div class="card alert" role="alert"><b>Pesanan ditolak</b><p>${esc(n.pesan)}</p><button class="ghost full" data-post="/api/notif/${n.id}/baca">Mengerti</button></div>`).join('');
    $('#app').innerHTML = notif + extra + await pages[page](id); extra = ''; hitung(); }
  catch (e) { $('#app').innerHTML = `<div class="card">${esc(e.message)}</div>`; }
  $('#who').innerHTML = S.me ? `${avatar(S.me)}<span>@${esc(S.me.username)}</span>` : 'Masuk';
  $('#out').hidden = !S.me;
  const on = { bayar: 'pesan', struk: 'akun' }[page] || page;
  $('#nav').innerHTML = [['home', '⌂', 'Beranda', ''], ['stok', '▦', 'Stok', 'stok'], ['pesan', '✚', 'Pesan', 'pesan'], ['akun', '◉', 'Akun', 'akun']].map(([k, i, t, h]) => `<a href="#/${h}" class="${on === k ? 'on' : ''}"><span>${i}</span>${t}</a>`).join('');
}
addEventListener('hashchange', () => { render(); scrollTo(0, 0); });

document.addEventListener('submit', async e => {
  e.preventDefault(); const f = e.target;
  const body = Object.fromEntries(new FormData(f));
  const file = f.querySelector('input[type=file]'); if (file) body.file = await readFile(file);
  if (f.elements.foto) { delete body.file; try { body.foto = await readAvatar(f.elements.foto); } catch (err) { return toast(err.message); } }
  f.querySelectorAll('input[type=checkbox]').forEach(c => body[c.name] = c.checked);
  if (f.id === 'order' && !body.paket) return $('#paket').showModal();
  const btn = f.querySelector('button:not([type=button])') || {}; btn.disabled = true;
  if (f.id === 'order') { const o = await send('/api/orders', body, 'Pesanan dibuat'); if (o) location.hash = o.status === 'menunggu_bayar' ? '#/bayar/' + o.id : '#/akun'; }
  else {
    const r = await send(f.dataset.api, body, f.dataset.msg);
    if (r) { if (f.hasAttribute('data-zip')) extra = `<div class="card"><b>${esc(r.kode)} selesai</b>${waButton(r)}</div>`;
      if (f.dataset.go) location.hash = f.dataset.go; else { await render(); scrollTo(0, 0); } }
  }
  btn.disabled = false;
});
document.addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.hasAttribute('data-open')) { const f = $('#order'); if (f.reportValidity()) { hitung(); $('#paket').showModal(); } }
  if (b.hasAttribute('data-close')) $('#paket').close();
  if (b.dataset.paket) { const f = $('#order'); f.paket.value = b.dataset.paket; $('#paket').close(); f.requestSubmit(); f.paket.value = ''; }
  if (b.dataset.q) { const i = $('#order').jumlah; i.value = Math.min(50, Math.max(1, (+i.value || 1) + +b.dataset.q)); hitung(); }
  if (b.dataset.tab) { tab = b.dataset.tab; render(); }
  if (b.hasAttribute('data-print')) print();
  let jawab;
  if (b.dataset.post && (!b.dataset.confirm || (jawab = await ask(b.dataset.confirm, false, b.dataset.post.endsWith('/tolak'))))) { b.disabled = true; let r; try { r = await api(b.dataset.post, typeof jawab === 'string' ? { alasan: jawab } : {}); toast('Berhasil'); } catch (err) { await ask(err.message, true); } if (r) { await render(); if (b.dataset.post.endsWith('/acc')) location.href = waUrl(r); } b.disabled = false; }
});
document.addEventListener('input', e => { if (e.target.name === 'product_id') location.hash = '#/pesan/' + e.target.value; else if (e.target.closest('#order')) hitung(); });
render();
