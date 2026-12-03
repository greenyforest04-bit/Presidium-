'use client';
import {Avatar} from '@/components/product/avatar';
import {useBlob} from '@/components/product/media';
import {initials,type Story} from '@/lib/presidium';

export function StoryCard({story,onClick}:{story:Story;onClick:()=>void}){const url=useBlob(story.blobId);return <button className={`story-card ${story.color}`} onClick={onClick}>{url&&<img alt="" src={url}/>}<span className="story-author"><Avatar name={initials(story.name)} color={story.color}/>{story.name}</span><span className="story-words">{story.text}</span><small>{story.demo?'Пример истории':'Только на этом устройстве'}</small></button>}

export function StoryViewer({story}:{story:Story}){const url=useBlob(story.blobId);return <div className={`story-full ${story.color}`}>{url&&<img alt="История" src={url}/>}<p>{story.text}</p><small>{story.demo?'Демонстрационная история':'Исчезнет из ленты через 24 часа'}</small></div>}
