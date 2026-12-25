import { afterEach, describe, expect, it } from "vitest";
import { createBrainFixture, type BrainFixture } from "./helpers.js";

describe("Suite 5 — Remembering & recalling user preferences", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("saves preferences across scopes and recalls them with scope filtering", async () => {
    fixture = await createBrainFixture();
    const prefs = [
      { scope: "user:kim", title: "Kim editor", content: "prefkim prefers dark editor theme" },
      { scope: "agent:quant", title: "Quant tone", content: "prefquant prefers concise numeric answers" },
      { scope: "session:s1", title: "Session goal", content: "prefs1 finish the pocketbrain tests" },
      { scope: "project:pocketbrain", title: "Project db", content: "prefproj prefers SQLite first" },
    ];

    for (const pref of prefs) {
      await fixture.brain.save({
        title: pref.title,
        content: pref.content,
        kind: "preference",
        scope: pref.scope,
        domain: "preferences",
      });
    }

    const kim = await fixture.brain.recall({
      query: "prefkim",
      session_id: "pref-kim",
      scope: "user:kim",
      kind: "preference",
    });
    expect(kim.memories.some((memory) => memory.scope === "user:kim")).toBe(true);
    expect(kim.memories.every((memory) => memory.kind === "preference")).toBe(true);

    const quant = await fixture.brain.recall({
      query: "prefquant",
      session_id: "pref-quant",
      scope: "agent:quant",
    });
    expect(quant.memories.some((memory) => memory.content.includes("concise numeric"))).toBe(
      true,
    );

    const session = await fixture.brain.recall({
      query: "prefs1",
      session_id: "pref-session",
      scope: "session:s1",
    });
    expect(session.memories.some((memory) => memory.scope === "session:s1")).toBe(true);

    const project = await fixture.brain.recall({
      query: "prefproj",
      session_id: "pref-project",
      scope: "project:pocketbrain",
    });
    expect(project.memories.some((memory) => memory.scope === "project:pocketbrain")).toBe(
      true,
    );
  });

  it("supersedes preference A with B and hides A unless include_history is true", async () => {
    fixture = await createBrainFixture();
    const first = await fixture.brain.save({
      title: "Theme preference",
      content: "themechoice light mode",
      kind: "preference",
      scope: "user:kim",
    });

    const second = await fixture.brain.save({
      title: "Theme preference",
      content: "themechoice dark mode",
      kind: "preference",
      scope: "user:kim",
      supersedes_id: first.memory.id,
    });

    const old = await fixture.brain.getMemory(first.memory.id);
    expect(old?.status).toBe("superseded");
    expect(old?.valid_to).toBeTruthy();
    expect(second.superseded?.id).toBe(first.memory.id);
    expect(second.edges.some((edge) => edge.relation === "supersedes")).toBe(true);

    const current = await fixture.brain.recall({
      query: "themechoice",
      session_id: "theme-now",
      scope: "user:kim",
    });
    expect(current.memories.map((memory) => memory.id)).toEqual([second.memory.id]);
    expect(current.memories[0]?.content).toContain("dark mode");

    const history = await fixture.brain.recall({
      query: "themechoice",
      session_id: "theme-history",
      scope: "user:kim",
      include_history: true,
    });
    const historyIds = history.memories.map((memory) => memory.id);
    expect(historyIds).toContain(first.memory.id);
    expect(historyIds).toContain(second.memory.id);
  });
});
