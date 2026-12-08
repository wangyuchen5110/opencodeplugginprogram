import path from "node:path"

const URL_LIKE = /^(?:[a-z][a-z0-9+.-]*:|#|\/|~)/i
const GLOB_LIKE = /[*?[\]{}]/
const LOCAL_RESOURCE = /^(?:\.\/)?(?:references|scripts|assets|templates|examples)\//i

function cleanTarget(raw) {
  let target = String(raw ?? "").trim()
  if (!target) return null
  if (target.startsWith("<") && target.endsWith(">")) target = target.slice(1, -1).trim()
  target = target.split("#")[0].split("?")[0].trim()
  if (!target) return null
  return target
}

/**
 * 从 SKILL.md 正文里提取「看起来是相对文件路径」的引用：
 * - markdown 链接 [x](path)
 * - 行内代码 `references/foo.md`
 * 跳过 URL、绝对路径、~/、占位符、glob。
 */
function stripFencedCode(body) {
  return String(body ?? "").replace(/```[\s\S]*?```/g, "")
}

export function extractReferences(body) {
  const refs = new Set()
  const source = stripFencedCode(body)

  const add = (raw) => {
    let target = cleanTarget(raw)
    if (!target) return
    if (URL_LIKE.test(target)) return
    if (GLOB_LIKE.test(target)) return
    if (target.includes("<") || target.includes(">") || target.includes("${")) return
    if (target.startsWith("$") || target.startsWith("-")) return
    if (/\s/.test(target)) return

    const looksLikePath = target.includes("/") || target.includes("\\") || /\.(md|markdown|sh|bash|py|ts|js|mjs|cjs|json|ya?ml|toml|txt|svg|png|jpe?g|gif|webp|csv)$/i.test(target)
    if (!looksLikePath) return
    refs.add(target)
  }

  // 标题写法 [name](path "title") 只取路径，不要求右括号紧跟在路径后面。
  for (const match of source.matchAll(/\]\(\s*([^)\s]+)/g)) add(match[1])
  for (const match of source.matchAll(/`([^`\n]+)`/g)) add(match[1])

  return [...refs]
}

/** skill 正文里指向 references/scripts/assets/templates/examples 的本地路径。反斜杠会先折成 `/`。 */
export function localSkillReferences(body) {
  const refs = []
  const seen = new Set()
  for (const raw of extractReferences(body)) {
    const ref = raw.replace(/\\/g, "/")
    if (ref.startsWith("@") || ref.endsWith("/")) continue
    if (!LOCAL_RESOURCE.test(ref)) continue
    if (seen.has(ref)) continue
    seen.add(ref)
    refs.push(ref)
  }
  return refs
}

/** 引用解析后是否仍落在 skill 目录里面。用 relative，避免 `foo` 前缀误伤 `foo-bar`。 */
export function referenceInsideSkill(skillDir, ref) {
  const base = path.resolve(skillDir)
  const target = path.resolve(base, ref)
  const rel = path.relative(base, target)
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))
}
