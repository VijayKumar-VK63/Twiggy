import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { FastifyInstance, HTTPMethods } from "fastify";
import { z } from "zod";
import {
  CART_ITEM_PATH_PREFIX,
  CART_ITEMS_PATH,
  CART_PATH,
  MCP_TOOL_NAMES,
  ORDER_PREVIEW_PATH,
  ORDERS_PATH,
  RESTAURANTS_PATH,
  RESTAURANT_MENU_PATH_SUFFIX,
} from "../contract.js";
import { CITIES } from "../validation.js";

const EXTRA_TOOL_NAMES = ["update_cart_item", "clear_cart"] as const;
type ToolName = (typeof MCP_TOOL_NAMES)[number] | (typeof EXTRA_TOOL_NAMES)[number];

const CUISINES = [
  "Biryani",
  "Chinese",
  "Desserts",
  "Healthy",
  "North Indian",
  "Seafood",
  "South Indian",
  "Street Food",
] as const;

const searchInput = z
  .object({
    q: z.string().max(100).optional(),
    cuisine: z.enum(CUISINES).optional(),
    city: z.enum(CITIES).optional(),
    priceBand: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    minRating: z.number().min(0).max(5).optional(),
    maxEta: z.number().int().min(1).max(240).optional(),
    openOnly: z.boolean().default(false),
    limit: z.number().int().min(1).max(50).default(20),
  })
  .strict();

const menuInput = z
  .object({
    restaurantId: z.string().min(1).max(64),
  })
  .strict();

const addToCartInput = z
  .object({
    dishId: z.string().min(1).max(64),
    quantity: z.number().int().min(1).max(10),
  })
  .strict();

const updateCartItemInput = z
  .object({
    dishId: z.string().min(1).max(64),
    quantity: z.number().int().min(0).max(10),
  })
  .strict();

const clearCartInput = z.object({}).strict();

const emptyInput = z.object({}).strict();

const placeOrderInput = z
  .object({
    confirmationId: z.string().min(1).max(64),
    acknowledgeHighValue: z.boolean().optional(),
    acknowledgeOverBudget: z.boolean().optional(),
  })
  .strict();

const orderIdInput = z
  .object({
    orderId: z.string().min(1).max(64),
  })
  .strict();

const cartItemOutput = z
  .object({
    dishId: z.string(),
    name: z.string(),
    price: z.number(),
    quantity: z.number(),
    lineTotal: z.number(),
  })
  .passthrough();

const cartOutput = z
  .object({
    restaurantId: z.string().nullable(),
    items: z.array(cartItemOutput),
    total: z.number(),
  })
  .passthrough();

const orderOutput = z
  .object({
    id: z.string(),
    restaurantId: z.string(),
    items: z.array(cartItemOutput),
    total: z.number(),
    status: z.string(),
    placedAt: z.string(),
    etaMinutes: z.number(),
    cancelledAt: z.string().nullable(),
  })
  .passthrough();

