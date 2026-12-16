import { ColorManagement, ShaderChunk, Vector3 } from 'three';

// Everything the Shader tab knows about GLSL lives here: the declarations
// three.js puts in front of a ShaderMaterial source, the compile check that
// mirrors them, the lint, and the starting templates.
//
// The prefixes below were written to match three.js 0.187
// (src/renderers/webgl/WebGLProgram.js). When the three.js version changes,
// re-read that file: a prefix that drifts from the real one turns into
// shader errors the preview does not show, or errors it invents.

export type Stage = 'vertex' | 'fragment';
export type MeshKind = 'sphere' | 'cube' | 'plane' | 'character' | 'knot';

export type ShaderTemplate = {
  id: string;
  title: string;
  note: string;
  parameter: string;
  mesh: MeshKind;
  colorA: string;
  colorB: string;
  vertex: string | null;
  fragment: string;
};

const PRECISION = [
  'float', 'int', 'sampler2D', 'samplerCube', 'sampler3D', 'sampler2DArray',
  'sampler2DShadow', 'samplerCubeShadow', 'sampler2DArrayShadow', 'isampler2D',
  'isampler3D', 'isamplerCube', 'isampler2DArray', 'usampler2D', 'usampler3D',
  'usamplerCube', 'usampler2DArray',
]
  .map((t) => 'precision highp ' + t + ';')
  .join('\n');

const resolveChunk = (name: string, depth = 0): string => {
  const chunk = (ShaderChunk as Record<string, string>)[name];
  if (typeof chunk !== 'string' || depth > 8) return '#error unknown shader chunk ' + name;
  return chunk.replace(/^[ \t]*#include +<([\w\d./]+)>/gm, (_m, inner: string) =>
    resolveChunk(inner, depth + 1)
  );
};

function luminanceFunction(): string {
  const c = new Vector3();
  ColorManagement.getLuminanceCoefficients(c);
  return [
    'float luminance( const in vec3 rgb ) {',
    '\tconst vec3 weights = vec3( ' + c.x.toFixed(4) + ', ' + c.y.toFixed(4) + ', ' + c.z.toFixed(4) + ' );',
    '\treturn dot( weights, rgb );',
    '}',
  ].join('\n');
}

export function vertexPrefix(): string {
  return [
    '#version 300 es',
    '#define attribute in',
    '#define varying out',
    '#define texture2D texture',
    PRECISION,
    '#define SHADER_TYPE ShaderMaterial',
    '#define SHADER_NAME ugds',
    'uniform mat4 modelMatrix;',
    'uniform mat4 modelViewMatrix;',
    'uniform mat4 projectionMatrix;',
    'uniform mat4 viewMatrix;',
    'uniform mat3 normalMatrix;',
    'uniform vec3 cameraPosition;',
    'uniform bool isOrthographic;',
    'attribute vec3 position;',
    'attribute vec3 normal;',
    'attribute vec2 uv;',
    '',
  ].join('\n');
}

export function fragmentPrefix(transparent: boolean): string {
  return [
    '#version 300 es',
    '#define varying in',
    'layout(location = 0) out highp vec4 pc_fragColor;',
    '#define gl_FragColor pc_fragColor',
    '#define gl_FragDepthEXT gl_FragDepth',
    '#define texture2D texture',
    '#define textureCube texture',
    '#define texture2DProj textureProj',
    '#define texture2DLodEXT textureLod',
    '#define texture2DProjLodEXT textureProjLod',
    '#define textureCubeLodEXT textureLod',
    '#define texture2DGradEXT textureGrad',
    '#define texture2DProjGradEXT textureProjGrad',
    '#define textureCubeGradEXT textureGrad',
    PRECISION,
    '#define SHADER_TYPE ShaderMaterial',
    '#define SHADER_NAME ugds',
    transparent ? '' : '#define OPAQUE',
    'uniform mat4 viewMatrix;',
    'uniform vec3 cameraPosition;',
    'uniform bool isOrthographic;',
    resolveChunk('colorspace_pars_fragment'),
    'vec4 linearToOutputTexel( vec4 value ) {',
    '\treturn sRGBTransferOETF( vec4( value.rgb, value.a ) );',
    '}',
    luminanceFunction(),
    '',
  ].join('\n');
}

