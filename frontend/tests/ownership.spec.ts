import {test,expect,type Page,type Route} from "@playwright/test";
import {readFileSync} from "node:fs";
test.beforeEach(async({page})=>{
  test.skip(!process.env.SYNTROPIC_TOKEN_FILE || process.env.SYNTROPIC_UI_FIXTURE!=="1","Uses only a disposable backend");
  const t=readFileSync(process.env.SYNTROPIC_TOKEN_FILE!,"utf8").trim();
  await page.addInitScript(token=>sessionStorage.setItem("pawToken",token),t);
  await page.goto(process.env.SYNTROPIC_URL!);
});
async function delay(page:Page,url:string){
  let captured!:(r:Route)=>void; const hit=new Promise<Route>(r=>{captured=r;});
  await page.route(url,r=>{captured(r);},{times:1});return {hit};
}
for(const mode of ["navigate","newer draft"] as const){
  test("delayed reply protects "+mode,async({page})=>{
    const paused=await delay(page,"**/api/chat/stream");
    const field=page.getByLabel("Message",{exact:true});
    await field.fill("How many legs does a dog have?");await page.getByRole("button",{name:"Send message",exact:true}).click();
    const r=await paused.hit;
    if(mode==="navigate")await page.getByRole("button",{name:"Settings",exact:true}).click();
    else if(await field.isEditable())await field.fill("My next question is still a draft");
    const end=page.waitForResponse(x=>x.url().endsWith("/api/chat/stream"));await r.continue();await(await end).finished();
    await page.waitForResponse(x=>x.url().includes("/api/state?")&&x.ok());
    if(mode==="navigate")await expect(page.getByRole("heading",{name:"Settings",level:1})).toBeVisible();
    else if(await field.inputValue())await expect(field).toHaveValue("My next question is still a draft");
    if(mode==="newer draft")await expect(field).toHaveValue("My next question is still a draft");
  });
}
test("latest knowledge query owns visible results after a slow earlier response",async({page})=>{
  await page.getByRole("button",{name:"Knowledge",exact:true}).click();
  const paused=await delay(page,"**/api/knowledge?q=offline");
  const q=page.getByLabel("Search knowledge",{exact:true});
  const find=page.getByRole("button",{name:"Search",exact:true});
  await q.fill("offline");await find.click();const r=await paused.hit;
  await q.fill("doesnotmatchanyindexedfixture");await find.click();
  await expect(page.getByText("No matching files.",{exact:true})).toBeVisible();
  const returned=page.waitForResponse(x=>x.url().includes("/api/knowledge?q=offline"));await r.continue();await(await returned).finished();
  await page.waitForResponse(x=>x.url().includes("/api/state?")&&x.ok());
  await expect(page.getByText("No matching files.",{exact:true})).toBeVisible();
});
