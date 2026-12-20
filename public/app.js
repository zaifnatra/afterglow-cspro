'use strict';

const demoSource = './portrait.jpg';
const schema = {
  lum: ['Brightness', -150, 150], contrast: ['Contrast', -50, 100],
  sat: ['Saturation', -100, 50], hue: ['Hue', -60, 60],
  rgain: ['Red', -100, 100], ggain: ['Green', -100, 100], bgain: ['Blue', -100, 100]
};
function recipe(name, description, lum=0, contrast=0, rgain=0, ggain=0, bgain=0, hue=0, sat=0) {
  return {name, description, values:{lum, contrast, rgain, ggain, bgain, hue, sat}};
}
const looks = {
  window: recipe('Everyday', 'Soft contrast and a little warmth for everyday portraits.', 4,-14,3,0,-3,0,-7),
  flash: recipe('After Hours', 'Deeper blacks and warm midtones for nights with friends.', -4,9,4,0,-2,0,2),
  mono: recipe('B&W', 'Soft monochrome with detail in the shadows.', 0,-20,0,0,0,0,-100),
  blank: recipe('Neutral','Start from the original colors and build your own filter.')
};
const drafts = Object.fromEntries(Object.entries(looks).map(([id,look])=>[id,{...look.values}]));
const slots = { std: 'Standard', vtg1: 'Vintage 1', vtg2: 'Vintage 2', bw: 'Black & White' };

function parseFilter(text) {
  const result = {...looks.blank.values};
  const seen = new Set();
  for (const line of text.trim().split(/\r?\n/)) {
    if (!line.trim()) continue;
    const match = line.trim().match(/^([a-z]+)\s*:\s*([+-]?\d+(?:\.0+)?)$/i);
    if (!match) throw Error();
    const key = match[1].toLowerCase(), value = Number(match[2]);
    if (!Object.hasOwn(schema,key) || seen.has(key) || value < schema[key][1] || value > schema[key][2]) throw Error();
    result[key] = value;
    seen.add(key);
  }
  if (seen.size !== Object.keys(schema).length) throw Error();
  return result;
}

// Match the official CS Pro export layout, including the initial blank line.
function filterText(settings) {
  return '\n' + Object.entries(settings).map(([key, value]) => key + ':' + value + '\n').join('');
}

function renderLook(source, target, settings) {
  const { lum, contrast, rgain, ggain, bgain, sat } = settings;
  const brightness = 1 + lum / 150 * (lum < 0 ? 1-.6 : 1.88-1);
  const separation = 1 + contrast / (contrast < 0 ? 50 : 100) * (contrast < 0 ? 1-.8 : .5);
  const gainStrength = (Math.abs(rgain) + Math.abs(ggain) + Math.abs(bgain)) / 300;
  const attenuation = 1 - 0.9 * gainStrength * (sat < 0 ? 1 + sat / 100 : 1);
  const colorAmount = 1 + sat * attenuation * (sat < 0 ? 0.01 : 0.03);

  // Precompute the per-channel work once per adjustment, with the same
  // intermediate 8-bit rounding used by the official preview.
  function channel(gain) {
    const gamma = 1 + gain * (gain < 0 ? 0.009 : 0.01);
    const table = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      table[i] = 255 * Math.pow(i / 255, 1 / gamma);
    }
    return table;
  }
  const red = channel(rgain), green = channel(ggain), blue = channel(bgain);
  const angle = settings.hue * Math.PI / 180;
  const c = Math.cos(angle), d = (1-c)/3, t = Math.sqrt(1/3)*Math.sin(angle), m=(1/3)*(1-c);
  const pixel = new Uint8ClampedArray(3), tone = new Uint8ClampedArray(256);
  for (let i=0;i<256;i++) {
    tone[i] = i*brightness;
    tone[i] = (tone[i]-128)*separation+128;
  }
  for (let i=0;i<source.length;i+=4) {
    const x=red[source[i]], y=green[source[i+1]], z=blue[source[i+2]];
    pixel[0]=x*(c+d)+y*(m-t)+z*(m+t);
    pixel[1]=x*(m+t)+y*(c+d)+z*(m-t);
    pixel[2]=x*(m-t)+y*(m+t)+z*(c+d);
    const r=tone[pixel[0]], g=tone[pixel[1]], b=tone[pixel[2]];
    const gray = .2989 * r + .587 * g + .114 * b;
    target[i] = gray + colorAmount * (r - gray);
    target[i + 1] = gray + colorAmount * (g - gray);
    target[i + 2] = gray + colorAmount * (b - gray);
    target[i + 3] = source[i + 3];
  }
}

const pick = (selector) => document.querySelector(selector);
const lookButtons = [...document.querySelectorAll('[data-look]')];
const stage = pick('#stage');
const preview = pick('#preview');
const context = preview.getContext('2d', { alpha: false, willReadFrequently: true });
const toggle = pick('#original-toggle');
const file = pick('#photo-file');
const slot = pick('#slot');
const download = pick('#download');
const install = pick('#install');
const saveStatus = pick('#save-status');
const changeCamera = pick('#change-camera');
const cameraHint = pick('#camera-hint');
const supportsInstall = typeof window.showDirectoryPicker === 'function';
const writeAccess = { mode: 'readwrite' };
let cameraDrive;
const guideDialog = pick('#guide-dialog');

