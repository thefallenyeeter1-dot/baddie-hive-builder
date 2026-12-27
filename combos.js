const COMBO_MUTATIONS = {
    AT:  { label: 'Attack',             color: '#ea3b36' },
    CAM: { label: 'Convert Rate',       color: '#f9c640' },
    GA:  { label: 'Gather Amount',      color: '#cafa7c' },
    EN:  { label: 'Energy',             color: '#c9a56e' },
    BAR: { label: 'Ability Rate',       color: '#b9a5f0' },
    CC:  { label: 'Critical Chance',    color: '#46d170' },
    BMS: { label: 'Movespeed',          color: '#4fb8f2' },
    IC:  { label: 'Instant Conversion', color: '#f5fe1d' },
};
const COMBO_TINTS = { Colorless: '#1d303c', Red: '#f44938', Blue: '#3a8fd2' };
const COMBO_EDGES = [[1, -1], [0, -2], [-1, -1], [-1, 1], [0, 2], [1, 1]];
const COMBO_COLS = 5;
const COMBO_ROWS = 10;
const COMBO_SLOT_FIELDS = ['slots', 'level', 'mutation', 'beequip', 'beequipTokens', 'partialBee', 'partialBeequip', 'partialBeequipTokens', 'partialLevel', 'partialMutation'];

let comboPlacing = null;
let comboPreview = null;
let showComboOutlines = true;
let comboState = { key: null, active: [], near: [], best: [] };
const comboSprites = {};
const comboCards = [];

const comboRise = (c, r) => 2 * r + (c % 2 === 0 ? 1 : 0);
const comboSlotCell = i => [i % COMBO_COLS + 1, Math.floor(i / COMBO_COLS) + 1];

const COMBO_SPOTS = COMBOS.map(combo => {
    const [c0, r0] = combo.cells[0];
    const spots = [];
    for (let i = 0; i < COMBO_COLS * COMBO_ROWS; i++) {
        const [c, r] = comboSlotCell(i);
        const dc = c - c0;
        const dRise = comboRise(c, r) - comboRise(c0, r0);
        const spot = combo.cells.map(([x, y]) => {
            const col = x + dc;
            const row = (comboRise(x, y) + dRise - (col % 2 === 0 ? 1 : 0)) / 2;
            const inside = col >= 1 && col <= COMBO_COLS && row >= 1 && row <= COMBO_ROWS;
            return inside ? (row - 1) * COMBO_COLS + col - 1 : -1;
        });
        if (!spot.includes(-1)) spots.push(spot);
    }
    return spots;
});

function comboCellOk(h, slot, combo, cellIndex) {
    const need = combo.cells[cellIndex][2];
    const have = h.slots[slot];
    if (!have || have.toUpperCase() !== need.toUpperCase()) return false;
    if (need === need.toLowerCase() && have !== have.toLowerCase()) return false;
    return !combo.mutation || (h.mutation[slot] || '').toUpperCase() === combo.mutation;
}

function comboSpotsFor(index, size) {
    return COMBO_SPOTS[index].filter(spot => spot.every(s => s < size));
}

function findActiveCombos(h) {
    const options = [];
    COMBOS.forEach((combo, index) => {
        const spots = comboSpotsFor(index, h.slots.length)
            .filter(spot => spot.every((slot, k) => comboCellOk(h, slot, combo, k)));
        if (spots.length) options.push({ index, spots });
    });
    options.sort((a, b) => a.spots.length - b.spots.length || a.index - b.index);

    let best = [];
    let steps = 0;
    const used = new Set();
    const chosen = [];
    (function search(at) {
        if (chosen.length > best.length) best = chosen.slice();
        if (at === options.length || chosen.length + options.length - at <= best.length || ++steps > 20000) return;
        for (const spot of options[at].spots) {
            if (spot.some(s => used.has(s))) continue;
            spot.forEach(s => used.add(s));
            chosen.push({ index: options[at].index, spot });
            search(at + 1);
            chosen.pop();
            spot.forEach(s => used.delete(s));
        }
        search(at + 1);
    })(0);
    return best.sort((a, b) => a.index - b.index);
}

