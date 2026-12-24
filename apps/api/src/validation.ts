export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "egg",
  "gluten",
  "soy",
  "shellfish",
  "sesame",
  "fish",
] as const;
export const CITIES = [
  "Bengaluru",
  "Chennai",
  "Delhi",
  "Hyderabad",
  "Mumbai",
  "Pune",
] as const;

export type ValidationIssue = {
  keyword: string;
  instancePath: string;
  message?: string;
  params?: Record<string, unknown>;
};

export type ValidationErrorLike = {
  validation?: ValidationIssue[];
};

export function formatValidationError(error: ValidationErrorLike): string {
  const issue = error.validation?.[0];
  if (!issue) return "body: invalid request";
  const params = issue.params ?? {};
  let field = issue.instancePath.replace(/^\//, "").replace(/\//g, ".");
  if (!field) field = "body";

  if (issue.keyword === "required") {
    field = String(params.missingProperty ?? "body");
    return `${field}: is required`;
  }
  if (issue.keyword === "additionalProperties") {
    field = String(params.additionalProperty ?? "body");
    return `${field}: is not allowed`;
  }
  if (issue.keyword === "enum") {
    const allowed = Array.isArray(params.allowedValues)
      ? params.allowedValues.join(", ")
      : "";
    return `${field}: must be one of ${allowed}`;
  }
  if (issue.keyword === "type") {
    return `${field}: must be ${String(params.type ?? "valid type")}`;
  }
  if (issue.keyword === "minimum") {
    return `${field}: must be >= ${String(params.limit)}`;
  }
  if (issue.keyword === "maximum") {
    return `${field}: must be <= ${String(params.limit)}`;
  }
  if (issue.keyword === "minLength") {
    return `${field}: must be at least ${String(params.limit)} characters`;
  }
  if (issue.keyword === "maxLength") {
    return `${field}: must be at most ${String(params.limit)} characters`;
  }
  if (issue.keyword === "minProperties") {
    return `${field}: must include at least one field`;
  }
  if (issue.keyword === "pattern") {
    return `${field}: has invalid format`;
  }
  return `${field}: ${issue.message ?? "is invalid"}`;
}
