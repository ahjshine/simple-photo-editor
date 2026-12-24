import { DEFAULT_ADJUST } from '../types/editor';
type Grade = Pick<Preset, 'values'> & Partial<Pick<Preset, 'curve' | 'hsl'>>;
import { lensBlur } from './blur';
import type { AdjustValues, EditState, HslChannel, Preset, TextItem } from '../types/editor';
import { getPresetById } from '../data/presets';
import { drawOrientedFrame } from './geometry';

const HSL_CHANNELS: HslChannel[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'aqua',
  'blue',
  'purple',
  'magenta',
];

const VERTEX_SHADER = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  v_uv.y = 1.0 - v_uv.y;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Shared WebGL1 fragment shader used for BOTH live preview and full-res export.
const FRAGMENT_SHADER = `
precision highp float;

varying vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texelSize;

// User adjustments (normalized)
uniform float u_adjExposure;
uniform float u_adjBrightness;
uniform float u_adjContrast;
uniform float u_adjHighlights;
uniform float u_adjShadows;
uniform float u_adjSaturation;
uniform float u_adjWarmth;
uniform float u_adjTint;
uniform float u_adjSharpness;
uniform float u_adjVignette;

// Filter preset (applied with u_filterMix = intensity / 100)
uniform float u_filterMix;
uniform float u_fExposure;
uniform float u_fContrast;
uniform float u_fHighlights;
uniform float u_fShadows;
uniform float u_fWhites;
uniform float u_fBlacks;
uniform float u_fTemp;
uniform float u_fTint;
uniform float u_fVibrance;
uniform float u_fSaturation;
uniform float u_fTexture;
uniform float u_fClarity;
uniform float u_fDehaze;
uniform float u_fGrain;
uniform float u_fVignette;
uniform float u_fLiftedBlacks;
uniform float u_fSCurve;

// HSL Color Mixer adjustments: 8 channels of (hue, sat, lum) normalized
uniform vec3 u_hsl[8];

const vec3 LUMA_W = vec3(0.2126, 0.7152, 0.0722);

float luma(vec3 c) {
  return dot(c, LUMA_W);
}

vec3 rgbToHsl(vec3 c) {
  float cmax = max(c.r, max(c.g, c.b));
  float cmin = min(c.r, min(c.g, c.b));
  float d = cmax - cmin;
  float l = 0.5 * (cmax + cmin);
  float s = 0.0;
  float h = 0.0;
  if (d > 1e-5) {
    s = d / (1.0 - abs(2.0 * l - 1.0) + 1e-5);
    if (cmax == c.r) {
      h = mod((c.g - c.b) / d, 6.0);
    } else if (cmax == c.g) {
      h = (c.b - c.r) / d + 2.0;
    } else {
      h = (c.r - c.g) / d + 4.0;
    }
    h /= 6.0;
    if (h < 0.0) h += 1.0;
  }
  return vec3(h, clamp(s, 0.0, 1.0), clamp(l, 0.0, 1.0));
}

float hue2rgb(float p, float q, float t) {
  if (t < 0.0) t += 1.0;
  if (t > 1.0) t -= 1.0;
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 hslToRgb(vec3 hsl) {
  float h = hsl.x;
  float s = hsl.y;
  float l = hsl.z;
  if (s < 1e-5) return vec3(l);
  float q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
  float p = 2.0 * l - q;
  return vec3(
    hue2rgb(p, q, h + 1.0 / 3.0),
    hue2rgb(p, q, h),
    hue2rgb(p, q, h - 1.0 / 3.0)
  );
}

float hueDist(float a, float b) {
  float d = abs(a - b);
  return min(d, 1.0 - d);
}

vec3 applyHslBand(vec3 hsl, float center, vec3 adj) {
  float mag = abs(adj.x) + abs(adj.y) + abs(adj.z);
  if (mag < 0.001) return vec3(0.0);
  float w = 1.0 - smoothstep(0.0, 0.11, hueDist(hsl.x, center));
  return adj * w;
}

vec3 applyHslMixer(vec3 rgb) {
  vec3 hsl = rgbToHsl(clamp(rgb, 0.0, 1.0));
  if (hsl.y < 0.02) return rgb;

  vec3 d = vec3(0.0);
  d += applyHslBand(hsl, 0.000, u_hsl[0]); // red
  d += applyHslBand(hsl, 0.075, u_hsl[1]); // orange
  d += applyHslBand(hsl, 0.160, u_hsl[2]); // yellow
  d += applyHslBand(hsl, 0.330, u_hsl[3]); // green
  d += applyHslBand(hsl, 0.500, u_hsl[4]); // aqua
  d += applyHslBand(hsl, 0.630, u_hsl[5]); // blue
  d += applyHslBand(hsl, 0.770, u_hsl[6]); // purple
  d += applyHslBand(hsl, 0.890, u_hsl[7]); // magenta

  hsl.x = fract(hsl.x + d.x * 0.09);
  hsl.y = clamp(hsl.y * (1.0 + d.y), 0.0, 1.0);
  hsl.z = clamp(hsl.z + d.z * 0.25 * hsl.y, 0.0, 1.0);
  return hslToRgb(hsl);
}

vec3 applyWarmthTint(vec3 c, float temp, float tint) {
  // Warm/cool shifts red & blue opponent; tint shifts green/magenta
  c.r *= 1.0 + temp * 0.22 + tint * 0.08;
  c.g *= 1.0 - tint * 0.14;
  c.b *= 1.0 - temp * 0.22 + tint * 0.08;
  return c;
}

vec3 applyTone(vec3 c, float expVal, float bright, float cont, float hi, float sh, float wh, float bl) {
  // Exposure in EV stops
  if (abs(expVal) > 1e-4) {
    // EV is defined on linear light. Use a gamma approximation and roll off bright highlights.
    c *= pow(2.0, expVal / 2.2);
    if(expVal > 0.0){ vec3 excess=max(c-0.78,0.0); c=min(c,vec3(0.78))+excess/(1.0+excess*3.0*min(expVal,1.0)); }
  }
  // Brightness (gentle midtone gamma shift)
  if (abs(bright) > 1e-4) {
    float g = pow(2.0, -bright * 0.65);
    c = pow(max(c, vec3(1e-5)), vec3(g));
  }
  // Highlights & Shadows with smooth luminance masks
  float l = luma(clamp(c, 0.0, 1.0));
  if (abs(sh) > 1e-4) {
    float sm = pow(max(1.0 - smoothstep(0.0, 0.68, l), 1e-5), 1.4);
    c += sh * 0.28 * sm * (1.0 - c * 0.35);
  }
  if (abs(hi) > 1e-4) {
    float hm = pow(max(smoothstep(0.32, 1.0, l), 1e-5), 1.35);
    c += hi * 0.28 * hm * (0.35 + c * 0.65);
  }
  // Whites & Blacks endpoint shifts
  if (abs(wh) > 1e-4) {
    float wm = smoothstep(0.55, 1.0, luma(clamp(c, 0.0, 1.0)));
    c += wh * 0.22 * wm;
  }
  if (abs(bl) > 1e-4) {
    float bm = 1.0 - smoothstep(0.0, 0.42, luma(clamp(c, 0.0, 1.0)));
    c += bl * 0.20 * bm;
  }
  // Contrast around middle grey
  if (abs(cont) > 1e-4) {
    float cf = 1.0 + cont * 0.55;
    c = (c - 0.5) * cf + 0.5;
  }
  return c;
}

vec3 applySatVib(vec3 c, float sat, float vib) {
  float l = luma(c);
  vec3 gray = vec3(l);
  if (abs(vib) > 1e-4) {
    float cmax = max(c.r, max(c.g, c.b));
    float cmin = min(c.r, min(c.g, c.b));
    float currentSat = cmax - cmin;
    float vibFactor = (1.0 - currentSat) * vib * 0.75;
    c = mix(gray, c, max(0.0, 1.0 + vibFactor));
  }
  if (abs(sat) > 1e-4) {
    c = mix(gray, c, max(0.0, 1.0 + sat));
  }
  return c;
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec4 texel = texture2D(u_tex, v_uv);
  float alpha = texel.a;
  vec3 base = texel.rgb;

  // Neighborhood taps for Sharpness, Texture, Clarity
  vec3 sharpDelta = vec3(0.0);
  if (abs(u_adjSharpness) > 1e-4 || abs(u_fTexture) > 1e-4 || abs(u_fClarity) > 1e-4) {
    vec2 t1 = u_texelSize;
    vec3 blur1 = (
      texture2D(u_tex, v_uv + vec2(t1.x, 0.0)).rgb +
      texture2D(u_tex, v_uv - vec2(t1.x, 0.0)).rgb +
      texture2D(u_tex, v_uv + vec2(0.0, t1.y)).rgb +
      texture2D(u_tex, v_uv - vec2(0.0, t1.y)).rgb
    ) * 0.25;
    sharpDelta = base - blur1;
  }

  // Stage 1: User Adjustments
  vec3 adj = base;
  if (abs(u_adjSharpness) > 1e-4) {
    adj += sharpDelta * (u_adjSharpness * 1.15);
  }
  adj = applyTone(adj, u_adjExposure, u_adjBrightness, u_adjContrast, u_adjHighlights, u_adjShadows, 0.0, 0.0);
  adj = applyWarmthTint(adj, u_adjWarmth, u_adjTint);
  adj = applySatVib(adj, u_adjSaturation, 0.0);
  adj = clamp(adj, 0.0, 1.0);

  // Stage 2: Filter preset (mixed by intensity)
  vec3 outCol = adj;
  if (u_filterMix > 0.001) {
    vec3 f = adj;

    // Fine texture & wider clarity local contrast
    if (abs(u_fTexture) > 1e-4) {
      f += sharpDelta * (u_fTexture * 0.75);
    }
    if (abs(u_fClarity) > 1e-4) {
      vec2 t2 = u_texelSize * 3.5;
      vec3 blur2 = (
        texture2D(u_tex, v_uv + vec2(t2.x, t2.y)).rgb +
        texture2D(u_tex, v_uv + vec2(-t2.x, t2.y)).rgb +
        texture2D(u_tex, v_uv + vec2(t2.x, -t2.y)).rgb +
        texture2D(u_tex, v_uv + vec2(-t2.x, -t2.y)).rgb
      ) * 0.25;
      float midMask = 4.0 * luma(clamp(f, 0.0, 1.0)) * (1.0 - luma(clamp(f, 0.0, 1.0)));
      f += (base - blur2) * (u_fClarity * 0.55) * (0.35 + 0.65 * midMask);
    }

    // Dehaze (positive deepens blacks + boosts contrast/sat; negative adds soft atmospheric veil)
    if (abs(u_fDehaze) > 1e-4) {
      if (u_fDehaze > 0.0) {
        f = (f - u_fDehaze * 0.14) / max(0.35, 1.0 - u_fDehaze * 0.18);
        f = applySatVib(f, u_fDehaze * 0.25, 0.0);
      } else {
        float haze = -u_fDehaze * 0.22;
        f = mix(f, vec3(0.86, 0.88, 0.90), haze * (1.0 - 0.35 * luma(clamp(f, 0.0, 1.0))));
        f = applySatVib(f, -haze * 0.35, 0.0);
      }
    }

    f = applyTone(f, u_fExposure, 0.0, u_fContrast, u_fHighlights, u_fShadows, u_fWhites, u_fBlacks);
    f = applyWarmthTint(f, u_fTemp, u_fTint);

    // Tone curve hints from browser-read recipes
    if (u_fSCurve > 0.5) {
      vec3 fc = clamp(f, 0.0, 1.0);
      f = mix(fc, fc * fc * (3.0 - 2.0 * fc), 0.38);
    }
    if (u_fLiftedBlacks > 0.5) {
      f = f * 0.91 + 0.065;
    }

    f = applySatVib(f, u_fSaturation, u_fVibrance);
    f = applyHslMixer(f);

    // Preset vignette (can darken < 0 or brighten > 0)
    if (abs(u_fVignette) > 1e-4) {
      float dist = length((v_uv - 0.5) * vec2(1.15, 1.15));
      float vig = smoothstep(0.32, 0.92, dist);
      f *= clamp(1.0 + u_fVignette * 0.85 * vig, 0.0, 1.4);
    }

    // Deterministic film grain tied to UV so preview & export stay identical
    if (u_fGrain > 1e-4) {
      float g1 = hash12(floor(v_uv * 900.0) + 17.3);
      float g2 = hash12(floor(v_uv * 1350.0) + 53.7);
      float n = (g1 * 0.65 + g2 * 0.35) - 0.5;
      float midG = 1.0 - 0.45 * abs(luma(clamp(f, 0.0, 1.0)) * 2.0 - 1.0);
      f += n * u_fGrain * 0.16 * midG;
    }

    outCol = mix(adj, clamp(f, 0.0, 1.0), u_filterMix);
  }

  // Stage 3: User Vignette (0..100)
  if (u_adjVignette > 1e-4) {
    float dist = length((v_uv - 0.5) * vec2(1.15, 1.15));
    float vig = smoothstep(0.30, 0.92, dist);
    outCol *= 1.0 - u_adjVignette * 0.72 * vig;
  }

  gl_FragColor = vec4(clamp(outCol, 0.0, 1.0), alpha);
}
`;

