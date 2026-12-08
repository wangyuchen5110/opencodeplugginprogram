import { advertisedStepTokens, distinctiveTokenSet } from "./parse.mjs"
import { compareId, resolveWinners } from "./lint.mjs"
import { translator } from "./i18n.mjs"

const KEEP_COVERAGE = 0.5
const STRONG_COVERAGE = 0.8
const SPECIFIC_DF = 0.15
const LIST_LIMIT = 12
/** 自动封顶：一条请求最多留下这么多 skill。特征词更少时，上限就是特征词个数。 */
export const AUTO_SKILL_CAP = 8

/**
 * 整句回复是不是在回答「留几个」。
 * 只认单独的数字、all、全部、不限。句子里出现数字不算。
 * 返回 null 表示这是一条新请求。
 */
export function parseLimitReply(text) {
  const value = String(text ?? "").trim()
  if (!value) return null
  if (/^(all|any|全部|不限|所有)$/i.test(value)) return { mode: "off" }
  if (/^\d{1,3}$/.test(value)) {
    const cap = Number(value)
    if (cap >= 1) return { mode: "manual", cap }
  }
  return null
}

/**
 * `null` / 缺省 = 不按条数裁。
 * `auto` 先算出建议值再裁，裁过就询问。
 * `ask` 只给出建议值，等回复之后才裁。
 * 正整数是手动上限，不再询问。
 */
export function normalizeMaxSkills(value) {
  if (value == null) return { mode: "off" }
  if (value === "auto") return { mode: "auto" }
  if (value === "ask") return { mode: "ask" }
  if (value === "off" || value === false) return { mode: "off" }
  const cap = typeof value === "number" ? value : typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN
  if (Number.isInteger(cap) && cap >= 1 && cap <= 999) return { mode: "manual", cap }
  return { mode: "invalid" }
}

function idfOf(df, total) {
  return Math.log((total + 1) / (df + 1)) + 1
}

function isNameBoundary(code) {
  return code < 48 || code > 122 || (code > 57 && code < 97)
}

/** 整词命中。大小写已经折过，标点和连字符都算边界，名字里的 + . 按字面比较。 */
function hasBoundedName(lower, needle) {
  if (needle.length > lower.length) return false
  let from = 0
  while (from <= lower.length - needle.length) {
    const at = lower.indexOf(needle, from)
    if (at < 0) return false
    // `@name` 由 hasExplicitName 处理；这里不能把 @long-name 的前缀当普通名称。
    const beforeOk = at === 0 || (lower.charCodeAt(at - 1) !== 64 && isNameBoundary(lower.charCodeAt(at - 1)))
    const after = at + needle.length
    const afterOk = after === lower.length || isNameBoundary(lower.charCodeAt(after))
    if (beforeOk && afterOk) return true
    from = at + 1
  }
  return false
}

/** `@id` 是显式加载，不应把 @foo-extra 当成 @foo。 */
function hasExplicitName(lower, needle) {
  const prefix = `@${needle}`
  let from = 0
  while (from <= lower.length - prefix.length) {
    const at = lower.indexOf(prefix, from)
    if (at < 0) return false
    const after = at + prefix.length
    // Skill id 允许连字符；下划线也视为名称的一部分，避免显示名的前缀误命中。
    const next = lower.charCodeAt(after)
    const continues =
      after < lower.length &&
      ((next >= 48 && next <= 57) || (next >= 97 && next <= 122) || next === 45 || next === 95)
    if (!continues) return true
    from = at + 1
  }
  return false
}

function needlesOf(entries) {
  const needles = []
  for (const entry of entries) {
    const names = [entry.skill.id, entry.skill.displayName].filter((name) => typeof name === "string" && name.trim())
    const seen = new Set()
    for (const name of names) {
      const needle = name.toLowerCase()
      if (!needle || seen.has(needle)) continue
      seen.add(needle)
      needles.push({ id: entry.skill.id, needle, long: needle.length >= 6 })
    }
  }
  return needles
}

/** 用户点名了这条 skill。短 id 必须带 @，避免 pdf 这种词误伤正文。 */
function explicitMentions(task, needles) {
  const found = new Set()
  if (!needles.length) return found
  const lower = String(task ?? "").toLowerCase()
  if (!lower) return found
  const at = lower.includes("@")
  const bounded = lower.length >= 6
  if (!at && !bounded) return found
  for (let i = 0; i < needles.length; i++) {
    const item = needles[i]
    if (at && hasExplicitName(lower, item.needle)) {
      found.add(item.id)
      continue
    }
    if (item.long && bounded && hasBoundedName(lower, item.needle)) found.add(item.id)
  }
  return found
}

