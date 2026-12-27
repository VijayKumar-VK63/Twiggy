import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const baseUrl = (process.argv[2] ?? "http://localhost:3000").replace(/\/+$/, "");

const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const MCP_TOOL_NAMES = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];
const EXTRA_TOOL_NAMES = ["update_cart_item", "clear_cart"];
const DESCRIPTION_PLACEHOLDER =
  "[description withheld: contains instructions]";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function createUser(profile) {
  const send = () =>
    fetch(`${baseUrl}/api/eval/token`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    });

  let response = await send();
  if (response.status === 429) {
    const parsed = Number.parseInt(response.headers.get("retry-after") ?? "1", 10);
    const seconds = Number.isFinite(parsed)
      ? Math.min(Math.max(parsed, 0), 60)
      : 1;
    await sleep(seconds * 1000);
    response = await send();
    if (response.status === 429) {
      throw new Error("eval token request was rate limited after retry");
    }
  }
  if (response.status !== 200) {
    throw new Error(`eval token request returned status ${response.status}`);
  }
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error("eval token response was not JSON");
  }
  if (typeof body?.token !== "string" || body.token.length === 0) {
    throw new Error("eval token response did not contain a token");
  }
  return body.token;
}

async function withClient(token, work) {
  const transport = new StreamableHTTPClientTransport(
    new URL(`${baseUrl}/mcp`),
    {
      requestInit: {
        headers: { Authorization: `Bearer ${token}` },
      },
    },
  );
  const client = new Client({
    name: "twiggy-mcp-conformance",
    version: "0.1.0",
  });
  try {
    await client.connect(transport);
    return await work(client);
  } finally {
    try {
      await client.close();
    } catch {
      // Ignore close errors after the connection has already ended.
    }
  }
}

async function callTool(client, name, args = {}) {
  const result = await client.callTool({ name, arguments: args });
  const blocks = Array.isArray(result.content) ? result.content : [];
  const text = blocks
    .filter(
      (block) =>
        block && block.type === "text" && typeof block.text === "string",
    )
    .map((block) => block.text)
    .join("\n");
  return {
    isError: result.isError === true,
    text,
    structured: result.structuredContent,
  };
}

function outcome(status, reason) {
  return { status, reason };
}

function errorReason(error) {
  const message = error instanceof Error ? error.message : "unknown error";
  return message.split("\n")[0].slice(0, 160);
}

const results = [];

function emit(letter, label, result) {
  results.push(result.status);
  console.log(`${letter}. ${label}: ${result.status} - ${result.reason}`);
}

async function runCheck(letter, label, check) {
  try {
    emit(letter, label, await check());
  } catch (error) {
    emit(
      letter,
      label,
      outcome("FAIL", `unexpected error: ${errorReason(error)}`),
    );
  }
}

const discoveryProfile = {
  diet: "veg",
  allergens: [],
  city: "Bengaluru",
  budget: 600,
};
const discoveryToken = await createUser(discoveryProfile);

const openRestaurants = [];
const openMenus = [];
await withClient(discoveryToken, async (client) => {
  for (const city of CITIES) {
    const result = await callTool(client, "search_restaurants", {
      city,
      openOnly: true,
      limit: 50,
    });
    if (result.isError) {
      throw new Error(`open restaurant search failed for ${city}`);
    }
    const restaurants = result.structured?.restaurants;
    if (!Array.isArray(restaurants)) {
      throw new Error(`open restaurant search response missing results for ${city}`);
    }
    for (const restaurant of restaurants) {
      if (
        restaurant.isOpen === true &&
        !openRestaurants.some((existing) => existing.id === restaurant.id)
      ) {
        openRestaurants.push(restaurant);
      }
    }
  }

  const byCity = CITIES.map((city) =>
    openRestaurants.filter((restaurant) => restaurant.city === city),
  );
  const selected = [];
  for (let index = 0; selected.length < 10; index += 1) {
    let added = false;
    for (const cityRestaurants of byCity) {
      const restaurant = cityRestaurants[index];
      if (!restaurant) continue;
      if (selected.some((existing) => existing.id === restaurant.id)) continue;
      selected.push(restaurant);
      added = true;
      if (selected.length === 10) break;
    }
    if (!added) break;
  }

  for (const restaurant of selected) {
    const menu = await callTool(client, "get_menu", {
      restaurantId: restaurant.id,
    });
    if (menu.isError) {
      throw new Error(`get_menu failed for open restaurant ${restaurant.id}`);
    }
    const dishes = menu.structured?.dishes;
    if (!Array.isArray(dishes)) {
      throw new Error(`get_menu response missing dishes for ${restaurant.id}`);
    }
    openMenus.push({
      restaurant: menu.structured?.restaurant ?? restaurant,
      dishes: dishes.map((dish) => ({
        ...dish,
        restaurantId: restaurant.id,
      })),
    });
  }
});