type GlContextBundle = {
  gl: WebGLRenderingContext;
  canvas: HTMLCanvasElement;
  program: WebGLProgram;
  texture: WebGLTexture;
  uniforms: Record<string, WebGLUniformLocation | null>;
  maxTexSize: number;
};

let sharedGl: GlContextBundle | null | undefined;

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const s = gl.createShader(type);
  if (!s) return null;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.warn('Shader compile error:', gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function getGlBundle(): GlContextBundle | null {
  if (sharedGl !== undefined) return sharedGl;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl', {
      preserveDrawingBuffer: true,
      premultipliedAlpha: false,
      antialias: false,
    });
    if (!gl) {
      sharedGl = null;
      return null;
    }
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      sharedGl = null;
      return null;
    }
    const program = gl.createProgram();
    if (!program) {
      sharedGl = null;
      return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn('Program link error:', gl.getProgramInfoLog(program));
      sharedGl = null;
      return null;
    }

    const posLoc = gl.getAttribLocation(program, 'a_pos');
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    if (!texture) {
      sharedGl = null;
      return null;
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const uniformNames = [
      'u_tex',
      'u_texelSize',
      'u_adjExposure',
      'u_adjBrightness',
      'u_adjContrast',
      'u_adjHighlights',
      'u_adjShadows',
      'u_adjSaturation',
      'u_adjWarmth',
      'u_adjTint',
      'u_adjSharpness',
      'u_adjVignette',
      'u_filterMix',
      'u_fExposure',
      'u_fContrast',
      'u_fHighlights',
      'u_fShadows',
      'u_fWhites',
      'u_fBlacks',
      'u_fTemp',
      'u_fTint',
      'u_fVibrance',
      'u_fSaturation',
      'u_fTexture',
      'u_fClarity',
      'u_fDehaze',
      'u_fGrain',
      'u_fVignette',
      'u_fLiftedBlacks',
      'u_fSCurve',
      'u_hsl[0]',
    ];
    const uniforms: Record<string, WebGLUniformLocation | null> = {};
    for (const name of uniformNames) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }

    const maxTexSize = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096);
    sharedGl = { gl, canvas, program, texture, uniforms, maxTexSize };
    return sharedGl;
  } catch {
    sharedGl = null;
    return null;
  }
}

