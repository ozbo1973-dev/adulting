import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Field } from "./field";

/** The `for` of each label and the `id` of each control in `html`, in order. */
function wiring(html: string) {
  return {
    labels: [...html.matchAll(/<label[^>]* for="([^"]+)"/g)].map((match) => match[1]),
    controls: [...html.matchAll(/<(?:input|select)[^>]* id="([^"]+)"/g)].map((match) => match[1]),
  };
}

describe("Field", () => {
  it("labels its control", () => {
    const html = renderToStaticMarkup(
      <Field label="Amount">
        <input name="amount" />
      </Field>,
    );

    const { labels, controls } = wiring(html);
    expect(labels).toHaveLength(1);
    expect(controls).toEqual(labels);
    expect(html).toContain(">Amount</label>");
  });

  it("gives each field on the page its own id, so two forms' labels stay apart", () => {
    const html = renderToStaticMarkup(
      <>
        <Field label="Date">
          <input name="date" />
        </Field>
        <Field label="Date">
          <select name="date" />
        </Field>
      </>,
    );

    const { labels, controls } = wiring(html);
    expect(controls).toEqual(labels);
    expect(new Set(controls).size).toBe(2);
  });

  it("places the field with its className", () => {
    const html = renderToStaticMarkup(
      <Field label="Description" className="sm:col-span-2">
        <input name="description" />
      </Field>,
    );

    expect(html).toMatch(/^<div class="flex flex-col gap-1 sm:col-span-2">/);
  });
});