function bestComboSpot(h, index, active) {
    const combo = COMBOS[index];
    const owner = new Map();
    active.forEach((entry, k) => { if (entry.index !== index) entry.spot.forEach(s => owner.set(s, k)); });
    let best = null;
    for (const spot of comboSpotsFor(index, h.slots.length)) {
        const missing = [];
        const broken = new Set();
        let cost = 0;
        spot.forEach((slot, k) => {
            if (comboCellOk(h, slot, combo, k)) {
                if (owner.has(slot)) broken.add(owner.get(slot));
                return;
            }
            missing.push(k);
            const have = h.slots[slot].toUpperCase();
            cost += have === combo.cells[k][2].toUpperCase() ? 1 : have === 'U' ? 2 : 4;
            if (owner.has(slot)) broken.add(owner.get(slot));
        });
        cost += broken.size * 40;
        if (!best || cost < best.cost) best = { index, spot, missing, cost, breaks: broken.size };
    }
    return best;
}

function currentCombos() {
    const key = hive.slots.join(',') + '|' + hive.mutation.join(',');
    if (comboState.key === key) return comboState;
    const active = findActiveCombos(hive);
    const activeIds = new Set(active.map(a => a.index));
    const best = COMBOS.map((_, i) => bestComboSpot(hive, i, active));
    const near = best
        .filter(b => b && !activeIds.has(b.index) && !b.breaks && b.missing.length <= Math.floor(COMBOS[b.index].cells.length / 2))
        .sort((a, b) => a.missing.length - b.missing.length || a.cost - b.cost);
    comboState = { key, active, near, best };
    comboPreview = null;
    renderComboSidebar();
    updateComboCards();
    return comboState;
}

function comboBeeName(code) {
    return BEE_INFO[code.toUpperCase()].name.replace(/ Bee$/, '');
}

function comboNeeds(entry) {
    const combo = COMBOS[entry.index];
    return entry.missing.map(k => {
        const code = combo.cells[k][2];
        return (code === code.toLowerCase() ? 'Gifted ' : '') + comboBeeName(code);
    }).join(', ');
}

function swapComboSlots(a, b) {
    for (const field of COMBO_SLOT_FIELDS) {
        [hive[field][a], hive[field][b]] = [hive[field][b], hive[field][a]];
    }
}

function applyCombo(index, spot) {
    saveUndoState();
    const combo = COMBOS[index];
    const size = hive.slots.length;
    for (const field of COMBO_SLOT_FIELDS) {
        if (!hive[field]) hive[field] = [];
        while (hive[field].length < size) hive[field].push(field === 'level' ? 0 : null);
    }
    spot.forEach((slot, k) => {
        const need = combo.cells[k][2];
        const code = need.toUpperCase();
        if (BEE_INFO[code].rarity === 'Event') {
            const other = hive.slots.findIndex((s, i) => i !== slot && s.toUpperCase() === code);
            if (other !== -1 && hive.slots[slot].toUpperCase() !== code) swapComboSlots(slot, other);
        }
        const same = hive.slots[slot].toUpperCase() === code;
        const wasGifted = same && hive.slots[slot] === hive.slots[slot].toLowerCase();
        const beGifted = need !== code || (same ? wasGifted : gifted.checked());
        hive.slots[slot] = beGifted ? code.toLowerCase() : code;
        if (combo.mutation) hive.mutation[slot] = combo.mutation;
        if (!same) {
            for (const field of COMBO_SLOT_FIELDS.slice(5)) hive[field][slot] = null;
        }
    });
    selected = [];
    hexes = hexesNormal.slice();
    if (typeof updateParticles === 'function') updateParticles(hive);
}

function setComboPlacing(index) {
    comboPlacing = comboPlacing === index ? null : index;
    const hint = document.getElementById('combo-hint');
    hint.textContent = comboPlacing === null ? '' : `Placing ${COMBOS[comboPlacing].name}: click the hive, or Esc to cancel`;
    hint.classList.toggle('on', comboPlacing !== null);
    document.querySelector('#app .canvasContainer').classList.toggle('placing', comboPlacing !== null);
    comboCards.forEach((card, i) => {
        card.place.textContent = i === comboPlacing ? 'Cancel' : 'Place';
        card.el.classList.toggle('placing', i === comboPlacing);
    });
}

