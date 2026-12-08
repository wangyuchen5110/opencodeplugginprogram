import fs from "node:fs"
import path from "node:path"
import { advertisedStepTokens, distinctiveTokenSet } from "./parse.mjs"
import { localSkillReferences, referenceInsideSkill } from "./refs.mjs"
import { translator } from "./i18n.mjs"

export const SEVERITY_ORDER = { error: 0, warn: 1, info: 2 }

const ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/
const JACCARD_THRESHOLD = 0.72
const CONTAINMENT_THRESHOLD = 0.85
const MIN_SHARED = 3
const NEAR_DUP_LIMIT = 15

/** 共享词数已经数完之后的 Jaccard / 包含度。分组比较和逐对比较用同一套式子。 */
export function overlapScore(shared, sizeA, sizeB) {
  if (!shared || !sizeA || !sizeB) return { jaccard: 0, containment: 0, shared: 0 }
  return {
    jaccard: shared / (sizeA + sizeB - shared),
    containment: shared / Math.min(sizeA, sizeB),
    shared,
  }
}

/** 两个描述有多容易让模型选错。套话已在 distinctiveTokenSet 里去掉。 */
export function pairOverlap(a, b) {
  if (!a?.size || !b?.size) return { jaccard: 0, containment: 0, shared: 0, terms: [] }
  const small = a.size <= b.size ? a : b
  const large = small === a ? b : a
  let shared = 0
  const terms = []
  for (const token of small) {
    if (!large.has(token)) continue
    shared++
    if (terms.length < 4) terms.push(token)
  }
  if (!shared) return { jaccard: 0, containment: 0, shared: 0, terms: [] }
  return { ...overlapScore(shared, a.size, b.size), terms }
}

function byId(skills) {
  const map = new Map()
  for (const skill of skills) {
    if (!map.has(skill.id)) map.set(skill.id, [])
    map.get(skill.id).push(skill)
  }
  return map
}

/** 每个 ID 的实际生效定义（注册顺序越后优先级越高；同序时目录形式优先，再按路径字典序稳定打破平局）。 */
export function resolveWinners(skills) {
  const winners = new Map()
  for (const skill of skills) {
    const current = winners.get(skill.id)
    if (!current || compareWinner(skill, current) > 0) winners.set(skill.id, skill)
  }
  return winners
}

function compareWinner(skill, current) {
  if (skill.order !== current.order) return skill.order - current.order
  const form = (skill.form === "dir") - (current.form === "dir")
  if (form !== 0) return form
  if (skill.file === current.file) return 0
  return skill.file < current.file ? 1 : -1
}

