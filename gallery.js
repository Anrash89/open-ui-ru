const $=s=>document.querySelector(s), grid=$('#grid'), input=$('input'), category=$('#category'), tag=$('#tag'), order=$('#order'), modal=$('dialog')
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const url=p=>'https://raw.githubusercontent.com/21ar/open-ui/main/library/'+p.split('/').map(encodeURIComponent).join('/')

// GitHub Raw can return binary files as application/octet-stream.
// Fetch only the requested recording and give the browser a typed media Blob.
async function loadClip(video,path,signal){
 const rawUrl=url(path);
 let last;
 for(const source of [rawUrl,rawUrl.replace('raw.githubusercontent.com/21ar/open-ui/main/','media.githubusercontent.com/media/21ar/open-ui/main/')]){
  try{
   const response=await fetch(source,{signal,cache:'force-cache'});
   if(!response.ok)throw Error('HTTP '+response.status);
   const file=await response.blob();
   if(file.size<1024)throw Error('Пустой медиафайл');
   if(signal?.aborted)return;
   const type=path.toLowerCase().endsWith('.webm')?'video/webm':'video/mp4';
   const blobURL=URL.createObjectURL(new Blob([file],{type}));
   if(signal?.aborted||!video.isConnected){URL.revokeObjectURL(blobURL);return}
   video.dataset.blob=blobURL; video.src=blobURL; video.load();await video.play().catch(()=>{});
   return;
  }catch(e){if(signal?.aborted)return;last=e}
 }
 throw last||Error('Не удалось загрузить видео')
}
function releaseClip(v){if(v?.dataset.blob){URL.revokeObjectURL(v.dataset.blob);delete v.dataset.blob}v?.removeAttribute('src');v?.load()}
let activeClip=null,activeController=null;