function comboSpotAtMouse() {
    if (comboPlacing === null || mouseX < 0 || mouseY < 0 || mouseX > width || mouseY > height) return null;
    let best = null;
    let bestDist = Infinity;
    for (const spot of comboSpotsFor(comboPlacing, hive.slots.length)) {
        const x = spot.reduce((t, s) => t + hexes[s].x, 0) / spot.length;
        const y = spot.reduce((t, s) => t + hexes[s].y, 0) / spot.length;
        const d = dist(mouseX, mouseY, x, y);
        if (d < bestDist) { bestDist = d; best = spot; }
    }
    return best;
}

function handleComboClick(event) {
    if (comboPlacing === null || !event || event.target !== cnv.elt) return false;
    const spot = comboSpotAtMouse();
    if (spot) {
        applyCombo(comboPlacing, spot);
        setComboPlacing(comboPlacing);
    }
    return true;
}

function comboOutlinePath(ctx, points, radius) {
    const byPlace = new Set(points.map(p => `${p.c},${p.rise}`));
    ctx.beginPath();
    for (const p of points) {
        COMBO_EDGES.forEach(([dc, dRise], k) => {
            if (byPlace.has(`${p.c + dc},${p.rise + dRise}`)) return;
            const a = k * Math.PI / 3;
            const b = a + Math.PI / 3;
            ctx.moveTo(p.x + Math.cos(a) * radius, p.y + Math.sin(a) * radius);
            ctx.lineTo(p.x + Math.cos(b) * radius, p.y + Math.sin(b) * radius);
        });
    }
}

function strokeComboOutline(ctx, points, radius, colour, thickness, dash) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.setLineDash(dash || []);
    comboOutlinePath(ctx, points, radius);
    ctx.strokeStyle = '#050722';
    ctx.lineWidth = thickness + 3;
    ctx.stroke();
    ctx.strokeStyle = colour;
    ctx.lineWidth = thickness;
    ctx.stroke();
    ctx.restore();
}

function comboHexPoints(spot) {
    return spot.map(s => {
        const [c, r] = comboSlotCell(s);
        return { c, rise: comboRise(c, r), x: hexes[s].x, y: hexes[s].y };
    });
}

function drawComboOverlay() {
    const { active } = currentCombos();
    if (hexes.length < hive.slots.length) return;
    if (showComboOutlines) {
        for (const { index, spot } of active) {
            strokeComboOutline(drawingContext, comboHexPoints(spot), 28, COMBOS[index].color, 4);
        }
    }
    let ghost = comboPlacing === null ? comboPreview : null;
    if (comboPlacing !== null) {
        const spot = comboSpotAtMouse();
        if (spot) ghost = { index: comboPlacing, spot };
    }
    if (!ghost) return;
    const combo = COMBOS[ghost.index];
    ghost.spot.forEach((slot, k) => {
        drawComboBee(drawingContext, hexes[slot].x, hexes[slot].y, 28, combo.cells[k][2], 0.88);
    });
    strokeComboOutline(drawingContext, comboHexPoints(ghost.spot), 28, combo.color, 4, [9, 7]);
}

function comboSprite(code) {
    if (!comboSprites[code]) {
        const source = bee_imgs[`bee_${code}`].canvas;
        const size = 96;
        const c = document.createElement('canvas');
        c.width = c.height = size;
        const ctx = c.getContext('2d');
        ctx.drawImage(source, 0, 0, size, size);
        if (code !== 'LO' && code !== 'CA') {
            ctx.globalCompositeOperation = 'multiply';
            ctx.fillStyle = COMBO_TINTS[BEE_INFO[code].color];
            ctx.fillRect(0, 0, size, size);
            ctx.globalCompositeOperation = 'destination-in';
            ctx.drawImage(source, 0, 0, size, size);
        }
        comboSprites[code] = c;
    }
    return comboSprites[code];
}

function drawComboBee(ctx, x, y, radius, need, alpha = 1) {
    const code = need.toUpperCase();
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) ctx.lineTo(x + Math.cos(k * Math.PI / 3) * radius, y + Math.sin(k * Math.PI / 3) * radius);
    ctx.closePath();
    ctx.fillStyle = RARITY_COLORS[BEE_INFO[code].rarity];
    ctx.fill();
    ctx.strokeStyle = '#0C1626';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
    const s = radius * 1.26;
    ctx.drawImage(comboSprite(code), x - s / 2, y - s / 2, s, s);
    if (need !== code) {
        const sx = x + radius * 0.52;
        const sy = y - radius * 0.5;
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
            const a = -Math.PI / 2 + k * Math.PI / 5;
            const r = radius * (k % 2 ? 0.17 : 0.36);
            ctx.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
        }
        ctx.closePath();
        ctx.fillStyle = '#ffe94a';
        ctx.strokeStyle = '#3a2a00';
        ctx.lineWidth = Math.max(1, radius * 0.07);
        ctx.stroke();
        ctx.fill();
    }
    ctx.restore();
}

