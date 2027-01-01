const $=s=>document.querySelector(s),E=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let DB,all=[],R,file,fileUrl,fileNoSign,fileNoSignUrl,curTab='form',pvWanted=false;

const q=indexedDB.open('ktct',1);
q.onupgradeneeded=()=>q.result.createObjectStore('k');
q.onsuccess=()=>{
  DB=q.result;
  const g=DB.transaction('k').objectStore('k').get('all');
  g.onsuccess=async()=>{all=g.result||[];await loadDefaultSign();await loadPdfHashes();setTab('form')};
};
const persist=()=>new Promise((ok,no)=>{
  const t=DB.transaction('k','readwrite');
  t.objectStore('k').put(all,'all');
  t.oncomplete=ok;
  t.onerror=()=>{alert('Không lưu được, kiểm tra bộ nhớ máy');no()};
});

const DEF_KEY='ktct_default_cskv_v1';
let defSign={k2:'',t2:''};
function loadDefaultSign(){
  try{
    const raw=localStorage.getItem(DEF_KEY);
    if(raw){const p=JSON.parse(raw);if(p&&typeof p==='object')defSign={k2:p.k2||'',t2:p.t2||''};}
  }catch{}
  if(!DB)return Promise.resolve(defSign);
  return new Promise(ok=>{
    try{
      const g=DB.transaction('k').objectStore('k').get('default_cskv');
      g.onsuccess=()=>{
        if(g.result&&typeof g.result==='object'){
          defSign={k2:g.result.k2||defSign.k2||'',t2:g.result.t2||defSign.t2||''};
        }
        ok(defSign);
      };
      g.onerror=()=>ok(defSign);
    }catch{ok(defSign);}
  });
}
async function saveDefaultSign(k2,t2,quiet=false){
  defSign={k2:k2||'',t2:t2||''};
  try{localStorage.setItem(DEF_KEY,JSON.stringify(defSign));}catch{}
  if(DB){
    await new Promise(ok=>{
      try{
        const t=DB.transaction('k','readwrite');
        t.objectStore('k').put(defSign,'default_cskv');
        t.oncomplete=ok;
        t.onerror=ok;
      }catch{ok();}
    });
  }
  if(!quiet)alert('Đã lưu mặc định chữ ký & tên cán bộ lập biên bản.');
}
async function clearDefaultSign(){
  defSign={k2:'',t2:''};
  try{localStorage.removeItem(DEF_KEY);}catch{}
  if(DB){
    await new Promise(ok=>{
      try{
        const t=DB.transaction('k','readwrite');
        t.objectStore('k').delete('default_cskv');
        t.oncomplete=ok;
        t.onerror=ok;
      }catch{ok();}
    });
  }
  if(R){R.k2='';R.t2='';}
  draw();
  alert('Đã xóa chữ ký mặc định của cán bộ.');
}

const HASH_STORE_KEY='ktct_pdf_hashes_v1';
let pdfHashes={};

