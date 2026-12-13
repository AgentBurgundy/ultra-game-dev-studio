import { EditorView } from '@codemirror/view';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';

// Colours follow the rest of the window instead of a stock CodeMirror theme.
export const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: '#c084fc' },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#6ea8ff' },
  { tag: [t.string, t.special(t.string)], color: '#4ec9a5' },
  { tag: [t.number, t.bool, t.null], color: '#e0b055' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#6c7486', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.namespace], color: '#4fd1c5' },
  { tag: [t.operator, t.punctuation], color: '#9aa3b5' },
  { tag: [t.propertyName, t.variableName], color: '#eef1f6' },
  { tag: t.standard(t.variableName), color: '#4fd1c5' },
  { tag: t.special(t.variableName), color: '#e0b055' },
  { tag: t.meta, color: '#c084fc' },
]);

export const theme = EditorView.theme(
  {
    '&': { height: '100%', background: 'transparent', color: '#eef1f6', fontSize: '12.5px' },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: 'var(--mono)',
      lineHeight: '1.6',
      overflow: 'auto',
    },
    '.cm-content': { padding: '12px 0' },
    '.cm-gutters': { background: 'transparent', color: '#4c5466', border: 'none' },
    '.cm-activeLine': { background: 'rgba(110, 168, 255, 0.06)' },
    '.cm-activeLineGutter': { background: 'transparent', color: '#9aa3b5' },
    '.cm-selectionBackground': { background: 'rgba(110, 168, 255, 0.2) !important' },
  },
  { dark: true }
);

export const studioHighlight = syntaxHighlighting(highlight);

const KEYWORDS = [
  'attribute', 'const', 'uniform', 'varying', 'layout', 'centroid', 'flat', 'smooth',
  'break', 'continue', 'do', 'for', 'while', 'switch', 'case', 'default', 'if', 'else',
  'in', 'out', 'inout', 'float', 'int', 'void', 'bool', 'true', 'false', 'invariant',
  'discard', 'return', 'mat2', 'mat3', 'mat4', 'vec2', 'vec3', 'vec4', 'ivec2', 'ivec3',
  'ivec4', 'bvec2', 'bvec3', 'bvec4', 'uint', 'uvec2', 'uvec3', 'uvec4', 'lowp', 'mediump',
  'highp', 'precision', 'sampler2D', 'sampler3D', 'samplerCube', 'sampler2DShadow', 'struct',
];

const BUILTINS = [
  'radians', 'degrees', 'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'pow', 'exp', 'log',
  'exp2', 'log2', 'sqrt', 'inversesqrt', 'abs', 'sign', 'floor', 'trunc', 'round', 'ceil',
  'fract', 'mod', 'min', 'max', 'clamp', 'mix', 'step', 'smoothstep', 'length', 'distance',
  'dot', 'cross', 'normalize', 'faceforward', 'reflect', 'refract', 'texture', 'texture2D',
  'textureLod', 'dFdx', 'dFdy', 'fwidth', 'gl_Position', 'gl_FragColor', 'gl_FragCoord',
  'gl_FrontFacing', 'gl_PointCoord', 'gl_FragDepth',
];

/// A small GLSL tokenizer. There is no GLSL mode in the packages this app
/// already ships, and the language is small enough that a stream parser covers
/// what a shader editor needs: keywords, built-ins, uniforms, numbers, comments.
export const glsl = StreamLanguage.define<{ inBlock: boolean }>({
  name: 'glsl',
  startState: () => ({ inBlock: false }),
  token(stream, state) {
    if (state.inBlock) {
      if (stream.skipTo('*/')) {
        stream.next();
        state.inBlock = false;
      } else {
        stream.skipToEnd();
      }
      return 'comment';
    }
    if (stream.eatSpace()) return null;
    if (stream.match('//')) {
      stream.skipToEnd();
      return 'comment';
    }
    if (stream.match('/*')) {
      state.inBlock = true;
      return 'comment';
    }
    if (stream.match(/^#\s*\w+/)) return 'meta';
    if (stream.match(/^\d+\.\d*([eE][-+]?\d+)?/) || stream.match(/^\.\d+([eE][-+]?\d+)?/) || stream.match(/^\d+/)) {
      return 'number';
    }
    if (stream.match(/^[A-Za-z_]\w*/)) {
      const word = stream.current();
      if (KEYWORDS.includes(word)) return 'keyword';
      if (BUILTINS.includes(word)) return 'variableName.standard';
      if (/^[uv][A-Z]/.test(word)) return 'variableName.special';
      return 'variableName';
    }
    stream.next();
    return null;
  },
});
