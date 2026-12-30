const{chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path');
const srv=http.createServer((q,r)=>{const f=path.join(__dirname,q.url.split('?')[0]);if(!fs.existsSync(f)){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':f.endsWith('.html')?'text/html':'text/javascript'});fs.createReadStream(f).pipe(r)}).listen(8765,async()=>{
 const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 for(const n of process.argv.slice(2)){const p=await b.newPage({viewport:{width:1600,height:900},deviceScaleFactor:2});p.on('console',m=>console.log(m.text().slice(0,200)));p.on('pageerror',e=>console.log('ERR',e.message));const t=Date.now();await p.goto('http://localhost:8765/'+n+'.html');await p.waitForFunction(()=>document.title==='ok',{timeout:90000});await p.screenshot({path:n+'.png'});console.log(n,Date.now()-t,'ms');await p.close()}
 await b.close();srv.close()});
