import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const base=process.env.SYNTROPIC_URL || "http://127.0.0.1:8788/ui/";
const origin=new URL(base).origin;
test.beforeEach(()=>test.skip(!process.env.SYNTROPIC_TOKEN_FILE,"Require an isolated test workspace"));
const localToken=()=>readFileSync(process.env.SYNTROPIC_TOKEN_FILE!,"utf8").trim();
test("an expired restored token prompts reconnection without leaving private content on screen",async({page})=>{
  await page.addInitScript(()=>{if(!sessionStorage.getItem("pawToken"))sessionStorage.setItem("pawToken","deliberately-expired-fixture-token");});
  await page.goto(base);
  const dialog=page.getByRole("dialog",{name:"Connect to Syntropic",exact:true});
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText(/expired|token|reconnect/i);
  await dialog.getByLabel("Service token",{exact:true}).fill(localToken());
  await dialog.getByRole("button",{name:"Connect workspace",exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button",{name:"Notifications",exact:true})).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
test("slow artifact from A cannot appear inside the inspector for B",async({page,request})=>{
  test.skip(process.env.SYNTROPIC_UI_FIXTURE!=="1","Needs a disposable fixture with two real prepared tasks");
  const token=localToken();
  await page.addInitScript(t=>sessionStorage.setItem("pawToken",t),token);
  const state=await (await request.get(origin+"/api/state",{headers:{Authorization:"Bearer "+token}})).json();
  const a=state.tasks.find((t:{artifacts:string[]})=>t.artifacts.some(x=>x.endsWith(".jsonl")||x.endsWith(".log")));
  const b=state.tasks.find((t:{id:string})=>t.id!==a?.id);
  expect(a).toBeDefined();expect(b).toBeDefined();
  const path=a.artifacts.find((x:string)=>x.endsWith(".jsonl")||x.endsWith(".log"));
  let unlock!:()=>void; const latch=new Promise<void>(res=>{unlock=res});
  let captured!:()=>void; const started=new Promise<void>(res=>{captured=res});
  await page.route("**/api/artifact?*",async r=>{
    if(new URL(r.request().url()).searchParams.get("path")!==path)return r.continue();
    captured();await latch;await r.fulfill({status:200,contentType:"text/plain",body:"delayed-artifact-for-A-only"});
  });
  try {
    await page.goto(base);
    await page.getByRole("button",{name:"Tasks",exact:true}).click();
    await page.locator('[data-task-id="'+a.id+'"]').click();
    const modal=page.getByRole("dialog",{name:"Task inspector"});
    await modal.getByText("Run details",{exact:true}).click();
    await modal.getByText(/Artifacts, logs & diffs/).click();
    await modal.getByRole("button",{name:path.split("/").at(-1),exact:true}).click();await started;
    await page.keyboard.press("Escape");
    await page.locator('[data-task-id="'+b.id+'"]').click();await expect(modal.getByRole("heading",{name:b.title,exact:true})).toBeVisible();
    const settled=page.waitForResponse(r=>r.url().includes("/api/state?")&&r.ok());
    unlock();await settled;await expect(modal.getByText("delayed-artifact-for-A-only",{exact:false})).toHaveCount(0);
  } finally {unlock();}
});