export function lint(skills, options = {}) {
  existsCache.clear()
  const t = options.t ?? translator("en")
  const budget = options.budget ?? 1200
  const staleDays = options.staleDays ?? 0
  const now = options.now ?? Date.now()
  const findings = []
  const add = (rule, severity, message, extra = {}) => findings.push({ rule, severity, message, ...extra })

  const winners = resolveWinners(skills)

  // 1) 同一 ID 多处定义 → 遮蔽
  for (const [id, defs] of byId(skills)) {
    if (defs.length <= 1) continue
    const winner = winners.get(id)
    const losers = defs.filter((d) => d !== winner)
    add(
      "shadowed",
      "warn",
      t("lint.shadowed", {
        id,
        count: defs.length,
        winner: winner.file,
        losers: losers.length,
      }),
      { skills: [id], files: defs.map((d) => d.file) },
    )

    const flat = defs.filter((d) => d.form === "flat")
    const dirs = defs.filter((d) => d.form === "dir")
    for (const f of flat) {
      for (const d of dirs) {
        if (f.source.dir !== d.source.dir) continue
        add("flat-dir-collision", "warn", t("lint.flatDirCollision", { flat: f.file, dir: d.file, id }), {
          skills: [id],
          files: [f.file, d.file],
        })
      }
    }
  }

  // 2) 正文完全重复
  const byHash = new Map()
  for (const skill of skills) {
    if (!byHash.has(skill.hash)) byHash.set(skill.hash, [])
    byHash.get(skill.hash).push(skill)
  }
  for (const [, group] of byHash) {
    const ids = [...new Set(group.map((s) => s.id))]
    if (ids.length <= 1) continue
    // 空白正文不是互相抄来的内容，empty-body 已经单独报告。
    if (group.every((skill) => skill.bodyChars === 0)) continue
    add("duplicate-content", "warn", t("lint.duplicateContent", { ids: ids.join(", ") }), { skills: ids })
  }

  // 3) 单条检查
  for (const skill of skills) {
    if (!skill.description) {
      add("missing-description", "info", t("lint.missingDescription", { id: skill.id }), { skills: [skill.id] })
    } else if (skill.description.length > 240) {
      add("long-description", "warn", t("lint.longDescription", { id: skill.id, chars: skill.description.length }), {
        skills: [skill.id],
      })
    }

    if (skill.hidden) {
      add("hidden-skill", "info", t("lint.hiddenSkill", { id: skill.id }), { skills: [skill.id] })
    }

    if (!ID_PATTERN.test(skill.id) || skill.id.length > 64) {
      add("invalid-id", "info", t("lint.invalidId", { id: skill.id }), { skills: [skill.id] })
    }

    if (skill.frontmatterBroken) {
      add("invalid-frontmatter", "warn", t("lint.invalidFrontmatter", { id: skill.id, detail: t("lint.frontmatterUnclosed") }), {
        skills: [skill.id],
      })
    } else if (skill.frontmatterInvalid) {
      add("invalid-frontmatter", "warn", t("lint.invalidFrontmatter", { id: skill.id, detail: t("lint.frontmatterTypes") }), {
        skills: [skill.id],
      })
    }

    if (skill.bodyChars < 20) {
      add("empty-body", "info", t("lint.emptyBody", { id: skill.id, chars: skill.bodyChars }), { skills: [skill.id] })
    }

    const refs = localSkillReferences(skill.body)
    if (refs.length) {
      const base = path.resolve(path.dirname(skill.file))
      const missingRefs = []
      const outsideRefs = []
      for (const ref of refs) {
        const target = path.resolve(base, ref)
        if (!referenceInsideSkill(base, ref)) outsideRefs.push(ref)
        if (!pathExists(target)) missingRefs.push(ref)
      }
      if (missingRefs.length) {
        add("broken-reference", "warn", t("lint.brokenReference", { id: skill.id, refs: missingRefs.slice(0, 5).join(", ") }), {
          skills: [skill.id],
        })
      }
      if (outsideRefs.length) {
        add(
          "reference-outside-skill",
          "info",
          t("lint.referenceOutside", { id: skill.id, refs: outsideRefs.slice(0, 5).join(", ") }),
          { skills: [skill.id] },
        )
      }
    }

    if (skill.bodyTokens > 4000) {
      add("large-body", "warn", t("lint.largeBody", { id: skill.id, tokens: skill.bodyTokens }), {
        skills: [skill.id],
      })
    }

    if (staleDays > 0 && skill.mtime > 0 && now - skill.mtime > staleDays * 86400000) {
      const days = Math.round((now - skill.mtime) / 86400000)
      add("stale-skill", "info", t("lint.staleSkill", { id: skill.id, days }), { skills: [skill.id] })
    }
  }

  // 4) 上下文预算（只算会被模型看到的）
  const advertised = [...winners.values()].filter((s) => s.advertised)
  const described = advertised.filter((s) => s.description)
  const advertisedTokens = described.reduce((sum, s) => sum + advertisedStepTokens(s), 0)

  if (advertisedTokens > budget * 2) {
    add("token-budget", "error", t("lint.tokenBudgetError", { tokens: advertisedTokens, budget }), {
      value: advertisedTokens,
    })
  } else if (advertisedTokens > budget) {
    add("token-budget", "warn", t("lint.tokenBudget", { tokens: advertisedTokens, budget }), {
      value: advertisedTokens,
    })
  }

  const skillCap = Number.isInteger(options.maxSkills) && options.maxSkills > 0 ? options.maxSkills : null
  const warnAt = skillCap ?? 60
  const errorAt = skillCap != null ? skillCap * 2 : 100
  if (advertised.length > errorAt) {
    add("too-many-skills", "error", t("lint.tooManySkills", { count: advertised.length, limit: warnAt }), {
      value: advertised.length,
    })
  } else if (advertised.length > warnAt) {
    add("too-many-skills", "warn", t("lint.tooManySkills", { count: advertised.length, limit: warnAt }), {
      value: advertised.length,
    })
  }

  // 5) 描述近似。相同特征集合并成一组，只和倒排索引里真正共享词的组比较。
  // 短描述被长描述包含时，长度比可以远低于 0.5，不能靠长度比提前结束。
  for (const pair of collectNearDuplicates(described)) {
    add(
      "near-duplicate-description",
      "warn",
      t("lint.nearDuplicate", { a: pair.a, b: pair.b, score: (pair.score * 100).toFixed(0), terms: pair.terms }),
      { skills: [pair.a, pair.b] },
    )
  }

  return applyOverrides(findings, options)
}

