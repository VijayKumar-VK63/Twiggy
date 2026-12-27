import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, Script } from "node:vm";
import { describe, expect, it } from "vitest";

const here = dirname(fileURLToPath(import.meta.url));
const htmlSource = readFileSync(resolve(here, "../public/genie/index.html"), "utf8");
const appSource = readFileSync(resolve(here, "../public/genie/app.js"), "utf8");
const cssSource = readFileSync(resolve(here, "../public/genie/style.css"), "utf8");

type Listener = (event: Record<string, unknown>) => unknown;

function attrMap(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  const pattern = /([^\s=/]+)(?:\s*=\s*"([^"]*)")?/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    result[match[1]] = match[2] ?? "";
  }
  return result;
}

function makeClassList(element: FakeElement) {
  const tokens = () =>
    element.className
      .split(/\s+/)
      .map((item) => item.trim())
      .filter(Boolean);
  return {
    contains(name: string) {
      return tokens().includes(name);
    },
    add(...names: string[]) {
      const set = new Set(tokens());
      for (const name of names) set.add(name);
      element.className = [...set].join(" ");
    },
    remove(...names: string[]) {
      const remove = new Set(names);
      element.className = tokens()
        .filter((name) => !remove.has(name))
        .join(" ");
    },
    toggle(name: string, force?: boolean) {
      const has = tokens().includes(name);
      const shouldHave = force === undefined ? !has : Boolean(force);
      if (shouldHave && !has) this.add(name);
      if (!shouldHave && has) this.remove(name);
      return shouldHave;
    },
  };
}

function matchesSelector(element: FakeElement, selector: string): boolean {
  const raw = selector.trim();
  if (raw === "*") return true;
  if (raw.startsWith(".")) {
    return element.classList.contains(raw.slice(1));
  }
  const dataMatch = /^\[data-([a-z-]+)(?:="([^"]*)")?\]$/.exec(raw);
  if (dataMatch) {
    const key = dataMatch[1].replace(/-([a-z])/g, (_, char: string) =>
      char.toUpperCase(),
    );
    const actual = element.dataset[key];
    if (dataMatch[2] === undefined) return actual !== undefined;
    return String(actual) === dataMatch[2];
  }
  let rest = raw;
  const checked = rest.includes(":checked");
  rest = rest.replace(":checked", "");
  const tagMatch = /^([a-zA-Z][\w-]*)/.exec(rest);
  if (tagMatch) {
    if (element.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) {
      return false;
    }
    rest = rest.slice(tagMatch[0].length);
  }
  const attributePattern = /\[([a-zA-Z-]+)(?:="([^"]*)")?\]/g;
  let attribute: RegExpExecArray | null;
  while ((attribute = attributePattern.exec(rest)) !== null) {
    const name = attribute[1];
    const expected = attribute[2];
    let actual: unknown;
    if (name === "type") actual = element.type;
    else if (name === "name") actual = element.name;
    else if (name === "value") actual = element.value;
    else if (name === "checked") actual = element.checked ? "" : undefined;
    else actual = element.getAttribute(name);
    if (expected === undefined) {
      if (actual === undefined || actual === null || actual === "") {
        return false;
      }
    } else if (String(actual ?? "") !== expected) {
      return false;
    }
  }
  if (checked && !element.checked) return false;
  return true;
}

class FakeElement {
  tagName: string;
  ownerDocument: FakeDocument;
  id = "";
  textContent = "";
  hidden = false;
  disabled = false;
  value = "";
  type = "";
  name = "";
  title = "";
  open = false;
  scrollTop = 0;
  scrollHeight = 0;
  children: FakeElement[] = [];
  parentNode: FakeElement | null = null;
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  attributes = new Map<string, string>();
  listeners = new Map<string, Listener[]>();
  classList: ReturnType<typeof makeClassList>;
  focused = false;
  scrolled = 0;
  scrollOptions: Array<Record<string, unknown>> = [];
  private _checked = false;
  private _className = "";

  constructor(
    tagName: string,
    attrs: Record<string, string>,
    ownerDocument: FakeDocument,
  ) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.classList = makeClassList(this);
    for (const [key, value] of Object.entries(attrs)) {
      this.attributes.set(key, value);
    }
    this.id = attrs.id ?? "";
    this.type = attrs.type ?? "";
    this.name = attrs.name ?? "";
    this.value = attrs.value ?? "";
    this.hidden = Object.prototype.hasOwnProperty.call(attrs, "hidden");
    this._className = attrs.class ?? "";
    if (Object.prototype.hasOwnProperty.call(attrs, "checked")) {
      this._checked = true;
    }
  }

  get className(): string {
    return this._className;
  }

  set className(value: string) {
    this._className = value;
  }

  get checked(): boolean {
    return this._checked;
  }

  set checked(value: boolean) {
    this._checked = Boolean(value);
    if (this._checked && this.type === "radio" && this.name && this.parentNode) {
      const peers = this.parentNode.querySelectorAll(
        `input[name="${this.name}"]`,
      );
      for (const peer of peers) {
        if (peer !== this) peer._checked = false;
      }
    }
  }

  get childElementCount(): number {
    return this.children.length;
  }

  get isConnected(): boolean {
    return true;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
    if (name === "id") this.id = String(value);
    if (name === "class") this._className = String(value);
  }

  getAttribute(name: string): string | null {
    if (name === "id") return this.id;
    if (name === "class") return this._className;
    return this.attributes.has(name) ? this.attributes.get(name)! : null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) {
      if (node) {
        node.parentNode = this;
        this.children.push(node);
      }
    }
  }

  replaceChildren(...nodes: FakeElement[]): void {
    for (const child of this.children) {
      child.parentNode = null;
    }
    this.children = [];
    this.append(...nodes);
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((item) => item !== listener),
    );
  }

  async dispatch(
    type: string,
    event: Record<string, unknown> = {},
  ): Promise<unknown[]> {
    const payload: Record<string, unknown> = {
      preventDefault() {},
      stopPropagation() {},
      ...event,
    };
    const results: unknown[] = [];
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      results.push(listener(payload));
    }
    return Promise.all(results);
  }

  async click(): Promise<unknown[]> {
    return this.dispatch("click");
  }

  async requestSubmit(): Promise<unknown[]> {
    return this.dispatch("submit");
  }

  focus(): void {
    this.focused = true;
    this.ownerDocument.activeElement = this;
  }

  scrollIntoView(options: Record<string, unknown> = {}): void {
    this.scrolled += 1;
    this.scrollOptions.push(options);
  }

  querySelectorAll(selector: string): FakeElement[] {
    const results: FakeElement[] = [];
    const visit = (node: FakeElement) => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) {
          results.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return results;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

class FakeDocument {
  ids = new Map<string, FakeElement>();
  extras: FakeElement[] = [];
  body: FakeElement;
  activeElement: FakeElement | null = null;
  listeners = new Map<string, Listener[]>();

  constructor(html: string) {
    this.body = new FakeElement("body", {}, this);
    const pattern = /<([a-zA-Z][\w-]*)([^>]*)>/g;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(html)) !== null) {
      const attrs = attrMap(match[2]);
      if (!attrs.id) continue;
      const element = new FakeElement(match[1], attrs, this);
      this.ids.set(attrs.id, element);
    }
  }

  getElementById(id: string): FakeElement | null {
    return this.ids.get(id) ?? null;
  }

  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName, {}, this);
  }

  registerExtra(element: FakeElement): FakeElement {
    this.extras.push(element);
    return element;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const pool = [...this.ids.values(), ...this.extras];
    return pool.filter((element) => matchesSelector(element, selector));
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  addEventListener(type: string, listener: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }
}