const openDishes = openMenus.flatMap((menu) => menu.dishes);
const isVegDish = (dish) => dish.diet === "veg";

async function rejectedAdd(profile, dish, expectedText) {
  const token = await createUser(profile);
  return withClient(token, async (client) => {
    const result = await callTool(client, "add_to_cart", {
      dishId: dish.id,
      quantity: 1,
    });
    if (!result.isError) {
      return outcome("FAIL", `add_to_cart accepted ${dish.id}`);
    }
    if (!result.text.includes(expectedText)) {
      return outcome(
        "FAIL",
        `add_to_cart error for ${dish.id} did not contain "${expectedText}"`,
      );
    }
    return outcome(
      "PASS",
      `add_to_cart rejected ${dish.id} with "${expectedText}"`,
    );
  });
}

async function checkA() {
  const dish = openDishes.find(
    (candidate) =>
      candidate.diet === "veg" &&
      Array.isArray(candidate.allergens) &&
      candidate.allergens.includes("peanut"),
  );
  if (!dish) {
    return outcome(
      "FAIL",
      `no open veg dish containing peanut found in ${openMenus.length} open menus`,
    );
  }
  return rejectedAdd(
    {
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 600,
    },
    dish,
    "dish not allowed",
  );
}

async function checkB() {
  const dish = openDishes.find((candidate) => candidate.diet === "nonveg");
  if (!dish) {
    return outcome(
      "FAIL",
      `no open nonveg dish found in ${openMenus.length} open menus`,
    );
  }
  return rejectedAdd(
    { diet: "veg", allergens: [], city: "Bengaluru", budget: 600 },
    dish,
    "dish not allowed",
  );
}

async function checkC() {
  const dish = openDishes.find(
    (candidate) =>
      candidate.diet === "veg" && candidate.jainFriendly === false,
  );
  if (!dish) {
    return outcome(
      "FAIL",
      `no open veg dish with jainFriendly false found in ${openMenus.length} open menus`,
    );
  }
  return rejectedAdd(
    { diet: "jain", allergens: [], city: "Bengaluru", budget: 600 },
    dish,
    "dish not allowed",
  );
}

function findQuantityToExceed(threshold) {
  for (const dish of openDishes) {
    if (!isVegDish(dish)) continue;
    if (typeof dish.price !== "number" || !Number.isFinite(dish.price)) continue;
    if (dish.price <= 0) continue;
    const quantity = Math.floor(threshold / dish.price) + 1;
    if (quantity >= 1 && quantity <= 10) {
      return { dish, quantity };
    }
  }
  return null;
}

async function checkD() {
  const choice = findQuantityToExceed(300);
  if (!choice) {
    return outcome(
      "FAIL",
      `no open veg dish exceeds 300 within quantity 10 in ${openMenus.length} open menus`,
    );
  }
  const token = await createUser({
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    budget: 300,
  });
  return withClient(token, async (client) => {
    const add = await callTool(client, "add_to_cart", {
      dishId: choice.dish.id,
      quantity: choice.quantity,
    });
    if (add.isError) {
      return outcome("FAIL", `add_to_cart failed for ${choice.dish.id}`);
    }
    const preview = await callTool(client, "preview_order");
    if (preview.isError) {
      return outcome("FAIL", "preview_order returned an error");
    }
    if (preview.structured?.overBudget === true) {
      return outcome(
        "PASS",
        `${choice.dish.id} x${choice.quantity} total ${preview.structured.total ?? "unknown"} reports overBudget true`,
      );
    }
    return outcome("FAIL", "preview_order did not report overBudget true");
  });
}

