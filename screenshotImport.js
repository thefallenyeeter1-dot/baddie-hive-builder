// --- Import hive from a screenshot of the in-game Hive View ---
// Best-effort: matches each slot's icon against the bee-picker icons and
// reads the level number with OCR. Nothing here is guaranteed accurate;
// the result opens straight into the normal builder so mistakes can be
// fixed by hand the same way any other slot is edited.

const SS_BEE_CODES = [
    'BA','BAB','BE','BO','BR','BU','BUB','BUC','BUO','CA','CO','COB','COM','CR',
    'DE','DEM','DI','DIG','EX','FE','FI','FR','FU','GU','HA','HO','LI','LO','MU',
    'NI','PH','PR','PU','RA','RAG','RAS','RI','SH','SHY','SP','ST','TA','TAB','VE','VI','WI'
];
const SS_TEMPLATE_GRID = 10;

let ssImg = null;
let ssCanvas = null, ssCtx = null;
let ssScale = 1;
let ssClicks = [];
let ssSlotCount = 25;
let ssRowsPerCol = 5;

let ssTemplates = null;
let ssOcrWorker = null;

function ssComputeUnitPositions(n, rowsPerCol) {
    const pos = [];
    for (let i = 0; i < n; i++) {
        const col = Math.floor(i / rowsPerCol);
        const row = i % rowsPerCol;
        pos.push({ ux: col, uy: row + (col % 2 === 1 ? 0.5 : 0) });
    }
    return pos;
}

function ssSampleGrid(ctx, cx, cy, radiusPx, gridN) {
    // Samples a gridN x gridN grid of average colors inside the circle
    // inscribed in the slot's icon, skipping corners (likely background).
    const size = Math.max(4, Math.round(radiusPx * 1.6));
    const half = size / 2;
    let imgData;
    try {
        imgData = ctx.getImageData(Math.round(cx - half), Math.round(cy - half), size, size);
    } catch (e) {
        return null;
    }
    const data = imgData.data;
    const values = [];
    const mask = [];
    const cellSize = size / gridN;
    for (let gy = 0; gy < gridN; gy++) {
        for (let gx = 0; gx < gridN; gx++) {
            const nx = (gx + 0.5) / gridN - 0.5;
            const ny = (gy + 0.5) / gridN - 0.5;
            const inCircle = (nx * nx + ny * ny) <= 0.23;
            mask.push(inCircle);
            if (!inCircle) { values.push(0, 0, 0); continue; }
            const px0 = Math.floor(gx * cellSize);
            const py0 = Math.floor(gy * cellSize);
            const px1 = Math.max(px0 + 1, Math.floor((gx + 1) * cellSize));
            const py1 = Math.max(py0 + 1, Math.floor((gy + 1) * cellSize));
            let r = 0, g = 0, b = 0, a = 0, count = 0;
            for (let yy = py0; yy < py1 && yy < size; yy++) {
                for (let xx = px0; xx < px1 && xx < size; xx++) {
                    const idx = (yy * size + xx) * 4;
                    const alpha = data[idx + 3] / 255;
                    r += data[idx] * alpha;
                    g += data[idx + 1] * alpha;
                    b += data[idx + 2] * alpha;
                    a += alpha;
                    count++;
                }
            }
            if (a > 0.001) {
                values.push(r / a, g / a, b / a);
            } else {
                values.push(255, 255, 255);
            }
        }
    }
    return { values, mask };
}

async function ssLoadImage(src) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}

async function ssEnsureTemplates() {
    if (ssTemplates) return ssTemplates;
    ssTemplates = {};
    const tmpCanvas = document.createElement('canvas');
    const size = 64;
    tmpCanvas.width = size;
    tmpCanvas.height = size;
    const tmpCtx = tmpCanvas.getContext('2d');
    for (const code of SS_BEE_CODES) {
        const img = await ssLoadImage(`assets/bico/icon_${code}.webp`);
        if (!img) continue;
        tmpCtx.clearRect(0, 0, size, size);
        tmpCtx.drawImage(img, 0, 0, size, size);
        const sample = ssSampleGrid(tmpCtx, size / 2, size / 2, size / 1.6, SS_TEMPLATE_GRID);
        if (sample) ssTemplates[code] = sample;
    }
    return ssTemplates;
}

