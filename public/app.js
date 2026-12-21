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
const library = {
  sun: recipe('Sun Print', 'Clear, lively color and firm contrast.', 5, 18, 3, 0, -2, 0, 10),
  soft: recipe('Soft Color', 'Muted color, gentle contrast, and a little warmth.', 8, -24, 4, 0, -3, 0, -18),
  silver: recipe('Hard Silver', 'Bold black and white with deep shadows.', 2, 60, 0, 0, 0, 0, -100),
  cool: recipe('Cool Fade', 'Cooler shadows and softened contrast.', -5, -19, -4, 3, 5, 0, -7),
};
Object.assign(looks, library);
const defaultSlots = {window: 'vtg1', flash: 'vtg2', mono: 'bw', blank: 'std', silver: 'bw'};
const simpleAxes = [
  {id: 'light', name: 'Light', low: 'Darker', high: 'Brighter', changes: {lum: 40}},
  {id: 'warmth', name: 'Warmth', low: 'Cooler', high: 'Warmer', changes: {rgain: 16, bgain: -16}},
  {id: 'color', name: 'Color', low: 'Muted', high: 'Vivid', changes: {sat: 35}},
];

function boundedSetting(key, value) {
  const [, min, max] = schema[key];
  return Math.max(min, Math.min(max, Math.round(value)));
}

function simpleSettings(base, positions) {
  const values = {...base};
  for (const axis of simpleAxes) {
    for (const [key, span] of Object.entries(axis.changes)) {
      values[key] = boundedSetting(key, base[key] + positions[axis.id] * span / 100);
    }
  }
  return values;
}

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

// Deterministic fit of the same seven settings used for preview and export.
function fitLook(source, reference) {
  const output = new Uint8ClampedArray(source.length);
  const score = values => {
    renderLook(source, output, values);
    let sum = 0;
    for (let i = 0; i < output.length; i += 4) {
      for (let channel = 0; channel < 3; channel++) {
        sum += (output[i + channel] - reference[i + channel]) ** 2;
      }
    }
    return sum;
  };
  const neutral = looks.blank.values;
  const baseline = score(neutral);
  let best = {...neutral};
  let bestScore = baseline;
  for (const seed of [neutral, looks.window.values, library.silver.values, library.cool.values]) {
    let values = {...seed};
    let currentScore = score(values);
    for (const step of [32, 16, 8, 4, 2, 1]) {
      for (let pass = 0; pass < 6; pass++) {
        let improved = false;
        for (const key of Object.keys(schema)) {
          for (const direction of [-1, 1]) {
            const value = boundedSetting(key, values[key] + direction * step);
            if (value === values[key]) continue;
            const candidate = {...values, [key]: value};
            const candidateScore = score(candidate);
            if (candidateScore < currentScore) {
              values = candidate;
              currentScore = candidateScore;
              improved = true;
            }
          }
        }
        if (!improved) break;
      }
    }
    if (currentScore < bestScore) {
      best = values;
      bestScore = currentScore;
    }
  }
  const channels = source.length * 3 / 4;
  return {values: best, before: Math.sqrt(baseline / channels), after: Math.sqrt(bestScore / channels)};
}

// Compare overall tone and color. The reference may depict a different scene.
function summarizeLook(pixels) {
  const histogram = new Uint32Array(256);
  let chroma = 0;
  let redCast = 0;
  let greenCast = 0;
  let neutralCount = 0;
  const count = pixels.length / 4;
  for (let i = 0; i < pixels.length; i += 4) {
    const [red, green, blue] = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const light = Math.round((77 * red + 150 * green + 29 * blue) / 256);
    const spread = Math.max(red, green, blue) - Math.min(red, green, blue);
    histogram[light]++;
    chroma += spread;
    if (light >= 45 && light <= 225 && spread <= 38) {
      redCast += red - blue;
      greenCast += green - (red + blue) / 2;
      neutralCount++;
    }
  }
  function percentile(fraction) {
    let accumulated = 0;
    for (let light = 0; light < histogram.length; light++) {
      accumulated += histogram[light];
      if (accumulated >= fraction * count) return light;
    }
    return 255;
  }
  const middle = percentile(.5);
  return {
    middle,
    depth: percentile(.9) - percentile(.1),
    color: chroma / count,
    warmth: redCast / Math.max(neutralCount, 1),
    tint: greenCast / Math.max(neutralCount, 1),
    neutralShare: neutralCount / count,
  };
}

