'use client';
import type {ReactNode} from 'react';
import {Bookmark} from 'lucide-react';
import {Media} from '@/components/product/media';
import type {Message} from '@/lib/presidium';

export function ChannelPost({message,spaceName,actions,onStar,timeLabel}:{message:Message;spaceName:string;actions:ReactNode;onStar:()=>void;timeLabel:string}){
 const m=message;
 return <article className="channel-post"><h3>{spaceName}</h3><p>{m.text}</p><Media message={m}/><div className="channel-post-footer">{actions}<time>{timeLabel} · {m.demo?'Пример публикации':'Сохранено локально'}</time><button className="icon-btn" title={m.starred?'Убрать из капсулы':'Сохранить в капсулу'} onClick={onStar} style={{color:m.starred?'var(--ds-warning)':undefined}}><Bookmark/></button></div></article>
}