function ssMatchBeeIcon(ctx, cx, cy, radiusPx) {
    const sample = ssSampleGrid(ctx, cx, cy, radiusPx, SS_TEMPLATE_GRID);
    if (!sample) return 'U';
    let bestCode = 'U';
    let bestDist = Infinity;
    for (const code in ssTemplates) {
        const tmpl = ssTemplates[code];
        let dist = 0, n = 0;
        for (let i = 0; i < sample.mask.length; i++) {
            if (!sample.mask[i] || !tmpl.mask[i]) continue;
            const base = i * 3;
            const dr = sample.values[base] - tmpl.values[base];
            const dg = sample.values[base + 1] - tmpl.values[base + 1];
            const db = sample.values[base + 2] - tmpl.values[base + 2];
            dist += dr * dr + dg * dg + db * db;
            n++;
        }
        if (n === 0) continue;
        dist /= n;
        if (dist < bestDist) {
            bestDist = dist;
            bestCode = code;
        }
    }
    return bestCode;
}

async function ssEnsureOcrWorker() {
    if (ssOcrWorker) return ssOcrWorker;
    ssOcrWorker = await Tesseract.createWorker('eng');
    await ssOcrWorker.setParameters({ tessedit_char_whitelist: '0123456789' });
    return ssOcrWorker;
}

async function ssOcrLevel(worker, fullCanvas, cx, cy, radiusPx) {
    const w = radiusPx * 0.95, h = radiusPx * 0.75;
    const ccx = cx - radiusPx * 0.12, ccy = cy + radiusPx * 0.18;
    const sx = ccx - w / 2, sy = ccy - h / 2;
    const cropCanvas = document.createElement('canvas');
    const scaleUp = 5;
    cropCanvas.width = w * scaleUp;
    cropCanvas.height = h * scaleUp;
    const cropCtx = cropCanvas.getContext('2d');
    cropCtx.imageSmoothingEnabled = true;
    cropCtx.drawImage(
        fullCanvas,
        Math.round(sx), Math.round(sy), Math.round(w), Math.round(h),
        0, 0, w * scaleUp, h * scaleUp
    );
    try {
        const { data } = await worker.recognize(cropCanvas);
        const digits = (data.text.match(/\d+/g) || []).join('');
        if (!digits) return 0;
        return clamp(parseInt(digits.slice(0, 2)), 1, 25);
    } catch (e) {
        return 0;
    }
}

function startScreenshotImport() {
    document.getElementById('ss-file-input').value = '';
    document.getElementById('ss-file-input').click();
}

async function ssOnFileChosen(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const dataUrl = await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(file);
    });
    const img = await ssLoadImage(dataUrl);
    if (!img) {
        await showModal({ message: 'Could not read that image.', type: 'alert' });
        return;
    }
    ssImg = img;

    const name = await showModal({ message: 'Enter hive name (max 15 chars):', type: 'prompt', defaultValue: 'hive' });
    if (!name) return;
    const nStr = await showModal({ message: 'How many hive slots does your hive use? (25-50)', type: 'prompt', defaultValue: '50' });
    if (nStr === null || isNaN(parseInt(nStr))) return;
    ssSlotCount = clamp(parseInt(nStr), 25, 50);

    const rowsStr = await showModal({ message: 'Count the hexes in the TALLEST column (top to bottom) of your screenshot\'s hive grid. How many rows?', type: 'prompt', defaultValue: '5' });
    if (rowsStr === null || isNaN(parseInt(rowsStr))) return;
    ssRowsPerCol = clamp(parseInt(rowsStr), 2, 20);

    ssOpenCalibration(name.substring(0, 16));
}

function ssOpenCalibration(hiveName) {
    ssClicks = [];
    const overlay = document.getElementById('ss-overlay');
    overlay.dataset.hiveName = hiveName;

    const maxW = Math.min(window.innerWidth * 0.85, 1100);
    const maxH = Math.min(window.innerHeight * 0.65, 850);
    ssScale = Math.min(maxW / ssImg.naturalWidth, maxH / ssImg.naturalHeight, 1);

    ssCanvas = document.getElementById('ss-canvas');
    ssCanvas.width = Math.round(ssImg.naturalWidth * ssScale);
    ssCanvas.height = Math.round(ssImg.naturalHeight * ssScale);
    ssCtx = ssCanvas.getContext('2d');

    ssRedrawCalibration();
    document.getElementById('ss-instructions').textContent =
        'Click the CENTER of the TOP hex of the LEFTMOST column of the hive grid.';
    document.getElementById('ss-confirm').disabled = true;
    ssCanvas.onclick = ssHandleCalibrationClick;

    overlay.classList.add('active');
}

function ssRedrawCalibration() {
    ssCtx.clearRect(0, 0, ssCanvas.width, ssCanvas.height);
    ssCtx.drawImage(ssImg, 0, 0, ssCanvas.width, ssCanvas.height);
    ssClicks.forEach((c, i) => {
        const dx = c.x * ssScale, dy = c.y * ssScale;
        ssCtx.strokeStyle = i === 0 ? '#2fe36b' : '#ff5050';
        ssCtx.lineWidth = 2;
        ssCtx.beginPath();
        ssCtx.arc(dx, dy, 9, 0, Math.PI * 2);
        ssCtx.stroke();
        ssCtx.beginPath();
        ssCtx.moveTo(dx - 13, dy); ssCtx.lineTo(dx + 13, dy);
        ssCtx.moveTo(dx, dy - 13); ssCtx.lineTo(dx, dy + 13);
        ssCtx.stroke();
    });
}

