import { afterEach, describe, expect, it } from "vitest";
import { createBrainFixture, saveMemory, type BrainFixture } from "./helpers.js";

describe("Suite 7 — Cross-domain linking & creative synthesis", () => {
  let fixture: BrainFixture | undefined;

  afterEach(() => {
    fixture?.close();
    fixture = undefined;
  });

  it("7a maps Game Boy, 2007 iPhone, and smart glasses across unrelated domains", async () => {
    fixture = await createBrainFixture();

    const calculatorId = await saveMemory(fixture.brain, {
      title: "pocket_calculator",
      content: "Game Boy ancestry: pocket calculator consumer electronics device",
      kind: "concept",
      domain: "consumer_electronics",
    });
    const gamesId = await saveMemory(fixture.brain, {
      title: "handheld_games",
      content: "Game Boy ancestry: handheld games portable play",
      kind: "concept",
      domain: "gaming",
    });
    const lcdId = await saveMemory(fixture.brain, {
      title: "low_power_portable_lcd",
      content: "Shared mechanism for Game Boy: low power portable LCD",
      kind: "mechanism",
      domain: "hardware",
    });
    await fixture.brain.save({
      title: "gameboy_link_calculator",
      content: "link row",
      kind: "note",
      edges: [
        { target_id: lcdId, relation: "mechanism_bridge" },
      ],
    });
    // Recreate explicit bridges from the domain concepts to the mechanism.
    await fixture.brain.digest({
      mode: "digest",
      session_id: "gb-link",
      memory_id: calculatorId,
      edges: [
        { target_id: lcdId, relation: "mechanism_bridge", note: "Game Boy LCD bridge" },
        { target_id: gamesId, relation: "analogous_to", note: "portable play sibling" },
      ],
    });
    await fixture.brain.digest({
      mode: "digest",
      session_id: "gb-link-games",
      memory_id: gamesId,
      edges: [{ target_id: lcdId, relation: "mechanism_bridge" }],
    });

    const phoneId = await saveMemory(fixture.brain, {
      title: "mobile_phone",
      content: "2007 iPhone ancestry: mobile phone telecom handset",
      kind: "concept",
      domain: "telecom",
    });
    const touchId = await saveMemory(fixture.brain, {
      title: "multi_touch_screen",
      content: "2007 iPhone ancestry: multi touch screen hci hardware",
      kind: "concept",
      domain: "hci_hardware",
    });
    const internetId = await saveMemory(fixture.brain, {
      title: "mobile_internet",
      content: "2007 iPhone ancestry: mobile internet web client",
      kind: "concept",
      domain: "web",
    });
    const pocketComputerId = await saveMemory(fixture.brain, {
      title: "direct_manipulation_pocket_computer",
      content: "Shared mechanism for 2007 iPhone pocket computer",
      kind: "mechanism",
      domain: "hci",
    });
    await fixture.brain.digest({
      mode: "digest",
      session_id: "iphone-link",
      memory_ids: [phoneId, touchId, internetId],
      edges: [
        { source_id: phoneId, target_id: pocketComputerId, relation: "mechanism_bridge" },
        { source_id: touchId, target_id: pocketComputerId, relation: "mechanism_bridge" },
        { source_id: internetId, target_id: pocketComputerId, relation: "mechanism_bridge" },
      ],
    });

    const eyewearId = await saveMemory(fixture.brain, {
      title: "eyewear",
      content: "Smart glasses ancestry: eyewear optics frames",
      kind: "concept",
      domain: "optics",
    });
    const hudId = await saveMemory(fixture.brain, {
      title: "heads_up_display",
      content: "Smart glasses ancestry: heads up display aviation overlay",
      kind: "concept",
      domain: "aviation",
    });
    const voiceId = await saveMemory(fixture.brain, {
      title: "voice_ai",
      content: "Smart glasses ancestry: voice ai assistant",
      kind: "concept",
      domain: "ai",
    });
    const overlayId = await saveMemory(fixture.brain, {
      title: "hands_free_contextual_overlay",
      content: "Shared mechanism for smart glasses overlay",
      kind: "mechanism",
      domain: "wearables",
    });
    await fixture.brain.digest({
      mode: "digest",
      session_id: "glasses-link",
      memory_ids: [eyewearId, hudId, voiceId],
      edges: [
        { source_id: eyewearId, target_id: overlayId, relation: "mechanism_bridge" },
        { source_id: hudId, target_id: overlayId, relation: "mechanism_bridge" },
        { source_id: voiceId, target_id: overlayId, relation: "mechanism_bridge" },
      ],
    });

    const gameBoy = await fixture.brain.recall({
      query: "pocket calculator",
      session_id: "xd-gameboy",
      cross_domain: true,
    });
    const gameBoyIds = gameBoy.memories.map((memory) => memory.id);
    expect(gameBoyIds).toContain(calculatorId);
    expect(gameBoyIds).toContain(lcdId);
    expect(gameBoyIds).toContain(gamesId);
    expect(
      gameBoy.memories.some((memory) =>
        memory.bridges.some((bridge) => bridge.explanation.includes("low_power_portable_lcd") || bridge.via_title === "low_power_portable_lcd"),
      ),
    ).toBe(true);

    const iphone = await fixture.brain.recall({
      query: "mobile phone",
      session_id: "xd-iphone",
      cross_domain: true,
    });
    const iphoneIds = iphone.memories.map((memory) => memory.id);
    expect(iphoneIds).toContain(phoneId);
    expect(iphoneIds).toContain(pocketComputerId);
    expect(iphoneIds).toContain(touchId);
    expect(iphoneIds).toContain(internetId);

    const glasses = await fixture.brain.recall({
      query: "eyewear",
      session_id: "xd-glasses",
      cross_domain: true,
    });
    const glassesIds = glasses.memories.map((memory) => memory.id);
    expect(glassesIds).toContain(eyewearId);
    expect(glassesIds).toContain(overlayId);
    expect(glassesIds).toContain(hudId);
    expect(glassesIds).toContain(voiceId);
  });

  it("7b applies azure security policy to a data governance problem", async () => {
    fixture = await createBrainFixture();
    const azureId = await saveMemory(fixture.brain, {
      title: "azure_security_policy",
      content:
        "Declarative deny-by-default policy-as-code, continuous compliance, and auto-remediation.",
      kind: "mechanism",
      domain: "cloud_security",
    });
    const dataId = await saveMemory(fixture.brain, {
      title: "data_governance_policy",
      content:
        "data governance policy enforcing PII and access guardrails on data pipelines",
      kind: "concept",
      domain: "data_engineering",
    });
    const guardrailId = await saveMemory(fixture.brain, {
      title: "policy_as_code_guardrail",
      content: "Shared mechanism: policy as code guardrail",
      kind: "mechanism",
      domain: "governance",
    });
    await fixture.brain.digest({
      mode: "digest",
      session_id: "policy-link",
      memory_id: dataId,
      edges: [
        { target_id: guardrailId, relation: "mechanism_bridge" },
        { target_id: azureId, relation: "analogous_to", note: "Azure policy analogue" },
      ],
    });
    await fixture.brain.digest({
      mode: "digest",
      session_id: "policy-link-azure",
      memory_id: azureId,
      edges: [{ target_id: guardrailId, relation: "mechanism_bridge" }],
    });

    const recalled = await fixture.brain.recall({
      query: "data governance policy",
      session_id: "policy-recall",
      cross_domain: true,
    });
    const ids = recalled.memories.map((memory) => memory.id);
    expect(ids).toContain(dataId);
    expect(ids).toContain(azureId);

    const applied = await fixture.brain.digest({
      mode: "apply",
      session_id: "policy-apply",
      memory_id: azureId,
      applied_to_id: dataId,
      problem: "Enforce PII guardrails on data pipelines using deny-by-default policy-as-code",
    });
    expect(applied.memories[0]?.applied_count).toBe(1);
    expect(applied.edges.some((edge) => edge.relation === "applied_to")).toBe(true);
    const azure = await fixture.brain.getMemory(azureId);
    expect(azure?.applied_count).toBe(1);
  });

  it("7c synthesizes a fresh candidate idea and recalls its parent lineage", async () => {
    fixture = await createBrainFixture();
    const calculatorId = await saveMemory(fixture.brain, {
      title: "pocket_calculator",
      content: "ideaseed pocket calculator",
      kind: "concept",
      domain: "consumer_electronics",
    });
    const gamesId = await saveMemory(fixture.brain, {
      title: "handheld_games",
      content: "ideaseed handheld games",
      kind: "concept",
      domain: "gaming",
    });
    const lcdId = await saveMemory(fixture.brain, {
      title: "low_power_portable_lcd",
      content: "ideaseed low power portable lcd mechanism",
      kind: "mechanism",
      domain: "hardware",
    });
    await fixture.brain.digest({
      mode: "digest",
      session_id: "idea-link",
      memory_id: calculatorId,
      edges: [
        { target_id: lcdId, relation: "mechanism_bridge" },
        { target_id: gamesId, relation: "analogous_to" },
      ],
    });

    const mapped = await fixture.brain.recall({
      query: "ideaseed pocket calculator",
      session_id: "idea-recall-map",
      cross_domain: true,
    });
    expect(mapped.memories.length).toBeGreaterThan(1);

    const synthesized = await fixture.brain.digest({
      mode: "apply",
      session_id: "idea-apply",
      memory_id: lcdId,
      synthesize: {
        title: "classroom_gameboy",
        content:
          "A low-power classroom device that teaches arithmetic through handheld play.",
        summary: "Fresh idea combining calculator discipline with handheld games.",
        domain: "education",
        parent_ids: [calculatorId, gamesId, lcdId],
      },
    });
    expect(synthesized.synthesized?.kind).toBe("idea");
    expect(synthesized.synthesized?.status).toBe("candidate");
    expect(
      synthesized.edges.some(
        (edge) => edge.relation === "inspires" || edge.relation === "mechanism_bridge",
      ),
    ).toBe(true);

    const ideaId = synthesized.synthesized?.id;
    expect(ideaId).toBeTruthy();
    const recalled = await fixture.brain.recall({
      query: "classroom_gameboy",
      session_id: "idea-recall",
      cross_domain: true,
    });
    const idea = recalled.memories.find((memory) => memory.id === ideaId);
    expect(idea).toBeDefined();
    const lineage = await fixture.brain.getEdgesFor(ideaId!);
    const parentIds = lineage.map((edge) =>
      edge.source_id === ideaId ? edge.target_id : edge.source_id,
    );
    expect(parentIds).toContain(calculatorId);
    expect(parentIds).toContain(gamesId);
    expect(parentIds).toContain(lcdId);
  });
});
