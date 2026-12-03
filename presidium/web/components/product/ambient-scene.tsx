'use client';
import {type ReactNode,useEffect,useState} from 'react';
import dynamic from 'next/dynamic';
import {softwareGpu} from '@/lib/gpu';

const AmbientCanvas=dynamic(()=>import('./ambient-canvas'),{ssr:false});

type Mode='pending'|'canvas'|'fallback';

export function AmbientScene({fallback}:{fallback?:ReactNode}){
 const [mode,setMode]=useState<Mode>('pending');
 const [active,setActive]=useState(true);
 useEffect(()=>{
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches||!window.matchMedia('(pointer:fine)').matches)return;
  const root=document.documentElement;
  let frame=0,x=0,y=0;
  const onMove=(e:PointerEvent)=>{
   x=e.clientX;y=e.clientY;
   if(frame)return;
   frame=requestAnimationFrame(()=>{
    frame=0;
    root.style.setProperty('--scene-px',((x/window.innerWidth)*2-1).toFixed(3));
    root.style.setProperty('--scene-py',((y/window.innerHeight)*2-1).toFixed(3));
   });
  };
  window.addEventListener('pointermove',onMove,{passive:true});
  return()=>{window.removeEventListener('pointermove',onMove);if(frame)cancelAnimationFrame(frame)};
 },[]);
 useEffect(()=>{
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){setMode('fallback');return}
  const cores=navigator.hardwareConcurrency??4;
  const mem=(navigator as Navigator&{deviceMemory?:number}).deviceMemory;
  if(cores<4||(mem!==undefined&&mem<4)||softwareGpu()){setMode('fallback');return}
  let cancelled=false;
  const idle=window.requestIdleCallback?window.requestIdleCallback:((cb:()=>void)=>setTimeout(cb,400));
  idle(()=>{if(!cancelled)setMode('canvas')});
  const onVis=()=>setActive(!document.hidden);
  document.addEventListener('visibilitychange',onVis);
  return()=>{cancelled=true;document.removeEventListener('visibilitychange',onVis)};
 },[]);
 if(mode==='canvas')return <div className="ambient-layer" aria-hidden="true"><AmbientCanvas active={active}/></div>;
 if(fallback)return <>{fallback}</>;
 return <div className="pt-ambient" aria-hidden="true"><i className="pt-orb a"/><i className="pt-orb b"/><i className="pt-grid"/></div>;
}
