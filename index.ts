import {ToolLoopAgent, isStepCount, tool} from 'ai'
import {mistral} from "@ai-sdk/mistral"
import dotenv from "dotenv"
import {file, z} from 'zod'
import {readFileSync} from "node:fs"
import {resolve} from "node:path"

dotenv.config({path: ".env.local"})

const cwd = process.argv[2] || process.cwd()
console.log("process.argv[2]: ", cwd)


const read = tool({
  description: `Read a file from the project. Returns numbered lines.
WHEN TO USE: viewing file contents, checking configs, reading source code.
WHEN NOT TO USE: searching across files (use grep instead).`,
  inputSchema: z.object({
    path: z.string().describe("File path relative to working directory"),
    offset: z.number().optional().describe("Start line (1-indexed)"),
    limit: z.number().optional().describe("Max lines to return"),
  }),
  execute: async ({ path: filePath, offset, limit }) => {
    const abs = resolve(cwd, filePath);
    const content = readFileSync(abs, "utf-8");
    let lines = content.split("\n");
 
    if (offset) lines = lines.slice(offset - 1);
    if (limit) lines = lines.slice(0, limit);
 
    const MAX_LINES = 500;
    const truncated = lines.length > MAX_LINES;
    if (truncated) lines = lines.slice(0, MAX_LINES);
 
    const numbered = lines.map((l, i) => `${(offset || 1) + i}: ${l}`);
    return truncated
      ? numbered.join("\n") + `\n... (truncated at ${MAX_LINES} lines)`
      : numbered.join("\n");
  },
});


const agent = new ToolLoopAgent({
    model: 'mistral/mistral-small',
    instructions: `You are a coding agent. \nWorking direcory: ${cwd}`,
    tools: {read},
    stopWhen: isStepCount(10),
    
})

const prompt = process.argv.slice(3).join(" ") || "Hello!"
console.log("prompt: ", prompt)
console.log("process.argv: ", process.argv)
const {text, steps} = await agent.generate({prompt})
console.log(text)
console.log(`\n(${steps.length} steps)`)