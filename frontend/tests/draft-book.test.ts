import { expect, it } from "vitest";
import { ConversationDrafts } from "../src/composerDrafts";

it("a reply clears only its own complete, unchanged submitted draft", () => {
  const drafts = new ConversationDrafts();
  const a = drafts.update("a",{prompt:"First",intent:"task",repo:"studio"});
  drafts.update("b",{prompt:"Second",intent:"ask"});
  drafts.settle("a","a",a,false);
  expect(drafts.read("a")).toMatchObject({prompt:"",intent:"task",repo:"studio"});
  expect(drafts.read("b")).toMatchObject({prompt:"Second",intent:"ask"});
});

it("a changed scope with identical typed text is still a new draft", () => {
  const drafts = new ConversationDrafts();
  const old = drafts.update("a",{prompt:"Review it",intent:"task",repo:"studio"});
  drafts.update("a",{repo:"canvas"});
  drafts.settle("a","a",old,true);
  expect(drafts.read("a")).toMatchObject({prompt:"Review it",repo:"canvas"});
});

it("a server-assigned chat cannot steal a newer anonymous draft after navigation", () => {
  const drafts = new ConversationDrafts();
  const old = drafts.update("",{prompt:"First",intent:"ask"});
  drafts.update("",{prompt:"New",intent:"task",repo:"canvas"});
  drafts.settle("","server-created",old,false);
  expect(drafts.read("")).toMatchObject({prompt:"New",intent:"task",repo:"canvas"});
  expect(drafts.read("server-created")).toMatchObject({prompt:"",intent:"ask",repo:""});
});