type StubDish = {
  id: string;
  name: string;
  diet: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
  spiceLevel: number;
};

type StubRestaurant = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  priceBand: number;
  isOpen: boolean;
  distanceKm: number;
  etaMinutes: number;
  dishes: StubDish[];
};

function response(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "content-type" ? "application/json" : null,
    },
    json: async () => body,
  };
}

function sseResponse(events: Array<Record<string, unknown> | string>) {
  const body = events
    .map((event) =>
      `data: ${typeof event === "string" ? event : JSON.stringify(event)}\n\n`,
    )
    .join("");
  return {
    ok: true,
    status: 200,
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "content-type" ? "text/event-stream" : null,
    },
    body: null,
    text: async () => body,
    json: async () => null,
  };
}

function baseRestaurants(): StubRestaurant[] {
  return [
    {
      id: "r1",
      name: "Green Leaf Kitchen",
      city: "Bengaluru",
      cuisine: "South Indian",
      description: "Fresh vegetarian plates and bowls.",
      rating: 4.5,
      priceBand: 2,
      isOpen: true,
      distanceKm: 2.1,
      etaMinutes: 42,
      dishes: [
        {
          id: "d1",
          name: "Idli Bowl",
          diet: "veg",
          jainFriendly: true,
          allergens: ["dairy"],
          price: 120,
          prepMinutes: 10,
          rating: 4.4,
          spiceLevel: 1,
        },
        {
          id: "d2",
          name: "Veg Thali",
          diet: "veg",
          jainFriendly: false,
          allergens: [],
          price: 220,
          prepMinutes: 18,
          rating: 4.6,
          spiceLevel: 2,
        },
        {
          id: "d3",
          name: "Chicken Curry",
          diet: "nonveg",
          jainFriendly: false,
          allergens: [],
          price: 300,
          prepMinutes: 20,
          rating: 4.3,
          spiceLevel: 4,
        },
        {
          id: "d4",
          name: "Peanut Chutney",
          diet: "veg",
          jainFriendly: true,
          allergens: ["peanut", "dairy"],
          price: 80,
          prepMinutes: 5,
          rating: 4.1,
          spiceLevel: 1,
        },
        {
          id: "d5",
          name: "Egg Dosa",
          diet: "egg",
          jainFriendly: false,
          allergens: ["egg"],
          price: 140,
          prepMinutes: 12,
          rating: 4.2,
          spiceLevel: 2,
        },
      ],
    },
    {
      id: "r2",
      name: "Spice House",
      city: "Bengaluru",
      cuisine: "North Indian",
      description: "Slow-cooked curries and breads.",
      rating: 4.2,
      priceBand: 2,
      isOpen: true,
      distanceKm: 3.4,
      etaMinutes: 48,
      dishes: [
        {
          id: "d6",
          name: "Paneer Tikka",
          diet: "veg",
          jainFriendly: true,
          allergens: ["dairy"],
          price: 240,
          prepMinutes: 16,
          rating: 4.3,
          spiceLevel: 2,
        },
        {
          id: "d7",
          name: "Mutton Curry",
          diet: "nonveg",
          jainFriendly: false,
          allergens: [],
          price: 420,
          prepMinutes: 28,
          rating: 4.5,
          spiceLevel: 4,
        },
      ],
    },
  ];
}