export function getMaxExportLongEdge(): number {
  const bundle = getGlBundle();
  return bundle ? bundle.maxTexSize : 4096;
}

function packHslUniform(preset: Grade | null): Float32Array {
  const arr = new Float32Array(24);
  if (!preset?.hsl) return arr;
  HSL_CHANNELS.forEach((ch, idx) => {
    const val = preset.hsl?.[ch];
    if (!val) return;
    arr[idx * 3] = (val.h ?? 0) / 100;
    arr[idx * 3 + 1] = (val.s ?? 0) / 100;
    arr[idx * 3 + 2] = (val.l ?? 0) / 100;
  });
  return arr;
}

function applyPixelsWebGL(
  sourceCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  adjust: AdjustValues,
  preset: Grade | null,
  filterMix: number,
): boolean {
  const bundle = getGlBundle();
  if (!bundle || bundle.gl.isContextLost()) return false;
  const { gl, canvas: glCanvas, program, texture, uniforms } = bundle;
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  if (w > bundle.maxTexSize || h > bundle.maxTexSize) return false;

  if (glCanvas.width !== w || glCanvas.height !== h) {
    glCanvas.width = w;
    glCanvas.height = h;
  }

  gl.viewport(0, 0, w, h);
  gl.useProgram(program);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);

  gl.uniform1i(uniforms['u_tex'], 0);
  gl.uniform2f(uniforms['u_texelSize'], 1 / Math.max(1, w), 1 / Math.max(1, h));

  // User Adjustments
  gl.uniform1f(uniforms['u_adjExposure'], (adjust.exposure / 100) * 1.8);
  gl.uniform1f(uniforms['u_adjBrightness'], adjust.brightness / 100);
  gl.uniform1f(uniforms['u_adjContrast'], adjust.contrast / 100);
  gl.uniform1f(uniforms['u_adjHighlights'], adjust.highlights / 100);
  gl.uniform1f(uniforms['u_adjShadows'], adjust.shadows / 100);
  gl.uniform1f(uniforms['u_adjSaturation'], adjust.saturation / 100);
  gl.uniform1f(uniforms['u_adjWarmth'], adjust.warmth / 100);
  gl.uniform1f(uniforms['u_adjTint'], adjust.tint / 100);
  gl.uniform1f(uniforms['u_adjSharpness'], adjust.sharpness / 100);
  gl.uniform1f(uniforms['u_adjVignette'], adjust.vignette / 100);

  // Preset
  const v = preset?.values;
  gl.uniform1f(uniforms['u_filterMix'], preset ? filterMix : 0);
  gl.uniform1f(uniforms['u_fExposure'], v?.exposure ?? 0);
  gl.uniform1f(uniforms['u_fContrast'], (v?.contrast ?? 0) / 100);
  gl.uniform1f(uniforms['u_fHighlights'], (v?.highlights ?? 0) / 100);
  gl.uniform1f(uniforms['u_fShadows'], (v?.shadows ?? 0) / 100);
  gl.uniform1f(uniforms['u_fWhites'], (v?.whites ?? 0) / 100);
  gl.uniform1f(uniforms['u_fBlacks'], (v?.blacks ?? 0) / 100);
  gl.uniform1f(uniforms['u_fTemp'], (v?.temp ?? 0) / 100);
  gl.uniform1f(uniforms['u_fTint'], (v?.tint ?? 0) / 100);
  gl.uniform1f(uniforms['u_fVibrance'], (v?.vibrance ?? 0) / 100);
  gl.uniform1f(uniforms['u_fSaturation'], (v?.saturation ?? 0) / 100);
  gl.uniform1f(uniforms['u_fTexture'], (v?.texture ?? 0) / 100);
  gl.uniform1f(uniforms['u_fClarity'], (v?.clarity ?? 0) / 100);
  gl.uniform1f(uniforms['u_fDehaze'], (v?.dehaze ?? 0) / 100);
  gl.uniform1f(uniforms['u_fGrain'], (v?.grain ?? 0) / 100);
  gl.uniform1f(uniforms['u_fVignette'], (v?.vignette ?? 0) / 100);
  gl.uniform1f(uniforms['u_fLiftedBlacks'], preset?.curve?.liftedBlacks ? 1 : 0);
  gl.uniform1f(uniforms['u_fSCurve'], preset?.curve?.sCurve ? 1 : 0);
  gl.uniform3fv(uniforms['u_hsl[0]'], packHslUniform(preset));

  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return false;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(glCanvas, 0, 0, w, h);
  return true;
}