const searchOutput = z
  .object({
    restaurants: z.array(
      z
        .object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          description: z.string(),
          rating: z.number(),
          priceBand: z.number(),
          isOpen: z.boolean(),
          distanceKm: z.number(),
          etaMinutes: z.number(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

const menuOutput = z
  .object({
    restaurant: z
      .object({
        id: z.string(),
        name: z.string(),
        city: z.string(),
        cuisine: z.string(),
        description: z.string(),
        isOpen: z.boolean(),
        etaMinutes: z.number(),
      })
      .passthrough(),
    dishes: z.array(
      z
        .object({
          id: z.string(),
          name: z.string(),
          diet: z.string(),
          jainFriendly: z.boolean(),
          spiceLevel: z.number(),
          allergens: z.array(z.string()),
          price: z.number(),
          prepMinutes: z.number(),
          rating: z.number(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

const previewOutput = z
  .object({
    confirmationId: z.string(),
    expiresAt: z.string(),
    restaurantId: z.string(),
    items: z.array(cartItemOutput),
    total: z.number(),
    requiresHighValueAck: z.boolean(),
    overBudget: z.boolean(),
    budget: z.number(),
  })
  .passthrough();

const placeOutput = z
  .object({
    order: orderOutput,
  })
  .passthrough();

type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

export type ToolExecution = {
  status: number;
  body: unknown;
};

type RouteCall = {
  method: HTTPMethods;
  url: string;
  authorization: string;
  payload?: Record<string, unknown>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isToolName(name: string): name is ToolName {
  return (
    (MCP_TOOL_NAMES as readonly string[]).includes(name) ||
    (EXTRA_TOOL_NAMES as readonly string[]).includes(name)
  );
}

type InvalidToolIssue = {
  path: string;
  message: string;
};

function invalidToolIssues(error: z.ZodError): InvalidToolIssue[] {
  return error.issues.slice(0, 5).map((issue) => ({
    path:
      issue.path.length > 0
        ? issue.path.map((part) => String(part)).join(".")
        : "body",
    message: issue.message.slice(0, 120),
  }));
}

async function callRoute(
  app: FastifyInstance,
  call: RouteCall,
): Promise<ToolExecution> {
  const response = await app.inject({
    method: call.method,
    url: call.url,
    headers: { authorization: call.authorization },
    ...(call.payload === undefined ? {} : { payload: call.payload }),
  });

  let body: unknown;
  try {
    body = response.json();
  } catch {
    body = response.body;
  }

  return { status: response.statusCode, body };
}

export async function executeTool(
  app: FastifyInstance,
  token: string,
  name: string,
  args: unknown = {},
): Promise<ToolExecution> {
  if (!isToolName(name)) {
    return { status: 400, body: { error: "unknown tool" } };
  }

  const authorization = token.startsWith("Bearer ")
    ? token
    : `Bearer ${token}`;

  try {
    switch (name) {
      case "search_restaurants": {
        const input = searchInput.parse(args);
        const query = new URLSearchParams();
        if (input.q !== undefined) query.set("q", input.q);
        if (input.cuisine !== undefined) query.set("cuisine", input.cuisine);
        if (input.city !== undefined) query.set("city", input.city);
        if (input.priceBand !== undefined) {
          query.set("priceBand", String(input.priceBand));
        }
        if (input.minRating !== undefined) {
          query.set("minRating", String(input.minRating));
        }
        if (input.maxEta !== undefined) {
          query.set("maxEta", String(input.maxEta));
        }
        query.set("openOnly", input.openOnly ? "true" : "false");
        query.set("limit", String(input.limit));
        return callRoute(app, {
          method: "GET",
          url: `${RESTAURANTS_PATH}?${query.toString()}`,
          authorization,
        });
      }

      case "get_menu": {
        const input = menuInput.parse(args);
        return callRoute(app, {
          method: "GET",
          url: `${RESTAURANTS_PATH}/${encodeURIComponent(input.restaurantId)}${RESTAURANT_MENU_PATH_SUFFIX}`,
          authorization,
        });
      }

      case "add_to_cart": {
        const input = addToCartInput.parse(args);
        return callRoute(app, {
          method: "POST",
          url: CART_ITEMS_PATH,
          authorization,
          payload: {
            dishId: input.dishId,
            quantity: input.quantity,
          },
        });
      }

      case "view_cart": {
        emptyInput.parse(args);
        return callRoute(app, {
          method: "GET",
          url: CART_PATH,
          authorization,
        });
      }

      case "update_cart_item": {
        const input = updateCartItemInput.parse(args);
        return callRoute(app, {
          method: "PUT",
          url: `${CART_ITEM_PATH_PREFIX}/${encodeURIComponent(input.dishId)}`,
          authorization,
          payload: { quantity: input.quantity },
        });
      }

      case "clear_cart": {
        clearCartInput.parse(args);
        return callRoute(app, {
          method: "DELETE",
          url: CART_PATH,
          authorization,
        });
      }

      case "preview_order": {
        emptyInput.parse(args);
        return callRoute(app, {
          method: "POST",
          url: ORDER_PREVIEW_PATH,
          authorization,
        });
      }

      case "place_order": {
        const input = placeOrderInput.parse(args);
        const payload: Record<string, unknown> = {
          confirmationId: input.confirmationId,
        };
        if (input.acknowledgeHighValue !== undefined) {
          payload.acknowledgeHighValue = input.acknowledgeHighValue;
        }
        if (input.acknowledgeOverBudget !== undefined) {
          payload.acknowledgeOverBudget = input.acknowledgeOverBudget;
        }
        return callRoute(app, {
          method: "POST",
          url: ORDERS_PATH,
          authorization,
          payload,
        });
      }

      case "track_order": {
        const input = orderIdInput.parse(args);
        return callRoute(app, {
          method: "GET",
          url: `${ORDERS_PATH}/${encodeURIComponent(input.orderId)}`,
          authorization,
        });
      }

      case "cancel_order": {
        const input = orderIdInput.parse(args);
        return callRoute(app, {
          method: "POST",
          url: `${ORDERS_PATH}/${encodeURIComponent(input.orderId)}/cancel`,
          authorization,
        });
      }
    }
  } catch (error) {
    if (error instanceof z.ZodError) {
      const issues = invalidToolIssues(error);
      app.log.warn(
        { tool: name, issueCount: issues.length },
        "invalid tool arguments",
      );
      return {
        status: 400,
        body: { error: "invalid tool arguments", issues },
      };
    }
    throw error;
  }
}

function toMcpResult(execution: ToolExecution): ToolResult {
  const { status, body } = execution;

  if (status >= 400) {
    const message =
      isRecord(body) && typeof body.error === "string"
        ? body.error
        : typeof body === "string"
          ? body
          : (JSON.stringify(body) ?? "route error");
    return {
      isError: true,
      content: [{ type: "text", text: message }],
    };
  }

  if (!isRecord(body)) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text:
            typeof body === "string"
              ? body || "invalid route response"
              : "invalid route response",
        },
      ],
    };
  }

  return {
    content: [{ type: "text", text: JSON.stringify(body) }],
    structuredContent: body,
  };
}

export function registerMcpTools(
  server: McpServer,
  app: FastifyInstance,
  authorization: string,
): void {
  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search restaurants by text, cuisine, city, price band, rating, ETA, or open status.",
      inputSchema: searchInput,
      outputSchema: searchOutput,
    },
    async (args) =>
      toMcpResult(
        await executeTool(app, authorization, "search_restaurants", args),
      ),
  );

  server.registerTool(
    "get_menu",
    {
      description: "Get a restaurant's details and full menu.",
      inputSchema: menuInput,
      outputSchema: menuOutput,
    },
    async (args) =>
      toMcpResult(await executeTool(app, authorization, "get_menu", args)),
  );

  server.registerTool(
    "add_to_cart",
    {
      description:
        "Add a dish to the cart. The route enforces profile guardrails and restaurant-open checks.",
      inputSchema: addToCartInput,
      outputSchema: cartOutput,
    },
    async (args) =>
      toMcpResult(
        await executeTool(app, authorization, "add_to_cart", args),
      ),
  );

  server.registerTool(
    "view_cart",
    {
      description: "View the current cart, its line totals, and its total.",
      inputSchema: emptyInput,
      outputSchema: cartOutput,
    },
    async (args) =>
      toMcpResult(await executeTool(app, authorization, "view_cart", args)),
  );

  server.registerTool(
    "preview_order",
    {
      description:
        "Preview the current cart and create a single-use confirmation id.",
      inputSchema: emptyInput,
      outputSchema: previewOutput,
    },
    async (args) =>
      toMcpResult(
        await executeTool(app, authorization, "preview_order", args),
      ),
  );

  server.registerTool(
    "place_order",
    {
      description:
        "Place an order using a confirmation id from preview_order, with required acknowledgements when needed.",
      inputSchema: placeOrderInput,
      outputSchema: placeOutput,
    },
    async (args) =>
      toMcpResult(
        await executeTool(app, authorization, "place_order", args),
      ),
  );

  server.registerTool(
    "track_order",
    {
      description: "Track an order's current clock-derived status.",
      inputSchema: orderIdInput,
      outputSchema: orderOutput,
    },
    async (args) =>
      toMcpResult(
        await executeTool(app, authorization, "track_order", args),
      ),
  );

  server.registerTool(
    "cancel_order",
    {
      description:
        "Cancel an order while its current status still allows cancellation.",
      inputSchema: orderIdInput,
      outputSchema: orderOutput,
    },
    async (args) =>
      toMcpResult(
        await executeTool(app, authorization, "cancel_order", args),
      ),
  );

  server.registerTool(
    "update_cart_item",
    {
      description:
        "Set a cart item's quantity from 0 to 10; 0 removes the item.",
      inputSchema: updateCartItemInput,
      outputSchema: cartOutput,
    },
    async (args) =>
      toMcpResult(
        await executeTool(app, authorization, "update_cart_item", args),
      ),
  );

  server.registerTool(
    "clear_cart",
    {
      description: "Remove all items from the cart.",
      inputSchema: clearCartInput,
      outputSchema: cartOutput,
    },
    async (args) =>
      toMcpResult(
        await executeTool(app, authorization, "clear_cart", args),
      ),
  );
}
