/* ============================================================
   WollyDev24 — Material 3 Expressive shared runtime
   Automatic GitHub avatar OKLCH theming, blobs + stars,
   smooth vertical/horizontal wavy scrollbar, and scroll reveal
   ============================================================ */
(function () {
  'use strict';

  var TOKEN_ALIASES = {
    '--md-sys-color-surface': ['--surface', '--background'],
    '--md-sys-color-surface-container-lowest': ['--surface-container-lowest'],
    '--md-sys-color-surface-container-low': ['--surface-container-low'],
    '--md-sys-color-surface-container': ['--surface-container'],
    '--md-sys-color-surface-container-high': ['--surface-container-high'],
    '--md-sys-color-surface-container-highest': ['--surface-container-highest'],
    '--md-sys-color-on-surface': ['--on-surface'],
    '--md-sys-color-on-surface-variant': ['--on-surface-variant'],
    '--md-sys-color-outline': ['--outline'],
    '--md-sys-color-outline-variant': ['--outline-variant', '--surface-variant'],
    '--md-sys-color-primary': ['--primary'],
    '--md-sys-color-on-primary': ['--on-primary'],
    '--md-sys-color-primary-container': ['--primary-container'],
    '--md-sys-color-on-primary-container': ['--on-primary-container'],
    '--md-sys-color-secondary': ['--secondary'],
    '--md-sys-color-on-secondary': ['--on-secondary'],
    '--md-sys-color-secondary-container': ['--secondary-container'],
    '--md-sys-color-on-secondary-container': ['--on-secondary-container'],
    '--md-sys-color-tertiary': ['--tertiary'],
    '--md-sys-color-on-tertiary': ['--on-tertiary'],
    '--md-sys-color-tertiary-container': ['--tertiary-container'],
    '--md-sys-color-on-tertiary-container': ['--on-tertiary-container']
  };

  var TOKEN_KEYS = Object.keys(TOKEN_ALIASES);
  var rootEl = document.documentElement;
  var rootStyle = rootEl.style;

  rootEl.classList.remove('light-mode');
  if (document.body) document.body.classList.remove('light-mode');

  function applyTokens(tokens) {
    if (!tokens || typeof tokens !== 'object') return;
    TOKEN_KEYS.forEach(function (key) {
      var val = tokens[key];
      if (typeof val !== 'string') return;
      rootStyle.setProperty(key, val);
      TOKEN_ALIASES[key].forEach(function (alias) {
        rootStyle.setProperty(alias, val);
      });
    });
  }

  /* ── Restore Cached GitHub Avatar Palette Immediately ───────── */
  try {
    var cachedRaw = localStorage.getItem('wolly-m3e-avatar-palette');
    if (cachedRaw) {
      var cached = JSON.parse(cachedRaw);
      if (cached && typeof cached['--md-sys-color-primary'] === 'string') {
        applyTokens(cached);
      }
    }
  } catch (e) {}

  /* ── OKLCH Extraction & M3 Dark Token Generator ─────────────── */
  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function srgbToLinear(c) {
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function linearToSrgb(c) {
    var clamped = clamp(c, 0, 1);
    return clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  }

  function rgbToOklch(r255, g255, b255) {
    var r = srgbToLinear(r255 / 255);
    var g = srgbToLinear(g255 / 255);
    var b = srgbToLinear(b255 / 255);

    var l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    var m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    var s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

    var L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    var a = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    var b_ = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;

    var C = Math.hypot(a, b_);
    var h = (Math.atan2(b_, a) * 180 / Math.PI + 360) % 360;
    return { L: L, C: C, h: h };
  }

  function oklchToLinearRgb(L, C, h) {
    var rad = h * Math.PI / 180;
    var a = C * Math.cos(rad);
    var b = C * Math.sin(rad);

    var l_ = L + 0.3963377774 * a + 0.2158037573 * b;
    var m_ = L - 0.1055613458 * a - 0.0638541728 * b;
    var s_ = L - 0.0894841775 * a - 1.2914855480 * b;

    var l = l_ * l_ * l_;
    var m = m_ * m_ * m_;
    var s = s_ * s_ * s_;

    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    ];
  }

  function inSrgbGamut(rgb) {
    return (
      rgb[0] >= -1e-6 && rgb[0] <= 1 + 1e-6 &&
      rgb[1] >= -1e-6 && rgb[1] <= 1 + 1e-6 &&
      rgb[2] >= -1e-6 && rgb[2] <= 1 + 1e-6
    );
  }

  function toHexByte(val) {
    var byte = Math.round(linearToSrgb(val) * 255);
    var hex = clamp(byte, 0, 255).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  }

  function oklchToHex(L, C, h) {
    var rgb = oklchToLinearRgb(L, C, h);
    if (!inSrgbGamut(rgb)) {
      var lo = 0;
      var hi = C;
      for (var iter = 0; iter < 16; iter++) {
        var mid = (lo + hi) * 0.5;
        var test = oklchToLinearRgb(L, mid, h);
        if (inSrgbGamut(test)) {
          lo = mid;
          rgb = test;
        } else {
          hi = mid;
        }
      }
      if (!inSrgbGamut(rgb)) {
        rgb = oklchToLinearRgb(L, lo, h);
      }
    }
    return '#' + toHexByte(rgb[0]) + toHexByte(rgb[1]) + toHexByte(rgb[2]);
  }

  function extractSeedsFromImage(img) {
    var size = 64;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { hPrimary: 250, cSeed: 0.035, hTertiary: 310 };

    ctx.drawImage(img, 0, 0, size, size);
    var data = ctx.getImageData(0, 0, size, size).data;

    var buckets = [];
    for (var b = 0; b < 36; b++) {
      buckets.push({ score: 0, weight: 0, chromaSum: 0, hx: 0, hy: 0 });
    }

    for (var i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      var lch = rgbToOklch(data[i], data[i + 1], data[i + 2]);
      if (lch.L < 0.12 || lch.L > 0.96 || lch.C < 0.025) continue;

      var w = Math.pow(lch.C, 1.35) * (1 - Math.abs(lch.L - 0.58) * 0.65);
      if (w <= 0) continue;

      var bin = Math.floor(lch.h / 10) % 36;
      var rad = lch.h * Math.PI / 180;
      buckets[bin].score += w;
      buckets[bin].weight += w;
      buckets[bin].chromaSum += lch.C * w;
      buckets[bin].hx += Math.cos(rad) * w;
      buckets[bin].hy += Math.sin(rad) * w;
    }

    var smoothed = [];
    var bestBin = -1;
    var bestScore = 0;
    for (var idx = 0; idx < 36; idx++) {
      var prev = buckets[(idx + 35) % 36];
      var curr = buckets[idx];
      var next = buckets[(idx + 1) % 36];
      var s = curr.score + (prev.score + next.score) * 0.45;
      smoothed.push(s);
      if (curr.weight > 0 && s > bestScore) {
        bestScore = s;
        bestBin = idx;
      }
    }

    if (bestBin === -1 || bestScore <= 0) {
      return { hPrimary: 250, cSeed: 0.035, hTertiary: 310 };
    }

    var win = buckets[bestBin];
    var hPrimary = (Math.atan2(win.hy, win.hx) * 180 / Math.PI + 360) % 360;
    var cSeed = win.chromaSum / win.weight;

    var secBin = -1;
    var secScore = 0;
    for (var j = 0; j < 36; j++) {
      if (buckets[j].weight <= 0) continue;
      var candidateHue = (Math.atan2(buckets[j].hy, buckets[j].hx) * 180 / Math.PI + 360) % 360;
      var diff = Math.abs(candidateHue - hPrimary);
      if (diff > 180) diff = 360 - diff;
      if (diff >= 45 && smoothed[j] >= bestScore * 0.18 && smoothed[j] > secScore) {
        secScore = smoothed[j];
        secBin = j;
      }
    }

    var hTertiary = secBin !== -1
      ? (Math.atan2(buckets[secBin].hy, buckets[secBin].hx) * 180 / Math.PI + 360) % 360
      : (hPrimary + 60) % 360;

    return { hPrimary: hPrimary, cSeed: cSeed, hTertiary: hTertiary };
  }

  function generateM3DarkTokens(hPrimary, cSeed, hTertiary) {
    var cN = clamp(cSeed * 0.16, 0.008, 0.020);
    var cP = clamp(cSeed * 1.15, 0.085, 0.145);
    var cS = clamp(cP * 0.38, 0.030, 0.055);
    var cT = clamp(cP * 0.85, 0.070, 0.125);

    return {
      '--md-sys-color-surface': oklchToHex(0.175, cN, hPrimary),
      '--md-sys-color-surface-container-lowest': oklchToHex(0.145, cN, hPrimary),
      '--md-sys-color-surface-container-low': oklchToHex(0.212, cN, hPrimary),
      '--md-sys-color-surface-container': oklchToHex(0.236, cN, hPrimary),
      '--md-sys-color-surface-container-high': oklchToHex(0.282, cN, hPrimary),
      '--md-sys-color-surface-container-highest': oklchToHex(0.328, cN, hPrimary),
      '--md-sys-color-on-surface': oklchToHex(0.922, cN * 0.6, hPrimary),
      '--md-sys-color-on-surface-variant': oklchToHex(0.818, cN * 1.4, hPrimary),
      '--md-sys-color-outline': oklchToHex(0.648, cN * 1.3, hPrimary),
      '--md-sys-color-outline-variant': oklchToHex(0.388, cN * 1.3, hPrimary),
      '--md-sys-color-primary': oklchToHex(0.825, cP, hPrimary),
      '--md-sys-color-on-primary': oklchToHex(0.275, cP * 0.85, hPrimary),
      '--md-sys-color-primary-container': oklchToHex(0.385, cP * 0.95, hPrimary),
      '--md-sys-color-on-primary-container': oklchToHex(0.920, cP * 0.55, hPrimary),
      '--md-sys-color-secondary': oklchToHex(0.815, cS, hPrimary),
      '--md-sys-color-on-secondary': oklchToHex(0.295, cS * 0.9, hPrimary),
      '--md-sys-color-secondary-container': oklchToHex(0.390, cS * 0.95, hPrimary),
      '--md-sys-color-on-secondary-container': oklchToHex(0.915, cS * 0.55, hPrimary),
      '--md-sys-color-tertiary': oklchToHex(0.825, cT, hTertiary),
      '--md-sys-color-on-tertiary': oklchToHex(0.285, cT * 0.85, hTertiary),
      '--md-sys-color-tertiary-container': oklchToHex(0.390, cT * 0.9, hTertiary),
      '--md-sys-color-on-tertiary-container': oklchToHex(0.920, cT * 0.5, hTertiary)
    };
  }

  function syncAvatarTheme() {
    var img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () {
      if (!img.naturalWidth) return;
      try {
        var seeds = extractSeedsFromImage(img);
        var tokens = generateM3DarkTokens(seeds.hPrimary, seeds.cSeed, seeds.hTertiary);
        applyTokens(tokens);
        try {
          localStorage.setItem('wolly-m3e-avatar-palette', JSON.stringify(tokens));
        } catch (e) {}
      } catch (err) {}
    };
    img.src = 'https://avatars.githubusercontent.com/wollydev24?s=256';
  }

  /* ── Inject Drifting Blobs & Twinkling Stars (#bg) ──────────── */
  function initBackground() {
    if (!document.body) return;
    var bg = document.getElementById('bg');
    if (!bg) {
      bg = document.createElement('div');
      bg.id = 'bg';
      bg.setAttribute('aria-hidden', 'true');
      bg.innerHTML =
        '<div class="blob-wrap"><div class="blob blob-a"></div></div>' +
        '<div class="blob-wrap"><div class="blob blob-b"></div></div>' +
        '<div class="blob-wrap"><div class="blob blob-c"></div></div>' +
        '<div class="blob-wrap"><div class="blob blob-d"></div></div>' +
        '<div id="stars-layer"></div>';
      document.body.insertBefore(bg, document.body.firstChild);
    }

    var starsLayer = document.getElementById('stars-layer');
    if (starsLayer && !starsLayer.childNodes.length) {
      var frag = document.createDocumentFragment();
      for (var i = 0; i < 320; i++) {
        var s = document.createElement('div');
        s.className = 'star';
        var sz = Math.random() * 3 + 0.4;
        s.style.cssText = [
          'width:' + sz.toFixed(2) + 'px',
          'height:' + sz.toFixed(2) + 'px',
          'left:' + (Math.random() * 100).toFixed(2) + '%',
          'top:' + (Math.random() * 100).toFixed(2) + '%',
          '--dur:' + (Math.random() * 5 + 2).toFixed(1) + 's',
          '--delay:' + (Math.random() * 10).toFixed(1) + 's',
          '--op:' + (Math.random() * 0.65 + 0.2).toFixed(2)
        ].join(';');
        frag.appendChild(s);
      }
      starsLayer.appendChild(frag);
    }

    if (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !window.matchMedia('(hover: hover)').matches
    ) {
      return;
    }

    var blobWraps = bg.querySelectorAll('.blob-wrap');
    if (!blobWraps.length) return;

    var dx = 0;
    var dy = 0;
    var rafPending = false;

    function applyParallax() {
      rafPending = false;
      blobWraps.forEach(function (wrap, idx) {
        var strength = (idx + 1) * 10;
        wrap.style.transform =
          'translate3d(' + (dx * strength).toFixed(2) + 'px, ' + (dy * strength).toFixed(2) + 'px, 0)';
      });
    }

    document.addEventListener('mousemove', function (e) {
      var cx = window.innerWidth / 2;
      var cy = window.innerHeight / 2;
      dx = (e.clientX - cx) / cx;
      dy = (e.clientY - cy) / cy;
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(applyParallax);
      }
    }, { passive: true });
  }

  /* ── Inject & Run Smooth M3E Wavy Scrollbar ─────────────────── */
  function initWavyScrollbar() {
    if (!document.body) return;
    var rail = document.getElementById('m3e-scrollbar');
    if (!rail) {
      rail = document.createElement('div');
      rail.id = 'm3e-scrollbar';
      rail.className = 'm3e-scrollbar';
      rail.setAttribute('role', 'scrollbar');
      rail.setAttribute('aria-label', 'Page scroll');
      rail.setAttribute('aria-orientation', 'vertical');
      rail.setAttribute('aria-valuemin', '0');
      rail.setAttribute('aria-valuemax', '100');
      rail.setAttribute('aria-valuenow', '0');
      rail.tabIndex = 0;
      rail.innerHTML =
        '<svg id="m3e-scroll-svg" aria-hidden="true">' +
          '<line id="m3e-scroll-track" />' +
          '<circle id="m3e-scroll-stop" r="2.5" />' +
          '<path id="m3e-scroll-wave" />' +
        '</svg>' +
        '<div id="m3e-scroll-thumb" class="m3e-scroll-thumb"></div>';
      document.body.appendChild(rail);
    }

    var svg = document.getElementById('m3e-scroll-svg');
    var track = document.getElementById('m3e-scroll-track');
    var stopDot = document.getElementById('m3e-scroll-stop');
    var wave = document.getElementById('m3e-scroll-wave');
    var thumb = document.getElementById('m3e-scroll-thumb');
    if (!svg || !track || !stopDot || !wave) return;

    var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var hovered = false;
    var dragging = false;
    var rafId = 0;
    var lastTime = 0;

    var railW = 22;
    var railH = 0;
    var railTop = 0;
    var railLeft = 0;
    var isHorizontal = false;
    var maxScroll = 0;

    var targetProgress = 0;
    var currentProgress = 0;
    var targetAmp = 3.4;
    var currentAmp = 3.4;
    var phase = 0;
    var lastValNow = -1;

    function smoothstep(t) {
      t = clamp(t, 0, 1);
      return t * t * (3 - 2 * t);
    }

    function getBaseAmp() {
      if (isHorizontal) return 3.2;
      return (hovered || dragging) ? 4.8 : 4.2;
    }

    function readProgress() {
      if (maxScroll <= 1) return 0;
      var scrollY = window.scrollY || document.documentElement.scrollTop || 0;
      return clamp(scrollY / maxScroll, 0, 1);
    }

    function measure() {
      var rect = rail.getBoundingClientRect();
      var prevHorizontal = isHorizontal;
      railW = rect.width || rail.clientWidth || 22;
      railH = rect.height || rail.clientHeight || 0;
      railTop = rect.top;
      railLeft = rect.left;
      isHorizontal = railW > railH;
      if (prevHorizontal !== isHorizontal) {
        rail.setAttribute('aria-orientation', isHorizontal ? 'horizontal' : 'vertical');
      }
      targetAmp = getBaseAmp();
      maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);

      if (maxScroll <= 1 || (isHorizontal ? railW <= 24 : railH <= 24)) {
        rail.classList.add('is-hidden');
        if (lastValNow !== 0) {
          lastValNow = 0;
          rail.setAttribute('aria-valuenow', '0');
        }
        targetProgress = 0;
        currentProgress = 0;
        return;
      }

      rail.classList.remove('is-hidden');
      svg.setAttribute('viewBox', '0 0 ' + railW + ' ' + railH);
      targetProgress = readProgress();
    }

    function draw(progress, amp) {
      if (maxScroll <= 1 || (isHorizontal ? railW <= 24 : railH <= 24)) return;

      var wavelength = 24;
      var d = '';
      var i;

      if (isHorizontal) {
        var cy = railH * 0.5;
        var xStart = 8;
        var xEnd = railW - 8;
        var hSpan = Math.max(0, xEnd - xStart);
        var hActiveEnd = Math.min(xEnd, xStart + Math.max(8, hSpan * progress));

        var hWaveLen = hActiveEnd - xStart;
        var hAmpScale = clamp((hWaveLen - 14) / 28, 0, 1);
        var hSteps = Math.max(4, Math.ceil(hWaveLen / 2.5));

        for (i = 0; i <= hSteps; i++) {
          var hu = i / hSteps;
          var hx = xStart + hWaveLen * hu;
          var hDistStart = hx - xStart;
          var hDistEnd = hActiveEnd - hx;
          var hEnv = Math.min(smoothstep(hDistStart / 22), smoothstep(hDistEnd / 22)) * hAmpScale;
          var hy = cy + Math.sin((hDistStart / wavelength) * Math.PI * 2 - phase) * amp * hEnv;
          d += (i === 0 ? 'M' : 'L') + hx.toFixed(2) + ' ' + hy.toFixed(2) + ' ';
        }
        wave.setAttribute('d', d.trim());

        var hTrackStart = hActiveEnd + 8;
        var hTrackEnd = xEnd - 7;
        if (hTrackStart < hTrackEnd) {
          track.setAttribute('x1', hTrackStart.toFixed(2));
          track.setAttribute('x2', hTrackEnd.toFixed(2));
          track.setAttribute('y1', cy.toFixed(2));
          track.setAttribute('y2', cy.toFixed(2));
          track.style.opacity = '1';
        } else {
          track.style.opacity = '0';
        }

        stopDot.setAttribute('cx', xEnd.toFixed(2));
        stopDot.setAttribute('cy', cy.toFixed(2));
        stopDot.style.opacity = '0';
        if (thumb) {
          thumb.style.left = hActiveEnd.toFixed(2) + 'px';
          thumb.style.top = '50%';
        }
      } else {
        var cx = railW * 0.5;
        var yStart = 6;
        var yEnd = railH - 6;
        var span = Math.max(0, yEnd - yStart);
        var activeEnd = Math.min(yEnd, yStart + Math.max(8, span * progress));

        var waveLen = activeEnd - yStart;
        var ampScale = clamp((waveLen - 14) / 28, 0, 1);
        var steps = Math.max(4, Math.ceil(waveLen / 2.5));

        for (i = 0; i <= steps; i++) {
          var u = i / steps;
          var y = yStart + waveLen * u;
          var distStart = y - yStart;
          var distEnd = activeEnd - y;
          var env = Math.min(smoothstep(distStart / 22), smoothstep(distEnd / 22)) * ampScale;
          var x = cx + Math.sin((distStart / wavelength) * Math.PI * 2 - phase) * amp * env;
          d += (i === 0 ? 'M' : 'L') + x.toFixed(2) + ' ' + y.toFixed(2) + ' ';
        }
        wave.setAttribute('d', d.trim());

        var trackStart = activeEnd + 9;
        var trackEnd = yEnd - 8;
        if (trackStart < trackEnd) {
          track.setAttribute('x1', cx.toFixed(2));
          track.setAttribute('x2', cx.toFixed(2));
          track.setAttribute('y1', trackStart.toFixed(2));
          track.setAttribute('y2', trackEnd.toFixed(2));
          track.style.opacity = '1';
        } else {
          track.style.opacity = '0';
        }

        stopDot.setAttribute('cx', cx.toFixed(2));
        stopDot.setAttribute('cy', yEnd.toFixed(2));
        stopDot.style.opacity = '0';
        if (thumb) {
          thumb.style.left = '50%';
          thumb.style.top = activeEnd.toFixed(2) + 'px';
        }
      }

      var pct = Math.round(progress * 100);
      if (pct !== lastValNow) {
        lastValNow = pct;
        rail.setAttribute('aria-valuenow', String(pct));
      }
    }

    function needsWaveLoop() {
      return !document.hidden && !reducedMotion && maxScroll > 1 &&
        (currentProgress > 0.001 || targetProgress > 0.001);
    }

    function tick(now) {
      if (document.hidden) {
        rafId = 0;
        lastTime = 0;
        return;
      }
      var dt = lastTime ? Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000)) : 0.016;
      lastTime = now;

      if (!reducedMotion) {
        phase = (phase + dt * 2.4) % (Math.PI * 2);
      }

      if (dragging || reducedMotion) {
        currentProgress = targetProgress;
      } else {
        currentProgress += (targetProgress - currentProgress) * (1 - Math.exp(-13 * dt));
      }

      if (reducedMotion) {
        currentAmp = targetAmp;
      } else {
        currentAmp += (targetAmp - currentAmp) * (1 - Math.exp(-14 * dt));
      }

      var settled =
        Math.abs(targetProgress - currentProgress) < 0.00025 &&
        Math.abs(targetAmp - currentAmp) < 0.01;

      if (settled && !needsWaveLoop()) {
        currentProgress = targetProgress;
        currentAmp = targetAmp;
        draw(currentProgress, currentAmp);
        rafId = 0;
        lastTime = 0;
        return;
      }

      draw(currentProgress, currentAmp);
      rafId = requestAnimationFrame(tick);
    }

    function startLoop() {
      if (!rafId && !document.hidden) {
        lastTime = 0;
        rafId = requestAnimationFrame(tick);
      }
    }

    function scrollFromPointer(clientX, clientY) {
      if (maxScroll <= 1) return;
      var ratio;
      if (isHorizontal) {
        var usableLeft = railLeft + 8;
        var usableHSpan = Math.max(1, railW - 16);
        ratio = clamp((clientX - usableLeft) / usableHSpan, 0, 1);
      } else {
        var usableTop = railTop + 6;
        var usableVSpan = Math.max(1, railH - 12);
        ratio = clamp((clientY - usableTop) / usableVSpan, 0, 1);
      }
      window.scrollTo(0, ratio * maxScroll);
      targetProgress = ratio;
      currentProgress = ratio;
      startLoop();
    }

    rail.addEventListener('pointerdown', function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      dragging = true;
      rail.classList.add('is-dragging');
      targetAmp = getBaseAmp();
      rootStyle.scrollBehavior = 'auto';
      if (rail.setPointerCapture) {
        try { rail.setPointerCapture(e.pointerId); } catch (err) {}
      }
      scrollFromPointer(e.clientX, e.clientY);
    });

    rail.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      scrollFromPointer(e.clientX, e.clientY);
    });

    function stopDrag(e) {
      if (!dragging) return;
      dragging = false;
      rail.classList.remove('is-dragging');
      rootStyle.scrollBehavior = '';
      targetAmp = getBaseAmp();
      if (rail.releasePointerCapture) {
        try { rail.releasePointerCapture(e.pointerId); } catch (err) {}
      }
      startLoop();
    }

    rail.addEventListener('pointerup', stopDrag);
    rail.addEventListener('pointercancel', stopDrag);

    rail.addEventListener('mouseenter', function () {
      hovered = true;
      targetAmp = getBaseAmp();
      startLoop();
    });
    rail.addEventListener('mouseleave', function () {
      hovered = false;
      targetAmp = getBaseAmp();
      startLoop();
    });

    rail.addEventListener('keydown', function (e) {
      if (maxScroll <= 1) return;
      var stepSmall = 120;
      var stepPage = Math.max(240, window.innerHeight * 0.85);
      var target = null;

      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') target = window.scrollY + stepSmall;
      else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') target = window.scrollY - stepSmall;
      else if (e.key === 'PageDown') target = window.scrollY + stepPage;
      else if (e.key === 'PageUp') target = window.scrollY - stepPage;
      else if (e.key === 'Home') target = 0;
      else if (e.key === 'End') target = maxScroll;

      if (target !== null) {
        e.preventDefault();
        window.scrollTo({ top: clamp(target, 0, maxScroll), behavior: reducedMotion ? 'auto' : 'smooth' });
      }
    });

    window.addEventListener('scroll', function () {
      targetProgress = readProgress();
      startLoop();
    }, { passive: true });

    function onLayoutChange() {
      measure();
      draw(currentProgress, currentAmp);
      startLoop();
    }

    window.addEventListener('resize', onLayoutChange, { passive: true });
    window.addEventListener('load', onLayoutChange);

    if ('ResizeObserver' in window) {
      var ro = new ResizeObserver(onLayoutChange);
      ro.observe(document.body);
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        lastTime = 0;
      } else if (needsWaveLoop()) {
        startLoop();
      }
    });

    measure();
    currentProgress = targetProgress;
    draw(currentProgress, currentAmp);
    startLoop();
  }

  /* ── Reveal On Scroll ───────────────────────────────────────── */
  function initReveal() {
    var els = document.querySelectorAll('.reveal');
    if (!els.length) return;
    if ('IntersectionObserver' in window) {
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('visible');
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.05 });
      els.forEach(function (el) { observer.observe(el); });
      setTimeout(function () {
        document.querySelectorAll('.reveal:not(.visible)').forEach(function (el) {
          el.classList.add('visible');
        });
      }, 600);
    } else {
      els.forEach(function (el) { el.classList.add('visible'); });
    }
  }

  function boot() {
    rootEl.classList.remove('light-mode');
    if (document.body) document.body.classList.remove('light-mode');
    initBackground();
    initWavyScrollbar();
    initReveal();
    syncAvatarTheme();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