async function sha256Hex(blobOrFile){
  const buf=await blobOrFile.arrayBuffer();
  const digest=await crypto.subtle.digest('SHA-256',buf);
  return [...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
}

function loadPdfHashes(){
  try{
    const raw=localStorage.getItem(HASH_STORE_KEY);
    if(raw){const p=JSON.parse(raw);if(p&&typeof p==='object')pdfHashes=p;}
  }catch{}
  if(!DB)return Promise.resolve(pdfHashes);
  return new Promise(ok=>{
    try{
      const g=DB.transaction('k').objectStore('k').get('pdf_hashes');
      g.onsuccess=()=>{
        if(g.result&&typeof g.result==='object')pdfHashes={...pdfHashes,...g.result};
        ok(pdfHashes);
      };
      g.onerror=()=>ok(pdfHashes);
    }catch{ok(pdfHashes);}
  });
}

async function savePdfHashRecord(recordId,variant,fileName,hashHex){
  const key=`${recordId}_${variant}`;
  pdfHashes[key]={
    recordId,
    variant,
    fileName,
    sha256:hashHex,
    exportedAt:new Date().toISOString()
  };
  try{localStorage.setItem(HASH_STORE_KEY,JSON.stringify(pdfHashes));}catch{}
  if(DB){
    await new Promise(ok=>{
      try{
        const t=DB.transaction('k','readwrite');
        t.objectStore('k').put(pdfHashes,'pdf_hashes');
        t.oncomplete=ok;
        t.onerror=ok;
      }catch{ok();}
    });
  }
  return pdfHashes[key];
}

function buildSha256ManifestFile(signedInfo,unsignedInfo,record){
  const lines=[
    'BIEN BAN KIEM TRA HANH CHINH - MA BAM TOAN VEN SHA-256',
    `Record ID: ${record.id}`,
    `Co so: ${(record.cs||'').trim()}`,
    `Nguoi duoc kiem tra: ${(record.ndkt||record.t1||record.ong||'').trim()}`,
    `Ngay lap: ${record.bd||''}`,
    `Thoi diem xuat: ${new Date().toISOString()}`,
    '',
    `[CO_CHU_KY] ${signedInfo.fileName}`,
    `SHA-256: ${signedInfo.sha256}`,
    '',
    `[KHONG_CHU_KY] ${unsignedInfo.fileName}`,
    `SHA-256: ${unsignedInfo.sha256}`,
    ''
  ];
  const base=(signedInfo.fileName||'BB_KTCT').replace(/\.pdf$/i,'').replace(/_co_chu_ky$/i,'');
  return new File([lines.join('\r\n')],`${base}_SHA256.sha256.txt`,{type:'text/plain;charset=utf-8'});
}

function findMatchingHash(hashHex){
  const norm=String(hashHex||'').trim().toLowerCase();
  const entries=Object.values(pdfHashes||{});
  return entries.find(x=>String(x.sha256||'').toLowerCase()===norm)||null;
}

function openVerifyPdfDialog(recordId){
  const input=document.createElement('input');
  input.type='file';
  input.accept='.pdf,application/pdf';
  input.onchange=async()=>{
    const f=input.files?.[0];
    if(!f)return;
    try{
      const actual=await sha256Hex(f);
      const match=findMatchingHash(actual);
      const recSigned=recordId!=null?pdfHashes[`${recordId}_co_chu_ky`]:null;
      const recUnsigned=recordId!=null?pdfHashes[`${recordId}_khong_chu_ky`]:null;
      const expectedList=[recSigned,recUnsigned].filter(Boolean);

      let statusHtml='';
      if(recordId!=null){
        const hit=expectedList.find(x=>x.sha256.toLowerCase()===actual.toLowerCase());
        if(hit){
          statusHtml=`<div style="padding:10px;border-radius:6px;background:#e4f5e9;border:1px solid #2e7d32;color:#1b5e20">
            <b>HỢP LỆ — KHÔNG BỊ CAN THIỆP</b><br>
            Khớp bản xuất: <b>${E(hit.fileName)}</b> (${hit.variant==='co_chu_ky'?'Có chữ ký':'Không chữ ký'})<br>
            Thời điểm xuất: ${E(hit.exportedAt)}
          </div>`;
        }else if(match){
          const otherRec=all.find(x=>x.id==match.recordId);
          statusHtml=`<div style="padding:10px;border-radius:6px;background:#fff8e1;border:1px solid #f9a825;color:#795548">
            <b>KHỚP VỚI BIÊN BẢN KHÁC</b><br>
            File này khớp với bản ghi ID <b>${E(match.recordId)}</b> (${E(otherRec?.cs||otherRec?.ong||'Không rõ')}, ${match.variant==='co_chu_ky'?'Có chữ ký':'Không chữ ký'}).
          </div>`;
        }else{
          statusHtml=`<div style="padding:10px;border-radius:6px;background:#fdecea;border:1px solid #c62828;color:#b71c1c">
            <b>CẢNH BÁO: FILE ĐÃ BỊ CHỈNH SỬA HOẶC KHÔNG KHỚP BẢN GỐC</b><br>
            Mã SHA-256 của file hiện tại không khớp với bất kỳ bản xuất nào đã lưu của biên bản này.
          </div>`;
        }
      }else{
        statusHtml=match
          ?`<div style="padding:10px;border-radius:6px;background:#e4f5e9;border:1px solid #2e7d32;color:#1b5e20"><b>HỢP LỆ</b> — Khớp bản xuất <b>${E(match.fileName)}</b> (ID: ${E(match.recordId)})</div>`
          :`<div style="padding:10px;border-radius:6px;background:#fdecea;border:1px solid #c62828;color:#b71c1c"><b>KHÔNG KHỚP</b> — Không tìm thấy mã SHA-256 này trong lịch sử xuất.</div>`;
      }

      closeSavedModal();
      const modal=document.createElement('div');
      modal.id='savedModal';
      modal.style.cssText='position:fixed;inset:0;z-index:20;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:12px';
      modal.innerHTML=`<div style="background:#fff;color:#1c231d;width:100%;max-width:640px;border-radius:8px;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,.35)">
        <div style="display:flex;justify-content:space-between;align-items:center;background:#7a1f1f;color:#ffe9a8;padding:12px 14px;font-weight:700">
          <span>Đối chiếu toàn vẹn file PDF (SHA-256)</span>
          <button type="button" style="margin:0;background:#ffe9a8;color:#7a1f1f;padding:6px 12px" onclick="closeSavedModal()">Đóng</button>
        </div>
        <div style="padding:14px;display:flex;flex-direction:column;gap:10px">
          ${statusHtml}
          <div class="c" style="word-break:break-all;font-size:13px">
            <div><b>File kiểm tra:</b> ${E(f.name)} (${(f.size/1024).toFixed(1)} KB)</div>
            <div><b>SHA-256 thực tế:</b> <code>${actual}</code></div>
            ${recSigned?`<div><b>SHA-256 gốc (Có chữ ký):</b> <code>${E(recSigned.sha256)}</code></div>`:'<div class="meta">Chưa có mã gốc (Có chữ ký) trong máy.</div>'}
            ${recUnsigned?`<div><b>SHA-256 gốc (Không chữ ký):</b> <code>${E(recUnsigned.sha256)}</code></div>`:'<div class="meta">Chưa có mã gốc (Không chữ ký) trong máy.</div>'}
          </div>
        </div>
      </div>`;
      modal.addEventListener('click',e=>{if(e.target===modal)closeSavedModal();});
      document.body.appendChild(modal);
    }catch(err){
      alert('Không thể tính SHA-256: '+(err?.message||err));
    }
  };
  input.click();
}

// Định dạng 2 chữ số (01, 02, ..., 23)
const pad2=v=>String(v??'').padStart(2,'0');

// Lấy ngày giờ hiện tại dạng YYYY-MM-DDTHH:mm (24 giờ)
const now=()=>{
  const d=new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

// Parse an toàn từ chuỗi YYYY-MM-DDTHH:mm hoặc DD/MM/YYYY HH:mm (24h)
const tm=v=>{
  if(!v)return[];
  const s=String(v).trim();
  const m1=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[T ](\d{1,2}):(\d{1,2})/);
  if(m1)return[+m1[4],+m1[5],+m1[3],+m1[2],+m1[1]];
  const m2=s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{1,2})/);
  if(m2)return[+m2[4],+m2[5],+m2[1],+m2[2],+m2[3]];
  const d=new Date(s);
  if(isNaN(d))return[];
  return[d.getHours(),d.getMinutes(),d.getDate(),d.getMonth()+1,d.getFullYear()];
};

// Tách ngày và giờ 24h cho ô nhập liệu
const splitDT=v=>{
  const p=tm(v);
  if(!p.length)return{d:'',h:'00',m:'00'};
  return{d:`${p[4]}-${pad2(p[3])}-${pad2(p[2])}`,h:pad2(p[0]),m:pad2(p[1])};
};

// Tạo ô nhập ngày + giờ 24h (không bị trình duyệt đổi thành AM/PM)
function dtInput(k,l,v){
  const {d,h,m}=splitDT(v);
  return `<div class="w6" style="margin-top:8px">
    <div style="font-size:14px;margin-bottom:4px">${l} <span style="color:#525d53;font-size:12px">(24 giờ)</span></div>
    <div style="display:flex;gap:6px;align-items:center">
      <input type="date" id="${k}_d" value="${d}" style="flex:1.6" onchange="updDT('${k}')">
      <input type="number" id="${k}_h" min="0" max="23" value="${h}" placeholder="HH" style="flex:0.7;text-align:center" title="Giờ (00-23)" oninput="updDT('${k}')">
      <b>:</b>
      <input type="number" id="${k}_m" min="0" max="59" value="${m}" placeholder="mm" style="flex:0.7;text-align:center" title="Phút (00-59)" oninput="updDT('${k}')">
    </div>
  </div>`;
}

function updDT(k){
  const d=$('#'+k+'_d')?.value;
  let h=parseInt($('#'+k+'_h')?.value,10);
  let m=parseInt($('#'+k+'_m')?.value,10);
  if(isNaN(h))h=0; if(isNaN(m))m=0;
  h=Math.max(0,Math.min(23,h));
  m=Math.max(0,Math.min(59,m));
  R[k]=d?`${d}T${pad2(h)}:${pad2(m)}`:'';
  pv();
}