// Approximate CPU fallback in case WebGL is unavailable
function applyPixelsFallback(
  sourceCanvas: HTMLCanvasElement,
  targetCanvas: HTMLCanvasElement,
  adjust: AdjustValues,
  preset: Grade | null,
  filterMix: number,
): void {
  const ctx = targetCanvas.getContext('2d', { willReadFrequently: true });
  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || !srcCtx) return;
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const img = srcCtx.getImageData(0, 0, w, h);
  const d = img.data;

  const v = preset?.values ?? {};
  const unit = (x = 0) => (x / 100) * filterMix;
  const clamp = (x: number) => Math.max(0, Math.min(1, x));
  const ev = adjust.exposure * 0.018 + (v.exposure ?? 0) * filterMix;
  const gain = 2 ** (ev / 2.2),
    gamma = 2 ** (-adjust.brightness * 0.0065);
  const contrast = 1 + (adjust.contrast / 100 + unit(v.contrast)) * 0.55;
  const temp = adjust.warmth / 100 + unit(v.temp),
    tint = adjust.tint / 100 + unit(v.tint);
  const haze = unit(v.dehaze),
    sat = 1 + adjust.saturation / 100 + unit(v.saturation) + haze * 0.2;
  const shadows = adjust.shadows / 100 + unit(v.shadows),
    highlights = adjust.highlights / 100 + unit(v.highlights);
  const detail = adjust.sharpness * 0.0115 + unit(v.texture) * 0.75 + unit(v.clarity) * 0.55;
  const original = detail ? d.slice() : d;
  const channels = packHslUniform(preset);
  const centers = [0, 0.075, 0.16, 0.33, 0.5, 0.63, 0.77, 0.89];
  function tone(x: number) {
    let y = (x / 255) ** gamma * gain;
    if (ev > 0 && y > 0.78) y = 0.78 + (y - 0.78) / (1 + (y - 0.78) * 3 * Math.min(ev, 1));
    return y;
  }
  for (let i = 0; i < d.length; i += 4) {
    const x = (i / 4) % w,
      y = Math.floor(i / 4 / w);
    const radius = Math.hypot(x / w - 0.5, y / h - 0.5);
    const edge = clamp((radius * 1.15 - 0.32) / 0.6);
    const vignette =
      1 + edge * edge * (3 - 2 * edge) * (unit(v.vignette) * 0.85 - adjust.vignette * 0.0072);
    const lum = clamp(((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255) * gain);
    const shift =
      shadows * 0.28 * clamp(1 - lum / 0.68) ** 2 +
      highlights * 0.28 * clamp((lum - 0.32) / 0.68) ** 2 +
      unit(v.whites) * 0.22 * clamp((lum - 0.55) / 0.45) +
      unit(v.blacks) * 0.2 * clamp(1 - lum / 0.42);
    let r = tone(d[i]),
      g = tone(d[i + 1]),
      b = tone(d[i + 2]);
    const mid = r * 0.2126 + g * 0.7152 + b * 0.0722;
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    const intensity = sat * (1 + unit(v.vibrance) * (1 - clamp(spread)) * 0.75);
    r = (mid + (r - mid) * intensity + shift) * (1 + temp * 0.22 + tint * 0.08);
    g = (mid + (g - mid) * intensity + shift) * (1 - tint * 0.14);
    b = (mid + (b - mid) * intensity + shift) * (1 - temp * 0.22 + tint * 0.08);
    if (preset?.hsl && spread > 0.01) {
      const hi = Math.max(r, g, b),
        lo = Math.min(r, g, b),
        delta = hi - lo;
      const hue =
        ((hi === r ? (g - b) / delta : hi === g ? 2 + (b - r) / delta : 4 + (r - g) / delta) / 6 +
          1) %
        1;
      let dh = 0,
        ds = 0,
        dl = 0;
      for (let j = 0; j < 8; j++) {
        const dist = Math.abs(hue - centers[j]),
          weight = clamp(1 - Math.min(dist, 1 - dist) / 0.11) * filterMix;
        dh += weight * channels[j * 3];
        ds += weight * channels[j * 3 + 1];
        dl += weight * channels[j * 3 + 2];
      }
      const light = (hi + lo) / 2 + dl * 0.25 * delta;
      const component = (offset: number) =>
        light +
        (clamp(Math.abs(((hue + dh * 0.09 + offset + 1) % 1) * 6 - 3) - 1) - 0.5) *
          delta *
          (1 + ds);
      r = component(0);
      g = component(2 / 3);
      b = component(1 / 3);
    }
    const noise = ((Math.sin(i * 17.13) * 43758.5453) % 1) * unit(v.grain) * 0.07;
    for (let j = 0; j < 3; j++) {
      const k = i + j;
      let col = j === 0 ? r : j === 1 ? g : b;
      if (detail && x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        col +=
          (detail *
            (original[k] -
              (original[k - 4] + original[k + 4] + original[k - w * 4] + original[k + w * 4]) *
                0.25)) /
          255;
      }
      col = (col - 0.5) * contrast + 0.5 + haze * (col * 0.18 - 0.14);
      if (preset?.curve?.sCurve) col += filterMix * 0.38 * (col * col * (3 - 2 * col) - col);
      if (preset?.curve?.liftedBlacks) col += filterMix * (0.065 - col * 0.09);
      d[k] = 255 * (col * vignette + noise);
    }
  }
  ctx.putImageData(img, 0, 0);
}

