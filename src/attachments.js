import { button, dialog, el, safeLink } from './ui.js';

const imageWorker = new URL('../image-cache-sw.js', import.meta.url);

export function enableImageCache() {
  navigator.serviceWorker?.register(imageWorker).catch(() => {});
}

function setImageSource(image, source) {
  const controller = navigator.serviceWorker?.controller;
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

export function imagePreview(url, name = '附件图片') {
  const source = driveImage(url);
  if (!source) return el('span');
  const thumb = el('img');
  thumb.alt = name;
  thumb.loading = 'lazy';
  thumb.referrerPolicy = 'no-referrer';
  setImageSource(thumb, source);
  const open = button('查看图片', () => {
    const body = el('div', '', 'lightbox-body');
    const image = el('img');
    image.alt = name;
    image.referrerPolicy = 'no-referrer';
    setImageSource(image, driveImage(url, false));
    image.addEventListener('error', () => { image.hidden = true; });
    body.append(image);
    if (!source.startsWith('data:')) body.append(safeLink(url, '打开原图'));
    dialog(name, body, 'lightbox');
  }, 'image-button');
  thumb.addEventListener('error', () => { thumb.remove(); });
  open.prepend(thumb);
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

export function imagePicker() {
  const zone = el('div', '', 'drop-zone');
  const label = el('label', '截图 · 粘贴、拖入或选择');
  const input = el('input');
  input.type = 'file';
  input.accept = 'image/*';
  const shortcut = el('kbd', 'Ctrl+V');
  label.prepend(shortcut, ' ');
  const choose = button('选择图片', () => input.click());
  input.hidden = true;
  label.append(input);
  const status = el('p', '', 'muted');
  const preview = el('div');
  let value;
  let pending = false;
  let generation = 0;
  const remove = button('移除截图', () => {
    generation++;
    value = undefined;
    pending = false;
    input.value = '';
    status.textContent = '';
    preview.replaceChildren();
    remove.hidden = true;
  });
  remove.hidden = true;
  async function accept(file) {
    if (!file) return;
    const operation = ++generation;
    pending = true;
    status.textContent = '正在压缩截图';
    try {
      const image = await compressImage(file);
      if (operation !== generation) return;
      value = image;
      preview.replaceChildren(imagePreview(image.imageBase64, '截图预览'));
      status.textContent = image.imageFilename;
      remove.hidden = false;
    } catch (error) {
      if (operation === generation) status.textContent = error.message || '无法读取截图';
    } finally { if (operation === generation) pending = false; }
  }
  input.addEventListener('change', () => void accept(input.files[0]));
  zone.addEventListener('dragover', event => event.preventDefault());
  zone.addEventListener('drop', event => {
    event.preventDefault();
    event.stopPropagation();
    void accept(event.dataTransfer.files[0]);
  });
  zone.append(label, choose, status, preview, remove);
  return { zone, accept, read() {
    if (pending) throw new Error('截图仍在压缩，请稍候');
    return value || {};
  } };
}

