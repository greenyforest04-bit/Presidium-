import {test} from '@playwright/test';
import {randomUUID} from 'node:crypto';

test('perf probe: LCP and frame pacing on the ambient main screen', async ({page})=>{
 test.setTimeout(300000);
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'hardwareConcurrency',{get:()=>8});
  Object.defineProperty(navigator,'deviceMemory',{get:()=>8});
  (window as any).__lcp=0;
  new PerformanceObserver(list=>{for(const e of list.getEntries())(window as any).__lcp=(e as any).startTime}).observe({type:'largest-contentful-paint',buffered:true});
 });
 const login='perf_'+randomUUID().slice(0,8);
 await page.goto('/');
 await page.getByRole('button',{name:'Создать аккаунт',exact:true}).click();
 await page.getByLabel('Логин',{exact:true}).fill(login);
 await page.getByLabel('Отображаемое имя').fill(login+' Name');
 await page.getByLabel('Пароль',{exact:true}).fill(randomUUID());
 await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
 await page.locator('.app .rail').waitFor({state:'attached',timeout:240000});
 await page.locator('.app > .ambient-layer').waitFor({state:'attached',timeout:60000});
 await page.waitForTimeout(2000);
 const lcp=await page.evaluate(()=>(window as any).__lcp);
 const canvas=await page.locator('.app > .ambient-layer canvas').count();
 const frames=await page.evaluate(()=>new Promise<number[]>(res=>{
  const deltas:number[]=[];let last=performance.now();const start=last;
  function tick(t:number){deltas.push(t-last);last=t;
   if(t-start<3000)requestAnimationFrame(tick);else res(deltas)}
  requestAnimationFrame(tick);
 }));
 const sorted=[...frames].sort((a,b)=>a-b);
 const p=(q:number)=>sorted[Math.min(sorted.length-1,Math.floor(sorted.length*q))];
 const fps=frames.length/3;
 console.log(`PERF lcp=${lcp.toFixed(0)}ms canvas=${canvas} frames=${frames.length} fps=${fps.toFixed(1)} p50=${p(.5).toFixed(1)}ms p95=${p(.95).toFixed(1)}ms max=${sorted[sorted.length-1].toFixed(1)}ms`);
});