export function drawTextItems(
  ctx: CanvasRenderingContext2D,
  texts: TextItem[],
  width: number,
  height: number,
): void {
  if (!texts.length) return;
  for (const item of texts) {
    if (!item.text.trim()) continue;
    const fontSize = Math.max(10, (item.size / 100) * height);
    const lineHeight = fontSize * 1.2;
    const lines = item.text.split('\n');

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, item.opacity / 100));
    const fontFamily =
      item.font === 'system-ui' ? 'system-ui, sans-serif' : `"${item.font}", system-ui, sans-serif`;
    ctx.font = `600 ${fontSize}px ${fontFamily}`;
    ctx.fillStyle = item.color;
    ctx.textAlign = item.align;
    ctx.textBaseline = 'middle';

    // Subtle readability shadow only when drawn on the photo
    ctx.shadowColor = 'rgba(0,0,0,0.32)';
    ctx.shadowBlur = Math.max(2, fontSize * 0.14);
    ctx.shadowOffsetY = Math.max(1, fontSize * 0.04);

    const cx = item.x * width;
    const cy = item.y * height;
    const totalH = (lines.length - 1) * lineHeight;
    lines.forEach((line, idx) => {
      ctx.fillText(line, cx, cy - totalH / 2 + idx * lineHeight);
    });
    ctx.restore();
  }
}

