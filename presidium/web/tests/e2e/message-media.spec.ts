import {test,expect,type Page} from '@playwright/test';
import {randomUUID} from 'node:crypto';
const hs='http://localhost:8008';
async function sign(page:Page,login:string,password:string,register=false){
 await page.goto('/');
 if(register)await page.getByRole('button',{name:'Создать аккаунт',exact:true}).click();
 else if(await page.getByRole('heading',{name:'Вход в Presidium'}).count()===0)await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.getByLabel('Логин',{exact:true}).fill(login);
 if(register)await page.getByLabel('Отображаемое имя').fill(login+' Name');
 await page.getByLabel('Пароль',{exact:true}).fill(password);
 await page.getByRole('button',{name:register?'Зарегистрироваться':'Войти',exact:true}).click();
}
async function online(page:Page){await expect(page.locator('.nav-profile')).toBeVisible({timeout:240000});await page.getByRole('button',{name:'Сообщения',exact:true}).click();await expect(page.locator('.matrix-inbox-entry')).toContainText('подключено',{timeout:120000})}
async function session(page:Page){return page.evaluate(()=>fetch('/api/auth/session').then(r=>r.json()))}
async function chat(page:Page,login:string){await page.getByRole('button',{name:'Сообщения',exact:true}).click();await expect(page.getByTitle('Новый разговор',{exact:true})).toBeVisible();await page.getByTitle('Новый разговор',{exact:true}).click();await page.getByLabel('Логин собеседника',{exact:true}).fill(login);await page.locator('.space-creation').getByRole('button',{name:'Создать',exact:true}).click();await expect(page.locator('.space-creation')).toHaveCount(0,{timeout:30000});await expect(page.locator('.conversation-header h1')).toContainText(login)}

test('encrypted file attachment reaches the peer and the wire stays opaque',async({browser,request})=>{
 test.setTimeout(720000);
 const suffix=randomUUID().slice(0,8),alice='media_alice_'+suffix,bob='media_bob_'+suffix,password=randomUUID();
 const contexts=await Promise.all([browser.newContext(),browser.newContext()]);
 const [a,b]=await Promise.all(contexts.map(x=>x.newPage()));const errors:string[]=[];for(const p of [a,b])p.on('pageerror',e=>errors.push(e.message));
 try{
  await sign(a,alice,password,true);await online(a);
  await sign(b,bob,password,true);await online(b);
  await chat(a,bob);
  const fileName='secret_'+suffix+'.txt',payload='MEDIA_PAYLOAD_'+suffix;
  await a.locator('.composer-wrap input[type="file"]').setInputFiles({name:fileName,mimeType:'text/plain',buffer:Buffer.from(payload)});
  const fileLink=a.locator('.message-line.mine .file-link',{hasText:fileName});
  if(await fileLink.count()===0)await a.getByRole('button',{name:'Открыть зашифрованное вложение',exact:true}).first().click();
  await expect(fileLink).toBeVisible({timeout:240000});

  await expect(b.locator('.matrix-network-row')).toHaveCount(1,{timeout:60000});await b.locator('.matrix-network-row').click();
  const open=b.getByRole('button',{name:'Открыть зашифрованное вложение',exact:true});
  if(await open.count()>0)await open.first().click();
  const peerLink=b.locator('.message-line .file-link',{hasText:fileName});
  await expect(peerLink).toBeVisible({timeout:240000});
  const href=await peerLink.getAttribute('href');expect(href).toContain('blob:');
  const decoded=await b.evaluate(async url=>new TextDecoder().decode(await (await fetch(url)).arrayBuffer()),href!);
  expect(decoded).toBe(payload);

  const sa=await session(a);
  const rooms=await (await request.get(hs+'/_matrix/client/v3/joined_rooms',{headers:{Authorization:'Bearer '+sa.access_token}})).json();const room=rooms.joined_rooms[0];
  const msgs=await (await request.get(hs+'/_matrix/client/v3/rooms/'+encodeURIComponent(room)+'/messages?dir=b&limit=50',{headers:{Authorization:'Bearer '+sa.access_token}})).json();
  const encrypted=(msgs.chunk||[]).filter((e:{type:string})=>e.type==='m.room.encrypted');expect(encrypted.length).toBeGreaterThanOrEqual(1);
  expect(JSON.stringify(msgs)).not.toContain(fileName);expect(JSON.stringify(msgs)).not.toContain(payload);
  expect(errors).toEqual([]);
 }finally{for(const ctx of contexts)await ctx.close()}
});