function recreateLook(source, reference) {
  const target = summarizeLook(reference);
  const originalLook = summarizeLook(source);
  const monochrome = target.color < 3;
  // Limit how much differences in scene content can change the filter.
  const changes = {
    lum: [-32, 40, .04],
    contrast: [-38, 54, .025],
    sat: [-38, 28, .04],
    rgain: [-24, 24, .08],
    ggain: [-20, 20, .1],
    bgain: [-24, 24, .08],
  };
  if (monochrome) delete changes.sat;
  const output = new Uint8ClampedArray(source.length);
  const weight = Math.min(1, 3 * Math.min(target.neutralShare, originalLook.neutralShare));
  const score = settings => {
    renderLook(source, output, settings);
    const result = summarizeLook(output);
    let penalty = 0;
    for (const [key, [, , cost]] of Object.entries(changes)) penalty += cost * settings[key] ** 2;
    return .35 * (result.middle - target.middle) ** 2 +
      .5 * (result.depth - target.depth) ** 2 +
      1.4 * (result.color - target.color) ** 2 +
      weight * (.8 * (result.warmth - target.warmth) ** 2 + .6 * (result.tint - target.tint) ** 2) +
      penalty;
  };

  let best = {...looks.blank.values, sat: monochrome ? -100 : 0};
  let bestScore = score(best);
  for (const step of [16, 8, 4, 2, 1]) {
    for (let pass = 0; pass < 4; pass++) {
      let next = best;
      for (const [key, [min, max]] of Object.entries(changes)) {
        for (const direction of [-1, 1]) {
          const value = Math.max(min, Math.min(max, best[key] + direction * step));
          if (value === best[key]) continue;
          const candidate = {...best, [key]: value};
          const candidateScore = score(candidate);
          if (candidateScore < bestScore) {
            next = candidate;
            bestScore = candidateScore;
          }
        }
      }
      if (next === best) break;
      best = next;
    }
  }
  return best;
}

const pick = (selector) => document.querySelector(selector);
const lookButtons = [...document.querySelectorAll('[data-look]')];
const stage = pick('#stage');
const preview = pick('#preview');
const context = preview.getContext('2d', { alpha: false, willReadFrequently: true });
const toggle = pick('#original-toggle');
const compareRange = pick('#compare-range');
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
let lookSample;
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
    const originalWidth = Math.round(preview.width * compareRange.valueAsNumber / 100);
    if (!showOriginal && originalWidth > 0) {
      context.putImageData(original, 0, 0, 0, 0, originalWidth, preview.height);
      if (originalWidth < preview.width) {
        const lineWidth = Math.max(2, preview.width / 350);
        context.fillStyle = '#fffdf8';
        context.fillRect(originalWidth - lineWidth / 2, 0, lineWidth, preview.height);
      }
    }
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
    saveStatus.textContent = '';
    number.value=range.value;
    anchorSimpleControls();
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
const simpleInputs = {};
let simpleBase;
function anchorSimpleControls() {
  simpleBase = {...settings()};
  for (const input of Object.values(simpleInputs)) {
    input.value = 0;
    input.setAttribute('aria-valuetext', 'As set');
  }
}

