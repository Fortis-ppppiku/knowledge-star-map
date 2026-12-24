'use strict';
window.KSMStore=(()=>{
 let pending;
 const open=()=>pending||(pending=new Promise((resolve,reject)=>{
  const r=indexedDB.open('knowledge-local-v2',1);
  r.onupgradeneeded=()=>['attachments','library','ai','settings'].forEach(s=>r.result.createObjectStore(s));
  r.onsuccess=()=>{r.result.onversionchange=()=>r.result.close();resolve(r.result);};
  r.onerror=()=>reject(r.error);
 }));
 async function tx(store,mode,fn){
  const db=await open();
  return new Promise((resolve,reject)=>{const t=db.transaction(store,mode),s=t.objectStore(store);let result;
   try{result=fn(s);}catch(e){reject(e);return;}
   t.oncomplete=()=>resolve(result?.result);t.onerror=()=>reject(t.error||result?.error||new Error('本机读写失败'));t.onabort=()=>reject(t.error||new Error('存储已中止'));
  });
 }
 const get=(s,k)=>tx(s,'readonly',o=>o.get(k)),set=(s,k,v)=>tx(s,'readwrite',o=>o.put(v,k)),remove=(s,k)=>tx(s,'readwrite',o=>o.delete(k)),all=s=>tx(s,'readonly',o=>o.getAll()),clear=s=>tx(s,'readwrite',o=>o.clear());
 const token=v=>typeof v==='string'&&/^asset:[a-f0-9-]{36}$/.test(v);
 function dataBlob(src){
  if(!/^data:image\/(?:png|jpeg|webp);base64,/.test(src))throw new Error('附件格式不支持');
  const [header,body]=src.split(','),bytes=Uint8Array.from(atob(body),c=>c.charCodeAt(0));
  return new Blob([bytes],{type:header.split(':')[1].split(';')[0]});
 }
 async function photo(blob,compress=true){
  if(!(blob instanceof Blob)||!['image/jpeg','image/png','image/webp'].includes(blob.type))throw new Error('只支持PNG、JPEG和WebP图片');
  if(blob.size>20*1024*1024)throw new Error('单张图片超过20 MiB');
  if(!compress)return blob;
  const url=URL.createObjectURL(blob),img=new Image();
  try{
   await new Promise((r,j)=>{img.onload=r;img.onerror=()=>j(new Error('图片无法解码'));img.src=url;});
   const scale=Math.min(1,1800/Math.max(img.naturalWidth,img.naturalHeight));
   const canvas=document.createElement('canvas');canvas.width=Math.round(img.naturalWidth*scale);canvas.height=Math.round(img.naturalHeight*scale);
   const c=canvas.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,canvas.width,canvas.height);c.drawImage(img,0,0,canvas.width,canvas.height);
   let output=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.83));
   if(!output)throw new Error('图片压缩失败');
   if(output.size>750000)output=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.65));
   return output.size<blob.size?output:blob;
  }finally{URL.revokeObjectURL(url);}
 }
 async function putPhoto(value,compress=true){
  if(token(value))return value;
  const b=await photo(typeof value==='string'?dataBlob(value):value,compress),id=crypto.randomUUID();
  // Binary storage avoids Safari engines that cannot clone file-backed Blob objects.
  await set('attachments',id,{bytes:await b.arrayBuffer(),mime:b.type,size:b.size});return'asset:'+id;
 }
 const getPhoto=async id=>{const value=await get('attachments',id.slice(6));return value instanceof Blob?value:value?.bytes?new Blob([value.bytes],{type:value.mime}):undefined;};
 async function migrate(state){
  let changed=0;
  for(const r of state.records){
   for(let i=0;i<r.images.length;i++)if(r.images[i]?.startsWith('data:')){r.images[i]=await putPhoto(r.images[i]);changed++;}
   for(const h of r.history)if(h.drawing?.startsWith('data:')){h.drawing=await putPhoto(h.drawing);changed++;}
  }
  return changed;
 }
 function refs(state){const a=new Set();for(const r of state.records){r.images.forEach(v=>{if(token(v))a.add(v);});r.history.forEach(h=>{if(token(h.drawing))a.add(h.drawing);});}return[...a];}
 const encoder=new TextEncoder(),decoder=new TextDecoder(),crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=i&1?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
 function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0;}
 function header(size){const b=new Uint8Array(size);return[b,new DataView(b.buffer)];}
 async function zip(files){
  const body=[],central=[];let offset=0;
  for(const file of files){
   const name=encoder.encode(file.name),blob=file.blob instanceof Blob?file.blob:new Blob([file.blob]),bytes=new Uint8Array(await blob.arrayBuffer()),crc=crc32(bytes);
   const [h,v]=header(30);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint32(14,crc,true);v.setUint32(18,blob.size,true);v.setUint32(22,blob.size,true);v.setUint16(26,name.length,true);
   body.push(h,name,blob);
   const [c,d]=header(46);d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint32(16,crc,true);d.setUint32(20,blob.size,true);d.setUint32(24,blob.size,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);
   central.push(c,name);offset+=h.length+name.length+blob.size;
   if(offset>0xffffffff)throw new Error('单卷超过ZIP32容量，请分批导出');
  }
  const centralBlob=new Blob(central),[end,e]=header(22);e.setUint32(0,0x06054b50,true);e.setUint16(8,files.length,true);e.setUint16(10,files.length,true);e.setUint32(12,centralBlob.size,true);e.setUint32(16,offset,true);
  return new Blob([...body,centralBlob,end],{type:'application/zip'});
 }
 async function unzip(file){
  if(file.size>512*1024*1024)throw new Error('单卷应小于512 MiB，请使用分卷备份');
  const start=Math.max(0,file.size-65557),tail=new Uint8Array(await file.slice(start).arrayBuffer()),view=new DataView(tail.buffer);let end=-1;
  for(let i=tail.length-22;i>=0;i--)if(view.getUint32(i,true)===0x06054b50){end=i;break;}
  if(end<0)throw new Error('ZIP目录损坏');
  const count=view.getUint16(end+10,true),size=view.getUint32(end+12,true),offset=view.getUint32(end+16,true);
  if(count>25000||size>8*1024*1024||offset+size>file.size)throw new Error('ZIP目录超出限制');
  const bytes=new Uint8Array(await file.slice(offset,offset+size).arrayBuffer()),v=new DataView(bytes.buffer),entries=new Map();let p=0,total=0;
  for(let i=0;i<count;i++){
   if(p+46>bytes.length||v.getUint32(p,true)!==0x02014b50)throw new Error('ZIP条目损坏');
   const flags=v.getUint16(p+8,true),method=v.getUint16(p+10,true),crc=v.getUint32(p+16,true),length=v.getUint32(p+24,true),nl=v.getUint16(p+28,true),ex=v.getUint16(p+30,true),co=v.getUint16(p+32,true),loc=v.getUint32(p+42,true);
   const name=decoder.decode(bytes.slice(p+46,p+46+nl));p+=46+nl+ex+co;
   if(flags&1||method!==0||entries.has(name)||!/^(?:manifest\.json|attachments\/[a-f0-9-]{36})$/.test(name))throw new Error('请选择本软件导出的未压缩ZIP备份');
   total+=length;if(total>512*1024*1024)throw new Error('ZIP解包大小超过限制');
   const head=new DataView(await file.slice(loc,loc+30).arrayBuffer());if(head.getUint32(0,true)!==0x04034b50)throw new Error('ZIP附件头损坏');
   const at=loc+30+head.getUint16(26,true)+head.getUint16(28,true);
   if(at+length>offset)throw new Error('ZIP附件范围无效');
   entries.set(name,{blob:file.slice(at,at+length),crc});
  }
  async function read(name){
   const entry=entries.get(name);if(!entry)throw new Error('备份缺少附件：'+name);
   const bytes=new Uint8Array(await entry.blob.arrayBuffer());if(crc32(bytes)!==entry.crc)throw new Error('备份校验失败');
   return entry.blob;
  }
  return{entries,read};
 }
 const download=(name,blob)=>{const u=URL.createObjectURL(blob),a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);};
 async function exportStudy(state,notify=()=>{}){
  const groups=[];let group=[],size=0,attachmentCount=0;
  for(const record of state.records){
   const ids=refs({records:[record]}),blobs=await Promise.all(ids.map(getPhoto));
   if(blobs.some(v=>!v))throw new Error('部分附件丢失，请先检查错题图片');
   const bytes=blobs.reduce((s,b)=>s+b.size,0)+new Blob([JSON.stringify(record)]).size;
   if(group.length&&(size+bytes>48*1024*1024||attachmentCount+ids.length>18000)){groups.push(group);group=[];size=0;attachmentCount=0;}
   group.push(record);size+=bytes;attachmentCount+=ids.length;
  }
  if(group.length||!groups.length)groups.push(group);
  const bundle=crypto.randomUUID(),outputs=[];
  for(let i=0;i<groups.length;i++){
   notify('正在打包 '+(i+1)+' / '+groups.length);
   const partState={...state,records:groups[i]},ids=refs(partState),attachments=[],files=[];
   for(const id of ids){const b=await getPhoto(id);if(!b)throw new Error('附件缺失，已停止导出');const name='attachments/'+id.slice(6);files.push({name,blob:b});attachments.push({id,name,mime:b.type,size:b.size});}
   const manifest={application:'knowledge-study-hub',version:2,exportedAt:new Date().toISOString(),part:{bundle,index:i+1,total:groups.length},state:partState,attachments};
   files.unshift({name:'manifest.json',blob:JSON.stringify(manifest)});
   outputs.push({name:'知识星图_复盘与英语_'+new Date().toISOString().slice(0,10)+(groups.length>1?'_分卷'+(i+1)+'共'+groups.length:'')+'.zip',blob:await zip(files)});
  }
  return outputs;
 }
 async function inspectBackups(files,validate){
  if(!files.length)throw new Error('请选择备份文件');
  const parts=[],attachmentJobs=[];let totalBytes=0;
  for(const file of files){
   totalBytes+=file.size;if(totalBytes>768*1024*1024)throw new Error('本次导入超过768 MiB，请分批恢复');
   if(!file.name.toLowerCase().endsWith('.zip')){
    if(file.size>256*1024*1024)throw new Error('旧版JSON超过256 MiB，请先在原设备升级并导出分卷ZIP');
    const raw=JSON.parse(await file.text());if(raw.application!=='knowledge-study-hub'||raw.version!==1)throw new Error('不是支持的旧版备份');
    parts.push({state:validate(raw.state),part:{index:1,total:1,bundle:'legacy'}});continue;
   }
   const archive=await unzip(file),m=JSON.parse(await(await archive.read('manifest.json')).text());
   if(m.application!=='knowledge-study-hub'||m.version!==2||!Array.isArray(m.attachments)||m.attachments.length>20000)throw new Error('备份清单无效');
   const clean=validate(m.state),required=new Set(refs(clean)),seen=new Set();
   for(const a of m.attachments){
    if(!token(a.id)||seen.has(a.id)||a.name!=='attachments/'+a.id.slice(6)||!['image/png','image/jpeg','image/webp'].includes(a.mime)||!archive.entries.has(a.name)||archive.entries.get(a.name).blob.size!==a.size||a.size>20*1024*1024)throw new Error('备份附件声明无效');
    seen.add(a.id);attachmentJobs.push({id:a.id,mime:a.mime,read:()=>archive.read(a.name)});
   }
   if([...required].some(id=>!seen.has(id)))throw new Error('备份缺少被引用的图片');
   parts.push({state:clean,part:m.part});
  }
  if(parts.length>1){
   const info=parts[0].part;if(!info||info.bundle==='legacy'||parts.some(p=>p.part?.bundle!==info.bundle||p.part?.total!==parts.length)||new Set(parts.map(p=>p.part.index)).size!==parts.length||parts.some(p=>p.part.index<1||p.part.index>parts.length))throw new Error('请选择同一套备份的全部分卷');
  }else if(parts[0].part?.total>1)throw new Error('这是一份分卷，请一次选择同一套全部ZIP文件');
  parts.sort((a,b)=>a.part.index-b.part.index);
  const state={...parts[0].state,records:parts.flatMap(p=>p.state.records)};
  if(new Set(state.records.map(r=>r.id)).size!==state.records.length)throw new Error('备份存在重复错题');
  return{state,bytes:totalBytes,parts:parts.length,async materialize(){
   const replacements=new Map();
   for(const job of attachmentJobs){if(replacements.has(job.id))continue;const blob=await job.read(),typed=new Blob([blob],{type:job.mime});replacements.set(job.id,await putPhoto(typed,false));}
   for(const r of state.records){r.images=r.images.map(x=>replacements.get(x)||x);for(const h of r.history)h.drawing=replacements.get(h.drawing)||h.drawing;}
   await migrate(state);return state;
  }};
 }
 return{open,get,set,remove,all,clear,token,putPhoto,getPhoto,migrate,refs,zip,unzip,download,exportStudy,inspectBackups};
})();
