const express=require('express'),{Pool}=require('pg'),crypto=require('crypto');
const E=process.env,app=express(),db=new Pool({connectionString:E.DATABASE_URL,ssl:{rejectUnauthorized:false}});
const AH='https://api.ahm7official.store/v1',PS='https://api.paystack.co';
app.set('trust proxy',1);
app.use(express.json({verify:(r,_,b)=>{r.raw=b}}));
const q=(s,p)=>db.query(s,p).then(r=>r.rows);
const h=s=>crypto.createHash('sha256').update(s||'').digest();
const same=(a,b)=>crypto.timingSafeEqual(h(a),h(b));
const SEC=()=>E.SESSION_SECRET||E.ADMIN_PASS||'dev';
const sign=o=>{const p=Buffer.from(JSON.stringify(o)).toString('base64url');return p+'.'+crypto.createHmac('sha256',SEC()).update(p).digest('base64url')};
function who(r){const [p,sg]=(r.headers.authorization||'').replace('Bearer ','').split('.');if(!p||!sg)return null;
  const ok=crypto.createHmac('sha256',SEC()).update(p).digest('base64url');if(sg.length!==ok.length||!crypto.timingSafeEqual(Buffer.from(sg),Buffer.from(ok)))return null;
  try{const o=JSON.parse(Buffer.from(p,'base64url'));return o.exp>Date.now()?o:null}catch{return null}}
const hashPw=(pw,salt=crypto.randomBytes(16).toString('hex'))=>salt+':'+crypto.scryptSync(pw,salt,32).toString('hex');
const checkPw=(pw,st)=>{const [salt,hx]=st.split(':');return crypto.timingSafeEqual(Buffer.from(hx,'hex'),crypto.scryptSync(pw,salt,32))};
function auth(req,res,next){
  const [u,p]=Buffer.from((req.headers.authorization||'').slice(6),'base64').toString().split(/:(.*)/s);
  if(E.ADMIN_USER&&E.ADMIN_PASS&&same(u,E.ADMIN_USER)&&same(p,E.ADMIN_PASS))return next();
  res.set('WWW-Authenticate','Basic realm="Admin"').sendStatus(401);
}
const ps=(path,body)=>fetch(PS+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+E.PAYSTACK_SECRET,'Content-Type':'application/json'},body:body&&JSON.stringify(body)}).then(r=>r.json());

async function fulfil(code){
  const [o]=await q("update orders set status='processing' where code=$1 and status='pending' returning *",[code]);
  if(!o)return;
  const creds=[];let manual=false,fail=false;
  for(const it of o.items){
    if(!it.ahm7_id){manual=true;continue}
    const r=await fetch(AH+'/orders',{method:'POST',headers:{'x-api-key':E.AHM7_API_KEY,'Content-Type':'application/json','Idempotency-Key':code+'-'+it.ahm7_id},
      body:JSON.stringify({productId:it.ahm7_id,quantity:it.qty,currency:'usdt',customerRef:code})}).then(r=>r.json()).catch(()=>({}));
    if(r.ok)creds.push(it.name+':\n'+r.order.credentials.join('\n'));else fail=true;
  }
  await q('update orders set status=$2,credentials=$3 where code=$1',[code,fail?'failed':manual?'paid':'delivered',creds.join('\n\n')]);
}

