// A single static original-avatar texture atlas and a continuously deformed
// triangular mesh. Rendering is one background quad + one mesh draw.
export function createCustomerGL(canvas,a){
 const gl=canvas.getContext("webgl",{alpha:false,antialias:false,preserveDrawingBuffer:true,premultipliedAlpha:false});
 if(!gl)throw Error("WebGL unavailable");
 const {cfg,geo,im}=a,[ox,oy,w,h]=cfg.bounds,W=cfg.frameWidth,H=cfg.frameHeight;
 const vertex=`
 attribute vec2 p;
 attribute vec4 uv01;attribute vec4 uv23;attribute vec4 uv45;attribute vec4 uv67;attribute vec2 uv8;
 attribute vec2 edge;
 varying vec4 t01;varying vec4 t23;varying vec4 t45;varying vec4 t67;varying vec2 t8;varying vec2 fade;
 uniform vec2 size;
 void main(){
   gl_Position=vec4(2.0*p.x/size.x-1.0,1.0-2.0*p.y/size.y,0.0,1.0);
   t01=uv01;t23=uv23;t45=uv45;t67=uv67;t8=uv8;fade=edge;
 }`;
 const fragment=`
 precision mediump float;
 varying vec4 t01;varying vec4 t23;varying vec4 t45;varying vec4 t67;varying vec2 t8;varying vec2 fade;
 uniform sampler2D source;uniform float tw[9];uniform float opened;
 void main(){
   float zone=fade.y;
   vec3 color=texture2D(source,t01.xy).rgb*(1.0-zone*opened);
   if(zone>0.00001){
    if(tw[1]>0.00001)color+=texture2D(source,t01.zw).rgb*zone*tw[1];
    if(tw[2]>0.00001)color+=texture2D(source,t23.xy).rgb*zone*tw[2];
    if(tw[3]>0.00001)color+=texture2D(source,t23.zw).rgb*zone*tw[3];
    if(tw[4]>0.00001)color+=texture2D(source,t45.xy).rgb*zone*tw[4];
    if(tw[5]>0.00001)color+=texture2D(source,t45.zw).rgb*zone*tw[5];
    if(tw[6]>0.00001)color+=texture2D(source,t67.xy).rgb*zone*tw[6];
    if(tw[7]>0.00001)color+=texture2D(source,t67.zw).rgb*zone*tw[7];
    if(tw[8]>0.00001)color+=texture2D(source,t8).rgb*zone*tw[8];
   }
   gl_FragColor=vec4(color,fade.x);
 }`;
 const compile=(type,src)=>{const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s)||"Shader compilation failed");return s};
 const program=gl.createProgram(),vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,fragment);
 gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)||"Mesh shader link failed");
 gl.useProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);
 const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
 gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);
 if(gl.getError()!==gl.NO_ERROR)throw Error("Avatar texture rejected");
 gl.uniform1i(gl.getUniformLocation(program,"source"),0);gl.uniform2f(gl.getUniformLocation(program,"size"),W,H);
 const tw=gl.getUniformLocation(program,"tw[0]"),opened=gl.getUniformLocation(program,"opened");
 const pos=gl.createBuffer(),staticBuffer=gl.createBuffer(),indices=gl.createBuffer();
 const staticData=new Float32Array(84*20),positions=new Float32Array(84*2);
 // First four vertices are the unchanged background image. The 80 mesh
 // vertices share the same topology across all source expressions.
 const bg=[[0,0],[W,0],[W,H],[0,H]];
 for(let j=0;j<4;j++){
   positions.set(bg[j],j*2);
   for(let k=0;k<9;k++){staticData[j*20+k*2]=bg[j][0]/im.width;staticData[j*20+k*2+1]=bg[j][1]/im.height}
   staticData[j*20+18]=1;staticData[j*20+19]=0;
 }
 for(let i=0;i<80;i++){
   const j=i+4;
   for(let k=0;k<9;k++){staticData[j*20+k*2]=((k%6)*w+geo[k][2*i])/im.width;staticData[j*20+k*2+1]=(H+Math.floor(k/6)*h+geo[k][2*i+1])/im.height}
   staticData[j*20+18]=cfg.alpha[i];staticData[j*20+19]=cfg.art[i];
 }
 gl.bindBuffer(gl.ARRAY_BUFFER,staticBuffer);gl.bufferData(gl.ARRAY_BUFFER,staticData,gl.STATIC_DRAW);
 for(const [name,n,off] of [["uv01",4,0],["uv23",4,4],["uv45",4,8],["uv67",4,12],["uv8",2,16],["edge",2,18]]){
   const id=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(id);gl.vertexAttribPointer(id,n,gl.FLOAT,false,80,off*4);
 }
 gl.bindBuffer(gl.ARRAY_BUFFER,pos);gl.bufferData(gl.ARRAY_BUFFER,positions,gl.DYNAMIC_DRAW);
 const attr=gl.getAttribLocation(program,"p");gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
 gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array([0,1,2,0,2,3,...cfg.triangles.map(i=>i+4)]),gl.STATIC_DRAW);
 gl.viewport(0,0,W,H);gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
 const blendTex=new Float32Array(9);
 function paint(weights){
   if(gl.isContextLost())throw Error("WebGL context lost");
   positions.fill(0,8);
   for(let i=4;i<84;i++){
     const t=i*2,k=(i-4)*2;let xx=ox,yy=oy;
     for(let j=0;j<9;j++){xx+=geo[j][k]*weights[j];yy+=geo[j][k+1]*weights[j]}
     positions[t]=xx;positions[t+1]=yy;
   }
   const gap=Math.max(0,positions[(75+4)*2+1]-positions[(65+4)*2+1]);
   const g=Math.max(0,Math.min(1,(gap-.35)/2.6)),reveal=g*g*(3-2*g);let sum=0;
   blendTex.fill(0);for(let k=1;k<9;k++){const sourceGap=Math.max(.35,geo[k][151]-geo[k][131]),ratio=Math.min(1,sourceGap/Math.max(1,gap*.65));blendTex[k]=Math.max(0,weights[k]-.008)*ratio*ratio;sum+=blendTex[k]}
   if(sum<1e-7){blendTex[2]=1;sum=1}
   for(let k=1;k<9;k++)blendTex[k]*=reveal/sum;
   gl.bindBuffer(gl.ARRAY_BUFFER,pos);gl.bufferSubData(gl.ARRAY_BUFFER,0,positions);gl.uniform1fv(tw,blendTex);gl.uniform1f(opened,reveal);
   gl.drawElements(gl.TRIANGLES,6+cfg.triangles.length,gl.UNSIGNED_SHORT,0);
   return gap;
 }
 function destroy(){gl.deleteBuffer(pos);gl.deleteBuffer(staticBuffer);gl.deleteBuffer(indices);gl.deleteTexture(tex);gl.deleteProgram(program)}
 return {paint,destroy,kind:"webgl"};
}
