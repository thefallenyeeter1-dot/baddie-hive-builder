const BACKGROUNDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(n => `assets/backgrounds/bg${n}.jpg`);
const BACKGROUND_FOCUS_Y = 0.22;
let backgroundIndex = -1;
let backgroundImage = null;

function setBackground(index) {
    const img = new Image();
    img.onload = () => {
        backgroundIndex = index;
        backgroundImage = img;
        store.set('lastBackground', index);
        document.getElementById('photo-bg').style.backgroundImage = `url("${BACKGROUNDS[index]}")`;
    };
    img.src = BACKGROUNDS[index];
}

function pickBackground() {
    const last = store.get('lastBackground');
    const choices = BACKGROUNDS.map((_, i) => i).filter(i => i !== last);
    setBackground(choices[Math.floor(Math.random() * choices.length)]);
}

function drawBackgroundOnExport(pg) {
    if (!backgroundImage) return;
    const ctx = pg.drawingContext;
    const scale = Math.max(pg.width / backgroundImage.width, pg.height / backgroundImage.height);
    const w = backgroundImage.width * scale;
    const h = backgroundImage.height * scale;
    ctx.save();
    ctx.globalAlpha = 0.6;
    ctx.drawImage(backgroundImage, (pg.width - w) / 2, (pg.height - h) * BACKGROUND_FOCUS_Y, w, h);
    ctx.restore();
}

function shadeExport(pg, x, y, w, h) {
    pg.noStroke();
    pg.fill(8, 14, 28, 185);
    pg.rect(x, y, w, h, 10);
}

document.getElementById('backgroundBtn').addEventListener('click', () => setBackground((backgroundIndex + 1) % BACKGROUNDS.length));
pickBackground();
