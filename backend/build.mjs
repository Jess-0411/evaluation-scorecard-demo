import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const dir=new URL('../dist/',import.meta.url);
mkdirSync(dir,{recursive:true});
writeFileSync(new URL('index.mjs',dir),read('api.mjs')+'\nconst pageHTML='+JSON.stringify(read('../index.html'))+';\n'+read('worker-end.js'));
