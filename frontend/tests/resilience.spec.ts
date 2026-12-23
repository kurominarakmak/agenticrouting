import { test, expect, type Page, type Route } from "@playwright/test";
import { readFileSync } from "node:fs";

const url = process.env.SYNTROPIC_URL;
const fixture = process.env.SYNTROPIC_UI_FIXTURE === "1" && !!process.env.SYNTROPIC_TOKEN_FILE && !!url;
const token = () => readFileSync(process.env.SYNTROPIC_TOKEN_FILE!, "utf8").trim();
const auth = () => ({ Authorization: "Bearer " + token() });

test.beforeEach(async ({ page }) => {
  test.skip(!fixture, "Requires an explicitly disposable backend with two verified tasks");
  await page.addInitScript(t => sessionStorage.setItem("pawToken", t), token());
  await page.goto(url!);
});
async function hold(page:Page,pattern:string){
  let resolve!:(r:Route)=>void;const captured=new Promise<Route>(yes=>{resolve=yes;});
  await page.route(pattern,r=>resolve(r),{times:1});return captured;
}

test("one submitted workspace note cannot be duplicated and does not erase a newer draft",async({page,request})=>{
  await page.getByRole("button",{name:"Knowledge",exact:true}).click();
  await page.getByRole("button",{name:"Workspace notes",exact:true}).click();
  const draft=page.getByLabel("Memory content",{exact:true});
  const save=page.getByRole("button",{name:"Save memory",exact:true});
  const text="Note integrity "+Date.now();
  const writes:string[]=[];
  page.on("request",r=>{if(r.method()==="POST"&&new URL(r.url()).pathname==="/api/memory")writes.push(r.postData()||"");});
  const captured=hold(page,"**/api/memory");
  await draft.fill(text);await save.click();const r=await captured;
  if(await save.isEnabled())await save.click();
  await draft.fill("Next unsent note");
  const returned=page.waitForResponse(x=>new URL(x.url()).pathname==="/api/memory"&&x.ok());
  await r.continue();await(await returned).finished();
  await expect.poll(async()=>(await(await request.get(new URL("/api/state",url!).href,{headers:auth()})).json()).knowledge.memories.filter((m:{text:string})=>m.text===text).length).toBe(1);
  await expect(draft).toHaveValue("Next unsent note");expect(writes).toHaveLength(1);
});

test("pending reply belongs to the sending chat, not another thread or a replacement draft",async({page,request})=>{
  const state=await(await request.get(new URL("/api/state",url!).href,{headers:auth()})).json();
  const target=state.conversations.find((c:{title:string})=>typeof c.title==="string" && c.title.includes("blank display names"));
  expect(target?.id).toBeTruthy();
  const field=page.getByRole("textbox",{name:"Message",exact:true});
  const dispatched="How many legs does a dog have?";
  const captured=hold(page,"**/api/chat/stream");await field.fill(dispatched);
  await page.getByRole("button",{name:"Send message",exact:true}).click();const r=await captured;
  try {
    await field.fill("Replacement draft, never submitted");
    await expect(page.getByRole("main").getByText(dispatched,{exact:true})).toBeVisible();
    await expect(page.getByRole("main").getByText("Replacement draft, never submitted",{exact:true})).toHaveCount(0);
    await page.getByRole("button",{name:"Search workspace",exact:true}).click();
    const palette=page.getByRole("dialog",{name:"Search workspace"});
    await palette.getByRole("combobox").fill(target.title);
    await palette.getByRole("option",{name:new RegExp("Conversation","i")}).first().click();
    await expect(page.locator(".chat-stream")).not.toContainText(dispatched);
    await expect(page.locator(".chat-stream")).not.toContainText("Selecting a compatible runtime");
    await expect(page.getByRole("button",{name:"Stop waiting",exact:true})).toHaveCount(0);
  } finally {await r.continue().catch(()=>{});}
});

test("phone preserves selected chat identity and task review has a compact expandable real patch",async({page,request})=>{
  const state=await(await request.get(new URL("/api/state",url!).href,{headers:auth()})).json();
  const task=state.tasks.find((t:{status:string; delivery?:{patch_available:boolean}})=>t.status==="review"&&t.delivery?.patch_available);
  expect(task).toBeTruthy();
  await page.setViewportSize({width:320,height:740});
  await page.getByRole("button",{name:"Search workspace",exact:true}).click();
  const palette=page.getByRole("dialog",{name:"Search workspace"});
  await palette.getByRole("combobox").fill(task.title);
  await palette.getByRole("option",{name:/Conversation/i}).first().click();
  await expect(page.getByRole("banner").getByText(task.title,{exact:true})).toBeVisible();
  await page.locator('.chat-stream [data-task-id="'+task.id+'"]').first().click();
  const modal=page.getByRole("dialog",{name:"Task inspector"});
  const inspect=modal.getByRole("button",{name:"Review patch",exact:true});
  await expect(inspect).toHaveAttribute("aria-expanded","false");
  const preview=modal.getByRole("region",{name:"Artifact preview"});
  await expect(preview).toContainText("diff --git");
  await inspect.click();
  await expect(inspect).toHaveAttribute("aria-expanded","true");
  await expect(preview).toBeFocused();
  await expect(modal.getByRole("button",{name:"Accept verified changes"})).toBeEnabled();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
});

