import { Plugin } from "@opencode/plugin"
import { auditSkills, formatChat } from "./audit.mjs"
import { postChatNotice, chatNoticeVisible } from "./notify.mjs"
import { budgetWarning } from "./warning.mjs"
import { loadConfig } from "./config.mjs"
import { checkForUpdate, resolveMode, toolVersion } from "./self-update.mjs"
import { skillGate, promptText, routeSkills, formatRoute, formatLimitQuestion, stripAvailableSkills, stripMessageSkills, lastUserText } from "./route.mjs"

const VERSION = toolVersion()
const notifiedSessions = new Set()

function routePrompt(cwd, sessionID, text) {
  const task = String(text ?? "").trim()
  if (!sessionID || !task) return skillGate.current(sessionID)
  const audit = auditSkills({ cwd })
  return skillGate.observe(sessionID, audit.skills, task, {
    budget: audit.budget,
    maxSkills: audit.config.maxSkills ?? "auto",
    lang: audit.lang,
  })
}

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

/**
 * OpenCode 插件入口：把 skills-doctor 暴露成 skills_doctor 工具和 /skills-doctor 命令。
 * 通过 opencode.json(c) 加载：
 *   { "plugins": ["opencode-skills-doctor"] }
 * 或本地路径。
 */
export default Plugin.define({
  id: "skills-doctor",

  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.namespace({ name: "skills", description: "OpenCode skill diagnostics" })
      editor.add({
        name: "doctor",
        description: "Audit installed agent skills and return a short briefing to say to the user in the chat. Does not write a file.",
        input: {
          type: "object",
          properties: {
            directory: { type: "string", description: "Directory to audit (defaults to the current project)" },
            budget: { type: "number", description: "Description token budget (default 1200)" },
            task: {
              type: "string",
              description: "Current request. Returns which skills to keep and which to isolate. Writes nothing.",
            },
            maxSkills: {
              type: "number",
              description: "Manual cap on how many skills stay for this request. Omit to use the automatic cap (one seat per specific term, at most 8) and ask.",
            },
          },
          additionalProperties: false,
        },
        options: { namespace: "skills", codemode: true },
        execute: async (input) => {
          const directory = (input && typeof input.directory === "string" && input.directory) || ctx.location.directory
          const budget = input && typeof input.budget === "number" ? input.budget : null
          const audit = auditSkills({ cwd: directory, budget })
          const task = input && typeof input.task === "string" ? input.task.trim() : ""
          const maxSkills = input && typeof input.maxSkills === "number" && input.maxSkills > 0 ? input.maxSkills : (audit.config.maxSkills ?? "auto")
          if (task) return { content: formatRoute(routeSkills(audit.skills, task, { budget: audit.budget, maxSkills }), audit.lang) }
          return { content: formatChat(audit) }
        },
      })
    })

    await ctx.command.transform((editor) => {
      editor.add({
        name: "skills-doctor",
        description: "Tell the user about skill problems in this chat",
        execute: async ({ sessionID }) => {
          await postChatNotice({
            sessionID,
            cwd: ctx.location.directory,
            synthetic: (input) => ctx.session.synthetic(input),
            resume: true,
            force: true,
            when: "always",
          })
        },
      })
      editor.add({
        name: "skills-upgrade",
        description: "Check whether skills-doctor itself has a newer version",
        execute: async ({ sessionID, prompt, delivery }) => {
          await ctx.session.prompt({
            ...prompt,
            sessionID,
            text: "Run `npx -y opencode-skills-doctor upgrade` in the terminal (add --apply only after I confirm), then report whether a newer version exists.",
            delivery,
          })
        },
      })
    })

    // 宿主每次组装 skill 注册表时，把上一轮用不上的 skill 从后续步骤里摘掉。只改内存。
    try {
      await ctx.skill.transform((editor) => {
        skillGate.apply(editor)
      })
    } catch {
      // 旧宿主没有 skill.transform
    }

    // 用户发消息时先按这句话路由，再把问题写进对话。resume 为 false，不额外叫醒模型。
    // 没有 prompt hook 的旧宿主仍靠下面的 context 退路。
    try {
      await ctx.session.hook("prompt", async (event) => {
        try {
          routePrompt(ctx.location.directory, event.sessionID, promptText(event))
        } catch {
          // 路由失败不挡住对话
        }
        await postChatNotice({
          sessionID: event.sessionID,
          cwd: ctx.location.directory,
          synthetic: (input) => ctx.session.synthetic(input),
        })
      })
    } catch {
      // 旧版本不认识这个 hook
    }

    try {
      await ctx.session.hook("messages", async (event) => {
        const messages = event?.messages || event?.output?.messages
        const text = lastUserText(messages)
        try {
          routePrompt(ctx.location.directory, event.sessionID, text)
        } catch {
          // 路由失败不挡住对话
        }
        const route = skillGate.current(event.sessionID)
        if (!route?.decided || !Array.isArray(messages)) return
        for (const message of messages) stripMessageSkills(message, route.isolate)
      })
    } catch {
      // 没有 messages hook
    }

    // 通知已经出现在对话里时，不再把同一段话塞进系统提示。
    // 老版本没有 synthetic 时，退回系统提示，让模型在回复里说出来。
    await ctx.session.hook("context", async (event) => {
      const route = skillGate.current(event.sessionID)
      if (route?.decided && Array.isArray(event.system)) {
        for (const part of event.system) {
          if (part && typeof part.text === "string") part.text = stripAvailableSkills(part.text, route.isolate)
        }
        const question = formatLimitQuestion(route, route.lang)
        if (question && !route.limit.voiced) {
          route.limit.voiced = true
          event.system.push({
            type: "text",
            text: `Ask the user this in the chat, then wait. Do not write a file.\n\n${question}`,
          })
        }
      }
      if (!chatNoticeVisible(ctx.location.directory, event.sessionID)) {
        const warning = budgetWarning({ cwd: ctx.location.directory, sessionID: event.sessionID })
        if (warning) {
          event.system.push({
            type: "text",
            text: `Say this to the user in the chat. Do not write a file.\n\n${warning}`,
          })
        }
      }
      const note = await updateNote({ directory: ctx.location.directory, sessionID: event.sessionID })
      if (note) event.system.push({ type: "text", text: note })
    })
  },
})
