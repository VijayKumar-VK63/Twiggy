import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { FastifyInstance, HTTPMethods } from "fastify";
import { z } from "zod";
import {
  CART_ITEMS_PATH,
  CART_PATH,
  ORDER_PREVIEW_PATH,
  ORDERS_PATH,
  RESTAURANTS_PATH,
  RESTAURANT_MENU_PATH_SUFFIX,
} from "../contract.js";
import { CITIES } from "../validation.js";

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

type RouteCall = {
  method: HTTPMethods;
  url: string;
  authorization: string;
  payload?: Record<string, unknown>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function callRoute(
  app: FastifyInstance,
  call: RouteCall,
): Promise<ToolResult> {
  const response = await app.inject({
    method: call.method,
    url: call.url,
    headers: { authorization: call.authorization },
    ...(call.payload === undefined ? {} : { payload: call.payload }),
  });

  let parsed: unknown;
  try {
    parsed = response.json();
  } catch {
    parsed = undefined;
  }

  if (response.statusCode >= 400) {
    const message =
      isRecord(parsed) && typeof parsed.error === "string"
        ? parsed.error
        : response.body;
    return {
      isError: true,
      content: [{ type: "text", text: message }],
    };
  }

  if (!isRecord(parsed)) {
    return {
      isError: true,
      content: [
        { type: "text", text: response.body || "invalid route response" },
      ],
    };
  }

  return {
    content: [{ type: "text", text: JSON.stringify(parsed) }],
    structuredContent: parsed,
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
    async (args) => {
      const query = new URLSearchParams();
      if (args.q !== undefined) query.set("q", args.q);
      if (args.cuisine !== undefined) query.set("cuisine", args.cuisine);
      if (args.city !== undefined) query.set("city", args.city);
      if (args.priceBand !== undefined) {
        query.set("priceBand", String(args.priceBand));
      }
      if (args.minRating !== undefined) {
        query.set("minRating", String(args.minRating));
      }
      if (args.maxEta !== undefined) query.set("maxEta", String(args.maxEta));
      query.set("openOnly", args.openOnly ? "true" : "false");
      query.set("limit", String(args.limit));
      return callRoute(app, {
        method: "GET",
        url: `${RESTAURANTS_PATH}?${query.toString()}`,
        authorization,
      });
    },
  );

  server.registerTool(
    "get_menu",
    {
      description: "Get a restaurant's details and full menu.",
      inputSchema: menuInput,
      outputSchema: menuOutput,
    },
    async (args) =>
      callRoute(app, {
        method: "GET",
        url: `${RESTAURANTS_PATH}/${encodeURIComponent(args.restaurantId)}${RESTAURANT_MENU_PATH_SUFFIX}`,
        authorization,
      }),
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
      callRoute(app, {
        method: "POST",
        url: CART_ITEMS_PATH,
        authorization,
        payload: { dishId: args.dishId, quantity: args.quantity },
      }),
  );

  server.registerTool(
    "view_cart",
    {
      description: "View the current cart, its line totals, and its total.",
      inputSchema: emptyInput,
      outputSchema: cartOutput,
    },
    async () =>
      callRoute(app, {
        method: "GET",
        url: CART_PATH,
        authorization,
      }),
  );

  server.registerTool(
    "preview_order",
    {
      description:
        "Preview the current cart and create a single-use confirmation id.",
      inputSchema: emptyInput,
      outputSchema: previewOutput,
    },
    async () =>
      callRoute(app, {
        method: "POST",
        url: ORDER_PREVIEW_PATH,
        authorization,
      }),
  );

  server.registerTool(
    "place_order",
    {
      description:
        "Place an order using a confirmation id from preview_order, with required acknowledgements when needed.",
      inputSchema: placeOrderInput,
      outputSchema: placeOutput,
    },
    async (args) => {
      const payload: Record<string, unknown> = {
        confirmationId: args.confirmationId,
      };
      if (args.acknowledgeHighValue !== undefined) {
        payload.acknowledgeHighValue = args.acknowledgeHighValue;
      }
      if (args.acknowledgeOverBudget !== undefined) {
        payload.acknowledgeOverBudget = args.acknowledgeOverBudget;
      }
      return callRoute(app, {
        method: "POST",
        url: ORDERS_PATH,
        authorization,
        payload,
      });
    },
  );

  server.registerTool(
    "track_order",
    {
      description: "Track an order's current clock-derived status.",
      inputSchema: orderIdInput,
      outputSchema: orderOutput,
    },
    async (args) =>
      callRoute(app, {
        method: "GET",
        url: `${ORDERS_PATH}/${encodeURIComponent(args.orderId)}`,
        authorization,
      }),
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
      callRoute(app, {
        method: "POST",
        url: `${ORDERS_PATH}/${encodeURIComponent(args.orderId)}/cancel`,
        authorization,
      }),
  );
}