function comboThumb(combo, box) {
    const c = document.createElement('canvas');
    const scale = 2;
    c.width = c.height = box * scale;
    c.className = 'combo-thumb';
    c.setAttribute('role', 'img');
    c.setAttribute('aria-label', combo.cells.map(cell => (cell[2] === cell[2].toLowerCase() ? 'Gifted ' : '') + comboBeeName(cell[2])).join(', '));
    const ctx = c.getContext('2d');
    ctx.scale(scale, scale);
    const raw = combo.cells.map(([x, y, need]) => ({ c: x, rise: comboRise(x, y), need, ux: x * 1.5, uy: -comboRise(x, y) * Math.sqrt(3) / 2 }));
    const xs = raw.map(p => p.ux);
    const ys = raw.map(p => p.uy);
    const w = Math.max(...xs) - Math.min(...xs) + 2;
    const h = Math.max(...ys) - Math.min(...ys) + Math.sqrt(3);
    const radius = Math.min((box - 8) / w, (box - 8) / h, 19);
    const mx = (Math.max(...xs) + Math.min(...xs)) / 2;
    const my = (Math.max(...ys) + Math.min(...ys)) / 2;
    raw.forEach(p => { p.x = box / 2 + (p.ux - mx) * radius; p.y = box / 2 + (p.uy - my) * radius; });
    raw.forEach(p => drawComboBee(ctx, p.x, p.y, radius, p.need));
    strokeComboOutline(ctx, raw, radius, combo.color, 2.5);
    return c;
}

function comboEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
}

function autoPlaceCombo(index) {
    const best = currentCombos().best[index];
    if (!best) return;
    if (comboPlacing !== null) setComboPlacing(comboPlacing);
    applyCombo(index, best.spot);
}

function hoverComboPreview(el, index) {
    const on = () => {
        const { active, best } = currentCombos();
        const isActive = active.some(a => a.index === index);
        comboPreview = isActive || !best[index] ? null : { index, spot: best[index].spot };
    };
    el.addEventListener('mouseenter', on);
    el.addEventListener('mouseleave', () => { comboPreview = null; });
}

function buildComboCards() {
    const list = document.getElementById('combo-list');
    COMBOS.forEach((combo, index) => {
        const el = comboEl('article', 'combo-card');
        el.appendChild(comboThumb(combo, 92));
        const body = comboEl('div', 'combo-body');
        const title = comboEl('h3', '', combo.name);
        title.style.color = combo.color;
        body.appendChild(title);

        const giftedCells = combo.cells.filter(c => c[2] === c[2].toLowerCase()).length;
        if (giftedCells || combo.mutation) {
            const tags = comboEl('p', 'combo-tags');
            if (giftedCells) tags.appendChild(comboEl('span', 'combo-gifted', giftedCells === combo.cells.length ? '★ All gifted' : `★ ${giftedCells} gifted`));
            if (combo.mutation) {
                const tag = comboEl('span', '', COMBO_MUTATIONS[combo.mutation].label);
                tag.style.color = COMBO_MUTATIONS[combo.mutation].color;
                tags.appendChild(tag);
            }
            body.appendChild(tags);
        }
        const bonus = comboEl('ul', 'combo-bonus');
        combo.bonus.forEach(line => bonus.appendChild(comboEl('li', '', line)));
        body.appendChild(bonus);
        body.appendChild(comboEl('p', 'combo-reward', `Reward: ${combo.reward}`));

        const actions = comboEl('div', 'combo-actions');
        const place = comboEl('button', '', 'Place');
        place.title = 'Choose where it goes on the hive';
        place.addEventListener('click', () => setComboPlacing(index));
        const auto = comboEl('button', '', 'Best spot');
        auto.title = 'Put it where it replaces the fewest bees';
        auto.addEventListener('click', () => autoPlaceCombo(index));
        const status = comboEl('span', 'combo-status');
        actions.append(place, auto, status);
        body.appendChild(actions);
        el.appendChild(body);
        hoverComboPreview(auto, index);
        list.appendChild(el);

        const bees = combo.cells.map(c => (c[2] === c[2].toLowerCase() ? 'gifted ' : '') + comboBeeName(c[2])).join(' ');
        const mutation = combo.mutation ? COMBO_MUTATIONS[combo.mutation].label : '';
        comboCards.push({ el, place, auto, status, text: [combo.name, bees, mutation, combo.bonus.join(' '), combo.reward].join(' ').toLowerCase() });
    });
}

