import type { IconNode } from "lucide";
import type { Builder } from "./html";

const shapes = ["path", "circle", "rect", "line", "ellipse", "polyline", "polygon"] as const;
type Shape = (typeof shapes)[number];
const isShape = (tag: string): tag is Shape => (shapes as readonly string[]).includes(tag);

// Renders a Lucide icon with the same defaults lucide-react used.
export const icon = (h: Builder, node: IconNode, className = "size-4", strokeWidth = 2) =>
  h.svg
    .attrs({
      "aria-hidden": "true",
      class: `lucide ${className}`,
      xmlns: "http://www.w3.org/2000/svg",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": String(strokeWidth),
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
    })
    .children(
      node.flatMap(([tag, attributes]) =>
        isShape(tag)
          ? [
              h[tag].attrs(
                Object.fromEntries(
                  Object.entries(attributes).map(([key, value]) => [key, String(value)]),
                ),
              ),
            ]
          : [],
      ),
    );
