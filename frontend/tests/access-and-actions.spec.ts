import {test,expect} from "@playwright/test";
import {readFileSync} from "node:fs";
const url=process.env.SYNTROPIC_URL;
const fixture=process.env.SYNTROPIC_UI_FIXTURE==="1"&&!!url&&!!process.env.SYNTROPIC_TOKEN_FILE;
const token=()=>readFileSync(process.env.SYNTROPIC_TOKEN_FILE!,"utf8").trim();
const headers=()=>({Authorization:"Bearer "+token()});
test.beforeEach(async({page})=>{
  test.skip(!fixture,"Use the explicitly isolated service");
  await page.addInitScript(t=>sessionStorage.setItem("pawToken",t),token());
});
test("in a short touch viewport, opened model controls are inside the visible sheet and accept pointer input",async({page})=>{
  await page.setViewportSize({width:320,height:225});await page.goto(url!);
  await page.getByRole("button",{name:"Run task",exact:true}).click();
  const picker=page.getByLabel("Model and effort",{exact:true});
  await picker.focus();await picker.press("Enter");
  const runtime=page.getByLabel("Routing mode",{exact:true});
  await runtime.scrollIntoViewIfNeeded();
  const result=await runtime.evaluate(el=>{
    const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    const hit=document.elementFromPoint(x,y);
    return {inside:x>0&&y>0&&x<innerWidth&&y<innerHeight,hit:el===hit||!!hit&&el.contains(hit)};
  });
  expect(result).toEqual({inside:true,hit:true});
  await runtime.focus();await runtime.press("Escape");
  await expect(runtime).toBeHidden();await expect(picker).toBeFocused();
});
test("workspace notification preference is saved only after browser permission and survives refresh",async({page,request,context})=>{
  const endpoint=new URL("/api/settings",url!).href;
  await request.post(endpoint,{headers:headers(),data:{notifications:false}});
  await context.grantPermissions(["notifications"],{origin:new URL(url!).origin});
  const read=async()=>(await(await request.get(new URL("/api/state",url!).href,{headers:headers()})).json()).settings.notifications;
  try{
    await page.goto(url!);await page.getByRole("button",{name:"Settings",exact:true}).click();
    await page.getByRole("button",{name:"Enable browser alerts",exact:true}).click();
    await expect.poll(read).toBe(true);
    await page.reload();await page.getByRole("button",{name:"Settings",exact:true}).click();
    await page.getByRole("button",{name:"Disable browser alerts",exact:true}).click();
    await expect.poll(read).toBe(false);
  }finally{await request.post(endpoint,{headers:headers(),data:{notifications:true}});}
});
test("while the formatter chunk is loading, normal chat is escaped proportional prose, not a terminal",async({page,request})=>{
  const q="How many legs does a dog have?";
  const reply=await request.post(new URL("/api/chat",url!).href,{headers:headers(),data:{text:q,workflow:"ask",repo:""}});
  const id=(await reply.json()).conversation;expect(id).toBeTruthy();
  await page.addInitScript(c=>localStorage.setItem("pawConversation",c),id);
  let unlock!:()=>void,started!:()=>void;const hold=new Promise<void>(r=>unlock=r),captured=new Promise<void>(r=>started=r);
  await page.route(/\/bundles\/prose-[^/]+\.js(?:\?.*)?$/,async route=>{started();await hold;await route.continue().catch(()=>{});});
  try{await page.goto(url!);await captured;
    const msg=page.locator("article.chat-message.user .message-body").getByText(q,{exact:true});
    await expect(msg).toBeVisible();
    const terminal=await msg.evaluate(el=>el.matches("pre,code")||!!el.closest("pre,code")||getComputedStyle(el).fontFamily.toLowerCase().includes("monospace"));
    expect(terminal).toBe(false);
  }finally{unlock();}
});
test("revise a triaged task in place without silently launching a different work item",async({page,request})=>{
  const state=async()=>(await(await request.get(new URL("/api/state",url!).href,{headers:headers()})).json());
  const before=await state();
  const triage=before.tasks.find((t:{status:string})=>t.status==="triage");
  test.skip(!triage,"Start the isolated service with its real Hermes triage seed");
  await page.goto(url!);await page.getByRole("button",{name:"Tasks",exact:true}).click();
  await page.locator('[data-task-id="'+triage.id+'"]').click();
  const dialog=page.getByRole("dialog",{name:"Task inspector"});
  await expect(dialog.getByRole("button",{name:"Retry task",exact:true})).toHaveCount(0);
  await dialog.getByRole("button",{name:"Revise in conversation",exact:true}).click();
  const context=page.getByRole("region",{name:"Revision target",exact:true});
  await expect(context).toContainText(triage.title);await expect(context).toContainText(triage.repo);
  const draft=page.getByRole("textbox",{name:"Message",exact:true});await draft.fill("Use the greeting fallback for an empty display name");
  const sent=page.waitForRequest(r=>new URL(r.url()).pathname==="/api/chat/stream");
  await page.getByRole("button",{name:"Submit revision",exact:true}).click();
  expect((await sent).postDataJSON()).toMatchObject({task_id:triage.id,conversation:triage.conversation,expected_revision:triage.revision});
  await expect.poll(async()=>(await state()).tasks.find((t:{id:string})=>t.id===triage.id)?.revision).toBe(triage.revision+1);
  expect((await state()).task_total).toBe(before.task_total);
});

