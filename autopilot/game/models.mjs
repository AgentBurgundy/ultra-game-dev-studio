import * as THREE from 'three'

// A plain number is a fixed sRGB enamel color. A pair blends between a
// tintable surface and that enamel. Keep trim separate from the instance tint.
const paint = [0xffffff, 0], shade = [0xb8c5dc, 0], edge = [0xfff6e7, .26]
const ink = 0x202242, violet = 0x535180, porcelain = 0xfff8e8, glass = 0x4ce2f0
const orange = 0xfb6344, yellow = 0xffc24a, pink = 0xff7896, cocoa = 0x86483e
const tau = Math.PI * 2

// Three segments per side put the inner two vertices at the edge of the flat
// area. The outer vertices meet along the diagonals of the rounded corners.
function softBox(w,h,d) {
  const g = new THREE.BoxGeometry(2,2,2,3,3,3)
  const {position,normal} = g.attributes
  const r = Math.min(w,h,d)*.24
  const p = new THREE.Vector3(), n = new THREE.Vector3()
  for (let i=0; i<position.count; i++) {
    p.fromBufferAttribute(position,i)
    const {x,y,z} = p
    n.set(Math.abs(x)>.5 ? x : 0, Math.abs(y)>.5 ? y : 0, Math.abs(z)>.5 ? z : 0)
    p.set(Math.sign(x)*(w/2-r), Math.sign(y)*(h/2-r), Math.sign(z)*(d/2-r))
    p.addScaledVector(n.normalize(),r)
    position.setXYZ(i,p.x,p.y,p.z)
    normal.setXYZ(i,n.x,n.y,n.z)
  }
  return g
}

function sparkle(points, inside, phase=Math.PI/2) {
  return Array.from({length:points*2}, (_,i) => {
    const a = phase+i*Math.PI/points, r = i%2 ? inside : 1
    return [Math.cos(a)*r,Math.sin(a)*r]
  })
}

