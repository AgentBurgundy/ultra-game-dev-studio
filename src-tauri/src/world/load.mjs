import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {createWorld} from './three.mjs'
export async function loadWorld(scene, base=new URL('./',import.meta.url)){
  const data=await fetch(new URL('world.json',base)).then(r=>r.json())
  const source=new GLTFLoader()
  const templates=new Map()
  const models=new Map()
  await Promise.all(data.assets.map(async asset=>{
    const model=await source.loadAsync(new URL('Models/'+asset.id+'.glb',base).href)
    models.set(asset.id,model)
    templates.set(asset.id,model.scene)
  }))
  const result=createWorld(THREE,data,templates,clone)
  scene.add(result.root)
  scene.background=new THREE.Color(data.sky)
  return {...result,data,models}
}