const sections={shots:'Взаимодействия',apps:'Приложения',appsites:'Сайты приложений',motion:'Моушн-дизайн',snippets:'Примеры кода',storyboards:'Раскадровки'}
const themeButton=$('#theme')
function setTheme(dark){
 document.documentElement.dataset.theme=dark?'dark':'light'
 themeButton.setAttribute('aria-pressed',String(dark))
 themeButton.title=dark?'Светлая тема':'Тёмная тема';themeButton.setAttribute('aria-label',themeButton.title)
}
let dark=false
try{dark=localStorage.getItem('open-ui-theme')==='dark'}catch{}
setTheme(dark)
themeButton.onclick=()=>{
 dark=!dark
 setTheme(dark)
 try{localStorage.setItem('open-ui-theme',dark?'dark':'light')}catch{}
}
const iconUrl=p=>url(p)
const initials=n=>n.split(/\s+/).slice(0,2).map(w=>w.charAt(0)).join('').toUpperCase()
const placeholder=n=>'<span aria-hidden="true" class="icon initials">'+esc(initials(n))+'</span>'
const icon=n=>icons[n]?'<img class="icon" loading="lazy" decoding="async" alt="" data-name="'+esc(n)+'" src="'+iconUrl(icons[n])+'">':placeholder(n)
document.addEventListener('error',event=>{
 const img=event.target
 if(img instanceof HTMLImageElement && img.matches('.icon'))img.outerHTML=placeholder(img.dataset.name)
},true)
const backgrounds=new Map()
document.addEventListener('load',event=>{
 const img=event.target
 if(!(img instanceof HTMLImageElement) || !img.matches('.icon'))return
 if(!backgrounds.has(img.src)){
  try{
   const canvas=document.createElement('canvas')
   canvas.width=canvas.height=32
   const ctx=canvas.getContext('2d')
   ctx.drawImage(img,0,0,32,32)
   const pixels=ctx.getImageData(0,0,32,32).data
   let coverage=0,light=0
   for(let i=0;i<pixels.length;i+=4){
    const alpha=pixels[i+3]/255
    coverage+=alpha
    light+=alpha*(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])
   }
   backgrounds.set(img.src,coverage<930 && light>coverage*176)
  }catch{backgrounds.set(img.src,false)}
 }
 img.classList.toggle('inverse',backgrounds.get(img.src))
},true)
let section='shots',app='',limit=36,results=[],favorites=new Set()
try{favorites=new Set(JSON.parse(localStorage.openUI||'[]'))}catch{}
const id=r=>r.k+'-'+r.id
const optionLabels={'All categories':'Все категории','All tags':'Все взаимодействия','A – Z':'А – Я','Most entries':'Больше примеров','Newest':'Сначала новые','Oldest':'Сначала старые','Shortest':'Сначала короткие','Longest':'Сначала длинные'}
const options=(el,arr)=>el.innerHTML=arr.map(x=>'<option value="'+esc(x)+'">'+esc(optionLabels[x]||ruLabel(x))+'</option>').join('')
function browse(k,n=''){
 section=k;app=n;limit=36;input.value=''
 $('h1').textContent=sections[k]|| (k==='saved'?'Избранное':n)
 $('nav').innerHTML=Object.entries(sections).map(([key,v])=>'<button data-section="'+key+'" class="'+(key===k?'active':'')+'">'+v+'</button>').join('')
 $('#saved').className=k==='saved'?'on':''
 const list=catalog.filter(r=>matches(r))
 options(category,['All categories',...new Set(list.map(r=>r.c).filter(Boolean).sort())])
 options(tag,['All tags',...new Set(list.flatMap(r=>r.tags).sort())])
 tag.hidden=tag.length===1
 options(order,k==='apps'?['A – Z','Most entries','Newest']:['Newest','Oldest','A – Z','Shortest','Longest'])
 const names=[...new Set([...featured.filter(n=>list.some(r=>r.n===n)),...list.map(r=>r.n)])]
 $('#logos').innerHTML=names.map(n=>'<button data-app="'+esc(n)+'" title="'+esc(n)+'">'+icon(n)+esc(n)+'</button>').join('')
 $('#logos').scrollLeft=0
 render()
}
function matches(r){
 if(section==='saved')return favorites.has(id(r))
 if(section==='app')return r.n===app&&r.k!=='apps'
 return r.k===section
}
function render(){
 const q=input.value.toLowerCase().trim()
 const compare={'A – Z':(a,b)=>a.n.localeCompare(b.n)||a.t.localeCompare(b.t),Newest:(a,b)=>b.date-a.date,Oldest:(a,b)=>a.date-b.date,Shortest:(a,b)=>(a.s??Infinity)-(b.s??Infinity),Longest:(a,b)=>(b.s||0)-(a.s||0),'Most entries':(a,b)=>b.total-a.total}
 results=catalog.filter(r=>matches(r)&&(!app||app===r.n)&&(!category.selectedIndex||category.value===r.c)&&(!tag.selectedIndex||r.tags.includes(tag.value))&&[r.n,r.t,r.id,r.c,r.tags,r.d,r.psy,r.impact,ruLabel(r.c),ruTags(r),ruTitle(r)].join(' ').toLowerCase().includes(q)).sort(compare[order.value])
 $('#count').textContent='Найдено: '+results.length.toLocaleString('ru-RU')+(app&&section!=='app'?' · '+app:'')
 for(const b of document.querySelectorAll('#logos button'))b.classList.toggle('chosen',b.dataset.app===app)
 grid.innerHTML=results.slice(0,limit).map((r,i)=>{
 const fav=favorites.has(id(r)),title=r.v?ruTitle(r):r.n
 const preview=r.v?'<div class="preview"><img loading="lazy" decoding="async" alt="" src="'+url(r.p)+'"><span class="playhint" aria-hidden="true">▶</span><b>'+Math.floor(r.s/60)+':'+String(Math.floor(r.s%60)).padStart(2,'0')+'</b></div>':''
 return '<article data-i="'+i+'" class="'+(r.v?'':'app')+'"><button class="tile" title="'+esc(title)+'">'+preview+'<div class="caption">'+icon(r.n)+'<div><strong>'+esc(r.n)+'</strong><small>'+esc(r.v?ruTitle(r)+' · #'+r.id:ruLabel(r.c)+' · '+r.total+' примеров')+'</small></div></div></button><button aria-label="В избранное: '+esc(title)+'" aria-pressed="'+fav+'" class="heart '+(fav?'on':'')+'">'+(fav?'♥':'♡')+'</button></article>'
 }).join('')||'<p>'+(section==='saved'&&!favorites.size?'Нажмите на сердечко, чтобы сохранить пример.':'Ничего не найдено. Измените запрос или сбросьте фильтры.')+'</p>'
 $('#more').hidden=results.length<=limit
 if(matchMedia('(hover:hover) and (prefers-reduced-motion:no-preference)').matches){
  grid.querySelectorAll('.preview').forEach(el=>{
   let controller=null;
   el.onmouseenter=()=>{const r=results[el.closest('article').dataset.i];if(!r?.v)return;const v=document.createElement('video');v.muted=true;v.loop=true;v.playsInline=true;controller=new AbortController();el.prepend(v);loadClip(v,r.v,controller.signal).catch(()=>v.remove())}
   el.onmouseleave=()=>{controller?.abort();const v=el.querySelector('video');if(v){releaseClip(v);v.remove()}}
  })
 }
}
grid.onclick=e=>{
 const a=e.target.closest('article');if(!a)return
 const r=results[a.dataset.i]
 if(e.target.closest('.heart')){
  if(favorites.has(id(r)))favorites.delete(id(r));else favorites.add(id(r))
  try{localStorage.openUI=JSON.stringify([...favorites])}catch{}
  render();return
 }
 if(!r.v){browse('app',r.n);window.scrollTo(0,0);return}
 const previewVideo=a.querySelector('video');if(previewVideo){releaseClip(previewVideo);previewVideo.remove()}
 $('#detail').innerHTML='<video autoplay muted controls playsinline loop preload="metadata" poster="'+url(r.p)+'"></video><aside>'+icon(r.n)+'<button id="related">'+esc(r.n)+'</button><small>'+sections[r.k]+' · #'+esc(r.id)+' · '+r.w+' × '+r.h+'</small><h2>'+esc(ruTitle(r))+'</h2><p>'+esc(ruSummary(r))+'</p><div id="ru-description"></div><details><summary>Оригинальное название и описание (английский)</summary><strong>'+esc(r.t)+'</strong><p>'+esc(r.d)+'</p></details><div class="frames">'+r.frames.map(p=>'<a href="'+url(p)+'" target="_blank"><img alt="Кадр раскадровки" src="'+url(p)+'"></a>').join('')+'</div>'+[r.psy&&['Психология (оригинал)',r.psy],r.impact&&['Эффект (оригинал)',r.impact]].filter(Boolean).map(([label,txt])=>'<details><summary>'+label+'</summary><p>'+esc(txt)+'</p></details>').join('')+'<p>'+esc([ruLabel(r.c),...ruTags(r)].filter(Boolean).join(' · '))+'</p><a href="'+url(r.v)+'" download>Скачать видео ↓</a>'+(r.code?'<a href="'+url(r.code)+'" download>Исходник Swift ↓</a>':'')+'</aside>'
 const docs='https://github.com/21ar/open-ui/blob/main/guides/'
 const aside=$('#detail aside')
 for(const [title,path] of [['Руководство по взаимодействию (оригинал)',r.k+'/'+r.id],['Руководство по приложению (оригинал)','apps/'+guidePaths[r.n]]]){
  const a=document.createElement('a')
  a.href=docs+path+'/DESIGN.md'
  a.textContent=title+' ↗'
  a.target='_blank'
  a.rel='noopener'
  aside.append(a)
 }
 const copy=document.createElement('button')
 copy.textContent='Скопировать промпт для ИИ'
 copy.onclick=async()=>{
  const message='Изучи референс из 21ar/open-ui: '+r.t+' (https://github.com/21ar/open-ui/blob/main/guides/'+r.k+'/'+r.id+'/DESIGN.md). Опиши начальное состояние, действие пользователя, движение, завершение и отмену. Реализуй аналогичное поведение с оригинальной графикой и компонентами моего проекта. Проверь мобильный экран, клавиатуру, прерывание анимации и режим уменьшенного движения.'
  try {await navigator.clipboard.writeText(message);copy.textContent='Скопировано ✓'}
  catch {const box=document.createElement('textarea');box.value=message;aside.append(box);box.select()}
 }
 aside.append(copy)
 const share=document.createElement('button');share.textContent='Поделиться ссылкой';share.onclick=async()=>{const link=new URL(location.href);link.hash=new URLSearchParams({section:r.k,id:r.id}).toString();try{await navigator.clipboard.writeText(link.href);share.textContent='Ссылка скопирована ✓'}catch{const box=document.createElement('textarea');box.value=link.href;aside.append(box);box.select()}};aside.append(share)
 const player=$('#detail video');activeController?.abort();activeController=new AbortController();activeClip=player;
 const loading=document.createElement('p');loading.setAttribute('role','status');loading.textContent='Загружаем видео…';aside.prepend(loading);
 player.addEventListener('loadeddata',()=>{loading.textContent='';loading.remove()});
 player.addEventListener('error',()=>{if(player.src&&player.isConnected)loading.textContent='Не удалось воспроизвести видео. Откройте оригинал по ссылке ниже.'});
 loadClip(player,r.v,activeController.signal).catch(()=>{if(player.isConnected)loading.textContent='Видео недоступно. Проверьте соединение или откройте оригинал.'})
 const translate=document.createElement('button'); translate.textContent='Перевести подробное описание'; translate.onclick=async()=>{const dest=$('#ru-description'); translate.disabled=true;translate.textContent='Перевожу…';try{const source=[r.t,r.d,r.psy,r.impact].filter(Boolean).join('\n\n'); const result=await translateLocally(source);if(dest.isConnected){dest.textContent=result;dest.style.whiteSpace='pre-wrap';translate.textContent='Переведено на устройстве'}}catch(e){if(dest.isConnected){dest.textContent='Автоперевод сейчас недоступен. Оригинал можно открыть ниже и перевести функцией браузера.';translate.textContent='Повторить перевод';translate.disabled=false}}};aside.append(translate)
 $('#related').onclick=()=>{modal.close();browse('app',r.n);window.scrollTo(0,0)}
 modal.showModal();modal.scrollTop=0
}
modal.onclose=()=>{activeController?.abort();if(activeClip)releaseClip(activeClip);activeClip=null;$('#detail').replaceChildren()}
$('#close').onclick=()=>modal.close()
$('nav').onclick=e=>{if(e.target.dataset.section)browse(e.target.dataset.section)}
$('#home').onclick=()=>browse('shots')
$('#saved').onclick=()=>browse('saved')
$('#logos').onclick=e=>{const b=e.target.closest('button');if(!b)return
 if(section==='app'||section==='apps'){browse('app',b.dataset.app);return}
 app=app===b.dataset.app?'':b.dataset.app;limit=36;render()
}
$('#reset').onclick=()=>browse(section==='app'?'apps':section)
for(const el of [input,category,tag,order])el.oninput=()=>{limit=36;render()}
$('#more').onclick=()=>{limit+=36;render()}
function openRoute(){
 const route=new URLSearchParams(location.hash.slice(1))
 const name=route.get('app')
 const key=route.get('section')
 const entry=route.get('id'); if(entry&&Object.hasOwn(sections,key)){browse(key);input.value=entry;render();const i=results.findIndex(r=>r.id===entry);if(i>=0&&i<limit)grid.querySelector('[data-i="'+i+'"] .tile')?.click();return}
 if(name && catalog.some(r=>r.n===name)) browse('app',name)
 else browse(Object.hasOwn(sections,key)?key:'shots')
}
window.addEventListener('hashchange',openRoute)
openRoute()