// Build one non-indexed triangle list per design for instanced rendering.
export function createModel(shape) {
  const positions=[], normals=[], colors=[], accents=[]
  const color = new THREE.Color()
  function part(geometry,x,y,z,finish,rotation=0) {
    const [rgb,accent] = Array.isArray(finish) ? finish : [finish,1]
    color.setHex(rgb)
    if (rotation) geometry.rotateZ(rotation)
    const {position,normal} = geometry.attributes, index = geometry.index
    for (let j=0; j<(index?.count ?? position.count); j++) {
      const i=index ? index.getX(j) : j
      positions.push(position.getX(i)+x, position.getY(i)+y, position.getZ(i)+z)
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
      colors.push(color.r,color.g,color.b)
      accents.push(accent)
    }
  }
  function oval(x,y,z,rx,ry,rz,c=paint,angle=0,steps=10) {
    const g = new THREE.SphereGeometry(1, steps, Math.ceil(steps*.55))
    part(g.scale(rx,ry,rz), x,y,z,c,angle)
  }
  function box(x,y,z,w,h,d,c=paint,angle=0) {
    part(softBox(w,h,d),x,y,z,c,angle)
  }
  function disc(x,y,z,r,d,c,steps=20) {
    part(new THREE.CylinderGeometry(r,r,d,steps).rotateX(Math.PI*.5),x,y,z,c)
  }
  function hoop(z,r,thickness,c,angle=0,length=tau) {
    part(new THREE.TorusGeometry(r,thickness,8,Math.ceil(length*6),length),0,0,z,c,angle)
  }
  function cone(x,y,z,top,bottom,h,c,angle=0,segments=14) {
    const g = new THREE.CylinderGeometry(top,bottom,h,segments)
    part(g,x,y,z,c,angle)
  }
  function cutout(outline,x,y,z,size,depth,c=paint,bevel=.045,angle=0) {
    const path = new THREE.Shape(outline.map(([px,py])=>new THREE.Vector2(px*size,py*size)))
    const g = new THREE.ExtrudeGeometry(path,{
      depth, bevelEnabled:bevel>0, bevelSize:bevel, bevelThickness:bevel, bevelSegments:2
    })
    part(g,x,y,z-depth/2,c,angle)
  }
  function glint(x,y,z,r) {
    cutout(sparkle(4,.32),x,y,z,r,.019,porcelain,0)
  }
  function eye(x,y,z,r) {
    oval(x,y,z,r,1.23*r,r*.52,ink)
    oval(x-r*.15,y+r*.42,z+r*.46,r*.32,r*.32,r*.12,porcelain,0,6)
  }
  // A rough-cut gemstone with crisp, flat facets around Y.
  function stone(x,y,z,r,h,c,angle=0) {
    const g = new THREE.OctahedronGeometry(1).rotateY(.29).scale(r,h,r*.78)
    part(g,x,y,z,c,angle)
  }

  const sides = [-1,1]
  switch (shape) {
    case 'ball':
      oval(0,0,0,1,1,.7,paint,0,28)
      oval(-.37,.5,.555,.245,.106,.051,[0xffffff,.8],.58,14)
      oval(-.13,.665,.519,.055,.051,.036,porcelain)
      break
    case 'coin':
      disc(0,0,0,.976,.24,shade,40)
      disc(0,0,.119,.86,.034,paint,36)
      hoop(.13,.909,.087,edge)
      hoop(.143,.732,.024,shade)
      cutout(sparkle(5,.56),0,0,.19,.545,.066,edge,.036)
      for (const s of sides) disc(s*.621,0,.156,.045,.028,edge,8)
      glint(-.595,.698,.225,.154)
      break
    case 'star':
      cutout(sparkle(5,.565),0,0,0,1,.276,paint,.094)
      cutout(sparkle(5,.565),0,0,.231,.71,.027,[0xffffff,.14],.024)
      oval(-.4,.26,.27,.122,.056,.029,porcelain,.18)
      break
    case 'crystal':
      for (const s of sides) stone(.54*s,-.26,0,.371,.746,shade,-s*.58)
      stone(0,.036,.091,.593,1.08,paint)
      for (const s of sides) stone(.39*s,-.586,.27,.218,.42,edge,-s*.84)
      glint(-.195,.545,.276,.142)
      break
    case 'ring':
      hoop(0,.822,.17,paint)
      hoop(.095,.716,.043,shade)
      for (let i=0;i<4;i++) hoop(0,.822,.175,edge,i*tau/4+.31,.27)
      glint(-.59,.559,.198,.196)
      break
    case 'tree':
      cone(0,-.56,-.07,.122,.196,.87,cocoa,0,9)
      for (const s of sides) {
        cone(s*.242,-.31,0,.052,.109,.62,0xb16441,-s*.96,7)
        oval(s*.514,.046,-.033,.488,.473,.472,shade,0,12)
      }
      oval(0,.448,-.071,.634,.65,.548,paint,0,14)
      oval(-.286,.105,.273,.498,.441,.361,paint)
      oval(.37,.272,.209,.461,.432,.381,edge)
      for(const [x,y,z] of [[-.39,.145,.618],[.466,.389,.55],[.028,.588,.452]]) {
        oval(x,y,z,.082,.091,.073,orange)
      }
      break
    case 'ship':
      for (const s of sides) {
        const wing=[[.09,.45],[.88,-.331],[.952,-.706],[.37,-.539],[.166,-.596]]
        cutout(wing.map(([x,y])=>[s*x,y]),0,0,-.058,1,.159,paint)
        box(.595*s,-.356,.075,.14,.502,.168,edge,-s*.269)
        box(.326*s,-.415,.03,.232,.537,.28,ink)
        box(.326*s,-.676,.01,.25,.144,.236,orange)
        stone(.326*s,-.804,0,.1,.231,glass)
      }
      cutout([[0,.931],[-.154,.564],[-.272,-.268],[-.16,-.646],[.16,-.646],[.272,-.268],[.154,.564]],0,0,.054,1,.269,edge,.067)
      oval(0,.14,.246,.17,.345,.157,ink,0,14)
      oval(0,.19,.271,.151,.288,.155,glass,0,14)
      box(0,-.42,.24,.113,.333,.072,orange)
      break
    case 'cone':
      box(0,-.84,0,2,.236,1.29,shade)
      box(0,-.717,0,1.86,.1,1.14,paint)
      cone(0,-.39,0,.526,.717,.566,paint)
      cone(0,.055,0,.417,.526,.324,porcelain)
      cone(0,.359,0,.321,.417,.284,paint)
      cone(0,.599,0,.255,.321,.196,porcelain)
      cone(0,.837,0,.159,.255,.28,paint)
      break
    case 'heart': {
      const right=[[0,.496],[.154,.696],[.349,.776],[.58,.766],[.819,.615],[.931,.4],[.936,.154],[.81,-.117],[.532,-.406],[0,-.857]]
      const left=right.slice(1,-1).reverse().map(([x,y])=>[-x,y])
      cutout([...right,...left],0,0,0,1,.255,paint,.082)
      oval(-.511,.535,.217,.169,.069,.034,[0xffffff,.79],.48)
      oval(-.682,.344,.218,.05,.05,.023,porcelain)
      break
    }
    case 'cloud':
      oval(0,-.208,-.009,.817,.284,.394,shade,0,14)
      oval(-.597,-.068,0,.413,.381,.351,paint,0,14)
      oval(.574,-.023,0,.449,.433,.413,paint,0,14)
      oval(-.113,.163,0,.562,.616,.494,paint,0,16)
      oval(.113,-.117,.273,.493,.366,.342,paint,0,14)
      oval(-.267,.481,.378,.152,.057,.047,edge,.41)
      break
    case 'rock': {
      // Perturb coincident corners identically so facets stay joined.
      const g = new THREE.DodecahedronGeometry(1,0)
      const p=g.attributes.position
      for (let i=0;i<p.count;i++) {
        const x=p.getX(i), y=p.getY(i), z=p.getZ(i)
        const scale=1+.13*Math.sin(24*x+17*y-11*z)
        p.setXYZ(i,x*scale,Math.max(-.632,y*scale),z*.77*scale)
      }
      g.computeVertexNormals()
      part(g,0,0,0,paint)
      for (const [x,y,z,r] of [[-.587,-.4,.333,.304],[.537,-.525,.237,.202]]) {
        part(new THREE.DodecahedronGeometry(r,0),x,y,z,shade)
      }
      break
    }
    case 'robot':
      box(0,.338,0,1.465,.952,.938,paint)
      box(0,.321,.428,1.211,.624,.182,ink)
      box(0,.852,-.057,.1,.266,.089,violet)
      oval(0,.998,-.057,.121,.113,.12,orange)
      box(0,-.424,.002,.886,.643,.686,shade)
      box(0,-.447,.312,.56,.193,.115,ink)
      box(0,-.447,.379,.32,.078,.047,yellow)
      for (const s of sides) {
        box(s*.751,.312,.03,.187,.436,.617,orange)
        box(s*.27,.337,.531,.116,.269,.067,glass)
        box(s*.609,-.36,0,.238,.455,.269,ink,s*.78)
        oval(s*.805,-.462,.071,.21,.223,.214,paint)
        box(s*.257,-.809,0,.219,.318,.281,ink)
        box(s*.27,-.946,.044,.393,.235,.513,paint)
      }
      break
    case 'flower':
      for (let i=0;i<8;i++) {
        const angle=tau*i/8
        oval(-Math.sin(angle)*.595, Math.cos(angle)*.595,0,.252,.417,.168,paint,angle,14)
      }
      oval(0,0,.137,.437,.437,.187,yellow,0,16)
      for (const s of sides) eye(s*.145,.012,.312,.058)
      break
    case 'portal':
      disc(0,0,-.093,.773,.112,ink,36)
      hoop(0,.811,.143,paint)
      hoop(.032,.692,.061,glass)
      for (let i=0;i<4;i++) {
        const a=i*tau/4
        hoop(.02,.817,.151,shade,a+.239,.381)
        stone(.871*Math.cos(a),.871*Math.sin(a),.149,.126,.146,porcelain,a)
      }
      glint(.13,.082,.009,.231)
      glint(-.302,-.215,.009,.083)
      glint(-.198,.307,.009,.062)
      break
    case 'bee':
      for(const s of sides) {
        oval(-.08+s*.347,.326,-.169,.248,.549,.181,0xbcecff,-s*.689,12)
      }
      stone(-.827,-.137,0,.082,.217,ink,tau/4)
      oval(-.118,-.142,0,.797,.528,.44,paint,0,18)
      for (const start of [1.655,2.125]) {
        const band = new THREE.SphereGeometry(1,18,4,0,tau,start,.273)
        band.scale(.537,.806,.448).rotateZ(-Math.PI/2)
        part(band,-.118,-.142,0,ink)
      }
      oval(.527,-.064,.039,.464,.463,.419,paint,0,16)
      for(const s of sides) {
        const x=.535+s*.134
        cone(x,.44,.046,.028,.026,.298,ink,-s*.472,6)
        oval(x+s*.073,.575,.044,.064,.063,.066,ink)
        eye(.63+s*.176,-.067,.414-s*.04,.077)
        oval(.018+s*.26,-.625,.065,.109,.067,.096,ink)
      }
      oval(.396,-.222,.411,.093,.045,.022,pink)
      break
    case 'fish':
      cutout([[-.5,.028],[-.963,.446],[-.888,.01],[-.947,-.421]],0,0,0,1,.126,shade)
      cutout([[-.313,.282],[-.231,.648],[.193,.493],[.377,.282]],0,0,-.07,1,.086,edge)
      oval(.199,0,0,.766,.531,.427,paint,0,18)
      oval(.539,.076,.347,.136,.141,.074,porcelain)
      eye(.569,.074,.401,.086)
      oval(.057,-.111,.395,.254,.13,.072,shade,.309)
      oval(.729,-.117,.277,.081,.037,.036,pink)
      break
    case 'ghost': {
      const hood=Array.from({length:13},(_,i)=>[.797*Math.cos(Math.PI*i/12),.151+.737*Math.sin(Math.PI*i/12)])
      const hem=Array.from({length:25},(_,i)=>[(i/12-1)*.797,-.757+.109*Math.cos(i*Math.PI/4)])
      cutout([...hood,...hem],0,0,0,1,.416,paint,.081)
      for(const s of sides) {
        oval(s*.861,-.125,0,.161,.288,.165,paint,-s*.898)
        eye(.303*s,.187,.29,.113)
        oval(.571*s,.009,.29,.106,.053,.024,pink)
      }
      oval(0,-.057,.29,.116,.144,.057,ink)
      break
    }
    case 'gem': {
      const facet=(y,top,bottom,h,c)=>{
        const g=new THREE.CylinderGeometry(top,bottom,h,8,1,true,.386).toNonIndexed()
        g.computeVertexNormals()
        part(g.scale(1,1,.703),0,y,0,c)
      }
      facet(-.328,1,0,1.103,paint)
      facet(.265,1,1,.083,shade)
      facet(.513,.551,1,.414,edge)
      part(new THREE.CircleGeometry(.551,8,.386).rotateX(-tau/4).scale(1,1,.703),0,.72,0,paint)
      glint(-.406,.403,.589,.143)
      break
    }
    case 'car':
      box(.026,.244,0,1.237,.704,.789,paint)
      box(.033,.289,.014,1.062,.47,.814,ink)
      box(.109,.287,.03,.083,.466,.83,paint)
      box(-.178,.353,.422,.198,.036,.017,0x87dafa,.43)
      box(0,-.118,0,2,.591,.99,paint)
      box(0,-.307,.028,2,.133,.957,shade)
      box(.925,-.061,.445,.169,.14,.104,porcelain)
      box(-.931,-.064,.437,.128,.173,.114,orange)
      for(const s of sides) {
        disc(s*.594,-.345,.272,.297,.582,ink,20)
        disc(s*.594,-.345,.572,.176,.043,porcelain,16)
        disc(s*.594,-.345,.6,.091,.026,violet,8)
      }
      break
    case 'box':
    default:
      box(0,0,0,2,2,1.241,paint)
      box(0,0,.61,1.585,1.585,.077,shade)
      box(0,0,.649,1.421,1.421,.066,paint)
      for(const x of sides) for(const y of sides) disc(x*.571,y*.571,.682,.064,.037,shade,8)
  }

  const model = new THREE.BufferGeometry()
  model.setAttribute('position',new THREE.Float32BufferAttribute(positions,3))
  model.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3))
  model.setAttribute('color',new THREE.Float32BufferAttribute(colors,3))
  model.setAttribute('accent',new THREE.Float32BufferAttribute(accents,1))
  model.center()
  const size=model.boundingBox.getSize(new THREE.Vector3())
  const scale=2/size.x
  model.scale(scale,Math.min(scale,2/size.y),Math.min(scale,1.396/size.z))
  return model
}
