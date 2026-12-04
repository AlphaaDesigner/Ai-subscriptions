// Dependency-free mock of the API so the storefront can be tested without Neon/Paystack/AHM7
const http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..','public'),T={'.html':'text/html','.svg':'image/svg+xml','.jpg':'image/jpeg','.png':'image/png','.js':'text/javascript','.webmanifest':'application/manifest+json'};
const P=[{id:1,name:'Netflix Premium 1 Month',category:'Streaming',description:'Private account, 4K',image:'',price:6800,featured:true},{id:2,name:'Canva Pro 1 Month',category:'Design',description:'Full Canva Pro',image:'',price:2500},{id:3,name:'ChatGPT Plus',category:'AI tools',description:'Shared plan',image:'',price:9000,plans:[{label:'Private - 1 month',price:9000},{label:'Shared - 1 month',price:4500}]}];
const msgs=[],chat=[];
http.createServer((q,s)=>{let b='';q.on('data',d=>b+=d).on('end',()=>{
  const j=(o,c=200)=>{s.writeHead(c,{'Content-Type':'application/json'});s.end(JSON.stringify(o))};
  if(q.url=='/api/config')return j({whatsapp:'2349012919410',usd:1500,community:'https://chat.whatsapp.com/Jo6xIGqGfVj26EeRXp9Gx8',instagram:'https://www.instagram.com/alphaa_designer1'});
  if(q.url=='/api/products')return j(P);if(q.url=='/api/banners')return j([]);
  if(q.url=='/api/reviews')return j([{id:1,name:'Test',text:'Fast delivery',stars:5,image:'/logo.jpg'}]);
  if(q.url=='/api/chat/send'){chat.push({id:chat.length+1,admin:false,text:JSON.parse(b).text});chat.push({id:chat.length+1,admin:true,text:'Thanks, we will reply shortly.'});return j({},201)}
  if(q.url.startsWith('/api/chat/')){const a=+(q.url.split('after=')[1]||0);return j(chat.filter(m=>m.id>a))}
  if(q.url=='/api/message'){msgs.push(JSON.parse(b));return j({},201)}
  if(q.url=='/api/signup'||q.url=='/api/login')return j({token:'t.t',email:JSON.parse(b).email});
  if(q.url=='/api/my-orders')return q.headers.authorization?j([{code:'AD-TEST123456',items:[{name:'Netflix Premium 1 Month',qty:1}],total:6800,status:'delivered'}]):j({},401);
  if(q.url=='/api/lost-code')return j({ok:true});
  if(q.url=='/api/videos')return j([{id:1,title:'How to order',url:'https://www.youtube.com/watch?v=dQw4w9WgXcQ'}]);
  if(q.url=='/api/checkout')return j({url:'/#/track/AD-TEST123456'});
  if(q.url.startsWith('/api/order/'))return j({code:'AD-TEST123456',status:'delivered',items:[{name:'Netflix Premium 1 Month',qty:1}],total:6800,credentials:'email: a@b.com | password: x'});
  const f=path.join(root,q.url=='/'?'index.html':q.url.split('?')[0]);
  if(!f.startsWith(root)||!fs.existsSync(f))return j({error:'nf'},404);
  s.writeHead(200,{'Content-Type':T[path.extname(f)]||'text/plain'});s.end(fs.readFileSync(f))})}).listen(8099,()=>console.log('mock up'));