function winnerEntries(skills) {
  const winners = [...resolveWinners(skills ?? []).values()].filter((skill) => skill.advertised && skill.description)
  return winners.map((skill) => ({ skill, cost: advertisedStepTokens(skill) }))
}

function buildRouteIndex(entries) {
  const total = entries.length
  const postings = new Map()
  for (let index = 0; index < total; index++) {
    for (const token of entries[index].tokens) {
      let bucket = postings.get(token)
      if (!bucket) postings.set(token, (bucket = []))
      bucket.push(index)
    }
  }
  const weight = new Map()
  const specific = new Map()
  const scale = Math.max(total, 1)
  for (const [token, bucket] of postings) {
    weight.set(token, idfOf(bucket.length, total))
    specific.set(token, bucket.length === 1 || bucket.length / scale <= SPECIFIC_DF)
  }
  let before = 0
  for (const entry of entries) before += entry.cost
  return { entries, postings, weight, specific, total, before }
}

let routeCache = null

function sameCatalog(entries) {
  const meta = routeCache?.meta
  if (!meta || meta.length !== entries.length) return false
  for (let i = 0; i < entries.length; i++) {
    const skill = entries[i].skill
    const row = meta[i]
    if (
      row.id !== skill.id ||
      row.displayName !== (skill.displayName ?? "") ||
      row.description !== skill.description ||
      row.cost !== entries[i].cost
    ) {
      return false
    }
  }
  return true
}

/** 生效定义的 id、展示名、描述和成本没变，就复用倒排、IDF 和点名表。 */
function routeIndex(entries) {
  if (sameCatalog(entries)) return routeCache
  const indexed = entries.map((entry) => ({
    skill: entry.skill,
    cost: entry.cost,
    tokens: distinctiveTokenSet(`${entry.skill.id} ${entry.skill.displayName ?? ""} ${entry.skill.description}`),
  }))
  routeCache = {
    meta: indexed.map((entry) => ({
      id: entry.skill.id,
      displayName: entry.skill.displayName ?? "",
      description: entry.skill.description,
      cost: entry.cost,
    })),
    needles: needlesOf(indexed),
    index: buildRouteIndex(indexed),
  }
  return routeCache
}

/**
 * 一次请求只留下用得上的 skill。
 * 特征词走倒排索引，权重是目录里的 IDF：到处都有的词几乎不计分，只有少数 skill 才有的词才算数。
 * 对得上的再按条数封顶：auto 给每个稀有特征词一个名额，最多 8 个；手动数字直接用。
 * 没有特征词时不判断，避免把「你好」当成一次隔离，也不会去建倒排。
 * 目录没变时复用上一轮的倒排和 IDF。不写文件。被隔离的 skill 仍可用 @id 加载。
 */