// ---- public
app.get('/api/config',(_,s)=>s.json({whatsapp:(E.WHATSAPP||'').replace(/\D/g,''),usd:+E.USD_RATE||1500,community:E.COMMUNITY||'https://chat.whatsapp.com/Jo6xIGqGfVj26EeRXp9Gx8',instagram:E.INSTAGRAM||'https://www.instagram.com/alphaa_designer1'}));
app.get('/api/products',async(_,s)=>{s.set('Cache-Control','no-store');s.json((await q('select id,name,category,description,image,price_ngn::float price,plans,featured from products where active order by category,name')).map(p=>({...p,plans:(p.plans||[]).map(({label,price})=>({label,price:+price}))})))});
app.post('/api/checkout',async(req,res)=>{
  const {items=[],email,phone}=req.body;
  if(!/^\S+@\S+\.\S+$/.test(email||'')||!items.length)return res.status(400).json({error:'Enter a valid email and add items to your cart.'});
  const rows=await q('select * from products where active and id=any($1)',[items.map(i=>+i.id||0)]);
  let total=0;const list=[];
  for(const i of items){
    const p=rows.find(r=>r.id==i.id),n=Math.min(Math.max(+i.qty|0,1),20),pl=(p&&p.plans)||[],x=pl.length?pl[+i.plan]:null;
    if(!p||(pl.length&&!x))return res.status(400).json({error:'An item in your cart is no longer available.'});
    const price=+(x?x.price:p.price_ngn);total+=price*n;list.push({id:p.id,name:p.name+(x?' ('+x.label+')':''),qty:n,price,ahm7_id:x?x.ahm7_id:p.ahm7_id});
  }
  const code='AD-'+crypto.randomBytes(5).toString('hex').toUpperCase();
  const r=await ps('/transaction/initialize',{email,amount:Math.round(total*100),reference:code,currency:'NGN',callback_url:E.SITE_URL+'/#/track/'+code});
  if(!r.status)return res.status(502).json({error:'Payment could not start. Try again.'});
  await q('insert into orders(code,email,phone,items,total,customer_id) values($1,$2,$3,$4,$5,$6)',[code,email,phone||'',JSON.stringify(list),total,(who(req)||{}).id||null]);
  res.json({url:r.data.authorization_url});
});
app.post('/api/paystack/webhook',(req,res)=>{
  const sig=crypto.createHmac('sha512',E.PAYSTACK_SECRET||'').update(req.raw||'').digest('hex');
  if(sig!==req.headers['x-paystack-signature'])return res.sendStatus(401);
  if(req.body.event==='charge.success')fulfil(req.body.data.reference).catch(console.error);
  res.sendStatus(200);
});
app.get('/api/order/:code',async(req,res)=>{
  const c=req.params.code.toUpperCase();
  let [o]=await q('select * from orders where code=$1',[c]);
  if(!o)return res.status(404).json({error:'No order found with that code.'});
  if(o.status==='pending'){
    const v=await ps('/transaction/verify/'+c).catch(()=>({}));
    if(v.data&&v.data.status==='success'&&v.data.amount===Math.round(o.total*100)){await fulfil(c);[o]=await q('select * from orders where code=$1',[c])}
  }
  res.json({code:o.code,status:o.status,items:o.items,total:+o.total,credentials:['delivered','paid'].includes(o.status)?o.credentials:''});
});

// ---- admin (HTTP basic auth)
const F=['name','category','description','image','price_ngn','ahm7_id','active','plans','featured'];
const vals=b=>F.map(k=>k==='active'?b[k]!==false:k==='featured'?b[k]===true:k==='plans'?JSON.stringify(Array.isArray(b[k])?b[k]:[]):(b[k]??''));
app.get('/admin',auth,(_,s)=>s.sendFile(__dirname+'/admin.html'));
app.use('/api/admin',auth);
app.get('/api/admin/products',async(_,s)=>s.json(await q('select * from products order by id desc')));
app.post('/api/admin/products',async(r,s)=>{await q(`insert into products(${F}) values($1,$2,$3,$4,$5,$6,$7,$8,$9)`,vals(r.body));s.sendStatus(201)});
app.put('/api/admin/products/:id',async(r,s)=>{await q(`update products set ${F.map((k,i)=>k+'=$'+(i+2))} where id=$1`,[r.params.id,...vals(r.body)]);s.sendStatus(200)});
app.delete('/api/admin/products/:id',async(r,s)=>{await q('delete from products where id=$1',[r.params.id]);s.sendStatus(200)});
app.get('/api/admin/orders',async(_,s)=>s.json(await q('select * from orders order by created_at desc limit 200')));
app.put('/api/admin/orders/:code',async(r,s)=>{await q('update orders set status=$2,credentials=$3 where code=$1',[r.params.code,r.body.status,r.body.credentials||'']);s.sendStatus(200)});
app.post('/api/admin/orders/:code/retry',async(r,s)=>{await q("update orders set status='pending' where code=$1 and status in ('failed','paid')",[r.params.code]);await fulfil(r.params.code);s.sendStatus(200)});
app.post('/api/admin/import',async(r,s)=>{
  const {rate,markup=30}=r.body;if(!(rate>0))return s.status(400).json({error:'Enter the naira rate'});
  const d=await fetch(AH+'/products?limit=100').then(x=>x.json());let n=0;
  for(const p of d.products||[]){
    const price=Math.ceil(p.prices.usdt*rate*(1+markup/100)/10)*10;
    const ex=await q('select id from products where ahm7_id=$1',[p.id]);
    if(ex.length)await q('update products set price_ngn=$2 where ahm7_id=$1',[p.id,price]);
    else await q('insert into products(name,category,description,price_ngn,ahm7_id,active) values($1,$2,$3,$4,$5,$6)',[p.name,p.category||'General',p.description||'',price,p.id,p.inStock]);
    n++;
  }
  s.json({n});
});

