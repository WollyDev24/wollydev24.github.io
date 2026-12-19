(() => {
  'use strict';

  const canvas = document.getElementById('gl-canvas');
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
  });

  const errorBanner = document.getElementById('error-banner');
  const errorMsg = document.getElementById('error-msg');
  function showError(msg) {
    errorMsg.textContent = msg;
    errorBanner.style.display = 'flex';
  }

  if (!gl) {
    showError('WebGL2 is not supported in this browser or environment.');
    return;
  }

  // Extensions for 16-bit / 32-bit float textures and HDR FBOs
  const extColorFloat = gl.getExtension('EXT_color_buffer_float');
  const extColorHalfFloat = gl.getExtension('EXT_color_buffer_half_float');
  const extFloatLinear = gl.getExtension('OES_texture_float_linear');
  const canRenderFloatFBO = Boolean(extColorFloat || extColorHalfFloat);

  const badgeTex = document.getElementById('badge-tex');
  const badgeHdr = document.getElementById('badge-hdr');
  const badgeFps = document.getElementById('badge-fps');

  // ---------------------------------------------------------------------------
  // 1. State & Presets
  // ---------------------------------------------------------------------------
  const state = {
    ior: 1.52,
    dispersion: 0.035,
    absorption: 0.45,
    tint: [0.75, 0.91, 1.0],
    outerFrost: 0.02,
    coreFrost: 0.65,
    lightAzimuth: 38,
    lightElevation: 42,
    lightIntensity: 1.8,
    lightColor: [1.0, 0.97, 0.92],
    autoLight: false,
    shape: 0,
    env: 0,
    thickness: 0.56,
    etchDepth: 0.11,
    ripples: 0.0,
    etchGlow: 0.45,
    precision: 16,
    physMode: 0,
    restitution: 0.52,
    softness: 0.35,
    gravity: 9.8,
    coreType: 0,
    coreText: 'hydrogen',
  };

  // Physics rigid-body + spring-deformation state
  const FLOOR_Y = -1.25;
  const SPIKE_TIP = [0.0, -0.20, 0.0];
  const SPIKE_HEIGHT = 1.05;
  const SPIKE_RADIUS = 0.42;

  const phys = {
    pos: [0, 0, 0],
    vel: [0, 0, 0],
    quat: [0, 0, 0, 1], // x, y, z, w
    angVel: [0, 0, 0],
    squash: 0,
    squashVel: 0,
    impactEnergy: 0,
    impactLocal: [0, 0, 0],
    impactTime: 0,
  };

  const PRESETS = {
    crystal: {
      ior: 1.52,
      dispersion: 0.035,
      absorption: 0.35,
      tint: '#bfe9ff',
      outerFrost: 0.02,
      coreFrost: 0.65,
      ripples: 0.0,
      etchGlow: 0.5,
      shape: 0,
    },
    water: {
      ior: 1.333,
      dispersion: 0.018,
      absorption: 0.65,
      tint: '#66d9ff',
      outerFrost: 0.01,
      coreFrost: 0.45,
      ripples: 0.48,
      etchGlow: 0.55,
      shape: 1,
    },
    seaglass: {
      ior: 1.49,
      dispersion: 0.025,
      absorption: 1.15,
      tint: '#6ee7c8',
      outerFrost: 0.58,
      coreFrost: 0.85,
      ripples: 0.08,
      etchGlow: 0.6,
      shape: 0,
    },
    glacial: {
      ior: 1.31,
      dispersion: 0.022,
      absorption: 0.85,
      tint: '#9be2ff',
      outerFrost: 0.24,
      coreFrost: 0.9,
      ripples: 0.12,
      etchGlow: 0.72,
      shape: 2,
    },
    abyss: {
      ior: 1.35,
      dispersion: 0.045,
      absorption: 2.1,
      tint: '#1d6bff',
      outerFrost: 0.04,
      coreFrost: 0.7,
      ripples: 0.35,
      etchGlow: 0.95,
      shape: 3,
    },
    amber: {
      ior: 1.55,
      dispersion: 0.055,
      absorption: 1.35,
      tint: '#ff9e44',
      outerFrost: 0.08,
      coreFrost: 0.75,
      ripples: 0.0,
      etchGlow: 0.65,
      shape: 2,
    },
  };

  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const n = parseInt(clean, 16);
    return [
      ((n >> 16) & 255) / 255,
      ((n >> 8) & 255) / 255,
      (n & 255) / 255,
    ];
  }

  // ---------------------------------------------------------------------------
  // 2. 2D Euclidean Distance Transform (EDT) for "hydrogen" 16/32-bit SDF
  // ---------------------------------------------------------------------------
  const SDF_W = 1024;
  const SDF_H = 256;
  const TEXT_WORLD_W = 2.3;
  const TEXT_WORLD_H = 0.575; // 4:1 aspect matching 1024x256
  const INF = 1e20;

  function edt1D(f, n, d, v, z) {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      const dx = q - v[k];
      d[q] = dx * dx + f[v[k]];
    }
  }

  function computeEDT2D(grid, w, h) {
    const maxDim = Math.max(w, h);
    const f = new Float32Array(maxDim);
    const d = new Float32Array(maxDim);
    const v = new Int32Array(maxDim);
    const z = new Float32Array(maxDim + 1);
    const out = new Float32Array(w * h);

    // Transform columns
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        f[y] = grid[y * w + x];
      }
      edt1D(f, h, d, v, z);
      for (let y = 0; y < h; y++) {
        out[y * w + x] = d[y];
      }
    }

    // Transform rows
    for (let y = 0; y < h; y++) {
      const rowOffset = y * w;
      for (let x = 0; x < w; x++) {
        f[x] = out[rowOffset + x];
      }
      edt1D(f, w, d, v, z);
      for (let x = 0; x < w; x++) {
        out[rowOffset + x] = Math.sqrt(d[x]);
      }
    }

    return out;
  }

  function generateTextSDFData(text) {
    const label = (text && text.length > 0) ? text : ' ';
    const off = document.createElement('canvas');
    off.width = SDF_W;
    off.height = SDF_H;
    const ctx = off.getContext('2d');

    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, SDF_W, SDF_H);

    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if ('letterSpacing' in ctx) {
      ctx.letterSpacing = label.length > 10 ? '2px' : '6px';
    }

    let fontSize = 154;
    ctx.font = `700 ${fontSize}px "Inter", "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
    const maxW = SDF_W * 0.86;
    const measured = ctx.measureText(label).width;
    if (measured > maxW && measured > 0) {
      fontSize = Math.max(42, Math.floor(fontSize * (maxW / measured)));
      ctx.font = `700 ${fontSize}px "Inter", "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
    }

    ctx.fillText(label, SDF_W * 0.5, SDF_H * 0.51);

    const img = ctx.getImageData(0, 0, SDF_W, SDF_H).data;
    const n = SDF_W * SDF_H;
    const outsideGrid = new Float32Array(n);
    const insideGrid = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const inside = img[i * 4] > 127;
      outsideGrid[i] = inside ? 0 : INF;
      insideGrid[i] = inside ? INF : 0;
    }

    const distOut = computeEDT2D(outsideGrid, SDF_W, SDF_H);
    const distIn = computeEDT2D(insideGrid, SDF_W, SDF_H);

    const worldPerPixel = TEXT_WORLD_W / SDF_W;
    const sdf = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      // Negative inside glyph, positive outside, in exact world units
      sdf[i] = (distOut[i] - distIn[i]) * worldPerPixel;
    }
    return sdf;
  }

  let sdfData = generateTextSDFData(state.coreText);
  const sdfTex = gl.createTexture();

  function uploadSDFTexture(bits) {
    gl.bindTexture(gl.TEXTURE_2D, sdfTex);
    const use32 = bits === 32 && Boolean(extFloatLinear);
    const internalFormat = use32 ? gl.R32F : gl.R16F;

    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      internalFormat,
      SDF_W,
      SDF_H,
      0,
      gl.RED,
      gl.FLOAT,
      sdfData
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    if (bits === 32 && !extFloatLinear) {
      badgeTex.textContent = 'SDF: R16F (32F linear unsupported)';
    } else {
      badgeTex.textContent = use32 ? 'SDF: R32F (32-bit)' : 'SDF: R16F (16-bit)';
    }
  }
  uploadSDFTexture(state.precision);

  // ---------------------------------------------------------------------------
  // 3. 16-bit Float HDR Environment Texture (RGBA16F)
  // ---------------------------------------------------------------------------
  const ENV_W = 512;
  const ENV_H = 256;
  const envTex = gl.createTexture();

  function buildHDREnvironmentData() {
    const data = new Float32Array(ENV_W * ENV_H * 4);
    for (let y = 0; y < ENV_H; y++) {
      const v = (y + 0.5) / ENV_H;
      const theta = (1.0 - v) * Math.PI; // 0 at top, PI at bottom
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      for (let x = 0; x < ENV_W; x++) {
        const u = (x + 0.5) / ENV_W;
        const phi = (u - 0.5) * Math.PI * 2.0;
        const dx = sinT * Math.cos(phi);
        const dy = cosT;
        const dz = sinT * Math.sin(phi);

        // Studio softboxes + subtle horizon gradient in HDR (>1.0 peaks)
        let r = 0.05 + 0.14 * Math.max(dy, 0.0);
        let g = 0.08 + 0.2 * Math.max(dy, 0.0);
        let b = 0.14 + 0.3 * Math.max(dy, 0.0);

        // Overhead warm softbox
        const box1 = Math.max(0.0, dy) * Math.exp(-8.0 * (dx * dx + (dz - 0.35) * (dz - 0.35)));
        r += box1 * 4.5;
        g += box1 * 4.2;
        b += box1 * 3.8;

        // Cool rim strip on left
        const stripL = Math.exp(-18.0 * Math.pow(dx + 0.85, 2)) * Math.exp(-3.5 * dy * dy);
        r += stripL * 1.4;
        g += stripL * 3.2;
        b += stripL * 5.2;

        // Cyan-violet accent strip on right
        const stripR = Math.exp(-18.0 * Math.pow(dx - 0.85, 2)) * Math.exp(-4.0 * (dy - 0.15) * (dy - 0.15));
        r += stripR * 2.4;
        g += stripR * 2.8;
        b += stripR * 4.8;

        // Floor bounce
        if (dy < 0.0) {
          const floor = Math.pow(-dy, 0.6);
          r += floor * 0.04;
          g += floor * 0.06;
          b += floor * 0.1;
        }

        const idx = (y * ENV_W + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 1.0;
      }
    }
    return data;
  }

  gl.bindTexture(gl.TEXTURE_2D, envTex);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA16F,
    ENV_W,
    ENV_H,
    0,
    gl.RGBA,
    gl.FLOAT,
    buildHDREnvironmentData()
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (canRenderFloatFBO) {
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  } else {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  // ---------------------------------------------------------------------------
  // 4. Shaders
  // ---------------------------------------------------------------------------
  const VERT_SRC = `#version 300 es
  precision highp float;
  const vec2 POS[3] = vec2[3](
    vec2(-1.0, -1.0),
    vec2( 3.0, -1.0),
    vec2(-1.0,  3.0)
  );
  out vec2 vUv;
  void main() {
    vec2 p = POS[gl_VertexID];
    vUv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
  }`;

  const RAYMARCH_FRAG_SRC = `#version 300 es
  precision highp float;
  precision highp sampler2D;

  in vec2 vUv;
  out vec4 fragColor;

  uniform sampler2D uTextSDF;
  uniform sampler2D uEnvTex;

  uniform vec2 uResolution;
  uniform float uTime;
  uniform vec3 uCamPos;
  uniform vec3 uCamTarget;

  // Material & optical
  uniform float uIor;
  uniform float uDispersion;
  uniform float uAbsorption;
  uniform vec3 uTint;
  uniform float uOuterFrost;
  uniform float uCoreFrost;
  uniform float uEtchGlow;

  // Key light
  uniform vec3 uLightDir;
  uniform vec3 uLightColor;
  uniform float uLightIntensity;

  // Volume settings
  uniform int uShape;
  uniform int uEnvMode;
  uniform int uCoreType;
  uniform float uThickness;
  uniform float uEtchDepth;
  uniform float uRipples;

  // Physics simulation
  uniform int uPhysMode;
  uniform vec3 uObjPos;
  uniform mat3 uObjInvRot;
  uniform float uSquash;
  uniform float uImpactEnergy;
  uniform vec3 uImpactLocal;
  uniform float uImpactTime;

  const float PI = 3.14159265359;
  const vec2 TEXT_SIZE = vec2(${TEXT_WORLD_W.toFixed(4)}, ${TEXT_WORLD_H.toFixed(4)});

  // Fast 3D hash for micro-facet frost grain
  vec3 hash33(vec3 p3) {
    p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yxz + 33.33);
    return fract((p3.xxy + p3.yxx) * p3.zyx) * 2.0 - 1.0;
  }

  float sdRoundBox(vec3 p, vec3 b, float r) {
    vec3 q = abs(p) - b;
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
  }

  float sdEllipsoid(vec3 p, vec3 r) {
    float k0 = length(p / r);
    float k1 = length(p / (r * r));
    return k0 * (k0 - 1.0) / max(k1, 1e-5);
  }

  float sdOctaPrism(vec3 p, vec2 h, float r) {
    vec3 q = abs(p);
    // Chamfered crystal slab
    float d1 = max(q.x - h.x, q.y - h.y);
    float d2 = (q.x * 0.42 + q.y * 0.90) - (h.x * 0.42 + h.y * 0.78);
    float d2d = max(d1, d2);
    vec2 w = vec2(d2d, q.z - uThickness * 0.5);
    return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - r;
  }

  float sdOuterRaw(vec3 p) {
    float halfZ = uThickness * 0.5;
    if (uShape == 0) {
      // Rounded glass slab
      return sdRoundBox(p, vec3(1.38, 0.54, halfZ), 0.14);
    } else if (uShape == 1) {
      // Organic water droplet
      vec3 q = p;
      q.y -= 0.03 * sin(q.x * 1.4);
      float taper = 1.0 - 0.14 * clamp(q.x * 0.5, -0.8, 0.8);
      q.yz /= taper;
      return sdEllipsoid(q, vec3(1.52, 0.66, halfZ * 1.42)) * 0.9;
    } else if (uShape == 2) {
      // Crystal prism
      return sdOctaPrism(p, vec2(1.42, 0.58), 0.08);
    } else {
      // Sphere lens
      return sdEllipsoid(p, vec3(1.44, 0.70, halfZ * 1.48));
    }
  }

  float sdOuterLocal(vec3 pLocal) {
    float sy = clamp(1.0 - uSquash, 0.70, 1.35);
    float sxz = 1.0 / sqrt(sy);
    vec3 q = pLocal / vec3(sxz, sy, sxz);
    float d = sdOuterRaw(q) * min(sxz, sy);

    if (uRipples > 0.001) {
      float w1 = sin(pLocal.x * 5.2 - uTime * 2.1 + pLocal.y * 2.4);
      float w2 = cos(pLocal.y * 6.8 + uTime * 1.7 - pLocal.x * 3.1);
      float w3 = sin((pLocal.x + pLocal.y) * 9.5 - uTime * 2.8);
      float ripple = (w1 * 0.45 + w2 * 0.35 + w3 * 0.2) * 0.026 * uRipples;
      d += ripple;
    }

    if (uImpactEnergy > 0.001) {
      float distImp = length(pLocal - uImpactLocal);
      float wave = sin(distImp * 18.0 - uImpactTime * 24.0) * exp(-distImp * 2.4) * uImpactEnergy * 0.032;
      d += wave;
    }

    return d;
  }

  float sdOuter(vec3 p) {
    vec3 pLocal = uObjInvRot * (p - uObjPos);
    return sdOuterLocal(pLocal);
  }

  float sdTorus(vec3 p, vec2 t) {
    vec2 q = vec2(length(p.xz) - t.x, p.y);
    return length(q) - t.y;
  }

  float sdOctahedron(vec3 p, float s) {
    p = abs(p);
    return (p.x + p.y + p.z - s) * 0.57735027;
  }

  mat2 rot2(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
  }

  // Exact 3D SDF of "hydrogen" (or custom text / 3D object) etched inside the volume's core
  float sdCore(vec3 p) {
    vec3 pLocal = uObjInvRot * (p - uObjPos);
    float sy = clamp(1.0 - uSquash, 0.70, 1.35);
    float sxz = 1.0 / sqrt(sy);
    pLocal /= vec3(sxz, sy, sxz);

    float d3d = 1e5;
    float scaleThickness = clamp(uEtchDepth / 0.11, 0.45, 2.2);

    if (uCoreType == 0) {
      // Custom 2D->3D extruded SDF text
      vec2 halfSize = TEXT_SIZE * 0.5;
      vec2 clamped = clamp(pLocal.xy, -halfSize, halfSize);
      vec2 uv = clamped / TEXT_SIZE + 0.5;
      uv.y = 1.0 - uv.y;

      float d2d = texture(uTextSDF, uv).r;
      float outsideBox = length(pLocal.xy - clamped);
      float distXY = (outsideBox > 0.0) ? (max(d2d, 0.0) + outsideBox) : d2d;

      float bevel = 0.014;
      vec2 w = vec2(distXY, abs(pLocal.z) - uEtchDepth * 0.5);
      d3d = min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - bevel;
    } else if (uCoreType == 1) {
      // Hydrogen Atom: nucleus + 3 tilted orbital rings + orbiting electron
      float rTube = 0.022 * scaleThickness;
      float nuc = length(pLocal) - 0.11 * mix(1.0, scaleThickness, 0.35);
      vec3 q1 = pLocal; q1.yz = rot2(0.55) * q1.yz; q1.xy = rot2(uTime * 0.4) * q1.xy;
      vec3 q2 = pLocal; q2.yz = rot2(0.55) * q2.yz; q2.xz = rot2(2.094 + uTime * 0.4) * q2.xz;
      vec3 q3 = pLocal; q3.yz = rot2(0.55) * q3.yz; q3.xz = rot2(-2.094 + uTime * 0.4) * q3.xz;
      q1.yz = rot2(1.15) * q1.yz;
      q2.yz = rot2(1.15) * q2.yz;
      q3.yz = rot2(1.15) * q3.yz;
      float o1 = sdTorus(q1, vec2(0.38, rTube));
      float o2 = sdTorus(q2, vec2(0.38, rTube));
      float o3 = sdTorus(q3, vec2(0.38, rTube));
      vec3 ePos = vec3(cos(uTime * 2.2) * 0.38, 0.0, sin(uTime * 2.2) * 0.38);
      float elec = length(q1 - ePos) - 0.042;
      d3d = min(min(nuc, elec), min(o1, min(o2, o3)));
    } else if (uCoreType == 2) {
      // Interlocked Rings
      float rTube = 0.042 * mix(1.0, scaleThickness, 0.4);
      vec3 q1 = pLocal - vec3(-0.18, 0.0, 0.0);
      q1.yz = rot2(0.65) * q1.yz;
      vec3 q2 = pLocal - vec3(0.18, 0.0, 0.0);
      q2.xy = rot2(1.5708) * q2.xy;
      q2.yz = rot2(-0.65) * q2.yz;
      vec3 q3 = pLocal;
      q3.xz = rot2(0.45) * q3.xz;
      float r1 = sdTorus(q1, vec2(0.26, rTube));
      float r2 = sdTorus(q2, vec2(0.26, rTube));
      float r3 = sdTorus(q3, vec2(0.24, rTube * 0.85));
      d3d = min(r1, min(r2, r3));
    } else if (uCoreType == 3) {
      // Crystal Octahedron
      vec3 q = pLocal;
      q.xz = rot2(uTime * 0.35) * q.xz;
      q.yz = rot2(0.32) * q.yz;
      d3d = sdOctahedron(q, 0.38) - 0.015;
    } else {
      // DNA Double Helix along X
      vec3 q = pLocal;
      float xClamped = clamp(q.x, -0.92, 0.92);
      float phase = q.x * 4.2 + uTime * 0.9;
      float rStrand = 0.036 * mix(1.0, scaleThickness, 0.4);
      vec3 s1 = vec3(q.x - xClamped, q.y - 0.19 * sin(phase), q.z - 0.19 * cos(phase));
      vec3 s2 = vec3(q.x - xClamped, q.y + 0.19 * sin(phase), q.z + 0.19 * cos(phase));
      float dStrands = min(length(s1), length(s2)) - rStrand;
      // Connecting rungs
      float cellX = round(q.x * 2.65) / 2.65;
      float cellClamped = clamp(cellX, -0.82, 0.82);
      float rPhase = cellClamped * 4.2 + uTime * 0.9;
      vec2 dirRung = vec2(sin(rPhase), cos(rPhase));
      vec3 qr = vec3(q.x - cellClamped, q.yz);
      float proj = clamp(dot(qr.yz, dirRung), -0.19, 0.19);
      float dRung = length(qr - vec3(0.0, dirRung * proj)) - rStrand * 0.58;
      d3d = min(dStrands, dRung);
    }

    // Keep the etched core strictly inside the outer volume
    float containment = sdOuterRaw(pLocal) + 0.06;
    return max(d3d, containment) * min(sxz, sy);
  }

  // Physical collider SDF (floor + pointy spike or angled wedge)
  float sdConeSpike(vec3 p, float h, float r) {
    // Exact revolved cone SDF: tip at y = 0, base at y = -h
    vec2 q = vec2(length(p.xz), p.y);
    vec2 e = vec2(r, -h);
    float tSlant = clamp(dot(q, e) / dot(e, e), 0.0, 1.0);
    float distSlant = length(q - e * tSlant);
    float distBase = length(vec2(max(q.x - r, 0.0), q.y + h));
    bool inside = (q.y <= 0.0 && q.y >= -h && (q.x * h + q.y * r <= 0.0));
    float d = inside ? -min(distSlant, q.y + h) : min(distSlant, distBase);
    return d - 0.012;
  }

  float sdCollider(vec3 p) {
    if (uPhysMode == 0) return 1e5;
    float dFloor = p.y + 1.25;
    if (uPhysMode == 2) {
      // Pointy spike rising from floor (-1.25) to tip (-0.20)
      float dSpike = sdConeSpike(p - vec3(0.0, -0.20, 0.0), 1.05, 0.42);
      return min(dFloor, dSpike);
    } else if (uPhysMode == 3) {
      // Angled wedge ramp
      vec3 q = p - vec3(-0.12, -0.82, 0.0);
      float c = cos(0.42);
      float s = sin(0.42);
      q.xy = mat2(c, -s, s, c) * q.xy;
      float dWedge = sdRoundBox(q, vec3(1.15, 0.22, 0.85), 0.04);
      return min(dFloor, dWedge);
    }
    return dFloor;
  }

  vec3 normalCollider(vec3 p) {
    const float h = 0.0015;
    const vec2 k = vec2(1.0, -1.0);
    return normalize(
      k.xyy * sdCollider(p + k.xyy * h) +
      k.yyx * sdCollider(p + k.yyx * h) +
      k.yxy * sdCollider(p + k.yxy * h) +
      k.xxx * sdCollider(p + k.xxx * h)
    );
  }

  vec3 normalOuter(vec3 p) {
    const float h = 0.0015;
    const vec2 k = vec2(1.0, -1.0);
    return normalize(
      k.xyy * sdOuter(p + k.xyy * h) +
      k.yyx * sdOuter(p + k.yyx * h) +
      k.yxy * sdOuter(p + k.yxy * h) +
      k.xxx * sdOuter(p + k.xxx * h)
    );
  }

  vec3 normalCore(vec3 p) {
    const float h = 0.0015;
    const vec2 k = vec2(1.0, -1.0);
    return normalize(
      k.xyy * sdCore(p + k.xyy * h) +
      k.yyx * sdCore(p + k.yyx * h) +
      k.yxy * sdCore(p + k.yxy * h) +
      k.xxx * sdCore(p + k.xxx * h)
    );
  }

  vec3 sampleEnv(vec3 dir, float roughness) {
    vec3 d = normalize(dir);
    vec2 uv = vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, acos(clamp(d.y, -1.0, 1.0)) / PI);
    float lod = roughness * 6.5;
    vec3 hdrTex = textureLod(uEnvTex, uv, lod).rgb;

    vec3 col = vec3(0.0);
    if (uEnvMode == 0) {
      // Studio Dark
      col = hdrTex * 0.85;
      float floorPlane = smoothstep(0.05, -0.35, d.y);
      col = mix(col, vec3(0.025, 0.032, 0.048), floorPlane * 0.65);
    } else if (uEnvMode == 1) {
      // Caustic Grid
      col = hdrTex * 0.45;
      if (d.y < 0.0) {
        vec2 gp = d.xz / (-d.y + 0.05);
        vec2 grid = abs(fract(gp * 1.4 - 0.5) - 0.5) / fwidth(gp * 1.4);
        float line = 1.0 - min(min(grid.x, grid.y), 1.0);
        float fade = exp(-0.18 * length(gp));
        col += vec3(0.18, 0.65, 0.95) * line * fade * (1.0 - roughness * 0.75) * 1.4;
      } else {
        float arc = smoothstep(0.15, 0.85, d.y);
        col += vec3(0.06, 0.14, 0.28) * arc;
      }
    } else if (uEnvMode == 2) {
      // Horizon Sky
      vec3 skyTop = vec3(0.12, 0.36, 0.78);
      vec3 skyHor = vec3(0.75, 0.87, 0.98);
      vec3 ground = vec3(0.06, 0.08, 0.12);
      col = (d.y >= 0.0)
        ? mix(skyHor, skyTop, pow(d.y, 0.55))
        : mix(skyHor * 0.55, ground, pow(-d.y, 0.45));
      col += hdrTex * 0.35;
    } else {
      // Neon Lab
      col = vec3(0.02, 0.02, 0.04) + hdrTex * 0.25;
      float band1 = exp(-14.0 * abs(d.y - 0.18)) * smoothstep(-0.4, 0.6, d.x);
      float band2 = exp(-14.0 * abs(d.y + 0.15)) * smoothstep(-0.4, 0.6, -d.x);
      col += vec3(0.05, 0.85, 1.0) * band1 * (2.2 - roughness * 1.4);
      col += vec3(1.0, 0.18, 0.62) * band2 * (2.0 - roughness * 1.2);
    }

    // Key light sun/softbox disk in environment
    float lDot = max(dot(d, uLightDir), 0.0);
    float diskExp = mix(220.0, 12.0, roughness);
    col += uLightColor * uLightIntensity * pow(lDot, diskExp) * mix(1.6, 0.35, roughness);

    return col;
  }

  float fresnelSchlick(float cosTheta, float ior1, float ior2) {
    float r0 = (ior1 - ior2) / (ior1 + ior2);
    r0 = r0 * r0;
    return r0 + (1.0 - r0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  }

  vec3 frostPerturb(vec3 p, vec3 n, float frost) {
    if (frost <= 0.001) return n;
    vec3 jitter = hash33(floor(p * 260.0)) * 0.55 + hash33(p * 85.0) * 0.45;
    return normalize(n + jitter * frost * 0.22);
  }

  vec3 shadeCollider(vec3 p, vec3 rd) {
    vec3 n = normalCollider(p);
    bool isFloor = (p.y < -1.242);

    // Base architectural slate floor vs brushed titanium spike/wedge
    vec3 baseCol = isFloor ? vec3(0.035, 0.045, 0.065) : vec3(0.16, 0.20, 0.27);
    if (isFloor) {
      vec2 grid = abs(fract(p.xz * 1.25 - 0.5) - 0.5) / max(fwidth(p.xz * 1.25), vec2(0.001));
      float line = 1.0 - min(min(grid.x, grid.y), 1.0);
      float distFade = exp(-0.14 * length(p.xz));
      baseCol += vec3(0.08, 0.24, 0.40) * line * distFade * 0.8;
    }

    // Soft shadow + caustic transmission from the glass/water volume
    float shadow = 1.0;
    float caustic = 0.0;
    float tS = 0.02;
    for (int i = 0; i < 20; i++) {
      float d = sdOuter(p + uLightDir * tS);
      if (d < 0.002) {
        // Light passes through refractive volume -> tinted caustic instead of pitch-black shadow
        shadow = mix(0.38, 0.72, 1.0 - clamp(uAbsorption * 0.35, 0.0, 0.8));
        caustic = 0.45;
        break;
      }
      shadow = min(shadow, 6.0 * d / tS);
      tS += max(d, 0.02);
      if (tS > 4.5) break;
    }
    shadow = clamp(shadow, 0.32, 1.0);

    float diff = max(dot(n, uLightDir), 0.0);
    vec3 h = normalize(uLightDir - rd);
    float spec = pow(max(dot(n, h), 0.0), isFloor ? 48.0 : 96.0);
    vec3 envRefl = sampleEnv(reflect(rd, n), isFloor ? 0.45 : 0.18);
    float fres = fresnelSchlick(max(dot(-rd, n), 0.0), 1.0, 1.5);

    vec3 col = baseCol * (0.28 + diff * uLightIntensity * 0.65 * shadow) * uLightColor;
    col += uTint * caustic * uLightIntensity * 0.45;
    col += uLightColor * uLightIntensity * spec * (isFloor ? 0.25 : 0.85) * shadow;
    col = mix(col, envRefl, fres * (isFloor ? 0.28 : 0.55));

    // Distance fog into background
    float fog = 1.0 - exp(-0.015 * dot(p - uCamPos, p - uCamPos));
    return mix(col, sampleEnv(rd, 0.0), clamp(fog, 0.0, 1.0));
  }

  vec3 sampleExitScene(vec3 pExit, vec3 rdOut, float roughness) {
    if (uPhysMode > 0) {
      float t = 0.01;
      for (int i = 0; i < 36; i++) {
        vec3 q = pExit + rdOut * t;
        float d = sdCollider(q);
        if (d < 0.002) {
          return shadeCollider(q, rdOut);
        }
        t += d;
        if (t > 8.0) break;
      }
    }
    return sampleEnv(rdOut, roughness);
  }

  // Exit environment lookup with chromatic dispersion
  vec3 sampleDispersedExit(vec3 pExit, vec3 rdIn, vec3 nb, float ior, float roughness) {
    float disp = uDispersion;
    if (disp < 0.001) {
      vec3 rdOut = refract(rdIn, nb, ior);
      if (dot(rdOut, rdOut) < 0.001) rdOut = reflect(rdIn, nb);
      return sampleExitScene(pExit, rdOut, roughness);
    }
    vec3 rdR = refract(rdIn, nb, max(1.01, ior - disp));
    vec3 rdG = refract(rdIn, nb, ior);
    vec3 rdB = refract(rdIn, nb, ior + disp);
    if (dot(rdR, rdR) < 0.001) rdR = reflect(rdIn, nb);
    if (dot(rdG, rdG) < 0.001) rdG = reflect(rdIn, nb);
    if (dot(rdB, rdB) < 0.001) rdB = reflect(rdIn, nb);

    vec3 col;
    col.r = sampleExitScene(pExit, rdR, roughness).r;
    col.g = sampleExitScene(pExit, rdG, roughness).g;
    col.b = sampleExitScene(pExit, rdB, roughness).b;
    return col;
  }

  vec3 traceInterior(vec3 pStart, vec3 rdIn) {
    vec3 sigma = (1.0 - uTint * 0.85) * (0.25 + uAbsorption * 1.45);
    vec3 throughput = vec3(1.0);
    vec3 accum = vec3(0.0);

    vec3 p = pStart;
    vec3 dir = rdIn;
    float totalDist = 0.0;
    float stepScale = (uRipples > 0.001 || uImpactEnergy > 0.001) ? 0.70 : 0.96;

    // Pure sphere-tracing inside the volume (with internal TIR bounce support)
    for (int bounce = 0; bounce < 2; bounce++) {
      bool hitWall = false;
      bool hitCore = false;
      float t = 0.002;

      for (int i = 0; i < 96; i++) {
        vec3 q = p + dir * t;
        float dWall = -sdOuter(q);
        float dCore = sdCore(q);
        float d = min(dWall, dCore);

        if (d < 0.0009) {
          if (dCore <= dWall) {
            hitCore = true;
          } else {
            hitWall = true;
          }
          p = q;
          totalDist += t;
          break;
        }
        t += d * stepScale;
        if (t > 4.5) break;
      }

      if (hitCore) {
        vec3 nc = normalCore(p);
        vec3 beer = exp(-sigma * totalDist);

        // Refracted key light inside the volume
        vec3 lRefr = normalize(mix(uLightDir, -vec3(0.0, 0.0, 1.0), 0.15));
        float diff = max(dot(nc, lRefr), 0.0) * 0.65 + 0.35;
        vec3 h = normalize(lRefr - dir);
        float spec = pow(max(dot(nc, h), 0.0), mix(90.0, 14.0, uCoreFrost));
        float rim = pow(1.0 - abs(dot(nc, -dir)), 2.2);

        // Frosted etched crystal appearance
        vec3 grain = hash33(floor(p * 320.0));
        float sparkle = pow(max(dot(normalize(nc + grain * 0.35), h), 0.0), 28.0) * uCoreFrost;

        vec3 etchColor = mix(vec3(0.88, 0.96, 1.0), uTint * 0.65 + 0.45, 0.35);
        vec3 coreLit = etchColor * (diff * 0.75 + rim * 1.15) * uLightColor * uLightIntensity * 0.65;
        coreLit += uLightColor * uLightIntensity * (spec * 0.85 + sparkle * 0.9);
        coreLit += mix(vec3(0.55, 0.9, 1.0), uTint, 0.5) * uEtchGlow * (0.45 + 0.85 * rim);

        // Blend frosted core scattering with partial transmission through the letter
        float opacity = mix(0.28, 0.88, uCoreFrost);
        accum += throughput * beer * coreLit * opacity;
        throughput *= beer * (1.0 - opacity * 0.72);

        // Continue sphere-tracing past the etched letter toward the back wall
        p = p + dir * 0.032;
        totalDist = 0.0;
        continue;
      }

      if (hitWall) {
        vec3 nb = -normalOuter(p);
        nb = frostPerturb(p, nb, uOuterFrost);
        vec3 beer = exp(-sigma * totalDist);
        throughput *= beer;

        vec3 rdOut = refract(dir, nb, uIor);
        if (dot(rdOut, rdOut) < 0.001) {
          // Total Internal Reflection
          dir = reflect(dir, nb);
          p = p + nb * 0.003;
          totalDist = 0.0;
          continue;
        }

        // Exited volume into environment (or onto floor/spike collider)
        accum += throughput * sampleDispersedExit(p, dir, nb, uIor, uOuterFrost * 0.85);
        return accum;
      }

      break;
    }

    accum += throughput * exp(-sigma * totalDist) * sampleEnv(dir, uOuterFrost * 0.9);
    return accum;
  }

  void main() {
    vec2 ndc = (gl_FragCoord.xy / uResolution) * 2.0 - 1.0;
    ndc.x *= uResolution.x / uResolution.y;

    // Camera basis
    vec3 ww = normalize(uCamTarget - uCamPos);
    vec3 uu = normalize(cross(ww, vec3(0.0, 1.0, 0.0)));
    vec3 vv = cross(uu, ww);
    vec3 rd = normalize(ndc.x * uu + ndc.y * vv + 1.85 * ww);

    float stepScale = (uRipples > 0.001 || uImpactEnergy > 0.001) ? 0.72 : 0.98;
    float t = 0.0;
    bool hitObj = false;
    bool hitCol = false;

    // Primary pure sphere-tracing loop (volume + physical collider)
    for (int i = 0; i < 128; i++) {
      vec3 q = uCamPos + rd * t;
      float dObj = sdOuter(q);
      float dCol = sdCollider(q);
      float d = min(dObj, dCol);
      if (d < 0.0008) {
        if (dObj <= dCol) {
          hitObj = true;
        } else {
          hitCol = true;
        }
        break;
      }
      t += d * stepScale;
      if (t > 16.0) break;
    }

    vec3 col;
    if (hitCol) {
      col = shadeCollider(uCamPos + rd * t, rd);
    } else if (!hitObj) {
      col = sampleEnv(rd, 0.0);
    } else {
      vec3 p = uCamPos + rd * t;
      vec3 n = normalOuter(p);
      n = frostPerturb(p, n, uOuterFrost);

      float cosTheta = max(dot(-rd, n), 0.0);
      float F = fresnelSchlick(cosTheta, 1.0, uIor);

      // Reflection
      vec3 rDir = reflect(rd, n);
      vec3 reflCol = sampleEnv(rDir, uOuterFrost * 0.85);

      // Specular highlight from key light
      vec3 h = normalize(uLightDir - rd);
      float shininess = mix(360.0, 18.0, uOuterFrost);
      float spec = pow(max(dot(n, h), 0.0), shininess);
      reflCol += uLightColor * uLightIntensity * spec * mix(1.4, 0.25, uOuterFrost);

      // Refraction + internal pure sphere-trace to "hydrogen" core
      vec3 rdIn = refract(rd, n, 1.0 / uIor);
      vec3 refrCol = traceInterior(p - n * 0.003, rdIn);

      col = mix(refrCol, reflCol, F);
    }

    fragColor = vec4(col, 1.0);
  }`;

  const POST_FRAG_SRC = `#version 300 es
  precision highp float;
  in vec2 vUv;
  out vec4 fragColor;
  uniform sampler2D uHdrTex;

  vec3 acesFilm(vec3 x) {
    float a = 2.51;
    float b = 0.03;
    float c = 2.43;
    float d = 0.59;
    float e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
  }

  void main() {
    vec3 hdr = texture(uHdrTex, vUv).rgb;
    // Subtle 4-tap bloom on bright highlights
    vec2 texel = 1.0 / vec2(textureSize(uHdrTex, 0));
    vec3 bloom = (
      texture(uHdrTex, vUv + vec2( 2.0,  2.0) * texel).rgb +
      texture(uHdrTex, vUv + vec2(-2.0,  2.0) * texel).rgb +
      texture(uHdrTex, vUv + vec2( 2.0, -2.0) * texel).rgb +
      texture(uHdrTex, vUv + vec2(-2.0, -2.0) * texel).rgb
    ) * 0.25;
    vec3 bright = max(bloom - vec3(1.05), vec3(0.0));
    hdr += bright * 0.22;

    vec3 mapped = acesFilm(hdr * 0.92);
    mapped = pow(mapped, vec3(1.0 / 2.2));
    fragColor = vec4(mapped, 1.0);
  }`;

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error(log);
    }
    return sh;
  }

  function createProgram(vsSrc, fsSrc) {
    const vs = compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(log);
    }
    return prog;
  }

  let rayProg;
  let postProg;
  try {
    rayProg = createProgram(VERT_SRC, RAYMARCH_FRAG_SRC);
    postProg = createProgram(VERT_SRC, POST_FRAG_SRC);
  } catch (err) {
    showError(err.message || String(err));
    return;
  }

  // Uniform locations
  const uLoc = {
    uTextSDF: gl.getUniformLocation(rayProg, 'uTextSDF'),
    uEnvTex: gl.getUniformLocation(rayProg, 'uEnvTex'),
    uResolution: gl.getUniformLocation(rayProg, 'uResolution'),
    uTime: gl.getUniformLocation(rayProg, 'uTime'),
    uCamPos: gl.getUniformLocation(rayProg, 'uCamPos'),
    uCamTarget: gl.getUniformLocation(rayProg, 'uCamTarget'),
    uIor: gl.getUniformLocation(rayProg, 'uIor'),
    uDispersion: gl.getUniformLocation(rayProg, 'uDispersion'),
    uAbsorption: gl.getUniformLocation(rayProg, 'uAbsorption'),
    uTint: gl.getUniformLocation(rayProg, 'uTint'),
    uOuterFrost: gl.getUniformLocation(rayProg, 'uOuterFrost'),
    uCoreFrost: gl.getUniformLocation(rayProg, 'uCoreFrost'),
    uEtchGlow: gl.getUniformLocation(rayProg, 'uEtchGlow'),
    uLightDir: gl.getUniformLocation(rayProg, 'uLightDir'),
    uLightColor: gl.getUniformLocation(rayProg, 'uLightColor'),
    uLightIntensity: gl.getUniformLocation(rayProg, 'uLightIntensity'),
    uShape: gl.getUniformLocation(rayProg, 'uShape'),
    uEnvMode: gl.getUniformLocation(rayProg, 'uEnvMode'),
    uCoreType: gl.getUniformLocation(rayProg, 'uCoreType'),
    uThickness: gl.getUniformLocation(rayProg, 'uThickness'),
    uEtchDepth: gl.getUniformLocation(rayProg, 'uEtchDepth'),
    uRipples: gl.getUniformLocation(rayProg, 'uRipples'),
    uPhysMode: gl.getUniformLocation(rayProg, 'uPhysMode'),
    uObjPos: gl.getUniformLocation(rayProg, 'uObjPos'),
    uObjInvRot: gl.getUniformLocation(rayProg, 'uObjInvRot'),
    uSquash: gl.getUniformLocation(rayProg, 'uSquash'),
    uImpactEnergy: gl.getUniformLocation(rayProg, 'uImpactEnergy'),
    uImpactLocal: gl.getUniformLocation(rayProg, 'uImpactLocal'),
    uImpactTime: gl.getUniformLocation(rayProg, 'uImpactTime'),
  };
  const uPostHdr = gl.getUniformLocation(postProg, 'uHdrTex');

  // Empty VAO for fullscreen triangle
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  // ---------------------------------------------------------------------------
  // 5. 16-bit HDR Framebuffer (RGBA16F)
  // ---------------------------------------------------------------------------
  const hdrFbo = gl.createFramebuffer();
  const hdrTex = gl.createTexture();
  let fboW = 0;
  let fboH = 0;

  function resizeHDRTarget(w, h) {
    if (w === fboW && h === fboH) return;
    fboW = w;
    fboH = h;
    if (!canRenderFloatFBO) {
      badgeHdr.textContent = 'HDR: Fallback 8-bit';
      return;
    }
    gl.bindTexture(gl.TEXTURE_2D, hdrTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindFramebuffer(gl.FRAMEBUFFER, hdrFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, hdrTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    badgeHdr.textContent = 'HDR: RGBA16F';
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const cw = canvas.clientWidth || window.innerWidth;
    const ch = canvas.clientHeight || window.innerHeight;
    const w = Math.max(1, Math.floor(cw * dpr));
    const h = Math.max(1, Math.floor(ch * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    resizeHDRTarget(w, h);
  }
  window.addEventListener('resize', resize);
  resize();

  // ---------------------------------------------------------------------------
  // 6. Orbit, Pan & Zoom Camera Interaction (Desktop + Multi-touch Mobile)
  // ---------------------------------------------------------------------------
  const cam = {
    yaw: 0.24,
    pitch: 0.14,
    dist: 3.45,
    target: [0, 0, 0],
    touchMode: 'orbit', // 'orbit' | 'pan'
    activeButton: -1,
    lastX: 0,
    lastY: 0,
    pointers: new Map(),
    prevPinchDist: 0,
    prevMid: null,
  };

  function resetCamera() {
    cam.yaw = 0.24;
    cam.pitch = 0.14;
    cam.dist = 3.45;
    cam.target = [0, 0, 0];
  }

  function panCamera(dx, dy) {
    // Camera forward vector from target->pos is (cos(p)*sin(y), sin(p), cos(p)*cos(y)),
    // so view dir ww = -posOffsetNorm. Compute right (uu) & up (vv) in world space:
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
    const wx = -cp * sy, wy = -sp, wz = -cp * cy;
    // right = normalize(cross(ww, (0,1,0))) = normalize((-wz, 0, wx))
    const rl = Math.hypot(wz, wx) || 1;
    const rx = -wz / rl, rz = wx / rl;
    // up = cross(right, ww)
    const ux = -rz * wy;
    const uy = rz * wx - rx * wz;
    const uz = rx * wy;

    const scale = cam.dist / Math.max(canvas.clientHeight || 500, 300) * 1.15;
    cam.target[0] -= (rx * dx - ux * dy) * scale;
    cam.target[1] -= (-uy * dy) * scale;
    cam.target[2] -= (rz * dx - uz * dy) * scale;
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('auxclick', (e) => {
    if (e.button === 1) e.preventDefault();
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button === 1) e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    cam.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (cam.pointers.size === 1) {
      cam.activeButton = e.button;
      cam.lastX = e.clientX;
      cam.lastY = e.clientY;
    } else if (cam.pointers.size === 2) {
      const pts = Array.from(cam.pointers.values());
      cam.prevPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      cam.prevMid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!cam.pointers.has(e.pointerId)) return;
    cam.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (cam.pointers.size === 2) {
      // Multi-touch: 2-finger pinch to zoom + 2-finger drag to pan
      const pts = Array.from(cam.pointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const mid = { x: (pts[0].x + pts[1].x) * 0.5, y: (pts[0].y + pts[1].y) * 0.5 };
      if (cam.prevPinchDist > 1 && dist > 1) {
        cam.dist = Math.max(1.2, Math.min(10.0, cam.dist * (cam.prevPinchDist / dist)));
      }
      if (cam.prevMid) {
        panCamera(mid.x - cam.prevMid.x, mid.y - cam.prevMid.y);
      }
      cam.prevPinchDist = dist;
      cam.prevMid = mid;
      return;
    }

    if (cam.pointers.size === 1) {
      const dx = e.clientX - cam.lastX;
      const dy = e.clientY - cam.lastY;
      cam.lastX = e.clientX;
      cam.lastY = e.clientY;

      const shouldPan =
        cam.activeButton === 1 ||
        cam.activeButton === 2 ||
        e.shiftKey ||
        (e.pointerType === 'touch' && cam.touchMode === 'pan');

      if (shouldPan) {
        panCamera(dx, dy);
      } else {
        cam.yaw -= dx * 0.0065;
        cam.pitch = Math.max(-1.25, Math.min(1.25, cam.pitch + dy * 0.0065));
      }
    }
  });

  function endPointer(e) {
    cam.pointers.delete(e.pointerId);
    if (cam.pointers.size === 1) {
      const rem = Array.from(cam.pointers.values())[0];
      cam.lastX = rem.x;
      cam.lastY = rem.y;
    } else if (cam.pointers.size === 0) {
      cam.activeButton = -1;
      cam.prevMid = null;
      cam.prevPinchDist = 0;
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.dist = Math.max(1.2, Math.min(10.0, cam.dist + e.deltaY * 0.0028));
  }, { passive: false });

  canvas.addEventListener('dblclick', resetCamera);

  // Mobile nav bar controls
  const btnTouchOrbit = document.getElementById('btn-touch-orbit');
  const btnTouchPan = document.getElementById('btn-touch-pan');
  if (btnTouchOrbit && btnTouchPan) {
    btnTouchOrbit.addEventListener('click', () => {
      cam.touchMode = 'orbit';
      btnTouchOrbit.classList.add('active');
      btnTouchPan.classList.remove('active');
    });
    btnTouchPan.addEventListener('click', () => {
      cam.touchMode = 'pan';
      btnTouchPan.classList.add('active');
      btnTouchOrbit.classList.remove('active');
    });
  }
  document.getElementById('btn-zoom-in')?.addEventListener('click', () => {
    cam.dist = Math.max(1.2, cam.dist * 0.82);
  });
  document.getElementById('btn-zoom-out')?.addEventListener('click', () => {
    cam.dist = Math.min(10.0, cam.dist * 1.22);
  });
  document.getElementById('btn-cam-reset')?.addEventListener('click', resetCamera);

  // ---------------------------------------------------------------------------
  // 7. Control Panel Wiring
  // ---------------------------------------------------------------------------
  const panel = document.getElementById('control-panel');
  const panelToggle = document.getElementById('panel-toggle');
  const btnMinimize = document.getElementById('btn-minimize');
  function syncPanelState() {
    const collapsed = panel.classList.contains('collapsed');
    document.body.classList.toggle('mobile-panel-open', !collapsed);
    panelToggle.style.display = collapsed ? 'inline-flex' : 'none';
    resize();
  }
  syncPanelState();
  panelToggle.addEventListener('click', () => {
    panel.classList.remove('collapsed');
    syncPanelState();
  });
  btnMinimize.addEventListener('click', () => {
    panel.classList.add('collapsed');
    syncPanelState();
  });

  const sliderMap = [
    ['ior', 2, ''],
    ['dispersion', 3, ''],
    ['absorption', 2, ''],
    ['outerFrost', 2, ''],
    ['coreFrost', 2, ''],
    ['lightAzimuth', 0, '°'],
    ['lightElevation', 0, '°'],
    ['lightIntensity', 2, ''],
    ['thickness', 2, ''],
    ['etchDepth', 3, ''],
    ['ripples', 2, ''],
    ['etchGlow', 2, ''],
    ['restitution', 2, ''],
    ['softness', 2, ''],
    ['gravity', 1, ''],
  ];

  function syncUI() {
    for (const [key, dec, suffix] of sliderMap) {
      const el = document.getElementById(`ctrl-${key}`);
      const valEl = document.getElementById(`val-${key}`);
      if (el) el.value = state[key];
      if (valEl) valEl.textContent = Number(state[key]).toFixed(dec) + suffix;
    }
    document.getElementById('ctrl-shape').value = String(state.shape);
    document.getElementById('ctrl-env').value = String(state.env);
    document.getElementById('ctrl-coreType').value = String(state.coreType);
    document.getElementById('ctrl-coreText').value = state.coreText;
    document.getElementById('row-coreText').style.display = state.coreType === 0 ? 'flex' : 'none';
    document.getElementById('ctrl-precision').value = String(state.precision);
    document.getElementById('ctrl-physMode').value = String(state.physMode);
    document.getElementById('ctrl-autoLight').checked = state.autoLight;
  }

  for (const [key, dec, suffix] of sliderMap) {
    const el = document.getElementById(`ctrl-${key}`);
    const valEl = document.getElementById(`val-${key}`);
    el.addEventListener('input', () => {
      state[key] = parseFloat(el.value);
      valEl.textContent = state[key].toFixed(dec) + suffix;
      clearActivePreset();
    });
  }

  document.getElementById('ctrl-tint').addEventListener('input', (e) => {
    state.tint = hexToRgb(e.target.value);
    clearActivePreset();
  });

  document.getElementById('ctrl-lightColor').addEventListener('input', (e) => {
    state.lightColor = hexToRgb(e.target.value);
  });

  document.getElementById('ctrl-autoLight').addEventListener('change', (e) => {
    state.autoLight = e.target.checked;
  });

  document.getElementById('ctrl-shape').addEventListener('change', (e) => {
    state.shape = parseInt(e.target.value, 10);
    clearActivePreset();
  });

  document.getElementById('ctrl-env').addEventListener('change', (e) => {
    state.env = parseInt(e.target.value, 10);
  });

  document.getElementById('ctrl-coreType').addEventListener('change', (e) => {
    state.coreType = parseInt(e.target.value, 10);
    document.getElementById('row-coreText').style.display = state.coreType === 0 ? 'flex' : 'none';
  });

  const coreTextInput = document.getElementById('ctrl-coreText');
  let textRebuildTimer = null;
  coreTextInput.addEventListener('input', () => {
    state.coreText = coreTextInput.value;
    clearTimeout(textRebuildTimer);
    textRebuildTimer = setTimeout(() => {
      sdfData = generateTextSDFData(state.coreText);
      uploadSDFTexture(state.precision);
    }, 80);
  });

  document.getElementById('ctrl-precision').addEventListener('change', (e) => {
    state.precision = parseInt(e.target.value, 10);
    uploadSDFTexture(state.precision);
  });

  // ---------------------------------------------------------------------------
  // 7b. Rigid-Body & Squash-Stretch Physics Engine
  // ---------------------------------------------------------------------------
  function resetPhysics(toss = false) {
    if (state.physMode === 0) {
      phys.pos = [0, 0, 0];
      phys.vel = [0, 0, 0];
      phys.quat = [0, 0, 0, 1];
      phys.angVel = [0, 0, 0];
      phys.squash = 0;
      phys.squashVel = 0;
      phys.impactEnergy = 0;
      return;
    }
    // Start elevated above the floor/spike/wedge with slight natural tilt
    phys.pos = [
      (Math.random() - 0.5) * 0.22,
      1.35,
      (Math.random() - 0.5) * 0.14,
    ];
    phys.vel = toss
      ? [(Math.random() - 0.5) * 1.8, 1.4, (Math.random() - 0.5) * 1.2]
      : [0, -0.2, 0];
    // Slight initial rotation so impacts create realistic torque
    const ax = (Math.random() - 0.5) * 0.35;
    const az = (Math.random() - 0.5) * 0.35;
    const l = Math.hypot(ax, az, 1);
    phys.quat = [ax * 0.25 / l, 0, az * 0.25 / l, 1 / l];
    const ql = Math.hypot(...phys.quat);
    phys.quat = phys.quat.map((v) => v / ql);
    phys.angVel = toss
      ? [(Math.random() - 0.5) * 4.5, (Math.random() - 0.5) * 3.0, (Math.random() - 0.5) * 4.5]
      : [(Math.random() - 0.5) * 0.6, 0, (Math.random() - 0.5) * 0.6];
    phys.squash = 0;
    phys.squashVel = 0;
    phys.impactEnergy = 0;
    phys.impactTime = 0;
  }

  document.getElementById('ctrl-physMode').addEventListener('change', (e) => {
    state.physMode = parseInt(e.target.value, 10);
    resetPhysics(false);
  });

  document.getElementById('btn-drop').addEventListener('click', () => {
    if (state.physMode === 0) {
      state.physMode = 1;
      document.getElementById('ctrl-physMode').value = '1';
    }
    resetPhysics(false);
  });

  document.getElementById('btn-nudge').addEventListener('click', () => {
    if (state.physMode === 0) {
      state.physMode = 1;
      document.getElementById('ctrl-physMode').value = '1';
    }
    resetPhysics(true);
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') {
      e.preventDefault();
      if (state.physMode === 0) {
        state.physMode = 1;
        document.getElementById('ctrl-physMode').value = '1';
      }
      resetPhysics(false);
    }
  });

  function quatToMat3(q) {
    const [x, y, z, w] = q;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    // Column-major 3x3 rotation matrix (local -> world)
    return [
      1 - (yy + zz), xy + wz, xz - wy,
      xy - wz, 1 - (xx + zz), yz + wx,
      xz + wy, yz - wx, 1 - (xx + yy),
    ];
  }

  function transposeMat3(m) {
    return [
      m[0], m[3], m[6],
      m[1], m[4], m[7],
      m[2], m[5], m[8],
    ];
  }

  function mulMat3Vec3(m, v) {
    return [
      m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
      m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
      m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
    ];
  }

  function cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }

  function dot3(a, b) {
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  }

  function sdOuterLocalJS(p) {
    const halfZ = state.thickness * 0.5;
    if (state.shape === 0) {
      const qx = Math.abs(p[0]) - 1.38;
      const qy = Math.abs(p[1]) - 0.54;
      const qz = Math.abs(p[2]) - halfZ;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) +
        Math.min(Math.max(qx, qy, qz), 0) - 0.14;
    } else if (state.shape === 1) {
      const rx = 1.52, ry = 0.66, rz = halfZ * 1.42;
      const k0 = Math.hypot(p[0] / rx, p[1] / ry, p[2] / rz);
      const k1 = Math.hypot(p[0] / (rx * rx), p[1] / (ry * ry), p[2] / (rz * rz));
      return (k0 * (k0 - 1)) / Math.max(k1, 1e-5) * 0.9;
    } else if (state.shape === 2) {
      const qx = Math.abs(p[0]), qy = Math.abs(p[1]), qz = Math.abs(p[2]);
      const d1 = Math.max(qx - 1.42, qy - 0.58);
      const d2 = (qx * 0.42 + qy * 0.90) - (1.42 * 0.42 + 0.58 * 0.78);
      const d2d = Math.max(d1, d2);
      const dz = qz - halfZ;
      return Math.hypot(Math.max(d2d, 0), Math.max(dz, 0)) + Math.min(Math.max(d2d, dz), 0) - 0.08;
    } else {
      const rx = 1.44, ry = 0.70, rz = halfZ * 1.48;
      const k0 = Math.hypot(p[0] / rx, p[1] / ry, p[2] / rz);
      const k1 = Math.hypot(p[0] / (rx * rx), p[1] / (ry * ry), p[2] / (rz * rz));
      return (k0 * (k0 - 1)) / Math.max(k1, 1e-5);
    }
  }

  function normalOuterLocalJS(p) {
    const h = 0.004;
    const dx = sdOuterLocalJS([p[0] + h, p[1], p[2]]) - sdOuterLocalJS([p[0] - h, p[1], p[2]]);
    const dy = sdOuterLocalJS([p[0], p[1] + h, p[2]]) - sdOuterLocalJS([p[0], p[1] - h, p[2]]);
    const dz = sdOuterLocalJS([p[0], p[1], p[2] + h]) - sdOuterLocalJS([p[0], p[1], p[2] - h]);
    const l = Math.hypot(dx, dy, dz) || 1;
    return [dx / l, dy / l, dz / l];
  }

  function resolveContact(pWorld, nWorld, pen, invRot) {
    const invMass = 1.0;
    const invInertia = 1.35;
    const r = [pWorld[0] - phys.pos[0], pWorld[1] - phys.pos[1], pWorld[2] - phys.pos[2]];

    // Positional projection
    phys.pos[0] += nWorld[0] * pen * 0.55;
    phys.pos[1] += nWorld[1] * pen * 0.55;
    phys.pos[2] += nWorld[2] * pen * 0.55;

    const wCr = cross(phys.angVel, r);
    const vRel = [phys.vel[0] + wCr[0], phys.vel[1] + wCr[1], phys.vel[2] + wCr[2]];
    const vN = dot3(vRel, nWorld);
    if (vN >= 0) return;

    const rCn = cross(r, nWorld);
    const angTerm = dot3(cross([rCn[0] * invInertia, rCn[1] * invInertia, rCn[2] * invInertia], r), nWorld);
    const e = Math.abs(vN) < 0.35 ? 0.0 : state.restitution;
    const j = -(1 + e) * vN / (invMass + angTerm);

    phys.vel[0] += nWorld[0] * j * invMass;
    phys.vel[1] += nWorld[1] * j * invMass;
    phys.vel[2] += nWorld[2] * j * invMass;

    phys.angVel[0] += rCn[0] * j * invInertia;
    phys.angVel[1] += rCn[1] * j * invInertia;
    phys.angVel[2] += rCn[2] * j * invInertia;

    // Coulomb friction
    const vT = [vRel[0] - nWorld[0] * vN, vRel[1] - nWorld[1] * vN, vRel[2] - nWorld[2] * vN];
    const vtLen = Math.hypot(vT[0], vT[1], vT[2]);
    if (vtLen > 1e-4) {
      const tDir = [vT[0] / vtLen, vT[1] / vtLen, vT[2] / vtLen];
      const rCt = cross(r, tDir);
      const angTermT = dot3(cross([rCt[0] * invInertia, rCt[1] * invInertia, rCt[2] * invInertia], r), tDir);
      const jt = Math.min(vtLen / (invMass + angTermT), j * 0.42);
      phys.vel[0] -= tDir[0] * jt * invMass;
      phys.vel[1] -= tDir[1] * jt * invMass;
      phys.vel[2] -= tDir[2] * jt * invMass;
      phys.angVel[0] -= rCt[0] * jt * invInertia;
      phys.angVel[1] -= rCt[1] * jt * invInertia;
      phys.angVel[2] -= rCt[2] * jt * invInertia;
    }

    // Trigger squash-and-stretch + impact shockwave
    if (Math.abs(vN) > 0.45) {
      phys.squashVel += Math.abs(vN) * 0.72 * state.softness;
      phys.impactEnergy = Math.min(1.0, phys.impactEnergy + Math.abs(vN) * 0.22);
      phys.impactLocal = mulMat3Vec3(invRot, r);
      phys.impactTime = 0;
    }
  }

  // Generate 26 local-space sample points on the outer volume surface
  function getVolumeSamplePoints() {
    const hx = 1.44;
    const hy = 0.64;
    const hz = state.thickness * 0.5 + 0.12;
    const pts = [];
    for (let ix = -1; ix <= 1; ix++) {
      for (let iy = -1; iy <= 1; iy++) {
        for (let iz = -1; iz <= 1; iz++) {
          if (ix === 0 && iy === 0 && iz === 0) continue;
          const p = [ix * hx, iy * hy, iz * hz];
          // Project roughly onto ellipsoid/box surface
          if (state.shape === 1 || state.shape === 3) {
            const l = Math.hypot(ix, iy, iz) || 1;
            p[0] = (ix / l) * hx;
            p[1] = (iy / l) * hy;
            p[2] = (iz / l) * hz;
          }
          pts.push(p);
        }
      }
    }
    return pts;
  }

  function stepPhysics(dt) {
    if (state.physMode === 0) return;
    const substeps = 4;
    const h = Math.min(dt, 0.033) / substeps;
    const samplePts = getVolumeSamplePoints();

    for (let s = 0; s < substeps; s++) {
      // Gravity
      phys.vel[1] -= state.gravity * h;

      // Mild air damping
      phys.vel[0] *= 1 - 0.12 * h;
      phys.vel[1] *= 1 - 0.08 * h;
      phys.vel[2] *= 1 - 0.12 * h;
      phys.angVel[0] *= 1 - 0.45 * h;
      phys.angVel[1] *= 1 - 0.45 * h;
      phys.angVel[2] *= 1 - 0.45 * h;

      // Integrate position & quaternion
      phys.pos[0] += phys.vel[0] * h;
      phys.pos[1] += phys.vel[1] * h;
      phys.pos[2] += phys.vel[2] * h;

      const [wx, wy, wz] = phys.angVel;
      const [qx, qy, qz, qw] = phys.quat;
      const halfH = 0.5 * h;
      phys.quat = [
        qx + halfH * (wx * qw + wy * qz - wz * qy),
        qy + halfH * (wy * qw + wz * qx - wx * qz),
        qz + halfH * (wz * qw + wx * qy - wy * qx),
        qw + halfH * (-wx * qx - wy * qy - wz * qz),
      ];
      const ql = Math.hypot(...phys.quat) || 1;
      phys.quat[0] /= ql;
      phys.quat[1] /= ql;
      phys.quat[2] /= ql;
      phys.quat[3] /= ql;

      const rot = quatToMat3(phys.quat);
      const invRot = transposeMat3(rot);

      // 1. Floor & Wedge collisions via volume sample points
      for (let i = 0; i < samplePts.length; i++) {
        const pwOffset = mulMat3Vec3(rot, samplePts[i]);
        const pw = [phys.pos[0] + pwOffset[0], phys.pos[1] + pwOffset[1], phys.pos[2] + pwOffset[2]];

        if (pw[1] < FLOOR_Y) {
          resolveContact(pw, [0, 1, 0], FLOOR_Y - pw[1], invRot);
        }

        if (state.physMode === 3) {
          // Angled wedge: center (-0.12, -0.82, 0), rotZ = +0.42 rad
          const dx = pw[0] + 0.12;
          const dy = pw[1] + 0.82;
          const dz = pw[2];
          const c = Math.cos(-0.42), sn = Math.sin(-0.42);
          const lx = c * dx - sn * dy;
          const ly = sn * dx + c * dy;
          const bx = 1.19, by = 0.26, bz = 0.89;
          if (Math.abs(lx) < bx && Math.abs(ly) < by && Math.abs(dz) < bz) {
            const penX = bx - Math.abs(lx);
            const penY = by - Math.abs(ly);
            const penZ = bz - Math.abs(dz);
            let nLoc = [0, 1, 0];
            let pen = penY;
            if (penX < pen && penX < penZ) {
              pen = penX;
              nLoc = [Math.sign(lx), 0, 0];
            } else if (penZ < pen) {
              pen = penZ;
              nLoc = [0, 0, Math.sign(dz)];
            } else {
              nLoc = [0, Math.sign(ly), 0];
            }
            const cw = Math.cos(0.42), sw = Math.sin(0.42);
            const nWorld = [cw * nLoc[0] - sw * nLoc[1], sw * nLoc[0] + cw * nLoc[1], nLoc[2]];
            resolveContact(pw, nWorld, pen, invRot);
          }
        }
      }

      // 2. Pointy Spike collision (probe tip & cone points against volume SDF)
      if (state.physMode === 2) {
        const spikeProbes = [SPIKE_TIP];
        for (let k = 1; k <= 3; k++) {
          const frac = k * 0.28;
          const y = SPIKE_TIP[1] - frac * SPIKE_HEIGHT;
          const r = frac * SPIKE_RADIUS;
          spikeProbes.push([r, y, 0], [-r, y, 0], [0, y, r], [0, y, -r]);
        }
        for (let i = 0; i < spikeProbes.length; i++) {
          const sp = spikeProbes[i];
          const rel = [sp[0] - phys.pos[0], sp[1] - phys.pos[1], sp[2] - phys.pos[2]];
          const pLoc = mulMat3Vec3(invRot, rel);
          const d = sdOuterLocalJS(pLoc);
          if (d < 0) {
            const nLoc = normalOuterLocalJS(pLoc);
            const nOut = mulMat3Vec3(rot, nLoc);
            // Force on volume pushes along -nOut (away from spike)
            resolveContact(sp, [-nOut[0], -nOut[1], -nOut[2]], -d, invRot);
          }
        }
      }

      // 3. Damped spring-mass squash & stretch + impact wave decay
      const springK = 220.0;
      const dampC = 9.5;
      const acc = -springK * phys.squash - dampC * phys.squashVel;
      phys.squashVel += acc * h;
      phys.squash = Math.max(-0.26, Math.min(0.32, phys.squash + phys.squashVel * h));

      phys.impactEnergy = Math.max(0, phys.impactEnergy - h * 0.75);
      phys.impactTime += h;
    }
  }

  const presetBtns = Array.from(document.querySelectorAll('.preset-btn'));
  function clearActivePreset() {
    presetBtns.forEach((b) => b.classList.remove('active'));
  }

  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = PRESETS[btn.dataset.preset];
      if (!p) return;
      presetBtns.forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');

      state.ior = p.ior;
      state.dispersion = p.dispersion;
      state.absorption = p.absorption;
      state.tint = hexToRgb(p.tint);
      state.outerFrost = p.outerFrost;
      state.coreFrost = p.coreFrost;
      state.ripples = p.ripples;
      state.etchGlow = p.etchGlow;
      state.shape = p.shape;

      document.getElementById('ctrl-tint').value = p.tint;
      syncUI();
    });
  });

  syncUI();

  // ---------------------------------------------------------------------------
  // 8. Render Loop
  // ---------------------------------------------------------------------------
  let frames = 0;
  let lastFpsTime = performance.now();
  let lastFrameTime = performance.now();

  function render(now) {
    resize();
    const dt = (now - lastFrameTime) * 0.001;
    lastFrameTime = now;
    const t = now * 0.001;

    stepPhysics(dt);
    const invRot = state.physMode === 0
      ? [1, 0, 0, 0, 1, 0, 0, 0, 1]
      : transposeMat3(quatToMat3(phys.quat));

    if (state.autoLight) {
      state.lightAzimuth = (state.lightAzimuth + 0.35) % 360;
      document.getElementById('ctrl-lightAzimuth').value = state.lightAzimuth;
      document.getElementById('val-lightAzimuth').textContent = Math.round(state.lightAzimuth) + '°';
    }

    const az = (state.lightAzimuth * Math.PI) / 180;
    const el = (state.lightElevation * Math.PI) / 180;
    const lx = Math.cos(el) * Math.sin(az);
    const ly = Math.sin(el);
    const lz = Math.cos(el) * Math.cos(az);

    const aspect = canvas.width / Math.max(1, canvas.height);
    const effDist = aspect < 1.0 ? cam.dist / Math.max(aspect, 0.56) : cam.dist;
    const cx = cam.target[0] + effDist * Math.cos(cam.pitch) * Math.sin(cam.yaw);
    const cy = cam.target[1] + effDist * Math.sin(cam.pitch);
    const cz = cam.target[2] + effDist * Math.cos(cam.pitch) * Math.cos(cam.yaw);

    // Pass 1: Raymarched SDF -> 16-bit HDR FBO (or screen if fallback)
    gl.bindFramebuffer(gl.FRAMEBUFFER, canRenderFloatFBO ? hdrFbo : null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(rayProg);
    gl.bindVertexArray(vao);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sdfTex);
    gl.uniform1i(uLoc.uTextSDF, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, envTex);
    gl.uniform1i(uLoc.uEnvTex, 1);

    gl.uniform2f(uLoc.uResolution, canvas.width, canvas.height);
    gl.uniform1f(uLoc.uTime, t);
    gl.uniform3f(uLoc.uCamPos, cx, cy, cz);
    gl.uniform3f(uLoc.uCamTarget, cam.target[0], cam.target[1], cam.target[2]);

    gl.uniform1f(uLoc.uIor, state.ior);
    gl.uniform1f(uLoc.uDispersion, state.dispersion);
    gl.uniform1f(uLoc.uAbsorption, state.absorption);
    gl.uniform3fv(uLoc.uTint, state.tint);
    gl.uniform1f(uLoc.uOuterFrost, state.outerFrost);
    gl.uniform1f(uLoc.uCoreFrost, state.coreFrost);
    gl.uniform1f(uLoc.uEtchGlow, state.etchGlow);

    gl.uniform3f(uLoc.uLightDir, lx, ly, lz);
    gl.uniform3fv(uLoc.uLightColor, state.lightColor);
    gl.uniform1f(uLoc.uLightIntensity, state.lightIntensity);

    gl.uniform1i(uLoc.uShape, state.shape);
    gl.uniform1i(uLoc.uEnvMode, state.env);
    gl.uniform1i(uLoc.uCoreType, state.coreType);
    gl.uniform1f(uLoc.uThickness, state.thickness);
    gl.uniform1f(uLoc.uEtchDepth, state.etchDepth);
    gl.uniform1f(uLoc.uRipples, state.ripples);

    gl.uniform1i(uLoc.uPhysMode, state.physMode);
    gl.uniform3fv(uLoc.uObjPos, phys.pos);
    gl.uniformMatrix3fv(uLoc.uObjInvRot, false, invRot);
    gl.uniform1f(uLoc.uSquash, phys.squash);
    gl.uniform1f(uLoc.uImpactEnergy, phys.impactEnergy);
    gl.uniform3fv(uLoc.uImpactLocal, phys.impactLocal);
    gl.uniform1f(uLoc.uImpactTime, phys.impactTime);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Pass 2: ACES Filmic Tonemapping + Bloom from RGBA16F HDR FBO
    if (canRenderFloatFBO) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(postProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, hdrTex);
      gl.uniform1i(uPostHdr, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    frames++;
    if (now - lastFpsTime >= 500) {
      const fps = Math.round((frames * 1000) / (now - lastFpsTime));
      badgeFps.textContent = `${fps} FPS`;
      frames = 0;
      lastFpsTime = now;
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
})();
