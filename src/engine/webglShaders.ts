import type { HslChannel, Preset } from '../types/editor';

export type Grade = Pick<Preset, 'values'> & Partial<Pick<Preset, 'curve' | 'hsl'>>;

export const HSL_CHANNELS: HslChannel[] = [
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

export type GlContextBundle = {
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

export function getGlBundle(): GlContextBundle | null {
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

export function packHslUniform(preset: Grade | null): Float32Array {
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