export function routeSkills(skills, task, { budget = Infinity, maxSkills = null } = {}) {
  const entries = winnerEntries(skills)
  const taskTokens = distinctiveTokenSet(task)
  const cached = sameCatalog(entries) ? routeCache : null
  const mentioned = explicitMentions(task, cached ? cached.needles : needlesOf(entries))
  let before = 0
  for (const entry of entries) before += entry.cost

  if (taskTokens.size === 0 && mentioned.size === 0) {
    return {
      decided: false,
      reason: "no-signal",
      before,
      after: before,
      saved: 0,
      keep: entries.map((entry) => rowOf(entry, { coverage: 0, terms: [], mentioned: false })),
      isolate: [],
      limit: emptyLimit(entries.length),
    }
  }

  const { index } = cached ?? routeIndex(entries)
  const { entries: indexed, postings, weight, specific, before: indexedBefore } = index
  before = indexedBefore

  let explainable = 0
  for (const token of taskTokens) {
    const tokenWeight = weight.get(token)
    if (tokenWeight !== undefined) explainable += tokenWeight
  }

  const hits = new Map()
  for (const token of taskTokens) {
    const bucket = postings.get(token)
    if (!bucket) continue
    const tokenWeight = weight.get(token)
    const tokenSpecific = specific.get(token)
    for (const index of bucket) {
      let row = hits.get(index)
      if (!row) hits.set(index, (row = { mass: 0, terms: [], specific: 0 }))
      row.mass += tokenWeight
      if (tokenSpecific) row.specific++
      if (row.terms.length < 4) row.terms.push(token)
    }
  }

  const scored = indexed.map((entry, index) => {
    const hit = hits.get(index)
    const coverage = explainable > 0 && hit ? hit.mass / explainable : 0
    const named = mentioned.has(entry.skill.id)
    const needed =
      named ||
      (hit && coverage >= STRONG_COVERAGE) ||
      (hit && coverage >= KEEP_COVERAGE && hit.specific >= 1)
    return {
      entry,
      coverage: named ? 1 : coverage,
      terms: hit?.terms ?? [],
      specific: hit?.specific ?? 0,
      mentioned: named,
      needed,
    }
  })

  const limit = resolveCountLimit(scored, taskTokens, specific, maxSkills)
  let keep = scored.filter((item) => item.needed)
  let isolate = scored.filter((item) => !item.needed)

  if (Number.isFinite(budget) && budget > 0) {
    const droppable = keep
      .filter((item) => !item.mentioned)
      .sort((a, b) => a.coverage - b.coverage || compareId(a.entry.skill.id, b.entry.skill.id))
    let cost = keep.reduce((sum, item) => sum + item.entry.cost, 0)
    while (cost > budget && droppable.length) {
      const dropped = droppable.shift()
      dropped.needed = false
      cost -= dropped.entry.cost
      keep = keep.filter((item) => item !== dropped)
      isolate.push(dropped)
    }
  }

  keep.sort((a, b) => b.coverage - a.coverage || compareId(a.entry.skill.id, b.entry.skill.id))
  isolate.sort((a, b) => b.entry.cost - a.entry.cost || compareId(a.entry.skill.id, b.entry.skill.id))
  const after = keep.reduce((sum, item) => sum + item.entry.cost, 0)

  return {
    decided: true,
    reason: explainable === 0 && mentioned.size === 0 ? "no-overlap" : "routed",
    before,
    after,
    saved: Math.max(0, before - after),
    keep: keep.map((item) => rowOf(item.entry, item)),
    isolate: isolate.map((item) => rowOf(item.entry, item)),
    limit: { ...limit, kept: keep.length },
  }
}

function emptyLimit(count) {
  return {
    mode: "off",
    cap: null,
    matched: count,
    kept: count,
    basis: "off",
    terms: [],
    specific: 0,
    ask: false,
    pending: false,
  }
}

/** 建议上限：每个目录里稀有的特征词一个名额，最多 AUTO_SKILL_CAP。没有这种词时留下最强的 8 个。 */
function suggestCap(specificCount, eligibleCount) {
  if (eligibleCount <= 0) return 0
  if (specificCount > 0) return Math.min(AUTO_SKILL_CAP, specificCount, eligibleCount)
  return Math.min(AUTO_SKILL_CAP, eligibleCount)
}

function byRank(a, b) {
  return b.coverage - a.coverage || b.specific - a.specific || compareId(a.entry.skill.id, b.entry.skill.id)
}

/** 点名的先占座位。座位满了之后，其余按覆盖率、稀有词命中数、id 丢掉。 */
function applyCountCap(scored, seats) {
  const mentioned = []
  const others = []
  for (const item of scored) {
    if (!item.needed) continue
    if (item.mentioned) mentioned.push(item)
    else others.push(item)
  }
  mentioned.sort(byRank)
  others.sort(byRank)
  const chosen = new Set()
  for (const item of mentioned) {
    if (chosen.size >= seats) break
    chosen.add(item)
  }
  for (const item of others) {
    if (chosen.size >= seats) break
    chosen.add(item)
  }
  for (const item of scored) {
    if (!item.needed || chosen.has(item)) continue
    item.needed = false
    item.capped = true
  }
}

/**
 * 条数上限。覆盖率已经决定谁「对得上」；这里只决定对得上的里面留几个。
 * 手动数字直接用。auto 立刻裁并询问。ask 先问，回复前不因为条数隔离。
 * `@id` 点名的不占进上限之外：名额至少等于点名数。
 * 没有特征词的请求不走这里（调用方已经返回 no-signal）。
 */
function resolveCountLimit(scored, taskTokens, specificMap, maxSkills) {
  const mode = normalizeMaxSkills(maxSkills)
  const eligible = scored.filter((item) => item.needed)
  const mentionCount = eligible.filter((item) => item.mentioned).length
  const terms = []
  let specificCount = 0
  for (const token of taskTokens) {
    if (!specificMap.get(token)) continue
    specificCount++
    if (terms.length < 8) terms.push(token)
  }
  const suggested = Math.max(suggestCap(specificCount, eligible.length), mentionCount)
  const basis = specificCount > 0 ? "specific-terms" : "strongest"
  const cuts = eligible.length > suggested

  if (mode.mode === "invalid" || mode.mode === "off") return emptyLimit(eligible.length)

  if (mode.mode === "manual") {
    const cap = Math.max(mode.cap, mentionCount)
    applyCountCap(scored, cap)
    return { mode: "manual", cap, matched: eligible.length, kept: 0, basis: "manual", terms, specific: specificCount, ask: false, pending: false }
  }

  if (mode.mode === "auto" && cuts) applyCountCap(scored, suggested)
  return {
    mode: mode.mode,
    cap: suggested,
    matched: eligible.length,
    kept: 0,
    basis,
    terms,
    specific: specificCount,
    ask: cuts,
    pending: mode.mode === "ask" && cuts,
  }
}

