// Orthographic inspection of measured geometry. No inferred faces or ground plane.
(function(root){
  'use strict';
  root.AtlasReconstructionRender = function(canvas){
    const options={alpha:false,depth:true,antialias:true};
    const modern=canvas.getContext('webgl2',options);
    const gl=modern||canvas.getContext('webgl',options);
    if(!gl)throw new Error('WebGL indisponible pour la reconstruction 3D.');
    const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
    const listeners=[], fingers=new Map();
    const on=(type,fn,opts)=>{
      canvas.addEventListener(type,fn,opts);
      listeners.push(()=>canvas.removeEventListener(type,fn,opts));
    };
    let program,locations,wide,objects=[],scene=[],lost=false,closed=false,frame=null;
    let yaw,pitch,zoom,panX,panY,ratio,fit,viewFit;
    function init(){
      wide=modern||gl.getExtension('OES_element_index_uint');
      const derivatives=modern||gl.getExtension('OES_standard_derivatives');
      const version=modern?'#version 300 es\n':'';
      const vs=version+`
        precision highp float;
        ${modern?'in':'attribute'} vec3 position;
        uniform vec3 rightAxis,upAxis;
        uniform vec2 scale,offset;
        uniform float pixelSize;
        ${modern?'out':'varying'} vec3 view;
        void main(){
          view=vec3(dot(position,rightAxis),dot(position,upAxis),dot(position,cross(rightAxis,upAxis)));
          gl_Position=vec4(view.xy*scale+offset,-view.z*0.95,1.);
          gl_PointSize=pixelSize;
        }`;
      const fs=version+(!modern&&derivatives?'#extension GL_OES_standard_derivatives : enable\n':'')+`
        precision highp float;
        ${modern?'in':'varying'} vec3 view;
        uniform vec3 color;
        uniform bool surface;
        ${modern?'out vec4 result;':''}
        void main(){
          float light=1.;
          ${derivatives?`if(surface){
            vec3 n=cross(dFdx(view),dFdy(view));
            n/=max(length(n),1.e-20);
            light=.38+.62*abs(dot(n,normalize(vec3(-.4,.65,.8))));
          }`:''}
          ${modern?'result':'gl_FragColor'}=vec4(color*light,1.);
        }`;
      const shaders=[];
      program=gl.createProgram();
      try{
        for(const [kind,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
          const shader=gl.createShader(kind);
          shaders.push(shader);
          gl.shaderSource(shader,source);
          gl.compileShader(shader);
          if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
          gl.attachShader(program,shader);
        }
        gl.bindAttribLocation(program,0,'position');
        gl.linkProgram(program);
        if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
      }catch(error){
        gl.deleteProgram(program);
        throw error;
      }finally{shaders.forEach(shader=>gl.deleteShader(shader))}
      locations={};
      for(const name of ['rightAxis','upAxis','scale','offset','pixelSize','surface','color'])
        locations[name]=gl.getUniformLocation(program,name);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.clearColor(.035,.075,.095,1);
    }
    function release(items){
      for(const item of items){
        if(item.vertex)gl.deleteBuffer(item.vertex);
        if(item.index)gl.deleteBuffer(item.index);
      }
    }
    function upload(meshes){
      const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
      for(const mesh of meshes){
        const {positions:p,indices:i,mode='triangles'}=mesh;
        const arity=mode==='triangles'?3:mode==='lines'?2:mode==='points'?1:0;
        if(!arity||!(p instanceof Float32Array)||p.length%3||
           (i!=null&&!(i instanceof Uint32Array))||(i?.length||p.length/3)%arity)
          throw Error('Géométrie 3D invalide.');
        for(let k=0;k<p.length;k++){
          const a=k%3;
          if(!Number.isFinite(p[k]))throw Error('Coordonnée non finie.');
          lo[a]=Math.min(lo[a],p[k]);hi[a]=Math.max(hi[a],p[k]);
        }
        if(i)for(const index of i)if(index>=p.length/3)throw Error('Indice de sommet hors limites.');
      }
      const center=lo[0]===Infinity?null:lo.map((a,i)=>(a+hi[i])/2);
      const radius=center?Math.hypot(...hi.map((x,i)=>x-center[i]))||1:1;
      const next=[];
      function buffer(target,data){
        const b=gl.createBuffer();
        if(!b)throw Error('Mémoire graphique insuffisante.');
        gl.bindBuffer(target,b);gl.bufferData(target,data,gl.STATIC_DRAW);
        return b;
      }
      try{
        for(const {positions:p,indices:i,color,mode,pointSize} of meshes){
          if(!p.length)continue;
          const item={pointSize:clamp(pointSize||6,2,16),kind:mode==='points'?gl.POINTS:mode==='lines'?gl.LINES:gl.TRIANGLES,
            count:i?.length||p.length/3,color:/^#[a-f0-9]{6}$/i.test(color)?
              color.slice(1).match(/../g).map(v=>parseInt(v,16)/255):[.63,.84,.89]};
          next.push(item);
          const expand=i?.length&&!wide&&p.length/3>65535;
          const data=new Float32Array(expand?i.length*3:p.length);
          for(let k=0;k<data.length;k++){
            const a=k%3;
            data[k]=(p[expand?i[Math.floor(k/3)]*3+a:k]-center[a])/radius;
          }
          item.vertex=buffer(gl.ARRAY_BUFFER,data);
          if(i?.length&&!expand){
            item.type=wide?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT;
            item.index=buffer(gl.ELEMENT_ARRAY_BUFFER,wide?i:new Uint16Array(i));
          }
        }
      }catch(error){release(next);throw error}
      release(objects);objects=next;fit=center?{center,radius}:null;
    }
    function draw(){
      frame=null;
      if(closed||lost)return;
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h)return;
      ratio=Math.min(root.devicePixelRatio||1,2,4096/Math.max(w,h));
      const width=Math.round(w*ratio),height=Math.round(h*ratio);
      if(canvas.width!==width)canvas.width=width;
      if(canvas.height!==height)canvas.height=height;
      gl.viewport(0,0,width,height);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.useProgram(program);
      const s=Math.sin(yaw),c=Math.cos(yaw),t=Math.sin(pitch),u=Math.cos(pitch);
      gl.uniform3f(locations.rightAxis,c,0,-s);
      gl.uniform3f(locations.upAxis,-s*t,u,-c*t);
      // Keep the same world-space framing when filtering parts of a model.
      const unit=.9*Math.min(w,h)*zoom/(viewFit?.radius||1);
      const size=unit*(fit?.radius||1);
      const [x,y,z]=fit&&viewFit?fit.center.map((v,i)=>v-viewFit.center[i]):[0,0,0];
      gl.uniform2f(locations.scale,size/w,size/h);
      gl.uniform2f(locations.offset,(panX*2+unit*(c*x-s*z))/w,(-panY*2+unit*(-s*t*x+u*y-c*t*z))/h);

      gl.enableVertexAttribArray(0);
      for(const item of objects){
        gl.bindBuffer(gl.ARRAY_BUFFER,item.vertex);
        gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
        gl.uniform1f(locations.pixelSize,item.pointSize*ratio);
        gl.uniform3fv(locations.color,item.color);
        gl.uniform1i(locations.surface,item.kind===gl.TRIANGLES?1:0);
        if(item.index){
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,item.index);
          gl.drawElements(item.kind,item.count,item.type,0);
        }else gl.drawArrays(item.kind,0,item.count);
      }
    }
    function invalidate(){
      if(frame===null&&!closed&&!lost)frame=root.requestAnimationFrame(draw);
    }
    function reset(){
      viewFit=fit; yaw=.58;pitch=.48;zoom=1;panX=panY=0;fingers.clear();invalidate();
    }
    function move(dx,dy,pan){
      if(pan){panX+=dx;panY+=dy}
      else{yaw-=dx*.008; pitch=clamp(pitch+dy*.008,-Math.PI/2,Math.PI/2)}
      invalidate();
    }
    function magnify(factor,x=0,y=0){
      const next=clamp(zoom*factor,.05,4096);
      panX=x+(panX-x)*next/zoom;
      panY=y+(panY-y)*next/zoom;
      zoom=next;invalidate();
    }
    function point(e){
      const r=canvas.getBoundingClientRect();
      return [e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2];
    }
    function pinch(){
      const [[x,y],[a,b]]=fingers.values();
      return [(x+a)/2,(y+b)/2,Math.hypot(a-x,b-y)];
    }
    init();
    const oldTouch=canvas.style.touchAction;
    canvas.style.touchAction='none';
    const attrs={tabindex:'0',role:'application','aria-label':'Reconstruction 3D. Flèches pour tourner, Maj et flèches pour déplacer, plus et moins pour zoomer, Origine pour recadrer.'};
    const previous=new Map();
    for(const [name,value] of Object.entries(attrs)){
      previous.set(name,canvas.getAttribute(name));
      canvas.setAttribute(name,value);
    }
    on('pointerdown',e=>{
      if(fingers.size>=2)return;
      canvas.focus({preventScroll:true});
      canvas.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId,point(e));
    });
    on('pointermove',e=>{
      const last=fingers.get(e.pointerId);
      if(!last)return;
      const pair=fingers.size===2?pinch():null;
      const p=point(e);fingers.set(e.pointerId,p);
      if(pair){
        const [x,y,d]=pinch();
        if(pair[2]>1&&d>1)magnify(d/pair[2],pair[0],pair[1]);
        move(x-pair[0],y-pair[1],true);
      }else move(p[0]-last[0],p[1]-last[1],e.shiftKey||(e.buttons&6));
    });
    for(const event of ['pointerup','pointercancel','lostpointercapture'])
      on(event,e=>fingers.delete(e.pointerId));
    on('contextmenu',e=>e.preventDefault());
    on('wheel',e=>{
      e.preventDefault();
      const unit=e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1;
      magnify(Math.exp(clamp(-e.deltaY*unit*.0025,-.6,.6)),...point(e));
    },{passive:false});
    on('keydown',e=>{
      if(e.ctrlKey||e.metaKey||e.altKey)return;
      const arrows={ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]};
      if(Object.hasOwn(arrows,e.key))move(...arrows[e.key],e.shiftKey);
      else if(e.key==='+'||e.key==='=')magnify(1.25);
      else if(e.key==='-')magnify(.8);
      else if(e.key==='Home')reset();
      else return;
      e.preventDefault();e.stopPropagation();
    });
    on('webglcontextlost',e=>{e.preventDefault();lost=true;objects=[];program=null});
    on('webglcontextrestored',()=>{init();upload(scene);lost=false;invalidate()});
    const resize=new root.ResizeObserver(invalidate);
    resize.observe(canvas);
    reset();
    return {
      setScene(meshes,{keepView=false}={}){
        if(closed)return;
        if(!Array.isArray(meshes)||lost)throw Error('Scène 3D indisponible.');
        upload(meshes);scene=meshes.slice();
        if(keepView&&viewFit)invalidate();else reset();
      },
      reset,
      dispose(){
        if(closed)return;
        closed=true;
        if(frame!==null)root.cancelAnimationFrame(frame);
        resize.disconnect();
        listeners.forEach(remove=>remove());
        fingers.clear();
        release(objects);objects=[];scene=[];
        if(program){gl.useProgram(null);gl.deleteProgram(program)}
        canvas.style.touchAction=oldTouch;
        for(const [name,value] of previous)
          if(value===null)canvas.removeAttribute(name);else canvas.setAttribute(name,value);
      },
    };
  };
})(window);
