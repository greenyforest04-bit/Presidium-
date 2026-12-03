'use client';
import type {ReactNode} from 'react';
import {Check,HardDrive,Star} from 'lucide-react';
import {Avatar} from '@/components/product/avatar';
import {Media} from '@/components/product/media';
import {initials,type Message,type Space} from '@/lib/presidium';

export function MessageBubble({message,spaceKind,matrix,actions,onStar,timeLabel}:{message:Message;spaceKind:Space['kind'];matrix:boolean;actions:ReactNode;onStar:()=>void;timeLabel:string}){
 const m=message;
 return <div data-message-id={m.id} className={`message-line ${m.own?'mine':''}`}>{!m.own&&<Avatar name={initials(m.sender)} color={m.sender==='Анна'?'purple':'blue'} small/>}<article className="bubble">{actions}{m.replyTo&&<div className="message-quote">{m.replyTo}</div>}<button className={`message-star ${m.starred?'active':''}`} title={m.starred?'Убрать из капсулы':'Сохранить в капсулу'} onClick={onStar}><Star/></button>{!m.own&&spaceKind==='group'&&<span className="sender">{m.sender}</span>}{m.text&&<p>{m.text}</p>}<Media message={m}/><div className="message-meta">{!m.demo&&<span>{matrix?'сервер принял ·':'локально ·'}</span>}{m.edited&&<span>изменено · </span>}<time>{timeLabel}</time>{m.own&&(matrix?<Check aria-label="Принято сервером"/>:<HardDrive aria-label="Локальная запись"/>)}</div></article></div>
}
