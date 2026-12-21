import { type DocumentLimits, inspectSource, selectDocuments } from "@vera/core";
import { createDocumentServices } from "./document-processor.js";
import { createIndexerHandler } from "./indexer-handler.js";

const argument = (name: string) =>
  process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const models = argument("models");
const port = process.parentPort;
if (!models || !port) throw Error("The indexer needs its model directory and a parent port.");
let limits: DocumentLimits = {};
const services = createDocumentServices(models, () => limits);
const handle = createIndexerHandler(
  {
    process: services.processDocument,
    select: selectDocuments,
    inspect: inspectSource,
    embeddings: services.embeddings,
    release: services.release,
  },
  (message) => port.postMessage(message),
  (next) => {
    limits = next;
  },
);
port.on("message", (event) => handle(event.data));