const F=[
  ['cs','Cơ sở/hộ gia đình/nhà cho thuê'],
  ['to','Tổ'],['ap','Ấp'],
  ['ong','Chủ cơ sở / Ông (bà)'],
  ['ndkt','Người được kiểm tra (nếu khác chủ cơ sở)'],
  ['ns','Sinh ngày','date'],['cc','Số ĐDCN/CCCD/CC'],['sdt','Số điện thoại','tel'],
  ['hktt','HKTT'],['de','Để kiểm tra','area'],['kq','Kết quả kiểm tra','area'],
  ['tg','Tạm giữ','area'],['hen','Hẹn đến lúc','dt24'],
  ['noi','Nơi hẹn đến giải quyết'],['end','Kết thúc lúc','dt24']
];
const P=[['ten','Họ tên'],['ns','Ngày sinh (dd/mm/yyyy)'],['cc','Số CCCD/ĐDCN'],['tt','Thường trú'],['sdt','Số điện thoại'],['loi','Lỗi vi phạm'],['gc','Ghi chú']];
const uniq=a=>[...new Set(a.filter(Boolean))].reverse().slice(0,30);
const old=k=>uniq(all.flatMap(r=>['ten','cv','dv'].includes(k)?r.doan.map(d=>d[k]):['tt','loi','gc'].includes(k)?r.nk.map(p=>p[k]):k==='sdt'?[r.sdt,...r.nk.map(p=>p.sdt)]:[r[k]]));
const W={bd:6,ten:6,cv:3,dv:3,cs:6,to:2,ap:4,ong:3,ndkt:3,ns:2,cc:3,sdt:3,hktt:6,hen:6,noi:6,end:6,tt:6,loi:6,gc:6,t2:6,t1:6};

let n=0;
const inp=(k,l,v,t,on,w=W[k]||6)=>{
  if(t==='dt24')return dtInput(k,l,v);
  const o=old(k),id='d'+ ++n;
  if(t=='area')return `<label class="w6">${l}<textarea rows="3" oninput="${on}">${E(v)}</textarea></label>`
    +(o.length?`<select class="w6" onchange="const e=this.previousElementSibling.querySelector('textarea');e.value=this.value;e.dispatchEvent(new Event('input',{bubbles:true}));this.selectedIndex=0"><option disabled selected>Chọn nội dung đã nhập…</option>${o.map(x=>`<option value="${E(x)}">${E(x.slice(0,60))}</option>`).join('')}</select>`:'');
  const sg=!t&&o.length;
  return `<label class="w${w}">${l}<input type="${t||'text'}" value="${E(v||'')}" ${sg?`list="${id}"`:''} oninput="${on}">${sg?`<datalist id="${id}">${o.map(x=>`<option value="${E(x)}">`).join('')}</datalist>`:''}</label>`;
};

function syncTabUI(){
  ['form','list','stats'].forEach(t=>{
    const b=$('#tab-'+t);
    if(!b)return;
    const on=t===curTab;
    b.classList.toggle('active',on);
    b.setAttribute('aria-current',on?'page':'false');
  });
  const showPv=curTab==='form'&&pvWanted&&!!R;
  document.body.classList.toggle('xem',showPv);
  $('#pv').hidden=!showPv;
  $('#btnPv').textContent=showPv?'Ẩn xem trước':'Xem trước';
}

function setTab(t,record){
  curTab=t;
  scrollTo({top:0,behavior:'instant'});
  if(t==='form')form(record);
  else if(t==='list')list();
  else stats();
  syncTabUI();
}

let pvT;
function pv(){
  syncTabUI();
  clearTimeout(pvT);
  if(curTab==='form'&&pvWanted&&R){
    pvT=setTimeout(async()=>{
      try{
        const {c}=await pages(R);
        $('#pvd').replaceChildren(...c);
      }catch(e){
        $('#pvd').innerHTML=`<div class="warn">Không tải được bản xem trước: ${E(e.message||'Không tải được ảnh nền bg-1.jpg / bg-2.jpg')}</div>`;
      }
    },220);
  }
}
function toggle(){
  if(curTab!=='form')setTab('form',R);
  pvWanted=!pvWanted;
  pv();
}
addEventListener('input',()=>setTimeout(pv));
addEventListener('resize',pv);

function form(r){
  const last=all.at(-1);
  file=null;
  R=r?structuredClone(r):{
    id:Date.now(),bd:now(),
    doan:last?structuredClone(last.doan):[0,1,2,3,4].map(()=>({})),
    nk:[],de:'Việc chấp hành quy định về đăng ký, quản lý cư trú',
    k2:defSign.k2||'',t2:defSign.t2||''
  };
  draw();
}

function draw(){
  $('#m').innerHTML=dtInput('bd','Bắt đầu lúc',R.bd)
  +'<fieldset><legend>Đoàn kiểm tra</legend>'
  +R.doan.map((d,i)=>`<div class="c g">${[['ten','Họ tên'],['cv','Chức vụ'],['dv','Đơn vị']].map(([k,l])=>inp(k,`${i+1}. ${l}`,d[k],'',`R.doan[${i}].${k}=this.value`)).join('')}</div>`).join('')
  +'</fieldset><fieldset><legend>Nội dung biên bản</legend><div class="g">'
  +F.map(([k,l,t])=>inp(k,l,R[k],t,`R.${k}=this.value`)).join('')
  +'</div></fieldset>'
  +'<fieldset><legend>Nhân khẩu được kiểm tra</legend>'
  +R.nk.map((p,i)=>`<div class="c g">${P.map(([k,l])=>inp(k,l,p[k],k==='sdt'?'tel':'',`R.nk[${i}].${k}=this.value`,k==='sdt'?3:undefined)).join('')}<button class="s" type="button" onclick="R.nk.splice(${i},1);draw()">Xóa người này</button></div>`).join('')
  +'<button class="s" type="button" onclick="R.nk.push({});draw()">Thêm người</button>'
  +'<button class="s" type="button" onclick="fill()">Đưa danh sách vào kết quả</button></fieldset>'
  +'<fieldset><legend>Ảnh chữ ký</legend>'
  +[['k1','Đại diện bên được kiểm tra'],['k2','Cán bộ lập biên bản (CSKV)']].map(([k,l])=>`<label>${l}<input type="file" accept="image/*" onchange="sign('${k}',this.files[0])"></label>${R[k]?`<img class="k" src="${R[k]}">`:''}`).join('')
  +inp('t2','Họ tên cán bộ lập biên bản',R.t2,'',"R.t2=this.value")
  +`<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:6px">`
  +`<button type="button" class="s" onclick="saveDefaultSign(R.k2,R.t2)">⭐ Lưu mặc định chữ ký & tên CB</button>`
  +`<button type="button" class="ghost" onclick="R.k2=defSign.k2||'';R.t2=defSign.t2||'';draw()">Nạp lại mặc định</button>`
  +`<button type="button" class="ghost" onclick="clearDefaultSign()">Xóa mặc định CB</button>`
  +`${defSign.k2||defSign.t2?`<span class="meta">Đang có mặc định: <b>${E(defSign.t2||'Đã lưu ảnh')}</b></span>`:`<span class="meta">Chưa có mặc định CB</span>`}`
  +`</div>`
  +inp('t1','Đại diện bên được kiểm tra (họ tên ký tên)',R.t1,'',"R.t1=this.value")
  +'</fieldset>'
  +'<button type="button" onclick="save()">Lưu biên bản</button>'
  +'<button type="button" onclick="make()">Tạo PDF</button><div id="o"></div>';
  pv();
}

