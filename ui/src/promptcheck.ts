// Checks a prompt against the rules its tool is documented to follow.
//
// A check either quotes a vendor rule and says which vendor, or is a studio
// rule and says so. Nothing here is presented as a vendor statement unless it
// is one.

import type { Recipe } from './promptdata';

export type Check = { level: 'ok' | 'warn' | 'bad'; text: string };

const EMPTY_ADJECTIVES = [
  'nice', 'beautiful', 'cool', 'awesome', 'amazing', 'gorgeous', 'stunning',
  'epic', 'perfect', 'high quality', 'best quality', 'high-quality', 'detailed',
];
const NON_PHYSICAL = [
  'smoke', 'glitter', 'sparkle', 'sparkles', 'magic', 'glowing energy',
  'particles', 'mist', 'aura', 'flames', 'sparks',
];
const SCENE_WORDS = [
  'scene', 'landscape', 'environment', 'background', 'room', 'diorama',
  'next to', 'surrounded by', 'in front of', 'sky',
];
const MATERIALS = [
  'iron', 'steel', 'wood', 'wooden', 'leather', 'brass', 'gold', 'silver',
  'copper', 'stone', 'cloth', 'fabric', 'glass', 'plastic', 'rubber',
  'ceramic', 'bronze', 'canvas', 'wool', 'oak', 'granite',
];
const CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/;

const escapeRe = (s: string) => s.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');

/// Words that appear in the prompt and are not being excluded. "no background"
/// is an exclusion, and an exclusion must not count as scene wording.
const hits = (lower: string, words: string[]) =>
  words.filter((w) => {
    const re = new RegExp('(^|[^a-z])' + escapeRe(w) + '(?=([^a-z]|$))', 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(lower))) {
      const before = lower.slice(Math.max(0, m.index - 14), m.index + 1);
      if (!/\b(no|without|not|zero)\s+$/.test(before)) return true;
    }
    return false;
  });

