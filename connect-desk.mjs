import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
const root = resolve(process.argv[2]);
const read = (p) => readFileSync(join(root, p), "utf8");
const server = read("server.mjs");
const html = read("public/index.html");
const client = readFileSync(new URL("./desk/app.mjs", import.meta.url), "utf8");
const marker = "// Purchasing Manager live connector";
if (
  !server.includes("const paths={") ||
  !html.includes("<title>Production Demand Desk</title>") ||
  (!html.includes('src="/app.mjs"') && !html.includes('src="/connect.mjs"'))
)
  throw Error("Expected a Production Demand Desk checkout");
for (const p of ["public/connect.mjs", "public/live.mjs"])
  if (existsSync(join(root, p)) && !read(p).startsWith(marker))
    throw Error("Unexpected existing file " + p);
const config =
  marker +
  `
const origin=location.protocol+'//'+location.hostname+':4320'
const meta=document.createElement('meta')
meta.name='purchasing'
meta.content=origin
document.head.append(meta)
let connected=false
try{
 const r=await fetch(origin+'/api/desk/revision',{credentials:'include',signal:AbortSignal.timeout(2500)})
 connected=r.ok
}catch{}
if(connected){
 document.querySelector('#actions').parentElement.querySelector('p').textContent='The team shares this plan and buyer decisions. Changes save automatically.'
 document.querySelector('#reset').textContent='Load demo'
 await import('./live.mjs')
}else{
 const connect=document.createElement('button')
 connect.textContent='Connect Purchasing Manager'
 connect.onclick=()=>{window.open(origin+'/#Demand','_blank','noopener');connect.textContent='Reconnect after signing in';connect.onclick=()=>location.reload()}
 document.querySelector('#badge').after(connect)
 await import('./app.mjs')
}
`;
const routes =
  "'/connect.mjs':['./public/connect.mjs','text/javascript'],'/live.mjs':['./public/live.mjs','text/javascript'],";
const patched = server.includes(routes)
  ? server
  : server
      .replace("const paths={", "const paths={" + routes)
      .replace(
        "default-src 'self';",
        "default-src 'self'; connect-src 'self' http://127.0.0.1:4320 http://localhost:4320;",
      );
for (const [p, body] of Object.entries({
  "public/live.mjs": marker + "\n" + client,
  "public/connect.mjs": config,
  "server.mjs": patched,
  "public/index.html": html.replace('src="/app.mjs"', 'src="/connect.mjs"'),
}))
  writeFileSync(join(root, p), body);
console.log("Connected Demand Desk at " + root);
console.log(
  "Set DESK_ORIGIN for Purchasing Manager to its exact address, such as http://127.0.0.1:3000.",
);
