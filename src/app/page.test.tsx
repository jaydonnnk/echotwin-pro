import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Home from "./page";

const html = renderToStaticMarkup(<Home />);

describe("home page", () => {
  it("shows the five steps of the flow", () => {
    expect(html.match(/<li>/g)).toHaveLength(5);
  });

  it("hides the decorative echoes from screen readers", () => {
    const copies = html.match(/Open your books to page nine\./g) ?? [];
    const hidden = html.match(/aria-hidden="true"/g) ?? [];
    expect(copies.length - hidden.length).toBe(2);
  });

  it("describes reverb as modeled, against the target", () => {
    expect(html).toContain("modeled reverb vs 0.6 s target");
  });

  it("makes no compliance or medical claim", () => {
    expect(html).not.toMatch(/ANSI|S12\.60|complian|certif|ADHD|hearing loss/i);
  });
});
