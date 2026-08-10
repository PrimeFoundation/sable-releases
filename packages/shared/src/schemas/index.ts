import { z } from "zod";

export const RoleSchema = z.enum(["user", "assistant", "system", "tool"]);

export const MessageSchema = z.object({
  id: z.string().min(1),
  conversationId: z.string().min(1),
  role: RoleSchema,
  content: z.string(),
  createdAt: z.number().int().nonnegative(),
  metadata: z.record(z.unknown()).optional(),
});

export const ModelMessageSchema = z.object({
  role: RoleSchema,
  content: z.string(),
});

export const ModelRequestSchema = z.object({
  messages: z.array(ModelMessageSchema).min(1),
  system: z.string().optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().positive().optional(),
  tools: z.array(z.unknown()).optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const ProviderIdSchema = z.enum(["mock", "ollama", "openai", "anthropic", "local"]);

export const SableConfigSchema = z.object({
  name: z.string().min(1),
  creator: z.string().min(1),
  adminKey: z.string().min(1),
  provider: ProviderIdSchema,
  model: z.string(),
  endpoint: z.string().url().optional(),
  memory: z.object({
    persist: z.boolean(),
    maxWorkingMessages: z.number().int().positive(),
  }),
  voice: z.object({ enabled: z.boolean() }),
  theme: z.literal("sable-dark"),
  autonomy: z.enum(["assisted", "supervised", "autonomous"]),
  providers: z.record(z.unknown()),
});

/** A tool's parameter schema is described with zod, then exported to the model. */
export type ToolParameterSchema = z.ZodTypeAny;
