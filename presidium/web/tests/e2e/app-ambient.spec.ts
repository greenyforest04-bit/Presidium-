import {test,expect,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';

async function sign(page:Page){
 const login='ambient_'+randomUUID().slice(0,8);
 await page.goto('/');
 await page.getByRole('button',{name:'Создать аккаунт',exact:true}).click();
 await page.getByLabel('Логин',{exact:true}).fill(login);
 await page.getByLabel('Отображаемое имя').fill(login+' Name');
 await page.getByLabel('Пароль',{exact:true}).fill(randomUUID());
 await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
}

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

test('main screen mounts the ambient WebGL canvas behind the shell on capable devices', async ({page})=>{
 test.setTimeout(300000);
 await page.addInitScript(fakeGpu,'NVIDIA GeForce RTX 4090');
 await sign(page);
 await expect(page.locator('.app .rail')).toBeAttached({timeout:240000});
 await expect(page.locator('.app > .ambient-layer canvas')).toBeAttached({timeout:30000});
 await page.mouse.move(1100,600);
 await page.mouse.move(1050,560);
 await expect.poll(
  ()=>page.locator('.app > .ambient-layer').evaluate(el=>getComputedStyle(el).translate),
  {timeout:10000,message:'ambient layer should parallax on pointer move'},
 ).toMatch(/^(?!0px 0px$)-?\d+(\.\d+)?px -?\d+(\.\d+)?px$/);
});

test('main screen keeps the CSS glow fallback and never mounts WebGL under reduced motion', async ({page})=>{
 test.setTimeout(300000);
 await page.emulateMedia({reducedMotion:'reduce'});
 await sign(page);
 await expect(page.locator('.app .rail')).toBeAttached({timeout:240000});
 await expect(page.locator('.app > .ambient-layer .app-glow').first()).toBeAttached();
 await expect(page.locator('.app canvas')).toHaveCount(0);
});

test('software-rendered WebGL (SwiftShader) never mounts the canvas', async ({page})=>{
 test.setTimeout(300000);
 await page.addInitScript(fakeGpu,'Google SwiftShader');
 await sign(page);
 await expect(page.locator('.app .rail')).toBeAttached({timeout:240000});
 await expect(page.locator('.app > .ambient-layer .app-glow').first()).toBeAttached();
 await expect(page.locator('.app canvas')).toHaveCount(0);
});
