import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, Script } from "node:vm";
import { describe, expect, it } from "vitest";

const appSource = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), "../public/genie/app.js"),
  "utf8",
);

class FakeElement {
  id: string;
  textContent = "";
  hidden = false;
  disabled = false;
  value = "";
  className = "";
  scrollTop = 0;
  scrollHeight = 0;
  open = false;
  children: FakeElement[] = [];
  listeners = new Map<
    string,
    (event: { preventDefault(): void }) => unknown
  >();

  constructor(id: string) {
    this.id = id;
  }

  replaceChildren(...children: FakeElement[]): void {
    this.children = children;
  }

  append(...children: FakeElement[]): void {
    this.children.push(...children);
  }

  get childElementCount(): number {
    return this.children.length;
  }

  addEventListener(
    type: string,
    listener: (event: { preventDefault(): void }) => unknown,
  ): void {
    this.listeners.set(type, listener);
  }

  requestSubmit(): void {
    void this.listeners.get("submit")?.({ preventDefault() {} });
  }
}

const elementIds = [
  "auth-status",
  "start-demo",
  "token-form",
  "token-input",
  "connect-button",
  "profile-card",
  "profile-diet",
  "profile-city",
  "profile-budget",
  "profile-allergens",
  "disconnect-button",
  "chat-status",
  "messages",
  "trace-panel",
  "trace-list",
  "chat-form",
  "message-input",
  "send-button",
  "cart-status",
  "cart-items",
  "cart-total",
];

async function waitFor(
  predicate: () => boolean,
  attempts = 100,
): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("timed out waiting for Genie frontend state");
}

function response(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

describe("Genie web session handling", () => {
  it("clears the browser session when Genie chat returns 401", async () => {
    const elements = new Map(
      elementIds.map((id) => [id, new FakeElement(id)] as const),
    );
    const storage = new Map<string, string>([
      ["twiggy_genie_token", "expired-token"],
    ]);
    const fetchCalls: Array<{
      url: string;
      method?: string;
      headers?: Record<string, string>;
    }> = [];
    const document = {
      getElementById(id: string) {
        return elements.get(id) ?? null;
      },
      createElement() {
        return new FakeElement("");
      },
    };
    const sessionStorage = {
      getItem(key: string) {
        return storage.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        storage.set(key, value);
      },
      removeItem(key: string) {
        storage.delete(key);
      },
    };
    const fetch = async (
      url: string,
      init: {
        method?: string;
        headers?: Record<string, string>;
        body?: string;
      } = {},
    ) => {
      fetchCalls.push({
        url,
        ...(init.method === undefined ? {} : { method: init.method }),
        ...(init.headers === undefined ? {} : { headers: init.headers }),
      });
      if (url === "/api/profile") {
        return response(200, {
          diet: "veg",
          city: "Pune",
          budget: 600,
          allergens: [],
        });
      }
      if (url === "/api/cart") {
        return response(200, {
          restaurantId: null,
          items: [],
          total: 0,
        });
      }
      if (url === "/api/genie/chat/stream") {
        return response(401, { error: "unauthorized" });
      }
      throw new Error(`unexpected fetch URL: ${url}`);
    };

    const context = createContext({
      document,
      sessionStorage,
      fetch,
      console,
    });
    new Script(appSource, { filename: "app.js" }).runInContext(context);

    const authStatus = elements.get("auth-status");
    const chatStatus = elements.get("chat-status");
    const messageInput = elements.get("message-input");
    const sendButton = elements.get("send-button");
    if (!authStatus || !chatStatus || !messageInput || !sendButton) {
      throw new Error("expected Genie frontend elements");
    }
    await waitFor(
      () =>
        authStatus.textContent === "Connected." && sendButton.disabled === false,
    );
    expect(storage.get("twiggy_genie_token")).toBe("expired-token");

    messageInput.value = "hello";
    const submit = elements.get("chat-form")?.listeners.get("submit");
    if (!submit) throw new Error("expected chat submit handler");
    await submit({ preventDefault() {} });

    expect(storage.has("twiggy_genie_token")).toBe(false);
    expect(authStatus.textContent).toBe(
      "Your session has ended. Start a demo or sign in again.",
    );
    expect(chatStatus.textContent).toBe(
      "Start demo or connect a token to chat.",
    );
    expect(elements.get("profile-card")?.hidden).toBe(true);
    expect(elements.get("start-demo")?.hidden).toBe(false);
    expect(messageInput.disabled).toBe(true);
    expect(sendButton.disabled).toBe(true);
    expect(fetchCalls.find((call) => call.url === "/api/genie/chat/stream")).toEqual({
      url: "/api/genie/chat/stream",
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "text/event-stream",
        authorization: "Bearer expired-token",
      },
    });
  });
});
