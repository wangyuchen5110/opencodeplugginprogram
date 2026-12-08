import { advertisedStepTokens, distinctiveTokenSet } from "./parse.mjs"
import { compareId, resolveWinners } from "./lint.mjs"

export const DEFAULT_DESC_TARGET = 160
export const DEFAULT_STEPS = 100

function costOf(skill, description = skill.description) {
  return advertisedStepTokens(skill, description)
}

// 文件后缀和缩写里的点不是句号：Next.js、README.md、e.g.、v1.2。
const DOT_WORD = new Set([
  "e", "g", "i", "eg", "ie", "etc", "vs", "mr", "mrs", "ms", "dr", "st", "jr", "sr",
  "inc", "ltd", "co", "u", "s", "no",
  "md", "js", "ts", "mjs", "cjs", "jsx", "tsx", "json", "jsonc", "html", "css", "xml",
  "yml", "yaml", "toml", "sh", "py", "rb", "go", "rs", "txt", "csv", "pdf", "png",
  "svg", "jpg", "jpeg", "gif", "webp",
])

function isAsciiLetter(code) {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
}

/** 这个下标上的标点是不是句子结束。标识符内部的点返回 false。 */
function isSentenceBoundary(value, index) {
  const ch = value[index]
  if (ch === "。" || ch === "！" || ch === "？") return true
  if (ch === "!" || ch === "?") {
    const next = value[index + 1]
    return next === undefined || /\s/.test(next)
  }
  if (ch !== ".") return false
  const next = value[index + 1]
  if (next !== undefined && !/\s/.test(next)) return false
  let start = index - 1
  while (start >= 0 && isAsciiLetter(value.charCodeAt(start))) start--
  const word = value.slice(start + 1, index).toLowerCase()
  if (DOT_WORD.has(word)) return false
  let k = index + 1
  while (k < value.length && /\s/.test(value[k])) k++
  // 下一句以小写字母开头，多半是 README.md files / e.g. the 这种续写，不是新句子。
  if (k < value.length && /[a-z]/.test(value[k])) return false
  return true
}

function splitSentences(value) {
  const parts = []
  let start = 0
  for (let i = 0; i < value.length; i++) {
    if (!isSentenceBoundary(value, i)) continue
    const part = value.slice(start, i + 1).trim()
    if (part) parts.push(part)
    start = i + 1
  }
  const rest = value.slice(start).trim()
  if (rest) parts.push(rest)
  return parts
}

function tidyCut(text) {
  return String(text ?? "")
    .replace(/[\s,，;；、:：]+$/u, "")
    .trim()
}

/** 在上限内找最后一个分句或词边界，避免把 check 切成 chec。 */
function cutAtBoundary(value, limit) {
  const slice = value.slice(0, limit)
  let cut = -1
  for (const mark of ["，", ",", "；", ";", "、", "\n", " ", "\t"]) {
    const at = slice.lastIndexOf(mark)
    if (at > cut) cut = at
  }
  if (cut >= limit * 0.5) return tidyCut(value.slice(0, cut))
  const space = Math.max(slice.lastIndexOf(" "), slice.lastIndexOf("\n"), slice.lastIndexOf("\t"))
  if (space > 0) return tidyCut(value.slice(0, space))
  return tidyCut(slice)
}

/** 英文开头装不满时，把原文里还没出现的中文触发词补进剩下的空位。 */
function retainCjkTail(value, packed, limit) {
  const runs = []
  const re = /[\u2e80-\u9fff\uac00-\ud7af]{2,12}/g
  for (const match of value.matchAll(re)) {
    const run = match[0]
    if (packed.includes(run) || runs.includes(run)) continue
    runs.push(run)
  }
  if (runs.length === 0 || /[\u2e80-\u9fff\uac00-\ud7af]/.test(packed)) return packed

  const reserve = Math.min(36, limit)
  let base = packed
  if (base.length + 5 > limit) base = cutAtBoundary(packed, Math.max(1, limit - reserve))
  const room = limit - base.length - 1
  if (room < 4) return packed.length <= limit ? packed : cutAtBoundary(packed, limit)

  let extra = ""
  for (const run of runs) {
    const next = extra ? `${extra}、${run}` : run
    if (next.length > room) break
    extra = next
  }
  if (!extra) return base
  const joiner = /[\u2e80-\u9fff\uac00-\ud7af]/.test(extra) && !/[。！？.!?]$/.test(base) ? "。" : " "
  return `${base}${joiner}${extra}`
}

