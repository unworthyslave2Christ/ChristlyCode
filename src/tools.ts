import type {Sandbox} from "./sandbox"
import {tool, ToolLoopAgent, isStepCount} from "ai"
import {z} from "zod"
import {resolve} from "node:path"
import {createApproval} from "../index"

const cwd = process.argv[2] || process.cwd()

export function createReadTool(sandbox: Sandbox){
    return tool({
      description: `Read a file from the project. Returns numbered lines.
    WHEN TO USE: viewing file contents, checking configs, reading source code,
        examining specific lines with offset/limit
    WHEN NOT TO USE: searching for patterns across files (use grep instead).
        Running commands (use bash instead)
    DO NOT USE FOR: searching code(use grep), executing commands (use bash), 
        modifying files (use edit or write).
    USAGE: path is relative to working directory. offset and limit are optional.
        Output is capped at 500 lines
    `,
      inputSchema: z.object({
        path: z.string().describe("File path relative to working directory"),
        offset: z.number().optional().describe("Start line (1-indexed)"),
        limit: z.number().optional().describe("Max lines to return"),
      }),
      execute: async ({ path: filePath, offset, limit }) => {
        const abs = resolve(cwd, filePath);
        // const content = readFileSync(abs, "utf-8");
        const content = await sandbox.readFile(filePath)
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
}



export function createBashTool(
    sandbox: Sandbox,
    requiresApproval: (input: {command: string}) => boolean
) {
     return tool({
        description: `Execute a shell command in the working directory.
        WHEN TO USE: running build commands, installing packages, running tests,
        WHEN NOT TO USE: reading file contents (use read instead).
            Searching for patterns (use grep instead).
        DO NOT USE FOR: reading files (use read), searching code (use grep).
        USAGE: command is a single shell string. Commands not in the safe-prefix allowlist are blocked and return a clear error message    
        EXAMPLES:
            -   List files: command "ls -la"
            -   Check git status: command "git status"
            -   Run a test suite: command "npm test"
        `,
        inputSchema: z.object({
            command: z.string().describe("Shell command to execute")
        }),
        execute: async ({command}) => {
            if (!requiresApproval({command})){
                return `Blocked: "${command}" requires approval.`
            }

            const {stdout} = await sandbox.exec(command)
            return stdout || "(no output)"
         
        }
    })
}

export function createGrepTool(sandbox: Sandbox){
    return tool({
        description: `Search file contents using regex. Returns matching lines with file paths. 
        WHEN TO USE: finding patterns across multiple files, locating function definitions, searching for imports, finding TODOs or error messages. 
        WHEN NOT TO USE: reading a known file (use read instead).  
            Running commands (use bash instead)
        DO NOT USE FOR: reading files(use read), listing directories(use bash), modifying files(use edit)
        USAGE: pattern is a regex string. glob filters by file extension.
            Results are capped at 50 matches
        EXAMPLES:
            -   Find all TODO comments: pattern "TODO" glob "*.ts"
            -   Find function definitions: pattern "function \\w+" glob "*.ts"
            -   Find imports of a package: pattern "from 'express'" glob "*.ts"
        `,
        inputSchema: z.object({
            pattern: z.string().describe("Regex pattern to search for"),
            path: z.string().optional().describe("Directory to search (default: working dir)") ,
            glob: z.string().optional().describe("File glov filter, e.g. '*.ts' ")
        }),
        execute: async ({pattern, path: searchPath, glob: globFilter}) => {
            const dir = resolve(cwd, searchPath || ".")
            const escapedPattern = pattern.replace(/'/g, `'\\''`)
            const escapedGlob = (globFilter || "*").replace(/'/g, `'\\''`)
            const cmd = `grep -rn --exclude-dir=node_modules --exclude-dir=.git --include='${escapedGlob}' -E '${escapedPattern}' '${dir}' 2>/dev/null`;
    
            try{
                // const stdout = execSync(cmd, {encoding: "utf-8", timeout: 10_000})
                const {stdout} = await sandbox.exec(cmd)
                const lines = stdout.trim().split("\\n").filter(Boolean)
    
                const MAX_MATCHES = 50
                const truncated = lines.length > MAX_MATCHES
                const result = truncated ? lines.slice(0, MAX_MATCHES) : lines
    
                return truncated
                    ? result.join("\\n") + `\\n... (${lines.length} total, showing first ${MAX_MATCHES})`
                    : result.join("\\n") || "No matches found."
            } catch(error: any){
                const stdout = String(error?.stdout || "").trim()
                if (stdout){
                    const lines = stdout.split("\\n").filter(Boolean)
                    const MAX_MATCHES = 50
                    const truncated = lines.length > MAX_MATCHES;
    
    
                    const result = truncated ? lines.slice(0, MAX_MATCHES) : lines
    
                    return truncated
                        ? result.join("\\n") + `\\n... (${lines.length} total, showing first ${MAX_MATCHES})`
                        : result.join("\\n")   
                }
                return "No matches found."
            }
     
        }
        // ... execute with execSync gap
    }) 
}

const MAX_BASH_CHARS = 5000

// const stdout = result.stdout || "(no output)"
// const cappedStdout =
//     stdout.length > MAX_BASH_CHARS
//         ? stdout.slice(-MAX_BASH_CHARS)+
//         `\n... (truncated showing last ${MAX_BASH_CHARS} chars)`
//         : stdout


// return cappedStdout

// export function createTaskTool(sandbox: Sandbox, parentTools: {
//     read: any;
//     grep: any;
// }){
//     return tool({
//         description: `Delegate research to a read-only subagent.
//     WHEN TO USE: investigating a codebase, finding patterns, gathering context across many files.
//     WHEN NOT TO USE: making changes (the subagent cannot write or run commands).
//     DO NOT USE FOR: tasks that need decisions or askUser interactions.
//         `,
//         inputSchema: z.object({
//             description: z.string().describe("What the subagent should investigate")
//         }),
//         execute: async ({description}) => {
//             const explorer = new ToolLoopAgent({
//                 model: "mistral/mistral-small",
//                 instructions: `You are an explorer agent. Investigate and report back concisely. Working directory: ${sandbox.workingDirectory}`,
//                 tools: {reaf: parentTools.read, grep: parentTools.grep},
//                 stopWhen: isStepCount(5)
//             })


//             try{    
//                 const {text, steps} = await explorer.generate({prompt: description})
//                 return text
//                     ? `[Explorer: ${steps.length} steps]\n${text}`
//                     : "(no response from subagent)"
//             } catch (e: any){
//                 return `Subagent error: ${e.message}`
//             }
//         }
//     })
// }

export function  createTaskTool(
    sandbox: Sandbox,
    parentTools: {read: any; grep: any}
){
    return tool({
        description: `
            Delegate work to a subagent.
            Explorer (default): read-only research with a fast model.
            Executor: implementation with a stronger model and delegated trust on bash.

            WHEN TO USE: research across many files (explorer), bulk implementation (executor).
            WHEN NOT TO USE: ambiguous requirements (use askUser), architectural decisions (the parent decides).
        `,
        inputSchema: z.object({
            description: z.string().describe("Task instructions for the subagent"),
            subagentType: z 
                .enum(['explorer', 'executor'])
                .default("explorer")
                .describe("Subagent role")
        }),
        execute: async ({description, subagentType}) => {
            if (subagentType === 'executor'){
                const executorBash = createBashTool(
                    sandbox,
                    createApproval({
                        mode: "delegated",
                        trust: ["npm test", "npm run build", "npx tsc"]
                    })
                )


                const executor = new ToolLoopAgent({
                    model: 'mistral/mistral-small',
                    instructions: `You are an executor agent. Follow instructions precisely.
                    Working directory: ${sandbox.workingDirectory}
                    Do NOT ask questions. Do NOT explore beyond what's needed. Execute the task.
                    `,
                    tools: {
                        read: parentTools.read,
                        grep: parentTools.grep,
                        bash: executorBash
                    },
                    stopWhen: isStepCount(15)
                })

                try {
                    const {text, steps} = await executor.generate({prompt: description})
                    return text 
                        ? `[Executor: ${steps.length} steps]\n${text}`
                        : "(no response from executor)"
                } catch (e: any){
                    return `Executor error: ${e.message}`
                }
            }

            const explorer = new ToolLoopAgent({
                model: "mistral/mistral-small",
                instructions: `You are an explorer agent. Investigate and report back concisely.
                Working directory: ${sandbox.workingDirectory}`,
                tools: {read: parentTools.read, grep: parentTools.grep},
                stopWhen: isStepCount(5)
            })

            try {
                const {text, steps} = await explorer.generate({prompt: description})
                return text
                    ? `[Explorer: ${steps.length} steps]\n${text}`
                    : "(no response from explorer)"
            } catch(e: any){
                return `Explorer error: ${e.message}`
            }
        }
    })
}