import { tool } from "@opencode-ai/plugin"
import { auditSkills, formatChat } from "./audit.mjs"
import { budgetWarning } from "./warning.mjs"
import { loadConfig } from "./config.mjs"
import { checkForUpdate, resolveMode, toolVersion } from "./self-update.mjs"
import { skillGate, formatRoute, formatLimitQuestion, stripAvailableSkills, stripMessageSkills, lastUserText } from "./route.mjs"

const VERSION = toolVersion()
const notifiedSessions = new Set()

async function updateNote({ directory, sessionID }) {
  if (!sessionID || notifiedSessions.has(sessionID)) return null
  notifiedSessions.add(sessionID)
  try {
    const { config } = loadConfig(directory)
    const update = await checkForUpdate({ current: VERSION, mode: resolveMode(config) })
    if (!update) return null
    return `skills-doctor ${update.latest} is available (current ${VERSION}). Update: npx -y opencode-skills-doctor@latest upgrade --apply`
  } catch {
    return null
  }
}

const z = tool.schema

/**
 * OpenCode 1.x 插件入口（V1 API：`server` 函数 + tool()）。
 * 在 1.x 里通过 opencode.json 配置：
 *   { "plugin": ["opencode-skills-doctor/v1"] }
 * 2.x 请使用包根导出（V2 的 Plugin.define）。
 */
export const SkillsDoctorPlugin = async ({ directory }) => ({
  tool: {
    skills_doctor: tool({
      description:
        "Audit installed agent skills and return a short briefing to say to the user in the chat. Does not write a file.",
      args: z.object({
        directory: z.string().optional().describe("Directory to audit (defaults to the current project)"),
        budget: z.number().optional().describe("Description token budget (default 1200)"),
        task: z.string().optional().describe("Current request. Returns which skills to keep and which to isolate. Writes nothing."),
        maxSkills: z.number().optional().describe("Manual cap on how many skills stay. Omit for the automatic cap (one seat per specific term, at most 8)."),
      }),
      execute: async (args) => {
        const cwd = args.directory || directory || process.cwd()
        const audit = auditSkills({ cwd, budget: typeof args.budget === "number" ? args.budget : null })
        const task = typeof args.task === "string" ? args.task.trim() : ""
        if (!task) return formatChat(audit)
        const maxSkills = typeof args.maxSkills === "number" && args.maxSkills > 0 ? args.maxSkills : (audit.config.maxSkills ?? "auto")
        const route = skillGate.observe("v1", audit.skills, task, { budget: audit.budget, maxSkills, lang: audit.lang })
        return formatRoute(route, audit.lang)
      },
    }),
  },
  "experimental.chat.system.transform": async (input, output) => {
    const route = skillGate.current(input?.sessionID)
    if (route?.decided && Array.isArray(output?.system)) {
      for (let i = 0; i < output.system.length; i++) {
        if (typeof output.system[i] === "string") output.system[i] = stripAvailableSkills(output.system[i], route.isolate)
      }
      const question = formatLimitQuestion(route, route.lang)
      if (question && !route.limit.voiced) {
        route.limit.voiced = true
        output.system.push(`Ask the user this in the chat, then wait. Do not write a file.\n\n${question}`)
      }
    }
    const warning = budgetWarning({ cwd: directory, sessionID: input?.sessionID })
    if (warning) output.system.push(`Say this to the user in the chat. Do not write a file.\n\n${warning}`)
    const note = await updateNote({ directory, sessionID: input?.sessionID })
    if (note) output.system.push(note)
  },
  "experimental.chat.messages.transform": async (input, output) => {
    const messages = output?.messages
    const text = lastUserText(messages)
    const sessionID = input?.sessionID || "v1"
    if (text.trim()) {
      try {
        const audit = auditSkills({ cwd: directory })
        skillGate.observe(sessionID, audit.skills, text, {
          budget: audit.budget,
          maxSkills: audit.config.maxSkills ?? "auto",
          lang: audit.lang,
        })
      } catch {
        // 路由失败不挡住对话
      }
    }
    const route = skillGate.current(sessionID)
    if (!route?.decided || !Array.isArray(messages)) return
    for (const message of messages) stripMessageSkills(message, route.isolate)
  },
})

export const server = SkillsDoctorPlugin
export default { id: "skills-doctor", server: SkillsDoctorPlugin }
