import fs from 'node:fs';
fs.mkdirSync('dist',{recursive:true});
for(const f of ['index.html','style.css','app.js','parser.js','manifest.json','open.js'])fs.copyFileSync(f,'dist/'+f);
for(const [from,to] of Object.entries({'papaparse/papaparse.min.js':'papa.js','papaparse/LICENSE':'Papa-LICENSE.txt','pdfjs-dist/LICENSE':'PDF-LICENSE.txt','pdfjs-dist/build/pdf.min.mjs':'pdf.min.mjs','pdfjs-dist/build/pdf.worker.min.mjs':'pdf.worker.min.mjs'}))fs.copyFileSync('node_modules/'+from,'dist/'+to);