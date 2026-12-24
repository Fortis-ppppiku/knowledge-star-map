'use strict';
if('serviceWorker' in navigator&&location.protocol!=='file:'){
 window.addEventListener('load',async()=>{
  try{
   const registration=await navigator.serviceWorker.register('./sw.js',{scope:'./'});
   await navigator.serviceWorker.ready;
   const target=registration.active||registration.waiting;
   if(target){document.documentElement.dataset.offlineReady='true';document.getElementById('offline-state').textContent='离线资源已就绪。可在断网时重开本站；浏览器清理缓存后需再次联网。';}
   registration.update().catch(()=>{});
  }catch(error){
   document.documentElement.dataset.offlineReady='false';
   document.getElementById('offline-state').textContent='离线缓存尚未完成，请保持联网后重新打开。';
   console.warn('离线资源暂未就绪，联网重开可重试。',error);
  }
 });
}