function rowOf(entry, item) {
  return {
    id: entry.skill.id,
    name: entry.skill.displayName || entry.skill.id,
    coverage: Number(item.coverage.toFixed(4)),
    terms: item.terms ?? [],
    mentioned: Boolean(item.mentioned),
    tokens: entry.cost,
  }
}

/**
 * 一次用户请求决定后面几步看哪些 skill。
 * 每条新请求重新决定；没有特征词时恢复全部 skill。
 */
export const skillGate = createSkillGate()

export function createSkillGate() {
  const sessions = new Map()
  const muted = new Set()
  let active = null

  return {
    observe(sessionID, skills, task, options) {
      const text = String(task ?? "").trim()
      if (sessionID) active = sessionID
      const previous = sessionID ? sessions.get(sessionID) : null
      const reply = previous?.limit?.ask ? parseLimitReply(text) : null
      if (reply && previous?.task) {
        const maxSkills = reply.mode === "off" ? "off" : reply.cap
        const route = routeSkills(skills, previous.task, { ...options, maxSkills })
        const stored = {
          ...route,
          task: previous.task,
          lang: options?.lang,
          limit: { ...route.limit, ask: false, pending: false, settled: true },
        }
        if (sessionID) sessions.set(sessionID, stored)
        return stored
      }
      const route = routeSkills(skills, text, options)
      const stored = { ...route, task: text, lang: options?.lang }
      if (sessionID) sessions.set(sessionID, stored)
      return stored
    },
    current(sessionID = active) {
      if (!sessionID) return null
      return sessions.get(sessionID) ?? null
    },
    apply(editor) {
      return applySkillGate(editor, this.current(), muted)
    },
    reset() {
      sessions.clear()
      muted.clear()
      active = null
    },
  }
}

export function promptText(event) {
  if (!event || typeof event !== "object") return ""
  if (typeof event.text === "string") return event.text
  if (typeof event.prompt === "string") return event.prompt
  if (typeof event.prompt?.text === "string") return event.prompt.text
  if (typeof event.input === "string") return event.input
  if (Array.isArray(event.parts)) {
    return event.parts.map((part) => (typeof part?.text === "string" ? part.text : "")).join("\n")
  }
  return ""
}

function namesOf(items) {
  const names = new Set()
  for (const item of items ?? []) {
    if (typeof item === "string") names.add(item.toLowerCase())
    else {
      if (item?.id) names.add(String(item.id).toLowerCase())
      if (item?.name) names.add(String(item.name).toLowerCase())
    }
  }
  return names
}

export function messageText(message) {
  if (!message) return ""
  if (typeof message === "string") return message
  if (typeof message.text === "string" && message.text.trim()) return message.text
  if (typeof message.content === "string") return message.content
  const parts = Array.isArray(message.parts) ? message.parts : Array.isArray(message.content) ? message.content : null
  if (!parts) return ""
  return parts
    .map((part) => (typeof part === "string" ? part : part?.text || (typeof part?.content === "string" ? part.content : "")))
    .join("\n")
}

export function lastUserText(messages) {
  if (!Array.isArray(messages)) return ""
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    const role = message?.role || message?.info?.role
    if (role && role !== "user") continue
    const text = messageText(message)
    if (text.trim()) return text
  }
  return ""
}

export function stripMessageSkills(message, isolate) {
  if (!message || typeof message !== "object") return message
  if (typeof message.content === "string") message.content = stripAvailableSkills(message.content, isolate)
  if (typeof message.text === "string") message.text = stripAvailableSkills(message.text, isolate)
  const parts = Array.isArray(message.parts) ? message.parts : Array.isArray(message.content) ? message.content : null
  if (parts) {
    for (const part of parts) {
      if (!part || typeof part !== "object") continue
      if (typeof part.text === "string") part.text = stripAvailableSkills(part.text, isolate)
      if (typeof part.content === "string") part.content = stripAvailableSkills(part.content, isolate)
    }
  }
  return message
}