export function checkPrompt(recipe: Recipe, text: string): Check[] {
  const out: Check[] = [];
  const lower = text.toLowerCase();

  const open = text.match(/\u2039[^\u203a]*\u203a/g) ?? [];
  if (open.length) {
    out.push({
      level: 'bad',
      text: open.length + (open.length === 1 ? ' slot is' : ' slots are') + ' still empty: ' + open.join(' '),
    });
  }

  if (recipe.limit !== null) {
    if (text.length > recipe.limit) {
      out.push({
        level: 'bad',
        text: text.length + ' characters, ' + (text.length - recipe.limit) + ' over the limit of ' + recipe.limit + '.',
      });
    } else {
      out.push({ level: 'ok', text: text.length + ' of ' + recipe.limit + ' characters.' });
    }
  } else {
    out.push({ level: 'ok', text: text.length + ' characters.' });
  }

  if (CJK.test(text)) {
    out.push({ level: 'warn', text: 'This prompt is not in English. Tripo says English gives the best results.' });
  }

  if (recipe.category === 'model3d' && recipe.target!=='Studio Director') {
    const empty = hits(lower, EMPTY_ADJECTIVES);
    if (empty.length) {
      out.push({ level: 'warn', text: 'Empty adjectives (Meshy says to cut them): ' + empty.join(', ') + '.' });
    }

    const nonPhysical = hits(lower, NON_PHYSICAL);
    if (nonPhysical.length) {
      out.push({
        level: 'warn',
        text: 'Non-physical elements that generators render badly (Meshy): ' + nonPhysical.join(', ') + '.',
      });
    }

    const scene = hits(lower, SCENE_WORDS);
    if (scene.length) {
      out.push({
        level: 'warn',
        text: 'Scene wording. Describe one object, not a scene (Meshy): ' + scene.join(', ') + '.',
      });
    }

    const materials = hits(lower, MATERIALS);
    if (materials.length > 3) {
      out.push({ level: 'warn', text: materials.length + ' materials named. Meshy says not to stack materials.' });
    }

    const parts = text.split(',').map((s) => s.trim()).filter(Boolean).length;
    if (parts > 10) {
      out.push({
        level: 'warn',
        text: parts + ' comma-separated parts. Tripo asks for five to ten key attributes, not fifty adjectives.',
      });
    }

    const isCharacter =
      recipe.id === 'character-riggable' || /\b(character|humanoid|creature)\b/.test(lower);
    if (isCharacter && !/\b(t-pose|a-pose)\b/.test(lower)) {
      out.push({
        level: 'warn',
        text: 'No T-pose or A-pose. Meshy asks for one on any character that will be rigged.',
      });
    }

    const meshTool = /meshy|tripo/i.test(recipe.target);
    if (meshTool && !/\b(low-poly|low poly|faces|triangles|game-ready|game ready|polycount)\b/.test(lower)) {
      out.push({
        level: 'warn',
        text: 'No technical constraint. Meshy lists low-poly, game-ready or a face budget as the fourth part of the prompt.',
      });
    }
  }

  // Only a mesh going into a rigger needs a pose; a clip or a review does not.
  if (recipe.id === 'rig-prepare') {
    if (/\b(t-pose|a-pose)\b/.test(lower)) {
      out.push({ level: 'ok', text: 'Names the rest pose.' });
    } else {
      out.push({
        level: 'warn',
        text: 'No T-pose or A-pose. Rigging input is narrower than generation input: pose, facing, and one welded shell.',
      });
    }
    if (!/weld/.test(lower)) {
      out.push({
        level: 'warn',
        text: 'Nothing asks to weld the mesh. Loose shells are the usual cause of bad skin weights.',
      });
    }
  }

  if (recipe.category === 'shader') {
    if (recipe.id === 'threejs-shader') {
      if (!/colorspace_fragment/.test(text)) {
        out.push({
          level: 'warn',
          text: 'No colour-space chunk. three.js converts output only through #include <colorspace_fragment>.',
        });
      }
      if (!/\buniform/.test(lower)) {
        out.push({ level: 'warn', text: 'No uniforms named. Name them with their types.' });
      }
      if (!/glsl/i.test(text)) {
        out.push({
          level: 'warn',
          text: 'The GLSL version is not stated. three.js compiles ShaderMaterial sources as GLSL ES 3.00 with its own defines.',
        });
      }
    }
    if (recipe.id === 'unity-urp-shader') {
      if (!/UnityPerMaterial/.test(text)) {
        out.push({
          level: 'warn',
          text: 'No UnityPerMaterial buffer. SRP Batcher compatibility needs every material property in that one CBUFFER.',
        });
      }
      if (!/UniversalPipeline|URP/.test(text)) {
        out.push({ level: 'warn', text: 'The render pipeline is not stated.' });
      }
    }
    if (recipe.id === 'roblox-material') {
      const asksForShader = /\b(hlsl|glsl|shaderlab|fragment shader|vertex shader)\b/.test(lower);
      if (asksForShader && !/no creator shader/.test(lower)) {
        out.push({
          level: 'warn',
          text: 'This asks for shader code. Roblox publishes no creator shader API; the look comes from MaterialVariant and SurfaceAppearance.',
        });
      }
    }
  }

  if (recipe.category === 'art2d') {
    const excludesText = /no text|without text|no numbers|no letters/.test(lower);
    const mentionsText = /\b(text|words|letters|label|caption|logo|watermark)\b/.test(lower);
    if (mentionsText && !excludesText) {
      out.push({
        level: 'warn',
        text: 'Text in generated images is unreliable (OpenAI, Midjourney). Ask for no text unless you need it.',
      });
    }
    if (recipe.id === 'sprite-sheet' || recipe.id === 'ui-icons') {
      if (!/\bgrid\b/.test(lower)) {
        out.push({
          level: 'warn',
          text: 'No grid. A sheet has to say how many cells there are and how they are laid out.',
        });
      }
      if (!/same size|same scale|same line weight|every frame the same/.test(lower)) {
        out.push({
          level: 'warn',
          text: 'Nothing asks for the same size in every cell, which is what a slicer depends on.',
        });
      }
    }
    if (recipe.id === 'pixel-tile' && !/\b(repeat|repeatable|tileable|seamless)\b/.test(lower)) {
      out.push({ level: 'warn', text: 'Nothing asks for the tile to repeat at the edges.' });
    }
    const needsBackground = ['sprite-sheet', 'pixel-tile', 'ui-icons'].includes(recipe.id);
    if (needsBackground && !/transparent|solid|flat/.test(lower)) {
      out.push({
        level: 'warn',
        text: 'No background instruction. Say flat and transparent, or name a solid colour to key out.',
      });
    }
  }

  if (recipe.category === 'code') {
    if (/[\\/]|\.(luau|cs|ts|tsx|js)\b|\b(files?|changes|diff|project|folder|module)\b/i.test(text)) {
      out.push({ level: 'ok', text: 'Names a file or folder.' });
    } else {
      out.push({ level: 'warn', text: 'Studio rule: name the file or folder the agent should work in.' });
    }

    if (/\b(do not|don't|must not|no new|never|only|outside)\b/.test(lower)) {
      out.push({ level: 'ok', text: 'Says what must not change.' });
    } else {
      out.push({ level: 'warn', text: 'Studio rule: say what must not change, not only what must.' });
    }

    if (/\b(test|type check|lint|run|show me|report|tell me)\b/.test(lower)) {
      out.push({ level: 'ok', text: 'Asks for a check the agent can run and report.' });
    } else {
      out.push({ level: 'warn', text: 'Studio rule: ask for a check the agent can run and report.' });
    }
  }

  return out;
}