export type RenderOptions = {
  source: ImageBitmap | HTMLCanvasElement;
  target: HTMLCanvasElement;
  editState: EditState;
  width: number;
  height: number;
  showOriginal?: boolean;
  includeCrop?: boolean;
  includeText?: boolean;
  fillBackground?: string;
};

let scratchCanvas: HTMLCanvasElement | null = null;
function getScratchCanvas(): HTMLCanvasElement {
  return (scratchCanvas ??= document.createElement('canvas'));
}

/**
 * Unified non-destructive render pipeline.
 * Render order: orientation -> straighten -> crop -> adjustments -> filter -> vignette -> text
 */
export function renderPhoto(opts: RenderOptions): void {
  const {
    source,
    target,
    editState,
    width,
    height,
    showOriginal = false,
    includeCrop = true,
    includeText = true,
    fillBackground,
  } = opts;

  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));

  if (target.width !== w || target.height !== h) {
    target.width = w;
    target.height = h;
  }

  if (showOriginal) {
    const ctx = target.getContext('2d');
    if (!ctx) return;
    drawOrientedFrame(ctx, source, 0, 0, { x: false, y: false }, null, w, h, fillBackground);
    return;
  }

  const scratch = getScratchCanvas();
  if (scratch.width !== w || scratch.height !== h) {
    scratch.width = w;
    scratch.height = h;
  }
  const sCtx = scratch.getContext('2d');
  if (!sCtx) return;

  // Step 1–3: Orientation -> Straighten -> Crop
  drawOrientedFrame(
    sCtx,
    source,
    editState.rotation,
    editState.straighten,
    editState.flip,
    includeCrop ? editState.crop : null,
    w,
    h,
  );

  lensBlur(scratch, editState.adjust);
  // Reuse the same effects pipeline for manual controls and catalogue looks.
  const { whites, blacks, vibrance, texture, clarity, dehaze, grain } = editState.adjust;
  const manual = { whites, blacks, vibrance, texture, clarity, dehaze, grain };
  if (Object.values(manual).some(Boolean)) {
    const { vignette: _vignette, ...rest } = editState.adjust;
    const base = { ...rest, vignette: 0 };
    const effect = { values: manual };
    if (!applyPixelsWebGL(scratch, target, base, effect, 1))
      applyPixelsFallback(scratch, target, base, effect, 1);
    sCtx.clearRect(0, 0, w, h);
    sCtx.drawImage(target, 0, 0);
  }
  const adjust = Object.values(manual).some(Boolean)
    ? { ...DEFAULT_ADJUST, vignette: editState.adjust.vignette }
    : editState.adjust;
  // Step 4–6: Adjustments -> Filter -> Vignette
  const preset = editState.filter ? getPresetById(editState.filter.id) : null;
  const filterMix = editState.filter ? editState.filter.intensity / 100 : 0;

  const usedWebGL = applyPixelsWebGL(scratch, target, adjust, preset, filterMix);
  if (!usedWebGL) {
    applyPixelsFallback(scratch, target, adjust, preset, filterMix);
  }

  // Fill background behind transparent regions (e.g. JPEG export)
  if (fillBackground) {
    const tCtx = target.getContext('2d');
    if (tCtx) {
      tCtx.save();
      tCtx.globalCompositeOperation = 'destination-over';
      tCtx.fillStyle = fillBackground;
      tCtx.fillRect(0, 0, w, h);
      tCtx.restore();
    }
  }

  // Step 7: Text overlay
  if (includeText && editState.texts.length > 0) {
    const tCtx = target.getContext('2d');
    if (tCtx) {
      drawTextItems(tCtx, editState.texts, w, h);
    }
  }
}

/**
 * Generates a small filter thumbnail preview data URL for the Filter strip.
 */
export function renderFilterThumbnail(
  source: HTMLCanvasElement,
  presetId: string | null,
  adjust: AdjustValues,
): string {
  const thumbW = 360;
  const aspect = source.width / Math.max(1, source.height);
  const w = aspect >= 1 ? thumbW : Math.max(48, Math.round(thumbW * aspect));
  const h = aspect >= 1 ? Math.max(48, Math.round(thumbW / aspect)) : thumbW;

  const tmpSrc = document.createElement('canvas');
  tmpSrc.width = w;
  tmpSrc.height = h;
  const sCtx = tmpSrc.getContext('2d');
  if (sCtx) {
    sCtx.drawImage(source, 0, 0, w, h);
  }

  const tmpOut = document.createElement('canvas');
  tmpOut.width = w;
  tmpOut.height = h;
  const preset = presetId ? getPresetById(presetId) : null;
  const ok = applyPixelsWebGL(tmpSrc, tmpOut, adjust, preset, preset ? 1 : 0);
  if (!ok) {
    applyPixelsFallback(tmpSrc, tmpOut, adjust, preset, preset ? 1 : 0);
  }
  return tmpOut.toDataURL('image/jpeg', 0.9);
}