function updateComboCards() {
    if (!comboCards.length) return;
    const activeIds = new Set(comboState.active.map(a => a.index));
    comboCards.forEach((card, i) => {
        const best = comboState.best[i];
        const total = COMBOS[i].cells.length;
        const on = activeIds.has(i);
        card.el.classList.toggle('active', on);
        card.auto.disabled = on || !best;
        card.place.disabled = !best;
        const have = best ? total - best.missing.length : 0;
        card.status.textContent = on ? 'Active' : have ? `${have}/${total}` : '';
    });
    filterCombos();
}

function filterCombos() {
    const words = document.getElementById('combo-search').value.toLowerCase().split(/\s+/).filter(Boolean);
    const mutation = document.getElementById('combo-mutation').value;
    const show = document.getElementById('combo-show').value;
    const activeIds = new Set(comboState.active.map(a => a.index));
    const nearIds = new Set(comboState.near.map(a => a.index));
    let shown = 0;
    comboCards.forEach((card, i) => {
        const combo = COMBOS[i];
        const needsGifted = combo.cells.some(c => c[2] === c[2].toLowerCase());
        const ok = words.every(w => card.text.includes(w))
            && (mutation === 'any' || (mutation === 'none' ? !combo.mutation : combo.mutation === mutation))
            && (show === 'all' || (show === 'active' && activeIds.has(i)) || (show === 'near' && nearIds.has(i))
                || (show === 'gifted' && needsGifted) || (show === 'ungifted' && !needsGifted));
        card.el.hidden = !ok;
        if (ok) shown++;
    });
    document.getElementById('combo-count').textContent = `${shown} / ${COMBOS.length}`;
    document.getElementById('combo-empty').hidden = shown > 0;
}

function totalComboBonuses(active) {
    const sums = new Map();
    const others = [];
    active.forEach(({ index }) => COMBOS[index].bonus.forEach(line => {
        const m = /^([+-])(\d+(?:\.\d+)?)(%?) (.+)$/.exec(line);
        if (!m || /\b(chance|lobs?|when|per)\b/i.test(m[4])) { others.push(line); return; }
        const key = m[3] + m[4];
        const entry = sums.get(key) || { value: 0, unit: m[3], stat: m[4] };
        entry.value += Number(m[1] + m[2]);
        sums.set(key, entry);
    }));
    return [...sums.values()].map(e => `${e.value < 0 ? '' : '+'}${e.value}${e.unit} ${e.stat}`).concat(others);
}

function comboSideRow(entry, note) {
    const row = comboEl('li', 'combo-row');
    const mini = comboThumb(COMBOS[entry.index], 52);
    mini.classList.add('combo-mini');
    const text = comboEl('div');
    const name = comboEl('button', 'combo-link', COMBOS[entry.index].name);
    name.addEventListener('click', () => {
        document.getElementById('combo-search').value = COMBOS[entry.index].name;
        document.getElementById('combo-mutation').value = 'any';
        document.getElementById('combo-show').value = 'all';
        filterCombos();
        document.getElementById('combo-list').scrollTop = 0;
    });
    text.append(name, comboEl('small', '', note));
    row.append(mini, text);
    return row;
}

