// Prompt recipes for the Prompt studio.
//
// Each recipe names the tool it is written for, because the rules differ by
// tool: Meshy's guide and Tripo's guide disagree about how to ask for
// exclusions, and Roblox's avatar generator wants a different shape again.
//
// 'notes' are statements taken from the documentation listed in 'sources'.
// 'tips' are this studio's own rules and are not claimed to come from a vendor.

import {cinematicRoles} from './cinematicRoles.ts';
import {motionPrinciples,motionComparison} from './motionDirection.ts';
import {qualityBrief} from './quality.ts';
export type Engine = 'roblox' | 'unity' | 'threejs';
export type Category = 'model3d' | 'rigging' | 'shader' | 'art2d' | 'code' | 'cinematics';

export type Slot = {
  id: string;
  label: string;
  hint: string;
  value: string;
  options?: string[];
};

export type Source = { label: string; url: string };

export type Recipe = {
  id: string;
  title: string;
  category: Category;
  engines: Engine[];
  target: string;
  limit: number | null;
  limitNote: string;
  template: string;
  slots: Slot[];
  negative: string | null;
  negativeNote: string;
  notes: string[];
  tips: string[];
  sources: Source[];
};

export const CATEGORIES: { id: Category; label: string }[] = [
  { id: 'model3d', label: '3D model' },
  { id: 'rigging', label: 'Rigging' },
  { id: 'shader', label: 'Shader' },
  { id: 'art2d', label: '2D art' },
  { id: 'code', label: 'Code' },
  { id: 'cinematics', label: 'Cinematics' },
];

export const ENGINES: { id: Engine; label: string }[] = [
  { id: 'roblox', label: 'Roblox' },
  { id: 'unity', label: 'Unity' },
  { id: 'threejs', label: 'three.js' },
];

export const categoryLabel = (c: Category) => CATEGORIES.find((x) => x.id === c)?.label ?? c;
export const engineLabel = (e: Engine) => ENGINES.find((x) => x.id === e)?.label ?? e;

const EXCLUSION_NOTE =
  'Tripo has a separate negative_prompt field (255 characters). Meshy is contradictory: its prompting guide says to write exclusions into the prompt, its Help Center says negative prompts are not supported. Check the tool before pasting.';

const TRIPO_MESHY_LIMIT =
  'The limit shown is Tripo\'s. Meshy 7.5 is reported at 600 characters, from a partner page rather than from Meshy.';

