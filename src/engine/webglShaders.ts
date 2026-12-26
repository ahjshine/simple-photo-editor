import type { HslChannel, Preset } from '../types/editor';
import { FRAGMENT_SHADER, VERTEX_SHADER } from './shaderSources';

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
