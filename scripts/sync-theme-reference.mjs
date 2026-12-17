#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

const defaultGraphPath = path.resolve(
  repoRoot,
  "../ai-cart-dashboard/src/theme-builder/generated/schema-graph.generated.ts"
);
const graphPath = process.env.THEME_GRAPH_PATH
  ? path.resolve(process.env.THEME_GRAPH_PATH)
  : defaultGraphPath;

if (!fs.existsSync(graphPath)) {
  console.error(`Theme schema graph not found at: ${graphPath}`);
  process.exit(1);
}

const LAST_VERIFIED = process.env.DOCS_LAST_VERIFIED || "2026-12-17";

function extractThemeGraph(source) {
  const marker = "export const THEME_BUILDER_GRAPH: ThemeBuilderGraphData = ";
  const startIdx = source.indexOf(marker);
  if (startIdx === -1) {
    throw new Error("Could not find THEME_BUILDER_GRAPH declaration in schema-graph.generated.ts");
  }
  const jsonStart = source.indexOf("{", startIdx + marker.length);
  const endMarker = "\n} as const;";
  const endIdx = source.indexOf(endMarker, jsonStart);
  if (jsonStart === -1 || endIdx === -1) {
    throw new Error("Could not locate JSON bounds of THEME_BUILDER_GRAPH");
  }
  const rawJson = source.slice(jsonStart, endIdx + 2);
  return JSON.parse(rawJson);
}

function escapeCell(value) {
  return String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ")
    .trim();
}

function formatDefault(val) {
  if (val === undefined) return "—";
  if (val === null) return "`null`";
  if (typeof val === "string") {
    return val === "" ? '`""`' : `\`${escapeCell(val)}\``;
  }
  return `\`${escapeCell(JSON.stringify(val))}\``;
}

function formatConstraints(setting) {
  const parts = [];
  if (setting.min !== undefined || setting.max !== undefined || setting.step !== undefined) {
    const min = setting.min ?? "?";
    const max = setting.max ?? "?";
    const step = setting.step ?? 1;
    const unit = setting.unit ? ` ${setting.unit}` : "";
    parts.push(`min=${min}, max=${max}, step=${step}${unit}`);
  }
  if (Array.isArray(setting.options) && setting.options.length > 0) {
    const vals = setting.options.map((o) => `\`${escapeCell(o.value)}\``).join(", ");
    parts.push(`options: ${vals}`);
  }
  if (setting.content) {
    parts.push(`heading: "${escapeCell(setting.content)}"`);
  }
  return parts.length > 0 ? parts.join(" · ") : "—";
}

function renderSettingsTable(settings) {
  if (!Array.isArray(settings) || settings.length === 0) {
    return "_No configurable settings._\n";
  }
  const lines = [
    "| Setting ID | Label | Type | Default | Constraints / Options |",
    "| :--- | :--- | :--- | :--- | :--- |",
  ];
  for (const s of settings) {
    lines.push(
      `| \`${escapeCell(s.id)}\` | ${escapeCell(s.label || s.content || s.id)} | \`${escapeCell(s.type)}\` | ${formatDefault(s.default)} | ${formatConstraints(s)} |`
    );
  }
  return `${lines.join("\n")}\n`;
}

function renderAllowedBlocks(allowedBlocks) {
  if (!Array.isArray(allowedBlocks) || allowedBlocks.length === 0) {
    return "None";
  }
  return allowedBlocks
    .map((b) => (b.limit !== undefined ? `\`${b.type}\` (max ${b.limit})` : `\`${b.type}\``))
    .join(", ");
}