/** 从已经渲染进提示词的 available_skills 里摘掉被隔离的条目。已加载的 skill_content 不动。 */
export function stripAvailableSkills(text, isolate) {
  const ids = namesOf(isolate)
  if (!ids.size) return String(text ?? "")
  return String(text ?? "").replace(/<available_skills>[\s\S]*?<\/available_skills>/gi, (block) => {
    let next = block.replace(/<skill>\s*<name>([^<]*)<\/name>[\s\S]*?<\/skill>/gi, (skill, name) => {
      return ids.has(name.trim().toLowerCase()) ? "" : skill
    })
    next = next.replace(/<skill\s+name="([^"]+)"[^>]*>[\s\S]*?<\/skill>/gi, (skill, name) => {
      return ids.has(name.trim().toLowerCase()) ? "" : skill
    })
    return next
  })
}

function editorSkills(editor) {
  if (!editor) return []
  if (typeof editor.list === "function") return editor.list()
  if (Array.isArray(editor.skills)) return editor.skills
  return []
}

function setAutoinvoke(editor, skill, value) {
  const id = skill.id || skill.name
  if (typeof editor.update === "function" && id) {
    editor.update(id, (item) => {
      item.autoinvoke = value
    })
    return
  }
  skill.autoinvoke = value
}

/**
 * 把本轮决定写进宿主的 skill 注册表。只改内存里的 autoinvoke。
 * 上一轮被我们关掉、这一轮又用得上的，会重新打开。用户自己藏起来的不动。
 */
export function applySkillGate(editor, route, muted = new Set()) {
  if (!route) return { hidden: 0, restored: 0 }
  const isolate = namesOf(route.isolate)
  const keep = namesOf(route.keep)
  let hidden = 0
  let restored = 0
  for (const skill of editorSkills(editor)) {
    const keys = [skill?.id, skill?.name].filter(Boolean).map((key) => String(key).toLowerCase())
    if (!keys.length) continue
    if (keys.some((key) => isolate.has(key))) {
      setAutoinvoke(editor, skill, false)
      for (const key of keys) muted.add(key)
      hidden++
      continue
    }
    if (keys.some((key) => keep.has(key) && muted.has(key))) {
      setAutoinvoke(editor, skill, true)
      for (const key of keys) muted.delete(key)
      restored++
    }
  }
  return { hidden, restored }
}

/** 给对话用的一句询问。没有要问的时候返回空串。 */
export function formatLimitQuestion(route, lang = "en") {
  if (!route?.limit?.ask) return ""
  const t = translator(lang === "zh" ? "zh" : "en")
  const terms = route.limit.terms.length ? route.limit.terms.join(", ") : ""
  const key = route.limit.pending ? "route.questionPending" : terms ? "route.question" : "route.questionBroad"
  return t(key, {
    matched: route.limit.matched,
    kept: route.keep.length,
    cap: route.limit.cap,
    terms: terms || "—",
  })
}

export function formatRoute(route, lang = "en") {
  const t = translator(lang === "zh" ? "zh" : "en")
  const lines = [t("route.title")]
  if (!route?.decided) {
    lines.push(t("route.noSignal"))
    return lines.join("\n")
  }
  lines.push(
    t("route.summary", {
      keep: route.keep.length,
      isolate: route.isolate.length,
      before: route.before,
      after: route.after,
      saved: route.saved,
    }),
  )
  const question = formatLimitQuestion(route, lang)
  if (route.limit && route.limit.mode !== "off") {
    lines.push(
      t("route.cap", {
        mode: route.limit.mode,
        cap: route.limit.cap,
        matched: route.limit.matched,
        basis: route.limit.basis,
        terms: route.limit.terms.length ? route.limit.terms.join(", ") : "—",
      }),
    )
  }
  if (question) lines.push(question)
  if (route.keep.length) {
    lines.push(t("route.keepTitle"))
    for (const item of route.keep.slice(0, LIST_LIMIT)) {
      lines.push(
        t("route.keepItem", {
          id: item.id,
          score: Math.round(item.coverage * 100),
          terms: item.terms.length ? item.terms.join(", ") : "—",
        }),
      )
    }
  }
  if (route.isolate.length) {
    lines.push(t("route.isolateTitle"))
    for (const item of route.isolate.slice(0, LIST_LIMIT)) {
      lines.push(t("route.isolateItem", { id: item.id, tokens: item.tokens }))
    }
    if (route.isolate.length > LIST_LIMIT) lines.push(t("route.more", { count: route.isolate.length - LIST_LIMIT }))
  }
  lines.push(t("route.next"))
  return lines.join("\n")
}