const INCLUDE = /^[ \t]*#include +<([\w\d./]+)>/;

type Expanded = { source: string; origin: (number | string)[] };

/// Replaces #include lines with the chunk they name, and remembers for every
/// output line whether it came from the editor (its line number) or from a
/// chunk (the chunk name), so a compiler error can be reported against the
/// line the user is looking at.
export function expandIncludes(source: string): Expanded {
  const out: string[] = [];
  const origin: (number | string)[] = [];
  source.split('\n').forEach((line, i) => {
    const m = INCLUDE.exec(line);
    if (!m) {
      out.push(line);
      origin.push(i + 1);
      return;
    }
    const chunk = (ShaderChunk as Record<string, string>)[m[1]];
    if (typeof chunk !== 'string') {
      out.push('#error unknown shader chunk ' + m[1]);
      origin.push(i + 1);
      return;
    }
    for (const l of chunk.replace(/\n$/, '').split('\n')) {
      out.push(l);
      origin.push('<' + m[1] + '>');
    }
  });
  return { source: out.join('\n'), origin };
}

export type ShaderIssue = {
  stage: Stage | 'link';
  line: number | null;
  where: string;
  message: string;
  blocking: boolean;
};

function compileStage(
  gl: WebGL2RenderingContext,
  type: number,
  prefix: string,
  body: string,
  stage: Stage
): { shader: WebGLShader | null; issues: ShaderIssue[] } {
  const shader = gl.createShader(type);
  if (!shader) {
    return {
      shader: null,
      issues: [
        { stage, line: null, where: stage, message: 'The browser could not create a shader object.', blocking: true },
      ],
    };
  }
  const expanded = expandIncludes(body);
  const prefixLines = prefix.split('\n').length - 1;
  gl.shaderSource(shader, prefix + expanded.source);
  gl.compileShader(shader);
  const ok = gl.getShaderParameter(shader, gl.COMPILE_STATUS) === true;
  const log = (gl.getShaderInfoLog(shader) || '').trim();
  const issues: ShaderIssue[] = [];

  for (const raw of log.split('\n')) {
    const text = raw.trim();
    if (!text) continue;
    const m = /^(ERROR|WARNING):\s*\d+:(\d+):\s*(.*)$/.exec(text);
    if (!m) {
      if (!ok) issues.push({ stage, line: null, where: stage, message: text, blocking: true });
      continue;
    }
    const bodyLine = Number(m[2]) - prefixLines;
    const blocking = !ok;
    if (bodyLine < 1) {
      issues.push({ stage, line: null, where: 'three.js prefix', message: m[3], blocking });
      continue;
    }
    const origin = expanded.origin[bodyLine - 1];
    if (typeof origin === 'number') {
      issues.push({ stage, line: origin, where: stage + ' line ' + origin, message: m[3], blocking });
    } else {
      issues.push({ stage, line: null, where: String(origin), message: m[3], blocking });
    }
  }

  if (!ok && issues.length === 0) {
    issues.push({
      stage,
      line: null,
      where: stage,
      message: 'The shader did not compile and the driver gave no message.',
      blocking: true,
    });
  }
  return { shader, issues };
}

