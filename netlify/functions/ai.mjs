import adapter from "../lib/http-adapter.js";
import openai from "../lib/openai-text.js";

// Served at /.netlify/functions/ai
export default adapter.serve(openai.handle);
