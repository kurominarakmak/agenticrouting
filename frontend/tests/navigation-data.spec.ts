import {test,expect,type Page} from "@playwright/test";
import {readFileSync} from "node:fs";
const url=process.env.SYNTROPIC_URL;
const fixture=process.env.SYNTROPIC_UI_FIXTURE==="1"&&!!url&&!!process.env.SYNTROPIC_TOKEN_FILE;
const token=()=>readFileSync(process.env.SYNTROPIC_TOKEN_FILE!,"utf8").trim();
const auth=()=>({Authorization:"Bearer "+token()});
test.beforeEach(async({page})=>{
  test.skip(!fixture,"Requires a disposable backend");
  await page.addInitScript(t=>sessionStorage.setItem("pawToken",t),token());await page.goto(url!);
});
async function navigate(p:Page,title:string){
 const target=p.getByRole("navigation",{name:"Workspace",exact:true}).getByRole("button",{name:title,exact:true});
 if(!await target.isVisible())await p.getByRole("button",{name:"Toggle sidebar",exact:true}).click();await target.click();
}
test("browser Back, Forward and reload recover a workspace page, with no private data or writes",async({page})=>{
  const mutations:string[]=[];page.on("request",r=>{if(r.method()==="POST")mutations.push(r.url());});
  await navigate(page,"Tasks");await page.getByLabel("Search tasks",{exact:true}).fill("private draft search");
  await navigate(page,"Knowledge");await page.goBack();await expect(page.getByRole("heading",{name:"Tasks",level:1})).toBeVisible();
  await page.goForward();await expect(page.getByRole("heading",{name:"Knowledge",level:1})).toBeVisible();
  await navigate(page,"Settings");await page.reload();await expect(page.getByRole("heading",{name:"Settings",level:1})).toBeVisible();
  expect(page.url()).not.toMatch(/private|draft|search|token=/i);expect(page.url()).not.toContain(token());
  await page.goto(new URL("#not-a-workspace-view",url!).href);await expect(page.getByRole("button",{name:"Send message",exact:true})).toBeVisible();
  expect(mutations).toEqual([]);
});
test("returning from a task conversation retains the latest status and task search",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await navigate(page,"Tasks");
  const filter=page.getByLabel("Filter status"),query=page.getByLabel("Search tasks");
  await filter.selectOption("done");await query.fill("blank display names");
  const list=page.locator(".lane .task-card");await expect(list).toHaveCount(1);
  await list.click();await page.getByRole("dialog",{name:"Task inspector"}).getByRole("button",{name:"Open conversation",exact:true}).click();
  await navigate(page,"Tasks");await expect(filter).toHaveValue("done");await expect(query).toHaveValue("blank display names");await expect(list).toHaveCount(1);
  expect(page.url()).not.toMatch(/blank|display|names/);
});
test("bounded attention rail links to every matching persisted task and never mutates one",async({page,request})=>{
 const state=await(await request.get(new URL("/api/state",url!).href,{headers:auth()})).json();
 const rows=state.tasks.filter((t:{status:string})=>["awaiting_approval","review","blocked","failed","triage"].includes(t.status));
 test.skip(rows.length<=5,"Needs six or more independently seeded attention tasks");
 const writes:string[]=[];page.on("request",r=>{if(r.method()==="POST")writes.push(r.url());});
 const rail=page.getByRole("region",{name:"Needs attention"});
 await rail.getByRole("button",{name:new RegExp("View all "+rows.length,"i")}).click();
 const filter=page.getByLabel("Filter status");await expect(filter.locator("option:checked")).toHaveText("Needs attention");
 const ids=await page.locator(".kanban [data-task-id]").evaluateAll(ns=>ns.map(n=>n.getAttribute("data-task-id")).sort());
 expect(ids).toEqual(rows.map((t:{id:string})=>t.id).sort());expect(writes).toEqual([]);
});
test("while a real first replay is pending, a populated task is not described as having no events",async({page,request})=>{
 const state=await(await request.get(new URL("/api/state",url!).href,{headers:auth()})).json();
 const task=state.tasks.find((t:{delivery?:{patch_available:boolean}})=>t.delivery?.patch_available);expect(task).toBeTruthy();
 let unlock!:()=>void,hit!:()=>void;const hold=new Promise<void>(r=>unlock=r),captured=new Promise<void>(r=>hit=r);
 await page.route("**/api/events?*",async route=>{hit();await hold;await route.continue().catch(()=>{});});
 try{await navigate(page,"Tasks");await page.locator('[data-task-id="'+task.id+'"]').click();
 const dialog=page.getByRole("dialog",{name:"Task inspector"});await dialog.getByText("Run details",{exact:true}).click();await captured;
 const timeline=dialog.getByRole("region",{name:"Agent event timeline"});
 await expect(timeline.getByText(/Loading.*event/i)).toBeVisible();await expect(timeline.getByText(/No execution events/i)).toHaveCount(0);
 unlock();await expect(timeline.locator("li").first()).toBeVisible();}finally{unlock();}
});
test("a successful inventory receipt supplies visible current data even when later snapshot reads are offline",async({page})=>{
 await navigate(page,"Models / Harnesses");const refresh=page.getByRole("button",{name:"Refresh inventory",exact:true});
 await expect(refresh).toBeEnabled();
 await page.route("**/api/state?*",r=>r.abort("failed"));
 const response=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/models"&&r.ok());await refresh.click();
 const live=await(await response).json();
 await expect(page.getByRole("main").getByRole("status")).toContainText("Inventory refreshed");
 const stamp=page.getByRole("main").locator("time[datetime]");await expect(stamp).toHaveAttribute("datetime",new Date(live.observed_at*1000).toISOString());
 for(const runtime of live.runtimes)await expect(page.getByRole("region",{name:"Execution runtimes"}).getByText(runtime.name,{exact:true}).first()).toBeVisible();
});

