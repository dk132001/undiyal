import http from 'node:http';
import fs from 'node:fs';
const types={js:'text/javascript',mjs:'text/javascript',css:'text/css',html:'text/html'};
http.createServer((r,s)=>{
 const file=r.url==='/'?'index.html':r.url.slice(1);
 if(!/^[a-z.]+$/i.test(file)||!types[file.split('.').pop()]||!fs.existsSync('dist/'+file)){s.writeHead(404);s.end();return}
 s.writeHead(200,{'Content-Type':types[file.split('.').pop()],'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});
 fs.createReadStream('dist/'+file).pipe(s);
}).listen(3010,'127.0.0.1');