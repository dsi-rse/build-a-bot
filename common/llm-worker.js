// The language model runs in this worker (see common/llm-host.js), so that downloading it,
// setting it up on the GPU, and generating text never hold up the slides or the other demos.
import { WebWorkerMLCEngineHandler } from "../lib/web-llm/web-llm.js";

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg) => handler.onmessage(msg);