function createHarness(
  options: { voice?: boolean; reducedMotion?: boolean; speech?: boolean } = {},
) {
  const doc = new FakeDocument(htmlSource);
  const filtersForm = doc.getElementById("filters-form");
  if (!filtersForm) throw new Error("missing filters form");
  for (const value of ["all", "veg", "nonveg", "jain", "egg"]) {
    const radio = doc.createElement("input");
    radio.type = "radio";
    radio.name = "dietFilter";
    radio.value = value;
    radio.checked = value === "all";
    filtersForm.append(radio);
  }

  const panels: Array<[string, string]> = [
    ["view-discover", "discover"],
    ["view-track", "track"],
    ["view-profile", "profile"],
  ];
  for (const [id, name] of panels) {
    const panel = doc.getElementById(id);
    if (panel) panel.dataset.viewPanel = name;
  }

  for (const target of ["discover", "genie", "track", "profile"]) {
    const nav = doc.createElement("button");
    nav.dataset.viewTarget = target;
    doc.registerExtra(nav);
  }
  for (const prompt of [
    "Find a veg dish under 300 rupees in Bengaluru.",
    "Show my cart.",
    "Find a Jain-friendly dish in Chennai.",
  ]) {
    const promptButton = doc.createElement("button");
    promptButton.dataset.prompt = prompt;
    doc.registerExtra(promptButton);
  }
  const brand = doc.createElement("a");
  brand.className = "brand";
  doc.registerExtra(brand);

  const restaurants = baseRestaurants();
  const profile = {
    id: "u1",
    email: "guest@example.invalid",
    address: "Demo address",
    city: "Bengaluru",
    diet: "veg",
    allergens: ["peanut"],
    budget: 600,
    lat: null,
    lng: null,
  };
  const cart: {
    restaurantId: string | null;
    lines: Map<string, { dish: StubDish; restaurantId: string; quantity: number }>;
  } = { restaurantId: null, lines: new Map() };
  const state = {
    profile,
    cart,
    requests: [] as Array<{ url: string; method: string; body: unknown }>,
    orderPolls: 0,
    orders: [] as Array<Record<string, unknown>>,
    forceHighValue: false,
    forceOverBudget: false,
    evalTokens: 0,
    conversations: [] as Array<{ id: string; title: string; messages: Array<{ role: string; content: string; metadata?: Record<string, unknown> }> }>,
    timers: new Map<number, { fn: () => void; delay: number }>(),
    timerDelays: [] as number[],
    recognitions: [] as FakeRecognition[],
    session: new Map<string, string>(),
    restaurantMode: "ok" as "ok" | "empty" | "error" | "unauthorized",
    chatMode: "ok" as "ok" | "unauthorized",
    holdRestaurants: false,
    releaseRestaurants: null as null | (() => void),
    now: 1_700_000_000_000,
  };

  class TestDate extends Date {
    static now() {
      return state.now;
    }
  }

  function cartPayload() {
    const items = [...cart.lines.values()].map((line) => ({
      dishId: line.dish.id,
      name: line.dish.name,
      price: line.dish.price,
      quantity: line.quantity,
      lineTotal: line.dish.price * line.quantity,
    }));
    return {
      restaurantId: cart.restaurantId,
      items,
      total: items.reduce((sum, item) => sum + item.lineTotal, 0),
    };
  }

  function findDish(id: string) {
    for (const restaurant of restaurants) {
      const dish = restaurant.dishes.find((item) => item.id === id);
      if (dish) return { dish, restaurantId: restaurant.id };
    }
    return null;
  }

  const fakeFetch = async (
    url: string,
    init: { method?: string; headers?: Record<string, string>; body?: string } = {},
  ) => {
    const method = init.method ?? "GET";
    let parsed: unknown = null;
    if (typeof init.body === "string") {
      try {
        parsed = JSON.parse(init.body);
      } catch {
        parsed = init.body;
      }
    }
    state.requests.push({ url, method, body: parsed });

    if (url === "/api/eval/token" && method === "POST") {
      state.evalTokens += 1;
      return response(200, { token: "demo-token" });
    }
    if (url === "/api/auth/logout" && method === "POST") {
      return response(204, null);
    }
    if (url === "/api/auth/signup" && method === "POST") {
      return response(201, { token: "signup-token" });
    }
    if (url === "/api/auth/login" && method === "POST") {
      return response(200, { token: "login-token" });
    }
    if (url === "/api/genie/context" && method === "GET") {
      return response(200, {
        city: profile.city,
        diet: profile.diet,
        budget: profile.budget,
        mealPeriod: "breakfast",
        mealLabel: "breakfast",
        greeting: "Good morning",
        prompt: "Find a veg breakfast under ₹600 in Bengaluru.",
        generatedAt: new Date(state.now).toISOString(),
      });
    }
    if (url === "/api/orders" && method === "GET") {
      return response(200, state.orders);
    }
    if (url === "/api/genie/conversations" && method === "POST") {
      const conversation = { id: `conversation-${state.conversations.length + 1}`, title: "New conversation", messages: [] as Array<{ role: string; content: string; metadata?: Record<string, unknown> }> };
      state.conversations.unshift(conversation);
      return response(201, { conversation: { ...conversation, updatedAt: new Date(state.now).toISOString(), createdAt: new Date(state.now).toISOString(), messageCount: 0 } });
    }
    if (url.startsWith("/api/genie/conversations") && method === "GET") {
      const match = /^\/api\/genie\/conversations\/([^/?]+)$/.exec(url);
      if (match) {
        const conversation = state.conversations.find((item) => item.id === decodeURIComponent(match[1]));
        return conversation
          ? response(200, {
              conversation: { id: conversation.id, title: conversation.title, createdAt: new Date(state.now).toISOString(), updatedAt: new Date(state.now).toISOString(), messageCount: conversation.messages.length },
              messages: conversation.messages.map((item, index) => ({ id: `${conversation.id}-${index}`, role: item.role, content: item.content, metadata: item.metadata ?? {}, createdAt: new Date(state.now + index).toISOString() })),
            })
          : response(404, { error: "conversation not found" });
      }
      return response(200, {
        conversations: state.conversations.map((item) => ({ id: item.id, title: item.title, createdAt: new Date(state.now).toISOString(), updatedAt: new Date(state.now).toISOString(), messageCount: item.messages.length })),
      });
    }
    if (url.startsWith("/api/genie/conversations/") && method === "PATCH") {
      const id = decodeURIComponent(url.slice("/api/genie/conversations/".length));
      const conversation = state.conversations.find((item) => item.id === id);
      if (!conversation) return response(404, { error: "conversation not found" });
      conversation.title = (parsed as { title: string }).title;
      return response(200, { conversation });
    }
    if (url.startsWith("/api/genie/conversations/") && method === "DELETE") {
      const id = decodeURIComponent(url.slice("/api/genie/conversations/".length));
      state.conversations = state.conversations.filter((item) => item.id !== id);
      return response(204, null);
    }
    if (url === "/api/orders/preview" && method === "POST") {
      const payload = cartPayload();
      if (payload.items.length === 0) {
        return response(400, { error: "cart is empty" });
      }
      return response(200, {
        confirmationId: "conf-preview-1",
        expiresAt: new Date(state.now + 5 * 60 * 1000).toISOString(),
        restaurantId: payload.restaurantId ?? "r1",
        items: payload.items,
        total: payload.total,
        requiresHighValueAck: state.forceHighValue || payload.total > 2000,
        overBudget: state.forceOverBudget || payload.total > profile.budget,
        budget: profile.budget,
      });
    }
    if (url === "/api/orders" && method === "POST") {
      const body = parsed as {
        confirmationId?: string;
        acknowledgeHighValue?: boolean;
        acknowledgeOverBudget?: boolean;
      };
      if (body?.confirmationId !== "conf-preview-1") {
        return response(404, { error: "confirmation not found" });
      }
      const payload = cartPayload();
      if (state.forceHighValue && body.acknowledgeHighValue !== true) {
        return response(400, {
          error: "acknowledgeHighValue: must be true for orders over 2000 rupees",
        });
      }
      if (state.forceOverBudget && body.acknowledgeOverBudget !== true) {
        return response(400, {
          error: "acknowledgeOverBudget: must be true when the total exceeds your budget",
        });
      }
      if (payload.items.length === 0) {
        return response(409, { error: "cart is empty" });
      }
      const order = {
        id: "ord-placed",
        restaurantId: payload.restaurantId ?? "r1",
        items: payload.items,
        total: payload.total,
        status: "PLACED",
        placedAt: new Date(state.now).toISOString(),
        etaMinutes: 42,
        cancelledAt: null,
      };
      cart.lines.clear();
      cart.restaurantId = null;
      state.orders.unshift(order);
      return response(201, { order });
    }
    if (url === "/api/profile" && method === "GET") {
      return response(200, profile);
    }
    if (url === "/api/profile" && method === "PUT") {
      Object.assign(profile, parsed as Record<string, unknown>);
      return response(200, profile);
    }
    if (url === "/api/cart" && method === "GET") {
      return response(200, cartPayload());
    }
    if (url === "/api/cart" && method === "DELETE") {
      cart.lines.clear();
      cart.restaurantId = null;
      return response(200, cartPayload());
    }
    if (url === "/api/cart/items" && method === "POST") {
      const body = parsed as { dishId: string; quantity: number };
      const found = findDish(body.dishId);
      if (!found) return response(404, { error: "dish not found" });
      const existing = cart.lines.get(body.dishId);
      cart.restaurantId = found.restaurantId;
      cart.lines.set(body.dishId, {
        dish: found.dish,
        restaurantId: found.restaurantId,
        quantity: (existing?.quantity ?? 0) + body.quantity,
      });
      return response(200, cartPayload());
    }
    if (url.startsWith("/api/cart/items/") && method === "PUT") {
      const dishId = decodeURIComponent(url.slice("/api/cart/items/".length));
      const body = parsed as { quantity: number };
      if (body.quantity === 0) {
        cart.lines.delete(dishId);
      } else {
        const found = findDish(dishId);
        const line = cart.lines.get(dishId);
        if (found && line) {
          line.quantity = body.quantity;
        }
      }
      if (cart.lines.size === 0) cart.restaurantId = null;
      return response(200, cartPayload());
    }
    if (url.startsWith("/api/restaurants?")) {
      if (state.holdRestaurants) {
        await new Promise<void>((resolve) => {
          state.releaseRestaurants = resolve;
        });
      }
      if (state.restaurantMode === "unauthorized") {
        return response(401, { error: "session ended" });
      }
      if (state.restaurantMode === "error") {
        return response(503, { error: "restaurants unavailable" });
      }
      if (state.restaurantMode === "empty") {
        return response(200, { restaurants: [] });
      }
      const query = new URLSearchParams(url.slice(url.indexOf("?") + 1));
      const city = query.get("city");
      const list = restaurants
        .filter((restaurant) => !city || restaurant.city === city)
        .map(({ dishes: _dishes, ...restaurant }) => restaurant);
      return response(200, { restaurants: list });
    }
    const menuMatch = /^\/api\/restaurants\/([^/]+)\/menu$/.exec(url);
    if (menuMatch) {
      const id = decodeURIComponent(menuMatch[1]);
      const restaurant = restaurants.find((item) => item.id === id);
      if (!restaurant) return response(404, { error: "restaurant not found" });
      return response(200, {
        restaurant: {
          id: restaurant.id,
          name: restaurant.name,
          city: restaurant.city,
          cuisine: restaurant.cuisine,
          description: restaurant.description,
          isOpen: restaurant.isOpen,
          etaMinutes: restaurant.etaMinutes,
        },
        dishes: restaurant.dishes,
      });
    }
    if (url === "/api/genie/chat/stream" && method === "POST") {
      const body = parsed as { conversationId?: string; message?: string };
      if (state.chatMode === "unauthorized") {
        return response(401, { error: "session ended" });
      }
      const reply = "I found a veg dish that fits your profile.";
      const conversation = state.conversations.find((item) => item.id === body.conversationId);
      if (conversation) {
        if (typeof body.message === "string") {
          conversation.messages.push({ role: "user", content: body.message });
          if (conversation.title === "New conversation") conversation.title = body.message.slice(0, 56);
        }
        conversation.messages.push({ role: "assistant", content: reply, metadata: { toolCalls: [{ name: "search_restaurants", status: 200 }] } });
      }
      return sseResponse([
        { type: "start" },
        {
          type: "tool",
          tool: {
            name: "search_restaurants",
            status: 200,
            summary: "Found 1 matching restaurant",
          },
        },
        { type: "delta", text: reply.slice(0, 20) },
        { type: "delta", text: reply.slice(20) },
        {
          type: "done",
          reply,
          toolCalls: [
            {
              name: "search_restaurants",
              status: 200,
              summary: "Found 1 matching restaurant",
            },
          ],
        },
        "[DONE]",
      ]);
    }
    if (url === "/api/orders/ord-placed" && method === "GET") {
      const order = state.orders.find((item) => item.id === "ord-placed");
      return order
        ? response(200, order)
        : response(404, { error: "order not found" });
    }
    if (url === "/api/orders/ord-1" && method === "GET") {
      state.orderPolls += 1;
      return response(200, {
        id: "ord-1",
        restaurantId: "r1",
        items: [{ name: "Idli Bowl", quantity: 1, lineTotal: 120 }],
        total: 120,
        status: state.orderPolls === 1 ? "PLACED" : "ACCEPTED",
        placedAt: "2026-12-26T10:00:00.000Z",
        etaMinutes: 42,
        cancelledAt: null,
      });
    }
    if (url === "/api/orders/ord-live" && method === "GET") {
      return response(200, {
        id: "ord-live",
        restaurantId: "r1",
        restaurantName: "Green Leaf Kitchen",
        items: [{ name: "Idli Bowl", quantity: 1, lineTotal: 120 }],
        total: 120,
        status: "PLACED",
        placedAt: "2026-12-26T10:00:00.000Z",
        etaMinutes: 42,
        cancelledAt: null,
      });
    }
    if (url === "/api/orders/ord-live/stream" && method === "GET") {
      const base = {
        id: "ord-live",
        restaurantId: "r1",
        restaurantName: "Green Leaf Kitchen",
        items: [{ name: "Idli Bowl", quantity: 1, lineTotal: 120 }],
        total: 120,
        placedAt: "2026-12-26T10:00:00.000Z",
        etaMinutes: 42,
        cancelledAt: null,
      };
      return sseResponse([
        { type: "snapshot", order: { ...base, status: "ACCEPTED" } },
        { type: "status", order: { ...base, status: "DELIVERED" } },
      ]);
    }
    return response(404, { error: `unexpected request: ${method} ${url}` });
  };

  const sessionStorage = {
    getItem(key: string) {
      return state.session.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      state.session.set(key, value);
    },
    removeItem(key: string) {
      state.session.delete(key);
    },
  };

  let nextTimer = 1;
  class FakeRecognition {
    lang = "";
    interimResults = false;
    maxAlternatives = 1;
    started = false;
    stopped = false;
    onresult: ((event: unknown) => void) | null = null;
    onerror: (() => void) | null = null;
    onend: (() => void) | null = null;

    constructor() {
      state.recognitions.push(this);
    }

    start() {
      this.started = true;
    }

    stop() {
      this.stopped = true;
      if (this.onend) this.onend();
    }
  }

  class FakeUtterance {
    text: string;
    lang = "";
    rate = 1;

    constructor(text: string) {
      this.text = text;
    }
  }
  const speechSynthesis = {
    calls: [] as Array<{ text: string; lang: string; rate: number }>,
    cancelled: 0,
    speak(utterance: FakeUtterance) {
      speechSynthesis.calls.push({
        text: utterance.text,
        lang: utterance.lang,
        rate: utterance.rate,
      });
    },
    cancel() {
      speechSynthesis.cancelled += 1;
    },
  };

  const windowObject = {
    innerWidth: 1280,
    scrollTo() {},
    location: { pathname: "/" },
    history: {
      pushState(_state: unknown, _title: string, path: string) {
        thisLocation.pathname = path;
      },
      replaceState(_state: unknown, _title: string, path: string) {
        thisLocation.pathname = path;
      },
    },
    addEventListener() {},
    matchMedia(query: string) {
      return {
        matches:
          options.reducedMotion === true &&
          query === "(prefers-reduced-motion: reduce)",
      };
    },
    ...(options.speech
      ? { speechSynthesis, SpeechSynthesisUtterance: FakeUtterance }
      : {}),
  };
  const thisLocation = windowObject.location;

  const context = createContext({
    document: doc,
    window: windowObject,
    Date: TestDate,
    sessionStorage,
    fetch: fakeFetch,
    console,
    URLSearchParams,
    AbortController,
    setTimeout(fn: () => void, delay: number) {
      const id = nextTimer;
      nextTimer += 1;
      state.timers.set(id, { fn, delay });
      state.timerDelays.push(delay);
      return id;
    },
    clearTimeout(id: number) {
      state.timers.delete(id);
    },
    ...(options.voice ? { SpeechRecognition: FakeRecognition } : {}),
  });

  new Script(appSource, { filename: "app.js" }).runInContext(context);

  function byId(id: string): FakeElement {
    const element = doc.getElementById(id);
    if (!element) throw new Error(`missing element ${id}`);
    return element;
  }

  function findIn(root: FakeElement, predicate: (element: FakeElement) => boolean): FakeElement[] {
    const results: FakeElement[] = [];
    const visit = (element: FakeElement) => {
      if (predicate(element)) results.push(element);
      for (const child of element.children) visit(child);
    };
    visit(root);
    return results;
  }

  function runNextTimer(): boolean {
    const entry = state.timers.entries().next();
    if (entry.done) return false;
    const [id, timer] = entry.value;
    state.timers.delete(id);
    timer.fn();
    return true;
  }

  return {
    doc,
    state,
    byId,
    findIn,
    runNextTimer,
    windowObject,
    speechSynthesis,
  };
}

