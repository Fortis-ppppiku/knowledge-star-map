(() => {
 const $=id=>document.getElementById(id);
 let registration=null,ready=false,installPrompt=null;
 const status=$('pwa-status'),label=$('offline-label');
 function refresh(){
   if(ready){status.textContent='离线资源已就绪。可添加到主屏幕，重要进度请导出备份。';label.textContent=navigator.onLine?'离线资源已就绪':'离线学习';}
 }
 if('serviceWorker' in navigator && window.isSecureContext){
   navigator.serviceWorker.addEventListener('message',event=>{
     if(event.data?.type==='KSM_CACHE_PROGRESS'){status.textContent='离线资源下载中 '+event.data.done+' / '+event.data.total+'，请保持联网。';label.textContent='缓存 '+event.data.done+'/'+event.data.total;}
     if(event.data?.type==='KSM_CACHE_READY'){ready=true;refresh();}
     if(event.data?.type==='KSM_CACHE_FAILED'){status.textContent='部分离线资源下载失败，在线功能可用。联网后点“检查网站更新”重试，请勿清除学习数据。';label.textContent='离线缓存未完成';}
   });
   status.textContent='正在准备离线资源，请保持联网…';
   navigator.serviceWorker.register('sw.js',{scope:'./'}).then(async reg=>{
     registration=reg;
     reg.addEventListener('updatefound',()=>{
       const worker=reg.installing;
       worker?.addEventListener('statechange',()=>{if(worker.state==='installed'&&navigator.serviceWorker.controller)status.textContent='网站更新已下载。完成当前学习后重新打开页面即可。';});
     });
     await navigator.serviceWorker.ready;ready=true;refresh();
   }).catch(()=>{status.textContent='暂时无法准备离线资源。请联网重新打开；在线学习仍可使用。';label.textContent='在线学习';});
 }else{
   status.textContent='当前打开方式不支持离线安装。请用Safari访问部署后的HTTPS网址。';
   label.textContent='在线学习';
 }
 addEventListener('online',refresh);addEventListener('offline',refresh);
 addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
 $('install-guide').addEventListener('click',async()=>{
   if(installPrompt){await installPrompt.prompt();installPrompt=null;return;}
   status.textContent='iPad：Safari → 分享按钮 → 添加到主屏幕 → 添加。若出现“作为网页App打开”，请保留开启。';
 });
 $('cache-update').addEventListener('click',async()=>{
   if(!registration){status.textContent='请用Safari打开HTTPS网址后重试。';return;}
   try{registration=await navigator.serviceWorker.register('sw.js',{scope:'./'});await registration.update();status.textContent='已检查更新；离线资源未齐时会继续下载，请保持联网。';}catch(_){status.textContent='更新检查失败，请联网后重试。';}
 });
 const header=document.querySelector('.topbar');
 new ResizeObserver(()=>document.documentElement.style.setProperty('--tablet-header-height',header.offsetHeight+'px')).observe(header);
})();
