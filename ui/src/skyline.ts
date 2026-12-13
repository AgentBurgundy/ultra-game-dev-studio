// Dusk over Ultra City. Draw on an integer grid, then upscale with nearest-neighbour filtering.
// The banner, GitHub artwork and full-height loop all use the same 16-second timeline.
export const frames=192, fps=12;
const tau=Math.PI*2;
const round=Math.round;
type Ink=string|CanvasGradient;
type Mode='studio'|'poster'|'wide';

export function city(canvas:HTMLCanvasElement,mode:Mode='studio'){
 const poster=mode==='poster',wide=mode==='wide';
 const w=512,h=wide?288:160,top=wide?82:0;
 canvas.width=w;canvas.height=h;
 const out=canvas.getContext('2d',{alpha:false})!;
 let c=out;
 let seed=1711;
 const roll=(n:number)=>Math.floor((seed=seed*16807%2147483647)/2147483647*n);
 const pick=(a:string[])=>a[roll(a.length)];
 const box=(ink:Ink,x:number,y:number,width=1,height=1)=>{
   c.fillStyle=ink;c.fillRect(round(x),round(y),round(width),round(height));
 };
 function line(ink:Ink,x:number,y:number,x2:number,y2:number,weight=1){
   const n=Math.max(1,Math.abs(x2-x),Math.abs(y2-y));
   for(let i=0;i<=n;i++)box(ink,x+(x2-x)*i/n,y+(y2-y)*i/n,weight,weight);
 }
 // A scanline polygon keeps the diagonals stepped, including the helmet and the boots.
 function poly(ink:Ink,...p:number[]){
   const ys=p.filter((_,i)=>i%2);
   for(let y=Math.min(...ys);y<Math.max(...ys);y++){
     const xs:number[]=[];
     for(let i=0,j=p.length-2;i<p.length;j=i,i+=2){
       const a=p[i+1],b=p[j+1];
       if((a>y)!==(b>y))xs.push(round(p[i]+(y-a)*(p[j]-p[i])/(b-a)));
     }
     xs.sort((a,b)=>a-b);
     for(let i=0;i<xs.length;i+=2)box(ink,xs[i],y,xs[i+1]-xs[i]);
   }
 }
 function gradient(y:number,y2:number,...colors:string[]){
   const g=c.createLinearGradient(0,y,0,y2);
   colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));return g;
 }
 function glow(x:number,y:number,r:number,color:string){
   const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
   box(g,x-r,y-r,r*2,r*2);
 }
 function layer(draw:()=>void){
   const image=document.createElement('canvas');
   image.width=w;image.height=h;
   c=image.getContext('2d')!;c.translate(0,top);draw();c=out;
   return image;
 }
 const sx=poster?369:302, hero=poster?311:237, horizon=115;
 const stars=Array.from({length:wide?44:16},()=>[roll(w),roll(42+top)-top,roll(6),roll(3)+1]);
 const sky=layer(()=>{
   if(top)box(gradient(-top,1,'#0c0f32','#1c1c58','#3d287c'),0,-top,w,top);
   box(gradient(0,117,'#3d287c','#7141b4','#b654c4','#fc79a0','#ffb277','#ffcf9a'),0,0,w,160);
   glow(sx,73,179,'#ff8255cc');glow(sx,75,90,'#ffad5eda');
   for(let i=0;i<(wide?480:144);i++)box(pick(['#ffdab5aa','#bb90ffcc','#fff8ef70']),roll(w),roll(54+top)-top);
   const sun=gradient(20,112,'#fffeda','#ffe8a1','#ffc578','#ff826e');
   for(let y=-43;y<=43;y++){
     const r=round(Math.sqrt(43*43-y*y));
     if(![3,10,17,18,24,25,31,32,33,38,39,40].includes(y))box(sun,sx-r,68+y,2*r+1);
   }
 });
 const cloud=layer(()=>{
   for(let i=0;i<30;i++){
     const x=roll(w),y=12+roll(73),width=12+roll(50);
     const ink=y<38?'#db91ff47':y<65?'#ffaccc7a':'#ffca977a';
     for(const offset of [x,x-w]){
       box(ink,offset,y,width);
       box(ink,offset+5,y-1,round(width*.71));
       box(ink,offset+width*.42,y-3,width*.28,2);
       box(ink,offset+width*.54,y-4,width*.1);
       box(ink,offset+width*.5,y+2,width*.8);
     }
   }
 });
 const lights:number[][]=[];
 function skyline(depth:number){
   const mid=depth===1,near=depth===2;
   const ink=['#9550a0','#512c83','#211c50'][depth];
   const shadow=['#7a4092','#412570','#171638'][depth];
   const edge=['#ff9c98','#d671ac','#854b9c'][depth];
   let x=-6;
   while(x<512){
     const width=5+roll(7+depth*6);
     const distance=Math.min(1,Math.abs(x-sx)/143);
     const height=5+roll(10+depth*6)+round(distance*(6+roll(mid?44:31)));
     const y=horizon+depth*21-height;
     box(ink,x,y,width,225);
     if(roll(3)){
       const m=x+roll(width-3),peak=y-3-roll(7);
       box(ink,m,peak,4,y-peak);box(ink,m+1,peak-6,1,6);
       if(mid)lights.push([m+1,peak-7,roll(6)]);
     }
     const side=x<sx?x+width-1:x;
     box(edge,side,y,1,round(height*.62));box(edge,x,y,width);
     box(shadow,x<sx?x:x+width*.6,y+1,round(width*.4),170);
     if(depth){
       const windowWidth=roll(3)===0?width-4:2;
       const tint=pick(near?['#7441a5','#4655ad','#7945a8']:['#b065bd','#e973ac','#8351c0']);
       for(let i=x+2;i<=x+width-2-windowWidth;i+=windowWidth+2)
         for(let j=y+4;j<h-top;j+=4){
           if(roll(5)<2)continue;
           const lit=roll(8)===0;
           box(lit?pick(['#ffab85','#ff7faf','#70d5ff']):tint,i,j,windowWidth,1+roll(2));
           if(lit&&roll(4)===1)lights.push([i,j,roll(6)]);
         }
     }
     x+=width+roll(3);
   }
 }
 function spire(x:number,y:number,flip=false){
   c.save();c.translate(x,y);if(flip)c.scale(-1,1);
   box('#382061',0,16,20,143);box('#2b205b',3,8,14,10);box('#2b205b',6,4,8,5);
   box('#382061',9,-11,1,16);box('#382061',6,-1,1,7);box('#ffb7b1',9,-12,1,2);
   box('#ff93b3',12,4,2,4);box('#ff93b3',16,8,1,8);box('#ff93b3',18,16,2,58);
   box('#472473',13,19,5,72);box('#ff88aa',3,8,14);
   for(let y=21;y<94;y+=5){box('#9551bd',3,y,8);box('#e579ab',13,y,3,2)}
   box('#1f194b',1,26,1,63);box('#241849',8,11,2,5);c.restore();
 }
 const town=layer(()=>{
   for(let d=0;d<2;d++){
     const ink=d?'#a650a3':'#ce5c9f';
     let last=80;
     for(let x=-32;x<w;x+=16){
       const next=round(107-Math.min(Math.abs(x-sx)/6,23)+roll(20)-20+d*11);
       for(let i=0;i<16;i++)box(ink,x+i,last+(next-last)*i/16+roll(2),1,90);
       last=next;
     }
   }
   skyline(0);skyline(1);
   spire(104,36);spire(poster?416:405,39,true);if(!poster)spire(374,77,true);
   box(gradient(63,136,'#ff699000','#eb71a62d','#ff91a57a'),0,63,w,110);
   skyline(2);
   box(gradient(95,201,'#17134600','#2314426b','#1a1336d0'),0,95,w,125);
 });
 // Dark framing towers with lit edges, vent panels, roof masts and power lines.
 const night='#10112c',plum='#251d4d',mint='#67f7ef';
 function tower(x:number,y:number,width:number,right=false){
   c.save();c.translate(x,y);if(right)c.scale(-1,1);
   box(night,0,0,width,210);box(night,3,-6,width-10,8);
   box('#7244ae',0,0,width,2);box('#ff83b5',width-2,0,2,54);box('#ca5da7',width-8,-6,1,6);
   box(plum,width-11,3,8,170);box('#452975',width-6,3,3,170);
   for(let j=9;j<140;j+=6){
     box('#181538',2,j,width-6,2);
     if(roll(5))box(pick(['#6867db','#9f4ca1','#483578','#fc91ac']),width-9,j,5);
     if(roll(3))box('#413373',5,j,width-19);
   }
   for(const off of [5,10,width-11]){
     const mast=9+roll(31);box(night,off,-mast,1,mast);box('#ff6d9c',off,-mast-1,1,2);
   }
   c.restore();
 }
 const front=layer(()=>{
   tower(38,75,31);tower(-6,28,36);tower(512,23,35,true);tower(476,66,36,true);
   for(const [x,y,width,sag] of [[17,18,68,13],[20,25,65,10],[436,18,61,14],[436,25,56,10]]){
     for(let i=0;i<width;i++)box(night,x+i,y+Math.sin(i*Math.PI/width)*sag);
   }
   box(night,17,15,1,16);box(night,497,10,1,20);
   for(const x of [84,435]){
     box(night,x,6,2,118);box(night,x-6,18,14,2);box(night,x-5,25,13);
     box('#d47bc8',x,6,1,10);box(night,x-4,14,1,6);box(night,x+5,13,1,7);
   }
   // An illuminated sign in the shape of the studio mark.
   box(night,23,49,19,29);box('#6742a0',23,49,19);box('#6742a0',41,50,1,25);
   glow(32,63,21,'#8b40f583');box('#c2a0ff',26,56,3,11);box('#b690ff',31,56,3,9);
   box('#905bff',36,56,3,11);box(mint,36,56,3,4);box('#a772ff',28,66,9,3);
   box('#dc81ff',27,72,11);box(night,462,38,18,3);box(night,462,58,18,3);
   box(night,461,39,9,31);box('#fa7bbe',463,40,5,31);box(night,464,42,2,26);
   for(let i=0;i<4;i++)box('#fc7ac3',464,43+i*7,3,4);
   // Roof and its silhouetted leading edge.
   const x=hero-104;
   box(night,0,145,hero-70,80);box('#211943',0,141,hero-70,4);box('#8f4ea2',0,140,hero-70);
   box(night,x,129,160,100);box('#4d2e69',x,129,160,3);
   box('#241a44',x,132,160,6);box('#9b5480',x,129,160);
   box('#ff997d',hero-7,129,63);box('#ffcf91',hero+50,129,6);
   box(night,x-5,136,168,5);box('#4a285d',x,142,160,2);
   for(let j=0;j<10;j++){box('#130f2c',x+16*j,130,1,6);box('#381f53',x+j*16+5,135,6)}
   for(const a of [x+8,hero+23]){
     box('#23183f',a,145,19,54);box('#150e2a',a+3,145,9,50);
     for(let y=150;y<207;y+=12)box('#301f4a',a+3,y,5,3);
   }
   for(const x of [0,365]){
     box(night,x,153,165,4);box(night,x,172,171,2);
     for(let i=x;i<x+166;i+=32)box(night,i,149,4,65);
   }
   box(night,hero-45,129,60,2);
   box('#090b20',hero+191,148,3,61);
   box('#090b20',x+61,141,3,6);
   for(let j=0;j<3;j++)for(let i=0;i<146;i++){
     box('#090b20',x-83+i,144+Math.sin(Math.PI*i/146)*(24+j*7));
     box('#090b20',hero+46+i,146+i*.089+Math.sin(Math.PI*i/146)*(14+j*4));
   }
   for(let i=0;i<4;i++){
     box('#201843',x+52,151+i*5,40,3);
     box('#382254',x+52,151+i*5,40,1);
   }
 });
 const ink='#0a0d23',metal='#21204a',steel='#48417b',rim='#ff9a76',cold='#837aff';
 // The near leg is braced behind the far one. Everything below the belt stays planted.
 const stance=layer(()=>{
   c.save();c.translate(hero,129);
   poly(ink,-7,-35,9,-35,16,-23,15,-9,18,-5,23,-3,23,0,8,0,7,-5,6,-19,0,-25,-6,-17,-12,-6,-12,0,-25,0,-25,-4,-21,-8,-17,-19,-17,-24,-12,-27);
   poly(metal,3,-30,9,-30,14,-23,12,-21,7,-22);
   poly(steel,8,-22,14,-22,15,-18,12,-16,9,-18);
   box(ink,9,-21,5,2);box(rim,14,-21,2,5);line(rim,9,-33,16,-24);
   poly(metal,8,-14,13,-15,13,-10,10,-6,9,-8);box(steel,9,-14,3,1);
   box(rim,15,-12,1,5);box(rim,18,-5,3);box(metal,9,-3,7,2);
   poly(metal,-16,-23,-10,-28,-4,-26,-7,-20,-11,-17,-17,-18);
   poly(steel,-16,-22,-12,-24,-8,-23,-9,-20,-14,-20);
   line(cold,-16,-22,-13,-24);line(metal,-19,-9,-15,-16,3);
   line(steel,-20,-9,-17,-15);box('#705bb1',-23,-5,3);box(metal,-23,-3,7,2);
   box('#d45284',-13,-22,3);box('#693572',11,-5,6);box('#ff926a',14,-6,2);
   c.restore();
 });
 function scarf(t:number){
   // Both tails share a fixed knot. The wave travels from neck to tip with increasing amplitude.
   for(const tail of [1,0]){
     const length=tail?68:90;
     for(let i=0;i<length;i++){
       const d=i/length;
       const wave=Math.sin(i*.096-t*6+tail*.75)+.34*Math.sin(i*.18-t*9+1);
       const y=-52+(tail?7:0)+Math.sin(i*.071+tail)*4+wave*(1+5*d)+d*(tail?10:-4);
       const thickness=round((1-d**4)*(tail?4:7)+(tail?0:1.1*Math.sin(i*.08-t*4)));
       if(thickness<=0)continue;
       box('#421538',-9-i,y,1,thickness+1);
       box(tail?'#a71a56':'#f52662',-9-i,y,1,thickness);
       box(tail?'#ed2c69':'#ff7170',-9-i,y,1,Math.min(2,thickness));
       if(thickness>4&&Math.sin(i*.11-t*7)>.04)box(tail?'#691345':'#b81452',-9-i,y+thickness-3,1,3);
     }
   }
 }
 function ronin(t:number){
   c.save();c.translate(hero,129);
   const lift=round(.72*Math.sin(4*t));
   c.translate(0,lift);
   // Sheath and harness behind the near shoulder.
   line(ink,-27,-64,-6,-40,5);line(steel,-26,-64,-9,-45);
   line(cold,-27,-62,-23,-65,2);line(ink,-20,-48,-10,-57,3);
   line(steel,-20,-48,-10,-57);
   for(let i=0;i<3;i++)line('#a366b5',-24+i*3,-60+i*3,-22+i*3,-62+i*3);
   line(ink,-27,-12,6,-45,4);line(steel,-26,-12,-4,-34);
   scarf(t);
   // Jacket, rear arm, waist and segmented gauntlet.
   poly(ink,-11,-50,10,-51,15,-44,15,-37,20,-33,19,-27,14,-26,9,-33,9,-27,-3,-27,-12,-23,-17,-24,-12,-35,-16,-41);
   poly(metal,1,-46,11,-46,10,-39,4,-37,0,-40);
   poly(steel,2,-46,11,-47,9,-44,4,-43);box(rim,12,-46,2,5);
   line(rim,15,-38,19,-34);box(rim,19,-33,1,4);
   box(metal,3,-36,6,2);box(metal,3,-33,5);
   line('#635aaf',-1,-44,4,-40);line(rim,11,-46,11,-41);line('#6a4164',9,-37,9,-34);
   box('#603060',-10,-32,18,2);box(steel,1,-33,4,4);box('#ffbc77',3,-32);
   poly('#1b173c',-12,-37,-4,-36,-4,-30,-14,-25);
   poly(metal,-14,-45,-8,-49,-3,-48,0,-43,-3,-39,-5,-37,-5,-28,-9,-25,-14,-28,-13,-36,-17,-39);
   poly(ink,-14,-40,-5,-42,-4,-38,-12,-36);box('#645fba',-14,-44,2,4);
   poly(steel,-14,-45,-10,-48,-5,-47,-3,-44,-8,-42,-15,-42);
   line(cold,-15,-44,-10,-48);box('#b69eff',-10,-48,5);box(mint,-13,-44,4);
   poly(steel,-13,-35,-8,-37,-6,-33,-9,-30,-13,-30);
   box(ink,-13,-34,6);box('#9582d4',-13,-34,1,4);box(metal,-12,-28,6,3);box(ink,-12,-25,6,2);
   // Faceted helmet, ear module and wraparound visor.
   poly(ink,-11,-55,-12,-63,-7,-71,7,-71,13,-67,16,-61,14,-53,9,-48,-6,-48);
   poly(metal,-11,-62,-6,-69,6,-70,12,-66,14,-63,0,-59,-4,-62);
   poly(steel,-9,-65,-6,-69,7,-70,12,-66,5,-67,-3,-66,-6,-63);
   line('#8575c2',-11,-63,-6,-70);box('#be8fc0',-5,-71,11);
   line(rim,6,-71,13,-67);line('#ffe095',13,-67,16,-61);
   box(ink,-11,-63,2,8);box(steel,-12,-62,6,7);box(ink,-11,-61,4,5);box(mint,-10,-60,1,3);
   box('#594270',-7,-64,4,2);line('#39315a',-4,-62,1,-57);
   poly(metal,1,-55,14,-57,14,-53,10,-49,5,-50);box(steel,8,-54,6,2);
   box('#ffe195',14,-56,1,4);box(rim,12,-52,2);
   glow(10,-59,12,'#00dcff66');
   poly('#00bfe7',0,-60,16,-62,15,-57,4,-56);
   line('#9cfff8',2,-59,15,-61,2);box('#f3ffff',12,-61,3,2);
   const gleam=(t/tau*3)%1;
   if(gleam<.22)box('#fff',4+gleam*47,-60,2,3);
   // Scarf knot with a warm edge from the setting sun.
   poly('#991545',-13,-55,-4,-54,3,-52,12,-51,11,-46,4,-46,-4,-48,-13,-49);
   poly('#ff2456',-13,-55,-5,-55,3,-52,12,-51,11,-48,1,-49,-12,-52);
   line('#ff7879',-11,-55,5,-51);box('#ffb882',7,-51,5);box('#fc5160',-16,-54,5,5);
   c.restore();
 }
 const fireflies=Array.from({length:28},()=>[roll(w),roll(88),roll(999)/1000,roll(4)]);
 const spark=(x:number,y:number,color:string)=>{
   box(color,x-2,y,5);box(color,x,y-2,1,5);box('#fff',x,y);
 };
 function frame(index:number){
   const u=(index%frames)/frames,t=u*tau;
   out.drawImage(sky,0,0);c.save();c.translate(0,top);
   for(const [x,y,p,f] of stars){
     const b=Math.sin(t*f+p);
     if(b>.84)spark(x,y,'#ffdcdd');
     else box(b>.25?'#fff9d4':'#c397dd',x,y);
   }
   const meteor=u*2%1;
   if(meteor<.22){
     const x=round((u<.5?214:458)-meteor*390),y=round(5+meteor*136)-(wide?45:0);
     c.globalAlpha=Math.sin(meteor/.22*Math.PI);
     for(let j=0;j<25;j++)box(j<7?'#fff6e2':'#ffb9de80',x+j,y-j*.36);
     box('#ffffd9',x,y,2,2);c.globalAlpha=1;
   }
   // The cloud bank travels a few pixels without jumping at the seam.
   c.drawImage(cloud,round(5*Math.cos(t)),-top);
   for(const [dx,dy] of [[0,0],[-9,4],[-15,-1],[-24,2]]){
     const x=round(u*565)-10+dx,y=32+dy+round(8*Math.sin(t*2+dx*.04));
     const flap=round(1.2*Math.sin(t*19+dx));
     box('#492251',x,y,2);box('#492251',x-1,y+flap);box('#492251',x+2,y+flap);
   }
   c.drawImage(town,0,-top);
   for(const [x,y,k] of lights){
     if(Math.sin(t*2+k)>.87)box('#ff91ab',x,y);
   }
   // Distant city traffic leaves short, broken bands of light.
   for(const [x0,y,speed] of [[76,99,1],[445,117,-1],[210,109,2]]){
     const x=(x0+speed*round(w*u)+w)%w;
     box('#221b4d',x,y,12,3);box('#36235a',x+3,y-2,6,2);
     box('#ff8ca3',x+(speed>0?-13:10),y+1,15);box('#fff5a5',x+(speed>0?10:0),y,2);
   }
   c.drawImage(front,0,-top);
   c.drawImage(stance,0,-top);ronin(t);
   for(const [x0,y0,p,s] of fireflies){
     const a=(u*(s%2+1)+p)%1,x=x0-a*(27+s*8)+Math.sin(a*10)*3,y=162-y0*.6-a*55;
     if(x>hero-13&&x<hero+20)continue;
     c.globalAlpha=Math.sin(a*Math.PI);
     box(s%2?'#ffb57e':'#ff7095',x,y,s===1?2:1);
   }
   c.restore();
 }
 return frame;
}
