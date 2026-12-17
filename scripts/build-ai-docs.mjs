#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const docsRoot = path.join(repoRoot, "docs");
const isCheckMode = process.argv.includes("--check");

const BASE_URL = (
  process.env.DOCS_BASE_URL ||
  "https://raw.githubusercontent.com/rakibhoossain/ai-cart-docs/main"
).replace(/\/+$/, "");

const CATEGORY_ORDER = [
  { id: "01-platform", title: "Platform, Tenancy, Domains & Billing" },
  { id: "02-catalog", title: "Catalog, Inventory, Digital Goods & Pre-Orders" },
  { id: "03-theme-builder", title: "Theme Builder v8, Sections, Copilot & Storefront" },
  { id: "04-checkout-payments", title: "Cart, Checkout, Payments, Gift Cards, Markets & Tax" },
  { id: "05-orders-marketing", title: "Orders, Draft Orders, Couriers, Returns & Automations" },
  { id: "06-apps-developers", title: "Apps Marketplace, First-Party Apps, Webhooks & API Keys" },
  { id: "07-ai-support-guide", title: "AI Agent & Support Chatbot Integration" },
];

const FAKE_PII_PATTERNS = [
  /john@example\.com/i,
  /\bjohn doe\b/i,
  /\bjane doe\b/i,
  /\bmax mustermann\b/i,
  /\+15551234567/,
  /\b123 main st(?:reet)?\b/i,
];

function walkMarkdownFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name)
  );
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkMarkdownFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      files.push(fullPath);
    }
  }
  return files;
}

