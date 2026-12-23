import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// These checks target an isolated running Syntropic backend, not a demo store.
// Mutating cases require an explicit opt-in; never point them at a personal workspace.
const base = process.env.SYNTROPIC_URL || "http://127.0.0.1:8788/ui/";
const origin = new URL(base).origin;
const isolated = process.env.SYNTROPIC_UI_FIXTURE === "1";
const fixtureServer = process.env.SYNTROPIC_UI_MCP_SERVER;
let token: string;
test.beforeEach(async ({ page }) => {
  test.skip(!process.env.SYNTROPIC_TOKEN_FILE, "Provide an isolated backend token file");
  token = readFileSync(process.env.SYNTROPIC_TOKEN_FILE!, "utf8").trim();
  await page.addInitScript((t) => sessionStorage.setItem("pawToken", t), token);
  await page.goto(base);
  await expect(page.getByRole("button", { name: "Send message", exact: true })).toBeVisible();
});
async function nav(page: Page, name: string) {
  const button = page.getByRole("navigation", { name: "Workspace", exact: true }).getByRole("button", { name, exact: true });
  if (!await button.isVisible()) await page.getByRole("button", { name: "Toggle sidebar", exact: true }).click();
  await button.click();
}
const bg = (page: Page) => page.locator("body").evaluate(e => getComputedStyle(e).backgroundColor);
function luminance(color: string) {
  const rgb = color.match(/\d+\.?\d*/g)!.slice(0,3).map(x => Number(x)/255).map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4);
  return rgb[0]*.2126 + rgb[1]*.7152 + rgb[2]*.0722;
}
test("appearance follows system changes, manual override survives reload, both have readable text", async ({ page }) => {
  await page.emulateMedia({ colorScheme:"dark", reducedMotion:"reduce" });
  await nav(page,"Settings");
  const appearance = page.getByRole("combobox", { name:"Appearance", exact:true });
  await expect(appearance).toHaveValue("system");
  await expect.poll(async()=>luminance(await bg(page))).toBeLessThan(.1);
  await page.emulateMedia({ colorScheme:"light", reducedMotion:"reduce" });
  await expect.poll(async()=>luminance(await bg(page))).toBeGreaterThan(.75);
  for(const mode of ["dark","light"]) {
    await appearance.selectOption(mode);
    const [surface, ink] = await page.locator("body").evaluate(e => [getComputedStyle(e).backgroundColor,getComputedStyle(e).color]);
    const [d,l]=[luminance(surface),luminance(ink)].sort((a,b)=>a-b);
    expect((l+.05)/(d+.05)).toBeGreaterThanOrEqual(4.5);
  }
  await page.emulateMedia({ colorScheme:"dark" });
  await page.reload(); await nav(page,"Settings"); await expect(appearance).toHaveValue("light");
  expect(luminance(await bg(page))).toBeGreaterThan(.75);
});
test("command search: keyboard navigation, empty state, Escape focus restoration; no implicit mutations", async ({ page }) => {
  const submitted: string[] = [];page.on("request", r=>{if(r.method()==="POST")submitted.push(r.url());});
  const opener=page.getByRole("button",{name:"Search workspace",exact:true}); await opener.click();
  const dialog=page.getByRole("dialog",{name:"Search workspace",exact:true});
  const search=dialog.getByRole("combobox"); await expect(search).toBeFocused();
  await search.fill("no-matching-workspace-name-☄"); await expect(dialog.getByRole("status")).toContainText(/no (matches|results)/i);
  await page.keyboard.press("Escape"); await expect(dialog).toBeHidden(); await expect(opener).toBeFocused();
  await page.keyboard.press("Control+k"); await expect(search).toBeFocused();
  await search.fill("Knowledge"); await search.press("Enter"); await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading",{level:1,name:"Knowledge",exact:true})).toBeVisible();
  expect(submitted).toEqual([]);
});
test("search opens an actual backend conversation with its persisted reply", async ({ page, request }) => {
  test.skip(!isolated,"Adds one deterministic message to isolated history");
  const message="How many legs does a dog have?";
  const r=await request.post(origin+"/api/chat",{headers:{Authorization:"Bearer "+token},data:{text:message,workflow:"ask",repo:""}});
  expect(r.ok()).toBeTruthy();const {conversation}=await r.json();
  await page.reload();const ready=page.waitForResponse(r=>r.url().includes("/api/state?")&&r.ok());await ready;
  await page.keyboard.press("Control+k");
  const dialog=page.getByRole("dialog",{name:"Search workspace",exact:true});
  await dialog.getByRole("combobox").fill("How many legs");
  await dialog.getByRole("option",{name:new RegExp(message.slice(0,-1),"i")}).first().click();
  await expect(page.getByRole("main").getByText("A dog normally has four legs.",{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem("pawConversation"))).toBe(conversation);
});
test("new task entry point prepares but never dispatches work before submission", async ({page})=>{
  await nav(page,"Tasks");
  const writes:string[]=[];page.on("request",r=>{if(r.method()==="POST")writes.push(r.url());});
  await page.getByRole("button",{name:"New task",exact:true}).click();
  await expect(page.getByRole("button",{name:"Run task",exact:true})).toHaveAttribute("aria-pressed","true");
  await expect(page.getByRole("textbox",{name:"Message",exact:true})).toBeFocused();
  expect(writes).toEqual([]);
});
test("narrow screen: every view fits; current section is announced and menu closes", async({page})=>{
  await page.setViewportSize({width:360,height:740});
  for(const [pageName,heading] of [["Tasks","Tasks"],["Knowledge","Knowledge"],["Models / Harnesses","Models & Harnesses"],["Settings","Settings"]]){
    await nav(page,pageName);
    await expect(page.getByRole("heading",{name:heading,exact:true,level:1})).toBeVisible();
    await expect(page.getByRole("button",{name:"Toggle sidebar",exact:true})).toHaveAttribute("aria-expanded","false");
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(360);
    await page.getByRole("button",{name:"Toggle sidebar",exact:true}).click();
    await expect(page.getByRole("navigation",{name:"Workspace",exact:true}).getByRole("button",{name:pageName,exact:true})).toHaveAttribute("aria-current","page");
    await page.keyboard.press("Escape");
  }
});
test("notifications: unread derives from persisted seen state; acknowledgement survives refresh", async({page,request})=>{
  test.skip(!isolated,"Marks notifications seen only in an explicitly isolated fixture");
  const read=async()=> (await (await request.get(origin+"/api/state",{headers:{Authorization:"Bearer "+token}})).json()).notifications as {seen:number}[];
  const before=await read(), count=before.filter(n=>!n.seen).length;
  const bell=page.getByRole("button",{name:"Notifications",exact:true});
  await expect(bell).toHaveAttribute("title",count ? new RegExp(String(count)+".*unread","i") : /no unread/i);
  await bell.click(); const modal=page.getByRole("dialog",{name:"Notifications",exact:true});
  const mark=modal.getByRole("button",{name:"Mark as read",exact:true});
  if(count){await mark.click();await expect.poll(async()=>(await read()).filter(n=>!n.seen).length).toBe(0);}
  await expect(mark).toBeDisabled();await page.keyboard.press("Escape");await page.reload();
  await expect(bell).toHaveAttribute("title",/no unread/i);
});
test("connected tools only offer discovered, allowlisted reads; end-to-end local MCP result has provenance",async({page})=>{
  test.skip(!isolated||!fixtureServer,"Needs the explicitly configured local read_status protocol fixture");
  await nav(page,"Knowledge");
  const section=page.getByRole("region",{name:"Connected tools",exact:true});
  const server=section.getByRole("group",{name:fixtureServer!,exact:true});
  await server.getByRole("button",{name:"Discover tools",exact:true}).click();
  const choices=server.getByRole("combobox",{name:"Read-only tool",exact:true});
  await expect(choices).toBeVisible();
  expect(await choices.getByRole("option").allTextContents()).toContain("read_status");
  expect(await choices.getByRole("option").allTextContents()).not.toContain("place_order");
  await choices.selectOption("read_status");
  await server.getByRole("button",{name:"Run read-only tool",exact:true}).click();
  const result=server.getByRole("region",{name:"Tool result",exact:true});
  await expect(result).toContainText("Protocol fixture is reachable");
  await expect(result).toContainText(/source|receipt|provenance/i);
});
