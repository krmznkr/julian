import { Layer } from "effect";
import { Component, Head } from "effect/ui";
import { Html } from "effect/ui/html";
import { init, update, type Result } from "./app";
import { commandLayers } from "./commands";
import { Message, Model } from "./model";
import { browserPortsLayer, pageEventsLayer } from "./services";
import { subscriptions } from "./subscriptions";
import { title, view } from "./view";

// The whole year view is one component: the transitions in `app.ts` stay plain
// functions of the Model, and this turns each result into an Effect UI step.
export const JulianNoDeps = Html.component({ name: "Julian", model: Model, message: Message }).make(
  {
    init: ($) => {
      const result: Result = init();
      return $.set(result.model).run(...(result.commands ?? []));
    },
    update: ($, message) => {
      const result = update($.model, message);
      return $.set(result.model).run(...(result.commands ?? []));
    },
    subscriptions,
    head: ({ model }) => [Head.title(title(model))],
    view,
  },
);

const appLayer = Layer.mergeAll(...commandLayers, pageEventsLayer).pipe(
  Layer.provide(browserPortsLayer),
);

export const Julian = JulianNoDeps.pipe(Component.provide(appLayer));