export const RECIPES: Recipe[] = [
  {
    id: 'prop-game-ready',
    title: 'Game-ready prop',
    category: 'model3d',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'Meshy or Tripo text-to-3D',
    limit: 1024,
    limitNote: TRIPO_MESHY_LIMIT,
    template: '{{subject}}, {{parts}}, {{materials}}, {{style}}, {{constraints}}',
    slots: [
      { id: 'subject', label: 'Subject', hint: 'one object, named first', value: "a medieval knight's helmet" },
      { id: 'parts', label: 'Key parts', hint: 'structure before style', value: 'a rounded dome, a hinged visor, a short crest ridge' },
      { id: 'materials', label: 'Materials', hint: 'real materials, not a pile', value: 'scratched iron with brass trim' },
      { id: 'style', label: 'Style', hint: 'one art style', value: 'dark fantasy' },
      { id: 'constraints', label: 'Technical constraints', hint: 'budget and readiness', value: 'low-poly game-ready asset, clean outline at small scale, separate hinged visor, under 5000 faces' },
    ],
    negative: 'background, ground plane, text, watermark, floating particles',
    negativeNote: EXCLUSION_NOTE,
    notes: [
      "Meshy's formula is Subject + Material/Texture + Art Style + Technical Constraints. The first words carry the most weight, and a longer prompt is not always better.",
      'Describe one object, not a scene. Stick to three to six core details, name real materials, state constraints such as low-poly, game-ready or a face budget, and cut empty adjectives.',
      'Do not stack materials, and avoid non-physical elements such as smoke, glitter or magic energy.',
      'Tripo asks for object identity, major structure, materials, style and exclusions: structure before style, five to ten key attributes rather than fifty adjectives, and English for the best results.',
    ],
    tips: [
      'Generate the prop alone and build the scene around it. A scene prompt comes back as a diorama you cannot use as a game asset.',
      'Put the face budget in the prompt and in the tool setting. When they disagree, the setting wins.',
    ],
    sources: [
      { label: 'Meshy prompting guide', url: 'https://docs.meshy.ai/en/webapp/guides/prompting' },
      { label: 'Meshy 3D prompt guide', url: 'https://www.meshy.ai/tutorials/3d-prompt-guide' },
      { label: 'Tripo text-to-3D', url: 'https://www.tripo3d.ai/product-doc/studio/model-generation/text-to-3d' },
    ],
  },
  {
    id: 'character-riggable',
    title: 'Character that will be rigged',
    category: 'model3d',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'Meshy or Tripo text-to-3D, then auto-rigging',
    limit: 1024,
    limitNote: TRIPO_MESHY_LIMIT,
    template:
      '{{subject}}, {{outfit}}, {{materials}}, {{style}}, full body facing forward in a neutral {{pose}} with clear gaps between arms and torso and separate straight legs, feet level, deformation loops around knees and elbows, {{constraints}}',
    slots: [
      { id: 'subject', label: 'Subject', hint: 'one character, named first', value: 'a lighthouse keeper' },
      { id: 'outfit', label: 'Outfit', hint: 'head to toe', value: 'a long oilskin coat and a knitted cap' },
      { id: 'materials', label: 'Materials', hint: 'real materials', value: 'waxed canvas and wool' },
      { id: 'style', label: 'Style', hint: 'one art style', value: 'stylised and hand-painted' },
      { id: 'pose', label: 'Pose', hint: 'required for rigging', value: 'T-pose', options: ['T-pose', 'A-pose'] },
      { id: 'constraints', label: 'Technical constraints', hint: 'budget and construction', value: 'connected body with no floating parts and under 20000 faces' },
    ],
    negative: 'background, floor, props in the hands, loose hair, cloth simulation, text',
    negativeNote: EXCLUSION_NOTE,
    notes: [
      'Meshy: specify T-pose or A-pose for any character you plan to rig.',
      'Meshy rigging takes a model that faces +Z and stays under 380,000 triangles. The skeleton template decides the bone names: unity_humanoid, mixamo, ue5_mannequin and others.',
      'Tripo rigging takes a rig_type (biped, quadruped, hexapod, octopod, avian, serpentine, aquatic, others) and a spec that chooses the bone naming (tripo, mixamo, actorcore, unity, unreal, vrm).',
      'Mixamo only handles bipedal humanoids: a distinguishable head, body and limbs, a neutral pose, centred at the origin, and no floating parts.',
    ],
    tips: [
      'Weld before binding. Skin weights are the common failure on generated meshes, and loose shells are what make them fail.',
      'Ask for separated fingers only if you need finger animation. They cost triangles for every frame of every clip.',
    ],
    sources: [
      { label: 'Meshy prompting guide', url: 'https://docs.meshy.ai/en/webapp/guides/prompting' },
      { label: 'Meshy rigging API', url: 'https://docs.meshy.ai/api/v2/rigging' },
      { label: 'Tripo rig API', url: 'https://developers.tripo3d.ai/en/docs/animations-rig' },
    ],
  },
  {
    id: 'roblox-avatar',
    title: 'Roblox avatar',
    category: 'model3d',
    engines: ['roblox'],
    target: 'Roblox Studio Assistant: Prompt-to-Avatar',
    limit: null,
    limitNote: 'No character limit is published for this tool.',
    template: '{{style}}, full body, {{proportions}}, {{character}}, {{outfit}}, {{colors}}',
    slots: [
      { id: 'style', label: 'Style anchor', hint: 'first: it steers everything', value: 'blocky, stylised' },
      { id: 'proportions', label: 'Proportions', hint: 'second, before the character', value: 'chunky proportions with a large head' },
      { id: 'character', label: 'Character', hint: 'who it is', value: 'a lighthouse keeper' },
      { id: 'outfit', label: 'Outfit', hint: 'top to bottom', value: 'yellow raincoat with the hood down, dark trousers, rubber boots' },
      { id: 'colors', label: 'Colours', hint: 'two or three, plus one accent', value: 'navy, yellow and white with a red accent' },
    ],
    negative: null,
    negativeNote: 'The tool has no negative-prompt field. Say what you want instead.',
    notes: [
      'Roblox formula: <style anchor>, full body, <proportions>, <character>, <outfit top to bottom>, <2-3 colors and one accent>.',
      'Open with the style anchor and the proportions. Style words steer the result more than anything else, and build or face words that fight the anchor pull it back.',
      'Long prompts work, but early details can fade.',
      'When a 3D build fails, retry the same prompt before rewriting it.',
    ],
    tips: ['List the outfit from head to toe. The generator follows the order.'],
    sources: [
      {
        label: 'Roblox: generate game characters with Prompt-to-Avatar',
        url: 'https://devforum.roblox.com/t/studio-beta-generate-game-characters-with-prompt-to-avatar/4964945',
      },
    ],
  },
  {
    id: 'roblox-generate-mesh',
    title: 'Roblox mesh from text',
    category: 'model3d',
    engines: ['roblox'],
    target: 'Roblox Studio MCP: generate_mesh',
    limit: null,
    limitNote: 'No prompt limit is published. The tool takes text or an image, never both.',
    template: '{{subject}}, {{parts}}, {{materials}}, {{style}}, {{constraints}}',
    slots: [
      { id: 'subject', label: 'Subject', hint: 'one object, named first', value: 'a wooden treasure chest' },
      { id: 'parts', label: 'Key parts', hint: 'structure', value: 'an arched lid, iron bands, a lock plate' },
      { id: 'materials', label: 'Materials', hint: 'real materials', value: 'weathered oak with dark iron' },
      { id: 'style', label: 'Style', hint: 'one art style', value: 'stylised, hand-painted' },
      { id: 'constraints', label: 'Technical constraints', hint: 'budget', value: 'one closed piece, under 2000 triangles, no background' },
    ],
    negative: null,
    negativeNote: 'The tool has no negative-prompt field. Say what you want instead.',
    notes: [
      'generate_mesh takes text or an image, never both, and a selected Part is used as the bounding box for the result.',
      'The budget controls are maxTriangles, size, and segmentation: auto, none, or explicit with up to eight partNames.',
    ],
    tips: [
      'Select a Part sized to the object first. The mesh is fitted to it, so the prompt does not have to guess the scale.',
    ],
    sources: [{ label: 'Roblox Studio MCP', url: 'https://create.roblox.com/docs/studio/mcp' }],
  },
  {
    id: 'modular-piece',
    title: 'Modular environment piece',
    category: 'model3d',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'Meshy or Tripo text-to-3D',
    limit: 1024,
    limitNote: TRIPO_MESHY_LIMIT,
    template:
      '{{subject}}, {{parts}}, {{materials}}, {{style}}, flat and repeatable on every edge, one piece only, {{constraints}}',
    slots: [
      { id: 'subject', label: 'Subject', hint: 'one module, named first', value: 'a square stone floor tile' },
      { id: 'parts', label: 'Key parts', hint: 'structure', value: 'four worn flagstones with one chipped corner' },
      { id: 'materials', label: 'Materials', hint: 'real materials', value: 'grey granite with moss in the joints' },
      { id: 'style', label: 'Style', hint: 'one art style', value: 'stylised, hand-painted' },
      { id: 'constraints', label: 'Technical constraints', hint: 'budget and origin', value: 'under 800 faces, origin at the centre of the base' },
    ],
    negative: 'walls, room, sky, horizon, text',
    negativeNote: EXCLUSION_NOTE,
    notes: [
      'Meshy: describe one object, not a scene. Ask for the module, never the room.',
      'Name the technical constraints: low-poly, game-ready, a face budget.',
    ],
    tips: [
      'Generate one module and instance it in the engine. A whole room in one generation cannot be reused or snapped.',
    ],
    sources: [{ label: 'Meshy prompting guide', url: 'https://docs.meshy.ai/en/webapp/guides/prompting' }],
  },
  {
    id: 'rig-prepare',
    title: 'Prepare a mesh for rigging',
    category: 'rigging',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'Your coding agent, working on the mesh file',
    limit: null,
    limitNote: 'This is an instruction to the agent, not a generator prompt.',
    template:
      'Prepare {{file}} for auto-rigging in {{tool}}.\n\nDo all of this and change nothing else:\n1. Weld the vertices so the mesh is one shell, and delete loose or floating parts.\n2. Keep it under {{budget}} triangles. If it is over, decimate evenly instead of deleting a limb.\n3. Put it in a {{pose}} with the arms and legs clear of the body, facing +Z, feet on the ground at the origin.\n4. Apply every transform so scale is 1 and rotation is 0.\n5. Export {{format}} and report the triangle count, the bone count and the file path.\n\nDo not rig it yet. Stop after the export and show me the numbers.',
    slots: [
      { id: 'file', label: 'Mesh file', hint: 'path in the project', value: 'assets/characters/keeper.glb' },
      { id: 'tool', label: 'Rigging tool', hint: 'where it will be rigged', value: 'Blender', options: ['Blender', 'Meshy', 'Tripo', 'Mixamo'] },
      { id: 'budget', label: 'Triangle budget', hint: 'Meshy caps at 380,000', value: '20000' },
      { id: 'pose', label: 'Pose', hint: 'rest pose', value: 'T-pose', options: ['T-pose', 'A-pose'] },
      { id: 'format', label: 'Export format', hint: 'what the engine imports', value: 'glb', options: ['glb', 'fbx'] },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'Meshy rigging: the model must face +Z and stay under 380,000 triangles; animation_type is biped or quadruped, and the skeleton template sets the bone names.',
      'Tripo rigging: rig_type covers biped, quadruped, hexapod, octopod, avian, serpentine, aquatic and others; the spec chooses the bone naming.',
      'Mixamo: bipedal humanoids only, with a distinguishable head, body and limbs, a neutral pose, centred at the origin and no floating parts.',
    ],
    tips: ['Ask for the numbers back. A rig request without a triangle and bone count cannot be checked.'],
    sources: [
      { label: 'Meshy rigging API', url: 'https://docs.meshy.ai/api/v2/rigging' },
      { label: 'Tripo rig API', url: 'https://developers.tripo3d.ai/en/docs/animations-rig' },
    ],
  },
  {
    id: 'rig-review',
    title: 'Review a rig before animating',
    category: 'rigging',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'Your coding agent, with the rig loaded',
    limit: null,
    limitNote: 'This is an instruction to the agent, not a generator prompt.',
    template:
      'Review the rig on {{file}} before I animate it. Check each of these and report pass or fail with the evidence:\n1. Hierarchy: one root, then the spine, then the limbs. No bone is parented to the wrong chain.\n2. Naming: every bone follows the {{naming}} convention, with no duplicates or stray names.\n3. Weights: every vertex has at most four influences, and no vertex is left unweighted.\n4. Deformation: pose it as {{pose}}, render it from the front and from the side, and look for collapsing elbows, knees and shoulders.\n5. Rest pose: the bind pose matches the mesh, and no bone is offset from its joint.\n\nFix only what fails, then show me the before and the after.',
    slots: [
      { id: 'file', label: 'Rigged file', hint: 'path in the project', value: 'assets/characters/keeper.glb' },
      {
        id: 'naming',
        label: 'Bone naming',
        hint: 'the convention to check against',
        value: 'unity_humanoid',
        options: ['unity_humanoid', 'mixamo', 'tripo', 'roblox R15'],
      },
      { id: 'pose', label: 'Test pose', hint: 'a pose that stresses joints', value: 'a deep crouch with both arms raised' },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'MeshyRig validates skeleton hierarchy, skinning weights, pose deformation and animation plausibility, and a skeleton that fails validation blocks export. A person confirms the skeleton before weights are computed.',
      'Residual interpenetration is an admitted limit of automatic rigging. A failed deformation check is a reason to fix the weights, not to accept it.',
    ],
    tips: ['Check the skeleton before the weights. Weights computed on a wrong skeleton have to be thrown away.'],
    sources: [
      {
        label: 'MeshyRig: agent-driven rigging',
        url: 'https://huggingface.co/blog/meshy-ai-team/meshyrig-agent-driven-rigging',
      },
    ],
  },
  {
    id: 'gameplay-animation',
    title: 'Weighty gameplay animation',
    category: 'rigging',
    engines: ['unity','threejs','roblox'],
    target: 'Studio Director and Animator',
    limit: null,
    limitNote: 'For an existing game with a rigged character. Edit the moves to fit your game.',
    template: [
      'Build new animations for {{character}} on the existing rig. Keep the model, skeleton, sockets, controls and gameplay timing. Assign the Animator, runtime engineer, integration and playtester.',
      'Act as a senior gameplay animator specializing in expressive, physics-informed motion. Make the character feel like {{weight}}.',
      'Animation principles\n'+motionPrinciples,
      qualityBrief.animation,
      'Movement\nAuthor {{moves}}. Make acceleration explosive and deceleration physical.',
      'Action sequence\n{{sequence}}',
      'Technical requirements\nInspect the current motion generator, timing sheet, clip selector and pose blending code. {{pipeline}} Verify that moving attacks preserve the authored weight shift and the new clips reach the player.',
      'Quality control\nCapture the existing movement first. Rebuild {{target}} and record a continuous sprint, pivot, action sequence, dodge and landing. '+motionComparison+' Fix the weakest transition and repeat the review. Return the animation files, build path, before and after captures and observed results. Mark any unverified checks UNTESTED.',
    ].join('\n\n'),
    slots: [
      {id:'character',label:'Character',hint:'Name or rig path',value:'the playable character'},
      {id:'weight',label:'Weight and intent',hint:'How the character moves',value:'a heavy machine with explosive acceleration and precise control'},
      {id:'moves',label:'Movement',hint:'Actions supported by the game',value:'expressive idle, acceleration, sprint, braking, pivots, jumping, falling, landing, wall running, dodging and recovery'},
      {id:'sequence',label:'Action sequence',hint:'Beat count, rhythm and transitions',value:'Create five distinct full-body combo attacks. Flow from each ending into the next windup with a quick recovery on interruption.'},
      {id:'pipeline',label:'Motion and timing',hint:'Travel owner, authoring rate and export settings',value:'Keep the gameplay motor in charge of travel. Author at 30 fps and bake at 60 Hz.'},
      {id:'target',label:'Build target',hint:'Use the project’s selected platform',value:'the current game target'},
    ],
    negative:null,negativeNote:'',notes:[],sources:[],
    tips:['Match the action sequence to the mechanics already in the game. Review a continuous input sequence so transitions between moves are visible.'],
  },
  {
    id: 'roblox-animation',
    title: 'Roblox animation clip',
    category: 'rigging',
    engines: ['roblox'],
    target: 'Roblox Studio MCP: generate_animation',
    limit: null,
    limitNote: 'A clip can be up to 10 seconds long.',
    template: '{{character}} {{action}}, {{style}}, {{loop}}, {{duration}} seconds',
    slots: [
      { id: 'character', label: 'Character', hint: 'same words as the avatar prompt', value: 'a blocky lighthouse keeper' },
      { id: 'action', label: 'Action', hint: 'one action', value: 'walks up a spiral staircase carrying a lantern' },
      { id: 'style', label: 'Timing', hint: 'how it moves', value: 'snappy, exaggerated cartoon timing' },
      { id: 'loop', label: 'Ending', hint: 'loop or hold', value: 'loopable', options: ['loopable', 'plays once and holds the last pose'] },
      { id: 'duration', label: 'Seconds', hint: '10 at most', value: '4' },
    ],
    negative: null,
    negativeNote: 'The tool has no negative-prompt field.',
    notes: ['generate_animation takes a text prompt and a duration of up to 10 seconds.'],
    tips: [
      'Describe one action. Two actions in one clip come back blended.',
      'Keep the character words identical to the avatar prompt so the clip matches the model.',
    ],
    sources: [{ label: 'Roblox Studio MCP', url: 'https://create.roblox.com/docs/studio/mcp' }],
  },
  {
    id: 'threejs-shader',
    title: 'three.js ShaderMaterial',
    category: 'shader',
    engines: ['threejs'],
    target: 'Your coding agent, in a three.js project',
    limit: null,
    limitNote: 'An instruction to the agent. The Shader tab compiles GLSL as you type.',
    template:
      'Write a three.js ShaderMaterial for {{effect}}.\n\nEngine: three.js {{version}} with WebGLRenderer. Target: {{platform}}.\n\nVertex shader: pass uv, the view-space normal, the world-space normal and the world position as varyings. Displace nothing unless the effect needs it.\nFragment shader: GLSL ES 1.00 style (varying, gl_FragColor), and end main() with #include <colorspace_fragment> so the output is converted to sRGB.\n\nUniforms: {{uniforms}}. Put every one of them in material.uniforms as { value } and update uTime in the render loop.\n\nConstraints: no new dependencies, no textures unless they are listed above, and a short comment on each uniform.\n\nDeliver the material as one TypeScript module, then a three-line example that puts it on a mesh.',
    slots: [
      { id: 'effect', label: 'Effect', hint: 'what it should look like', value: 'a dissolve that eats the mesh from the bottom up with a glowing edge' },
      { id: 'version', label: 'three.js version', hint: 'the version in package.json', value: '0.187' },
      {
        id: 'platform',
        label: 'Target',
        hint: 'precision and cost depend on it',
        value: 'desktop and mobile browsers',
        options: ['desktop browsers', 'mobile browsers', 'desktop and mobile browsers'],
      },
      { id: 'uniforms', label: 'Uniforms', hint: 'names and types', value: 'uTime (float), uProgress (float, 0 to 1), uEdgeColor (vec3)' },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'ShaderMaterial injects built-in attributes and uniforms; RawShaderMaterial does not, and both work only with WebGLRenderer.',
      'Uniforms are { value } objects and are refreshed on every frame. Fog needs UniformsUtils.merge with UniformsLib.fog and fog: true.',
      'Colour space is a shader chunk, not automatic: colorspace_fragment is exactly gl_FragColor = linearToOutputTexel( gl_FragColor ); tone mapping runs only when TONE_MAPPING is defined.',
      'glslVersion is GLSL1 or GLSL3; the source default is null, which the documentation page does not mention.',
    ],
    tips: [
      'Name the uniforms and their types. "Some uniforms" produces names you then have to hunt for.',
      'Ask for the colour-space chunk explicitly. Without it a custom shader writes linear values straight into an sRGB framebuffer and the colours come out dark.',
    ],
    sources: [
      { label: 'three.js ShaderMaterial', url: 'https://threejs.org/docs/pages/ShaderMaterial.html' },
      { label: 'three.js colorspace_fragment chunk', url: 'https://github.com/mrdoob/three.js/blob/dev/src/renderers/shaders/ShaderChunk/colorspace_fragment.glsl.js' },
    ],
  },
  {
    id: 'unity-urp-shader',
    title: 'Unity URP shader',
    category: 'shader',
    engines: ['unity'],
    target: 'Your coding agent, in a Unity URP project',
    limit: null,
    limitNote: 'An instruction to the agent, not a generator prompt.',
    template:
      'Write a Unity URP shader for {{effect}}.\n\nRender pipeline: Universal Render Pipeline, Unity {{version}}. Target: {{platform}}.\n\nStructure: one Shader with Properties for {{properties}}, one SubShader tagged RenderType Opaque and RenderPipeline UniversalPipeline, one Pass with HLSLPROGRAM, and #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl".\n\nRequirements:\n1. Declare every material property in a single CBUFFER named UnityPerMaterial so the shader is SRP Batcher compatible, and do not use MaterialPropertyBlock.\n2. Transform with TransformObjectToHClip and return half4 frag() : SV_Target.\n3. Keep the variant count low: no extra passes and no toggles that multiply variants.\n4. {{perf}}\n\nDeliver the complete .shader file, then the C# line that puts it on a material.',
    slots: [
      { id: 'effect', label: 'Effect', hint: 'what it should look like', value: 'a toon ramp with a hard two-tone step and a rim light' },
      { id: 'version', label: 'Unity version', hint: 'from the project settings', value: '6000.0' },
      { id: 'platform', label: 'Target', hint: 'cost budget depends on it', value: 'desktop and mobile', options: ['desktop', 'mobile', 'desktop and mobile'] },
      { id: 'properties', label: 'Material properties', hint: 'what the artist can tune', value: 'the base colour, the shadow colour, the rim strength' },
      {
        id: 'perf',
        label: 'Performance rule',
        hint: 'Unity guidance for custom shaders',
        value: 'Prefer math over texture samples, pack channels into one texture, and keep mipmaps on.',
        options: [
          'Prefer math over texture samples, pack channels into one texture, and keep mipmaps on.',
          'No performance constraints: desktop only.',
        ],
      },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'A minimal URP shader needs the RenderPipeline UniversalPipeline tag, the Core.hlsl include, TransformObjectToHClip and a half4 frag() : SV_Target. With Depth Priming Mode enabled on the URP asset, that minimal shader renders opaque objects as invisible.',
      'SRP Batcher compatibility: every material property in one constant buffer named UnityPerMaterial, and no MaterialPropertyBlock on the object.',
      "Unity's performance guidance for custom shaders: watch texture bandwidth, buffer bandwidth and ALU cost; use math instead of sampling textures, pack textures and keep mipmaps.",
    ],
    tips: [
      'Say which pipeline. The same effect is three different shaders in Built-in, URP and HDRP.',
      'Ask for the SRP Batcher buffer up front. Retrofitting it means touching every property.',
    ],
    sources: [
      {
        label: 'Unity: basic URP shader structure',
        url: 'https://docs.unity3d.com/6000.0/Documentation/Manual/urp/writing-shaders-urp-basic-unlit-structure.html',
      },
      {
        label: 'Unity: SRP Batcher materials',
        url: 'https://docs.unity.com/en-us/engine/6000.0/manual/analysis/graphics-performance-profiling/in-urp/reduce-draw-calls-urp/srpbatcher/srpbatcher-materials',
      },
      {
        label: 'Unity: shader performance',
        url: 'https://docs.unity3d.com/6000.0/Documentation/Manual/SL-ShaderPerformance.html',
      },
    ],
  },
  {
    id: 'roblox-material',
    title: 'Roblox material look',
    category: 'shader',
    engines: ['roblox'],
    target: 'Roblox Studio MCP: generate_material, or your coding agent',
    limit: null,
    limitNote: 'An instruction to the agent or the Studio tool, not a generator prompt.',
    template:
      'Give {{object}} a {{look}} look in Roblox.\n\nRoblox has no creator shader API, so build the look from what the engine exposes:\n1. Base material: {{base}}. Generate a material variant with generate_material and apply the returned variant to the parts.\n2. If the object is a MeshPart, add a SurfaceAppearance with colour, normal and roughness maps that match the variant.\n3. Keep every texture inside a 0:1 UV space and at or below {{texSize}} pixels.\n\nReport the base material name, the variant name, and which parts use them.',
    slots: [
      { id: 'object', label: 'Object', hint: 'what gets the material', value: 'the lighthouse door' },
      { id: 'look', label: 'Look', hint: 'the surface as it should read', value: 'weathered brass, slightly tarnished' },
      { id: 'base', label: 'Base material', hint: 'the closest built-in', value: 'Metal', options: ['Metal', 'Wood', 'Stone', 'Fabric', 'SmoothPlastic'] },
      { id: 'texSize', label: 'Texture size', hint: 'Roblox states both 4096 and 1024', value: '1024' },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'Roblox publishes no creator-facing shader API. Base material shaders work differently from the MaterialVariant shader, so a custom material cannot look exactly like a base material.',
      'MaterialVariant objects only work as descendants of MaterialService. SurfaceAppearance applies PBR maps to a single MeshPart.',
      'Studio MCP generate_material returns a base material and a material variant name to apply to parts. It makes a variant, not shader code.',
      'The texture specification page states both "up to 4096x4096" for texture resolution and "up to 1024x1024 pixel spaces" under UV mapping, and does not resolve the difference.',
    ],
    tips: ['Ask for the variant and the base material by name so the result can be checked in the Explorer.'],
    sources: [
      { label: 'Roblox materials', url: 'https://create.roblox.com/docs/parts/materials' },
      { label: 'Roblox MaterialVariant', url: 'https://create.roblox.com/docs/reference/engine/classes/MaterialVariant' },
      { label: 'Roblox SurfaceAppearance', url: 'https://create.roblox.com/docs/reference/engine/classes/SurfaceAppearance' },
      { label: 'Roblox texture specifications', url: 'https://create.roblox.com/docs/en-us/art/modeling/texture-specifications.md' },
      { label: 'Roblox Studio MCP', url: 'https://create.roblox.com/docs/studio/mcp' },
    ],
  },
  {
    id: 'shader-review',
    title: 'Shader portability review',
    category: 'shader',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'Your coding agent, with the shader file open',
    limit: null,
    limitNote: 'An instruction to the agent, not a generator prompt.',
    template:
      'Review {{file}} for portability before I ship it. For each finding give the line, why it is wrong, and the smallest fix. Do not rewrite the file unless I ask.\n\nCheck:\n1. Precision: every int passed between stages is highp, float textures use highp sampler2D, and nothing assumes highp float in a fragment shader on older mobile GPUs.\n2. Derivative functions (dFdx, dFdy, fwidth) and any WebGL 1 assumption.\n3. Stage boundaries: varyings declared in one stage and not the other, and uniforms declared twice.\n4. Cost on {{platform}}: texture samples, branches inside loops, and anything that runs per pixel for no visible reason.\n\nFinish with the three changes that matter most.',
    slots: [
      { id: 'file', label: 'Shader file', hint: 'path in the project', value: 'src/shaders/dissolve.frag.glsl' },
      { id: 'platform', label: 'Target', hint: 'what it has to run on', value: 'mobile', options: ['mobile', 'desktop', 'mobile and desktop'] },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'MDN WebGL best practices (a secondary source): an int passed between shaders must be highp to be 32-bit, iOS needs highp sampler2D for float textures, highp float support in WebGL 1 fragment shaders is optional, and unconditional highp in fragment shaders breaks some older mobile hardware.',
    ],
    tips: ['Ask for findings with line numbers and no rewrite. A review that edits the file hides the decision you still have to make.'],
    sources: [
      { label: 'MDN: WebGL best practices', url: 'https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices' },
    ],
  },
  {
    id: 'sprite-sheet',
    title: 'Sprite sheet (animation)',
    category: 'art2d',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'An image model, then the engine slicer',
    limit: null,
    limitNote: 'No vendor publishes a limit for this use. Keep the prompt to the cell layout and the look.',
    template:
      'One character, {{subject}}, in a fixed {{view}} view. Draw {{frames}} distinct poses of a {{action}} in playback order, left to right then down. Keep the same identifying shapes, proportions, facing direction and light source. {{style}}. Use {{palette}}. Equal {{cell}} pixel cells on a {{grid}} grid. Keep every frame the same scale, with a common ground line and a fixed pivot. Leave clear space around the whole silhouette. Flat {{background}} background, no text, no cell borders, no drop shadow.',
    slots: [
      { id: 'subject', label: 'Subject', hint: 'one character and a distinctive shape', value: 'a small lighthouse keeper in a bell-shaped raincoat with a swinging brass lantern' },
      { id: 'view', label: 'View', hint: 'same in every frame', value: 'side', options: ['side', 'front', 'three-quarter'] },
      { id: 'cell', label: 'Cell size', hint: 'width by height in native pixels', value: '32 by 32' },
      { id: 'frames', label: 'Frames', hint: 'match the grid capacity', value: '8' },
      { id: 'action', label: 'Action', hint: 'one motion and its key poses', value: 'walk cycle with alternating contact, down, passing and up poses on each leg' },
      { id: 'grid', label: 'Grid', hint: 'columns by rows', value: '4 by 2' },
      { id: 'style', label: 'Style', hint: 'how to draw at native size', value: 'Side-lit pixel art with crisp edges, clean pixel clusters, clear gaps between limbs, no gradients or soft edges' },
      { id: 'palette', label: 'Palette', hint: 'shared across every pose', value: 'deep indigo shadows, ochre midtones, warm yellow highlights and one pale light accent' },
      { id: 'background', label: 'Background', hint: 'flat, so it can be keyed or cut', value: 'transparent', options: ['transparent', 'solid magenta', 'solid white'] },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'OpenAI documents the limits that matter here: the model can struggle with precise text placement, with keeping a recurring character consistent across generations, and with structured, layout-sensitive compositions. A grid is a structured composition, so expect to fix cells by hand.',
      'The image API has a transparent background option; "auto" lets the model choose.',
      'Unity: Sprite Mode must be Multiple for a sheet. Automatic slicing needs transparent pixels between the sprites, and Grid By Cell Size slices equal cells. Sprite Atlas padding defaults to 4 pixels, and alpha dilation expands edge colours into the transparent area.',
      'Godot: Sprite2D Hframes and Vframes are the number of horizontal and vertical frames; AtlasTexture filter_clip avoids bleeding from neighbouring frames.',
      'Roblox: sprite sheets are built with ImageRectOffset and ImageRectSize, and ImageLabel.ResampleMode Pixelated keeps the edges sharp.',
      "Aseprite's command line exports a sheet with border padding, shape padding and edge extrusion, and writes frame data as JSON.",
    ],
    tips: [
      'Finish one pose at native size first. Reuse that image as the reference for each short motion, keeping the same silhouette landmarks and palette.',
      'Pack the finished frames on an exact grid. Reopen the exported sheet and play it at game speed. Check ground contact, cropping, palette drift and the loop seam.',
      'Compare the sheet at 1x with the game in motion. If only the game looks blurry, check texture filtering, atlas slicing and final scale.',
    ],
    sources: [
      { label: 'OpenAI image generation guide', url: 'https://developers.openai.com/api/docs/guides/image-generation.md' },
      { label: 'Unity: import sprites', url: 'https://docs.unity.com/en-us/engine/6000.0/manual/unity2d/sprite/import-images-sprites' },
      { label: 'Unity: Sprite Atlas', url: 'https://docs.unity3d.com/6000.0/Documentation/Manual/class-SpriteAtlas.html' },
      { label: 'Godot: 2D sprite animation', url: 'https://raw.githubusercontent.com/godotengine/godot-docs/master/tutorials/2d/2d_sprite_animation.rst' },
      { label: 'Roblox ImageLabel', url: 'https://create.roblox.com/docs/reference/engine/classes/ImageLabel.md' },
      { label: 'Aseprite CLI', url: 'https://aseprite.org/docs/cli/' },
    ],
  },
  {
    id: 'pixel-tile',
    title: 'Tileable pixel-art tile',
    category: 'art2d',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'An image model, or code that draws it',
    limit: null,
    limitNote: 'No vendor publishes a limit for this use.',
    template:
      'A single {{size}} pixel-art tile of {{subject}}. {{view}}. Use {{palette}}, one light direction, simple connected pixel clusters and crisp edges. Keep contrast low inside the tile. Avoid stray dots, gradients and distinct centre marks that reveal repetition. Flat {{background}} background, no text or tile borders.',
    slots: [
      { id: 'size', label: 'Size', hint: 'the cell size in pixels', value: '32 by 32' },
      { id: 'subject', label: 'Subject', hint: 'one tile', value: 'cracked stone with moss in the joints' },
      { id: 'view', label: 'Tile use', hint: 'camera and repeat direction', value: 'Side view for a platformer. Keep the walkable edge continuous and repeat seamlessly left to right', options: [
        'Side view for a platformer. Keep the walkable edge continuous and repeat seamlessly left to right',
        'Top-down view. Match opposite edges for a seamless repeat in both directions',
      ] },
      { id: 'palette', label: 'Palette', hint: 'one ramp', value: 'five colours from one ramp' },
      { id: 'background', label: 'Background', hint: 'flat', value: 'transparent', options: ['transparent', 'solid magenta'] },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'Tiled supports a margin around tiles and spacing between them, for images whose border pixels are extruded to avoid colour bleeding.',
      'Nearest-neighbour scaling keeps pixels square: Pillow Resampling.NEAREST picks one nearest pixel, and canvas imageSmoothingEnabled has to be turned off.',
      'Roblox: ImageLabel.ResampleMode Pixelated preserves sharp edges; textures are png, jpg, tga or bmp.',
      'Godot: TEXTURE_FILTER_NEAREST reads the nearest pixel only, and Detect 3D compression damages pixel art, so import it lossless.',
    ],
    tips: [
      'Preview the result in a 3 by 3 repeat. For a platform, repeat the top row horizontally over matching fill and check both end caps.',
      'Place the player on the surface at the real camera scale. Keep the landing line visible against the busiest background.',
    ],
    sources: [
      { label: 'Tiled: editing tilesets', url: 'https://doc.mapeditor.org/en/stable/manual/editing-tilesets/' },
      { label: 'Pillow: concepts', url: 'https://pillow.readthedocs.io/en/stable/handbook/concepts.html' },
      { label: 'MDN: imageSmoothingEnabled', url: 'https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/imageSmoothingEnabled' },
      { label: 'Godot: importing images', url: 'https://raw.githubusercontent.com/godotengine/godot-docs/master/tutorials/assets_pipeline/importing_images.rst' },
      { label: 'Roblox ImageLabel', url: 'https://create.roblox.com/docs/reference/engine/classes/ImageLabel.md' },
    ],
  },
  {
    id: 'ui-icons',
    title: 'UI icon set',
    category: 'art2d',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'An image model',
    limit: null,
    limitNote: 'No vendor publishes a limit for this use.',
    template:
      'A set of {{count}} game UI icons in one {{grid}} grid: {{items}}. {{style}}, {{palette}}, the same line weight and the same visual size in every cell, each icon centred with a clear margin, flat transparent background, no text, no numbers, no frames',
    slots: [
      { id: 'count', label: 'Count', hint: 'how many icons', value: '6' },
      { id: 'grid', label: 'Grid', hint: 'columns by rows', value: '3 by 2' },
      { id: 'items', label: 'Icons', hint: 'one per cell, in order', value: 'heart, shield, potion, key, coin, map' },
      { id: 'style', label: 'Style', hint: 'the look', value: 'flat vector with a dark outline' },
      { id: 'palette', label: 'Palette', hint: 'shared by every icon', value: 'three colours plus one accent' },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'OpenAI: the model can struggle with precise text placement, so keep text out of icons; the background can be transparent, opaque or automatic.',
      'Midjourney: text in an image is requested with double quotation marks, and the aspect ratio is set with --ar (square by default).',
    ],
    tips: [
      'Ask for one icon per cell and the same margin in every cell. A model that varies the margin gives icons that look uneven in a row.',
    ],
    sources: [
      { label: 'OpenAI image generation guide', url: 'https://developers.openai.com/api/docs/guides/image-generation.md' },
      { label: 'Midjourney: text generation', url: 'https://docs.midjourney.com/hc/en-us/articles/32502277092109-Text-Generation' },
      { label: 'Midjourney: aspect ratio', url: 'https://docs.midjourney.com/hc/en-us/articles/31894244298125-Aspect-Ratio' },
    ],
  },
  {
    id: 'retexture',
    title: 'Texture for an existing model',
    category: 'art2d',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'Meshy retexture or Tripo texture',
    limit: null,
    limitNote: "Meshy returns 400 for a text style prompt over its cap, and does not publish the number. Tripo's model prompt is 1024 characters.",
    template:
      '{{material}}, {{wear}}, {{style}}, the same scale across the whole surface, no text, no logos',
    slots: [
      { id: 'material', label: 'Material', hint: 'the surface', value: 'weathered brass' },
      { id: 'wear', label: 'Wear', hint: 'where it is worn or dirty', value: 'tarnished in the recesses, polished on the raised edges' },
      { id: 'style', label: 'Style', hint: 'one art style', value: 'stylised, hand-painted' },
    ],
    negative: 'text, logo, watermark, seams',
    negativeNote: "Tripo takes a separate negative_prompt (255 characters) on text-to-model. Meshy's retexture reference shows no negative field.",
    notes: [
      'Meshy retexture generates new textures for an existing model from a text prompt or reference images. A style input is required unless an image style is sent, and a style image must be at least 32 pixels on each side and at most 20 MB.',
      'Tripo texture input is text, an image or images, and exactly one of those. A style image may accompany text and should be at least 256 by 256.',
      'Tripo model_seed makes the same input produce an identical mesh, which is how a shape is kept while the texture changes.',
      'Roblox Studio MCP generate_material makes a custom material variant and returns the base material and the variant name to apply to parts.',
    ],
    tips: ['Change one thing at a time. The shape seed is fixed, so only the texture prompt moves.'],
    sources: [
      { label: 'Meshy text-to-texture', url: 'https://docs.meshy.ai/en/api/text-to-texture' },
      { label: 'Tripo texture model', url: 'https://developers.tripo3d.ai/en/docs/models-texture' },
      { label: 'Tripo text-to-model', url: 'https://developers.tripo3d.ai/en/docs/generation-text-to-model/standard.md' },
      { label: 'Roblox Studio MCP', url: 'https://create.roblox.com/docs/studio/mcp' },
    ],
  },
  {
    id: 'style-frame',
    title: 'Style frame',
    category: 'art2d',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'An image model, as a look reference',
    limit: null,
    limitNote: 'No vendor publishes a limit for this use.',
    template:
      '{{subject}}, {{setting}}, {{style}}, {{palette}}, {{lighting}}, {{ratio}}, no text, no watermark',
    slots: [
      { id: 'subject', label: 'Subject', hint: 'what the frame is about', value: 'a lighthouse on a cliff at dusk' },
      { id: 'setting', label: 'Setting', hint: 'where it is', value: 'storm clouds over a dark sea' },
      { id: 'style', label: 'Style', hint: 'the look everything else must match', value: 'painterly, chunky brush strokes' },
      { id: 'palette', label: 'Palette', hint: 'the colours the game uses', value: 'deep navy and teal with one warm orange accent' },
      { id: 'lighting', label: 'Lighting', hint: 'where the light comes from', value: 'low sun rim-lighting the tower' },
      { id: 'ratio', label: 'Aspect ratio', hint: 'the screen it is for', value: '16:9', options: ['1:1 square', '16:9', '9:16'] },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'Midjourney: --ar sets the aspect ratio (1:1 by default), --seed is for testing and experimenting and seeds are 99% identical in V8.X, and Omni Reference keeps a character consistent.',
      'OpenAI: sizes are 1024x1024 and 1024x1536; quality, format, compression and background are output controls.',
    ],
    tips: [
      'Make the style frame before the assets. A frame the whole team agrees on is what the model, sprite and texture prompts are measured against.',
    ],
    sources: [
      { label: 'Midjourney: aspect ratio', url: 'https://docs.midjourney.com/hc/en-us/articles/31894244298125-Aspect-Ratio' },
      { label: 'Midjourney: seeds', url: 'https://docs.midjourney.com/hc/en-us/articles/32604356340877-Seeds' },
      { label: 'Midjourney: Omni Reference', url: 'https://docs.midjourney.com/hc/en-us/articles/36285124473997-Character-Reference' },
      { label: 'OpenAI image generation guide', url: 'https://developers.openai.com/api/docs/guides/image-generation.md' },
    ],
  },
  {
    id: 'luau-module',
    title: 'Roblox Luau module',
    category: 'code',
    engines: ['roblox'],
    target: 'Your coding agent',
    limit: null,
    limitNote: 'An instruction to the agent, not a generator prompt.',
    template:
      'Write a Luau ModuleScript named {{name}} for {{purpose}}.\n\nPut it in {{path}}.\n\nRequirements:\n1. {{boundary}}\n2. Validate every value that comes from a client before the server uses it, and reject anything unexpected with a clear message.\n3. No deprecated API calls, no new dependencies, and no edits to files outside {{path}}.\n4. Return one table with named exports. No globals.\n5. Put a three-line usage example in a comment at the top.\n\nWhen you are done, run the project type check or lint if there is one, and tell me what you ran.',
    slots: [
      { id: 'name', label: 'Module name', hint: 'the ModuleScript name', value: 'LighthouseService' },
      { id: 'purpose', label: 'Purpose', hint: 'one sentence', value: 'keeping the lamp lit and paying the keeper' },
      { id: 'path', label: 'Path', hint: 'where the file goes', value: 'src/ServerScriptService/LighthouseService.luau' },
      {
        id: 'boundary',
        label: 'Boundary',
        hint: 'where the code may run',
        value: 'Server only: never require it from a LocalScript.',
        options: [
          'Server only: never require it from a LocalScript.',
          'Shared: pure functions only, no data store and no player data.',
          'Client only: presentation and input, no server state.',
        ],
      },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'Anthropic: be clear and direct, and be specific about the output format and constraints you want. OpenAI: give the model the context it needs, and examples of inputs with the desired output.',
    ],
    tips: [
      'Name the file. "Add a service" leaves the agent to choose a place, and the next session has to find it.',
      'State what must not change as well as what must. The files an agent may not touch are the ones it is most likely to tidy up.',
    ],
    sources: [
      { label: 'Anthropic: prompt engineering best practices', url: 'https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices' },
      { label: 'OpenAI: prompt engineering', url: 'https://platform.openai.com/docs/guides/prompt-engineering' },
    ],
  },
  {
    id: 'unity-component',
    title: 'Unity C# component',
    category: 'code',
    engines: ['unity'],
    target: 'Your coding agent',
    limit: null,
    limitNote: 'An instruction to the agent, not a generator prompt.',
    template:
      'Write a Unity C# component {{name}} for {{purpose}}.\n\nPut it in {{path}}. Unity version: {{version}}.\n\nRequirements:\n1. One MonoBehaviour with [SerializeField] private fields, and public properties only where another script needs access. No public fields.\n2. Cache component references in Awake. Do not call GetComponent or Find in Update.\n3. No new packages, and no edits outside {{path}}.\n4. Null-guard every reference and log one clear message when one is missing.\n5. Put a short usage note in an XML doc comment on the class.\n\nWhen you are done, tell me how to add it to a GameObject and what to assign in the Inspector.',
    slots: [
      { id: 'name', label: 'Class name', hint: 'the component name', value: 'LanternFlicker' },
      { id: 'purpose', label: 'Purpose', hint: 'one sentence', value: 'flickering a point light and its emissive material' },
      { id: 'path', label: 'Path', hint: 'where the file goes', value: 'Assets/Scripts/LanternFlicker.cs' },
      { id: 'version', label: 'Unity version', hint: 'from the project settings', value: '6000.0' },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'Anthropic: be clear and direct, and be specific about the output format and constraints you want. OpenAI: give the model the context it needs, and examples of inputs with the desired output.',
    ],
    tips: [
      'Ask for the Inspector setup at the end. A component with unassigned fields looks broken on the first run.',
    ],
    sources: [
      { label: 'Anthropic: prompt engineering best practices', url: 'https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices' },
      { label: 'OpenAI: prompt engineering', url: 'https://platform.openai.com/docs/guides/prompt-engineering' },
    ],
  },
  {
    id: 'threejs-module',
    title: 'three.js TypeScript module',
    category: 'code',
    engines: ['threejs'],
    target: 'Your coding agent',
    limit: null,
    limitNote: 'An instruction to the agent, not a generator prompt.',
    template:
      'Write a TypeScript module {{name}} for {{purpose}}.\n\nPut it in {{path}}. three.js {{version}}, {{stack}}.\n\nRequirements:\n1. Export one function or class with a typed interface. No default export and no globals.\n2. Take the renderer, scene or camera as a parameter. Do not create a second renderer.\n3. Return a dispose function that removes every listener, geometry, material and texture the module created.\n4. No new dependencies, and no edits outside {{path}}.\n5. Allocate nothing per frame inside the render loop.\n\nWhen you are done, run the type check and tell me what you ran.',
    slots: [
      { id: 'name', label: 'Export name', hint: 'the function or class', value: 'createLantern' },
      { id: 'purpose', label: 'Purpose', hint: 'one sentence', value: 'a lantern prop with a flickering point light' },
      { id: 'path', label: 'Path', hint: 'where the file goes', value: 'src/game/lantern.ts' },
      { id: 'version', label: 'three.js version', hint: 'the version in package.json', value: '0.187' },
      {
        id: 'stack',
        label: 'Stack',
        hint: 'how the project is built',
        value: 'Vite with vanilla TypeScript',
        options: ['Vite with vanilla TypeScript', 'React with Vite', 'plain ES modules'],
      },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'Anthropic: be clear and direct, and be specific about the output format and constraints you want. OpenAI: give the model the context it needs, and examples of inputs with the desired output.',
    ],
    tips: [
      'Ask for a dispose function. Scene code that is never torn down is the usual cause of a slow second visit to the same level.',
    ],
    sources: [
      { label: 'Anthropic: prompt engineering best practices', url: 'https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices' },
      { label: 'OpenAI: prompt engineering', url: 'https://platform.openai.com/docs/guides/prompt-engineering' },
    ],
  },
  {
    id: 'fix-with-test',
    title: 'Fix a bug, test first',
    category: 'code',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'Your coding agent',
    limit: null,
    limitNote: 'An instruction to the agent, not a generator prompt.',
    template:
      'There is a bug in {{where}}: {{symptom}}.\n\nExpected: {{expected}}.\n\nWork in this order and stop if a step fails:\n1. Reproduce it and show me the output that proves it.\n2. Write a failing test that captures the expected behaviour.\n3. Fix the cause, not the symptom, and keep the change as small as possible.\n4. Run that test and the rest of the suite, and show me both results.\n5. Do not change unrelated behaviour, and do not commit.\n\nIf the cause is somewhere other than {{where}}, say so and stop.',
    slots: [
      { id: 'where', label: 'Where', hint: 'the file or module', value: 'src/ServerScriptService/LighthouseService.luau' },
      { id: 'symptom', label: 'Symptom', hint: 'what you saw', value: 'the lamp goes out when a second player joins' },
      { id: 'expected', label: 'Expected', hint: 'what should happen', value: 'the lamp stays lit while any player is inside the tower' },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'Anthropic: be clear and direct, and be specific about the output format and constraints you want. OpenAI: give the model the context it needs, and examples of inputs with the desired output.',
    ],
    tips: ['Ask for the reproduction output before the fix. An agent that cannot show the bug usually has not found it.'],
    sources: [
      { label: 'Anthropic: prompt engineering best practices', url: 'https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices' },
      { label: 'OpenAI: prompt engineering', url: 'https://platform.openai.com/docs/guides/prompt-engineering' },
    ],
  },
  {
    id: 'review-changes',
    title: 'Review my changes',
    category: 'code',
    engines: ['roblox', 'unity', 'threejs'],
    target: 'Your coding agent',
    limit: null,
    limitNote: 'An instruction to the agent, not a generator prompt.',
    template:
      'Review the uncommitted changes in {{scope}} as a reviewer, not as the author.\n\nFor each finding give the file and line, why it is wrong, and the smallest fix. Look for: logic errors, unhandled null or nil, input trusted from a client, allocations per frame, leaked listeners or connections, and errors that are swallowed.\n\nRank the findings by how much damage they do. Show me the findings as a list. Do not rewrite the code, and do not fix anything until I choose which findings to act on.',
    slots: [
      {
        id: 'scope',
        label: 'Scope',
        hint: 'what to look at',
        value: 'the files I have changed',
        options: ['the files I have changed', 'src/ only', 'the whole project'],
      },
    ],
    negative: null,
    negativeNote: '',
    notes: [
      'Anthropic: be clear and direct, and be specific about the output format and constraints you want. OpenAI: give the model the context it needs, and examples of inputs with the desired output.',
    ],
    tips: ['Ask for findings without fixes. A review that edits the code turns a decision into a diff you did not ask for.'],
    sources: [
      { label: 'Anthropic: prompt engineering best practices', url: 'https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/claude-prompting-best-practices' },
      { label: 'OpenAI: prompt engineering', url: 'https://platform.openai.com/docs/guides/prompt-engineering' },
    ],
  },
  ...([
    ['first-minute','First minute without coaching','code','Playtest','the opening minute','Start from a clean launch. Record the first meaningful input, first consequence and first point of hesitation. Repeat on a different route.'],
    ['feel-lab','Game feel experiment','code','Polish','the signature interaction','Record a baseline. Compare two versions that differ by one parameter. Keep the more readable response. Report what a human should compare blind.'],
    ['second-run','A reason to try again','code','Polish','the failure and retry loop','Preserve stakes. Make the cause of failure legible and show one alternative strategy. Check retry time, stale state and the outcome of a different choice.'],
    ['character-read','Character silhouette review','model3d','Playtest','the playable character at normal camera distance','Compare the live character with the approved turnaround. Check proportions, facing, signature shapes, material contrast and readability in motion.'],
    ['model-inspection','3D model import review','model3d','Playtest','the main 3D models and props','Trace the source to the model actually loaded. Check scale, shading, grounding, contact shadows, pivot movement and collision. Report substituted or unused exports.'],
    ['rig-stress','Rig stress test','rigging','Playtest','the existing rig and attachments','Check deep bends, torso twists, airborne poses and sharp changes of direction. Identify the first broken joint or slipping accessory with the action and frame.'],
    ['motion-audit','Movement and transition review','rigging','Playtest','the animation transitions on the existing character','Compare starts, stops, turns, interrupted actions and recoveries. '+motionComparison],
    ['camera-check','Camera comfort pass','code','Polish','the gameplay camera','Test reversals, tight corners and occlusion. Keep landmarks legible and the player visible. Compare motion with optional shake disabled.'],
    ['level-read','Level navigation pass','code','Polish','the first playable route','Check sightlines, challenge spacing, safe introduction, an alternate route and wrong-turn recovery. Improve one landmark or cue and replay.'],
    ['effects-read','Effects and lighting review','code','Playtest','the lighting and busiest effects','Compare the focal point with effects on and off where supported. Check critical cues, HUD contrast and the worst observed hitch.'],
  ] as const).map(([id,title,category,verb,subject,check]):Recipe=>({
    id,title,category,engines:['roblox','unity','threejs'],target:'Studio Director',limit:null,
    limitNote:verb==='Playtest'?'Read-only review of an existing game.':'One focused change with a comparison and retest.',
    template:verb+' {{subject}} in the current project. {{check}}\n{{constraints}}\nReport the build, inputs, observed result, evidence and any checks you could not run.',
    slots:[
      {id:'subject',label:'Focus',hint:'Name the action, level or asset',value:subject},
      {id:'check',label:'Test route',hint:'Which moments should be compared?',value:check},
      {id:'constraints',label:'Boundaries',hint:'What must stay intact?',value:verb==='Playtest'?'Review only. Keep game files unchanged.':'Change only the requested behavior. Preserve the existing art direction and controls.'},
    ],
    negative:null,negativeNote:'',notes:[],sources:[],
    tips:['Use the same inputs and camera for a repeatable comparison. Keep player observations separate from agent predictions.'],
  })),
  ...cinematicRoles.map((role):Recipe=>({
    id:role.id, title:role.name, category:'cinematics', engines:['roblox','unity','threejs'],
    target:'Studio · '+role.name, limit:null, limitNote:'Keep the scene within its agreed time and shot budget.',
    template:'{{beat}}\n{{timing}}\n{{continuity}}\n{{return}}\n'+role.rule,
    slots:[
      {id:'beat',label:'Scene',hint:'What changes for the player?',value:role.example},
      {id:'timing',label:'Timing',hint:'Duration and shot budget',value:'Allow eight seconds and at most three shots.'},
      {id:'continuity',label:'References',hint:'Cast, location, engine and art direction',value:'Match the current level, approved art and existing game assets.'},
      {id:'return',label:'Return to play',hint:'Trigger, next action and skip behavior',value:'On completion or skip, give the player control facing the next objective.'},
    ],
    negative:null,negativeNote:'',notes:[],sources:[],
    tips:['Use the same shot IDs for direction, panels and runtime cues. Check the handoff with audio muted.'],
  })),
];

export const RECIPE_BY_ID: Record<string, Recipe> = Object.fromEntries(RECIPES.map((r) => [r.id, r]));
