'use client';
import {Bookmark} from 'lucide-react';

export function Avatar({name,color='sand',small=false,big=false,kind}:{name:string;color?:string;small?:boolean;big?:boolean;kind?:string}){return <span className={`avatar ${color} ${small?'small':''} ${big?'big':''}`}>{kind==='saved'?<Bookmark/>:name}</span>}
