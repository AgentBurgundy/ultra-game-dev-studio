// Use the actual assignment for choosing a deliverable. The surrounding game
// can have characters, HUD and tiles even when this artist owns just one.
const pixels=/\b(?:pixel[- ]?(?:art|style|graphics|sprites?|platformer)|(?:8|16)[- ]bit)\b/i;
const excluded=/\b(?:no|avoid|without|skip|non|not|never|don['’]t use)[- ]+(?:any )?pixel/i;
const otherStyle=/\b(?:hand[- ](?:painted|drawn)|vector|watercolou?r|painted|cel[- ]shaded)\b/i;
const platforms=/\b(?:platformers?|platform(?:ing)? game|side[- ]scroll(?:ing|er)?)\b/i;
const threeD=/\b(?:3[- ]?d|third[- ]person|first[- ]person)\b/i;

const craft='Draw on one native pixel grid. Keep a fixed camera angle and consistent pixel density. Start with a solid silhouette, leave clear gaps between limbs or shapes, then group light and shadow into deliberate pixel clusters. Use a small shared palette with distinct values, one light direction and a focal accent. Refine uneven stair steps, stray pixels, banding and muddy outlines. Avoid smooth gradients, soft edges, mixed pixel sizes and automatic pixelation of a large painting.';
const tiles='For tiles, vary larger shapes inside each cell. Test matching edges in a 3 by 3 repeat with the intended neighbors. Remove seams and obvious repeated marks.';
const ledges='Keep the walkable edge continuous and the collision line fixed. Preview a short platform with both end caps and matching fill below. Avoid false ledges in the background.';
const scenery='For scenery, use broad, quiet shapes in the distance. Separate layers by value and reduce contrast behind the player. Check the scrolling join and leave space around the route.';
const poses='For characters, finish one master pose at native size from the approved design first. Check the silhouette as a single color and make its signature detail readable at 1x. Carry its landmarks, proportions, palette and light into each pose.';
const motion='Draw distinct key poses before in-betweens. Keep planted feet on a shared ground line. Use opposing arm and leg motion, weight shifts and secondary follow-through where appropriate. Avoid sliding, stretching or rotating a single cutout.';
const action='For the requested platforming actions, read the pose in silhouette. Separate contact, push-off and flight in a run cycle. Distinguish rise, jump apex, fall and a compressed landing. Let the controller move the character through the world.';

function sampling(engine:string){
  if(engine==='Unity')return 'Check consistent Pixels Per Unit, Point filtering, uncompressed sprite imports and pixel camera settings.';
  if(engine==='Roblox')return 'For ImageLabels use Pixelated resampling and check ImageRectOffset and ImageRectSize against the atlas.';
  const canvas='On Canvas 2D disable imageSmoothingEnabled after resizing and check pixelated CSS scaling.';
  return engine==='three.js'?'For Three.js pixel sprites check NearestFilter on magnification and minification at the intended zoom. '+canvas:canvas;
}

export function pixelBrief(role:string,engine:string,goal:string,scope:string,context:string,integration:boolean){
  const source=goal+'\n'+context;
  const platform=platforms.test(source)&&!threeD.test(source)&&!/\b(?:top[- ]down|isometric)\b/i.test(source);
  const defaultPixel=(platform&&/\b2[- ]?d\b/i.test(source))||(role==='textures'&&!threeD.test(source));
  const pixel=!excluded.test(source)&&(pixels.test(source)||(defaultPixel&&!otherStyle.test(source)));
  if(role==='textures'){
    const hud=/^Art\/UI\//i.test(scope)||/\b(?:icons?|hud)\b/i.test(goal)&&!/\b(?:animated|animation|cycle)\b/i.test(goal);
    const terrain=!hud&&/\b(?:tiles?(?:[- ]?sets?)?|terrain|platform edges?)\b/i.test(goal);
    const background=!hud&&/\b(?:parallax|backdrops?|background layers?|scenery)\b/i.test(goal);
    const effect=/\b(?:effects?|vfx|particles?|sparks?|explosions?|dust)\b/i.test(goal);
    const actor=/\b(?:hero|player|characters?|protagonist|enem(?:y|ies)|avatar|walk|run|jump|idle|locomotion)\b/i.test(goal);
    const character=!hud&&!effect&&(actor||!terrain&&!background&&
      (platform||/\b(?:sprite sheet|spritesheet|poses?|animate)\b/i.test(goal)));
    const animated=!hud&&!/\b(?:static|single pose|still image|no animation)\b/i.test(goal)&&
      (character||effect||!terrain&&!background||/\b(?:animated|animation|cycle)\b/i.test(goal));
    return [
      pixel?craft:'',
      hud?'Deliver a static HUD icon atlas with a named rectangle map. Check distinct silhouettes at actual HUD size on light and dark scenes. Do not add characters or animation frames.':'',
      terrain?tiles:'',
      terrain&&platform?ledges:'',
      background?scenery:'',
      character?poses:'',
      character&&animated?motion:'',
      animated&&character&&platform?action:'',
      animated?'Deliver a PNG '+(effect?'effect atlas':'sprite sheet')+' with multiple frames. Pack the final cells on an exact grid after drawing. Slice the exported PNG back into frames and play at game speed. Correct clipping, loop seams, pivot drift and unintended flicker. Supply frame durations and named clips with the sheet.':'',
      'If image generation is available and authorized, supply the approved image as a visual reference. Use the result to guide individual cells. Inspect and clean them before packing. Never ship a rescaled concept sheet, generic shapes or a raw generated grid. Include sprite or atlas in the PNG filename.',
    ].filter(Boolean).join('\n');
  }

  // A 3D scene with a pixel HUD still uses the project's regular camera.
  if(!pixel||threeD.test(source))return '';
  switch(role){
    case 'orchestrator':
      return 'For a pixel-art game record tile size, sprite cell dimensions, camera view, palette accents and the visual distinction between player, terrain and background in the shared design. Honor any existing art direction and scale. Give the textures artist explicit outputs for the requested sprites and terrain. Keep animated characters and static tile sets in separate atlases. Name the consumer of each atlas.';
    case 'concept':
      return 'For pixel art use image generation to explore one distinctive silhouette and a recognizable motif drawn from the game premise. Show a gameplay crop at the actual camera angle with the player against the busiest terrain. Include a small palette strip and consistent key poses. Preserve the project grid. If none exists, choose a tile size and a compatible sprite scale before drawing. Check readability at 1x. For the reference sheet only, enlarge by a whole number with nearest-neighbor sampling so both PNG dimensions are at least 256 pixels. '+(platform?'Show a side view with a clear takeoff edge, airborne pose and landing target. ':'')+craft;
    case 'world':
      return 'Use the shared tile grid. Align visible surfaces with collision. Keep decorative layers quieter than the walkable route. Check silhouettes and tile seams during camera movement.';
    case 'code':
      return (integration?'Use the delivered atlas and its exact rectangles, pivots and frame durations. Bind poses to actual movement and remove superseded placeholder art. ':'')+
        'For pixel art keep simulation precise and align final drawing to a consistent pixel grid. Prefer integer display scaling when it fits. Check camera motion for shimmer and atlas bleed. '+sampling(engine);
    case 'review':
      return 'Inspect a native-size gameplay capture and moving frames at the intended display scale. Compare the player to the approved reference over busy scenery. Check for blur, uneven pixels, edge halos, atlas bleed, foot sliding and animation pops.'+
        (platform?' Inspect takeoff, apex and landing. Check that visible ledges match collision and that distant scenery cannot be mistaken for a platform.':'')+
        'For a defect name the frame or location and distinguish a defect in the PNG from a slicing or rendering issue when possible.';
    default:return '';
  }
}
