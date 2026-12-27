export const EVAL_TOKEN_PATH = "/api/eval/token";
export const MCP_PATH = "/mcp";
export const GENIE_PATH = "/genie";
export const GENIE_CHAT_PATH = "/api/genie/chat";
export const GENIE_CHAT_STREAM_PATH = "/api/genie/chat/stream";
export const GENIE_CONTEXT_PATH = "/api/genie/context";
export const GENIE_CONVERSATIONS_PATH = "/api/genie/conversations";
export const SIGNUP_PATH = "/api/auth/signup";
export const LOGIN_PATH = "/api/auth/login";
export const LOGOUT_PATH = "/api/auth/logout";
export const PROFILE_PATH = "/api/profile";
export const RESTAURANTS_PATH = "/api/restaurants";
export const RESTAURANT_MENU_PATH_SUFFIX = "/menu";
export const CART_PATH = "/api/cart";
export const CART_ITEMS_PATH = "/api/cart/items";
export const CART_ITEM_PATH_PREFIX = "/api/cart/items";
export const ORDERS_PATH = "/api/orders";
export const ORDER_PREVIEW_PATH = "/api/orders/preview";
export const GROUPS_PATH = "/api/groups";
export const GROUP_JOIN_PATH = "/api/groups/join";

export const MCP_TOOL_NAMES = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
] as const;