function fill(){
  R.kq=((R.kq||'')+'\n'+R.nk.map((p,i)=>{
    const parts=[
      `${i+1}. ${p.ten||''}`,
      p.ns?`sinh ${p.ns}`:'',
      p.cc?`CCCD/ĐDCN ${p.cc}`:'',
      p.tt?`TT: ${p.tt}`:'',
      p.sdt?`SĐT: ${p.sdt}`:'',
      p.loi?`Vi phạm: ${p.loi}`:''
    ].filter(Boolean);
    return parts.join(', ');
  }).join('\n')).trim();
  draw();
}

async function sign(k,f){
  if(!f)return;
  const b=await createImageBitmap(f),s=Math.min(1,600/b.width);
  const c=document.createElement('canvas');c.width=b.width*s;c.height=b.height*s;
  const x=c.getContext('2d');x.drawImage(b,0,0,c.width,c.height);
  const d=x.getImageData(0,0,c.width,c.height),a=d.data;
  for(let i=0;i<a.length;i+=4)if(a[i]+a[i+1]+a[i+2]>390)a[i+3]=0;
  x.putImageData(d,0,0);R[k]=c.toDataURL();
  if(k==='k2'&&!defSign.k2){await saveDefaultSign(R.k2,R.t2||defSign.t2||'',true);}
  draw();
}

async function save(quiet){
  const i=all.findIndex(x=>x.id==R.id),v=structuredClone(R);
  i<0?all.push(v):all[i]=v;
  await persist();
  if(!quiet)alert('Đã lưu');
}

const D=v=>v?v.split('-').reverse().join('/'):'';
const S=150/72;
// Tỉ lệ xuất A4 300 DPI (tương đương ~2480 x 3508 px cho khổ 210x297mm) để in rõ nét như file gốc
const PDF_PT_W=595.28, PDF_PT_H=841.89;
const PRINT_SCALE=300/72; // ~4.1667x so với hệ tọa độ pt

// Nạp ảnh KHÔNG dùng crossOrigin='anonymous' để tránh lỗi khi mở từ file:// hoặc máy chủ nội bộ không trả CORS header
const load=u=>new Promise((ok,no)=>{
  const i=new Image();
  i.onload=()=>ok(i);
  i.onerror=()=>no(new Error('Không tìm thấy hoặc không đọc được file ảnh: '+u));
  i.src=u;
});

// Cache ảnh nền dạng lazy (chỉ tải khi cần, không làm hỏng vĩnh viễn nếu lần đầu lỗi)
let _bgCache=null;
function getBG(){
  if(!_bgCache){
    _bgCache=Promise.all([load('bg-1.jpg'),load('bg-2.jpg')]).catch(err=>{
      _bgCache=null;
      throw err;
    });
  }
  return _bgCache;
}

// Chỉ làm mờ vùng có dấu chấm mẫu dựa trên tọa độ L[], giữ nguyên toàn bộ chữ/khung in sẵn của biểu mẫu
function drawTemplateWithFadedDots(canvas,img,pageIndex){
  const baseW=img.naturalWidth||img.width;
  const baseH=img.naturalHeight||img.height;
  canvas.width=baseW;
  canvas.height=baseH;
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,baseW,baseH);
  ctx.drawImage(img,0,0,baseW,baseH);

  // Tỉ lệ hệ tọa độ L[] so với kích thước ảnh gốc của trang
  const scaleX=baseW/PDF_PT_W;
  const scaleY=baseH/PDF_PT_H;

  if(typeof L!=='undefined'&&Array.isArray(L)){
    ctx.save();
    ctx.fillStyle='rgba(255,255,255,0.68)';
    for(const row of L){
      if(!row)continue;
      const[p,y,segs]=row;
      if(p!==pageIndex||!Array.isArray(segs))continue;
      for(const seg of segs){
        if(!seg)continue;
        const[a,b]=seg;
        ctx.fillRect(a*scaleX,(y-7)*scaleY,(b-a)*scaleX,7.5*scaleY);
      }
    }
    ctx.restore();
  }
}