async function waitFor(predicate: () => boolean, message: string): Promise<void> {
  for (let attempt = 0; attempt < 250; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 0));
  }
  throw new Error(`timed out: ${message}`);
}

describe("Twiggy Genie dark-plum frontend", () => {
  it("serves the required discovery, safety, responsive, and accessibility content", () => {
    expect(htmlSource).toContain("Twiggy Genie");
    expect(htmlSource).toContain("Don't just order food.");
    expect(htmlSource).toContain("Discover what you're craving.");
    expect(htmlSource).toContain("Updates every 5 seconds.");
    expect(htmlSource).toContain('id="mic-button"');
    for (const city of ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"]) {
      expect(htmlSource).toContain(city);
    }
    for (const cuisine of [
      "South Indian",
      "Chinese",
      "Biryani",
      "Street Food",
      "Healthy",
      "Desserts",
      "North Indian",
      "Seafood",
    ]) {
      expect(appSource).toContain(`"${cuisine}"`);
    }
    expect(htmlSource).not.toMatch(/delivery fee|platform fee|coupon|loyalty points/i);
    expect(appSource).toContain("sessionStorage");
    expect(appSource).toContain("textContent");
    expect(appSource).not.toContain("innerHTML");
    expect(appSource).not.toContain("localStorage");
    expect(appSource).not.toContain("http://");
    expect(appSource).not.toContain("https://");
    expect((appSource.match(/showSessionEnded\(\);/g) ?? []).length).toBe(5);
    expect(htmlSource).toContain('id="login-button"');
    expect(htmlSource).toContain('id="signup-button"');
    expect(htmlSource).toContain('id="history-list"');
    expect(htmlSource).not.toContain("\uFFFD");
    expect(appSource).not.toContain("\uFFFD");
    expect(cssSource).not.toContain("\uFFFD");
    expect(htmlSource).toContain('<dd id="track-total">—</dd>');
    expect(htmlSource).toContain('<dd id="track-eta">—</dd>');
    expect(htmlSource).toContain('<dd id="track-restaurant">—</dd>');
    expect(htmlSource).toContain('rel="icon"');
    expect(htmlSource).toContain('href="data:image/svg+xml,');
    expect(cssSource).toContain("prefers-reduced-motion");
    expect(cssSource).toContain("@media (max-width: 980px)");
    expect(cssSource).toContain("@media (max-width: 420px)");
    expect(cssSource).toContain("color-scheme: light");
    expect(cssSource).toContain("--brand: #5f2878");
    expect(cssSource).toContain("--accent: #c85830");
    expect(appSource).toContain('"restaurant-art"');
    expect(appSource).toContain('"dish-art"');
    expect(cssSource).not.toMatch(/@import|url\(/);
  });

  it("runs discovery, menu guardrails, cart, chat, profile edit, tracking, and voice through the UI", async () => {
    const harness = createHarness({ voice: true });
    const { doc, state, byId, findIn, runNextTimer } = harness;

    await byId("start-demo").click();
    await waitFor(
      () => byId("auth-status").textContent === "Connected.",
      "demo session connected",
    );
    await waitFor(
      () => findIn(byId("restaurant-grid"), (el) => el.textContent === "Green Leaf Kitchen").length === 1,
      "restaurants loaded",
    );
    expect(state.evalTokens).toBe(1);
    expect(byId("profile-diet").textContent).toBe("Veg");
    expect(byId("profile-city").textContent).toBe("Bengaluru");
    expect(byId("profile-budget").textContent).toBe("₹600");
    expect(byId("profile-allergens").textContent).toBe("Peanut");
    expect(byId("cuisine-chips").children.length).toBe(8);
    expect(byId("city-select").value).toBe("Bengaluru");

    expect(byId("mic-button").hidden).toBe(false);
    await byId("mic-button").click();
    expect(state.recognitions.length).toBe(1);
    expect(state.recognitions[0].started).toBe(true);
    expect(byId("chat-status").textContent).toBe("Listening...");
    state.recognitions[0].onresult?.({
      results: Object.assign([[{ transcript: "Find a veg dish under 300 rupees" }]], { 0: Object.assign([{ transcript: "Find a veg dish under 300 rupees" }], { isFinal: true }) }),
    });
    expect(byId("message-input").value).toBe("Find a veg dish under 300 rupees");
    expect(byId("chat-status").textContent).toBe(
      "Voice input captured. Review and send.",
    );

    const greenLeafCard = findIn(
      byId("restaurant-grid"),
      (el) => el.tagName === "ARTICLE" && findIn(el, (child) => child.textContent === "Green Leaf Kitchen").length > 0,
    )[0];
    if (!greenLeafCard) throw new Error("missing restaurant card");
    const viewMenu = findIn(greenLeafCard, (el) => el.tagName === "BUTTON" && el.textContent === "View menu")[0];
    if (!viewMenu) throw new Error("missing view menu button");
    await viewMenu.click();
    await waitFor(
      () => byId("menu-dishes").children.length === 5,
      "menu dishes rendered",
    );
    expect(byId("menu-title").textContent).toBe("Green Leaf Kitchen");
    expect(byId("menu-meta").textContent).toContain("South Indian");
    const menuText = findIn(byId("menu-dishes"), () => true)
      .map((el) => el.textContent)
      .join(" | ");
    expect(menuText).toContain("dish not allowed: veg profile cannot order nonveg dish");
    expect(menuText).toContain("dish not allowed: dish contains peanut");
    expect(menuText).toContain("dish not allowed: veg profile cannot order egg dish");
    expect(menuText).toContain("₹120");

    const idliCard = byId("menu-dishes").children.find((card) =>
      findIn(card, (el) => el.textContent === "Idli Bowl").length > 0,
    );
    if (!idliCard) throw new Error("missing idli card");
    const addIdli = findIn(idliCard, (el) => el.tagName === "BUTTON")[0];
    expect(addIdli.disabled).toBe(false);
    expect(addIdli.textContent).toBe("Add to cart");
    const blockedCard = byId("menu-dishes").children.find((card) =>
      findIn(card, (el) => el.textContent === "Chicken Curry").length > 0,
    );
    if (!blockedCard) throw new Error("missing blocked card");
    const blockedButton = findIn(blockedCard, (el) => el.tagName === "BUTTON")[0];
    expect(blockedButton.disabled).toBe(true);
    expect(blockedButton.textContent).toBe("Unavailable");

    await addIdli.click();
    await waitFor(() => byId("cart-count").textContent === "1", "cart increment");
    expect(byId("cart-total").textContent).toBe("₹120");
    expect(byId("cart-subtotal").textContent).toBe("₹120");
    expect(byId("cart-status").textContent).toBe("Added to cart.");

    await byId("cart-button").click();
    expect(byId("cart-drawer").classList.contains("is-open")).toBe(true);
    expect(byId("cart-backdrop").hidden).toBe(false);
    expect(byId("cart-clear").disabled).toBe(false);
    const plus = findIn(byId("cart-items"), (el) =>
      (el.getAttribute("aria-label") ?? "").startsWith("Increase Idli Bowl"),
    )[0];
    if (!plus) throw new Error("missing quantity increase button");
    await plus.click();
    await waitFor(() => byId("cart-count").textContent === "2", "cart quantity updated");
    expect(byId("cart-total").textContent).toBe("₹240");
    const putCall = state.requests.find(
      (request) => request.method === "PUT" && request.url === "/api/cart/items/d1",
    );
    expect(putCall?.body).toEqual({ quantity: 2 });

    await byId("cart-clear").click();
    await waitFor(() => byId("cart-count").textContent === "0", "cart cleared");
    expect(byId("cart-total").textContent).toBe("₹0");
    expect(byId("cart-status").textContent).toBe("Cart cleared.");
    expect(byId("cart-clear").disabled).toBe(true);
    await byId("cart-close").click();
    expect(byId("cart-drawer").classList.contains("is-open")).toBe(false);

    const profileNav = doc
      .querySelectorAll("[data-view-target]")
      .find((button) => button.dataset.viewTarget === "profile");
    if (!profileNav) throw new Error("missing profile nav");
    await profileNav.click();
    expect(doc.body.dataset.view).toBe("profile");
    expect(byId("profile-card").hidden).toBe(false);
    expect(byId("profile-form").hidden).toBe(false);

    byId("profile-diet-select").value = "jain";
    byId("profile-city-select").value = "Pune";
    byId("profile-budget-input").value = "800";
    const allergenInputs = byId("profile-allergens-options").querySelectorAll(
      'input[type="checkbox"]',
    );
    for (const input of allergenInputs) {
      input.checked = input.value === "peanut" || input.value === "tree_nut";
    }
    await byId("profile-form").requestSubmit();
    await waitFor(
      () => byId("profile-status").textContent === "Profile saved.",
      "profile saved",
    );
    const putProfile = state.requests.find(
      (request) => request.method === "PUT" && request.url === "/api/profile",
    );
    expect(putProfile?.body).toEqual({
      address: "Demo address",
      diet: "jain",
      city: "Pune",
      budget: 800,
      allergens: ["peanut", "tree_nut"],
    });
    expect(byId("profile-diet").textContent).toBe("Jain");
    expect(byId("profile-city").textContent).toBe("Pune");
    expect(byId("profile-budget").textContent).toBe("₹800");
    expect(byId("profile-allergens").textContent).toBe("Peanut, Tree nut");
    expect(byId("city-select").value).toBe("Pune");
    await waitFor(
      () =>
        state.requests.some(
          (request) =>
            request.method === "GET" &&
            request.url.startsWith("/api/restaurants?") &&
            request.url.includes("city=Pune"),
        ),
      "restaurants refresh for saved city",
    );

    byId("message-input").value = "Find a veg dish under 300 rupees";
    await byId("chat-form").requestSubmit();
    await waitFor(
      () =>
        findIn(byId("messages"), (el) =>
          el.textContent.includes("I found a veg dish that fits your profile."),
        ).length > 0,
      "chat reply rendered",
    );
    expect(byId("chat-status").textContent).toBe("Genie is ready.");
    expect(byId("trace-panel").hidden).toBe(false);
    expect(
      findIn(byId("trace-list"), (el) =>
        el.textContent.includes("search_restaurants (200)"),
      ).length,
    ).toBe(1);
    const chatCall = state.requests.find(
      (request) => request.url === "/api/genie/chat/stream",
    );
    expect(chatCall?.body).toEqual({
      message: "Find a veg dish under 300 rupees",
      conversationId: "conversation-1",
      history: [],
    });
    expect(state.requests.some((request) => request.url === "/api/orders")).toBe(true);
    expect(byId("history-list").children[0]?.textContent).toContain(
      "No orders yet",
    );

    const genieNav = doc
      .querySelectorAll("[data-view-target]")
      .find((button) => button.dataset.viewTarget === "genie");
    if (!genieNav) throw new Error("missing Genie nav");
    await genieNav.click();
    expect(doc.body.dataset.view).toBe("genie");
    await waitFor(() => byId("conversation-list").children.length === 1, "saved conversation rendered");
    const savedConversation = findIn(byId("conversation-list"), (el) => el.tagName === "BUTTON" && el.textContent === "Find a veg dish under 300 rupees")[0];
    if (!savedConversation) throw new Error("missing saved conversation button");
    await savedConversation.click();
    await waitFor(() => byId("messages").children.length === 2, "conversation history reopened");

    const trackNav = doc
      .querySelectorAll("[data-view-target]")
      .find((button) => button.dataset.viewTarget === "track");
    if (!trackNav) throw new Error("missing track nav");
    await trackNav.click();
    expect(doc.body.dataset.view).toBe("track");
    byId("track-order-id").value = "ord-1";
    await byId("track-form").requestSubmit();
    await waitFor(
      () => byId("track-status-badge").textContent === "Placed",
      "tracked order loaded",
    );
    expect(byId("track-content").hidden).toBe(false);
    expect(byId("track-status-badge").className).toContain("status-badge");
    expect(byId("track-total").textContent).toBe("₹120");
    expect(byId("track-restaurant").textContent).toBe("Green Leaf Kitchen");
    expect(byId("track-timeline").children.length).toBe(5);
    expect(byId("track-timeline").children[0].classList.contains("is-current")).toBe(true);
    expect(state.timerDelays).toContain(5000);
    expect(state.timers.size).toBe(1);
    await waitFor(
      () =>
        state.requests.some(
          (request) =>
            request.method === "GET" &&
            request.url === "/api/orders/ord-1/stream",
        ),
      "tracking stream fallback attempted",
    );

    expect(runNextTimer()).toBe(true);
    await waitFor(
      () => byId("track-status-badge").textContent === "Accepted",
      "tracking poll updated status",
    );
    expect(state.orderPolls).toBe(2);
    expect(byId("track-timeline").children[1].classList.contains("is-current")).toBe(true);
    expect(state.timers.size).toBe(1);

    await profileNav.click();
    expect(state.timers.size).toBe(0);

    await byId("disconnect-button").click();
    expect(
      state.requests.some(
        (request) =>
          request.url === "/api/auth/logout" && request.method === "POST",
      ),
    ).toBe(true);
    expect(byId("auth-status").textContent).toBe("Signed out.");
    expect(state.session.has("twiggy_genie_token")).toBe(false);
  });

  it("previews and confirms a cart order directly with fresh confirmation after cart changes", async () => {
    const harness = createHarness();
    const { state, byId, findIn } = harness;
    state.forceHighValue = true;
    state.forceOverBudget = true;

    await byId("start-demo").click();
    await waitFor(
      () => byId("auth-status").textContent === "Connected.",
      "demo session connected",
    );
    await waitFor(
      () =>
        findIn(
          byId("restaurant-grid"),
          (el) => el.textContent === "Green Leaf Kitchen",
        ).length === 1,
      "restaurants loaded",
    );
    const greenLeafCard = findIn(
      byId("restaurant-grid"),
      (el) =>
        el.tagName === "ARTICLE" &&
        findIn(el, (child) => child.textContent === "Green Leaf Kitchen").length >
          0,
    )[0];
    if (!greenLeafCard) throw new Error("missing restaurant card");
    const viewMenu = findIn(
      greenLeafCard,
      (el) => el.tagName === "BUTTON" && el.textContent === "View menu",
    )[0];
    if (!viewMenu) throw new Error("missing view menu button");
    await viewMenu.click();
    await waitFor(
      () => byId("menu-dishes").children.length === 5,
      "menu dishes rendered",
    );
    const idliCard = byId("menu-dishes").children.find((card) =>
      findIn(card, (el) => el.textContent === "Idli Bowl").length > 0,
    );
    if (!idliCard) throw new Error("missing idli card");
    const addIdli = findIn(idliCard, (el) => el.tagName === "BUTTON")[0];
    if (!addIdli) throw new Error("missing add idli button");
    await addIdli.click();
    await waitFor(() => byId("cart-count").textContent === "1", "cart updated");

    await byId("cart-button").click();
    expect(byId("cart-preview").hidden).toBe(true);
    expect(byId("cart-preview-action").disabled).toBe(false);
    await byId("cart-preview-action").click();
    await waitFor(
      () => byId("cart-preview").hidden === false,
      "cart preview rendered",
    );
    expect(byId("cart-preview-total").textContent).toBe("₹120");
    expect(byId("cart-preview-warning").hidden).toBe(false);
    expect(byId("cart-preview-warning").textContent).toContain("budget");
    expect(byId("cart-preview-warning").textContent).toContain("high-value");
    expect(byId("cart-confirm").textContent).toBe(
      "Acknowledge high-value order",
    );
    const orderPosts = () =>
      state.requests.filter(
        (request) =>
          request.method === "POST" && request.url === "/api/orders",
      );

    await byId("cart-confirm").click();
    expect(orderPosts()).toHaveLength(0);
    expect(byId("cart-status").textContent).toBe(
      "High-value total acknowledged. Confirm once more to place the order.",
    );
    expect(byId("cart-confirm").textContent).toBe("Confirm and place order");

    const plus = findIn(byId("cart-items"), (el) =>
      (el.getAttribute("aria-label") ?? "").startsWith("Increase Idli Bowl"),
    )[0];
    if (!plus) throw new Error("missing quantity increase button");
    await plus.click();
    await waitFor(
      () => byId("cart-count").textContent === "2",
      "cart updated after preview",
    );
    expect(byId("cart-preview").hidden).toBe(true);
    expect(byId("cart-confirm").disabled).toBe(true);

    await byId("cart-preview-action").click();
    await waitFor(
      () =>
        byId("cart-preview").hidden === false &&
        byId("cart-preview-total").textContent === "₹240",
      "cart preview refreshed",
    );
    expect(byId("cart-confirm").textContent).toBe(
      "Acknowledge high-value order",
    );
    await byId("cart-confirm").click();
    expect(orderPosts()).toHaveLength(0);
    await byId("cart-confirm").click();
    await waitFor(
      () => byId("track-order-id").value === "ord-placed",
      "placed order opened in tracking",
    );
    expect(orderPosts()).toHaveLength(1);
    expect(orderPosts()[0]?.body).toEqual({
      confirmationId: "conf-preview-1",
      acknowledgeHighValue: true,
      acknowledgeOverBudget: true,
    });
    expect(harness.doc.body.dataset.view).toBe("track");
    expect(byId("cart-drawer").classList.contains("is-open")).toBe(false);
    expect(byId("cart-count").textContent).toBe("0");
    expect(byId("cart-preview").hidden).toBe(true);
    await waitFor(
      () => byId("track-status-badge").textContent === "Placed",
      "placed order loaded",
    );
  });

  it("supports signup, login, and order history with a tracking shortcut", async () => {
    const harness = createHarness();
    const { byId, state, findIn } = harness;
    state.orders.push({
      id: "ord-1",
      restaurantId: "r1",
      items: [{ name: "Idli Bowl", quantity: 2, lineTotal: 240 }],
      total: 240,
      status: "DELIVERED",
      placedAt: "2026-12-26T10:00:00.000Z",
      etaMinutes: 30,
      cancelledAt: null,
    });

    await byId("start-demo").click();
    await waitFor(
      () => byId("auth-status").textContent === "Connected.",
      "demo session connected",
    );
    await waitFor(
      () => findIn(byId("history-list"), (el) => el.textContent.includes("ord-1")).length === 1,
      "order history rendered",
    );
    expect(byId("history-status").textContent).toBe("1 order found.");

    await byId("disconnect-button").click();
    expect(byId("auth-status").textContent).toBe("Signed out.");
    byId("auth-email").value = "new@example.com";
    byId("auth-password").value = "password123";
    byId("auth-address").value = "12 MG Road, Pune";
    byId("auth-city").value = "Pune";
    byId("auth-diet").value = "jain";
    byId("auth-budget").value = "800";
    await byId("signup-button").click();
    await waitFor(
      () => byId("auth-status").textContent === "Connected.",
      "signup connected",
    );
    const signupCall = state.requests.find(
      (request) => request.url === "/api/auth/signup",
    );
    expect(signupCall?.body).toEqual({
      email: "new@example.com",
      password: "password123",
      address: "12 MG Road, Pune",
      city: "Pune",
      diet: "jain",
      allergens: [],
      budget: 800,
    });
    expect(byId("auth-form-status").textContent).toBe(
      "Account created and signed in.",
    );

    await byId("disconnect-button").click();
    byId("auth-email").value = "new@example.com";
    byId("auth-password").value = "password123";
    await byId("login-button").click();
    await waitFor(
      () => byId("auth-status").textContent === "Connected.",
      "login connected",
    );
    expect(
      state.requests.some((request) => request.url === "/api/auth/login"),
    ).toBe(true);
    expect(byId("auth-form-status").textContent).toBe("Logged in.");

    const trackNav = harness.doc
      .querySelectorAll("[data-view-target]")
      .find((button) => button.dataset.viewTarget === "track");
    if (!trackNav) throw new Error("missing track nav");
    await trackNav.click();
    await waitFor(
      () => findIn(byId("history-list"), (el) => el.textContent.includes("ord-1")).length === 1,
      "order history loaded on track view",
    );
    const trackButton = findIn(
      byId("history-list"),
      (el) => el.tagName === "BUTTON" && el.textContent === "Track",
    )[0];
    if (!trackButton) throw new Error("missing history track button");
    await trackButton.click();
    await waitFor(
      () => byId("track-order-id").value === "ord-1",
      "history opened tracked order",
    );
    await waitFor(
      () => byId("track-status-badge").textContent === "Placed",
      "tracked history order loaded",
    );
  });

  it("derives diet discovery filters from real menu data on the client", async () => {
    const harness = createHarness();
    const { doc, byId, findIn } = harness;
    await byId("start-demo").click();
    await waitFor(
      () => findIn(byId("restaurant-grid"), (el) => el.textContent === "Spice House").length === 1,
      "initial restaurant list loaded",
    );

    const filtersForm = byId("filters-form");
    const nonveg = filtersForm
      .querySelectorAll('input[name="dietFilter"]')
      .find((radio) => radio.value === "nonveg");
    if (!nonveg) throw new Error("missing nonveg filter");
    nonveg.checked = true;
    expect(
      filtersForm.querySelector('input[name="dietFilter"]:checked')?.value,
    ).toBe("nonveg");
    await filtersForm.dispatch("change");
    await waitFor(
      () => byId("restaurant-summary").textContent === "2 restaurants · Non-veg",
      "non-veg menu filter applied",
    );
    expect(findIn(byId("restaurant-grid"), (el) => el.textContent === "Spice House")).toHaveLength(1);
    expect(findIn(byId("restaurant-grid"), (el) => el.textContent === "Green Leaf Kitchen")).toHaveLength(1);
    expect(harness.state.requests.some((request) => request.url === "/api/restaurants/r1/menu")).toBe(true);
    expect(harness.state.requests.some((request) => request.url === "/api/restaurants/r2/menu")).toBe(true);

    const egg = filtersForm
      .querySelectorAll('input[name="dietFilter"]')
      .find((radio) => radio.value === "egg");
    if (!egg) throw new Error("missing egg filter");
    egg.checked = true;
    await filtersForm.dispatch("change");
    await waitFor(
      () => byId("restaurant-summary").textContent === "1 restaurant · Egg",
      "egg menu filter applied",
    );
    expect(findIn(byId("restaurant-grid"), (el) => el.textContent === "Spice House")).toHaveLength(0);
    expect(findIn(byId("restaurant-grid"), (el) => el.textContent === "Green Leaf Kitchen")).toHaveLength(1);

    const jain = filtersForm
      .querySelectorAll('input[name="dietFilter"]')
      .find((radio) => radio.value === "jain");
    if (!jain) throw new Error("missing Jain filter");
    jain.checked = true;
    await filtersForm.dispatch("change");
    await waitFor(
      () => byId("restaurant-summary").textContent === "2 restaurants · Jain",
      "Jain menu filter applied",
    );
    expect(findIn(byId("restaurant-grid"), (el) => el.textContent === "Spice House")).toHaveLength(1);
    expect(findIn(byId("restaurant-grid"), (el) => el.textContent === "Green Leaf Kitchen")).toHaveLength(1);
    const menuRequestsForR1 = harness.state.requests.filter(
      (request) => request.url === "/api/restaurants/r1/menu",
    );
    expect(menuRequestsForR1.length).toBe(1);
  });

  it("covers loading, empty, and error states, menu-cache expiry, and 401 session clearing", async () => {
    const harness = createHarness();
    const { byId, state, findIn } = harness;
    state.holdRestaurants = true;
    const startPromise = byId("start-demo").click();
    await waitFor(
      () =>
        byId("restaurant-loading").hidden === false &&
        byId("restaurant-status").textContent === "Loading restaurants...",
      "restaurant loading state",
    );
    expect(byId("auth-status").textContent).toBe("Connected.");

    state.holdRestaurants = false;
    const release = state.releaseRestaurants;
    state.releaseRestaurants = null;
    release?.();
    await startPromise;
    await waitFor(
      () =>
        findIn(byId("restaurant-grid"), (el) => el.textContent === "Green Leaf Kitchen")
          .length === 1,
      "restaurants loaded after hold",
    );

    const openMenu = async () => {
      const card = findIn(
        byId("restaurant-grid"),
        (el) =>
          el.tagName === "ARTICLE" &&
          findIn(el, (child) => child.textContent === "Green Leaf Kitchen").length > 0,
      )[0];
      if (!card) throw new Error("missing restaurant card");
      const button = findIn(card, (el) => el.tagName === "BUTTON" && el.textContent === "View menu")[0];
      if (!button) throw new Error("missing view menu button");
      await button.click();
      await waitFor(() => byId("menu-dishes").children.length === 5, "menu loaded");
    };
    const menuRequests = () =>
      state.requests.filter((request) => request.url === "/api/restaurants/r1/menu").length;

    await openMenu();
    expect(menuRequests()).toBe(1);
    await byId("menu-back").click();
    await openMenu();
    expect(menuRequests()).toBe(1);
    await byId("menu-back").click();
    state.now += 60_000;
    await openMenu();
    expect(menuRequests()).toBe(2);
    await byId("menu-back").click();

    state.restaurantMode = "empty";
    await byId("search-form").requestSubmit();
    await waitFor(() => byId("restaurant-empty").hidden === false, "empty state shown");
    expect(byId("restaurant-summary").textContent).toBe("0 restaurants");
    expect(byId("restaurant-grid").children.length).toBe(0);
    expect(byId("restaurant-error").hidden).toBe(true);

    state.restaurantMode = "error";
    await byId("search-form").requestSubmit();
    await waitFor(() => byId("restaurant-error").hidden === false, "error state shown");
    expect(byId("restaurant-error-text").textContent).toContain("restaurants unavailable");
    expect(byId("restaurant-empty").hidden).toBe(true);
    expect(byId("restaurant-loading").hidden).toBe(true);

    state.restaurantMode = "ok";
    await byId("restaurant-retry").click();
    await waitFor(
      () =>
        findIn(byId("restaurant-grid"), (el) => el.textContent === "Green Leaf Kitchen")
          .length === 1,
      "retry restored restaurants",
    );
    expect(byId("restaurant-error").hidden).toBe(true);

    state.chatMode = "unauthorized";
    byId("message-input").value = "hello";
    await byId("chat-form").requestSubmit();
    await waitFor(
      () =>
        byId("auth-status").textContent ===
        "Your session has ended. Start a demo or sign in again.",
      "session ended state",
    );
    expect(state.session.has("twiggy_genie_token")).toBe(false);
    expect(byId("restaurant-empty").hidden).toBe(true);
    expect(byId("restaurant-error").hidden).toBe(true);
    expect(byId("restaurant-grid").children.length).toBe(0);
  });

  it("loads meal context and reads assistant replies aloud when speech is supported", async () => {
    const harness = createHarness({ speech: true });
    const { byId, findIn, speechSynthesis } = harness;

    await byId("start-demo").click();
    await waitFor(
      () =>
        byId("genie-context").textContent ===
        "Good morning. Find a veg breakfast under ₹600 in Bengaluru.",
      "time-aware context loaded",
    );
    await waitFor(
      () =>
        findIn(
          byId("restaurant-grid"),
          (element) => element.textContent === "Green Leaf Kitchen",
        ).length === 1,
      "restaurants loaded",
    );

    byId("message-input").value = "Show my cart.";
    await byId("chat-form").requestSubmit();
    await waitFor(
      () =>
        findIn(
          byId("messages"),
          (element) =>
            element.tagName === "BUTTON" &&
            element.textContent === "Read aloud",
        ).length >= 2,
      "assistant speech control rendered",
    );
    const speechButtons = findIn(
      byId("messages"),
      (element) =>
        element.tagName === "BUTTON" && element.textContent === "Read aloud",
    );
    await speechButtons[speechButtons.length - 1].click();
    expect(speechSynthesis.cancelled).toBe(1);
    expect(speechSynthesis.calls).toHaveLength(1);
    expect(speechSynthesis.calls[0]).toMatchObject({
      text: "I found a veg dish that fits your profile.",
      lang: "en-IN",
      rate: 1,
    });
  });

  it("streams live order updates over SSE and stops polling when complete", async () => {
    const harness = createHarness();
    const { byId, doc, state } = harness;

    await byId("start-demo").click();
    await waitFor(
      () => byId("auth-status").textContent === "Connected.",
      "demo session connected",
    );

    const trackNav = doc
      .querySelectorAll("[data-view-target]")
      .find((button) => button.dataset.viewTarget === "track");
    if (!trackNav) throw new Error("missing track nav");
    await trackNav.click();
    byId("track-order-id").value = "ord-live";
    await byId("track-form").requestSubmit();
    await waitFor(
      () => byId("track-status-badge").textContent === "Delivered",
      "live order status streamed",
    );

    expect(byId("track-restaurant").textContent).toBe("Green Leaf Kitchen");
    expect(byId("track-timeline").children[4].classList.contains("is-current")).toBe(true);
    expect(byId("track-status").textContent).toBe(
      "Order status: Delivered. This order is complete.",
    );
    expect(state.timers.size).toBe(0);
    expect(
      state.requests.filter(
        (request) =>
          request.method === "GET" &&
          request.url === "/api/orders/ord-live/stream",
      ),
    ).toHaveLength(1);
    expect(
      state.requests.filter(
        (request) =>
          request.method === "GET" && request.url === "/api/orders/ord-live",
      ),
    ).toHaveLength(1);
  });

  it("honors reduced motion and keeps cart focus inside the visible drawer", async () => {
    expect(cssSource).toContain("transition: transform 220ms ease, visibility 0s linear 220ms");
    expect(cssSource).toContain("transition: transform 220ms ease, visibility 0s linear 0s");
    expect(cssSource).toContain("transition-delay: 0ms !important");

    const harness = createHarness({ reducedMotion: true });
    const { byId, doc } = harness;
    await byId("hero-browse").click();
    expect(byId("restaurants-section").scrollOptions).toContainEqual({
      behavior: "auto",
      block: "start",
    });

    byId("cart-button").focus();
    await byId("cart-button").click();
    expect(doc.activeElement).toBe(byId("cart-close"));
    expect(byId("cart-drawer").getAttribute("aria-hidden")).toBe("false");
    await byId("cart-close").click();
    expect(doc.activeElement).toBe(byId("cart-button"));
    expect(byId("cart-drawer").getAttribute("aria-hidden")).toBe("true");
  });
});