let activeLook = 'window';
let original;
let filtered;
let animation;
let loadVersion = 0;
let saving = false;

function settings() { return drafts[activeLook]; }

function paint() {
  if (animation || !original) return;
  animation = requestAnimationFrame(() => {
    animation = undefined;
    const showOriginal = toggle.getAttribute('aria-pressed') === 'true';
    if (!showOriginal) renderLook(original.data, filtered.data, settings());
    context.putImageData(showOriginal ? original : filtered, 0, 0);
    pick('#view-label').textContent = showOriginal ? 'Original' : looks[activeLook].name;
    preview.setAttribute('aria-label', showOriginal ? 'Original photo' : looks[activeLook].name + ' filter preview');
  });
}

const fields = {};
for (const [key,[label,min,max]] of Object.entries(schema)) {
  const row = document.createElement('div');
  row.className = 'row '+key;
  row.innerHTML = '<label for="'+key+'">'+label+'</label><input type="range" id="'+key+'" min="'+min+'" max="'+max+'"><input type="number" aria-label="'+label+' value" min="'+min+'" max="'+max+'">';
  pick('#sliders').append(row);
  const [range,number] = row.querySelectorAll('input');
  fields[key] = {range, number};
  function edit(value) {
    range.value=value;
    settings()[key]=range.valueAsNumber;
    number.value=range.value;
    toggle.setAttribute('aria-pressed','false');
    paint();
  }
  range.oninput=()=>edit(range.value);
  range.ondblclick=()=>edit(looks[activeLook].values[key]);
  number.oninput=()=>{ if(number.value && number.validity.valid) edit(number.value); };
  number.onchange=()=>edit(number.value || range.value);
  number.onblur=()=>number.value=range.value;
  number.onkeydown=e=>{if(e.key==='Enter') number.blur();};
}
function selectLook(key) {
  activeLook=key;
  slot.value = { window: 'vtg1', flash: 'vtg2', mono: 'bw', blank: 'std', custom: 'vtg1' }[key];
  pick('#resume').hidden=!looks.custom || key==='custom';
  if(key==='custom'){
    const id=looks.custom.name.toLowerCase().replace(/\.flt$/,'');
    slot.value=Object.hasOwn(slots,id)?id:'vtg1';
  }
  for (const button of lookButtons) button.setAttribute('aria-pressed',button.dataset.look===key);
  pick('#look-note').textContent=looks[key].description;
  pick('#error').textContent='';
  for(const [k,{range,number}] of Object.entries(fields)) range.value=number.value=settings()[k];
  toggle.setAttribute('aria-pressed','false');
  syncInstall();
  paint();
}
pick('#reset').onclick=()=>{
  drafts[activeLook]={...looks[activeLook].values};
  selectLook(activeLook);
};
const input=pick('#filter-file');
pick('#resume').onclick=()=>selectLook('custom');
pick('#import').onclick=()=>input.click();
input.onchange=async()=>{
  const f=input.files[0];
  if(!f) return;
  input.value='';
  try {
    if(f.size>16384) throw Error();
    const values=parseFilter(await f.text());
    looks.custom={name:f.name,description:'Editing '+f.name+' · Reset restores the imported settings.',values};
    drafts.custom={...values};
    selectLook('custom');

  } catch {pick('#error').textContent='Choose a valid seven-setting Camp Snap Pro .flt file.';}
};

function makeContactSheet(image) {
  const mini = document.createElement('canvas');
  const { width, height } = lookButtons[0].querySelector('canvas');
  mini.width = width;
  mini.height = height;
  const thumb = mini.getContext('2d', { alpha: false, willReadFrequently: true });
  const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const w = image.naturalWidth * scale;
  const h = image.naturalHeight * scale;
  thumb.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
  const source = thumb.getImageData(0, 0, width, height);
  for (const button of lookButtons) {
    const destination = button.querySelector('canvas').getContext('2d', { alpha: false });
    const result = destination.createImageData(width, height);
    renderLook(source.data, result.data, looks[button.dataset.look].values);
    destination.putImageData(result, 0, 0);
  }
}

async function loadPhoto(source, label, demo = false) {
  const version = ++loadVersion;
  const status = pick('#photo-status');
  status.textContent = '';
  const image = new Image();
  image.src = source;
  try {
    await image.decode();
    if (version !== loadVersion) return;
    const ratio = Math.min(1, 1500 / Math.max(image.naturalWidth, image.naturalHeight));
    preview.width = Math.max(1, Math.round(image.naturalWidth * ratio));
    preview.height = Math.max(1, Math.round(image.naturalHeight * ratio));
    toggle.setAttribute('aria-pressed','false');
    context.drawImage(image, 0, 0, preview.width, preview.height);
    original = context.getImageData(0, 0, preview.width, preview.height);
    filtered = context.createImageData(preview.width, preview.height);
    makeContactSheet(image);
    pick('#photo-name').textContent = label;
    pick('#photo-name').title = label;
    pick('#use-demo').hidden = demo;
    paint();
  } catch {
    if (version === loadVersion) status.textContent = 'Couldn’t open that image. Try a JPEG or PNG.';
  } finally {
    if (!demo) URL.revokeObjectURL(source);
  }
}