function unquote(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseFrontmatter(raw, relPath) {
  if (!raw.startsWith("---\n")) {
    throw new Error(`${relPath}: missing YAML frontmatter block at start of file`);
  }
  const endIdx = raw.indexOf("\n---\n", 4);
  if (endIdx === -1) {
    throw new Error(`${relPath}: unterminated YAML frontmatter block`);
  }
  const yamlText = raw.slice(4, endIdx);
  const body = raw.slice(endIdx + 5);

  const meta = {};
  let currentArrayKey = null;

  for (const line of yamlText.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    const listMatch = line.match(/^\s*-\s+(.*)$/);
    if (listMatch) {
      if (!currentArrayKey) {
        throw new Error(`${relPath}: unexpected YAML list item without key: ${line}`);
      }
      meta[currentArrayKey].push(unquote(listMatch[1]));
      continue;
    }

    const kvMatch = line.match(/^([a-zA-Z0-9_]+):\s*(.*)$/);
    if (!kvMatch) {
      throw new Error(`${relPath}: invalid frontmatter line: ${line}`);
    }
    const [, key, rawVal] = kvMatch;
    if (rawVal === "") {
      meta[key] = [];
      currentArrayKey = key;
    } else if (rawVal.startsWith("[") && rawVal.endsWith("]")) {
      currentArrayKey = null;
      const inner = rawVal.slice(1, -1).trim();
      meta[key] = inner ? inner.split(",").map((v) => unquote(v)) : [];
    } else {
      currentArrayKey = null;
      meta[key] = unquote(rawVal);
    }
  }

  return { meta, body };
}

function validateDoc(doc, seenIds) {
  const { relPath, meta, body, raw } = doc;
  const requiredStrings = ["id", "title", "category", "summary", "last_verified"];
  for (const field of requiredStrings) {
    if (typeof meta[field] !== "string" || !meta[field].trim()) {
      throw new Error(`${relPath}: missing required frontmatter string "${field}"`);
    }
  }

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(meta.id)) {
    throw new Error(`${relPath}: frontmatter "id" must be kebab-case (got "${meta.id}")`);
  }
  if (seenIds.has(meta.id)) {
    throw new Error(`${relPath}: duplicate frontmatter id "${meta.id}" (already used by ${seenIds.get(meta.id)})`);
  }
  seenIds.set(meta.id, relPath);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.last_verified)) {
    throw new Error(`${relPath}: "last_verified" must be YYYY-MM-DD (got "${meta.last_verified}")`);
  }

  for (const arrField of ["audience", "keywords"]) {
    if (!Array.isArray(meta[arrField]) || meta[arrField].length === 0) {
      throw new Error(`${relPath}: "${arrField}" must be a non-empty list`);
    }
  }

  for (const pattern of FAKE_PII_PATTERNS) {
    if (pattern.test(raw)) {
      throw new Error(`${relPath}: contains disallowed fake PII matching ${pattern}`);
    }
  }

  // Validate relative markdown links
  const linkRegex = /\[[^\]]+\]\(([^)#?\s]+\.md)(?:#[^)]+)?\)/g;
  for (const match of body.matchAll(linkRegex)) {
    const target = match[1];
    if (target.startsWith("http://") || target.startsWith("https://")) continue;
    const resolved = path.resolve(path.dirname(doc.fullPath), target);
    if (!fs.existsSync(resolved)) {
      throw new Error(`${relPath}: broken relative link "${target}"`);
    }
  }
}

function splitParagraphBlocks(text, maxChars) {
  const blocks = text.trim().split(/\n{2,}/);
  const parts = [];
  let current = "";
  for (const block of blocks) {
    if (current && current.length + block.length + 2 > maxChars) {
      parts.push(current.trim());
      current = block;
    } else {
      current = current ? `${current}\n\n${block}` : block;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function chunkDocument(doc) {
  const lines = doc.body.trim().split(/\r?\n/);
  const sections = [];
  let currentH2 = doc.meta.title;
  let currentSub = null;
  let buffer = [];

  const flush = () => {
    const text = buffer.join("\n").trim();
    if (!text) return;
    const heading = currentSub ? `${currentH2} > ${currentSub}` : currentH2;
    sections.push({ heading, text });
    buffer = [];
  };

  for (const line of lines) {
    if (line.startsWith("## ")) {
      flush();
      currentH2 = line.slice(3).trim();
      currentSub = null;
      buffer.push(line);
    } else if (line.startsWith("### ")) {
      const candidateSub = line.slice(4).trim();
      // Keep smaller subsections grouped unless existing buffer is already sizable
      const currentLength = buffer.join("\n").length;
      if (currentLength > 900) {
        flush();
        currentSub = candidateSub;
      } else if (!currentSub) {
        currentSub = candidateSub;
      }
      buffer.push(line);
    } else {
      buffer.push(line);
    }
  }
  flush();

  const TARGET_MAX_CHARS = 2600;
  const chunks = [];
  let idx = 0;

  for (const sec of sections) {
    const pieces =
      sec.text.length > TARGET_MAX_CHARS
        ? splitParagraphBlocks(sec.text, TARGET_MAX_CHARS)
        : [sec.text];

    for (let p = 0; p < pieces.length; p++) {
      idx += 1;
      const content = pieces[p];
      const heading =
        pieces.length > 1 ? `${sec.heading} (Part ${p + 1}/${pieces.length})` : sec.heading;
      const hash = crypto.createHash("sha256").update(content).digest("hex").slice(0, 16);
      chunks.push({
        chunk_id: `${doc.meta.id}#${String(idx).padStart(3, "0")}`,
        doc_id: doc.meta.id,
        title: doc.meta.title,
        section_heading: heading,
        category: doc.meta.category,
        audience: doc.meta.audience,
        dashboard_routes: doc.meta.dashboard_routes || [],
        storefront_routes: doc.meta.storefront_routes || [],
        keywords: doc.meta.keywords,
        source_url: `${BASE_URL}/${doc.relPath}`,
        content_hash: hash,
        token_estimate: Math.ceil(content.length / 4),
        content,
      });
    }
  }
  return chunks;
}

function buildLlmsTxt(docs) {
  const byCategory = new Map();
  for (const doc of docs) {
    const cat = doc.meta.category;
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(doc);
  }

  const lines = [
    "# Hivezar (AI Cart)",
    "",
    "> Multi-tenant global e-commerce SaaS platform spanning Quarkus 4 (`ai-cart-api`), Next.js 16 Dashboard (`ai-cart-dashboard`), Next.js 16 Storefront (`ai-cart`), Go Tax Engine (`ai-cart-tax-service`), Go Subscriptions (`ai-cart-subscription`), and Go Media Processor (`ai-cart-media-process`).",
    "",
    "All monetary calculations use integer cents without implicit `\"USD\"` currency fallbacks, shop data is isolated via PostgreSQL Row-Level Security (`NOBYPASSRLS`), and storefront design/layout is powered by a 5-layer Theme Engine (`schema_version = 8`).",
    "",
    "## AI-Ready Bundles",
    "",
    `- [Full Documentation Bundle (Single File)](${BASE_URL}/llms-full.txt): Complete merged knowledge base across all domains for 1-URL AI agent context.`,
    `- [Theme Builder & Storefront Specialist Bundle](${BASE_URL}/llms-theme-builder.txt): Focused bundle covering the 5-layer Theme Engine, 63 sections, 56 blocks, 16 setting types, Copilot v2, SEO/JSON-LD, and RTL.`,
    `- [RAG Chunks (JSONL)](${BASE_URL}/rag/chunks.jsonl): Pre-split semantic chunks (~500-800 tokens each) with metadata for vector databases and merchant support chatbots.`,
    `- [RAG Manifest (JSON)](${BASE_URL}/rag/manifest.json): Document inventory, hashes, and chunk counts for incremental RAG syncing.`,
    "",
  ];

  for (const cat of CATEGORY_ORDER) {
    const catDocs = byCategory.get(cat.id) || [];
    if (catDocs.length === 0) continue;
    lines.push(`## ${cat.title}`);
    lines.push("");
    for (const doc of catDocs) {
      lines.push(`- [${doc.meta.title}](${BASE_URL}/${doc.relPath}): ${doc.meta.summary}`);
    }
    lines.push("");
  }

  return `${lines.join("\n").trim()}\n`;
}

function buildConcatBundle(title, description, docs) {
  const header = [
    `# ${title}`,
    "",
    `> ${description}`,
    `> Source Index: ${BASE_URL}/llms.txt`,
    `> Document Count: ${docs.length}`,
    "",
    "---",
    "",
  ].join("\n");

  const body = docs
    .map((doc) => {
      return [
        `<!-- BEGIN DOC: ${doc.meta.id} | SOURCE: ${BASE_URL}/${doc.relPath} | CATEGORY: ${doc.meta.category} -->`,
        "",
        doc.body.trim(),
        "",
        `<!-- END DOC: ${doc.meta.id} -->`,
      ].join("\n");
    })
    .join("\n\n---\n\n");

  return `${header}${body}\n`;
}

function syncOrCheckFile(targetPath, nextContent) {
  const rel = path.relative(repoRoot, targetPath).split(path.sep).join("/");
  if (isCheckMode) {
    if (!fs.existsSync(targetPath)) {
      throw new Error(`Missing generated output: ${rel} (run "npm run build")`);
    }
    const existing = fs.readFileSync(targetPath, "utf8");
    if (existing !== nextContent) {
      throw new Error(`Generated output out of date: ${rel} (run "npm run build")`);
    }
    return;
  }
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, nextContent, "utf8");
}

function main() {
  const files = walkMarkdownFiles(docsRoot);
  if (files.length === 0) {
    throw new Error(`No markdown docs found under ${docsRoot}`);
  }

  const seenIds = new Map();
  const docs = files.map((fullPath) => {
    const raw = fs.readFileSync(fullPath, "utf8");
    const relPath = path.relative(repoRoot, fullPath).split(path.sep).join("/");
    const { meta, body } = parseFrontmatter(raw, relPath);
    const doc = { fullPath, relPath, raw, meta, body };
    validateDoc(doc, seenIds);
    return doc;
  });

  const themeDocs = docs.filter(
    (d) => d.meta.category === "03-theme-builder" || d.meta.id === "platform-overview"
  );

  const allChunks = docs.flatMap(chunkDocument);
  const chunksJsonl = `${allChunks.map((c) => JSON.stringify(c)).join("\n")}\n`;

  const manifest = {
    schema_version: 1,
    base_url: BASE_URL,
    doc_count: docs.length,
    chunk_count: allChunks.length,
    total_chars: allChunks.reduce((sum, c) => sum + c.content.length, 0),
    documents: docs.map((d) => ({
      id: d.meta.id,
      title: d.meta.title,
      category: d.meta.category,
      path: d.relPath,
      source_url: `${BASE_URL}/${d.relPath}`,
      last_verified: d.meta.last_verified,
      content_hash: crypto.createHash("sha256").update(d.raw).digest("hex").slice(0, 16),
      chunk_count: allChunks.filter((c) => c.doc_id === d.meta.id).length,
    })),
  };

  syncOrCheckFile(path.join(repoRoot, "llms.txt"), buildLlmsTxt(docs));
  syncOrCheckFile(
    path.join(repoRoot, "llms-full.txt"),
    buildConcatBundle(
      "Hivezar (AI Cart) Complete Documentation Corpus",
      "Full verified merchant, architecture, API, and troubleshooting corpus for AI agents.",
      docs
    )
  );
  syncOrCheckFile(
    path.join(repoRoot, "llms-theme-builder.txt"),
    buildConcatBundle(
      "Hivezar Theme Builder v8 & Storefront Specialist Bundle",
      "Complete reference for Theme Builder 5-layer architecture, 60 sections, 53 blocks, 16 setting types, Copilot v2, SEO, and RTL.",
      themeDocs
    )
  );
  syncOrCheckFile(path.join(repoRoot, "rag/chunks.jsonl"), chunksJsonl);
  syncOrCheckFile(
    path.join(repoRoot, "rag/manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`
  );

  console.log(
    `${isCheckMode ? "Validated" : "Built"} ${docs.length} docs -> ${allChunks.length} RAG chunks (${manifest.total_chars} chars) cleanly.`
  );
}

try {
  main();
} catch (err) {
  console.error(`ERROR: ${err.message}`);
  process.exit(1);
}