/**
 * 把描述收进上限，并尽量留下路由信息。
 * 句号不算在标识符里（Next.js、README.md、e.g.）。
 * 先按整句往里装；第一句太短时继续装后面的句子。装不下的句子再按分句或词边界截断。
 * 纯函数：相同输入永远得到相同输出。
 */
export function trimDescription(text, limit = DEFAULT_DESC_TARGET) {
  const value = String(text ?? "").trim()
  if (!Number.isFinite(limit) || limit <= 0) return value
  if (value.length <= limit) return value

  const sentences = splitSentences(value)
  if (sentences.length === 0) return cutAtBoundary(value, limit)

  let out = ""
  for (const sentence of sentences) {
    const candidate = out ? `${out} ${sentence}` : sentence
    if (candidate.length <= limit) {
      out = candidate
      continue
    }
    if (!out) return retainCjkTail(value, cutAtBoundary(sentence, limit) || tidyCut(sentence.slice(0, limit)), limit)
    const room = limit - out.length - 1
    if (room < 20) return retainCjkTail(value, out, limit)
    const clause = cutAtBoundary(sentence, room)
    return retainCjkTail(value, clause ? `${out} ${clause}` : out, limit)
  }
  return retainCjkTail(value, out, limit)
}

/**
 * 每条描述被别的 skill 覆盖的最大比例。1 = 触发词是别人的子集，0 = 完全独特。
 * 不足 3 个触发词时固定 0.35，和以前逐条比较的口径一样。
 * 倒排只碰到真正共享词的对手；触发词完全相同的直接记 1，不再两两扫描。
 */
function redundancyScores(tokenSets) {
  const entries = []
  for (const [id, tokens] of tokenSets) entries.push({ id, tokens })
  const count = entries.length
  const postings = new Map()
  const signatureAt = new Array(count)
  const signatureCount = new Map()

  for (let i = 0; i < count; i++) {
    const tokens = entries[i].tokens
    if (!tokens || tokens.size === 0) continue
    for (const token of tokens) {
      let bucket = postings.get(token)
      if (!bucket) postings.set(token, (bucket = []))
      bucket.push(i)
    }
    if (tokens.size < 3) continue
    const signature = [...tokens].sort().join("\u0001")
    signatureAt[i] = signature
    signatureCount.set(signature, (signatureCount.get(signature) ?? 0) + 1)
  }

  const scores = new Map()
  const shared = new Uint32Array(count)
  const touched = []
  for (let i = 0; i < count; i++) {
    const tokens = entries[i].tokens
    if (!tokens || tokens.size < 3) {
      scores.set(entries[i].id, 0.35)
      continue
    }
    if (signatureCount.get(signatureAt[i]) > 1) {
      scores.set(entries[i].id, 1)
      continue
    }
    touched.length = 0
    for (const token of tokens) {
      const bucket = postings.get(token)
      for (let k = 0; k < bucket.length; k++) {
        const j = bucket[k]
        if (j === i) continue
        if (shared[j] === 0) touched.push(j)
        shared[j]++
      }
    }
    let best = 0
    const size = tokens.size
    for (let k = 0; k < touched.length; k++) {
      const covered = shared[touched[k]] / size
      if (covered > best) best = covered
      shared[touched[k]] = 0
    }
    scores.set(entries[i].id, best)
  }
  return scores
}

/**
 * 选一组隐藏项盖住缺口。排序不是「谁最贵藏谁」，而是节省 × 重复度：
 * 触发词已经被别的 skill 覆盖的，优先藏；独特的留到最后。
 */
