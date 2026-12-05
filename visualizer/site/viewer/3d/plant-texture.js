// Small tileable, project-authored leaf and bark patterns. A fixed seed is used for every material.
export function plantMap(THREE,kind){
  const size=128,pixels=new Uint8Array(size*size*4);
  let seed=kind==='bark'?71267:kind==='rowan'?37411:85219;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const idx=(x,y)=>4*((((y%size)+size)%size)*size+((x%size)+size)%size);
  function pixel(x,y,shade,alpha=255){
    const i=idx(x,y);
    pixels[i]=Math.max(0,Math.min(255,shade));
    pixels[i+1]=Math.max(0,Math.min(255,shade+(kind==='bark'?1:5)));
    pixels[i+2]=Math.max(0,Math.min(255,shade-(kind==='bark'?3:15)));
    pixels[i+3]=alpha;
  }
  if(kind==='bark'){
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const a=2*Math.PI*x/size,b=2*Math.PI*y/size;
      const pattern=Math.sin(a*5+.75*Math.sin(b*3))+Math.cos(2*a-2*b+.65*Math.sin(a*4))*.54+Math.sin(a*11-b*3)*.25;
      const shade=pattern>.64?232:pattern>.45?188:pattern<-.67?157:205;
      pixel(x,y,shade+rand()*14);
    }
  }else{
    // Leaf blades overlap across tile boundaries and leave irregular windows onto the inner crown.
    const small=kind==='rowan';
    const count=small?760:480;
    for(let j=0;j<count;j++){
      const x=rand()*size,y=rand()*size,t=rand()*Math.PI*2;
      const c=Math.cos(t),s=Math.sin(t),length=(small?3.2:3.5)+rand()*(small?4.2:5.5);
      const width=length*(small?.28:.42+.14*rand());
      const light=147+rand()*101;
      const rad=Math.ceil(length+1);
      for(let yy=Math.floor(y)-rad;yy<=Math.ceil(y)+rad;yy++){
        for(let xx=Math.floor(x)-rad;xx<=Math.ceil(x)+rad;xx++){
          const dx=xx+.5-x,dy=yy+.5-y;
          const axial=(dx*c+dy*s)/length;
          if(Math.abs(axial)>=1)continue;
          const cross=(-dx*s+dy*c)/width;
          const taper=(1-axial*axial)*(.85+.12*Math.sin(10*axial)+.12*Math.cos(17*axial));
          if(Math.abs(cross)>taper)continue;
          const rib=Math.abs(cross)<.10?20:0;
          pixel(xx,yy,light+rib+.09*light*cross);
        }
      }
    }
  }
  const map=new THREE.DataTexture(pixels,size,size,THREE.RGBAFormat);
  map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.repeat.set(kind==='bark'?1:3,kind==='bark'?2:2);
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=true;
  map.anisotropy=4;
  map.needsUpdate=true;
  return map;
}