async function pages(r,includeSign=true){
  const bg=await getBG();
  const c=bg.map((img,idx)=>{
    const e=document.createElement('canvas');
    drawTemplateWithFadedDots(e,img,idx);
    return e;
  });
  const x=c.map(e=>{const g=e.getContext('2d');g.scale(S,S);g.fillStyle='#000';return g});
  let over=false;

  const font=(g,z,bold=false)=>g.font=(bold?'700 ':'400 ')+z+'px "Times New Roman",Tinos,serif';

  const put=(n,k,t,bold=false,align='center')=>{
    if(!L[n]||!L[n][2]||!L[n][2][k])return;
    const[p,y,s]=L[n],[a,b]=s[k];
    if(t==null||t==='')return;
    font(x[p],13,bold);
    x[p].textAlign=align;
    const tx=align==='left'?a+2:(a+b)/2;
    x[p].fillText(String(t),tx,y-2,b-a-2);
    x[p].textAlign='left';
  };

  const flow=(from,to,text,bold=false)=>{
    if(!text)return;
    const ls=L.slice(from,to+1);let out,z=13;
    for(;z>=9;z--){
      font(x[0],z,bold);out=[];
      for(const para of String(text).split('\n')){
        let cur='';
        for(const w of para.split(/\s+/)){
          const t=cur?cur+' '+w:w,s=ls[out.length]?.[2][0];
          if(cur&&s&&x[0].measureText(t).width>s[1]-s[0]-4){out.push(cur);cur=w}else cur=t;
        }
        out.push(cur);
      }
      if(out.length<=ls.length)break;
    }
    if(out.length>ls.length){over=true;z=9}
    out.slice(0,ls.length).forEach((t,i)=>{
      const[p,y,s]=ls[i];
      font(x[p],z,bold);
      x[p].fillText(t,s[0][0]+2,y-2,s[0][1]-s[0][0]-4);
    });
  };

  const time=(n,v,short)=>tm(v).forEach((t,k)=>{
    const txt=(k===4)?(short?String(t).slice(2):String(t)):pad2(t);
    put(n,k,txt,false,'center');
  });

  // Chủ cơ sở hiển thị tại "Của ông (bà):" (không tô đậm)
  const ownerName=(r.ong||'').trim();
  // Người được kiểm tra (nếu khác chủ cơ sở) CHỈ hiển thị ở phần ký tên
  const signName=(r.t1||'').trim()||(r.ndkt||'').trim()||ownerName;

  time(0,r.bd,1);
  r.doan.forEach((d,i)=>{
    put(1+i,0,d.ten,false,'left');
    put(1+i,1,d.cv,false,'left');
    put(1+i,2,d.dv,false,'left');
  });
  put(6,0,r.cs,false,'left');
  put(7,0,r.to,false,'center');
  put(7,1,r.ap,false,'left');
  put(8,0,ownerName,false,'left');
  if(r.ns)r.ns.split('-').reverse().forEach((v,k)=>put(8,k+1,k<2?pad2(v):v,false,'center'));
  put(9,0,r.cc,false,'center');
  put(9,1,r.sdt,false,'center');
  flow(10,11,r.hktt);
  flow(12,13,r.de);
  flow(14,45,r.kq);
  flow(46,52,r.tg);
  time(53,r.hen);
  flow(54,54,r.noi);
  time(55,r.end);

  const[p,y]=L[56],g=x[p];
  const signLeftName=includeSign?signName:'';
  for(const[cx,k,n]of[[196,includeSign?r.k1:'',signLeftName],[432,includeSign?r.k2:'',r.t2]]){
    if(k){
      const i=await load(k),q=Math.min(160/i.width,60/i.height);
      g.drawImage(i,cx-i.width*q/2,y-14-i.height*q,i.width*q,i.height*q);
    }
    if(n){
      font(g,13,true);
      g.textAlign='center';
      g.fillText(n,cx,y-2,170);
      g.textAlign='left';
    }
  }
  return{c,over};
}

// Dựng trang ở độ phân giải cao (300 DPI A4) để xuất PDF & in rõ nét như file gốc
async function printPages(r,includeSign=true){
  const bg=await getBG();
  const targetW=Math.round(PDF_PT_W*PRINT_SCALE);
  const targetH=Math.round(PDF_PT_H*PRINT_SCALE);
  const c=bg.map((img,idx)=>{
    const e=document.createElement('canvas');
    e.width=targetW;
    e.height=targetH;
    const ctx=e.getContext('2d',{alpha:false});
    ctx.imageSmoothingEnabled=true;
    ctx.imageSmoothingQuality='high';
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,targetW,targetH);
    ctx.drawImage(img,0,0,targetW,targetH);

    // Làm mờ nhẹ các đoạn dấu chấm mẫu theo tọa độ L[]
    if(typeof L!=='undefined'&&Array.isArray(L)){
      ctx.save();
      ctx.scale(PRINT_SCALE,PRINT_SCALE);
      ctx.fillStyle='rgba(255,255,255,0.68)';
      for(const row of L){
        if(!row)continue;
        const[p,y,segs]=row;
        if(p!==idx||!Array.isArray(segs))continue;
        for(const seg of segs){
          if(!seg)continue;
          const[a,b]=seg;
          ctx.fillRect(a,y-7,b-a,7.5);
        }
      }
      ctx.restore();
    }
    return e;
  });

  const x=c.map(e=>{
    const g=e.getContext('2d');
    g.scale(PRINT_SCALE,PRINT_SCALE);
    g.fillStyle='#000';
    g.textBaseline='alphabetic';
    return g;
  });
  let over=false;

  const font=(g,z,bold=false)=>g.font=(bold?'700 ':'400 ')+z+'px "Times New Roman",Tinos,serif';

  const put=(n,k,t,bold=false,align='center')=>{
    if(!L[n]||!L[n][2]||!L[n][2][k])return;
    const[p,y,s]=L[n],[a,b]=s[k];
    if(t==null||t==='')return;
    font(x[p],13,bold);
    x[p].textAlign=align;
    const tx=align==='left'?a+2:(a+b)/2;
    x[p].fillText(String(t),tx,y-2,b-a-2);
    x[p].textAlign='left';
  };

  const flow=(from,to,text,bold=false)=>{
    if(!text)return;
    const ls=L.slice(from,to+1);let out,z=13;
    for(;z>=9;z--){
      font(x[0],z,bold);out=[];
      for(const para of String(text).split('\n')){
        let cur='';
        for(const w of para.split(/\s+/)){
          const t=cur?cur+' '+w:w,s=ls[out.length]?.[2][0];
          if(cur&&s&&x[0].measureText(t).width>s[1]-s[0]-4){out.push(cur);cur=w}else cur=t;
        }
        out.push(cur);
      }
      if(out.length<=ls.length)break;
    }
    if(out.length>ls.length){over=true;z=9}
    out.slice(0,ls.length).forEach((t,i)=>{
      const[p,y,s]=ls[i];
      font(x[p],z,bold);
      x[p].fillText(t,s[0][0]+2,y-2,s[0][1]-s[0][0]-4);
    });
  };

  const time=(n,v,short)=>tm(v).forEach((t,k)=>{
    const txt=(k===4)?(short?String(t).slice(2):String(t)):pad2(t);
    put(n,k,txt,false,'center');
  });

  const ownerName=(r.ong||'').trim();
  const signName=(r.t1||'').trim()||(r.ndkt||'').trim()||ownerName;

  time(0,r.bd,1);
  r.doan.forEach((d,i)=>{
    put(1+i,0,d.ten,false,'left');
    put(1+i,1,d.cv,false,'left');
    put(1+i,2,d.dv,false,'left');
  });
  put(6,0,r.cs,false,'left');
  put(7,0,r.to,false,'center');
  put(7,1,r.ap,false,'left');
  put(8,0,ownerName,false,'left');
  if(r.ns)r.ns.split('-').reverse().forEach((v,k)=>put(8,k+1,k<2?pad2(v):v,false,'center'));
  put(9,0,r.cc,false,'center');
  put(9,1,r.sdt,false,'center');
  flow(10,11,r.hktt);
  flow(12,13,r.de);
  flow(14,45,r.kq);
  flow(46,52,r.tg);
  time(53,r.hen);
  flow(54,54,r.noi);
  time(55,r.end);

  const[p,y]=L[56],g=x[p];
  const signLeftName=includeSign?signName:'';
  for(const[cx,k,n]of[[196,includeSign?r.k1:'',signLeftName],[432,includeSign?r.k2:'',r.t2]]){
    if(k){
      const i=await load(k),q=Math.min(160/i.width,60/i.height);
      g.drawImage(i,cx-i.width*q/2,y-14-i.height*q,i.width*q,i.height*q);
    }
    if(n){
      font(g,13,true);
      g.textAlign='center';
      g.fillText(n,cx,y-2,170);
      g.textAlign='left';
    }
  }
  return{c,over};
}