/// Compiles and links the pair exactly as three.js will, with the same
/// declarations in front. Returns the compiler's findings; an empty list means
/// the shader is ready to be put on the material.
export function validateProgram(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  transparent: boolean
): ShaderIssue[] {
  const v = compileStage(gl, gl.VERTEX_SHADER, vertexPrefix(), vertex, 'vertex');
  const f = compileStage(gl, gl.FRAGMENT_SHADER, fragmentPrefix(transparent), fragment, 'fragment');
  const issues = [...v.issues, ...f.issues];

  if (v.shader && f.shader) {
    const program = gl.createProgram();
    if (program) {
      gl.attachShader(program, v.shader);
      gl.attachShader(program, f.shader);
      gl.linkProgram(program);
      if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true) {
        const log = (gl.getProgramInfoLog(program) || '').trim();
        issues.push({
          stage: 'link',
          line: null,
          where: 'link',
          message: log || 'The two stages did not link and the driver gave no message.',
          blocking: true,
        });
      }
      gl.deleteProgram(program);
    } else {
      issues.push({stage:'link',line:null,where:'link',message:'WebGL could not create a program.',blocking:true});
    }
  }
  if (v.shader) gl.deleteShader(v.shader);
  if (f.shader) gl.deleteShader(f.shader);
  return issues;
}

export type Lint = { level: 'warn' | 'info'; text: string };

const VERTEX_PROVIDED = [
  'modelMatrix', 'modelViewMatrix', 'projectionMatrix', 'viewMatrix', 'normalMatrix',
  'cameraPosition', 'isOrthographic', 'position', 'normal', 'uv',
];
const FRAGMENT_PROVIDED = [
  'viewMatrix', 'cameraPosition', 'isOrthographic', 'linearToOutputTexel', 'luminance',
];

