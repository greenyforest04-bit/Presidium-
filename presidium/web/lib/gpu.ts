export function softwareGpu(){
 try{
  const c=document.createElement('canvas');
  const gl=c.getContext('webgl2')||c.getContext('webgl');
  if(!gl)return true;
  const g=gl as WebGLRenderingContext;
  const ext=g.getExtension('WEBGL_debug_renderer_info');
  const renderer=ext?String(g.getParameter(ext.UNMASKED_RENDERER_WEBGL)??''):'';
  g.getExtension('WEBGL_lose_context')?.loseContext();
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
 }catch{return true}
}
