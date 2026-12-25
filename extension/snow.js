"use strict";
(() => {
  const canvas = document.getElementById("snow");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let width, height, flakes, frame = 0, last = 0, enabled = false, density = 100, light = false;

  function resize() {
    if (!enabled) return;
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const scale = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.setTransform(scale,0,0,scale,0,0);
    const count = Math.round(Math.min(180,Math.max(26,width*height/9700))*density/100);
    flakes = Array.from({length:count}, () => {
      const depth = Math.random();
      return {
        x:Math.random()*(width+64)-32, y:Math.random()*(height+16)-8,
        r:0.6+1.55*depth*depth, speed:12+30*depth,
        phase:Math.random()*Math.PI*2, drift:0.38+0.46*Math.random(),
        alpha:0.34+0.62*depth, crystal:depth>0.92
      };
    });
    paint(0);
  }
  function paint(dt) {
    ctx.clearRect(0,0,width,height);
    ctx.fillStyle = ctx.strokeStyle = light ? "#779dd1" : "#dfedff";
    ctx.lineWidth = 1;
    ctx.lineCap = "round";
    for (const flake of flakes) {
      flake.y += flake.speed*dt;
      flake.phase += flake.drift*dt;
      if (flake.y > height+8) { flake.y = -8; flake.x = Math.random()*(width+64)-32; }
      const x = flake.x + 16*Math.sin(flake.phase) + 6*Math.sin(2.3*flake.phase);
      const y = flake.y;
      ctx.globalAlpha = flake.alpha;
      ctx.beginPath();
      if (flake.crystal) {
        for (let arm=0;arm<3;arm++) {
          const angle=arm*Math.PI/3+flake.phase*.4;
          const dx=flake.r*1.8*Math.cos(angle), dy=flake.r*1.8*Math.sin(angle);
          ctx.moveTo(x-dx,y-dy);ctx.lineTo(x+dx,y+dy);
        }
        ctx.stroke();
      } else {
        ctx.arc(x,y,flake.r,0,Math.PI*2);
        ctx.fill();
      }
    }
  }
  function tick(now) {
    if (now-last >= 1000/30-1) {
      paint(Math.min((now-last)/1000,0.1));
      last = now;
    }
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    if (!enabled || document.hidden || reduced.matches) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  window.addEventListener("resize", resize);
  document.addEventListener("visibilitychange",sync);
  reduced.addEventListener("change",sync);
  Preferences.subscribe(prefs => {
    const {snowEnabled} = prefs;
    if (enabled === snowEnabled && density === prefs.density && light === (prefs.theme === "light")) return;
    density = prefs.density;
    light = prefs.theme === "light";
    enabled = snowEnabled;
    canvas.hidden = !enabled;
    if (enabled) resize();
    else { canvas.width = canvas.height = 0; flakes = []; }
    sync();
  });
})();