// Tải file PDF về máy (hỗ trợ cả điện thoại & máy tính)
function down(f){
  if(!f)return;
  const a=document.createElement('a');
  const u=URL.createObjectURL(f);
  a.href=u;
  a.download=f.name||'BienBan_KTCT.pdf';
  a.rel='noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(()=>{a.remove();URL.revokeObjectURL(u);},5000);
}

// Chia sẻ file PDF qua Zalo / Share Sheet hệ điều hành
async function share(){
  if(!file)return;
  try{
    if(navigator.canShare&&navigator.canShare({files:[file]})){
      await navigator.share({
        files:[file],
        title:file.name,
        text:'Gửi biên bản kiểm tra cư trú (PDF)'
      });
      return;
    }
  }catch(err){
    if(err?.name==='AbortError')return;
  }
  down(file);
  alert('Đã tải file PDF về máy. Anh mở Zalo và chọn gửi file vừa tải ('+file.name+').');
}

async function shareFile(f){
  if(!f)return;
  try{
    if(navigator.canShare&&navigator.canShare({files:[f]})){
      await navigator.share({files:[f],title:f.name,text:'Gửi biên bản kiểm tra cư trú (PDF)'});
      return;
    }
  }catch(err){
    if(err?.name==='AbortError')return;
  }
  down(f);
  alert('Đã tải file PDF về máy. Mở Zalo và chọn gửi file vừa tải ('+f.name+').');
}

async function make(){
  await save(1);
  const o=$('#o');
  o.textContent='Đang tạo 2 file PDF (có chữ ký & không chữ ký)…';
  try{
    const signed=await buildPdfForRecord(R,true);
    const unsigned=await buildPdfForRecord(R,false);
    const [hSigned,hUnsigned]=await Promise.all([sha256Hex(signed.pdfFile),sha256Hex(unsigned.pdfFile)]);
    const signedMeta=await savePdfHashRecord(R.id,'co_chu_ky',signed.pdfFile.name,hSigned);
    const unsignedMeta=await savePdfHashRecord(R.id,'khong_chu_ky',unsigned.pdfFile.name,hUnsigned);
    const hashFile=buildSha256ManifestFile(signedMeta,unsignedMeta,R);
    window._lastHashFile=hashFile;

    file=signed.pdfFile;
    if(fileUrl)URL.revokeObjectURL(fileUrl);
    fileUrl=signed.pdfUrl;
    fileNoSign=unsigned.pdfFile;
    if(fileNoSignUrl)URL.revokeObjectURL(fileNoSignUrl);
    fileNoSignUrl=unsigned.pdfUrl;
    const over=signed.over||unsigned.over;
    o.innerHTML=(over?'<div class="warn"><b>Có nội dung quá dài, bị cắt bớt. Hãy rút gọn.</b></div>':'')
      +`<div style="margin-top:8px;display:flex;flex-direction:column;gap:8px">`
      +`<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">`
      +`<b>1. Có chữ ký:</b>`
      +`<button type="button" onclick="down(file)">⬇ Tải PDF</button>`
      +`<button type="button" style="background:#0068ff;color:#fff" onclick="shareFile(file)">📤 Gửi Zalo</button>`
      +`<a class="button ghost" href="${fileUrl}" target="_blank" rel="noopener" style="display:inline-block;padding:10px 14px;border-radius:6px;text-decoration:none">👁 Xem</a>`
      +`</div>`
      +`<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">`
      +`<b>2. Không chữ ký:</b>`
      +`<button type="button" class="s" onclick="down(fileNoSign)">⬇ Tải PDF</button>`
      +`<button type="button" style="background:#0068ff;color:#fff" onclick="shareFile(fileNoSign)">📤 Gửi Zalo</button>`
      +`<a class="button ghost" href="${fileNoSignUrl}" target="_blank" rel="noopener" style="display:inline-block;padding:10px 14px;border-radius:6px;text-decoration:none">👁 Xem</a>`
      +`</div>`
      +`<div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">`
      +`<button type="button" class="ghost" onclick="down(window._lastHashFile)">🔐 Tải file .sha256.txt</button>`
      +`<button type="button" class="ghost" onclick="openVerifyPdfDialog(${R.id})">🛡 Đối chiếu file PDF</button>`
      +`</div>`
      +`<div class="meta" style="word-break:break-all;font-size:12px">`
      +`SHA-256 (Có chữ ký): <code>${hSigned}</code><br>`
      +`SHA-256 (Không chữ ký): <code>${hUnsigned}</code>`
      +`</div>`
      +`</div>`;
  }catch(e){
    const msg=String(e.message||'');
    const hint=/Tainted canvases/i.test(msg)
      ?'<br><b>Cách khắc phục:</b> Trình duyệt chặn xuất ảnh khi mở trực tiếp bằng đường dẫn <code>file://</code>. Hãy mở ứng dụng qua <b>VS Code Live Server</b>, chạy <code>python -m http.server 8000</code> trong thư mục dự án, hoặc đưa lên <b>GitHub Pages / HTTPS</b>.'
      :'';
    o.innerHTML=`<div class="warn">Lỗi tạo PDF: ${E(msg)}${hint}</div>`;
  }
}

