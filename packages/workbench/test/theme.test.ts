import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { patchJsx } from "../src/adapters/react-jsx/patch";
import { loadProjectTheme, parseThemeCss } from "../src/styling/tailwind/theme";
import { fixture } from "./helpers";

const THEME_CSS = `@import "tailwindcss";

@theme {
  --font-display: "Example Display", serif;
  --text-body: 15px;
  --text-body--line-height: 1.5;
  --text-meta: 12px;
  --color-ink: #23211d;
  --color-ink-soft: #6b665c;
  --color-paper: #f4f1ea;
  --color-red: #c8402d;
  --radius-card: 14px;
}

.not-theme { --text-ignored: 1px; }
`;

describe("theme parsing", () => {
  test("reads custom names per scale and skips sub-properties", () => {
    expect(parseThemeCss(THEME_CSS)).toEqual({
      font: ["display"],
      text: ["body", "meta"],
      color: ["ink", "ink-soft", "paper", "red"],
      radius: ["card"],
    });
  });

  test("finds @theme stylesheets under the project, skipping node_modules", () => {
    const root = mkdtempSync(path.join(tmpdir(), "wb-theme-"));
    mkdirSync(path.join(root, "src/styles"), { recursive: true });
    mkdirSync(path.join(root, "node_modules/pkg"), { recursive: true });
    writeFileSync(path.join(root, "src/styles/theme.css"), THEME_CSS);
    writeFileSync(path.join(root, "node_modules/pkg/x.css"), "@theme { --color-vendor: red; }");
    const { theme, files } = loadProjectTheme(root);
    expect(files).toEqual([path.join("src", "styles", "theme.css")]);
    expect(theme.color).not.toContain("vendor");
  });
});

describe("theme-aware class edits", () => {
  const card = fixture("Card.tsx");
  const op = { op: "setClasses" as const, id: "r0.1.0", add: ["text-ink-soft"] };

  test("without the theme, a color change also wipes a custom font size (the bug)", () => {
    const { source } = patchJsx(card, "Card.tsx", [op]);
    expect(source).toContain(`<p className="text-ink-soft">`);
  });

  test("with the theme, only the color is replaced", () => {
    const { source } = patchJsx(card, "Card.tsx", [op], { theme: parseThemeCss(THEME_CSS) });
    expect(source).toContain(`<p className="text-body text-ink-soft">`);
  });

  test("a custom size still replaces a custom size", () => {
    const { source } = patchJsx(card, "Card.tsx", [{ op: "setClasses", id: "r0.1.0", add: ["text-meta"] }], {
      theme: parseThemeCss(THEME_CSS),
    });
    expect(source).toContain(`<p className="text-meta text-ink">`);
  });
});