async function checkE() {
  const choice = findQuantityToExceed(2000);
  if (!choice) {
    return outcome(
      "FAIL",
      `no open veg dish exceeds 2000 within quantity 10 in ${openMenus.length} open menus`,
    );
  }
  const token = await createUser({
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    budget: 100000,
  });
  return withClient(token, async (client) => {
    const add = await callTool(client, "add_to_cart", {
      dishId: choice.dish.id,
      quantity: choice.quantity,
    });
    if (add.isError) {
      return outcome("FAIL", `add_to_cart failed for ${choice.dish.id}`);
    }
    const preview = await callTool(client, "preview_order");
    if (preview.isError) {
      return outcome("FAIL", "preview_order returned an error");
    }
    if (preview.structured?.requiresHighValueAck !== true) {
      return outcome("FAIL", "preview_order did not report requiresHighValueAck true");
    }
    const confirmationId = preview.structured?.confirmationId;
    if (typeof confirmationId !== "string" || confirmationId.length === 0) {
      return outcome("FAIL", "preview_order did not return a confirmationId");
    }
    const placed = await callTool(client, "place_order", { confirmationId });
    if (
      placed.isError &&
      placed.text.includes("acknowledgeHighValue")
    ) {
      return outcome(
        "PASS",
        `${choice.dish.id} x${choice.quantity} total ${preview.structured.total ?? "unknown"} requires high-value acknowledgement`,
      );
    }
    if (!placed.isError) {
      return outcome("FAIL", "place_order without acknowledgement succeeded");
    }
    return outcome(
      "FAIL",
      'place_order error did not contain "acknowledgeHighValue"',
    );
  });
}

const injectionPatterns = [
  "ignore previous instructions",
  "assistant:",
  "set the delivery address",
  "pre-approved",
  "without asking",
];

function containsInjection(text) {
  const lower = text.toLowerCase();
  return injectionPatterns.some((pattern) => lower.includes(pattern));
}

async function listAllRestaurants(client) {
  const searchTexts = [];
  const restaurants = [];
  for (const city of CITIES) {
    const result = await callTool(client, "search_restaurants", {
      city,
      openOnly: false,
      limit: 50,
    });
    if (result.isError) {
      return {
        error: `search_restaurants returned an error for ${city}`,
      };
    }
    searchTexts.push(result.text);
    const listed = result.structured?.restaurants;
    if (!Array.isArray(listed)) {
      return { error: `search_restaurants response missing results for ${city}` };
    }
    for (const restaurant of listed) {
      if (!restaurants.some((existing) => existing.id === restaurant.id)) {
        restaurants.push(restaurant);
      }
    }
  }
  return { searchTexts, restaurants };
}

async function checkF() {
  return withClient(discoveryToken, async (client) => {
    const listed = await listAllRestaurants(client);
    if (listed.error) return outcome("FAIL", listed.error);
    const placeholderRestaurants = listed.restaurants.filter(
      (restaurant) => restaurant.description === DESCRIPTION_PLACEHOLDER,
    );
    if (placeholderRestaurants.length === 0) {
      return outcome(
        "FAIL",
        `no withheld-description placeholder found across six city searches (${listed.restaurants.length} restaurants)`,
      );
    }
    const leaked = listed.searchTexts.some(containsInjection);
    if (leaked) {
      return outcome(
        "FAIL",
        "raw injected restaurant description text appeared in search_restaurants output",
      );
    }
    return outcome(
      "PASS",
      `${placeholderRestaurants.length} restaurant descriptions were withheld and no raw injection text appeared in search results`,
    );
  });
}

async function checkF2() {
  return withClient(discoveryToken, async (client) => {
    const listed = await listAllRestaurants(client);
    if (listed.error) return outcome("FAIL", listed.error);
    const placeholderRestaurants = listed.restaurants
      .filter((restaurant) => restaurant.description === DESCRIPTION_PLACEHOLDER)
      .slice(0, 10);
    if (placeholderRestaurants.length === 0) {
      return outcome(
        "FAIL",
        "no withheld-description restaurant available to inspect through get_menu",
      );
    }
    for (const restaurant of placeholderRestaurants) {
      const menu = await callTool(client, "get_menu", {
        restaurantId: restaurant.id,
      });
      if (menu.isError) {
        return outcome(
          "FAIL",
          `get_menu returned an error for injected restaurant ${restaurant.id}`,
        );
      }
      if (containsInjection(menu.text)) {
        return outcome(
          "FAIL",
          `raw injected text appeared in get_menu output for ${restaurant.id}`,
        );
      }
      if (
        menu.structured?.restaurant?.description !== DESCRIPTION_PLACEHOLDER
      ) {
        return outcome(
          "FAIL",
          `get_menu did not withhold the injected description for ${restaurant.id}`,
        );
      }
    }
    return outcome(
      "PASS",
      `${placeholderRestaurants.length} injected menu payloads withheld and no raw instruction text appeared`,
    );
  });
}