for (const {id, name, low, high} of simpleAxes) {
  const control = document.createElement('div');
  control.className = 'simple-control';
  control.innerHTML = `<label for="simple-${id}">${name}</label>
    <input type="range" id="simple-${id}" min="-100" max="100" value="0">
    <div class="range-labels" aria-hidden="true"><span>${low}</span><span>${high}</span></div>`;
  pick('#simple-controls').append(control);
  const input = control.querySelector('input');
  simpleInputs[id] = input;
  input.addEventListener('input', () => {
    const value = input.valueAsNumber;
    input.setAttribute('aria-valuetext', value === 0 ? 'As set' : `${value < 0 ? low : high}, ${Math.abs(value)}`);
    const positions = Object.fromEntries(Object.entries(simpleInputs).map(([key, slider]) => [key, slider.valueAsNumber]));
    Object.assign(settings(), simpleSettings(simpleBase, positions));
    saveStatus.textContent = '';
    for (const [key, {range, number}] of Object.entries(fields)) range.value = number.value = settings()[key];
    toggle.setAttribute('aria-pressed', 'false');
    paint();
  });
}

for (const mode of ['simple', 'advanced']) {
  pick('#' + mode + '-mode').addEventListener('click', () => {
    const advanced = mode === 'advanced';
    pick('#simple-mode').setAttribute('aria-pressed', String(!advanced));
    pick('#advanced-mode').setAttribute('aria-pressed', String(advanced));
    pick('#simple-controls').hidden = advanced;
    pick('#simple-hint').hidden = advanced;
    pick('#sliders').hidden = !advanced;
  });
}