async function buildPdfForRecord(r,includeSign=true){
  if(!window.jspdf?.jsPDF)throw new Error('Thiếu thư viện jsPDF');
  const{c,over}=await printPages(r,includeSign);
  const d=new jspdf.jsPDF({unit:'pt',format:'a4',compress:false});
  c.forEach((e,i)=>{
    if(i)d.addPage();
    d.addImage(e.toDataURL('image/jpeg',0.99),'JPEG',0,0,PDF_PT_W,PDF_PT_H,undefined,'SLOW');
  });
  const datePart=(r.bd||'').slice(0,10)||'khong_ngay';
  const slug=(r.t1||r.ndkt||r.ong||r.cs||'bien_ban').toString().trim().replace(/[^\p{L}\p{N}_-]+/gu,'_').slice(0,30);
  const suffix=includeSign?'co_chu_ky':'khong_chu_ky';
  const pdfFile=new File([d.output('blob')],`BB_KTCT_${datePart}_${slug}_${suffix}.pdf`,{type:'application/pdf'});
  const pdfUrl=URL.createObjectURL(pdfFile);
  return{pdfFile,pdfUrl,over};
}

function closeSavedModal(){
  const m=$('#savedModal');
  if(!m)return;
  if(m.dataset.url)URL.revokeObjectURL(m.dataset.url);
  if(m.dataset.urlNoSign)URL.revokeObjectURL(m.dataset.urlNoSign);
  m.remove();
}

async function openSavedRecord(id,autoShare=false){
  const r=all.find(x=>x.id==id);
  if(!r)return;
  closeSavedModal();
  const modal=document.createElement('div');
  modal.id='savedModal';
  modal.style.cssText='position:fixed;inset:0;z-index:20;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:12px';
  modal.innerHTML=`<div style="background:#fff;color:#1c231d;width:100%;max-width:860px;max-height:92vh;border-radius:8px;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 10px 30px rgba(0,0,0,.35)">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;background:#7a1f1f;color:#ffe9a8;padding:12px 14px;font-weight:700">
      <span>Biên bản: ${E(r.cs||r.ong||r.ndkt||'Chưa đặt tên')} (${D((r.bd||'').slice(0,10))})</span>
      <button type="button" style="margin:0;background:#ffe9a8;color:#7a1f1f;padding:6px 12px" onclick="closeSavedModal()">Đóng</button>
    </div>
    <div id="savedModalBody" style="padding:12px;overflow:auto;flex:1">Đang dựng bản xem biên bản…</div>
  </div>`;
  modal.addEventListener('click',e=>{if(e.target===modal)closeSavedModal();});
  document.body.appendChild(modal);
  try{
    const{c,over}=await pages(r,true);
    const signed=await buildPdfForRecord(r,true);
    const unsigned=await buildPdfForRecord(r,false);
    const [hSigned,hUnsigned]=await Promise.all([sha256Hex(signed.pdfFile),sha256Hex(unsigned.pdfFile)]);
    const signedMeta=await savePdfHashRecord(r.id,'co_chu_ky',signed.pdfFile.name,hSigned);
    const unsignedMeta=await savePdfHashRecord(r.id,'khong_chu_ky',unsigned.pdfFile.name,hUnsigned);
    window._savedHashFile=buildSha256ManifestFile(signedMeta,unsignedMeta,r);
    modal.dataset.url=signed.pdfUrl;
    modal.dataset.urlNoSign=unsigned.pdfUrl;
    window._savedPdfFile=signed.pdfFile;
    window._savedPdfFileNoSign=unsigned.pdfFile;
    const body=$('#savedModalBody');
    body.innerHTML=((over||unsigned.over)?'<div class="warn"><b>Có nội dung quá dài, bị cắt bớt khi xuất PDF.</b></div>':'')
      +`<div style="display:flex;flex-direction:column;gap:8px;margin-bottom:10px">
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
          <b>1. Có chữ ký:</b>
          <button type="button" onclick="down(window._savedPdfFile)">⬇ Tải PDF</button>
          <button type="button" style="background:#0068ff;color:#fff" onclick="shareFile(window._savedPdfFile)">📤 Gửi Zalo</button>
          <a class="button ghost" href="${signed.pdfUrl}" target="_blank" rel="noopener" style="display:inline-block;padding:10px 14px;border-radius:6px;text-decoration:none">👁 Tab mới</a>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
          <b>2. Không chữ ký:</b>
          <button type="button" class="s" onclick="down(window._savedPdfFileNoSign)">⬇ Tải PDF</button>
          <button type="button" style="background:#0068ff;color:#fff" onclick="shareFile(window._savedPdfFileNoSign)">📤 Gửi Zalo</button>
          <a class="button ghost" href="${unsigned.pdfUrl}" target="_blank" rel="noopener" style="display:inline-block;padding:10px 14px;border-radius:6px;text-decoration:none">👁 Tab mới</a>
          <button type="button" class="s" onclick="closeSavedModal();setTab('form',all.find(x=>x.id==${r.id}))">✎ Sửa biên bản</button>
          <button type="button" class="ghost" onclick="down(window._savedHashFile)">🔐 Tải .sha256.txt</button>
          <button type="button" class="ghost" onclick="openVerifyPdfDialog(${r.id})">🛡 Đối chiếu PDF</button>
        </div>
      </div>
      <div id="savedCanvasWrap"></div>`;
    const wrap=$('#savedCanvasWrap');
    c.forEach(cv=>{
      cv.style.cssText='width:100%;display:block;margin-bottom:10px;border:1px solid #9aa395;background:#fff';
      wrap.appendChild(cv);
    });
    if(autoShare)await shareSavedFile();
  }catch(e){
    const body=$('#savedModalBody');
    if(body)body.innerHTML=`<div class="warn">Không mở được biên bản: ${E(e.message)}</div>`;
  }
}

async function shareSavedFile(){
  const f=window._savedPdfFile;
  if(!f)return;
  try{
    if(navigator.canShare&&navigator.canShare({files:[f]})){
      await navigator.share({files:[f],title:f.name,text:'Gửi biên bản kiểm tra cư trú (PDF)'});
      return;
    }
  }catch(err){
    if(err?.name==='AbortError')return;
  }
  down(f);
  alert('Đã tải file PDF về máy. Anh mở Zalo và chọn gửi file vừa tải ('+f.name+').');
}

