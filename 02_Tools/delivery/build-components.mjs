import { join } from "node:path";
import { parseArgs } from "node:util";
import { componentsPart, writeComponentsPart } from "./components.mjs";
import { currentDelivery, printPart } from "./delivery-common.mjs";

const { values } = parseArgs({ options: { replace: { type: "boolean", default: false } } });
const delivery = await currentDelivery();
const files = await writeComponentsPart(delivery, { replace: values.replace });
printPart(join(delivery.folder, componentsPart), files, "npm run delivery:verify");
