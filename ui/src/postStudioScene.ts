// A fixed camera and seed keep color grades comparable across sessions.
// Paint back to front once. The post stack can then treat this as a game capture.
export function renderSample(canvas:HTMLCanvasElement){
  const w=canvas.width=1280,h=canvas.height=720;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('Cannot draw the sample scene.');
  const c=ctx,pi=Math.PI,tau=pi*2;
  let seed=1744;
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  type Paint=string|CanvasGradient;
  type Point=[number,number];
  function ramp(y:number,end:number,...colors:string[]){
    const g=c.createLinearGradient(0,y,0,end);
    colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));
    return g;
  }
  function face(color:Paint,...points:Point[]){
    c.fillStyle=color;c.beginPath();
    for(const [x,y] of points)c.lineTo(x,y);
    c.closePath();c.fill();
  }
  function glow(x:number,y:number,rx:number,ry:number,color:string){
    const g=c.createRadialGradient(0,0,0,0,0,1);
    g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
    c.save();c.translate(x,y);c.scale(rx,ry);c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore();
  }
  function orb(x:number,y:number,r:number,color:Paint){
    c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,tau);c.fill();
  }

  // Twilight sky, atmosphere, the light catching the limb of a distant planet.
  c.fillStyle=ramp(0,440,'#152354','#53518e','#b47397','#ff9e76','#ffd998');
  c.fillRect(0,0,w,h);
  for(let i=0;i<670;i++){
    const x=rnd()*w,y=rnd()*210;
    c.globalAlpha=rnd()*(1-y/214);
    orb(x,y,rnd()**5*1.2+.35,'#fff4eb');
  }
  c.globalAlpha=1;
  const planet=c.createRadialGradient(238,39,43,238,39,163);
  planet.addColorStop(0,'#1e245617');planet.addColorStop(.95,'#ffacac46');planet.addColorStop(1,'#ffc9a6bc');
  orb(272,72,114,planet);
  orb(411,63,12,ramp(50,75,'#c798c135','#ffd2bd'));
  glow(642,348,570,295,'#ffad5bda');
  glow(642,350,240,190,'#ffeb92');
  orb(642,353,64,'#fff9d4');
  for(let i=0;i<44;i++){
    const x=rnd()*w,y=90+rnd()*230,span=30+rnd()*160;
    for(let j=0;j<6;j++)glow(x+rnd()*span,y-rnd()*9,span*rnd(),1+rnd()*8,'#ffdeb227');
  }

  // Faceted ridgelines. Each layer picks up more atmospheric haze at its base.
  const layers=['#db7374','#b95e73','#864565','#51345a','#272649'];
  for(const [i,color] of layers.entries()){
    const points:Point[]=[];
    const floor=364+i*20;
    for(let x=-50;x<w+60;x+=8+rnd()*22){
      const peak=Math.abs(x-640)/650;
      const altitude=peak*(115+42*Math.sin(x*.022+i*1.7)+22*Math.cos(x*.071+i*2)+rnd()*58)+rnd()*10;
      points.push([x,floor-altitude]);
    }
    face(ramp(floor-165,floor+9,color,i===4?'#594064':'#ffb485'),...points,[w+60,455],[-50,455]);
    for(let j=1;j<points.length;j++){
      const [x,y]=points[j],[px,py]=points[j-1];
      const sunward=x<640?y>py:y<py;
      face(sunward?'#ffc88e2d':'#39164927',[px,py],[x,y],[x+(x-640)*.05,floor+rnd()*15]);
    }
    if(i<4)glow(640,floor,680,65,'#ffc69082');
  }

  // The portal frame is an annulus with a recessed lip and offset rear rim.
  c.save();c.translate(640,299);
  const ring=(r:number,thickness:number,color:Paint,a=0,b=tau)=>{
    c.beginPath();c.arc(0,0,r,a,b);c.lineWidth=thickness;c.strokeStyle=color;c.stroke();
  };
  ring(116,2,'#ffefcfbb');
  ring(140,21,'#633446');
  ring(146,21,ramp(-156,150,'#10192f','#2f233f','#9b4250'));
  ring(136,4,'#ffbb6c');
  ring(134,2,'#fff6a9');
  ring(153,2,'#844456');
  for(let i=0;i<48;i++){
    const a=i*tau/48,b=a+tau/48-.012;
    ring(156,15,'#201e38',a,b);
    ring(162,2,'#744261',a,b);
    if(i%3===1){
      ring(161,30,'#181933',a-.018,b+.018);
      ring(161,26,'#40304d',a,b);
      ring(162,22,'#242139',a+.012,b);
      ring(158,2,'#ffba86',a+.03,b-.03);
    }else{
      ring(142,1.6,'#ffa461',a,b);
      ring(155,3,'#72f1ff',a,b);
      ring(166,1,'#3e2743',a,b);
    }
  }
  ring(183,1,'#7e6276',pi+.46,tau-.46);
  for(let i=0;i<65;i++)ring(177,2,'#633f5e',pi+i*pi/65,pi+i*pi/65+.01);
  c.restore();
  glow(640,392,370,115,'#ff9b5082');

  // Perspective projection onto the lake and the raised crossing.
  const project=(x:number,y:number,z:number):Point=>[640+x*700/z,389+(1.2-y)*700/z];
  function pier(x:number,z:number,width:number,height:number,lit:boolean,foot=-.8){
    const side=Math.sign(x),near=x-side*width,far=x+side*width;
    const slope=height*.055,back=z+width*2;
    const [u,v]=project(near,height,z),[,base]=project(x,foot,z);
    face(ramp(v,base,'#181931','#301f41','#22203c'),
      project(near,height,z),project(far,height+slope,z),project(far,foot,z),project(near,foot,z));
    face(ramp(v,base,'#ff9173','#99506b','#302845'),
      project(near,height,z),project(near,height,back),project(near,foot,back),project(near,foot,z));
    face('#f4a07b',project(near,height,z),project(near,height,back),project(far,height+slope,z));
    const size=width*700/z;
    c.fillStyle='#100e2477';c.fillRect(u+side*size*.41,v,size*.18*side,base-v);
    c.fillStyle='#ed758330';c.fillRect(u+side*1.74*size,v,.05*size*side,base-v);
    if(height>1.5){
      c.fillStyle='#06071f91';
      for(let i=0;i<3;i++)c.fillRect(u,v+size*(.27+i*.18),side*2*size,1);
      c.fillStyle='#ffaf9169';
      c.fillRect(u,v+size*.28,side*2*size,.7);
    }
    if(lit){
      const top=v+size*.45;
      c.fillStyle='#8bffff';c.fillRect(u+.15*size*side,top,Math.max(size*.054,1.5)*side,(base-v)*.36);
      glow(u,top+size*.5,size,1.8*size,'#00cafa4f');
    }
  }
  for(const s of [-1,1]){
    const towers=Array.from({length:30},()=>({
      x:s*(7+rnd()*21),z:19+rnd()*3,width:.25+rnd()*.54,height:1+rnd()**2*6,lit:rnd()>.6,
    }));
    for(const t of towers.sort((a,b)=>b.z-a.z))pier(t.x,t.z,t.width,t.height,t.lit);
    glow(640+s*280,430,420,73,'#f891a242');
    pier(s*2.38,11.7,.27,1.35,true);
    pier(s*2.93,11.2,.23,2.9,true);
  }
  const shore=445;
  // Sample a snapshot so ripples never force repeated copies of the full canvas.
  const sky=canvas.ownerDocument.createElement('canvas');
  sky.width=w;sky.height=shore;
  const skyContext=sky.getContext('2d');
  if(!skyContext)throw Error('Cannot draw the lake reflection.');
  skyContext.drawImage(canvas,0,0);
  c.save();c.translate(0,2*shore);c.scale(1,-1);
  for(let d=0;d<h-shore;d+=2){
    const offset=(rnd()-.5)*(4+d*.12);
    c.drawImage(sky,0,shore-2-d,w,2,offset-16,shore-2-d,w+32,2);
  }
  c.restore();
  c.fillStyle=ramp(shore,h,'#34184b55','#180b35b0','#0a173cf0');c.fillRect(0,shore,w,h-shore);
  for(let i=0;i<1800;i++){
    c.fillStyle=rnd()>.5?'#fdaab134':'#14112838';
    c.fillRect(rnd()*w,shore+rnd()*240,rnd()*45,.4+rnd());
  }

  // Wet paving and strip lights. Keep the reflection visible between seams.
  const ground=(x:number,z:number)=>project(x,0,z);
  const slab=(x:number,z:number,width:number,depth:number,color:Paint)=>
    face(color,ground(x,z),ground(x+width,z),ground(x+width,z+depth),ground(x,z+depth));
  slab(-2.8,2,5.6,13,ramp(445,720,'#511d4225','#0a192bb7'));
  glow(640,493,104,138,'#ffc56e70');
  for(let i=0;i<165;i++){
    const x=(rnd()-.5)*96,y=rnd()**2*134;
    c.fillStyle='#ffcb872e';
    c.fillRect(640+x,452+y,rnd()*15,1);
  }
  for(let i=0;i<16;i++){
    const z=14.5-i*.8;
    for(let j=-3;j<3;j++){
      slab(j*.75,z,.746,.785,rnd()<.5?'#49375c42':'#210f3225');
    }
    slab(-2.25,z,4.5,.017,'#0e1228');
    slab(-2.25,z+.021,4.5,.008,'#ffa28392');
    for(const side of [-1,1]){
      slab(side*2.25,z,side*.34,.78,'#171831');
      slab(side*2.23,z,side*.035,.76,'#94f9ff');
      slab(side*1.76,z,side*.012,.8,'#faab93');
      slab(side*1.59,z,side*.11,.04,'#ffa896');
      if(i%3===0)pier(side*2.55,z,.10,.37,true,0);
    }
  }
  // A lone traveler gives the architecture scale. The scarf catches the sun.
  c.save();c.translate(553,586);
  face('#15112995',[-9,-3],[21,0],[-26,134],[-106,134]);
  face('#101022',[-13,-79],[14,-78],[13,-44],[20,-5],[26,0],[10,0],[1,-50],[-12,-7],[-11,0],[-28,0],[-21,-7]);
  face('#151328',[-3,-112],[14,-106],[22,-74],[17,-56],[10,-59],[6,-72],[-15,-65],[-20,-94]);
  orb(-1,-118,11,'#ffaf6e');orb(-2,-117,11,'#171730');
  face('#2a2243',[-10,-119],[-6,-126],[4,-126],[9,-121],[5,-115],[-8,-115]);
  face('#332947',[-13,-84],[4,-102],[11,-88],[6,-74],[-14,-69]);
  face('#2a2140',[11,-103],[16,-99],[20,-85],[14,-86]);
  face('#352944',[3,-61],[12,-65],[14,-43],[7,-38]);
  face('#a75858',[13,-54],[16,-30],[21,-6],[17,-13]);
  face('#302343',[-15,-33],[-8,-31],[-12,-11],[-21,-7]);
  face('#87435c',[-5,-47],[-4,-42],[-13,-18]);
  face('#ff935e',[10,-107],[15,-105],[22,-75],[19,-80]);
  face('#d73447',[11,-108],[-3,-96],[-17,-79],[-46,-67],[-86,-71],[-111,-64],[-76,-83],[-52,-87],[-18,-110]);
  face('#8d2642',[-6,-100],[-34,-80],[-74,-79],[-94,-70],[-68,-85],[-47,-86]);
  face('#ff9255',[11,-108],[-15,-106],[-53,-86],[-18,-111]);
  c.fillStyle='#a6faff';c.fillRect(1,-96,3,15);
  c.restore();
  for(let i=0;i<104;i++){
    const x=rnd()*w,y=180+rnd()*495,r=rnd()**3*2;
    orb(x,y,r,'#ffe4a699');
    if(r>1.6)glow(x,y,8,8,'#ff922c55');
  }
}