function renderSectionEntry(sec) {
  const flags = [];
  if (sec.locked) flags.push("`locked: true` (non-hideable, non-deletable)");
  if (sec.singleton) flags.push("`singleton: true`");
  if (sec.requiredApp) flags.push(`\`requiredApp: "${sec.requiredApp}"\``);

  const lines = [
    `### ${escapeCell(sec.name)} (\`${sec.type}\`)`,
    "",
    `- **Groups**: ${(sec.groups || []).map((g) => `\`${g}\``).join(", ") || "—"}`,
    `- **Page Types**: ${(sec.pageTypes || []).map((p) => `\`${p}\``).join(", ") || "all"}`,
    `- **Flags**: ${flags.length > 0 ? flags.join(" · ") : "standard"}`,
    `- **Allowed Child Blocks**: ${renderAllowedBlocks(sec.allowedBlocks)}`,
    `- **Default Presets**: ${Array.isArray(sec.presets) && sec.presets.length > 0 ? sec.presets.map((p) => `\`${p}\``).join(", ") : "None"}`,
    "",
    renderSettingsTable(sec.settings),
  ];
  return lines.join("\n");
}

function renderBlockEntry(blk) {
  const lines = [
    `### ${escapeCell(blk.name)} (\`${blk.type}\`)`,
    "",
    `- **Required App**: ${blk.requiredApp ? `\`${blk.requiredApp}\`` : "None (core)"}`,
    `- **Allowed Nested Blocks**: ${renderAllowedBlocks(blk.allowedBlocks)}`,
    "",
    renderSettingsTable(blk.settings),
  ];
  return lines.join("\n");
}

const rawSource = fs.readFileSync(graphPath, "utf8");
const graph = extractThemeGraph(rawSource);

const allSections = Object.values(graph.sections || {});
const headerSections = (graph.headerSectionTypes || [])
  .map((t) => graph.sections[t])
  .filter(Boolean);
const templateSections = (graph.templateSectionTypes || [])
  .map((t) => graph.sections[t])
  .filter(Boolean);
const footerSections = (graph.footerSectionTypes || [])
  .map((t) => graph.sections[t])
  .filter(Boolean);

const allBlocks = Object.values(graph.blocks || {}).sort((a, b) =>
  a.type.localeCompare(b.type)
);

const sectionsMd = `---
id: theme-sections-reference
title: Theme Builder Sections Reference
category: 03-theme-builder
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/themes
  - /store/[shopId]/theme-editor
storefront_routes:
  - /[locale]
summary: Exact generated reference of all ${allSections.length} Theme Builder sections across Header (${headerSections.length}), Template (${templateSections.length}), and Footer (${footerSections.length}) groups including settings, ranges, page eligibility, and allowed blocks.
keywords:
  - theme builder
  - sections
  - schema graph
  - header sections
  - template sections
  - footer sections
  - locked sections
  - singleton
last_verified: "${LAST_VERIFIED}"
---

# Theme Builder Sections Reference

> Auto-generated by \`scripts/sync-theme-reference.mjs\` directly from \`ai-cart-dashboard/src/theme-builder/generated/schema-graph.generated.ts\`. Total sections: **${allSections.length}** (${headerSections.length} Header, ${templateSections.length} Template, ${footerSections.length} Footer).

## Overview

Every section in Hivezar's Storefront Theme Engine belongs to one or more structural groups (\`header\`, \`template\`, \`footer\`), declares eligible page templates (\`pageTypes\`), specifies allowed direct child blocks with optional occurrence caps, and exposes typed settings validated by Zod and Backend DTO checks.

## Header Sections (${headerSections.length})

${headerSections.map(renderSectionEntry).join("\n")}

## Template Sections (${templateSections.length})

${templateSections.map(renderSectionEntry).join("\n")}

## Footer Sections (${footerSections.length})

${footerSections.map(renderSectionEntry).join("\n")}
`;

const blocksMd = `---
id: theme-blocks-reference
title: Theme Builder Blocks Reference
category: 03-theme-builder
audience:
  - merchant
  - ai-agent
  - support-chatbot
  - developer
dashboard_routes:
  - /store/[shopId]/theme-editor
storefront_routes:
  - /[locale]
summary: Exact generated reference of all ${allBlocks.length} Theme Builder reusable blocks, app-gated blocks, nested container hierarchies, and typed setting contracts.
keywords:
  - theme builder
  - blocks
  - primitive blocks
  - reusable blocks
  - pdp blocks
  - settings
last_verified: "${LAST_VERIFIED}"
---

# Theme Builder Blocks Reference

> Auto-generated by \`scripts/sync-theme-reference.mjs\` directly from \`ai-cart-dashboard/src/theme-builder/generated/schema-graph.generated.ts\`. Total blocks: **${allBlocks.length}**.

## Overview

Blocks live inside compatible sections (or nested inside Level-1 container blocks such as \`_div_container\`, \`_card_box\`, \`_flex_group\`, \`_grid_layout\`, \`_tabs_container\`, and \`_tab_panel\`). App-gated blocks declare \`requiredApp\` and are only active when the corresponding app is enabled on the shop.

## Core & Structural Blocks

${allBlocks.filter((b) => !b.requiredApp).map(renderBlockEntry).join("\n")}

## App-Gated & Extension Blocks

${
  allBlocks.some((b) => b.requiredApp)
    ? allBlocks.filter((b) => b.requiredApp).map(renderBlockEntry).join("\n")
    : "_No app-gated blocks currently declared in schema-graph._\n"
}
`;

const outDir = path.join(repoRoot, "docs/03-theme-builder");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "sections-reference.md"), sectionsMd, "utf8");
fs.writeFileSync(path.join(outDir, "blocks-reference.md"), blocksMd, "utf8");

console.log(
  `Synced Theme Builder reference: ${allSections.length} sections (${headerSections.length} header, ${templateSections.length} template, ${footerSections.length} footer) and ${allBlocks.length} blocks.`
);