function renderList(kw=''){
  const qk=kw.trim().toLowerCase();
  const items=[...all].reverse().filter(r=>{
    if(!qk)return true;
    return [r.cs,r.ong,r.ndkt,r.t1,r.cc,r.ap,r.bd].some(v=>String(v||'').toLowerCase().includes(qk));
  });
  $('#listBody').innerHTML=items.map(r=>{
    const nguoi=r.ndkt?.trim()||r.ong||'Chưa rõ người được kiểm tra';
    const chu=r.ndkt?.trim()&&r.ong?.trim()?` • Chủ CS: ${E(r.ong)}`:'';
    return `<div class="c">
      <b>${E(r.cs||nguoi||'Chưa đặt tên')}</b>
      <div class="meta">Người ĐKT: <b>${E(nguoi)}</b>${chu} • ${D((r.bd||'').slice(0,10))} • ${r.nk?.length||0} người</div>
      <button type="button" onclick="openSavedRecord(${r.id},false)">👁 Xem</button>
      <button type="button" style="background:#0068ff;color:#fff" onclick="openSavedRecord(${r.id},true)">📤 Gửi Zalo</button>
      <button type="button" onclick="setTab('form',all.find(x=>x.id==${r.id}))">Mở & sửa</button>
      <button type="button" class="ghost" onclick="openVerifyPdfDialog(${r.id})">🛡 Đối chiếu file PDF</button>
      <button type="button" class="s" onclick="del(${r.id})">Xóa</button>
    </div>`;
  }).join('')||'<div class="c">Không tìm thấy biên bản phù hợp.</div>';
}

function list(){
  $('#m').innerHTML=`<div class="toolbar">
    <input id="qList" type="search" placeholder="Tìm theo cơ sở, người được kiểm tra, CCCD, ấp…" oninput="renderList(this.value)">
    <button type="button" class="ghost" onclick="openVerifyPdfDialog(null)">🛡 Đối chiếu file PDF</button>
    <button type="button" onclick="setTab('form')">+ Lập mới</button>
  </div><div id="listBody"></div>`;
  renderList('');
}

async function del(id){
  if(confirm('Xóa hẳn biên bản này?')){
    all=all.filter(x=>x.id!=id);
    await persist();
    list();
  }
}

const rows=m=>all.filter(r=>(r.bd||'').startsWith(m)).flatMap(r=>r.nk.map(p=>[D((r.bd||'').slice(0,10)),r.cs,...P.map(([k])=>p[k])]));

function stats(m=now().slice(0,7)){
  const rs=all.filter(r=>(r.bd||'').startsWith(m));
  const n=rows(m);
  const loiIdx=2+P.findIndex(([k])=>k==='loi');
  const gcIdx=2+P.findIndex(([k])=>k==='gc');
  const sdtIdx=2+P.findIndex(([k])=>k==='sdt');
  const bad=n.filter(x=>x[loiIdx]);
  const c={};bad.forEach(x=>c[x[loiIdx]]=(c[x[loiIdx]]||0)+1);
  $('#m').innerHTML=`<label>Tháng thống kê<input type="month" value="${m}" onchange="stats(this.value)"></label>
  <div class="kpi">
    <div>Biên bản<b>${rs.length}</b></div>
    <div>Lượt kiểm tra<b>${n.length}</b></div>
    <div>Lượt vi phạm<b>${bad.length}</b></div>
  </div>`
  +(Object.keys(c).length?'<fieldset><legend>Phân loại lỗi vi phạm</legend>'+Object.entries(c).map(([k,v])=>`<div class="c">${E(k)}: <b>${v}</b></div>`).join('')+'</fieldset>':'')
  +(n.length?'<fieldset><legend>Chi tiết nhân khẩu</legend>'+n.map(x=>`<div class="c"><b>${E(x[2]||'')}</b> <span class="meta">(${E(x[1]||'')}, ${x[0]}${x[sdtIdx]?`, SĐT: ${E(x[sdtIdx])}`:''})</span>${x[loiIdx]?`<br>${E(x[loiIdx])} ${E(x[gcIdx]||'')}`:''}</div>`).join('')+'</fieldset>':'')
  +`<button type="button" onclick="csv('${m}')">Xuất danh sách (Excel/CSV)</button>
  <fieldset><legend>Sao lưu & Khôi phục</legend>
    <button type="button" class="s" onclick="exportBackup()">Tải bản sao lưu</button>
    <label>Khôi phục từ file<input type="file" accept=".json" onchange="restore(this.files[0]);this.value=''"></label>
  </fieldset>`;
}

function csv(m){
  const t=[['Ngày kiểm tra','Cơ sở',...P.map(x=>x[1])],...rows(m)]
    .map(r=>r.map(v=>{let s=String(v??'');if(/^\d{9,}$/.test(s))s='\t'+s;else if(/^[=+\-@]/.test(s))s="'"+s;return `"${s.replace(/"/g,'""')}"`}).join(','))
    .join('\r\n');
  down(new File(['\ufeff'+t],`DS_nhankhau_${m}.csv`,{type:'text/csv'}));
}

function exportBackup(){
  const payload={
    version:1,
    exportedAt:new Date().toISOString(),
    records:all,
    defaultSign:defSign,
    pdfHashes:pdfHashes
  };
  const stamp=now().slice(0,10).replace(/-/g,'');
  down(new File([JSON.stringify(payload,null,2)],`saoluu_ktct_${stamp}.json`,{type:'application/json'}));
}

async function restore(f){
  if(!f)return;
  try{
    const parsed=JSON.parse(await f.text());
    const list=Array.isArray(parsed)?parsed:(Array.isArray(parsed?.records)?parsed.records:null);
    if(!list)throw new Error('Cấu trúc không hợp lệ');
    let added=0,updated=0;
    for(const r of list){
      if(!r||typeof r!=='object')continue;
      const id=+(r.id||Date.now()+added);
      const norm={
        ...r,
        id,
        doan:Array.isArray(r.doan)?r.doan:[0,1,2,3,4].map(()=>({})),
        nk:Array.isArray(r.nk)?r.nk:[]
      };
      const idx=all.findIndex(x=>+x.id===id);
      if(idx<0){all.push(norm);added++;}
      else{all[idx]=norm;updated++;}
    }
    if(parsed&&!Array.isArray(parsed)){
      if(parsed.defaultSign&&(parsed.defaultSign.k2||parsed.defaultSign.t2)){
        await saveDefaultSign(parsed.defaultSign.k2||'',parsed.defaultSign.t2||'',true);
      }
      if(parsed.pdfHashes&&typeof parsed.pdfHashes==='object'){
        pdfHashes={...pdfHashes,...parsed.pdfHashes};
        try{localStorage.setItem(HASH_STORE_KEY,JSON.stringify(pdfHashes));}catch{}
        if(DB){
          await new Promise(ok=>{
            try{
              const t=DB.transaction('k','readwrite');
              t.objectStore('k').put(pdfHashes,'pdf_hashes');
              t.oncomplete=ok;
              t.onerror=ok;
            }catch{ok();}
          });
        }
      }
    }
    await persist();
    alert(`Đã khôi phục (thêm mới: ${added}, cập nhật: ${updated}).`);
    stats();
  }catch{alert('File sao lưu không hợp lệ')}
}

navigator.serviceWorker?.register('sw.js');