function pickPreserving(items, gap) {
  if (gap <= 0) return { count: 0, savings: 0, items: [], enough: true }
  const score = (item) => item.tokens * (0.15 + 0.85 * item.redundancy)
  const sorted = [...items].sort((a, b) => score(b) - score(a) || compareId(a.id, b.id))
  const picked = []
  let savings = 0
  for (const item of sorted) {
    if (savings >= gap) break
    picked.push(item)
    savings += item.tokens
  }
  return { count: picked.length, savings, items: picked, enough: savings >= gap }
}

/**
 * 预算规划：当前每步消耗多少、精简到多少、隐藏多少、最终能省多少。
 *
 * 规则：
 * - 只有会被「展示给模型」的定义才有成本；被遮蔽的重复定义省不出 token（诚实很重要）。
 * - 精简 description 不改变可发现性；隐藏（autoinvoke: false）省掉整条成本，但仍可用 @id 加载。
 * - 推荐方案先把超长描述收成第一句，再优先隐藏「触发词已经被别的 skill 覆盖」的条目。
 *   被隐藏的技能若也被精简过，其节省按精简后的成本计，不会把同一份 token 算两次。
 */
export function planBudget(
  audit,
  { budget = audit.budget, descTarget = DEFAULT_DESC_TARGET, steps = DEFAULT_STEPS } = {},
) {
  const target = Number.isFinite(budget) && budget > 0 ? budget : audit.budget
  const winners = [...resolveWinners(audit.skills).values()]
  const advertised = winners.filter((skill) => skill.advertised)

  const current = advertised.reduce((sum, skill) => sum + costOf(skill), 0)
  const gap = Math.max(0, current - target)

  // 1) 精简：所有 description 超过目标的，按句子边界截断
  const trimMap = new Map()
  const trims = []
  for (const skill of advertised) {
    if (skill.description.length <= descTarget) continue
    const preview = trimDescription(skill.description, descTarget)
    const before = costOf(skill)
    const after = costOf(skill, preview)
    const saving = Math.max(0, before - after)
    if (!saving) continue
    trimMap.set(skill.id, { preview, cost: after })
    trims.push({
      id: skill.id,
      file: skill.file,
      before,
      after,
      saving,
      preview,
    })
  }
  trims.sort((a, b) => b.saving - a.saving || compareId(a.id, b.id))
  const trimSavings = trims.reduce((sum, item) => sum + item.saving, 0)

  const tokenSets = new Map(advertised.map((skill) => [skill.id, distinctiveTokenSet(skill.description)]))
  const redundancy = redundancyScores(tokenSets)

  // 2) 只隐藏（不精简）的方案。重复的先藏。
  const hideCandidates = advertised.map((skill) => ({
    id: skill.id,
    file: skill.file,
    tokens: costOf(skill),
    redundancy: redundancy.get(skill.id),
  }))
  const hideOnly = pickPreserving(hideCandidates, gap)

  // 3) 推荐方案：先精简，再在「精简后的成本」上按重复度隐藏
  const afterTrim = advertised.map((skill) => ({
    id: skill.id,
    file: skill.file,
    tokens: trimMap.get(skill.id)?.cost ?? costOf(skill),
    originalTokens: costOf(skill),
    redundancy: redundancy.get(skill.id),
  }))
  const postTrimTotal = afterTrim.reduce((sum, item) => sum + item.tokens, 0)
  const recommendedHides = pickPreserving(afterTrim, Math.max(0, postTrimTotal - target))
  const hideSavings = recommendedHides.savings
  const savings = trimSavings + hideSavings
  const final = Math.max(0, current - savings)

  return {
    cwd: audit.cwd,
    budget: target,
    descTarget,
    steps,
    current,
    gap,
    advertised: advertised.length,
    trim: {
      count: trims.length,
      savings: trimSavings,
      items: trims,
    },
    hideOnly: {
      count: hideOnly.count,
      savings: hideOnly.savings,
      final: Math.max(0, current - hideOnly.savings),
      enough: hideOnly.enough,
      items: hideOnly.items,
    },
    recommended: {
      trims: trims.map((item) => item.id),
      hides: recommendedHides.items,
      trimSavings,
      hideSavings,
      savings,
      final,
      reachable: final <= target,
      stepsSavings: savings * steps,
      hidesEverything: advertised.length > 0 && recommendedHides.count === advertised.length,
    },
  }
}
