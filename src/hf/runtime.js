// Runs INSIDE the HyperFrames page. Builds every scene from window.VIDEO and one GSAP timeline.
// Rules from HyperFrames: everything driven by the paused timeline, no wall clock, no unseeded randomness,
// no infinite repeats.
(function () {
  const V = window.VIDEO;
  const W = V.width, H = V.height, P = H > W; // P = portrait (Shorts)
  const u = Math.min(W, H) / 1080;
  const px = (n) => `${Math.round(n * u)}px`;
  const A = V.colors.accent, A2 = V.colors.accent2 || "#ff3d81";
  const root = document.getElementById("stage");
  const tl = gsap.timeline({ paused: true });

  let seed = V.seed || 7;
  const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  const el = (tag, cls, parent, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; (parent || root).appendChild(e); return e; };
  const esc = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  // *word* in the script = emphasised word
  const words = (text, parent, cls = "w") => String(text || "").split(/\s+/).filter(Boolean).map((t) => {
    const hot = /^\*.*\*[.,!?]?$/.test(t);
    const s = el("span", cls + (hot ? " hot" : ""), parent, esc(t.replace(/\*/g, "")));
    parent.appendChild(document.createTextNode(" "));
    return s;
  });
  const showFor = (node, t0, dur) => { tl.set(node, { autoAlpha: 1 }, t0); tl.set(node, { autoAlpha: 0 }, t0 + dur); };
  const total = V.duration;

  // ---------- Background: drifting glow blobs + grid + floating particles (whole video) ----------
  const bg = el("div", "bg");
  const blobs = [A, A2, V.colors.accent3 || "#7c4dff"].map((c, i) => {
    const b = el("div", "blob", bg); b.style.background = c;
    gsap.set(b, { x: (rnd() - 0.5) * W * 0.8, y: (rnd() - 0.5) * H * 0.8 });
    return b;
  });
  const legs = Math.max(2, Math.ceil(total / 9));
  blobs.forEach((b) => { for (let k = 0; k < legs; k++) tl.to(b, { x: (rnd() - 0.5) * W * 0.9, y: (rnd() - 0.5) * H * 0.9, scale: 0.7 + rnd() * 0.8, duration: total / legs, ease: "sine.inOut" }, (k * total) / legs); });
  el("div", "grid", bg);
  for (let i = 0; i < 26; i++) {
    const d = el("div", "dot", bg);
    gsap.set(d, { x: rnd() * W, y: rnd() * H, scale: 0.4 + rnd() * 1.2, opacity: 0.15 + rnd() * 0.35 });
    tl.to(d, { y: `-=${H * (0.3 + rnd() * 0.5)}`, x: `+=${(rnd() - 0.5) * 200}`, duration: total, ease: "none" }, 0);
  }

  // ---------- Look-specific background layer: today's look picks rings, stripes or swinging light beams ----------
  const kind = V.bg || "blobs";
  const layer = (css) => { const d = el("div", "", bg); d.style.cssText = "position:absolute;pointer-events:none;" + css; return d; };
  if (kind === "rings") {
    const r0 = Math.min(W, H) * 0.5, per = Math.max(3, total / 4);
    for (let i = 0; i < 5; i++) {
      const r = layer(`left:50%;top:50%;width:${r0}px;height:${r0}px;margin:-${r0 / 2}px 0 0 -${r0 / 2}px;border:${px(3)} solid ${A};border-radius:50%;opacity:0`);
      for (let t0 = (i * per) / 5; t0 < total; t0 += per) tl.fromTo(r, { scale: 0.3, opacity: 0.5 }, { scale: 3.2, opacity: 0, duration: Math.min(per, total - t0), ease: "power1.out" }, t0);
    }
  } else if (kind === "stripes") {
    const s = layer(`left:-50%;top:-50%;width:200%;height:200%;opacity:0.1;background:repeating-linear-gradient(115deg,${A2} 0 ${W * 0.04}px,transparent ${W * 0.04}px ${W * 0.12}px)`);
    tl.fromTo(s, { x: 0 }, { x: W * 0.12, duration: total, ease: "none" }, 0);
  } else if (kind === "spotlight") {
    const n = Math.max(2, Math.ceil(total / 6));
    for (let i = 0; i < 2; i++) {
      const b = layer(`left:${i ? 60 : 10}%;top:-20%;width:${W * 0.5}px;height:${H * 1.5}px;opacity:0.16;background:linear-gradient(180deg,${i ? A2 : A},transparent 80%);transform-origin:50% 0`);
      gsap.set(b, { rotation: i ? 20 : -20 });
      for (let k = 0; k < n; k++) tl.to(b, { rotation: (rnd() - 0.5) * 50, duration: total / n, ease: "sine.inOut" }, (k * total) / n);
    }
  }

  // ---------- Scene templates ----------
  const T = {};

  T.title = (s, box, t0, d) => {
    box.classList.add("c-center");
    const k = el("div", "pill", box, esc(s.kicker || V.show));
    const h = el("div", "h-xl", box); const ws = words(s.headline || s.say, h);
    const bar = el("div", "bar", box);
    tl.from(k, { y: px(-40), autoAlpha: 0, duration: 0.5, ease: "back.out(2)" }, t0 + 0.1);
    tl.from(ws, { yPercent: 110, rotateX: -70, autoAlpha: 0, duration: 0.7, stagger: 0.08, ease: "power4.out" }, t0 + 0.25);
    tl.from(bar, { scaleX: 0, duration: 0.8, ease: "expo.out" }, t0 + 0.5);
    tl.fromTo(box, { scale: 1 }, { scale: 1.05, duration: d, ease: "none" }, t0);
  };

  T.kinetic = (s, box, t0, d) => {
    box.classList.add("c-center");
    const h = el("div", "h-lg", box); const ws = words(s.text || s.say, h);
    const span = Math.min(d * 0.7, ws.length * 0.28);
    ws.forEach((w, i) => {
      const at = t0 + 0.15 + (span * i) / ws.length;
      tl.from(w, { y: px(60), scale: 0.6, autoAlpha: 0, duration: 0.35, ease: "back.out(2.5)" }, at);
      if (w.classList.contains("hot")) tl.fromTo(w, { "--hl": 0 }, { "--hl": 1, duration: 0.35, ease: "power2.out" }, at + 0.25);
    });
    tl.to(h, { letterSpacing: px(2), duration: d, ease: "none" }, t0);
  };

  T.stat = (s, box, t0, d) => {
    box.classList.add("c-center");
    const m = String(s.value || "").match(/^([^\d-]*)(-?[\d,.]+)(.*)$/);
    const ring = el("div", "ring", box, `<svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="90" class="r0"/><circle cx="100" cy="100" r="90" class="r1"/></svg>`);
    const num = el("div", "num", ring);
    const lab = el("div", "h-md", box, esc(s.label || ""));
    const ctx = el("div", "sub", box, esc(s.context || ""));
    const r1 = ring.querySelector(".r1");
    tl.from(ring, { scale: 0.3, rotate: -90, autoAlpha: 0, duration: 0.7, ease: "back.out(1.7)" }, t0 + 0.1);
    tl.fromTo(r1, { strokeDashoffset: 566 }, { strokeDashoffset: 566 * 0.12, duration: Math.min(2, d * 0.6), ease: "power3.out" }, t0 + 0.3);
    if (m) {
      const target = parseFloat(m[2].replace(/,/g, "")), dec = (m[2].split(".")[1] || "").length, comma = m[2].includes(",");
      const o = { v: 0 };
      const fmt = (v) => { let n = v.toFixed(dec); if (comma) n = Number(n).toLocaleString("en-US", { minimumFractionDigits: dec }); return m[1] + n + m[3]; };
      num.textContent = fmt(0);
      tl.to(o, { v: target, duration: Math.min(1.8, d * 0.5), ease: "power2.out", onUpdate: () => { num.textContent = fmt(o.v); } }, t0 + 0.3);
    } else num.textContent = s.value || "";
    tl.from(lab, { y: px(40), autoAlpha: 0, duration: 0.5, ease: "power3.out" }, t0 + 0.6);
    tl.from(ctx, { autoAlpha: 0, duration: 0.6 }, t0 + 1);
  };

  T.newscard = (s, box, t0, d) => {
    box.classList.add("c-center");
    const card = el("div", "card", box);
    const top = el("div", "card-top", card);
    const tag = el("span", "tag", top, esc((s.tag || "UPDATE").toUpperCase()));
    el("span", "src", top, esc(s.source || ""));
    const h = el("div", "h-md card-h", card); const ws = words(s.headline || s.say, h);
    el("div", "card-date", card, esc(V.date));
    const glare = el("div", "glare", card);
    tl.from(card, { x: px(P ? 0 : 500), y: px(P ? 400 : 0), rotateY: P ? 0 : -35, rotateX: P ? 25 : 0, autoAlpha: 0, duration: 0.8, ease: "power4.out" }, t0 + 0.05);
    tl.from(ws, { autoAlpha: 0, y: px(20), duration: 0.4, stagger: 0.04, ease: "power2.out" }, t0 + 0.45);
    tl.fromTo(glare, { xPercent: -150 }, { xPercent: 250, duration: 1.1, ease: "power2.inOut" }, t0 + 0.8);
    tl.to(tag, { opacity: 0.35, duration: 0.3, yoyo: true, repeat: Math.max(1, Math.floor(d / 0.6) * 2 - 1), ease: "none" }, t0 + 0.5);
    tl.to(card, { scale: 1.03, duration: d, ease: "none" }, t0);
  };

  T.list = (s, box, t0, d) => {
    const t = el("div", "h-md list-title", box, esc(s.title || ""));
    const ul = el("div", "list", box);
    const items = (s.items || []).slice(0, 5);
    tl.from(t, { x: px(-80), autoAlpha: 0, duration: 0.5, ease: "power3.out" }, t0 + 0.05);
    items.forEach((it, i) => {
      const row = el("div", "li", ul, `<b>${i + 1}</b><span>${esc(it)}</span>`);
      const at = t0 + 0.4 + (d * 0.75 * i) / Math.max(1, items.length);
      tl.from(row, { x: px(-120), autoAlpha: 0, duration: 0.5, ease: "back.out(1.6)" }, at);
      tl.from(row.querySelector("b"), { scale: 0, rotate: -180, duration: 0.5, ease: "back.out(2)" }, at + 0.1);
    });
  };

  T.compare = (s, box, t0, d) => {
    box.classList.add("cmp");
    const mk = (side, cls) => el("div", "side " + cls, box, `<div class="side-l">${esc(side?.label || "")}</div><div class="side-v">${esc(side?.value || "")}</div>`);
    const L = mk(s.left, "l"), vs = el("div", "vs", box, "VS"), R = mk(s.right, "r");
    tl.from(L, { [P ? "y" : "x"]: px(-600), autoAlpha: 0, duration: 0.7, ease: "power4.out" }, t0 + 0.05);
    tl.from(R, { [P ? "y" : "x"]: px(600), autoAlpha: 0, duration: 0.7, ease: "power4.out" }, t0 + 0.2);
    tl.from(vs, { scale: 0, rotate: 200, duration: 0.6, ease: "back.out(3)" }, t0 + 0.6);
    tl.to(vs, { scale: 1.15, duration: 0.4, yoyo: true, repeat: 3, ease: "sine.inOut" }, t0 + 1.3);
  };

  T.quote = (s, box, t0, d) => {
    box.classList.add("c-center");
    const q = el("div", "qmark", box, "&ldquo;");
    const t = el("div", "h-md quote", box); const ws = words(s.quote || s.say, t);
    const by = el("div", "sub", box, esc(s.by ? "— " + s.by : ""));
    tl.from(q, { scale: 3, autoAlpha: 0, duration: 0.7, ease: "expo.out" }, t0);
    tl.from(ws, { autoAlpha: 0, duration: 0.05, stagger: Math.min(0.12, (d * 0.6) / Math.max(1, ws.length)) }, t0 + 0.4);
    tl.from(by, { x: px(60), autoAlpha: 0, duration: 0.5 }, t0 + 0.4 + d * 0.5);
  };

  T.chart = (s, box, t0, d) => {
    const t = el("div", "h-md list-title", box, esc(s.title || ""));
    const bars = (s.bars || []).filter((b) => isFinite(parseFloat(b.value))).slice(0, 6);
    const max = Math.max(...bars.map((b) => parseFloat(b.value)), 1);
    const wrap = el("div", "chart", box);
    tl.from(t, { y: px(-40), autoAlpha: 0, duration: 0.5 }, t0);
    bars.forEach((b, i) => {
      const col = el("div", "col", wrap, `<div class="cv">${esc(b.value)}${esc(b.unit || "")}</div><div class="cb"></div><div class="cl">${esc(b.label)}</div>`);
      const bar = col.querySelector(".cb");
      bar.style.height = `${(parseFloat(b.value) / max) * 100}%`;
      const at = t0 + 0.3 + i * 0.18;
      tl.from(bar, { scaleY: 0, transformOrigin: "50% 100%", duration: 0.9, ease: "power3.out" }, at);
      tl.from(col.querySelector(".cv"), { y: px(30), autoAlpha: 0, duration: 0.4 }, at + 0.5);
      tl.from(col.querySelector(".cl"), { autoAlpha: 0, duration: 0.4 }, at + 0.2);
    });
  };

  T.timeline = (s, box, t0, d) => {
    const t = el("div", "h-md list-title", box, esc(s.title || ""));
    const line = el("div", "tline", box);
    const track = el("div", "track", line);
    const ev = (s.events || []).slice(0, 5);
    tl.from(t, { autoAlpha: 0, y: px(-30), duration: 0.5 }, t0);
    tl.from(track, { scaleX: P ? 1 : 0, scaleY: P ? 0 : 1, transformOrigin: "0 0", duration: Math.min(1.5, d * 0.4), ease: "power2.inOut" }, t0 + 0.2);
    ev.forEach((e, i) => {
      const n = el("div", "ev", line, `<i></i><b>${esc(e.when)}</b><span>${esc(e.what)}</span>`);
      if (P) n.style.top = `${(i / Math.max(1, ev.length - 1)) * 85}%`; else n.style.left = `${(i / Math.max(1, ev.length - 1)) * 90}%`;
      const at = t0 + 0.4 + (d * 0.7 * i) / Math.max(1, ev.length);
      tl.from(n.querySelector("i"), { scale: 0, duration: 0.4, ease: "back.out(3)" }, at);
      tl.from([n.querySelector("b"), n.querySelector("span")], { y: px(30), autoAlpha: 0, duration: 0.45, stagger: 0.08 }, at + 0.1);
    });
  };

  T.footage = (s, box, t0, d) => {
    box.classList.add("over-footage");
    const lt = el("div", "lower", box, `<span class="lt-k">${esc(s.heading || V.show)}</span><span class="lt-t">${esc(s.label || s.show || "")}</span>`);
    tl.from(lt, { clipPath: "inset(0 100% 0 0)", duration: 0.7, ease: "power4.out" }, t0 + 0.3);
    tl.from(lt.querySelector(".lt-t"), { x: px(-40), autoAlpha: 0, duration: 0.5 }, t0 + 0.6);
  };

  T.outro = (s, box, t0, d) => {
    box.classList.add("c-center");
    const h = el("div", "h-lg", box); words(s.text || "Follow for daily updates", h);
    const btn = el("div", "subbtn", box, `<span class="bell">🔔</span><span class="lbl">SUBSCRIBE</span><span class="lbl2">SUBSCRIBED</span>`);
    const cur = el("div", "cursor", box);
    const logo = el("div", "pill", box, esc(V.channel));
    tl.from(h, { y: px(60), autoAlpha: 0, duration: 0.6, ease: "power3.out" }, t0);
    tl.from(btn, { scale: 0, duration: 0.6, ease: "back.out(2)" }, t0 + 0.4);
    tl.fromTo(cur, { x: px(400), y: px(300), autoAlpha: 0 }, { x: px(40), y: px(30), autoAlpha: 1, duration: 0.8, ease: "power2.inOut" }, t0 + 0.9);
    tl.to(btn, { scale: 0.9, duration: 0.1, yoyo: true, repeat: 1 }, t0 + 1.75);
    tl.to(btn, { backgroundColor: "#333", duration: 0.1 }, t0 + 1.8);
    gsap.set(btn.querySelector(".lbl2"), { display: "none" });
    tl.set(btn.querySelector(".lbl"), { display: "none" }, t0 + 1.8);
    tl.set(btn.querySelector(".lbl2"), { display: "inline" }, t0 + 1.8);
    tl.to(btn.querySelector(".bell"), { rotate: 25, duration: 0.08, yoyo: true, repeat: 7, ease: "none" }, t0 + 1.9);
    tl.from(logo, { autoAlpha: 0, y: px(30), duration: 0.5 }, t0 + 1.2);
  };

  // ---------- Build scenes, transitions, captions ----------
  const transitions = ["wipe", "iris", "flash", "slice"];
  V.scenes.forEach((s, i) => {
    // footage: slow push-in / pull-out so it never sits still
    if (s.clip) {
      const v = document.getElementById("v-" + s.id);
      if (v) tl.fromTo(v, { scale: i % 2 ? 1.14 : 1 }, { scale: i % 2 ? 1 : 1.14, duration: s.dur, ease: "none" }, s.start);
    }
    // scenes the AI designer made live in their own sub-composition; the rest use the built-in templates
    let box = null;
    if (!s.design) {
      box = el("div", "scene t-" + s.type);
      if (s.clip) box.classList.add("has-clip");
      if (s.photo && !s.clip) {
        const ph = el("img", "photo-bg", box); ph.src = "assets/" + s.photo; box.classList.add("has-clip");
        tl.fromTo(ph, { scale: 1.02 }, { scale: 1.15, duration: s.dur, ease: "none" }, s.start);
      }
      showFor(box, s.start, s.dur);
      gsap.set(box, { autoAlpha: 0 });
      (T[s.type] || T.kinetic)(s, box, s.start, s.dur);
    }

    // my full-screen wipes clash with AI-designed scenes; only use them between two template scenes
    if (i > 0 && !s.design && !V.scenes[i - 1].design) {
      const kind = transitions[(i * 7 + V.seed) % transitions.length];
      const t = s.start;
      if (kind === "wipe") {
        const a = el("div", "tw tw-a"), b = el("div", "tw tw-b");
        const dir = i % 2 ? 1 : -1;
        tl.fromTo(a, { xPercent: -110 * dir }, { xPercent: 110 * dir, duration: 0.55, ease: "power3.inOut" }, t - 0.3);
        tl.fromTo(b, { xPercent: -110 * dir }, { xPercent: 110 * dir, duration: 0.55, ease: "power3.inOut" }, t - 0.22);
      } else if (kind === "iris") {
        const c = el("div", "tw tw-a");
        tl.fromTo(c, { clipPath: "circle(0% at 50% 50%)", autoAlpha: 1 }, { clipPath: "circle(75% at 50% 50%)", duration: 0.28, ease: "power2.in" }, t - 0.28);
        tl.to(c, { clipPath: "circle(0% at 50% 50%)", duration: 0.32, ease: "power2.out" }, t);
      } else if (kind === "flash") {
        const f = el("div", "tw tw-flash");
        tl.fromTo(f, { autoAlpha: 0 }, { autoAlpha: 0.85, duration: 0.12, yoyo: true, repeat: 1 }, t - 0.12);
        if (box) tl.from(box, { scale: 1.15, filter: "blur(12px)", duration: 0.45, ease: "power3.out" }, t);
      } else {
        for (let k = 0; k < 5; k++) {
          const sl = el("div", "tw tw-slice"); sl.style.top = `${k * 20}%`;
          tl.fromTo(sl, { xPercent: k % 2 ? 105 : -105 }, { xPercent: 0, duration: 0.22, ease: "power2.in" }, t - 0.26 + k * 0.02);
          tl.to(sl, { xPercent: k % 2 ? -105 : 105, duration: 0.25, ease: "power2.out" }, t + 0.02 + k * 0.02);
        }
      }
    }

    // captions: ~5 words at a time, current word lights up (timed by word length within the voice)
    if (V.captions && s.type !== "quote") {
      const ws = s.say.split(/\s+/).filter(Boolean);
      const weights = ws.map((w) => w.replace(/[^\w]/g, "").length + 2);
      const sum = weights.reduce((a, b) => a + b, 0);
      let tt = s.start + 0.05;
      const times = weights.map((w) => { const at = tt; tt += (w / sum) * s.voice; return at; });
      const per = P ? 4 : 6;
      for (let c = 0; c < ws.length; c += per) {
        const cap = el("div", "cap");
        const spans = ws.slice(c, c + per).map((w, k) => { const sp = el("span", "", cap, esc(w)); cap.appendChild(document.createTextNode(" ")); return [sp, times[c + k]]; });
        const start = times[c], end = c + per < ws.length ? times[c + per] : s.start + s.dur;
        gsap.set(cap, { autoAlpha: 0, xPercent: -50 });
        tl.set(cap, { autoAlpha: 1 }, start); tl.set(cap, { autoAlpha: 0 }, end);
        tl.from(cap, { y: px(20), scale: 0.92, duration: 0.18, ease: "back.out(2)" }, start);
        spans.forEach(([sp, at], k) => {
          tl.set(sp, { color: A }, at);
          const next = spans[k + 1] ? spans[k + 1][1] : end;
          tl.set(sp, { color: "#ffffff" }, next);
        });
      }
    }
  });

  // ---------- Channel chrome: logo bug, progress bar ----------
  const bug = el("div", "bug", null, `<i></i>${esc(V.channel)}`);
  tl.to(bug.querySelector("i"), { scale: 1.6, opacity: 0.3, duration: 0.8, yoyo: true, repeat: Math.max(1, Math.floor(total / 0.8)), ease: "sine.inOut" }, 0);
  if (!P) { const pb = el("div", "progress"); tl.fromTo(pb, { scaleX: 0 }, { scaleX: 1, duration: total, ease: "none" }, 0); }

  tl.set({}, {}, total);
  window.__timelines = window.__timelines || {};
  window.__timelines.main = tl;
})();
