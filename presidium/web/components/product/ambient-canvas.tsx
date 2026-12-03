'use client';
import {useMemo,useRef} from 'react';
import {Canvas,useFrame} from '@react-three/fiber';
import {AdditiveBlending,CanvasTexture,Sprite} from 'three';

function glowTexture(){
 const c=document.createElement('canvas');c.width=c.height=128;
 const g=c.getContext('2d')!;
 const r=g.createRadialGradient(64,64,0,64,64,64);
 r.addColorStop(0,'rgba(255,255,255,1)');
 r.addColorStop(.45,'rgba(255,255,255,.35)');
 r.addColorStop(1,'rgba(255,255,255,0)');
 g.fillStyle=r;g.fillRect(0,0,128,128);
 return new CanvasTexture(c);
}

function Orb({tex,color,pos,size,speed,phase}:{tex:CanvasTexture;color:string;pos:[number,number,number];size:number;speed:number;phase:number}){
 const ref=useRef<Sprite>(null);
 useFrame(({clock})=>{
  const t=clock.elapsedTime*speed+phase;
  ref.current?.position.set(pos[0]+Math.sin(t)*.35,pos[1]+Math.cos(t*.8)*.22,pos[2]);
 });
 return <sprite ref={ref} position={pos} scale={[size,size,1]}>
  <spriteMaterial map={tex} color={color} transparent opacity={.42} blending={AdditiveBlending} depthWrite={false}/>
 </sprite>;
}

function Scene(){
 const tex=useMemo(glowTexture,[]);
 return <>
  <fog attach="fog" args={['#050507',8,26]}/>
  <group position={[0,-2.2,0]}><gridHelper args={[60,60,'#232326','#141416']}/></group>
  <Orb tex={tex} color="#ff132b" pos={[2.4,1.3,-2]} size={5.2} speed={.22} phase={0}/>
  <Orb tex={tex} color="#5aa9e6" pos={[-3.1,-1.1,-1]} size={4.4} speed={.17} phase={2.1}/>
 </>;
}

export default function AmbientCanvas({active}:{active:boolean}){
 return <Canvas frameloop={active?'always':'never'} dpr={[1,1.5]} camera={{position:[0,.6,6],fov:45}} gl={{antialias:true,alpha:true,powerPreference:'low-power'}}>
  <Scene/>
 </Canvas>;
}
