// Project a rippling spherical shell, then add moving ribbons and point highlights.
export function animate(canvas, enabled) {
  const c = canvas.getContext("2d"),
    reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const TAU = Math.PI * 2,
    sin = Math.sin,
    cos = Math.cos;
  const n = canvas.width / 440;
  c.scale(n, n);
  c.translate(220, 170);
  let seed = 5942;
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const dust = Array.from({ length: 620 }, () => [
    rand() * TAU,
    93 + rand() ** 2 * 125,
    rand() ** 2 * 1.15,
  ]);
  const palette = ["#58c9ff", "#638aff", "#956cff", "#d383ff"];
  function gradient(x, y, r, colors) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    colors.forEach((col, i) => g.addColorStop(i / (colors.length - 1), col));
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  function paint(t) {
    c.clearRect(-220, -170, 440, 340);
    c.globalCompositeOperation = "lighter";
    gradient(-46, -17, 163, ["#184fc958", "#164cd324", "#1159fa00"]);
    gradient(50, 22, 160, ["#6312ec6e", "#6e24fd24", "#773cff00"]);
    gradient(0, 0, 113, [
      "#03011500",
      "#17054e2a",
      "#21127b4d",
      "#4838e187",
      "#4f5aff00",
    ]);
    const g = c.createLinearGradient(-103, -21, 103, 43);
    palette.forEach((col, i) => g.addColorStop(i / 3, col));
    c.fillStyle = c.strokeStyle = g;
    for (let [u, r, size] of dust) {
      c.globalAlpha = 0.23 + 0.21 * sin(u * 29 + t);
      c.beginPath();
      c.arc(
        r * cos(u + t * 0.018),
        r * 0.78 * sin(u + t * 0.018),
        size,
        0,
        TAU,
      );
      c.fill();
    }
    c.save();
    c.rotate(-0.25);
    for (let band = 0; band < 3; band++) {
      for (let i = 0; i <= 68; i++) {
        const v = i / 68,
          b = band * 2.094,
          p = t * 0.46 + b,
          lat = (v - 0.5) * 1.55;
        c.beginPath();
        for (let j = 0; j <= 240; j++) {
          const a = (j / 240) * TAU;
          const angle =
            lat +
            0.44 * sin(a * 2 + p + v * 2.3) +
            0.21 * cos(3 * a - p + lat) +
            0.08 * sin(a * 4 + b + t);
          const radius =
            99 + 4 * sin(a * 3 + lat * 5 + t) + 3 * cos(a * 5 + lat * 3 + p);
          const x = radius * cos(angle) * cos(a),
            z = radius * cos(angle) * sin(a),
            y = radius * sin(angle);
          const tilt = band === 0 ? 0.41 : band === 1 ? -0.72 : 1.17;
          c.lineTo(x, y * cos(tilt) - z * sin(tilt));
        }
        c.globalAlpha =
          (0.028 + 0.075 * (0.5 + 0.5 * cos(v * TAU))) * (i % 9 === 0 ? 2 : 1);
        c.lineWidth = i % 9 === 0 ? 1.1 : 0.72;
        c.stroke();
      }
    }
    for (let i = 0; i < 10500; i++) {
      const v = Math.acos(1 - (2 * (i + 0.5)) / 10500),
        u = i * 2.39996 + t * 0.13;
      const r = 99 + 4 * sin(u * 3 + v * 5 + t) + 3 * sin(u * 5 - v * 2 + t);
      const x = cos(u) * sin(v),
        y = cos(v),
        z = sin(u) * sin(v);
      const d = sin(y * 10 + sin(x * 5 + t) * 2 + z * 2 + t);
      c.globalAlpha = 0.12 + 0.64 * (0.5 + 0.5 * d) ** 4;
      const a = (i % 7 === 0 ? 1.38 : 0.85) * (1.2 - z * 0.24);
      c.fillRect(x * r, y * r, a, a);
    }
    c.restore();
    c.globalAlpha = 1;
    gradient(-66, -49, 53, ["#47c5ff55", "#0d9dff00"]);
    gradient(65, 48, 60, ["#e255ff50", "#9126ff00"]);
  }
  let frame,
    last = -100,
    t = 0;
  function loop(ms) {
    if (!canvas.isConnected) return;
    if (!document.hidden && ms - last > 48) {
      t +=
        Math.min(90, ms - last) *
        0.001 *
        ({ thinking: 2.7, listening: 2, responding: 1.6, processing: 2 }[
          canvas.dataset.state
        ] || 0.55);
      if ((!reduced.matches && enabled) || last < 0) paint(t);
      last = ms;
    }
    if (enabled && !reduced.matches && !document.hidden)
      frame = requestAnimationFrame(loop);
  }
  const resume = () => {
    cancelAnimationFrame(frame);
    if (canvas.isConnected && !document.hidden && !reduced.matches && enabled)
      loop(performance.now());
  };
  if (enabled) {
    const observer = new MutationObserver(() => {
      if (!canvas.isConnected) {
        observer.disconnect();
        document.removeEventListener("visibilitychange", resume);
        reduced.removeEventListener("change", resume);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("visibilitychange", resume);
    reduced.addEventListener("change", resume);
  }
  loop(0);
}
