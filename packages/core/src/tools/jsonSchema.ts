import type { z } from "zod";

/**
 * A small zod → JSON-Schema converter, just enough to describe tool parameters
 * to a model's tool-calling API. Covers the shapes Sable's tools actually use
 * (objects, primitives, enums, arrays, optional/default). Not a general-purpose
 * converter — deliberately minimal to avoid a heavy dependency.
 */
export function zodToJsonSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  const def = (schema as unknown as { _def?: { typeName?: string; [k: string]: unknown } })._def;
  switch (def?.typeName) {
    case "ZodObject": {
      const shape = (def.shape as () => Record<string, z.ZodTypeAny>)();
      const properties: Record<string, unknown> = {};
      const required: string[] = [];
      for (const [key, value] of Object.entries(shape)) {
        properties[key] = zodToJsonSchema(value);
        if (!isOptional(value)) required.push(key);
      }
      return required.length
        ? { type: "object", properties, required }
        : { type: "object", properties };
    }
    case "ZodString":
      return { type: "string" };
    case "ZodNumber":
      return { type: "number" };
    case "ZodBoolean":
      return { type: "boolean" };
    case "ZodEnum":
      return { type: "string", enum: def.values as string[] };
    case "ZodArray":
      return { type: "array", items: zodToJsonSchema(def.type as z.ZodTypeAny) };
    case "ZodOptional":
    case "ZodDefault":
    case "ZodNullable":
      return zodToJsonSchema(def.innerType as z.ZodTypeAny);
    default:
      return {};
  }
}

function isOptional(schema: z.ZodTypeAny): boolean {
  const name = (schema as unknown as { _def?: { typeName?: string } })._def?.typeName;
  return name === "ZodOptional" || name === "ZodDefault" || name === "ZodNullable";
}
