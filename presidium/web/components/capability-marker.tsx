'use client';
import {useEffect} from 'react';
import {softwareGpu} from '@/lib/gpu';

export function CapabilityMarker(){
 useEffect(()=>{if(softwareGpu())document.documentElement.dataset.weakgpu='1'},[]);
 return null;
}