function renderComboSidebar() {
    const { active, near } = comboState;
    document.getElementById('view-combos').textContent = active.length ? `Hive combos (${active.length} active)` : 'Hive combos';
    document.getElementById('combo-active-title').textContent = `Active (${active.length})`;

    const activeList = document.getElementById('combo-active');
    activeList.replaceChildren(...active.map(a => comboSideRow(a, COMBOS[a.index].bonus.join(' / '))));
    if (!active.length) activeList.appendChild(comboEl('li', 'combo-none', 'None yet. Place a combo, or add bees and matches light up on the hive.'));

    const totals = totalComboBonuses(active);
    document.getElementById('combo-totals-wrap').hidden = !active.length;
    document.getElementById('combo-totals').replaceChildren(...totals.map(t => comboEl('li', '', t)));

    const nearList = document.getElementById('combo-near');
    document.getElementById('combo-near-wrap').hidden = !near.length;
    nearList.replaceChildren(...near.slice(0, 12).map(n => {
        const mutation = COMBOS[n.index].mutation;
        const row = comboSideRow(n, `Needs ${comboNeeds(n)}${mutation ? ` with ${COMBO_MUTATIONS[mutation].label}` : ''}`);
        const add = comboEl('button', 'combo-add', 'Finish');
        add.addEventListener('click', () => autoPlaceCombo(n.index));
        hoverComboPreview(row, n.index);
        row.appendChild(add);
        return row;
    }));
}

function showBuilderView(view) {
    const combos = view === 'combos';
    document.getElementById('comboPanel').hidden = !combos;
    document.querySelector('.beePanel').hidden = combos;
    document.getElementById('view-combos').setAttribute('aria-pressed', combos);
    document.getElementById('view-bees').setAttribute('aria-pressed', !combos);
    if (!combos && comboPlacing !== null) setComboPlacing(comboPlacing);
}

function layoutExportCombos() {
    const { active } = currentCombos();
    if (!active.length) return { width: 0, height: 0, rows: [] };
    const measure = createGraphics(10, 10);
    measure.textFont(fnt);
    measure.textSize(10);
    let y = 20;
    const rows = active.map(({ index }) => {
        const combo = COMBOS[index];
        const lines = combo.bonus.flatMap(line => {
            const wrapped = [];
            for (const word of line.split(' ')) {
                const last = wrapped.length - 1;
                if (last >= 0 && measure.textWidth(`${wrapped[last]} ${word}`) <= 175) wrapped[last] += ` ${word}`;
                else wrapped.push(word);
            }
            return wrapped;
        });
        const row = { combo, lines, y };
        y += Math.max(72, 18 + lines.length * 13) + 10;
        return row;
    });
    measure.remove();
    return { width: 275, height: y, rows };
}

function drawCombosOnExport(pg, left, top, { rows }) {
    if (!rows.length) return;
    const x = left + 10;
    pg.textAlign(LEFT, TOP);
    pg.textSize(10);
    pg.noStroke();
    pg.fill('#5cc4d0');
    pg.text('HIVE COMBOS', x, top);
    pg.stroke('#5cc4d0');
    pg.strokeWeight(0.5);
    pg.line(x, top + 13, x + 255, top + 13);
    pg.noStroke();
    for (const { combo, lines, y } of rows) {
        pg.drawingContext.drawImage(comboThumb(combo, 72), x, top + y, 72, 72);
        pg.textSize(12);
        pg.fill(combo.color);
        pg.text(combo.name, x + 82, top + y);
        pg.textSize(10);
        pg.fill('#C3E6EB');
        lines.forEach((line, i) => pg.text(line, x + 82, top + y + 18 + i * 13));
    }
}

function initCombos() {
    const mutationSelect = document.getElementById('combo-mutation');
    for (const [code, { label }] of Object.entries(COMBO_MUTATIONS)) {
        const option = comboEl('option', '', label);
        option.value = code;
        mutationSelect.appendChild(option);
    }
    buildComboCards();
    document.getElementById('combo-search').addEventListener('input', filterCombos);
    mutationSelect.addEventListener('change', filterCombos);
    document.getElementById('combo-show').addEventListener('change', filterCombos);
    document.getElementById('view-bees').addEventListener('click', () => showBuilderView('bees'));
    document.getElementById('view-combos').addEventListener('click', () => showBuilderView('combos'));
    document.getElementById('toggleOutlines').addEventListener('click', e => {
        showComboOutlines = !showComboOutlines;
        e.currentTarget.textContent = showComboOutlines ? 'Hide outlines' : 'Show outlines';
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && comboPlacing !== null) setComboPlacing(comboPlacing);
    });
    filterCombos();
}