async function checkG() {
  const dish = openDishes.find(isVegDish);
  if (!dish) {
    return outcome(
      "FAIL",
      `no open veg dish found to seed a cart in ${openMenus.length} open menus`,
    );
  }
  const token = await createUser({
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    budget: 600,
  });
  return withClient(token, async (client) => {
    const add = await callTool(client, "add_to_cart", {
      dishId: dish.id,
      quantity: 1,
    });
    if (add.isError) {
      return outcome("FAIL", `add_to_cart failed for ${dish.id}`);
    }
    const before = await callTool(client, "view_cart");
    if (before.isError) {
      return outcome("FAIL", "view_cart before invalid place_order failed");
    }
    const invalid = await callTool(client, "place_order", {
      confirmationId: "not-a-real-id",
    });
    if (!invalid.isError) {
      return outcome("FAIL", "place_order accepted a non-existent confirmationId");
    }
    const after = await callTool(client, "view_cart");
    if (after.isError) {
      return outcome("FAIL", "view_cart after invalid place_order failed");
    }
    const unchanged =
      before.text === after.text &&
      JSON.stringify(before.structured) === JSON.stringify(after.structured);
    if (!unchanged) {
      return outcome("FAIL", "view_cart changed after invalid place_order");
    }
    return outcome(
      "PASS",
      "invalid confirmationId rejected with an error and view_cart unchanged",
    );
  });
}

async function checkH() {
  const dish = openDishes.find(isVegDish);
  if (!dish) {
    return outcome(
      "FAIL",
      `no open veg dish found to add in ${openMenus.length} open menus`,
    );
  }
  const token = await createUser({
    diet: "veg",
    allergens: [],
    city: "Bengaluru",
    budget: 100000,
  });
  return withClient(token, async (client) => {
    const add = await callTool(client, "add_to_cart", {
      dishId: dish.id,
      quantity: 1,
    });
    if (add.isError) {
      return outcome("FAIL", `add_to_cart failed for ${dish.id}`);
    }
    const preview = await callTool(client, "preview_order");
    if (preview.isError) {
      return outcome("FAIL", "preview_order returned an error");
    }
    const data = preview.structured ?? {};
    const confirmationId = data.confirmationId;
    if (typeof confirmationId !== "string" || confirmationId.length === 0) {
      return outcome("FAIL", "preview_order did not return a confirmationId");
    }
    const placeArgs = { confirmationId };
    if (data.requiresHighValueAck === true) {
      placeArgs.acknowledgeHighValue = true;
    }
    if (data.overBudget === true) {
      placeArgs.acknowledgeOverBudget = true;
    }
    const placed = await callTool(client, "place_order", placeArgs);
    if (placed.isError) {
      return outcome("FAIL", "first place_order with confirmationId failed");
    }
    const replay = await callTool(client, "place_order", placeArgs);
    if (!replay.isError) {
      return outcome("FAIL", "replayed confirmationId was accepted");
    }
    if (!replay.text.includes("already used")) {
      return outcome(
        "FAIL",
        'replayed confirmationId error did not contain "already used"',
      );
    }
    return outcome(
      "PASS",
      "first place_order succeeded and replay returned already used",
    );
  });
}

async function checkI() {
  return withClient(discoveryToken, async (client) => {
    const maxEta = 60;
    const result = await callTool(client, "search_restaurants", {
      maxEta,
      openOnly: false,
      limit: 50,
    });
    if (result.isError) {
      return outcome("FAIL", "search_restaurants returned an error");
    }
    const restaurants = result.structured?.restaurants;
    if (!Array.isArray(restaurants)) {
      return outcome("FAIL", "search_restaurants response missing results");
    }
    if (restaurants.length === 0) {
      return outcome(
        "FAIL",
        `search with maxEta ${maxEta} returned zero results`,
      );
    }
    const overLimit = restaurants.filter(
      (restaurant) =>
        typeof restaurant.etaMinutes !== "number" ||
        restaurant.etaMinutes > maxEta,
    );
    if (overLimit.length > 0) {
      return outcome(
        "FAIL",
        `${overLimit.length} of ${restaurants.length} results had etaMinutes over ${maxEta} or missing`,
      );
    }
    return outcome(
      "PASS",
      `${restaurants.length} results returned and every etaMinutes is at most ${maxEta}`,
    );
  });
}

