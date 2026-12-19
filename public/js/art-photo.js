/* The supplied winter illustrations sit in the same coordinate space as the collision map. */
(function () {
  const names = ['winter-crossing', 'winter-plaza', 'winter-grove'];
  const pending = new Map();
  const images = new Map();
  function load(url) {
    if (!pending.has(url)) pending.set(url, new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { images.set(url, img); resolve(img); };
      img.onerror = () => { pending.delete(url); resolve(null); };
      img.src = url;
    }));
    return pending.get(url);
  }
  const firURL = i => `/art/fir-${i % 2}.png`;
  for (let i = 0; i < 2; i++) load(firURL(i));

  async function paint(ground, photo, tile) {
    if (!photo || !names.includes(photo.name)) return;
    const img = await load(`/art/${photo.name}.webp`);
    if (!img) return;
    const W = photo.w * tile, H = photo.h * tile;
    const layer = Art.mk(W, H), ctx = layer.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, 0, 0, W, H);
    ctx.globalCompositeOperation = 'destination-out';
    function edge(x, y, w, h, toX, toY) {
      const g = ctx.createLinearGradient(x, y, toX, toY);
      g.addColorStop(0, '#000'); g.addColorStop(1, 'transparent');
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    }
    const fade = tile * 3;
    edge(0, 0, fade, H, fade, 0);
    edge(W, 0, -fade, H, W - fade, 0);
    edge(0, 0, W, fade, 0, fade);
    edge(0, H, W, -fade, 0, H - fade);
    for (const y of photo.gates) for (const x of [0, W]) {
      // Soft opening through the illustration's painted edge, revealing the playable entrance.
      ctx.save(); ctx.translate(x, y * tile); ctx.scale(15 * tile, 4.4 * tile);
      const g = ctx.createRadialGradient(0, 0, 0.34, 0, 0, 1);
      g.addColorStop(0, '#000'); g.addColorStop(0.72, '#000'); g.addColorStop(1, 'transparent');
      ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
    }
    ground.getContext('2d').drawImage(layer, photo.x * tile, photo.y * tile);
  }
  window.PhotoArt = { paint, fir: v => images.get(firURL(v || 0)) };
})();
