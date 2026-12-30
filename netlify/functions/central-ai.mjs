import adapter from "../lib/http-adapter.js";
import central from "../lib/central-ai-core.js";

// Served at /.netlify/functions/central-ai
export default adapter.serve(central.handle);