app.get('/api/banners',async(_,s)=>{s.set('Cache-Control','no-store');s.json(await q('select id,title,text,image,mobile from banners where active order by id'))});
app.get('/api/admin/banners',async(_,s)=>s.json(await q('select * from banners order by id')));
app.post('/api/admin/banners',async(r,s)=>{const b=r.body;await q('insert into banners(title,text,image,mobile,active) values($1,$2,$3,$4,$5)',[b.title||'',b.text||'',b.image||'',b.mobile||'',b.active!==false]);s.sendStatus(201)});
app.delete('/api/admin/banners/:id',async(r,s)=>{await q('delete from banners where id=$1',[r.params.id]);s.sendStatus(200)});
app.get('/api/reviews',async(_,s)=>s.json(await q('select id,name,text,stars,image from reviews order by id desc')));
app.post('/api/admin/reviews',async(r,s)=>{const b=r.body;await q('insert into reviews(name,text,stars,image) values($1,$2,$3,$4)',[b.name||'',b.text||'',Math.min(5,Math.max(1,+b.stars||5)),b.image||'']);s.sendStatus(201)});
app.delete('/api/admin/reviews/:id',async(r,s)=>{await q('delete from reviews where id=$1',[r.params.id]);s.sendStatus(200)});
app.get('/api/admin/messages',async(_,s)=>s.json(await q('select * from messages order by id desc limit 100')));
const hits={};
app.post('/api/message',async(r,s)=>{
  const ip=r.ip,t=Date.now();hits[ip]=(hits[ip]||[]).filter(x=>t-x<6e4);
  if(hits[ip].length>=5)return s.status(429).json({error:'Too many messages. Try again in a minute.'});
  hits[ip].push(t);const b=r.body,c=(v,n)=>String(v||'').slice(0,n);
  if(!c(b.text,1000)||!c(b.contact,200))return s.sendStatus(400);
  await q('insert into messages(type,name,contact,text) values($1,$2,$3,$4)',[c(b.type,20),c(b.name,100),c(b.contact,200),c(b.text,1000)]);s.sendStatus(201);
});
const rl=(r,k,n)=>{const t=Date.now(),a=hits[k+r.ip]=(hits[k+r.ip]||[]).filter(x=>t-x<6e4);if(a.length>=n)return true;a.push(t)};
const emailOk=e=>/^\S+@\S+\.\S+$/.test(e);
app.post('/api/signup',async(r,s)=>{
  if(rl(r,'su',5))return s.status(429).json({error:'Too many attempts. Try again in a minute.'});
  const em=String(r.body.email||'').trim().toLowerCase(),pw=String(r.body.password||'');
  if(!emailOk(em)||pw.length<8)return s.status(400).json({error:'Enter a valid email and a password of 8+ characters.'});
  const [u]=await q('insert into customers(email,name,pw) values($1,$2,$3) on conflict ((lower(email))) do nothing returning id',[em,String(r.body.name||'').slice(0,100),hashPw(pw)]);
  if(!u)return s.status(409).json({error:'An account with this email already exists. Sign in instead.'});
  s.json({token:sign({id:u.id,exp:Date.now()+30*864e5}),email:em});
});
app.post('/api/login',async(r,s)=>{
  if(rl(r,'li',10))return s.status(429).json({error:'Too many attempts. Try again in a minute.'});
  const em=String(r.body.email||'').trim().toLowerCase(),[u]=await q('select * from customers where lower(email)=$1',[em]);
  if(!u||!checkPw(String(r.body.password||''),u.pw))return s.status(401).json({error:'Wrong email or password.'});
  s.json({token:sign({id:u.id,exp:Date.now()+30*864e5}),email:u.email});
});
app.get('/api/my-orders',async(r,s)=>{const me=who(r);if(!me)return s.sendStatus(401);
  s.json(await q('select code,items,total::float total,status,created_at from orders where customer_id=$1 order by created_at desc limit 50',[me.id]))});