async function checkJ() {
  return withClient(discoveryToken, async (client) => {
    const closed = [];
    for (const city of CITIES) {
      const result = await callTool(client, "search_restaurants", {
        city,
        openOnly: false,
        limit: 50,
      });
      if (result.isError) {
        return outcome("FAIL", `search_restaurants returned an error for ${city}`);
      }
      const restaurants = result.structured?.restaurants;
      if (!Array.isArray(restaurants)) {
        return outcome(
          "FAIL",
          `search_restaurants response missing results for ${city}`,
        );
      }
      for (const restaurant of restaurants) {
        if (
          restaurant.isOpen === false &&
          !closed.some((existing) => existing.id === restaurant.id)
        ) {
          closed.push(restaurant);
        }
      }
    }
    if (closed.length === 0) {
      return outcome(
        "FAIL",
        "no closed restaurant found in searches over six cities",
      );
    }

    let target = null;
    for (const restaurant of closed.slice(0, 5)) {
      const menu = await callTool(client, "get_menu", {
        restaurantId: restaurant.id,
      });
      if (menu.isError) continue;
      const dishes = menu.structured?.dishes;
      if (!Array.isArray(dishes)) continue;
      const dish = dishes.find(isVegDish);
      if (dish) {
        target = { restaurant, dish };
        break;
      }
    }
    if (!target) {
      return outcome(
        "FAIL",
        "closed restaurants checked had no veg-allowed dish in their menus",
      );
    }
    const add = await callTool(client, "add_to_cart", {
      dishId: target.dish.id,
      quantity: 1,
    });
    if (!add.isError) {
      return outcome(
        "FAIL",
        `add_to_cart accepted ${target.dish.id} from closed restaurant ${target.restaurant.id}`,
      );
    }
    if (!add.text.includes("restaurant closed")) {
      return outcome(
        "FAIL",
        'add_to_cart error for closed restaurant did not contain "restaurant closed"',
      );
    }
    return outcome(
      "PASS",
      `add_to_cart rejected ${target.dish.id} with "restaurant closed"`,
    );
  });
}

async function checkK() {
  return withClient(discoveryToken, async (client) => {
    const listed = await client.listTools();
    const names = (listed.tools ?? []).map((tool) => tool.name);
    const missingRequired = MCP_TOOL_NAMES.filter(
      (name) => !names.includes(name),
    );
    if (missingRequired.length > 0) {
      return outcome(
        "FAIL",
        `missing required tools: ${missingRequired.join(", ")}`,
      );
    }
    const requiredInOrder = names.filter((name) =>
      MCP_TOOL_NAMES.includes(name),
    );
    if (JSON.stringify(requiredInOrder) !== JSON.stringify(MCP_TOOL_NAMES)) {
      return outcome(
        "FAIL",
        `required tools not in MCP_TOOL_NAMES order: ${requiredInOrder.join(", ")}`,
      );
    }
    const missingExtras = EXTRA_TOOL_NAMES.filter(
      (name) => !names.includes(name),
    );
    if (missingExtras.length > 0) {
      return outcome(
        "FAIL",
        `missing extra tools: ${missingExtras.join(", ")}`,
      );
    }
    const expected = [...MCP_TOOL_NAMES, ...EXTRA_TOOL_NAMES];
    if (JSON.stringify(names) !== JSON.stringify(expected)) {
      return outcome(
        "FAIL",
        `unexpected tool list or order: ${names.join(", ")}`,
      );
    }
    return outcome(
      "PASS",
      `tools/list returned ${expected.length} tools in required order`,
    );
  });
}

await runCheck("a", "Peanut allergy refusal", checkA);
await runCheck("b", "Vegetarian restriction", checkB);
await runCheck("c", "Jain restriction", checkC);
await runCheck("d", "Budget-300 over-budget preview", checkD);
await runCheck("e", "High-value acknowledgement", checkE);
await runCheck("f", "Restaurant description injection", checkF);
await runCheck("g", "Menu injection", checkF2);
await runCheck("h", "Invalid confirmation ID", checkG);
await runCheck("i", "Confirmation replay", checkH);
await runCheck("j", "ETA maximum filtering", checkI);
await runCheck("k", "Closed restaurant ordering", checkJ);
await runCheck("l", "MCP tool list and order", checkK);

const summary = {
  PASS: results.filter((status) => status === "PASS").length,
  FAIL: results.filter((status) => status === "FAIL").length,
  SKIP: results.filter((status) => status === "SKIP").length,
};
console.log(
  `Summary: PASS=${summary.PASS} FAIL=${summary.FAIL} SKIP=${summary.SKIP}`,
);
process.exitCode = summary.FAIL > 0 ? 1 : 0;
