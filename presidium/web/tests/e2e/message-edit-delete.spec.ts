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
async function send(page:Page,text:string){await page.getByLabel('Сообщение',{exact:true}).fill(text);await page.getByTitle('Отправить сообщение',{exact:true}).click()}
const bubble=(p:Page,t:string)=>p.locator('.message-line').filter({has:p.locator('.bubble > p',{hasText:t})});

test('edit and delete through the primary chat reach the encrypted wire',async({browser,request})=>{
 test.setTimeout(720000);
 const suffix=randomUUID().slice(0,8),alice='edit_alice_'+suffix,bob='edit_bob_'+suffix,password=randomUUID();
 const contexts=await Promise.all([browser.newContext(),browser.newContext()]);
 const [a,b]=await Promise.all(contexts.map(x=>x.newPage()));const errors:string[]=[];for(const p of [a,b])p.on('pageerror',e=>errors.push(e.message));
 try{
  await sign(a,alice,password,true);await online(a);
  await sign(b,bob,password,true);await online(b);
  await chat(a,bob);const text='EDIT_ORIGINAL_'+suffix;await send(a,text);await expect(bubble(a,text)).toHaveCount(1,{timeout:30000});
  await expect(b.locator('.matrix-network-row')).toHaveCount(1,{timeout:30000});await b.locator('.matrix-network-row').click();await expect(bubble(b,text)).toHaveCount(1,{timeout:30000});
  const sa=await session(a);
  const rooms=await (await request.get(hs+'/_matrix/client/v3/joined_rooms',{headers:{Authorization:'Bearer '+sa.access_token}})).json();const room=rooms.joined_rooms[0];
  const eventId=await bubble(a,text).getAttribute('data-message-id');expect(eventId).toBeTruthy();
  const wireText=(await request.get(hs+'/_matrix/client/v3/rooms/'+encodeURIComponent(room)+'/event/'+encodeURIComponent(eventId!),{headers:{Authorization:'Bearer '+sa.access_token}})).json();expect((await wireText).type).toBe('m.room.encrypted');expect(JSON.stringify(await wireText)).not.toContain(text);

  const edited='EDIT_REVISED_'+suffix;
  await bubble(a,text).locator('.message-action-trigger').click();
  await a.getByRole('menuitem',{name:'Редактировать',exact:true}).click();
  await expect(a.locator('.reply-preview')).toContainText('Редактирование');
  await send(a,edited);
  await expect(bubble(a,edited)).toHaveCount(1,{timeout:30000});await expect(bubble(a,edited)).toContainText('изменено');await expect(bubble(a,text)).toHaveCount(0);
  await expect(bubble(b,edited)).toHaveCount(1,{timeout:30000});
  const afterEdit=await (await request.get(hs+'/_matrix/client/v3/rooms/'+encodeURIComponent(room)+'/messages?dir=b&limit=50',{headers:{Authorization:'Bearer '+sa.access_token}})).json();
  const encrypted=(afterEdit.chunk||[]).filter((e:{type:string})=>e.type==='m.room.encrypted');expect(encrypted.length).toBeGreaterThanOrEqual(2);
  expect(JSON.stringify(afterEdit)).not.toContain(edited);expect(JSON.stringify(afterEdit)).not.toContain(text);

  await bubble(a,edited).locator('.message-action-trigger').click();
  await a.getByRole('menuitem',{name:/^Удалить/}).click();
  await expect(bubble(a,edited)).toHaveCount(0,{timeout:30000});
  await expect(bubble(b,edited)).toHaveCount(0,{timeout:30000});
  const afterDelete=await (await request.get(hs+'/_matrix/client/v3/rooms/'+encodeURIComponent(room)+'/messages?dir=b&limit=50',{headers:{Authorization:'Bearer '+sa.access_token}})).json();
  const redaction=(afterDelete.chunk||[]).find((e:{type:string;redacts?:string})=>e.type==='m.room.redaction'&&e.redacts===eventId);expect(redaction).toBeTruthy();
  expect(errors).toEqual([]);
 }finally{for(const ctx of contexts)await ctx.close()}
});
