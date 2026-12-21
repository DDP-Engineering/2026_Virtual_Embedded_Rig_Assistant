export const defaultEmbeddingModelId = "Xenova/bge-small-en-v1.5";

export const embeddingModelIds = [defaultEmbeddingModelId, "Xenova/multilingual-e5-small"] as const;

export type EmbeddingModelId = (typeof embeddingModelIds)[number];