export function lintShader(stage: Stage, source: string): Lint[] {
  const out: Lint[] = [];
  const provided = stage === 'vertex' ? VERTEX_PROVIDED : FRAGMENT_PROVIDED;

  for (const name of provided) {
    const re = new RegExp(
      '\\b(uniform|attribute|in|out)\\s+(?:highp\\s+|mediump\\s+|lowp\\s+)?\\w+\\s+' + name + '\\b'
    );
    if (re.test(source)) {
      out.push({
        level: 'warn',
        text:
          name + ' is already declared by three.js in every ShaderMaterial ' + stage + ' shader. Remove the declaration.',
      });
    }
  }

  if (/^\s*#version/m.test(source)) {
    out.push({
      level: 'warn',
      text: 'Remove the #version line. three.js puts "#version 300 es" in front of the source, and a second one does not compile.',
    });
  }
  if (/^\s*precision\s/m.test(source)) {
    out.push({
      level: 'info',
      text: 'three.js already sets precision (highp by default). Your own precision statement is allowed, and rarely needed.',
    });
  }

  const es1 = ['varying', 'attribute', 'gl_FragColor', 'texture2D'].filter((w) =>
    new RegExp('\\b' + w + '\\b').test(source)
  );
  if (es1.length) {
    out.push({
      level: 'info',
      text:
        'three.js maps ' + es1.join(', ') + ' to GLSL ES 3.00. Check input, output and texture declarations when porting.',
    });
  }

  if (/\b(dFdx|dFdy|fwidth)\b/.test(source)) {
    out.push({
      level: 'info',
      text: 'Derivative functions are core in WebGL2 and need OES_standard_derivatives on WebGL1.',
    });
  }

  if (stage === 'fragment' && !/#include\s*<colorspace_fragment>/.test(source)) {
    out.push({
      level: 'warn',
      text: 'No #include <colorspace_fragment>: linear colours go straight to the sRGB framebuffer and come out too dark.',
    });
  }
  if (!/\bvoid\s+main\s*\(/.test(source)) {
    out.push({ level: 'warn', text: 'No main() function.' });
  }
  return out;
}

export const DEFAULT_VERTEX = [
  '// The studio adds three.js\'s own declarations in front of this source.',
  'uniform float uTime;',
  'uniform float uParam;',
  '',
  'varying vec2 vUv;',
  'varying vec3 vNormal;        // view space',
  'varying vec3 vView;          // view-space vector to the camera',
  'varying vec3 vWorldNormal;',
  'varying vec3 vWorldPos;',
  '',
  'void main() {',
  '  vUv = uv;',
  '  vNormal = normalMatrix * normal;',
  '  vec4 world = modelMatrix * vec4( position, 1.0 );',
  '  vWorldPos = world.xyz;',
  '  vWorldNormal = mat3( modelMatrix ) * normal;',
  '  vec4 mv = viewMatrix * world;',
  '  vView = -mv.xyz;',
  '  gl_Position = projectionMatrix * mv;',
  '}',
  '',
].join('\n');

const TOON_FRAGMENT = [
  'uniform vec3 uColorA;     // lit tone',
  'uniform vec3 uColorB;     // shadow tone',
  'uniform float uParam;     // rim strength',
  '',
  'varying vec3 vWorldNormal;',
  'varying vec3 vWorldPos;',
  '',
  'void main() {',
  '  vec3 n = normalize( vWorldNormal );',
  '  vec3 v = normalize( cameraPosition - vWorldPos );',
  '  vec3 lightDir = normalize( vec3( 0.4, 0.8, 0.45 ) );',
  '',
  '  float lit = dot( n, lightDir );',
  '  float band = smoothstep( 0.0, 0.04, lit );        // one hard step between the tones',
  '  vec3 color = mix( uColorB, uColorA, band );',
  '',
  '  float rim = pow( 1.0 - max( dot( n, v ), 0.0 ), 3.0 );',
  '  color += rim * uParam * vec3( 0.55, 0.75, 1.0 );',
  '',
  '  gl_FragColor = vec4( color, 1.0 );',
  '  #include <colorspace_fragment>',
  '}',
  '',
].join('\n');

const DISSOLVE_FRAGMENT = [
  'uniform float uTime;',
  'uniform float uParam;     // 0 = whole, 1 = gone',
  'uniform vec3 uColorA;     // surface',
  'uniform vec3 uColorB;     // shaded side',
  '',
  'varying vec3 vWorldPos;',
  'varying vec3 vWorldNormal;',
  '',
  'float hash( vec3 p ) {',
  '  p = fract( p * 0.3183099 + 0.1 );',
  '  p *= 17.0;',
  '  return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );',
  '}',
  '',
  'float noise( vec3 x ) {',
  '  vec3 i = floor( x );',
  '  vec3 f = fract( x );',
  '  f = f * f * ( 3.0 - 2.0 * f );',
  '  return mix(',
  '    mix( mix( hash( i ), hash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ),',
  '         mix( hash( i + vec3( 0.0, 1.0, 0.0 ) ), hash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ), f.y ),',
  '    mix( mix( hash( i + vec3( 0.0, 0.0, 1.0 ) ), hash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ),',
  '         mix( hash( i + vec3( 0.0, 1.0, 1.0 ) ), hash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ), f.y ),',
  '    f.z );',
  '}',
  '',
  'void main() {',
  '  float n = noise( vWorldPos * 5.0 ) * 0.65 + noise( vWorldPos * 11.0 ) * 0.35;',
  '  float cut = uParam * 1.15 - 0.05;',
  '  if ( n < cut ) discard;',
  '',
  '  float edge = 1.0 - smoothstep( cut, cut + 0.07, n );',
  '  float shade = 0.5 + 0.5 * normalize( vWorldNormal ).y;',
  '  vec3 color = mix( uColorB, uColorA, shade );',
  '  color = mix( color, vec3( 1.0, 0.55, 0.15 ) * 2.0, edge );',
  '',
  '  gl_FragColor = vec4( color, 1.0 );',
  '  #include <colorspace_fragment>',
  '}',
  '',
].join('\n');

const HOLOGRAM_FRAGMENT = [
  'uniform float uTime;',
  'uniform float uParam;     // scanline strength',
  'uniform vec3 uColorA;     // hologram colour',
  'uniform vec3 uColorB;     // inner tint',
  '',
  'varying vec3 vNormal;',
  'varying vec3 vView;',
  'varying vec3 vWorldPos;',
  '',
  'void main() {',
  '  vec3 n = normalize( vNormal );',
  '  vec3 v = normalize( vView );',
  '  float fresnel = pow( 1.0 - abs( dot( n, v ) ), 2.0 );',
  '',
  '  float lines = 0.5 + 0.5 * sin( vWorldPos.y * 70.0 - uTime * 5.0 );',
  '  float sweepPos = fract( vWorldPos.y * 0.7 - uTime * 0.3 );',
  '  float sweep = smoothstep( 0.0, 0.04, sweepPos ) * ( 1.0 - smoothstep( 0.04, 0.14, sweepPos ) );',
  '',
  '  float alpha = clamp( fresnel * 1.1 + lines * 0.3 * uParam + sweep * 0.7, 0.0, 1.0 );',
  '  vec3 color = mix( uColorB, uColorA, min( 1.0, 0.35 + fresnel + sweep ) ) * ( 0.7 + sweep * 1.5 );',
  '',
  '  gl_FragColor = vec4( color, alpha );',
  '  #include <colorspace_fragment>',
  '}',
  '',
].join('\n');

const WIND_VERTEX = [
  'uniform float uTime;',
  'uniform float uParam;     // sway amount',
  '',
  'varying vec2 vUv;',
  'varying vec3 vWorldNormal;',
  'varying vec3 vWorldPos;',
  '',
  'void main() {',
  '  vUv = uv;',
  '  vec3 p = position;',
  '  float weight = uv.y * uv.y;                    // roots stay, tips move',
  '  float wave = sin( uTime * 2.2 + position.x * 2.0 ) + 0.5 * sin( uTime * 3.7 + position.x * 5.0 );',
  '  p.z += wave * weight * 0.18 * uParam;',
  '  p.x += wave * weight * 0.06 * uParam;',
  '',
  '  vec4 world = modelMatrix * vec4( p, 1.0 );',
  '  vWorldPos = world.xyz;',
  '  vWorldNormal = mat3( modelMatrix ) * normal;',
  '  gl_Position = projectionMatrix * viewMatrix * world;',
  '}',
  '',
].join('\n');

const WIND_FRAGMENT = [
  'uniform vec3 uColorA;     // blade tip',
  'uniform vec3 uColorB;     // root',
  '',
  'varying vec2 vUv;',
  'varying vec3 vWorldNormal;',
  'varying vec3 vWorldPos;',
  '',
  'void main() {',
  '  vec3 n = normalize( vWorldNormal );',
  '  float light = 0.55 + 0.45 * max( dot( n, normalize( vec3( 0.3, 0.9, 0.4 ) ) ), 0.0 );',
  '  float blades = 0.85 + 0.15 * sin( vUv.x * 60.0 );',
  '  vec3 color = mix( uColorB, uColorA, vUv.y ) * light * blades;',
  '',
  '  gl_FragColor = vec4( color, 1.0 );',
  '  #include <colorspace_fragment>',
  '}',
  '',
].join('\n');

// Each effect fits the same ShaderMaterial contract. Use ordinary GLSL and
// uniforms so the saved piece never depends on a hidden texture or plugin.
const PLASMA_FRAGMENT = `uniform float uTime;
uniform float uParam;  // turbulence
uniform vec3 uColorA;
uniform vec3 uColorB;

varying vec3 vNormal;
varying vec3 vView;

void main() {
  vec3 n = normalize(vNormal);
  float t = uTime * 0.45;
  vec3 p = vec3(n.xy, n.z + t);
  // Advect filaments through successive curl layers.
  for (int i = 1; i <= 5; i++) {
    float f = float(i);
    p += (0.26 + uParam * 0.6) / f *
      sin(f * p.yzx * 2.1 + t + cos(p.zxy * f - t));
  }
  float wave = sin(4.5 * p.x + 3.5 * p.y + 2.0 * p.z);
  float vein = 0.026 / (abs(wave) + 0.025);
  float rim = 1.0 - abs(dot(n, normalize(vView)));
  vec3 glow = mix(uColorA, uColorB, 0.5 + 0.5 * sin(p.z * 2.5));
  vec3 col = glow * (0.05 + 2.5 * vein + 0.6 * rim);
  col += vec3(1.0) * (vein * vein + pow(rim, 5.0));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

const LIQUID_FRAGMENT = `uniform float uTime;
uniform float uParam;  // ripple strength
uniform vec3 uColorA;
uniform vec3 uColorB;

varying vec3 vNormal;
varying vec3 vView;
varying vec3 vWorldPos;

void main() {
  vec3 p = vWorldPos * 4.0;
  float t = uTime * 0.8;
  vec3 flow = sin(p.yzx + t + sin(p.zxy * 1.35 - t));
  vec3 n = normalize(normalize(vNormal) + flow * uParam * 0.65);
  vec3 r = reflect(-normalize(vView), n);
  // A warm horizon reflected between two broad studio lights.
  float h = 0.5 + 0.5 * r.y;
  vec3 col = mix(uColorB, uColorA, smoothstep(0.44, 0.51, h));
  col *= 0.12 + 0.88 * sin(h * 3.14);
  col += vec3(1.0, 0.87, 0.68) * exp(-abs(h - 0.48) * 34.0);
  col += vec3(0.65, 0.8, 1.0) * smoothstep(0.8, 0.95, r.z);
  col += smoothstep(0.84, 0.94, abs(r.x)) * uColorA;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}
`;

const PULSE_FRAGMENT = `uniform float uTime;
uniform float uParam;  // ring width
uniform vec3 uColorA;
uniform vec3 uColorB;

varying vec2 vUv;

void main() {
  vec2 p = 2.0 * vUv - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float t = uTime * 2.0;
  float warp = 0.035 * sin(7.0 * a - t) + 0.015 * sin(14.0 * a + t);
  float d = abs(r - 0.71 - warp);
  float beam = exp(-d / (0.007 + uParam * 0.09));
  float ripple = fract(r * 2.0 - uTime * 0.7);
  float spark = pow(max(cos(a * 3.0 - t), 0.0), 12.0);
  float glow = 0.22 * exp(-d * 6.0) + beam * (1.0 + spark);
  glow += 0.16 * pow(ripple, 4.0) * r;
  glow *= 1.0 - smoothstep(0.8, 1.0, r);
  vec3 col = mix(uColorA, uColorB, 0.5 + 0.5 * sin(a + t));
  gl_FragColor = vec4(col + beam * beam, clamp(glow * 1.8, 0.0, 1.0));
  #include <colorspace_fragment>
}
`;

const SHIELD_FRAGMENT = `uniform float uTime;
uniform float uParam;  // grid density
uniform vec3 uColorA;
uniform vec3 uColorB;

varying vec3 vNormal;
varying vec3 vView;
varying vec2 vUv;

void main() {
  vec2 cell = vUv * vec2(2.0, 1.0) * (6.0 + uParam * 20.0);
  vec2 scale = vec2(1.73205, 1.0);
  vec2 a = mod(cell, scale) - scale * 0.5;
  vec2 b = mod(cell + scale * 0.5, scale) - scale * 0.5;
  vec2 p = abs(dot(a,a) < dot(b,b) ? a : b);
  float h = max(p.y, dot(p, vec2(0.866025, 0.5)));
  float line = smoothstep(0.48 - fwidth(h), 0.50, h);
  float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vView)));
  float scan = pow(0.5 + 0.5 * cos(vUv.y * 9.0 - uTime * 3.0), 8.0);
  vec3 col = mix(uColorB, uColorA, line + scan * 0.4);
  gl_FragColor = vec4(col + rim * uColorA, min(1.0, 0.22 + line * 0.5 + rim + scan * 0.5));
  #include <colorspace_fragment>
}
`;

// This template consumes a resolved game image, independent of the GLB
// material templates. Use a clip-space quad and a bottom-left UV origin.
export const GAME_FRAME:ShaderTemplate={
  id:'game-frame',title:'Twilight',mesh:'plane',parameter:'Mix with original',
  note:'Tint the shadows and warm the lights. Edit the fragment shader to try your own screen effect.',
  colorA:'#327dca',colorB:'#ffb460',
  vertex:`varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,
  fragment:`// Bind the current game frame as an sRGB texture.
uniform sampler2D uGame;
uniform vec3 uColorA;  // shadows
uniform vec3 uColorB;  // lights
uniform float uParam;  // mix
uniform float vignette; // @range(0, 1, 0.46, 0.01)
uniform float contrast; // @range(0.5, 2, 1.18, 0.01)
varying vec2 vUv;

void main() {
  vec3 src = texture2D(uGame, vUv).rgb;
  float light = luminance(src);

  // Split tone in linear light.
  float blend = smoothstep(0.04, 0.72, light);
  vec3 tint = mix(uColorA, uColorB, blend);
  vec3 grade = mix(src, tint * (0.16 + light), 0.52);
  grade = (grade - 0.18) * contrast + 0.18;

  vec2 p = 2.0 * vUv - 1.0;
  grade *= 1.0 - vignette * smoothstep(0.18, 1.8, dot(p, p));
  vec3 color = mix(src, max(grade, 0.0), uParam);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`,
};

