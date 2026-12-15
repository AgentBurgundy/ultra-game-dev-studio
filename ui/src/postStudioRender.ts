import * as THREE from 'three';
import type {Look} from './postStudioData';

// Work on display colors throughout. A neutral preset must exactly match a
// local screenshot, including images already tone-mapped by a game.
const vertexShader = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position, 1.);
}
`;
const highlights = `
varying vec2 vUv;
uniform sampler2D source;
uniform float threshold;
void main() {
  vec3 pixel = texture2D(source, vUv).rgb;
  float peak = max(max(pixel.r, pixel.g), pixel.b);
  gl_FragColor = vec4(pixel * smoothstep(threshold - .12, threshold + .12, peak), 1.);
}
`;
const grade = `
varying vec2 vUv;
uniform sampler2D source, glints;
uniform float amount, exposure, contrast, temperature, saturation, shadows, highlights;
uniform float intensity, radius, vignette, aberration, grain;

float noise(vec2 p) {
  return fract(52.982 * fract(dot(p, vec2(.06711056, .00583715))));
}

void main() {
  vec3 original = texture2D(source, vUv).rgb;
  vec3 c = original;
  vec2 offset = vUv - .5;
  float edge = smoothstep(.02, .47, dot(offset, offset));
  if (aberration > 0.) {
    vec2 fringe = offset * edge * .026 * aberration;
    c.r = texture2D(source, vUv + fringe).r;
    c.b = texture2D(source, vUv - fringe).b;
  }
  if (intensity > 0.) {
    float lod = 1. + 4. * radius;
    vec3 glow = .35 * textureLod(glints, vUv, lod - 1.).rgb +
                .40 * textureLod(glints, vUv, lod).rgb +
                .25 * textureLod(glints, vUv, lod + 1.5).rgb;
    // Screen blend keeps structure in an already bright sky or window.
    c += glow * (1. - c) * intensity * 1.25;
  }
  c *= exp2(exposure / 2.2);
  vec3 weights = vec3(.2126, .7152, .0722);
  float brightness = dot(c, weights);
  c += .26 * (shadows * (1. - smoothstep(.0, .58, brightness))
                 + highlights * smoothstep(.35, 1., brightness));
  c *= exp2(temperature * vec3(.84, .1, -.84));
  c = (c - .43) * exp2(contrast) + .43;
  c = mix(vec3(dot(c, weights)), c, 1. + saturation);
  c *= 1. - vignette * edge;
  c += (noise(gl_FragCoord.xy) - .5) * grain * .26;
  gl_FragColor = vec4(mix(original, clamp(c, 0., 1.), amount), 1.);
}
`;

// No continuous animation loop. Reuse the highlight pyramid until the user
// changes either its threshold or the source image.
export function createPostRenderer(host:HTMLDivElement){
  const renderer=new THREE.WebGLRenderer({preserveDrawingBuffer:true,alpha:false});
  const canvas=renderer.domElement;
  canvas.setAttribute('aria-label','Processed image');
  host.appendChild(canvas);
  const texture=new THREE.CanvasTexture(document.createElement('canvas'));
  const pyramid=new THREE.WebGLRenderTarget(1,1,{
    generateMipmaps:true,minFilter:THREE.LinearMipMapLinearFilter,depthBuffer:false,
  });
  const scene=new THREE.Scene(),camera=new THREE.OrthographicCamera(-1,1,1,-1,0,2);
  const extractor=new THREE.ShaderMaterial({vertexShader,fragmentShader:highlights,
    uniforms:{source:{value:texture},threshold:{value:0}}});
  const uniforms:Record<string,THREE.IUniform>={
    source:{value:texture},glints:{value:pyramid.texture},
  };
  const effect=new THREE.ShaderMaterial({vertexShader,fragmentShader:grade,uniforms});
  const plane=new THREE.Mesh(new THREE.PlaneGeometry(2,2),effect);
  plane.frustumCulled=false;
  scene.add(plane);
  let source:HTMLCanvasElement|undefined;
  let threshold:number|undefined;
  function draw(look:Look,width:number,height:number){
    const v=look.values;
    if(width!==canvas.width||height!==canvas.height)renderer.setSize(width,height,false);
    if(v.bloom&&v.intensity&&v.threshold!==threshold){
      threshold=v.threshold;
      extractor.uniforms.threshold.value=threshold/100;
      plane.material=extractor;
      renderer.setRenderTarget(pyramid);
      renderer.render(scene,camera);
      renderer.setRenderTarget(null);
      plane.material=effect;
    }
    const values={
      amount:v.mix/100,
      exposure:v.grade?v.exposure:0,
      contrast:v.grade?v.contrast/100:0,
      saturation:v.grade?v.saturation/100:0,
      temperature:v.grade?v.temperature/100:0,
      shadows:v.grade?v.shadows/100:0,
      highlights:v.grade?v.highlights/100:0,
      intensity:v.bloom?v.intensity/100:0,
      radius:v.radius/100,
      vignette:v.lens?v.vignette/100:0,
      aberration:v.lens?v.aberration/100:0,
      grain:v.lens?v.grain/100:0,
    };
    for(const [name,value] of Object.entries(values))uniforms[name]={value};
    renderer.render(scene,camera);
    canvas.dataset.look=look.id;
    canvas.dataset.exposure=String(v.exposure);
    canvas.dataset.ready='1';
  }
  return {
    canvas,
    setSource(image:HTMLCanvasElement,choices:Look[],previews:HTMLCanvasElement[]){
      source=image;
      texture.image=image;
      texture.needsUpdate=true;
      pyramid.setSize(Math.max(1,image.width>>1),Math.max(1,image.height>>1));
      threshold=undefined;
      for(const [index,preview] of previews.entries()){
        const ratio=Math.min(280/image.width,160/image.height);
        const w=Math.max(1,Math.round(image.width*ratio)), h=Math.max(1,Math.round(image.height*ratio));
        draw(choices[index],w,h);
        preview.width=w;
        preview.height=h;
        preview.getContext('2d')?.drawImage(canvas,0,0);
      }
    },
    render(look:Look){
      if(source)draw(look,source.width,source.height);
    },
    dispose(){
      canvas.remove();
      plane.geometry.dispose();
      extractor.dispose();
      effect.dispose();
      pyramid.dispose();
      texture.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
