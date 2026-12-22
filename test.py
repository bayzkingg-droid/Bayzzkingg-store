# Uji alur end-to-end pada database sementara: python3 test.py
import subprocess, json, base64, os, time, tempfile, urllib.request as U, http.cookiejar as C
d=tempfile.mkdtemp(); B='http://localhost:3999'
import threading, http.server, urllib.parse
sent=[]
class H(http.server.BaseHTTPRequestHandler):
    def do_POST(s):
        sent.append(dict(urllib.parse.parse_qsl(s.rfile.read(int(s.headers['Content-Length'])).decode())))
        s.send_response(200); s.end_headers(); s.wfile.write(b'{"status":true}')
    def log_message(*a): pass
fake=http.server.ThreadingHTTPServer(('localhost',3996),H); threading.Thread(target=fake.serve_forever,daemon=True).start()
srv=subprocess.Popen(['node','server.js'],env={**os.environ,'PORT':'3999','WA_URL':'http://localhost:3996','DATA_DIR':d,'SUPERADMIN_PASSWORD':'rahasia123','ADMINSTOK_PASSWORD':'rahasia123'},stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
time.sleep(1)
def client():
    o=U.build_opener(U.HTTPCookieProcessor(C.CookieJar()))
    def call(p,body=None,expect=200):
        try:
            r=o.open(U.Request(B+p,json.dumps(body).encode() if body is not None else None,{'Content-Type':'application/json'})); s,raw=r.status,r.read()
        except U.HTTPError as e: s,raw=e.code,e.read()
        assert s==expect,(p,s,raw[:200])
        try: return json.loads(raw)
        except Exception: return raw
    return call
img='data:image/png;base64,'+base64.b64encode(b'\x89PNG\r\n\x1a\n0000').decode()
zipf='data:application/zip;base64,'+base64.b64encode(b'PK\x05\x06'+b'\0'*18).decode()
try:
    sa,adm,u,anon=client(),client(),client(),client()
    sa('/api/login',{'username':'superadmin','password':'rahasia123'}); adm('/api/login',{'username':'adminstok','password':'rahasia123'})
    u('/api/register',{'username':'saputraellress','wa_number':'6281234561141','password':'password1','konfirmasi':'password1'})
    sa('/api/super/codes',{'kode':'hemat','jenis_hadiah':'file_gratis','nilai_hadiah':2,'max_penggunaan':1,'expired_at':'2099-01-01'})
    adm('/api/super/codes',{},403); adm('/api/super/products',{},403); adm('/api/super',expect=403)
    u('/api/redeem',{'kode':'HEMAT'}); u('/api/redeem',{'kode':'HEMAT'},400)
    v=u('/api/me')['redeems'][0]['id']
    u('/api/orders',{'product_id':1,'jumlah':51,'wa_number':'6281234567','paket':'biasa'},400)
    o=u('/api/orders',{'product_id':1,'jumlah':8,'wa_number':'6281234561141','paket':'vip+','voucher_id':v})
    assert o['total_harga']==36000 and anon('/api/home')['products'][0]['stok']==92
    adm(f"/api/admin/orders/{o['id']}/acc",{},403)
    u(f"/api/orders/{o['id']}/bukti",{'file':img}); assert u('/api/me')['orders'][0]['status']=='antrean'
    anon(f"/bukti/{o['id']}",expect=401); u(f"/api/admin/orders/{o['id']}/acc",{},403)
    kode=adm(f"/api/admin/orders/{o['id']}/acc",{})['kode']; assert kode.startswith('ARV-') and kode.endswith('-0001')
    r=adm(f"/api/admin/orders/{o['id']}/zip",{'file':zipf}); assert anon(r['link'])[:2]==b'PK'
    top=anon('/api/home')['top'][0]; assert top['file']==8 and top['wa']=='62********1141', top
    o2=u('/api/orders',{'product_id':1,'jumlah':2,'wa_number':'6281234561141','paket':'biasa'})
    u(f"/api/orders/{o2['id']}/bukti",{'file':img}); adm(f"/api/admin/orders/{o2['id']}/tolak",{})
    assert anon('/api/home')['products'][0]['stok']==92
    assert o2['id'] not in [x['id'] for x in u('/api/me')['orders']]
    nf=u('/api/home')['notif']; assert 'ditolak' in nf[0]['pesan']; u(f"/api/notif/{nf[0]['id']}/baca",{}); assert not u('/api/home')['notif']
    assert sa('/api/super')['stats']=={'omset':36000,'file':8,'pembeli':1,'selesai':1}
    for bad in [{'username':'abc'},{'username':'ab cd'},{'wa_number':'081234567890'},{'password':'12345','konfirmasi':'12345'},{'konfirmasi':'beda123'}]:
        anon('/api/register',{'username':'valid1','wa_number':'6281234567890','password':'123456','konfirmasi':'123456',**bad},400)
    u('/api/profile',{'username':'superadmin','wa_number':'6281234561141'},400)
    u('/api/profile',{'username':'ellress','wa_number':'6281234561141','foto':img})
    h=u('/api/home'); assert h['me']['peringkat']==1 and h['me']['total_file']==8 and anon(h['top'][0]['foto'])[:4]==b'\x89PNG'
    adm('/api/admin/news',{'judul':'Halo','isi':'Stok baru'}); u('/api/admin/news',{'judul':'x'},403)
    n=anon('/api/home')['news'][0]; adm(f"/api/admin/news/{n['id']}/hapus",{}); assert not anon('/api/home')['news']
    before=anon('/api/home')['products'][0]['stok']
    o3=u('/api/orders',{'product_id':1,'jumlah':3,'wa_number':'6281234561141','paket':'biasa'})
    u(f"/api/admin/orders/{o3['id']}/hapus",{},403); sa(f"/api/admin/orders/{o3['id']}/hapus",{}); assert anon('/api/home')['products'][0]['stok']==before
    sa(f"/api/admin/orders/{o['id']}/hapus",{}); assert o['id'] not in [x['id'] for x in sa('/api/admin/orders')]
    assert sa('/api/super')['stats']['omset']==36000 and anon(r['link'])[:2]==b'PK'
    adm('/api/super/products/1/hapus',{},403); sa('/api/super/products/1/hapus',{}); assert not anon('/api/home')['products'] and not sa('/api/super')['products']
    assert u('/api/me')['orders']
    # WA: tanpa API key tercatat gagal, pesanan tetap jalan
    sa('/api/super/products',{'nama':'Uji','deskripsi':'','harga_biasa':3000,'harga_vip':6000,'harga_reseller':2500,'stok':9,'aktif':True})
    pid=anon('/api/home')['products'][0]['id']; buat=lambda:u('/api/orders',{'product_id':pid,'jumlah':1,'wa_number':'6281234561141','paket':'biasa'})
    a=buat(); time.sleep(.3); assert not sent
    assert 'WA gagal' in [x for x in sa('/api/admin/orders') if x['id']==a['id']][0]['wa_status'][0]
    sa('/api/super/settings',{'benefit_biasa':'','benefit_vip':'','menit_kunci':30,'wa_admin':'6289999999999','url_web':'https://bayz.test','wa_key':'token-uji'})
    b=buat(); c=buat(); time.sleep(.5); assert sent[0]['target']=='6289999999999' and b['kode_pesanan'] in sent[0]['message']+sent[1]['message']
    for o_ in (b,c): u(f"/api/orders/{o_['id']}/bukti",{'file':img})
    assert adm(f"/api/admin/orders/{b['id']}/acc",{})['wa_status']=='WA terkirim'
    link=sent[-1]['message'].split('disini: https://bayz.test')[1].split('. Terima')[0]; assert b'disiapkan' in anon(link)
    adm(f"/api/admin/orders/{b['id']}/zip",{'file':zipf}); assert anon(link)[:2]==b'PK'
    act=anon('/api/home')['aktivitas'][0]; assert act['username']=='ell***' or act['username'].endswith('***'), act
    adm(f"/api/admin/orders/{c['id']}/tolak",{'alasan':'Nominal kurang'}); assert 'Alasan: Nominal kurang' in sent[-1]['message']
    print('SEMUA UJI LULUS',kode)
finally: srv.terminate()
