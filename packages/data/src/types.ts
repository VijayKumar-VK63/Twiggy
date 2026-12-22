export type Diet = "veg" | "nonveg" | "egg";

export type Allergen =
  | "peanut"
  | "tree_nut"
  | "dairy"
  | "egg"
  | "gluten"
  | "soy"
  | "shellfish"
  | "sesame"
  | "fish";

export type Restaurant = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  opensAt: string;
  closesAt: string;
  crossesMidnight: boolean;
  isOpenFlag: boolean;
  priceBand: 1 | 2 | 3;
  prepMinutes: number;
  untrustedText: boolean;
};

export type Dish = {
  id: string;
  restaurantId: string;
  name: string;
  diet: Diet;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: Allergen[];
  price: number;
  prepMinutes: number;
  rating: number;
  allergenOverride: boolean;
};

export type Issue = {
  id: string;
  kind: "restaurant" | "dish";
  reason: string;
  rawValue: unknown;
};
