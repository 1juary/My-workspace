import { cachedImage, loadCachedImage } from './imageCache.js';
import { button, dialog, el, safeLink } from './ui.js';

const imageWorker = new URL('../image-cache-sw.js', import.meta.url);

export function enableImageCache() {
  navigator.serviceWorker?.register(imageWorker).catch(() => {});
}

function setImageSource(image, source) {
  const controller = !new URLSearchParams(location.search).has('team') && navigator.serviceWorker?.controller;
  const drive = /^https:\/\/drive\.google\.com\/thumbnail\?id=([\w-]+)&sz=(w420|w1800)$/.exec(source);
  if (!drive || controller?.scriptURL !== imageWorker.href) {
    image.src = source;
    return;
  }

  const request = new URL('./__pm_drive_preview__', imageWorker);
  request.search = new URLSearchParams({ id: drive[1], size: drive[2] });
  const fallback = event => {
    event.stopImmediatePropagation();
    controller.postMessage({ type: 'discard-image', url: request.href });
    image.src = source;
  };
  image.addEventListener('error', fallback, { once: true });
  image.src = request.href;
}

export function driveImage(url, thumbnail = true) {
  const match = String(url || '').match(/^https:\/\/drive\.google\.com\/file\/d\/([\w-]+)\/view(?:[?#].*)?$/);
  if (match) return 'https://drive.google.com/thumbnail?id=' + match[1] + '&sz=' + (thumbnail ? 'w420' : 'w1800');
  if (/^data:image\/(jpeg|png|webp);base64,[a-z\d+/=]+$/i.test(url)) return url;
  try { const parsed = new URL(url); return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : ''; }
  catch { return ''; }
}

export function imagePreview(url, name = '附件图片', options = {}) {
  const source = driveImage(url);
  if (!source) return el('span');
  const { drawer = false, idle = false, fetchDrive } = options;
  const thumb = el('img');
  thumb.alt = name;
  thumb.referrerPolicy = 'no-referrer';
  const frame = drawer ? el('span', '', 'img-thumb-frame') : null;
  const status = drawer ? el('span', '正在载入缩略图…', 'img-thumb-status') : null;
  if (frame) {
    frame.append(status, thumb);
    thumb.decoding = 'async';
    thumb.addEventListener('load', () => { frame.dataset.ready = 'true'; });
    thumb.addEventListener('error', () => { status.textContent = '缩略图不可用'; });
  }
  const isDrive = /^https:\/\/drive\.google\.com\/thumbnail\?/.test(source);
  async function fetchBlob() {
    if (isDrive && fetchDrive) {
      try { return await fetchDrive(); }
      catch { /* Public images may still be available directly. */ }
    }
    const response = await fetch(source, { credentials: 'omit', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Thumbnail unavailable');
    return response.blob();
  }
  const open = button('查看图片', () => {
    const body = el('div', '', 'lightbox-body');
    const image = el('img');
    image.alt = name;
    image.referrerPolicy = 'no-referrer';
    const cached = drawer && cachedImage(source);
    image.addEventListener('error', () => { image.hidden = true; });
    if (cached) image.src = cached;
    else if (drawer && frame.dataset.ready && !thumb.src.startsWith('blob:')) image.src = thumb.src;
    else if (drawer) {
      void loadCachedImage(source, fetchBlob).then(cached => {
        if (image.isConnected) image.src = cached;
      }).catch(() => {
        if (image.isConnected) setImageSource(image, driveImage(url, false));
      });
    }
    else setImageSource(image, driveImage(url, false));
    body.append(image);
    if (!source.startsWith('data:')) body.append(safeLink(url, '打开原图'));
    dialog(name, body, 'lightbox');
  }, 'image-button');
  if (!drawer) {
    thumb.loading = 'lazy';
    thumb.addEventListener('error', () => { thumb.remove(); });
    setImageSource(thumb, source);
    open.prepend(thumb);
  } else {
    open.classList.add('drawer-image-button');
    open.prepend(frame);
    const hit = source.startsWith('data:') ? source : cachedImage(source);
    if (hit) {
      frame.dataset.cached = 'true';
      thumb.src = hit;
    } else {
      const start = () => {
        if (!open.isConnected) return;
        void loadCachedImage(source, fetchBlob, () => open.isConnected).then(cached => {
          if (cached && open.isConnected) thumb.src = cached;
        }).catch(() => {
          if (open.isConnected) setImageSource(thumb, source);
        });
      };
      if (idle && globalThis.requestIdleCallback) requestIdleCallback(start, { timeout: 500 });
      else setTimeout(start, idle ? 120 : 0);
    }
  }
  return open;
}

export async function compressImage(file) {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp'].includes(file.type) ||
      file.size > 30 * 1024 * 1024) throw new Error('请选择 30 MB 以内的常见图片格式');
  const bitmap = await createImageBitmap(file);
  try {
    const ratio = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { imageBase64: canvas.toDataURL('image/jpeg', 0.84),
      imageFilename: (file.name || 'Screenshot').replace(/\.[^.]+$/, '').slice(0, 120) + '.jpg' };
  } finally { bitmap.close(); }
}

export const imageUrls=value=>String(value||'').split(/\r?\n/).filter(Boolean);

export function imagePicker(existing='',fetchDrive){
  const zone=el('div','','drop-zone'), input=el('input'), status=el('p','','muted');
  const preview=el('div','','photo-strip photo-edit');
  const photos=imageUrls(existing);
  const filenames=new Map();
  let queue=Promise.resolve(),pending=0;
  input.type='file';input.multiple=true;input.accept='image/*';input.hidden=true;
  const choose=button('添加图片',()=>input.click());
  zone.append(el('label','图片 · 可多选、拖入或粘贴'),input,choose,status,preview);
  function render(error=''){
    preview.replaceChildren();
    photos.forEach((url,i)=>{
      const tile=el('div','','photo-tile');
      const thumb=imagePreview(url,'图片 '+(i+1),{drawer:true,fetchDrive:fetchDrive&&(()=>fetchDrive(url))});
      thumb.setAttribute('aria-label','查看图片 '+(i+1));
      if(thumb.lastChild?.nodeType===Node.TEXT_NODE)thumb.lastChild.remove();
      tile.append(thumb,
        button('移除 '+(i+1),()=>{photos.splice(i,1);render();zone.dispatchEvent(new Event('change',{bubbles:true}));}));
      preview.append(tile);
    });
    choose.disabled=photos.length>=6;
    status.textContent=photos.length+' / 6 张'+(error?' · '+error:pending?' · 正在处理…':'');
  }
  function accept(files){
    const batch=Array.isArray(files)?files:[files];
    pending++;
    zone.dispatchEvent(new Event("processing"));
    queue=queue.then(async()=>{
      const errors=[];
      for(const file of batch){
        if(photos.length>=6){errors.push('已达上限，剩余图片未添加');break;}
        try{
          const {imageBase64,imageFilename}=await compressImage(file);
          if(photos.join('').length+imageBase64.length>7000000)throw Error('本批图片过大，请分次保存');
          photos.push(imageBase64);
          filenames.set(imageBase64,imageFilename);
        }catch(e){errors.push(e.message||'无法读取图片');}
      }
      pending--;render(errors.join(' · '));preview.scrollLeft=preview.scrollWidth;
      zone.dispatchEvent(new Event('change',{bubbles:true}));
    });
    return queue;
  }
  input.onchange=()=>{void accept([...input.files]);input.value='';};
  zone.ondragover=e=>e.preventDefault();
  zone.ondrop=e=>{e.preventDefault();e.stopPropagation();void accept([...e.dataTransfer.files]);};
  render();
  return {zone,accept,processing:()=>pending>0,
    draftPhotos:()=>photos.map(url=>({url,name:filenames.get(url)||''})),
    restorePhotos(items){
      if(pending)throw Error('请等待图片处理完成');
      if(items.length>6 || items.some(x=>!/^data:image\/jpeg;base64,/i.test(x.url)) ||
          items.reduce((n,x)=>n+x.url.length,0)>7000000)throw Error('草稿图片无效，请重新添加');
      photos.splice(0,photos.length,...items.map(x=>x.url));
      filenames.clear();
      for(const item of items)filenames.set(item.url,item.name);
      render();
    },
    read(){
    if(pending)throw Error('图片仍在处理，请稍候');
    if(photos.join('\n')===existing)return {};
    if(!photos.length)return {Image_URL:''};
    if(photos.length===1&&filenames.has(photos[0]))return {imageBase64:photos[0],imageFilename:filenames.get(photos[0])};
    return {imageBase64:[...photos]};
  }};
}