export const SHADER_TEMPLATES: ShaderTemplate[] = [
  {
    id: 'toon',
    title: 'Toon ramp',
    note: 'A hard light boundary with a soft rim. Drag the preview to inspect the silhouette.',
    parameter: 'Rim strength',
    mesh: 'sphere',
    colorA: '#4ec9a5',
    colorB: '#1d2b4f',
    vertex: null,
    fragment: TOON_FRAGMENT,
  },
  {
    id: 'dissolve',
    title: 'Dissolve',
    note: 'A glowing edge follows the disappearing surface. Try the character mesh.',
    parameter: 'Dissolve',
    mesh: 'sphere',
    colorA: '#6ea8ff',
    colorB: '#1a2030',
    vertex: null,
    fragment: DISSOLVE_FRAGMENT,
  },
  {
    id: 'hologram',
    title: 'Hologram',
    note: 'A moving sweep of translucent scanlines framed by a bright Fresnel edge.',
    parameter: 'Scanlines',
    mesh: 'sphere',
    colorA: '#4fd1c5',
    colorB: '#0b2a33',
    vertex: null,
    fragment: HOLOGRAM_FRAGMENT,
  },
  {
    id: 'wind',
    title: 'Wind sway',
    note: 'The vertex stage bends the tips while the roots stay in place.',
    parameter: 'Sway',
    mesh: 'plane',
    colorA: '#7bd66a',
    colorB: '#1f4d2b',
    vertex: WIND_VERTEX,
    fragment: WIND_FRAGMENT,
  },
  {
    id:'plasma',title:'Plasma',mesh:'sphere',parameter:'Turbulence',
    note:'Animated plasma filaments wrap the surface. Lower turbulence for longer, cleaner arcs.',
    colorA:'#ff489b',colorB:'#4965ff',vertex:null,fragment:PLASMA_FRAGMENT,
  },
  {
    id:'liquid',title:'Liquid metal',mesh:'knot',parameter:'Ripples',
    note:'Flowing reflections over a rippled surface. Turn the mesh to move the highlights.',
    colorA:'#85ddff',colorB:'#5a328e',vertex:null,fragment:LIQUID_FRAGMENT,
  },
  {
    id:'pulse',title:'Pulse ring',mesh:'plane',parameter:'Ring width',
    note:'A translucent ripple for portals and impact effects. Preview it on a flat plane.',
    colorA:'#ff702b',colorB:'#ffd75c',vertex:null,fragment:PULSE_FRAGMENT,
  },
  {
    id:'shield',title:'Hex shield',mesh:'sphere',parameter:'Cell density',
    note:'A translucent hexagonal field with a traveling light band and a bright rim.',
    colorA:'#41ffe3',colorB:'#0256ad',vertex:null,fragment:SHIELD_FRAGMENT,
  },
];