function ssHandleCalibrationClick(e) {
    const rect = ssCanvas.getBoundingClientRect();
    const dispX = e.clientX - rect.left;
    const dispY = e.clientY - rect.top;
    if (ssClicks.length >= 2) ssClicks = [];
    ssClicks.push({ x: dispX / ssScale, y: dispY / ssScale });
    ssRedrawCalibration();
    const instructions = document.getElementById('ss-instructions');
    if (ssClicks.length === 1) {
        instructions.textContent = 'Now click the CENTER of the BOTTOM hex of the RIGHTMOST column of the hive grid.';
    } else {
        instructions.textContent = 'Got both points. Click Confirm to analyze, or click the grid again to redo.';
    }
    document.getElementById('ss-confirm').disabled = ssClicks.length < 2;
}

function ssCancelImport() {
    document.getElementById('ss-overlay').classList.remove('active');
    ssImg = null;
}

async function ssConfirmImport() {
    const overlay = document.getElementById('ss-overlay');
    const hiveName = overlay.dataset.hiveName;
    const [p0, p1] = ssClicks;
    const unit = ssComputeUnitPositions(ssSlotCount, ssRowsPerCol);
    const u0 = unit[0], u1 = unit[ssSlotCount - 1];

    const dux = u1.ux - u0.ux;
    const duy = u1.uy - u0.uy;
    const rawScaleX = dux !== 0 ? (p1.x - p0.x) / dux : null;
    const rawScaleY = duy !== 0 ? (p1.y - p0.y) / duy : null;
    const scaleX = rawScaleX !== null ? rawScaleX : (rawScaleY * 1.5 / (Math.sqrt(3) / 2));
    const scaleY = rawScaleY !== null ? rawScaleY : (rawScaleX * (Math.sqrt(3) / 2) / 1.5);
    const originX = p0.x - u0.ux * scaleX;
    const originY = p0.y - u0.uy * scaleY;

    const positions = unit.map(u => ({
        x: originX + u.ux * scaleX,
        y: originY + u.uy * scaleY
    }));
    const radiusPx = Math.max(10, Math.abs(scaleX) / 1.5);

    const instructions = document.getElementById('ss-instructions');
    document.getElementById('ss-confirm').disabled = true;
    document.getElementById('ss-cancel').disabled = true;
    instructions.textContent = 'Loading bee icon templates...';

    await ssEnsureTemplates();

    instructions.textContent = 'Starting text recognition...';
    const worker = await ssEnsureOcrWorker();

    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = ssImg.naturalWidth;
    fullCanvas.height = ssImg.naturalHeight;
    const fullCtx = fullCanvas.getContext('2d');
    fullCtx.drawImage(ssImg, 0, 0);

    const detectedSlots = new Array(ssSlotCount).fill('U');
    const detectedLevels = new Array(ssSlotCount).fill(0);

    for (let i = 0; i < ssSlotCount; i++) {
        const { x, y } = positions[i];
        detectedSlots[i] = ssMatchBeeIcon(fullCtx, x, y, radiusPx);
        detectedLevels[i] = await ssOcrLevel(worker, fullCanvas, x, y, radiusPx);
        instructions.textContent = `Analyzing slots... ${Math.round(((i + 1) / ssSlotCount) * 100)}%`;
    }

    hive = {
        name: hiveName,
        slots: detectedSlots,
        level: detectedLevels,
        mutation: new Array(ssSlotCount).fill(null),
        beequip: new Array(ssSlotCount).fill(null),
        beequipTokens: new Array(ssSlotCount).fill(null),
        partialBee: new Array(ssSlotCount).fill(null),
        partialBeequip: new Array(ssSlotCount).fill(null),
        partialBeequipTokens: new Array(ssSlotCount).fill(null),
        partialLevel: new Array(ssSlotCount).fill(null),
        partialMutation: new Array(ssSlotCount).fill(null)
    };

    document.getElementById('ss-cancel').disabled = false;
    overlay.classList.remove('active');
    hiveSaved = false;
    ssImg = null;
    setMode('app', true);
}

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('ss-file-input').addEventListener('change', ssOnFileChosen);
    document.getElementById('ss-cancel').addEventListener('click', ssCancelImport);
    document.getElementById('ss-confirm').addEventListener('click', ssConfirmImport);
});
