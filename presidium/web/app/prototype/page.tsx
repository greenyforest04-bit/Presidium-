import './prototype.css';
import {AmbientScene} from '@/components/product/ambient-scene';

export const metadata={title:'Presidium — Spatial prototype'};

const nav=[['Сообщения','M4 6h16v10H7l-3 3V6Z'],['Люди','M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 19c0-3 2.5-5 5-5s5 2 5 5m3-5c2.5 0 5 2 5 5']] as const;

const messages=[
 {own:false,name:'АВ',sender:'Анна Волкова',text:'Вышел новый макет. Смотри, как свет ложится на стекло.',time:'12:40'},
 {own:true,name:'В',sender:'Вы',text:'Вижу. Чат остаётся плоским и чётким — глубина только вокруг.',time:'12:41'},
 {own:false,name:'АВ',sender:'Анна Волкова',text:'Да. Слой за слоем, без потери скорости.',time:'12:42'},
];

export default function Prototype(){
 return <div className="pt-scene">
  <AmbientScene/>
  <div className="pt-shell">
   <aside className="pt-rail" aria-label="Навигация">
    <span className="pt-logo">P</span>
    {nav.map(([label,d])=><button key={label} className="pt-rail-btn" title={label} aria-label={label}><svg viewBox="0 0 24 24"><path d={d}/></svg></button>)}
    <span className="pt-rail-spacer"/>
    <button className="pt-avatar" aria-label="Профиль">В</button>
   </aside>
   <section className="pt-chat" aria-label="Разговор">
    <header className="pt-chat-head">
     <div><h1>Анна Волкова</h1><small>Matrix · сквозное шифрование</small></div>
     <span className="pt-badge">E2EE</span>
    </header>
    <div className="pt-thread">
     <div className="pt-day">Сегодня · 1 декабря</div>
     {messages.map((m,i)=><div key={i} className={'pt-line'+(m.own?' mine':'')}>
      {!m.own&&<span className="pt-avatar small">{m.name}</span>}
      <article className="pt-bubble">
       {!m.own&&<span className="pt-sender">{m.sender}</span>}
       <p>{m.text}</p>
       <div className="pt-meta">{m.own?'сервер принял ·':'локально ·'}<time>{m.time}</time></div>
      </article>
     </div>)}
     <div className="pt-typing" aria-live="polite"><i/><i/><i/></div>
    </div>
    <div className="pt-composer">
     <span className="pt-plus">+</span>
     <span className="pt-placeholder">Сообщение</span>
     <span className="pt-send" aria-hidden="true">→</span>
    </div>
   </section>
   <aside className="pt-side" aria-label="Информация">
    <div className="pt-card">
     <span className="pt-avatar big">АВ</span>
     <h2>Анна Волкова</h2>
     <p>Продуктовый дизайнер</p>
     <span className="pt-pill">Matrix · E2EE</span>
    </div>
    <div className="pt-card flat">
     <small>Пространство</small>
     <div className="pt-stat"><span>Слой 0</span><b>сцена</b></div>
     <div className="pt-stat"><span>Слой 1</span><b>стекло</b></div>
     <div className="pt-stat"><span>Слой 2</span><b>чат · 2D</b></div>
    </div>
   </aside>
  </div>
  <footer className="pt-caption">PROTOTYPE · SPATIAL SHELL · TOKENS --ds-* · CHAT CRISP 2D</footer>
 </div>;
}
