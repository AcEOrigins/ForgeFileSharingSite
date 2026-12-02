import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const safe=name=>typeof name==='string'&&/^[A-Za-z0-9_.-]+$/.test(name)&&name!=='.'&&name!=='..';
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
export async function stagePayload(directory,limit=90*1024*1024){
 const files=[];
 for(const name of await fs.readdir(directory)){
  if(!safe(name)||name==='parts.json')throw Error('Invalid distribution filename');
  const source=path.join(directory,name),stat=await fs.stat(source);
  if(!stat.isFile())throw Error('Distribution contains a directory');
  if(stat.size<=limit)continue;
  const handle=await fs.open(source,'r'),hash=crypto.createHash('sha256'),parts=[];
  try{for(let offset=0,index=0;offset<stat.size;index++){
   const bytes=Buffer.alloc(Math.min(limit,stat.size-offset));
   const {bytesRead}=await handle.read(bytes,0,bytes.length,offset);
   if(bytesRead!==bytes.length)throw Error('Incomplete distribution read');
   const part=`${name}.part-${String(index).padStart(4,'0')}`;
   await fs.writeFile(path.join(directory,part),bytes,{flag:'wx'});
   hash.update(bytes);parts.push({name:part,size:bytes.length,sha256:digest(bytes)});offset+=bytes.length;
  }}finally{await handle.close();}
  files.push({name,size:stat.size,sha256:hash.digest('hex'),parts});
  await fs.unlink(source);
 }
 await fs.writeFile(path.join(directory,'parts.json'),JSON.stringify({version:1,files},null,2)+'\n');
 return files;
}
export async function restorePayload(directory){
 const manifest=JSON.parse(await fs.readFile(path.join(directory,'parts.json'),'utf8'));
 if(manifest.version!==1||!Array.isArray(manifest.files)||manifest.files.length>20)throw Error('Invalid payload manifest');
 const names=new Set();
 for(const file of manifest.files){
  if(!safe(file.name)||names.has(file.name)||!Number.isSafeInteger(file.size)||file.size<=0||file.size>2*1024**3||!Array.isArray(file.parts)||!file.parts.length||file.parts.length>32)throw Error('Invalid payload file');
  names.add(file.name);
  const target=await fs.open(path.join(directory,file.name),'wx'),hash=crypto.createHash('sha256');let total=0;
  try{for(const part of file.parts){
   if(!safe(part.name)||!part.name.startsWith(file.name+'.part-')||names.has(part.name))throw Error('Invalid payload part');
   names.add(part.name);
   const bytes=await fs.readFile(path.join(directory,part.name));
   if(bytes.length!==part.size||digest(bytes)!==part.sha256)throw Error('Corrupt payload part');
   await target.write(bytes);hash.update(bytes);total+=bytes.length;
  }}finally{await target.close();}
  if(total!==file.size||hash.digest('hex')!==file.sha256)throw Error('Corrupt reconstructed artifact');
 }
 for(const file of manifest.files)for(const part of file.parts)await fs.unlink(path.join(directory,part.name));
 await fs.unlink(path.join(directory,'parts.json'));
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
 if(process.argv[2]!=='restore'||!process.argv[3])throw Error('Usage: distribution-payload.mjs restore DIRECTORY');
 await restorePayload(path.resolve(process.argv[3]));
}
