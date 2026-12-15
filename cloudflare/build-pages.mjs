import {mkdir,writeFile,copyFile} from 'node:fs/promises';
const out='dist-contingencia';
await mkdir(out,{recursive:true});
await writeFile(out+'/index.html',`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Vistoria Técnica — contingência</title><style>body{font:16px system-ui;max-width:36rem;margin:5rem auto;padding:1rem;line-height:1.6}a{color:#08775b}</style><h1>Vistoria Técnica</h1><p>Ambiente de contingência. Não efetue lançamentos reais enquanto a integração estiver em teste.</p><p>Não desinstale o aplicativo original nem apague seus dados locais.</p><p><a href="https://vistoria-tecnica-contingencia.onrender.com">Abrir ambiente de teste do Render</a></p></html>`);
await writeFile(out+'/_headers','/*\n  Cache-Control: no-store\n  X-Robots-Tag: noindex, nofollow\n');
