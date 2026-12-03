import {test,expect} from '@playwright/test';

function fakeGpu(renderer:string){
 Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8});
 Object.defineProperty(navigator,'deviceMemory',{get:()=>8});
 const orig=HTMLCanvasElement.prototype.getContext;
 (HTMLCanvasElement.prototype as any).getContext=function(this:HTMLCanvasElement,type:string,...rest:unknown[]){
  const ctx=(orig as any).call(this,type,...rest);
  if(ctx&&(type==='webgl'||type==='webgl2')){
   const origExt=ctx.getExtension.bind(ctx);
   const origParam=ctx.getParameter.bind(ctx);
   ctx.getExtension=(name:string)=>name==='WEBGL_debug_renderer_info'?{UNMASKED_RENDERER_WEBGL:0x9246,UNMASKED_VENDOR_WEBGL:0x9245}:origExt(name);
   ctx.getParameter=(p:number)=>p===0x9246?renderer:origParam(p);
  }
  return ctx;
 };
}

test('prototype upgrades ambient background to WebGL canvas on capable devices', async ({page})=>{
 await page.addInitScript(fakeGpu,'NVIDIA GeForce RTX 4090');
 await page.goto('/prototype');
 await expect(page.locator('.pt-shell')).toBeVisible();
 await expect(page.locator('.ambient-layer canvas')).toBeAttached({timeout:30000});
});

test('reduced motion keeps the CSS fallback and never mounts WebGL', async ({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.goto('/prototype');
 await expect(page.locator('.pt-ambient .pt-orb').first()).toBeAttached();
 await expect(page.locator('.ambient-layer')).toHaveCount(0);
});
