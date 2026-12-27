/**
 * 零依賴互動式 Canvas 圖表引擎 (Charts Engine)
 * 支援深淺色主題動態同步、高解析度 DPR 與懸停提示框
 */
(function (global) {
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString("en-US");

  function getPalette() {
    const cs = getComputedStyle(document.documentElement);
    const g = (k, fb) => cs.getPropertyValue(k).trim() || fb;
    return {
      fg: g("--fg", "#f1f5f9"),
      muted: g("--muted", "#94a3b8"),
      border: g("--border", "#273449"),
      surface: g("--surface", "#111827"),
      primary: g("--primary", "#3b82f6"),
      success: g("--success", "#10b981"),
      warning: g("--warning", "#f59e0b"),
      error: g("--error", "#ef4444"),
      c: [
        g("--c1", "#3b82f6"),
        g("--c2", "#10b981"),
        g("--c3", "#f59e0b"),
        g("--c4", "#8b5cf6"),
        g("--c5", "#ec4899"),
        g("--c6", "#06b6d4"),
        g("--c7", "#64748b")
      ]
    };
  }

  function showTip(e, html) {
    const el = document.getElementById("globalTooltip");
    if (!el) return;
    el.innerHTML = html;
    el.classList.remove("hidden");
    const pad = 14;
    let x = e.clientX + pad;
    let y = e.clientY + pad;
    const rect = el.getBoundingClientRect();
    if (x + rect.width > window.innerWidth - 10) x = e.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 10) y = e.clientY - rect.height - pad;
    el.style.left = x + "px";
    el.style.top = y + "px";
  }

  function hideTip() {
    const el = document.getElementById("globalTooltip");
    if (el) el.classList.add("hidden");
  }

  function prep(id) {
    const c = document.getElementById(id);
    if (!c) return null;
    const rect = c.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const dpr = window.devicePixelRatio || 1;
    c.width = rect.width * dpr;
    c.height = rect.height * dpr;
    const ctx = c.getContext("2d");
    ctx.scale(dpr, dpr);
    return { c, ctx, w: rect.width, h: rect.height };
  }

  function drawDonut(canvasId, legendId, items, centerLabel, centerValue) {
    const p = prep(canvasId);
    if (!p) return;
    const { c, ctx, w, h } = p;
    const t = getPalette();
    const cx = w / 2, cy = h / 2;
    const rOut = Math.min(w, h) * 0.44;
    const rIn = rOut * 0.60;
    const valid = items.filter(d => d.value > 0);
    const total = valid.reduce((s, d) => s + d.value, 0) || 1;

    let ang = -Math.PI / 2;
    const slices = valid.map((d, i) => {
      const sweep = (d.value / total) * Math.PI * 2;
      const obj = { ...d, pct: (d.value / total) * 100, start: ang, end: ang + sweep, color: t.c[i % t.c.length] };
      ang += sweep;
      return obj;
    });

    slices.forEach(s => {
      ctx.beginPath();
      ctx.arc(cx, cy, rOut, s.start, s.end);
      ctx.arc(cx, cy, rIn, s.end, s.start, true);
      ctx.closePath();
      ctx.fillStyle = s.color;
      ctx.fill();
      ctx.strokeStyle = t.surface;
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    ctx.fillStyle = t.muted;
    ctx.font = "12px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(centerLabel, cx, cy - 6);
    ctx.fillStyle = t.fg;
    ctx.font = "bold 15px sans-serif";
    ctx.fillText(centerValue, cx, cy + 15);

    const leg = document.getElementById(legendId);
    if (leg) {
      leg.innerHTML = slices.map(s => `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;font-size:12px;">
          <div style="display:flex;align-items:center;gap:6px;min-width:0;">
            <span style="width:10px;height:10px;border-radius:3px;background:${s.color};flex-shrink:0;"></span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${s.label}</span>
          </div>
          <span class="tabular-nums" style="font-weight:600;flex-shrink:0;">${s.pct.toFixed(1)}%</span>
        </div>
      `).join("");
    }

    c.onmousemove = (e) => {
      const rect = c.getBoundingClientRect();
      const dx = e.clientX - rect.left - cx;
      const dy = e.clientY - rect.top - cy;
      const dist = Math.hypot(dx, dy);
      if (dist >= rIn && dist <= rOut) {
        let a = Math.atan2(dy, dx);
        if (a < -Math.PI / 2) a += Math.PI * 2;
        const hit = slices.find(s => a >= s.start && a <= s.end);
        if (hit) {
          showTip(e, `<div style="font-weight:700">${hit.label}</div><div class="tabular-nums">NT$${fmt(hit.value)} (${hit.pct.toFixed(2)}%)</div>`);
          return;
        }
      }
      hideTip();
    };
    c.onmouseleave = hideTip;
  }

  function drawHorizontalBar(canvasId, items, unitSuffix = "萬", divisor = 10000) {
    const p = prep(canvasId);
    if (!p) return;
    const { c, ctx, w, h } = p;
    const t = getPalette();
    if (!items.length) return;
    const padL = 128, padR = 70, padT = 6, padB = 10;
    const pw = Math.max(40, w - padL - padR);
    const ph = h - padT - padB;
    const maxV = Math.max(...items.map(d => d.value), 1) * 1.06;
    const rowH = ph / items.length;
    const barH = Math.min(16, rowH * 0.62);

    const boxes = [];
    items.forEach((d, i) => {
      const y = padT + i * rowH + (rowH - barH) / 2;
      const bw = Math.max(2, (d.value / maxV) * pw);
      ctx.fillStyle = t.fg;
      ctx.font = "12px sans-serif";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      const lbl = d.label.length > 13 ? d.label.slice(0, 12) + "…" : d.label;
      ctx.fillText(lbl, padL - 8, y + barH / 2);

      ctx.fillStyle = d.color || t.c[d.colorIdx ?? 0];
      ctx.beginPath();
      ctx.roundRect(padL, y, bw, barH, 3);
      ctx.fill();

      ctx.fillStyle = t.muted;
      ctx.font = "12px monospace";
      ctx.textAlign = "left";
      const valTxt = d.valueLabel || ((d.value / divisor).toFixed(divisor === 10000 ? 0 : 1) + unitSuffix);
      ctx.fillText(valTxt, padL + bw + 6, y + barH / 2);
      boxes.push({ y, h: barH, d });
    });

    c.onmousemove = (e) => {
      const rect = c.getBoundingClientRect();
      const my = e.clientY - rect.top;
      const hit = boxes.find(b => my >= b.y - 3 && my <= b.y + b.h + 3);
      if (hit) {
        showTip(e, `<div style="font-weight:700">${hit.d.label}</div>${hit.d.sub ? `<div style="color:var(--muted)">${hit.d.sub}</div>` : ""}<div class="tabular-nums">NT$${fmt(hit.d.value)}</div>`);
      } else hideTip();
    };
    c.onmouseleave = hideTip;
  }

  function drawAreaLine(canvasId, points, showMilestones = true) {
    const p = prep(canvasId);
    if (!p || !points.length) return;
    const { c, ctx, w, h } = p;
    const t = getPalette();

    const parsed = points.map(d => ({ ...d, ts: new Date(d.date).getTime() })).sort((a, b) => a.ts - b.ts);
    const minT = parsed[0].ts, maxT = parsed[parsed.length - 1].ts;
    const minV = Math.min(...parsed.map(d => d.total)) * 0.92;
    const maxV = Math.max(...parsed.map(d => d.total)) * 1.06;

    const padL = 62, padR = 18, padT = 18, padB = 28;
    const pw = w - padL - padR, ph = h - padT - padB;
    const xOf = ts => padL + ((ts - minT) / (maxT - minT || 1)) * pw;
    const yOf = v => padT + ph - ((v - minV) / (maxV - minV || 1)) * ph;

    ctx.strokeStyle = t.border;
    ctx.lineWidth = 1;
    ctx.font = "12px monospace";
    ctx.fillStyle = t.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 5; i++) {
      const v = minV + ((maxV - minV) * i) / 5;
      const y = yOf(v);
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      ctx.fillText((v / 10000).toFixed(0) + "萬", padL - 8, y);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const xTicks = Math.min(6, parsed.length);
    for (let i = 0; i < xTicks; i++) {
      const ts = minT + ((maxT - minT) * i) / (xTicks - 1 || 1);
      ctx.fillText(new Date(ts).toISOString().slice(0, 7), xOf(ts), h - padB + 8);
    }

    const grad = ctx.createLinearGradient(0, padT, 0, padT + ph);
    grad.addColorStop(0, "rgba(59, 130, 246, 0.35)");
    grad.addColorStop(1, "rgba(59, 130, 246, 0.02)");

    ctx.beginPath();
    parsed.forEach((d, i) => {
      const x = xOf(d.ts), y = yOf(d.total);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.lineTo(xOf(parsed[parsed.length - 1].ts), padT + ph);
    ctx.lineTo(xOf(parsed[0].ts), padT + ph);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    parsed.forEach((d, i) => {
      const x = xOf(d.ts), y = yOf(d.total);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = t.primary;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    if (showMilestones) {
      parsed.filter(d => d.note).forEach(d => {
        const x = xOf(d.ts), y = yOf(d.total);
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = /暫停|回撤/.test(d.note) ? t.error : t.success;
        ctx.fill();
        ctx.strokeStyle = t.surface;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });
    }

    c.onmousemove = (e) => {
      const rect = c.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      let best = parsed[0], bestDist = Infinity;
      parsed.forEach(d => {
        const dist = Math.abs(xOf(d.ts) - mx);
        if (dist < bestDist) { bestDist = dist; best = d; }
      });
      if (bestDist < 42) {
        const base = parsed[0].total || 1;
        const pct = ((best.total / base) - 1) * 100;
        showTip(e, `
          <div style="font-family:monospace;font-weight:700">${best.date}</div>
          <div class="tabular-nums" style="font-size:14px;font-weight:700;color:var(--primary)">NT$${fmt(best.total)}</div>
          <div style="color:var(--muted)">區間累計 ${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%</div>
          ${best.note ? `<div style="margin-top:4px;color:var(--success);font-weight:600">★ ${best.note}</div>` : ""}
        `);
      } else hideTip();
    };
    c.onmouseleave = hideTip;
  }

  function drawStackedBars(canvasId, labels, seriesList) {
    const p = prep(canvasId);
    if (!p || !labels.length) return;
    const { c, ctx, w, h } = p;
    const t = getPalette();

    const totals = labels.map((_, idx) => seriesList.reduce((s, ser) => s + (ser.values[idx] || 0), 0));
    const maxV = Math.max(...totals, 1) * 1.12;

    const padL = 58, padR = 14, padT = 18, padB = 28;
    const pw = w - padL - padR, ph = h - padT - padB;
    const step = pw / labels.length;
    const bw = Math.min(34, Math.max(6, step * 0.62));

    ctx.strokeStyle = t.border;
    ctx.font = "12px monospace";
    ctx.fillStyle = t.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) {
      const v = (maxV * i) / 4;
      const y = padT + ph - (v / maxV) * ph;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      ctx.fillText(maxV >= 100000 ? (v / 10000).toFixed(0) + "萬" : fmt(v), padL - 6, y);
    }

    const boxes = [];
    const labelEvery = Math.max(1, Math.ceil(labels.length / 12));
    labels.forEach((lbl, i) => {
      const cx = padL + i * step + step / 2;
      let accY = padT + ph;
      seriesList.forEach((ser, sIdx) => {
        const val = ser.values[i] || 0;
        if (val > 0) {
          const sh = (val / maxV) * ph;
          accY -= sh;
          ctx.fillStyle = ser.color || t.c[sIdx % t.c.length];
          ctx.fillRect(cx - bw / 2, accY, bw, sh);
        }
      });
      if (i % labelEvery === 0 || i === labels.length - 1) {
        ctx.fillStyle = t.fg;
        ctx.font = "11px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillText(lbl, cx, padT + ph + 8);
      }
      boxes.push({ x: cx - step / 2, w: step, i, lbl, total: totals[i] });
    });

    c.onmousemove = (e) => {
      const rect = c.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const hit = boxes.find(b => mx >= b.x && mx <= b.x + b.w);
      if (hit) {
        const rows = seriesList
          .filter(s => (s.values[hit.i] || 0) > 0)
          .map(s => `<div style="display:flex;justify-content:space-between;gap:16px;"><span>${s.name}</span><span class="tabular-nums">${fmt(s.values[hit.i])}</span></div>`)
          .join("");
        showTip(e, `<div style="font-weight:700;margin-bottom:4px;">${hit.lbl} 合計：NT$${fmt(hit.total)}</div>${rows}`);
      } else hideTip();
    };
    c.onmouseleave = hideTip;
  }

  function drawGroupedBars(canvasId, labels, seriesList) {
    const p = prep(canvasId);
    if (!p || !labels.length) return;
    const { c, ctx, w, h } = p;
    const t = getPalette();

    const maxV = Math.max(...seriesList.flatMap(s => s.values), 1) * 1.1;
    const padL = 56, padR = 12, padT = 22, padB = 28;
    const pw = w - padL - padR, ph = h - padT - padB;
    const grpW = pw / labels.length;
    const bw = Math.min(22, (grpW * 0.72) / seriesList.length);

    ctx.strokeStyle = t.border;
    ctx.font = "12px monospace";
    ctx.fillStyle = t.muted;
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= 4; i++) {
      const v = (maxV * i) / 4;
      const y = padT + ph - (v / maxV) * ph;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke();
      ctx.fillText((v / 10000).toFixed(0) + "萬", padL - 6, y);
    }

    const boxes = [];
    labels.forEach((lbl, i) => {
      const cx = padL + i * grpW + grpW / 2;
      const totalW = bw * seriesList.length + (seriesList.length - 1) * 3;
      let startX = cx - totalW / 2;
      seriesList.forEach((s, si) => {
        const val = Math.max(0, s.values[i] || 0);
        const bh = (val / maxV) * ph;
        ctx.fillStyle = s.color || t.c[si % t.c.length];
        ctx.beginPath();
        ctx.roundRect(startX, padT + ph - bh, bw, bh, [3, 3, 0, 0]);
        ctx.fill();
        startX += bw + 3;
      });
      ctx.fillStyle = t.fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(lbl, cx, padT + ph + 8);
      boxes.push({ x: cx - grpW / 2, w: grpW, i, lbl });
    });

    // Inline legend
    let lx = padL;
    ctx.font = "12px sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    seriesList.forEach((s, si) => {
      ctx.fillStyle = s.color || t.c[si % t.c.length];
      ctx.fillRect(lx, 4, 10, 10);
      ctx.fillStyle = t.muted;
      ctx.fillText(s.name, lx + 14, 9);
      lx += 90;
    });

    c.onmousemove = (e) => {
      const rect = c.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const hit = boxes.find(b => mx >= b.x && mx <= b.x + b.w);
      if (hit) {
        const rows = seriesList.map(s => `<div class="tabular-nums">${s.name}：NT$${fmt(s.values[hit.i])}</div>`).join("");
        showTip(e, `<div style="font-weight:700">${hit.lbl}</div>${rows}`);
      } else hideTip();
    };
    c.onmouseleave = hideTip;
  }

  global.Charts = {
    getPalette,
    drawDonut,
    drawHorizontalBar,
    drawAreaLine,
    drawStackedBars,
    drawGroupedBars,
    hideTip
  };
})(window);