function syncInstall() {
  const position = slots[slot.value];
  install.textContent = 'Install on camera · ' + position;
  download.textContent = 'Download ' + slot.value + '.flt';
  changeCamera.hidden = !cameraDrive;
  cameraHint.textContent = supportsInstall
    ? cameraDrive
      ? 'Saved drive: ' + cameraDrive.name + '. Plug it in before installing.'
      : 'Plug in your camera. On the first install, select the CampSnap drive.'
    : 'Open in desktop Chrome or Edge to install directly, or download and copy beside DCIM.';
}

async function savedDrive(directory) {
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open('afterglow', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('camera');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction('camera', directory ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('camera');
      const request = directory ? store.put(directory, 'drive') : store.get('drive');
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

function downloadFile() {
  const name = slot.value + '.flt';
  const url = URL.createObjectURL(new Blob([filterText(settings())], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  saveStatus.textContent = 'Download requested. Keep the filename ' + name + ' when copying it.';
}

async function installFile(chooseDrive = false) {
  if (saving) return;
  const position = slot.value;
  const name = position + '.flt';
  const text = filterText(settings());
  saving = true;
  install.disabled = slot.disabled = download.disabled = changeCamera.disabled = true;
  saveStatus.textContent = 'Preparing ' + name + '…';
  try {
    const selecting = chooseDrive || !cameraDrive;
    const directory = selecting
      ? await window.showDirectoryPicker({ id: 'camp-snap', ...writeAccess })
      : cameraDrive;
    if (!selecting &&
        await directory.queryPermission(writeAccess) !== 'granted' &&
        await directory.requestPermission(writeAccess) !== 'granted') {
      saveStatus.textContent = 'Write access is needed. Use Change drive to reconnect.';
      return;
    }
    try {
      await directory.getDirectoryHandle('DCIM');
    } catch {
      saveStatus.textContent = 'Plug in your camera, then select the drive containing DCIM using Change drive or Install on camera.';
      return;
    }
    if (selecting) {
      cameraDrive = directory;
      void savedDrive(directory).catch(() => {});
    }
    let existing;
    for await (const entry of directory.values()) {
      if (entry.name.toLowerCase() === name) {
        existing = entry;
        break;
      }
    }
    if (existing && (existing.kind !== 'file' || existing.name !== name)) {
      saveStatus.textContent = 'Move ' + existing.name + ' off the card before saving ' + name + '.';
      return;
    }
    if (existing && await (await existing.getFile()).text() === text) {
      saveStatus.textContent = name + ' is already installed. Eject and restart your camera.';
      return;
    }
    if (existing && !window.confirm('Replace ' + name + ' on ' + directory.name + '?')) {
      saveStatus.textContent = 'Existing filter kept.';
      return;
    }
    const handle = existing || await directory.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    try {
      await writable.write(text);
      await writable.close();
    } catch (error) {
      await writable.abort().catch(() => {});
      throw error;
    }
    if (await (await handle.getFile()).text() !== text) throw new Error('Filter readback differed');
    saveStatus.textContent = 'Saved ' + name + '. Eject and restart, then select ' + slots[position] + '.';
  } catch (error) {
    saveStatus.textContent = error.name === 'AbortError' ? 'Save canceled or access declined.' :
      'Couldn’t install. Check that the camera is plugged in, then try again or use Change drive.';
  } finally {
    saving = false;
    install.disabled = slot.disabled = download.disabled = changeCamera.disabled = false;
    syncInstall();
  }
}

for (const button of lookButtons) button.addEventListener('click', () => selectLook(button.dataset.look));

toggle.addEventListener('click', () => {
  toggle.setAttribute('aria-pressed', toggle.getAttribute('aria-pressed') !== 'true');
  paint();
});
pick('#open-photo').addEventListener('click', () => file.click());
file.addEventListener('change', () => {
  const photo = file.files[0];
  if (photo) loadPhoto(URL.createObjectURL(photo), photo.name);
  file.value = '';
});
pick('#use-demo').addEventListener('click', () => loadPhoto(demoSource, 'Sample portrait', true));

pick('#help').addEventListener('click', () => guideDialog.showModal());
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
slot.addEventListener('change', syncInstall);
download.addEventListener('click', downloadFile);
install.hidden = !supportsInstall;
install.addEventListener('click', () => installFile());
changeCamera.addEventListener('click', () => installFile(true));
if (supportsInstall) {
  void savedDrive().then(directory => {
    if (directory && !cameraDrive && !saving) {
      cameraDrive = directory;
      syncInstall();
    }
  }).catch(() => {});
}

selectLook(activeLook);
loadPhoto(demoSource, 'Sample portrait', true);