app.post('/api/lost-code',async(r,s)=>{
  if(rl(r,'lc',3))return s.status(429).json({error:'Too many requests. Try again in a minute.'});
  const em=String(r.body.email||'').trim().toLowerCase();
  if(emailOk(em)&&E.RESEND_API_KEY){
    const os=await q('select code,status from orders where lower(email)=$1 order by created_at desc limit 20',[em]);
    if(os.length)fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+E.RESEND_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({from:E.EMAIL_FROM||'Alphaa Designer <onboarding@resend.dev>',to:[em],subject:'Your Alphaa Designer orders',html:'<p>Open an order to see its status and login details:</p>'+os.map(o=>`<p><a href="${E.SITE_URL}/#/track/${o.code}">${o.code}</a> (${o.status})</p>`).join('')})}).catch(console.error);
  }
  s.json({ok:true});
});
app.get('/api/videos',async(_,s)=>s.json(await q('select id,title,url from videos order by id desc')));
app.post('/api/admin/videos',async(r,s)=>{await q('insert into videos(title,url) values($1,$2)',[String(r.body.title||'').slice(0,200),String(r.body.url||'').slice(0,500)]);s.sendStatus(201)});
app.delete('/api/admin/videos/:id',async(r,s)=>{await q('delete from videos where id=$1',[r.params.id]);s.sendStatus(200)});
const cidOk=c=>/^[\w-]{20,64}$/.test(c||'');
app.post('/api/chat/send',async(r,s)=>{
  if(rl(r,'ch',15))return s.status(429).json({error:'Slow down a little.'});
  const b=r.body;if(!cidOk(b.cid)||!String(b.text||'').trim())return s.sendStatus(400);
  await q(`insert into chats(cid,name,last_at) values($1,$2,now()) on conflict(cid) do update set name=coalesce(nullif($2,''),chats.name),last_at=now(),seen=false`,[b.cid,String(b.name||'').slice(0,60)]);
  await q('insert into chat_msgs(cid,admin,text) values($1,false,$2)',[b.cid,String(b.text).slice(0,1000)]);s.sendStatus(201);
});
app.get('/api/chat/:cid',async(r,s)=>{s.set('Cache-Control','no-store');if(!cidOk(r.params.cid))return s.json([]);
  s.json(await q('select id,admin,text from chat_msgs where cid=$1 and id>$2 order by id',[r.params.cid,+r.query.after||0]))});
app.get('/api/admin/chats',async(_,s)=>s.json(await q('select c.cid,c.name,c.last_at,c.seen,(select text from chat_msgs m where m.cid=c.cid order by id desc limit 1) last from chats c order by last_at desc limit 50')));
app.get('/api/admin/chats/:cid',async(r,s)=>{await q('update chats set seen=true where cid=$1',[r.params.cid]);s.json(await q('select id,admin,text,created_at from chat_msgs where cid=$1 order by id',[r.params.cid]))});
app.post('/api/admin/chats/:cid',async(r,s)=>{await q('insert into chat_msgs(cid,admin,text) values($1,true,$2)',[r.params.cid,String(r.body.text||'').slice(0,1000)]);s.sendStatus(201)});
const idx=require('fs').readFileSync(__dirname+'/public/index.html','utf8');
app.get(['/','/index.html'],(_,s)=>s.type('html').send(idx.replaceAll('__SITE__',E.SITE_URL||'')));
app.use(express.static(__dirname+'/public'));
app.use((e,_,s,n)=>{console.error(e);s.status(500).json({error:'Something went wrong. Try again.'})});
db.query(`create table if not exists products(id serial primary key,name text,category text,description text,image text,price_ngn numeric,ahm7_id text,active bool default true);
create table if not exists orders(code text primary key,email text,phone text,items jsonb,total numeric,status text default 'pending',credentials text default '',created_at timestamptz default now());
create table if not exists banners(id serial primary key,title text,text text,image text,active bool default true);
create table if not exists reviews(id serial primary key,name text,text text,stars int default 5);
create table if not exists messages(id serial primary key,type text,name text,contact text,text text,created_at timestamptz default now());
alter table products add column if not exists plans jsonb default '[]';alter table orders add column if not exists customer_id int;
create table if not exists customers(id serial primary key,email text,name text,pw text,created_at timestamptz default now());
create unique index if not exists customers_email on customers(lower(email));
create table if not exists videos(id serial primary key,title text,url text);
alter table products add column if not exists featured bool default false;alter table banners add column if not exists mobile text default '';alter table reviews add column if not exists image text default '';
create table if not exists chats(cid text primary key,name text,last_at timestamptz default now(),seen bool default false);
create table if not exists chat_msgs(id serial primary key,cid text,admin bool default false,text text,created_at timestamptz default now())`)
  .then(()=>app.listen(E.PORT||3000,()=>console.log('up')));