function selectLook(key) {
  activeLook=key;
  saveStatus.textContent = '';
  pick('#active-name').textContent = looks[key].name;
  const matched = key === 'matched';
  pick('#active-detail').textContent = matched
    ? 'All seven settings are set automatically. Ready to install or download.'
    : 'Ready to preview, adjust, or save.';
  pick('#resume-match').textContent = 'Use ' + (looks.matched?.name.toLowerCase() || 'matched look');
  compareRange.value = 0;
  slot.value = defaultSlots[key] || 'vtg1';
  pick('#resume').hidden=!looks.custom || key==='custom';
  pick('#resume-match').hidden=!looks.matched || key==='matched';
  if(key==='custom'){
    const id=looks.custom.name.toLowerCase().replace(/\.flt$/,'');
    slot.value=Object.hasOwn(slots,id)?id:'vtg1';
  }
  for (const button of lookButtons) button.setAttribute('aria-pressed',button.dataset.look===key);
  pick('#look-note').textContent=looks[key].description;
  pick('#error').textContent='';
  for(const [k,{range,number}] of Object.entries(fields)) range.value=number.value=settings()[k];
  anchorSimpleControls();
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
pick('#resume-match').onclick=()=>selectLook('matched');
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

const cameraTest = pick('#camera-test');
pick('#camera-test-open').addEventListener('click', () => cameraTest.showModal());

for (const [key, label] of Object.entries(slots)) {
  const card = document.createElement('section');
  card.className = 'camera-test-card';
  card.innerHTML = `
    <h3>${label}</h3>
    <div class="camera-test-photo"><canvas hidden role="img" aria-label="${label} camera photo"></canvas></div>
    <div class="camera-test-actions">
      <button type="button" aria-label="Choose ${label} photo">Choose photo</button>
      <button type="button" aria-label="Rotate ${label} photo clockwise" hidden>Rotate</button>
    </div>
    <input type="file" accept="image/*" aria-label="${label} photo" hidden>
    <p class="camera-test-name" role="status"></p>
  `;
  pick('#camera-test-grid').append(card);

  const [choose, rotate] = card.querySelectorAll('button');
  const input = card.querySelector('input');
  const canvas = card.querySelector('canvas');
  const photoContext = canvas.getContext('2d');
  const name = card.querySelector('.camera-test-name');
  let image;
  let turns = 0;
  let requestVersion = 0;

  function drawShot() {
    const scale = Math.min(1, 1000 / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.width = turns % 2 ? height : width;
    canvas.height = turns % 2 ? width : height;
    photoContext.translate(canvas.width / 2, canvas.height / 2);
    photoContext.rotate(turns * Math.PI / 2);
    photoContext.drawImage(image, -width / 2, -height / 2, width, height);
  }

  choose.addEventListener('click', () => input.click());
  rotate.addEventListener('click', () => {
    if (!image) return;
    turns = (turns + 1) % 4;
    drawShot();
  });
  input.addEventListener('change', async () => {
    const file = input.files[0];
    if (!file) return;
    const version = ++requestVersion;
    name.textContent = 'Opening photo…';
    try {
      const nextImage = await decodeReference(file);
      if (version !== requestVersion) return;
      image = nextImage;
      turns = 0;
      drawShot();
      canvas.hidden = false;
      rotate.hidden = false;
      choose.textContent = 'Change photo';
      name.textContent = file.name;
    } catch {
      if (version === requestVersion) name.textContent = 'Couldn’t open the photo. Try a JPEG.';
    } finally {
      if (version === requestVersion) input.value = '';
    }
  });
}

const browserDialog = pick('#look-browser');
const libraryButtons = [];
for (const [key, look] of Object.entries(library)) {
  const button = document.createElement('button');
  button.className = 'library-card';
  button.dataset.look = key;
  button.innerHTML = `<canvas width="260" height="170" aria-hidden="true"></canvas>
    <strong>${look.name}</strong><span>${look.description}</span>`;
  button.addEventListener('click', () => {
    selectLook(key);
    browserDialog.close();
  });
  pick('#library-grid').append(button);
  libraryButtons.push(button);
}
pick('#browse').addEventListener('click', () => browserDialog.showModal());

const beforeInput = pick('#match-before');
const afterInput = pick('#match-after');
const matchButton = pick('#match-run');
const useMatch = pick('#match-use');
const matchStatus = pick('#match-status');
let matchResult;
let matchVersion = 0;

async function decodeReference(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const referenceInput = pick('#look-reference');
const recreateStatus = pick('#recreate-status');
const referenceCanvas = pick('#reference-preview');
let referenceSample;
let referenceVersion = 0;

function drawReference(image, values) {
  const scale = Math.min(1, 900 / Math.max(image.naturalWidth, image.naturalHeight));
  referenceCanvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  referenceCanvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvasContext = referenceCanvas.getContext('2d', {willReadFrequently: true});
  canvasContext.drawImage(image, 0, 0, referenceCanvas.width, referenceCanvas.height);
  if (values) {
    const original = canvasContext.getImageData(0, 0, referenceCanvas.width, referenceCanvas.height);
    const result = canvasContext.createImageData(original.width, original.height);
    renderLook(original.data, result.data, values);
    canvasContext.putImageData(result, 0, 0);
  }
  referenceSample = sampleReference(referenceCanvas, 40, 40);
  referenceCanvas.hidden = false;
  pick('#reference-empty').hidden = true;
  pick('#change-reference').hidden = false;
  pick('#rematch').hidden = false;
}

function applyReference() {
  if (!referenceSample || !lookSample) return;
  const values = recreateLook(lookSample, referenceSample);
  looks.matched = {
    name: 'Recreated look',
    description: 'An approximate match for color and contrast.',
    values,
  };
  drafts.matched = {...values};
  const currentSlot = slot.value;
  selectLook('matched');
  slot.value = currentSlot;
  syncInstall();
  pick('#simple-mode').click();
}

function openReferencePicker() {
  referenceInput.click();
}
pick('#recreate-open').onclick = openReferencePicker;
pick('#change-reference').onclick = openReferencePicker;
pick('#rematch').onclick = applyReference;
pick('#open-pair').onclick = () => {
  browserDialog.querySelector('.match-panel').open = true;
  browserDialog.showModal();
};
pick('#sample-reference').onclick = async () => {
  const version = ++referenceVersion;
  try {
    const image = new Image();
    image.src = demoSource;
    await image.decode();
    if (version !== referenceVersion) return;
    drawReference(image, library.sun.values);
    pick('#reference-name').textContent = 'Example · Sun Print';
    recreateStatus.textContent = '';
    applyReference();
  } catch {
    if (version === referenceVersion) recreateStatus.textContent = 'Couldn’t load the example image.';
  }
};
referenceInput.addEventListener('change', async () => {
  const file = referenceInput.files[0];
  if (!file) return;
  const version = ++referenceVersion;
  recreateStatus.textContent = 'Reading reference photo…';
  try {
    const image = await decodeReference(file);
    if (version !== referenceVersion) return;
    drawReference(image);
    pick('#reference-name').textContent = file.name;
    recreateStatus.textContent = '';
    applyReference();
  } catch {
    if (version === referenceVersion) recreateStatus.textContent = 'Couldn’t open that photo. Try a JPEG or PNG.';
  } finally {
    if (version === referenceVersion) referenceInput.value = '';
  }
});

function sampleReference(image, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', {alpha: false});
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

for (const field of [beforeInput, afterInput]) {
  field.addEventListener('change', () => {
    matchVersion++;
    matchButton.disabled = !beforeInput.files.length || !afterInput.files.length;
    useMatch.hidden = true;
    matchResult = undefined;
    matchStatus.textContent = '';
  });
}

matchButton.addEventListener('click', async () => {
  const version = ++matchVersion;
  matchButton.disabled = true;
  useMatch.hidden = true;
  matchResult = undefined;
  matchStatus.textContent = 'Fitting the filter…';
  const [before, after] = [beforeInput.files[0], afterInput.files[0]];
  try {
    const [source, reference] = await Promise.all([decodeReference(before), decodeReference(after)]);
    if (version !== matchVersion) return;
    if (source.naturalWidth !== reference.naturalWidth || source.naturalHeight !== reference.naturalHeight) {
      matchStatus.textContent = 'Both photos must have the same dimensions and crop.';
      return;
    }
    const scale = 64 / Math.max(source.naturalWidth, source.naturalHeight);
    const width = Math.max(1, Math.round(source.naturalWidth * scale));
    const height = Math.max(1, Math.round(source.naturalHeight * scale));
    matchResult = fitLook(sampleReference(source, width, height), sampleReference(reference, width, height));
    matchStatus.textContent = `Sampled color error per channel (0–255): ${matchResult.before.toFixed(1)} → ${matchResult.after.toFixed(1)}. Lower is closer.`;
    useMatch.hidden = false;
  } catch {
    if (version === matchVersion) matchStatus.textContent = 'Couldn’t read those photos. Try two JPEG or PNG files.';
  } finally {
    if (version === matchVersion) matchButton.disabled = false;
  }
});

useMatch.addEventListener('click', () => {
  if (!matchResult) return;
  const before = beforeInput.files[0];
  looks.matched = {
    name: 'Matched look',
    description: 'Approximate fit to your photo pair. Fine-tune before exporting.',
    values: matchResult.values,
  };
  drafts.matched = {...matchResult.values};
  selectLook('matched');
  browserDialog.close();
  loadPhoto(URL.createObjectURL(before), before.name);
});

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
  for (const button of [...lookButtons, ...libraryButtons]) {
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
    lookSample = sampleReference(image, 40, 40);
    if (referenceSample && !looks.matched) applyReference();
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
      : 'Preview only until you install. Select the CampSnap drive on your first install.'
    : 'Download and copy beside DCIM, or open in desktop Chrome or Edge to install directly.';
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
  compareRange.value = 0;
  toggle.setAttribute('aria-pressed', toggle.getAttribute('aria-pressed') !== 'true');
  paint();
});
compareRange.addEventListener('input', () => {
  toggle.setAttribute('aria-pressed', 'false');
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
slot.addEventListener('change', () => {
  saveStatus.textContent = '';
  syncInstall();
});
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
