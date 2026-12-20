'use strict';

const demoSource = './portrait.jpg';
const looks = {
  window: {
    name: 'Window light',
    description: 'Gentle contrast and restrained color for portraits in soft light.',
    values: { lum: 2, contrast: -18, rgain: 4, ggain: -6, bgain: -3, hue: 0, sat: -14 },
  },
  flash: {
    name: 'Direct flash',
    description: 'Tamer yellows, less punch, and lower brightness for close flash.',
    values: { lum: -27, contrast: -24, rgain: -8, ggain: -13, bgain: 10, hue: 0, sat: -27 },
  },
  mono: {
    name: 'B&W',
    description: 'Soft black and white with open shadows.',
    values: { lum: 0, contrast: -20, rgain: 0, ggain: 0, bgain: 0, hue: 0, sat: -100 },
  },
};
const slots = { std: 'Standard', vtg1: 'Vintage 1', vtg2: 'Vintage 2', bw: 'Black & White' };

function settingsFor(look, strength, warmth) {
  const amount = strength / 100;
  const values = Object.fromEntries(
    Object.entries(looks[look].values).map(([key, value]) => [key, Math.round(value * amount)])
  );
  if (look !== 'mono') {
    values.rgain += warmth;
    values.bgain -= warmth;
  }
  values.sat = Math.max(-100, values.sat);
  return values;
}

// Match the official CS Pro export layout, including the initial blank line.
function filterText(settings) {
  return '\n' + Object.entries(settings).map(([key, value]) => key + ':' + value + '\n').join('');
}

function renderLook(source, target, settings) {
  const { lum, contrast, rgain, ggain, bgain, sat } = settings;
  const brightness = 1 + lum * (lum < 0 ? 0.4 : 0.88) / 150;
  const separation = 1 + contrast * (contrast < 0 ? 0.2 / 50 : 0.5 / 100);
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
      table[i] = table[i] * brightness;
      table[i] = (table[i] - 128) * separation + 128;
    }
    return table;
  }
  const red = channel(rgain);
  const green = channel(ggain);
  const blue = channel(bgain);
  for (let i = 0; i < source.length; i += 4) {
    const r = red[source[i]];
    const g = green[source[i + 1]];
    const b = blue[source[i + 2]];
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
const strength = pick('#strength');
const warmth = pick('#warmth');
const toggle = pick('#original-toggle');
const file = pick('#photo-file');
const slot = pick('#slot');
const download = pick('#download');
const install = pick('#install');
const saveStatus = pick('#save-status');
const exportDialog = pick('#export-dialog');
const guideDialog = pick('#guide-dialog');

let activeLook = 'window';
let original;
let filtered;
let animation;
let loadVersion = 0;
let saving = false;
let choseSlot = false;

function settings() {
  return settingsFor(activeLook, strength.valueAsNumber, warmth.valueAsNumber);
}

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

function updateControls() {
  const value = warmth.valueAsNumber;
  const description = value < 0 ? 'Cooler' : value > 0 ? 'Warmer' : 'Neutral';
  const strengthText = strength.value + '%';
  pick('#strength-value').value = strengthText;
  strength.setAttribute('aria-valuetext', strengthText);
  warmth.disabled = activeLook === 'mono';
  pick('#warmth-value').value = warmth.disabled ? '—' : description;
  warmth.setAttribute('aria-valuetext', description + ', ' + value);
  paint();
}

function selectLook(key) {
  activeLook = key;
  for (const button of lookButtons) button.setAttribute('aria-pressed', button.dataset.look === key);
  pick('#look-note').textContent = looks[key].description;
  strength.value = 100;
  warmth.value = 0;
  toggle.setAttribute('aria-pressed', 'false');
  updateControls();
}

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
    renderLook(source.data, result.data, settingsFor(button.dataset.look, 100, 0));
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
    stage.style.aspectRatio = String(Math.max(1.2, preview.width / preview.height));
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

function syncExport() {
  const name = slot.value + '.flt';
  download.textContent = 'Download ' + name;
  pick('#instructions').textContent =
    'Put ' + name + ' beside DCIM on the camera drive. Eject and restart, then select ' + slots[slot.value] + '.';
  saveStatus.textContent = '';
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

async function installFile() {
  if (saving) return;
  const position = slot.value;
  const name = position + '.flt';
  const text = filterText(settings());
  saving = true;
  install.disabled = slot.disabled = download.disabled = true;
  saveStatus.textContent = 'Select the camera drive that contains DCIM.';
  try {
    const directory = await window.showDirectoryPicker({ mode: 'readwrite' });
    try {
      await directory.getDirectoryHandle('DCIM');
    } catch {
      saveStatus.textContent = 'Choose the folder that contains DCIM, or use Download.';
      return;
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
      'Couldn’t verify a save to the drive. Use Download and copy the file manually.';
  } finally {
    saving = false;
    install.disabled = slot.disabled = download.disabled = false;
  }
}

for (const button of lookButtons) button.addEventListener('click', () => selectLook(button.dataset.look));
for (const slider of [strength, warmth]) slider.addEventListener('input', updateControls);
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

pick('#export').addEventListener('click', () => {
  if (!saving && !choseSlot) slot.value = { window: 'vtg1', flash: 'vtg2', mono: 'bw' }[activeLook];
  if (!saving) syncExport();
  exportDialog.showModal();
});
pick('#help').addEventListener('click', () => guideDialog.showModal());
for (const button of document.querySelectorAll('[data-close]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}
slot.addEventListener('change', () => { choseSlot = true; syncExport(); });
download.addEventListener('click', downloadFile);
install.hidden = typeof window.showDirectoryPicker !== 'function';
install.addEventListener('click', installFile);

selectLook(activeLook);
loadPhoto(demoSource, 'Sample portrait', true);
