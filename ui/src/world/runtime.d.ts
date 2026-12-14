declare module '*world/three.mjs' {
  import type {Group,Object3D,OrthographicCamera,Vector3} from 'three';
  export function fitGear(three:typeof import('three'),actor:Object3D,gear:Object3D):void;
  export function createWorld(three:typeof import('three'),world:unknown,models:Map<string,Object3D>,clone:(src:Object3D)=>Object3D):{
    root:Group;nodes:Map<string,Group>;missing:string[];tick:(dt:number)=>void;
    frame:(camera:OrthographicCamera,width:number,height:number,focus:Vector3,turn:number,zoom:number)=>void;
    dispose:()=>void;
  };
}