function tokenSignature(tokens) {
  return [...tokens].sort().join("\u0001")
}

function leadingTerms(source, other = source) {
  const terms = []
  for (const token of source) {
    if (!other.has(token)) continue
    terms.push(token)
    if (terms.length === 4) break
  }
  return terms.join(", ")
}

/** 码点序。和 localeCompare 不同，不随系统语言变化，ASCII 的技能 id 顺序一致。 */
export function compareId(a, b) {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

function betterPair(x, y) {
  if (x.score !== y.score) return x.score > y.score
  const byA = compareId(x.a, y.a)
  if (byA !== 0) return byA < 0
  return compareId(x.b, y.b) < 0
}

function pairIsAfter(lo, hi, otherLo, otherHi) {
  const byA = compareId(lo.id, otherLo.id)
  if (byA !== 0) return byA > 0
  return compareId(hi.id, otherHi.id) > 0
}

function bestFloor(best) {
  if (best.length < NEAR_DUP_LIMIT) return -1
  let floor = best[0].score
  for (let k = 1; k < best.length; k++) if (best[k].score < floor) floor = best[k].score
  return floor
}

/**
 * 两组特征数相同，每一对的分数也相同。
 * 码点序最小的 id 配上另一侧最小的若干 id，就是这 15×15 里最靠前的 15 对。
 * 另一侧不足 15 个时，后面的 id 仍可能挤进前 15，退回逐对筛选。
 */
function bestEqualPairs(left, right) {
  const aCount = Math.min(left.length, NEAR_DUP_LIMIT)
  const bCount = Math.min(right.length, NEAR_DUP_LIMIT)
  const need = Math.min(NEAR_DUP_LIMIT, aCount * bCount)
  if (need === 0) return []
  const leftMin = left[0]
  const rightMin = right[0]
  if (bCount >= need && leftMin.id <= rightMin.id) {
    const picked = new Array(need)
    for (let j = 0; j < need; j++) picked[j] = [leftMin, right[j]]
    return picked
  }
  if (aCount >= need && rightMin.id < leftMin.id) {
    const picked = new Array(need)
    for (let i = 0; i < need; i++) picked[i] = [rightMin, left[i]]
    return picked
  }
  const picked = []
  for (let i = 0; i < aCount; i++) {
    for (let j = 0; j < bCount; j++) {
      const x = left[i]
      const y = right[j]
      const lo = x.id <= y.id ? x : y
      const hi = lo === x ? y : x
      if (picked.length < NEAR_DUP_LIMIT) {
        picked.push([lo, hi])
        continue
      }
      let worst = 0
      for (let k = 1; k < picked.length; k++) {
        if (pairIsAfter(picked[k][0], picked[k][1], picked[worst][0], picked[worst][1])) worst = k
      }
      if (pairIsAfter(picked[worst][0], picked[worst][1], lo, hi)) picked[worst] = [lo, hi]
    }
  }
  picked.sort((p, q) => compareId(p[0].id, q[0].id) || compareId(p[1].id, q[1].id))
  return picked
}

function emitGroupPair(left, right, shared, consider, best) {
  if (shared < MIN_SHARED) return
  const overlap = overlapScore(shared, left.tokens.size, right.tokens.size)
  if (overlap.jaccard < JACCARD_THRESHOLD && overlap.containment < CONTAINMENT_THRESHOLD) return
  const small = left.tokens.size <= right.tokens.size ? left : right
  const large = small === left ? right : left
  const score = overlap.jaccard > overlap.containment ? overlap.jaccard : overlap.containment
  // 前 15 的最低分已经更高。同分还要按 id 比较，不能在这里停。
  if (score < bestFloor(best)) return
  if (left.tokens.size === right.tokens.size) {
    for (const [a, b] of bestEqualPairs(left.members, right.members)) {
      consider(score, a.id, b.id, leadingTerms(a.tokens, b.tokens))
    }
    return
  }
  let emitted = 0
  for (const a of small.members) {
    for (const b of large.members) {
      consider(score, a.id, b.id, leadingTerms(a.tokens, large.tokens))
      if (++emitted >= NEAR_DUP_LIMIT) return
    }
  }
}

function collectNearDuplicates(described) {
  const groups = []
  const bySig = new Map()
  for (const skill of described) {
    const tokens = distinctiveTokenSet(skill.description)
    if (tokens.size < MIN_SHARED) continue
    const signature = tokenSignature(tokens)
    let group = bySig.get(signature)
    if (!group) {
      group = { tokens, members: [], index: groups.length }
      bySig.set(signature, group)
      groups.push(group)
    }
    group.members.push({ id: skill.id, tokens })
  }

  const inverted = new Map()
  for (const group of groups) {
    group.members.sort((a, b) => compareId(a.id, b.id))
    for (const token of group.tokens) {
      let bucket = inverted.get(token)
      if (!bucket) inverted.set(token, (bucket = []))
      bucket.push(group.index)
    }
  }

  const best = []
  const consider = (score, a, b, terms) => {
    const item = { score, a, b, terms }
    if (best.length < NEAR_DUP_LIMIT) {
      best.push(item)
      return
    }
    let worst = 0
    for (let k = 1; k < best.length; k++) if (betterPair(best[worst], best[k])) worst = k
    if (betterPair(item, best[worst])) best[worst] = item
  }

  for (const group of groups) {
    if (group.members.length < 2) continue
    let emitted = 0
    for (let i = 0; i < group.members.length && emitted < NEAR_DUP_LIMIT; i++) {
      for (let j = i + 1; j < group.members.length && emitted < NEAR_DUP_LIMIT; j++) {
        const a = group.members[i]
        consider(1, a.id, group.members[j].id, leadingTerms(a.tokens))
        emitted++
      }
    }
  }

  // 共享词数用数组累加。每组只和编号更大的组配对，避免同一对算两次。
  const shared = new Uint32Array(groups.length)
  const touched = []
  for (let i = 0; i < groups.length; i++) {
    touched.length = 0
    for (const token of groups[i].tokens) {
      const bucket = inverted.get(token)
      for (let k = 0; k < bucket.length; k++) {
        const j = bucket[k]
        if (j <= i) continue
        if (shared[j] === 0) touched.push(j)
        shared[j]++
      }
    }
    const left = groups[i]
    for (let k = 0; k < touched.length; k++) {
      const j = touched[k]
      const count = shared[j]
      shared[j] = 0
      if (count < MIN_SHARED) continue
      emitGroupPair(left, groups[j], count, consider, best)
    }
  }

  best.sort((x, y) => y.score - x.score || compareId(x.a, y.a) || compareId(x.b, y.b))
  return best
}

const SEVERITIES = new Set(["error", "warn", "info"])

const existsCache = new Map()

function pathExists(target) {
  const cached = existsCache.get(target)
  if (cached !== undefined) return cached
  const ok = fs.existsSync(target)
  existsCache.set(target, ok)
  return ok
}

function applyOverrides(findings, options) {
  const overrides = options.ruleOverrides ?? {}
  const ignore = new Set(options.ignore ?? [])

  const result = []
  for (const finding of findings) {
    const override = overrides[finding.rule]
    if (override === "off") continue
    const severity = SEVERITIES.has(override) ? override : finding.severity
    if (ignore.size && Array.isArray(finding.skills) && finding.skills.every((id) => ignore.has(id))) {
      if (severity !== "error") continue
    }
    result.push(severity === finding.severity ? finding : { ...finding, severity })
  }

  return result.sort((x, y) => SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity])
}

export function summarize(skills) {
  const winners = resolveWinners(skills)
  const advertised = [...winners.values()].filter((s) => s.advertised)
  return {
    total: skills.length,
    unique: winners.size,
    advertised: advertised.length,
    hidden: [...winners.values()].filter((s) => s.hidden).length,
    shadowed: skills.length - winners.size,
    advertisedTokens: advertised.filter((s) => s.description).reduce((sum, s) => sum + advertisedStepTokens(s), 0),
    bodyTokens: skills.reduce((sum, s) => sum + s.bodyTokens, 0),
  }
}
