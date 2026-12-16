import {mkdir,copyFile,rm} from 'node:fs/promises';
const out=new URL('../dist-public/',import.meta.url);
await rm(out,{recursive:true,force:true});
await mkdir(out,{recursive:true});
for(const file of ['sobre.html','privacidade.html','termos.html','google2fd58006cf13a852.html','vistoria-icon-192.png']){
 await copyFile(new URL('../'+file,import.meta.url),new URL(file,out));
}
