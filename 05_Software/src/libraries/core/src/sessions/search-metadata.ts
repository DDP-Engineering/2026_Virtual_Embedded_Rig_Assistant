import { documentSearchMetadataSchema } from "@vera/shared";
import { z } from "zod";

const searchToolResult = z.looseObject(documentSearchMetadataSchema.shape);

/** The validated search-time coverage and usage of a `search_docs` result. */
export function documentSearchToolMetadata(text: string) {
  let result: z.infer<typeof searchToolResult> | undefined;
  try {
    result = searchToolResult.safeParse(JSON.parse(text)).data;
  } catch {
    return undefined;
  }
  return result && { coverage: result.coverage, usage: result.usage };
}
