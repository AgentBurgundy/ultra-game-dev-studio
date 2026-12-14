const native:Record<string,string>={
  orchestrator:'Target a root .uproject and a playable native level. Use the existing engine version. For a new project prefer installed UE 5.9. Assign disjoint C++ or editor-script scopes. Serialize level and binary asset writes. Finish with native packaging, launch and gameplay QA.',
  world:'Use World Partition only where justified. Author a deterministic PCG graph or placed actors with collision, navigation bounds, readable landmarks, streaming checks and a PlayerStart. Save only the new or assigned level.',
  code:'Match the project modules and GameMode. Reuse Enhanced Input, gameplay components and replication conventions. Verify default maps, possession, restart and packaging. Keep runtime code independent of editor Python.',
  'environment-3d':'Prepare modular meshes with cm scale, aligned pivots, collision and material slots. Validate Interchange imports in the actual level. Use instancing for repeated props.',
  'character-3d':'Preserve existing skeletal meshes. Match the project skeleton, neutral pose, socket names, materials and scale. Check the imported silhouette against its references.',
  rigging:'Verify the actual Skeleton and Skeletal Mesh. Audit joint names, influences, sockets, retarget poses and root transforms. Check IK Rig and Control Rig compatibility on extreme poses.',
  animation:'Work from existing skeletons, IK Retargeter and Animation Blueprints. Inspect root-motion policy and blend transitions. Align notifies to measured contacts, sync markers and state exits. Verify at gameplay speed in a native map.',
  'technical-art':'Verify Interchange orientation, LODs and collision. Inspect skeleton compatibility, retargeting, animation graphs and runtime costs on the existing project.',
  materials:'Use parameterized material instances. Inspect the actual render path, shader cost, UV scale, mip response and normal orientation.',
  shaders:'Use materials, Niagara and pooled effects appropriate to the target. Bound overdraw and effect lifetime. Inspect gameplay captures and GPU cost.',
  'post-process':'Use the active Unreal camera, volumes and scalability settings. Check exposure stability, readability, TSR or pixel sampling, and frame time at target resolution.',
  interface:'Bind UMG or CommonUI to real game state. Check DPI scaling, focus navigation, input mode and controller fallback.',
  audio:'Use existing MetaSounds or Sound Cues with attenuation, concurrency and mix checks.',
  performance:'Capture representative CPU and GPU timings. Prefer available PerfToolset, stat commands or an authorized Insights trace. Tie bottlenecks to assets and compare the same route before and after.',
  review:'Use Studio results first. Report Project automation, offscreen captures, PIE and packaged gameplay separately. The unreal-start.png frame shows startup without the HUD. Inspect it for scene composition only. Record the actual map, build path, real inputs, frame timing and retry only when verified. NullRHI cannot establish visual quality. A screenshot alone cannot prove gameplay.',
  'cinematic-director':'Use Sequencer, Level Sequences and CineCamera actors. Verify bindings, camera cuts, skip, cleanup and return to gameplay.'
};
export function unrealAdvice(role:string){
  const live='Prefer files and batch work. For live edits use only the verified Unreal MCP session Studio attaches. Never launch or close an editor yourself. When Tool Search is present discover via list_toolsets, describe_toolsets and describe_tools before call_tool. Use scoped changes with undo. Never purchase, publish, pull Fab assets, upload content or change source control without a separate request.';
  const build='Package with the matching RunUAT BuildCookRun using -build -cook -stage -pak -archive and an archive directory under Builds. Verify cooked maps, executable and Project automation report. No browser substitute.';
  return ['Unreal Engine 5.',native[role]??'Respect Unreal content paths and existing assets. Work only in the assigned discipline.',
    ['orchestrator','code'].includes(role)&&build,
    !['concept','branding','import','textures','review','narrative','storyboard'].includes(role)&&live].filter(Boolean).join(' ');
}
