import { CITIES } from "../validation.js";
import { MCP_TOOL_NAMES } from "../contract.js";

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

export type GenieToolSchemaName =
  | (typeof MCP_TOOL_NAMES)[number]
  | "update_cart_item"
  | "clear_cart";
export type GenieToolName = GenieToolSchemaName;

export type GenieToolParameters = {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties: false;
};

export const GENIE_TOOL_SCHEMAS = {
  search_restaurants: {
    type: "object",
    properties: {
      q: { type: "string", maxLength: 100 },
      cuisine: { type: "string", enum: [...CUISINES] },
      city: { type: "string", enum: [...CITIES] },
      priceBand: { type: "number", enum: [1, 2, 3] },
      minRating: { type: "number", minimum: 0, maximum: 5 },
      maxEta: { type: "integer", minimum: 1, maximum: 240 },
      openOnly: { type: "boolean", default: false },
      limit: { type: "integer", minimum: 1, maximum: 50, default: 20 },
    },
    additionalProperties: false,
  },
  get_menu: {
    type: "object",
    properties: {
      restaurantId: { type: "string", minLength: 1, maxLength: 64 },
    },
    required: ["restaurantId"],
    additionalProperties: false,
  },
  add_to_cart: {
    type: "object",
    properties: {
      dishId: { type: "string", minLength: 1, maxLength: 64 },
      quantity: { type: "integer", minimum: 1, maximum: 10 },
    },
    required: ["dishId", "quantity"],
    additionalProperties: false,
  },
  view_cart: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
  preview_order: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
  place_order: {
    type: "object",
    properties: {
      confirmationId: { type: "string", minLength: 1, maxLength: 64 },
      acknowledgeHighValue: { type: "boolean" },
      acknowledgeOverBudget: { type: "boolean" },
    },
    required: ["confirmationId"],
    additionalProperties: false,
  },
  track_order: {
    type: "object",
    properties: {
      orderId: { type: "string", minLength: 1, maxLength: 64 },
    },
    required: ["orderId"],
    additionalProperties: false,
  },
  cancel_order: {
    type: "object",
    properties: {
      orderId: { type: "string", minLength: 1, maxLength: 64 },
    },
    required: ["orderId"],
    additionalProperties: false,
  },
  update_cart_item: {
    type: "object",
    properties: {
      dishId: { type: "string", minLength: 1, maxLength: 64 },
      quantity: { type: "integer", minimum: 0, maximum: 10 },
    },
    required: ["dishId", "quantity"],
    additionalProperties: false,
  },
  clear_cart: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
} as const satisfies Record<GenieToolSchemaName, GenieToolParameters>;

export const GENIE_TOOL_NAMES: GenieToolName[] = [
  ...MCP_TOOL_NAMES,
  "update_cart_item",
  "clear_cart",
];

const GENIE_TOOL_DESCRIPTIONS: Record<GenieToolSchemaName, string> = {
  search_restaurants:
    "Search restaurants by text, cuisine, city, price band, rating, ETA, or open status. maxEta is delivery minutes (1-240), not a rupee budget.",
  get_menu: "Get a restaurant's details and full menu.",
  add_to_cart:
    "Add a dish to the cart. The route enforces profile guardrails and restaurant-open checks.",
  view_cart: "View the current cart, its line totals, and its total.",
  preview_order:
    "Preview the current cart and create a single-use confirmation id.",
  place_order:
    "Place an order using a confirmation id from preview_order, with required acknowledgements when needed.",
  track_order: "Track an order's current clock-derived status.",
  cancel_order:
    "Cancel an order while its current status still allows cancellation.",
  update_cart_item:
    "Set a cart item's quantity from 0 to 10; 0 removes the item.",
  clear_cart: "Remove all items from the cart.",
};

export type GenieToolDefinition = {
  name: GenieToolName;
  description: string;
  parameters: GenieToolParameters;
};

export const GENIE_TOOL_DEFINITIONS: GenieToolDefinition[] =
  GENIE_TOOL_NAMES.map((name) => ({
    name,
    description: GENIE_TOOL_DESCRIPTIONS[name],
    parameters: GENIE_TOOL_SCHEMAS[name],
  }));
